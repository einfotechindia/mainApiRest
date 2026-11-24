// Secure Auth (second step at login) for accounts of the User collection: Google Authenticator (TOTP).
// The secret is kept in twoFactorSecret. Enabling needs a proof (a valid code from the app); disabling needs the login
// password and a current code. Nothing here returns or logs a secret, code or password.
const bcrypt = require("bcrypt");
const UserModel = require("../../Models/User/User.model");
const { client } = require("../../Helpers/RedisHelper");
const { verifyTOTP, generateSecret, verifySetupCode, markOtpUsed } = require("../../Helpers/TwoFactorAuth");

const SETUP_TTL = 600;        // the QR stays valid for 10 minutes
const PASSWORD_MAX_TRIES = 5; // wrong passwords per 15 minutes

const ok = (message, data) => ({ status: "success", message: message, data: data });
const fail = (message, data) => ({ status: "error", message: message, data: data });

const keyOf = {
  appSetup: (userId) => `secureAuth:appSetup:${userId}`,
  password: (userId) => `secureAuth:pw:${userId}`,
};

// "app" when the account has Secure Auth on (also the accounts enabled before twoFactorMethod existed), else null
const methodOf = (user) => (user && user.twoFactorEnabled && user.twoFactorSecret ? "app" : null);

const findUser = async (loginData) => {
  if (!loginData || !loginData.userId) return null;
  return UserModel.findOne({ _id: loginData.userId }).lean();
};

// demo logins run on a real client's account: they may look, never change
const notAllowed = (loginData) => (loginData && loginData.isDemoClient ? fail("Not available for demo ID") : null);

const checkPassword = async (user, password) => {
  const key = keyOf.password(user._id);
  const tries = Number(await client.get(key)) || 0;
  if (tries >= PASSWORD_MAX_TRIES) return fail("Too many wrong passwords. Try again after 15 minutes.");
  const matched = password ? await bcrypt.compare(`${password}`, user.password) : false;
  if (!matched) {
    const count = await client.incr(key);
    if (count === 1) await client.expire(key, 900);
    return fail("Invalid password");
  }
  await client.del(key);
  return null;
};

// ───────────────────────── login (called from UserLogin after the password matched) ─────────────────────────
// returns { passed: true } | { requires2FA: true, method } | { error }
const loginSecondStep = async (user, otp) => {
  if (!methodOf(user)) return { passed: true };
  const result = verifyTOTP({ userId: user._id, secret: user.twoFactorSecret, otpCode: otp });
  if (result.requires2FA) return { requires2FA: true, method: "app" };
  if (result.error) return { error: result.error };
  return { passed: true };
};

// ───────────────────────── page APIs ─────────────────────────
const status = async (loginData) => {
  const user = await findUser(loginData);
  if (!user) return fail("user not found");
  return ok("Secure Auth status", { enabled: Boolean(methodOf(user)), method: methodOf(user) });
};

const appSetup = async (loginData) => {
  const blocked = notAllowed(loginData); if (blocked) return blocked;
  const user = await findUser(loginData);
  if (!user) return fail("user not found");
  if (methodOf(user)) return fail("Secure Auth is already enabled");
  const secretData = await generateSecret(user.username, process.env.TWO_FACTOR_ISSUER || "SecureAuth");
  // kept aside until a code proves the app has it; the account is not touched yet
  await client.set(keyOf.appSetup(user._id), secretData.secret, "EX", SETUP_TTL);
  return ok("Scan the QR code with Google Authenticator", { qrCode: secretData.qrCode, manualKey: secretData.secret, expiresIn: SETUP_TTL });
};

const appVerify = async (loginData, body) => {
  const blocked = notAllowed(loginData); if (blocked) return blocked;
  const user = await findUser(loginData);
  if (!user) return fail("user not found");
  if (methodOf(user)) return fail("Secure Auth is already enabled");
  const secret = await client.get(keyOf.appSetup(user._id));
  if (!secret) return fail("Setup expired. Please start again.");
  if (!verifySetupCode(secret, `${body.otpCode}`.trim())) return fail("Invalid code. Check Google Authenticator and try again.");
  await UserModel.updateOne({ _id: user._id }, { $set: { twoFactorEnabled: true, twoFactorSecret: secret, twoFactorMethod: "app" } });
  await client.del(keyOf.appSetup(user._id));
  markOtpUsed(user._id, `${body.otpCode}`.trim());
  return ok("Secure Auth enabled with Google Authenticator", { enabled: true, method: "app" });
};

const disable = async (loginData, body) => {
  const blocked = notAllowed(loginData); if (blocked) return blocked;
  const user = await findUser(loginData);
  if (!user) return fail("user not found");
  if (!methodOf(user)) return fail("Secure Auth is not enabled");
  const wrong = await checkPassword(user, body.password); if (wrong) return wrong;
  const otp = body.otpCode ? `${body.otpCode}`.trim() : "";
  if (!otp) return ok("Enter the code from Google Authenticator", { codeRequired: true, method: "app" });
  const result = verifyTOTP({ userId: user._id, secret: user.twoFactorSecret, otpCode: otp });
  if (!result.valid) return fail(result.error || "Invalid authenticator code");
  await clearSecureAuth(user);
  return ok("Secure Auth disabled", { enabled: false, method: null });
};

const clearSecureAuth = async (user) => {
  await UserModel.updateOne({ _id: user._id }, { $set: { twoFactorEnabled: false, twoFactorSecret: null, twoFactorMethod: null } });
  await client.del(keyOf.appSetup(user._id));
};

// owner only (operating panel): who has Secure Auth on. No secret goes out.
const adminList = async (loginData, body) => {
  if (!loginData || loginData.userType !== "owner") return fail("Only owner can see Secure Auth users");
  const where = { twoFactorEnabled: true };
  const search = `${body && body.username ? body.username : ""}`.trim().replace(/[^a-zA-Z0-9_.-]/g, "");
  if (search) where.checkUsername = { $regex: search.toUpperCase() };
  const users = await UserModel.find(where, { username: 1, name: 1, userType: 1, twoFactorEnabled: 1, twoFactorSecret: 1, status: 1 }).sort({ username: 1 }).limit(500).lean();
  const list = users.filter((user) => methodOf(user)).map((user) => ({ username: user.username, name: user.name, userType: user.userType, status: user.status, method: methodOf(user) }));
  return ok("Secure Auth users", { list: list, total: list.length });
};

// owner only: a user who lost the phone
const adminReset = async (loginData, body) => {
  if (!loginData || loginData.userType !== "owner") return fail("Only owner can reset Secure Auth");
  const username = `${body.username || ""}`.trim();
  if (!username) return fail("username is required");
  const user = await UserModel.findOne({ $or: [{ username: username }, { checkUsername: username.toUpperCase() }] }).lean();
  if (!user) return fail("user not found");
  if (!methodOf(user)) return fail("Secure Auth is not enabled for this user");
  await clearSecureAuth(user);
  console.log(`[secureAuth] reset for ${user.username} by ${loginData.username}`);
  return ok(`Secure Auth reset for ${user.username}`);
};

module.exports = { status, appSetup, appVerify, disable, adminList, adminReset, loginSecondStep, methodOf };

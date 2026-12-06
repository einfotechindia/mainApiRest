// Multi Login — extra logins of one account (diamondAdmin page /app/multiLogin, like the reference site's "Multi Login Account").
//
// Flow in short:
//   1. The parent (agent / master / … , any account that is not a client) creates a multi login: username, name, password,
//      privileges, and its own Transaction Code as proof.                                     → create
//   2. The page lists them with the U / S / P buttons: U = name + privileges, S = lock / unlock, P = new password. Each needs
//      the parent's Transaction Code.                                                          → list, update, changeStatus, changePassword
//   3. The multi login signs in on the admin's normal login page: the page first tries the usual login API, and when that
//      says the user does not exist it calls multiLogin/login. The token it gets is the PARENT's token (same userId,
//      userType …) plus multiLoginId, so every existing API works without a change.             → login
//   4. On every request, Middlewares/VerifyToken.js sees multiLoginId in the token and asks Helpers/MultiLoginGuard.js:
//      is this multi login still active, is this its current session, and does one of its privileges allow this API?
//   5. Google Authenticator is off by default. The multi login turns it on itself (QR + one valid code); from then on its
//      login asks for the code. The parent can switch it off again for it (lost phone) with its Transaction Code.
//                                                                                              → authStatus, authSetup, authVerify, authReset
//
// Every function gets (loginData = req.loggedInUser, body, ip) and returns { status, message, data } (data may carry token).
// Nothing here returns or logs a password, a Transaction Code, a 2FA secret or a session token.
const bcrypt = require("bcrypt");
const crypto = require("crypto");
const jwt = require("jsonwebtoken");
const MultiLoginModel = require("../../Models/Diamond/MultiLogin.model");
const UserModel = require("../../Models/User/User.model");
const StaffModel = require("../../Models/Staff/Staff.model");
const SubAgentModel = require("../../Models/SubAgent/SubAgent.model");
const { client } = require("../../Helpers/RedisHelper");
const { verifyTOTP, generateSecret, verifySetupCode, markOtpUsed } = require("../../Helpers/TwoFactorAuth");
const MultiLoginGuard = require("../../Helpers/MultiLoginGuard");

const ok = (message, data) => ({ status: "success", message: message, data: data });
const fail = (message, data) => ({ status: "error", message: message, data: data });

const USERNAME_RULE = /^[a-zA-Z0-9_]{4,20}$/;
const NAME_RULE = /^[a-zA-Z0-9 ._-]{1,40}$/;
const SETUP_TTL = 600; // the Google Authenticator QR stays valid for 10 minutes
const MAX_WRONG = 5; // wrong passwords / Transaction Codes per 15 minutes before the next try is refused
const WRONG_WINDOW = 900;

// ───────────────────────── small helpers ─────────────────────────

// counts wrong tries in Redis; returns an error message once there were too many in the last 15 minutes
const tooManyWrong = async (key) => {
  const tries = Number(await client.get(key).catch(() => 0)) || 0;
  return tries >= MAX_WRONG ? "Too many wrong tries. Try again after 15 minutes." : null;
};
const countWrong = async (key) => {
  const count = await client.incr(key).catch(() => 0);
  if (count === 1) await client.expire(key, WRONG_WINDOW).catch(() => {});
};

// password: 6-30 characters with at least one letter and one number; both boxes must match
const passwordError = (password, confirmPassword) => {
  const text = `${password === undefined || password === null ? "" : password}`;
  if (text.length < 6 || text.length > 30) return "Password must be 6 to 30 characters";
  if (!/[a-zA-Z]/.test(text) || !/[0-9]/.test(text)) return "Password must have at least one letter and one number";
  if (text !== `${confirmPassword === undefined || confirmPassword === null ? "" : confirmPassword}`) return "Password and Confirm Password do not match";
  return null;
};

// { dashboard: true, junk: true, deposit: "yes" } -> { dashboard: true, deposit: false, … } (only known keys, only true counts)
const cleanPrivileges = (privileges) => {
  const clean = {};
  for (const key of MultiLoginGuard.PRIVILEGE_KEYS) clean[key] = !!(privileges && privileges[key] === true);
  return clean;
};

// who is asking: the parent itself, or a multi login of that parent (its token carries the parent's userId)
const actorOf = (loginData) => (loginData && loginData.multiLoginId ? loginData.multiLoginUsername : loginData && loginData.username);

// The account whose multi logins are managed is always the one in the token (the parent).
// A client can not have multi logins. A multi login may manage them only with "Login User creation"
// (the token check already refused the request otherwise), never its own entry, and never give more than it has.
const managerCheck = async (loginData) => {
  if (!loginData || !loginData.userId) return { error: "Unauthorized" };
  if (loginData.userType === "client") return { error: "Multi login is not available for clients" };
  let ownPrivileges = null;
  if (loginData.multiLoginId) {
    const self = await MultiLoginModel.findOne({ _id: loginData.multiLoginId, isDeleted: false }).lean();
    if (!self) return { error: "Unauthorized" };
    ownPrivileges = cleanPrivileges(self.privileges);
    if (!ownPrivileges.loginUserCreation) return { error: "You do not have permission for Login User creation" };
  }
  return { parentId: loginData.userId, ownPrivileges };
};

// a multi login can not hand out a privilege it does not have itself
const privilegesBeyondOwn = (privileges, ownPrivileges) => {
  if (!ownPrivileges) return null;
  const extra = MultiLoginGuard.PRIVILEGE_KEYS.filter((key) => privileges[key] && !ownPrivileges[key]);
  return extra.length ? `You can not give privileges you do not have: ${extra.map((key) => MultiLoginGuard.PRIVILEGE_LABELS[key]).join(", ")}` : null;
};

// the parent's Transaction Code (its transactionPassword, bcrypt) — with a limit on wrong tries
const checkTransactionCode = async (parentId, transactionCode) => {
  const key = `multiLogin:wrongTxn:${parentId}`;
  const blocked = await tooManyWrong(key);
  if (blocked) return blocked;
  if (!transactionCode) return "Transaction Code is required";
  const parent = await UserModel.findOne({ _id: parentId }, { transactionPassword: 1 }).lean();
  const matched = parent && parent.transactionPassword ? await bcrypt.compare(`${transactionCode}`, parent.transactionPassword) : false;
  if (!matched) {
    await countWrong(key);
    return "Invalid Transaction Code";
  }
  await client.del(key).catch(() => {});
  return null;
};

// one multi login of this parent (not deleted), or null
const findOwn = async (parentId, multiLoginId) => {
  if (!multiLoginId || !/^[a-f0-9]{24}$/i.test(`${multiLoginId}`)) return null;
  return MultiLoginModel.findOne({ _id: multiLoginId, parentId: parentId, isDeleted: false });
};

// the username must be free everywhere a login name lives: users, staff, sub agents and multi logins
const usernameTaken = async (username) => {
  const upper = username.toUpperCase();
  // users have no checkUsername field, so their username is matched ignoring case
  // (safe as a pattern: USERNAME_RULE allows only letters, numbers and _)
  const [user, staff, subAgent, multiLogin] = await Promise.all([
    UserModel.exists({ username: { $regex: `^${username}$`, $options: "i" } }),
    StaffModel.exists({ checkUsername: upper }),
    SubAgentModel.exists({ checkUsername: upper }),
    MultiLoginModel.exists({ checkUsername: upper }),
  ]);
  return !!(user || staff || subAgent || multiLogin);
};

// the row the page shows (no password / secret / token)
const rowOf = (login) => ({
  _id: login._id,
  username: login.username,
  name: login.name,
  status: login.status,
  isAuth: !!login.twoFactorEnabled,
  privileges: cleanPrivileges(login.privileges),
  lastLoginTime: login.lastLoginTime,
  createdAt: login.createdAt,
});

// ───────────────────────── page APIs (parent, or a multi login with "Login User creation") ─────────────────────────

// POST multiLogin/create { username, name, password, confirmPassword, privileges: { dashboard: true, … }, transactionCode }
const create = async (loginData, body) => {
  const manager = await managerCheck(loginData);
  if (manager.error) return fail(manager.error);
  const username = `${body.username || ""}`.trim();
  const name = `${body.name || ""}`.trim();
  if (!USERNAME_RULE.test(username)) return fail("Client ID must be 4 to 20 letters, numbers or _");
  if (!NAME_RULE.test(name)) return fail("Full Name is required (up to 40 letters / numbers)");
  const wrongPassword = passwordError(body.password, body.confirmPassword);
  if (wrongPassword) return fail(wrongPassword);
  const privileges = cleanPrivileges(body.privileges);
  if (!MultiLoginGuard.PRIVILEGE_KEYS.some((key) => privileges[key])) return fail("Select at least one privilege");
  const beyond = privilegesBeyondOwn(privileges, manager.ownPrivileges);
  if (beyond) return fail(beyond);
  const wrongCode = await checkTransactionCode(manager.parentId, body.transactionCode);
  if (wrongCode) return fail(wrongCode);
  if (await usernameTaken(username)) return fail("This Client ID is already taken");

  const parent = await UserModel.findOne({ _id: manager.parentId }, { username: 1, userType: 1 }).lean();
  if (!parent) return fail("Account not found");
  const login = new MultiLoginModel({
    username,
    checkUsername: username.toUpperCase(),
    name,
    password: `${body.password}`, // hashed by the model's pre-save hook
    parentId: parent._id,
    parentUsername: parent.username,
    parentUserType: parent.userType,
    privileges,
    createdBy: actorOf(loginData),
  });
  try {
    await login.save();
  } catch (error) {
    // two requests with the same name at the same moment: the unique index stops the second one
    if (error && error.code === 11000) return fail("This Client ID is already taken");
    throw error;
  }
  return ok("Multi login created", rowOf(login));
};

// POST multiLogin/list {}  — the parent's multi logins, newest first
const list = async (loginData) => {
  const manager = await managerCheck(loginData);
  if (manager.error) return fail(manager.error);
  const logins = await MultiLoginModel.find({ parentId: manager.parentId, isDeleted: false }).sort({ createdAt: -1 }).lean();
  return ok("Multi login list", { list: logins.map(rowOf), privileges: MultiLoginGuard.PRIVILEGES });
};

// POST multiLogin/update { multiLoginId, name, privileges, transactionCode }  — the "U" button
const update = async (loginData, body) => {
  const manager = await managerCheck(loginData);
  if (manager.error) return fail(manager.error);
  if (loginData.multiLoginId && `${loginData.multiLoginId}` === `${body.multiLoginId}`) return fail("You can not change your own login");
  const login = await findOwn(manager.parentId, body.multiLoginId);
  if (!login) return fail("Multi login not found");
  const name = `${body.name || ""}`.trim();
  if (!NAME_RULE.test(name)) return fail("Full Name is required (up to 40 letters / numbers)");
  const privileges = cleanPrivileges(body.privileges);
  if (!MultiLoginGuard.PRIVILEGE_KEYS.some((key) => privileges[key])) return fail("Select at least one privilege");
  const beyond = privilegesBeyondOwn(privileges, manager.ownPrivileges);
  if (beyond) return fail(beyond);
  const wrongCode = await checkTransactionCode(manager.parentId, body.transactionCode);
  if (wrongCode) return fail(wrongCode);
  login.name = name;
  login.privileges = privileges;
  login.markModified("privileges");
  login.updatedBy = actorOf(loginData);
  await login.save();
  // the token check reads privileges from this cache: drop it so the new privileges count from the next request
  await MultiLoginGuard.forgetSession(login._id);
  return ok("Multi login updated", rowOf(login));
};

// POST multiLogin/changeStatus { multiLoginId, status: 1 active | 0 locked, transactionCode }  — the "S" button
// Locking ends its session at once (the next request with the old token is refused).
const changeStatus = async (loginData, body) => {
  const manager = await managerCheck(loginData);
  if (manager.error) return fail(manager.error);
  if (loginData.multiLoginId && `${loginData.multiLoginId}` === `${body.multiLoginId}`) return fail("You can not change your own login");
  const login = await findOwn(manager.parentId, body.multiLoginId);
  if (!login) return fail("Multi login not found");
  const status = Number(body.status);
  if (status !== 0 && status !== 1) return fail("Status must be 1 (active) or 0 (locked)");
  const wrongCode = await checkTransactionCode(manager.parentId, body.transactionCode);
  if (wrongCode) return fail(wrongCode);
  login.status = status;
  if (status === 0) login.authenticateToken = null;
  login.updatedBy = actorOf(loginData);
  await login.save();
  await MultiLoginGuard.forgetSession(login._id);
  return ok(status === 1 ? "Multi login unlocked" : "Multi login locked", rowOf(login));
};

// POST multiLogin/changePassword { multiLoginId, password, confirmPassword, transactionCode }  — the "P" button
// A new password also ends its current session.
const changePassword = async (loginData, body) => {
  const manager = await managerCheck(loginData);
  if (manager.error) return fail(manager.error);
  if (loginData.multiLoginId && `${loginData.multiLoginId}` === `${body.multiLoginId}`) return fail("You can not change your own login");
  const login = await findOwn(manager.parentId, body.multiLoginId);
  if (!login) return fail("Multi login not found");
  const wrongPassword = passwordError(body.password, body.confirmPassword);
  if (wrongPassword) return fail(wrongPassword);
  const wrongCode = await checkTransactionCode(manager.parentId, body.transactionCode);
  if (wrongCode) return fail(wrongCode);
  login.password = `${body.password}`; // hashed by the pre-save hook
  login.authenticateToken = null;
  login.updatedBy = actorOf(loginData);
  await login.save();
  await MultiLoginGuard.forgetSession(login._id);
  return ok("Password changed", rowOf(login));
};

// POST multiLogin/authReset { multiLoginId, transactionCode }  — the parent switches Google Authenticator off for it (lost phone)
const authReset = async (loginData, body) => {
  const manager = await managerCheck(loginData);
  if (manager.error) return fail(manager.error);
  const login = await findOwn(manager.parentId, body.multiLoginId);
  if (!login) return fail("Multi login not found");
  if (!login.twoFactorEnabled) return fail("Google Authenticator is not on for this login");
  const wrongCode = await checkTransactionCode(manager.parentId, body.transactionCode);
  if (wrongCode) return fail(wrongCode);
  login.twoFactorEnabled = false;
  login.twoFactorSecret = null;
  login.updatedBy = actorOf(loginData);
  await login.save();
  return ok("Google Authenticator switched off for this login", rowOf(login));
};

// ───────────────────────── login (no token) ─────────────────────────

// POST multiLogin/login { username, password, otp? }
// Returns the same shape as the usual login (data + token) so the admin keeps working as it does for the parent,
// plus data.multiLogin = { username, name, privileges } for the menus. With Google Authenticator on and no code yet:
// data = { requires2FA: true } (the page then asks for the code and sends everything again).
const login = async (body, ip) => {
  const username = `${body.username || ""}`.trim();
  const password = `${body.password || ""}`;
  if (!username || !password) return fail("Username and password are required");
  // wrong passwords are counted per IP and per username, so neither a guesser nor a shared IP can try forever
  const ipKey = `multiLogin:wrongLogin:ip:${ip || "-"}`;
  const nameKey = `multiLogin:wrongLogin:user:${username.toUpperCase()}`;
  const blocked = (await tooManyWrong(ipKey)) || (await tooManyWrong(nameKey));
  if (blocked) return fail(blocked);

  const record = await MultiLoginModel.findOne({ checkUsername: username.toUpperCase(), isDeleted: false });
  const matched = record ? await bcrypt.compare(password, record.password) : false;
  if (!matched) {
    await countWrong(ipKey);
    await countWrong(nameKey);
    return fail("Invalid username or password");
  }
  if (record.status !== 1) return fail("Your login is locked. Contact your upline.");
  const parent = await UserModel.findOne({ _id: record.parentId }).lean();
  if (!parent || parent.isDeleted || Number(parent.status) !== 1) return fail("Your upline account is not active");
  if (parent.userType === "client") return fail("Multi login is not available for clients");

  if (record.twoFactorEnabled && record.twoFactorSecret) {
    const result = verifyTOTP({ userId: record._id, secret: record.twoFactorSecret, otpCode: body.otp ? `${body.otp}`.trim() : "" });
    if (result.requires2FA) return ok("2FA required", { requires2FA: true, method: "app" });
    if (!result.valid) return fail(result.error || "Invalid authenticator code");
  }
  await client.del(ipKey).catch(() => {});
  await client.del(nameKey).catch(() => {});

  // a new session: its authToken goes into the token and onto the record; an older token of this login stops working
  const authToken = crypto.createHash("sha256").update(`${crypto.randomBytes(16).toString("hex")}${record._id}${Date.now()}`).digest("hex");
  const deviceHash = crypto.createHash("sha256").update(`${ip || ""}`).digest("hex");
  // the parent's token fields, exactly as the usual login makes them, plus who the multi login is
  const token = jwt.sign(
    {
      userId: parent._id,
      username: parent.username,
      name: parent.name,
      userType: parent.userType,
      authToken: authToken,
      isDemoClient: false,
      creatorId: parent.creatorId,
      deviceHash: deviceHash,
      multiLoginId: `${record._id}`,
      multiLoginUsername: record.username,
      multiLoginName: record.name,
    },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRY }
  );
  record.authenticateToken = authToken;
  record.lastLoginTime = new Date();
  record.lastIp = ip || null;
  await record.save();
  await MultiLoginGuard.forgetSession(record._id);

  const privileges = cleanPrivileges(record.privileges);
  return ok("", {
    // the fields the admin reads from the usual login answer (the parent's account)
    username: parent.username,
    balance: parent.coins,
    userId: parent._id,
    userType: parent.userType,
    // true so the admin does not send the multi login to the parent's "change password" screen
    isPasswordChanged: true,
    userPriority: parent.userPriority,
    name: parent.name,
    parentId: parent.creatorId,
    casinoStatus: parent.casinoStatus,
    intCasinoStatus: parent.intCasinoStatus,
    matchShare: parent.userMatchShare,
    matchCommission: parent.userMatchCommission,
    sessionCommission: parent.userSessionCommission,
    casinoShare: parent.userCasinoShare,
    casinoCommission: parent.userCasinoCommission,
    multiLogin: { _id: record._id, username: record.username, name: record.name, privileges, isAuth: !!record.twoFactorEnabled },
    token: token,
  });
};

// ───────────────────────── for the multi login itself ─────────────────────────

const selfOf = async (loginData) => (loginData && loginData.multiLoginId ? MultiLoginModel.findOne({ _id: loginData.multiLoginId, isDeleted: false }) : null);

// POST multiLogin/me {}  — who am I and what may I open (the admin hides the other menus); { multiLogin: null } for a normal login
const me = async (loginData) => {
  if (!loginData || !loginData.multiLoginId) return ok("Not a multi login", { multiLogin: null });
  const self = await selfOf(loginData);
  if (!self) return fail("Multi login not found");
  return ok("Multi login", { multiLogin: { _id: self._id, username: self.username, name: self.name, privileges: cleanPrivileges(self.privileges), isAuth: !!self.twoFactorEnabled } });
};

// POST multiLogin/authSetup {}  — start Google Authenticator: a QR to scan (kept aside 10 minutes, nothing saved yet)
const authSetup = async (loginData) => {
  const self = await selfOf(loginData);
  if (!self) return fail("Only a multi login can do this");
  if (self.twoFactorEnabled) return fail("Google Authenticator is already on");
  const secretData = await generateSecret(self.username, process.env.TWO_FACTOR_ISSUER || "SecureAuth");
  await client.set(`multiLogin:authSetup:${self._id}`, secretData.secret, "EX", SETUP_TTL);
  return ok("Scan the QR code with Google Authenticator", { qrCode: secretData.qrCode, manualKey: secretData.secret, expiresIn: SETUP_TTL });
};

// POST multiLogin/authVerify { otpCode }  — one valid code from the app turns it on; from now on login asks for the code
const authVerify = async (loginData, body) => {
  const self = await selfOf(loginData);
  if (!self) return fail("Only a multi login can do this");
  if (self.twoFactorEnabled) return fail("Google Authenticator is already on");
  const secret = await client.get(`multiLogin:authSetup:${self._id}`);
  if (!secret) return fail("Setup expired. Please start again.");
  const code = `${body.otpCode || ""}`.trim();
  if (!verifySetupCode(secret, code)) return fail("Invalid code. Check Google Authenticator and try again.");
  self.twoFactorEnabled = true;
  self.twoFactorSecret = secret;
  await self.save();
  await client.del(`multiLogin:authSetup:${self._id}`);
  markOtpUsed(self._id, code);
  return ok("Google Authenticator is on", { isAuth: true });
};

module.exports = { create, list, update, changeStatus, changePassword, authReset, login, me, authSetup, authVerify };

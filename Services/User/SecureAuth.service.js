// Secure Auth (second step at login) for accounts of the User collection.
//   method "app"      : Google Authenticator (TOTP), secret kept in twoFactorSecret
//   method "telegram" : a 6 digit code sent by our Telegram bot to the chat the user connected
// One method at a time. Enabling needs a proof (a valid app code / the Telegram chat sending the Connection ID),
// disabling needs the login password and a current code. Nothing here returns or logs a secret, code or password.
const crypto = require("crypto");
const bcrypt = require("bcrypt");
const UserModel = require("../../Models/User/User.model");
const { client } = require("../../Helpers/RedisHelper");
const { verifyTOTP, generateSecret, verifySetupCode, markOtpUsed } = require("../../Helpers/TwoFactorAuth");
const Telegram = require("../../Helpers/TelegramBot");

const SETUP_TTL = 600;        // QR / Connection ID stay valid for 10 minutes
const CODE_TTL = 300;         // a Telegram code is valid for 5 minutes
const CODE_RESEND_GAP = 45;   // seconds before a new Telegram code is sent
const CODE_MAX_TRIES = 5;
const PASSWORD_MAX_TRIES = 5; // wrong passwords per 15 minutes
const CHAT_MAX_TRIES = 10;    // Connection IDs one Telegram chat may try per 10 minutes

const ok = (message, data) => ({ status: "success", message: message, data: data });
const fail = (message, data) => ({ status: "error", message: message, data: data });

const keyOf = {
  appSetup: (userId) => `secureAuth:appSetup:${userId}`,
  connect: (id) => `secureAuth:tgConnect:${id}`,
  connectOfUser: (userId) => `secureAuth:tgConnectUser:${userId}`,
  code: (purpose, userId) => `secureAuth:tgCode:${purpose}:${userId}`,
  password: (userId) => `secureAuth:pw:${userId}`,
  chat: (chatId) => `secureAuth:tgChat:${chatId}`,
};

const sha = (value) => crypto.createHash("sha256").update(`${value}`).digest("hex");
const sameText = (a, b) => {
  const left = Buffer.from(`${a}`), right = Buffer.from(`${b}`);
  return left.length === right.length && crypto.timingSafeEqual(left, right);
};

const methodOf = (user) => {
  if (!user || !user.twoFactorEnabled) return null;
  if (user.twoFactorMethod === "telegram" && user.telegramChatId) return "telegram";
  if (user.twoFactorSecret) return "app"; // also the accounts enabled before twoFactorMethod existed
  return null;
};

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

// ───────────────────────── Telegram codes ─────────────────────────
const sendTelegramCode = async (user, purpose) => {
  const key = keyOf.code(purpose, user._id);
  const saved = await client.get(key);
  if (saved) {
    const data = JSON.parse(saved);
    if (Date.now() - data.sentAt < CODE_RESEND_GAP * 1000) return true; // the last code is still on its way
  }
  const code = `${crypto.randomInt(0, 1000000)}`.padStart(6, "0");
  await client.set(key, JSON.stringify({ hash: sha(`${user._id}:${code}`), tries: 0, sentAt: Date.now() }), "EX", CODE_TTL);
  const text = purpose === "disable"
    ? `${code} is your code to turn OFF Secure Auth for ${user.username}. Valid for 5 minutes. If this was not you, change your password now.`
    : `${code} is your login code for ${user.username}. Valid for 5 minutes. Do not share it with anyone.`;
  const sent = await Telegram.sendMessage(user.telegramChatId, text);
  if (!sent) await client.del(key);
  return sent;
};

const checkTelegramCode = async (user, purpose, otp) => {
  const key = keyOf.code(purpose, user._id);
  const saved = await client.get(key);
  if (!saved) return "Code expired. Request a new code.";
  const data = JSON.parse(saved);
  if (data.tries >= CODE_MAX_TRIES) { await client.del(key); return "Too many wrong codes. Request a new code."; }
  if (!sameText(data.hash, sha(`${user._id}:${`${otp}`.trim()}`))) {
    const ttl = Number(await client.ttl(key));
    await client.set(key, JSON.stringify({ ...data, tries: data.tries + 1 }), "EX", ttl > 0 ? ttl : CODE_TTL);
    return "Invalid code";
  }
  await client.del(key);
  return null;
};

// ───────────────────────── login (called from UserLogin after the password matched) ─────────────────────────
// returns { passed: true } | { requires2FA: true, method } | { error }
const loginSecondStep = async (user, otp) => {
  const method = methodOf(user);
  if (!method) return { passed: true };
  if (method === "telegram") {
    if (!otp) {
      const sent = await sendTelegramCode(user, "login");
      if (!sent) return { error: "Could not send the code to your Telegram. Please try again." };
      return { requires2FA: true, method: "telegram" };
    }
    const problem = await checkTelegramCode(user, "login", otp);
    return problem ? { error: problem } : { passed: true };
  }
  const result = verifyTOTP({ userId: user._id, secret: user.twoFactorSecret, otpCode: otp });
  if (result.requires2FA) return { requires2FA: true, method: "app" };
  if (result.error) return { error: result.error };
  return { passed: true };
};

// ───────────────────────── page APIs ─────────────────────────
const status = async (loginData) => {
  const user = await findUser(loginData);
  if (!user) return fail("user not found");
  return ok("Secure Auth status", {
    enabled: Boolean(methodOf(user)),
    method: methodOf(user),
    telegramAvailable: Telegram.isConfigured(),
    botUsername: Telegram.isConfigured() ? Telegram.botUsername() : "",
  });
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
  await UserModel.updateOne({ _id: user._id }, { $set: { twoFactorEnabled: true, twoFactorSecret: secret, twoFactorMethod: "app", telegramChatId: null } });
  await client.del(keyOf.appSetup(user._id));
  markOtpUsed(user._id, `${body.otpCode}`.trim());
  return ok("Secure Auth enabled with Google Authenticator", { enabled: true, method: "app" });
};

const telegramConnect = async (loginData, body) => {
  const blocked = notAllowed(loginData); if (blocked) return blocked;
  if (!Telegram.isConfigured()) return fail("Telegram is not available right now");
  const user = await findUser(loginData);
  if (!user) return fail("user not found");
  if (methodOf(user)) return fail("Secure Auth is already enabled");
  const wrong = await checkPassword(user, body.password); if (wrong) return wrong;

  const old = await client.get(keyOf.connectOfUser(user._id));
  if (old) await client.del(keyOf.connect(old));
  let connectionId = "";
  for (let attempt = 0; attempt < 5 && !connectionId; attempt++) {
    const candidate = `${crypto.randomInt(10000000, 100000000)}`;
    const taken = await client.set(keyOf.connect(candidate), `${user._id}`, "NX", "EX", SETUP_TTL);
    if (taken) connectionId = candidate;
  }
  if (!connectionId) return fail("Please try again");
  await client.set(keyOf.connectOfUser(user._id), connectionId, "EX", SETUP_TTL);
  return ok("Send this Connection ID to our Telegram bot", {
    connectionId: connectionId,
    botUsername: Telegram.botUsername(),
    botLink: `https://t.me/${Telegram.botUsername()}?start=${connectionId}`,
    expiresIn: SETUP_TTL,
  });
};

const disable = async (loginData, body) => {
  const blocked = notAllowed(loginData); if (blocked) return blocked;
  const user = await findUser(loginData);
  if (!user) return fail("user not found");
  const method = methodOf(user);
  if (!method) return fail("Secure Auth is not enabled");
  const wrong = await checkPassword(user, body.password); if (wrong) return wrong;
  const otp = body.otpCode ? `${body.otpCode}`.trim() : "";
  if (method === "telegram") {
    if (!otp) {
      const sent = await sendTelegramCode(user, "disable");
      return sent ? ok("Code sent to your Telegram", { codeSent: true, method: "telegram" }) : fail("Could not send the code to your Telegram. Please try again.");
    }
    const problem = await checkTelegramCode(user, "disable", otp);
    if (problem) return fail(problem);
  } else {
    if (!otp) return ok("Enter the code from Google Authenticator", { codeRequired: true, method: "app" });
    const result = verifyTOTP({ userId: user._id, secret: user.twoFactorSecret, otpCode: otp });
    if (!result.valid) return fail(result.error || "Invalid authenticator code");
  }
  await clearSecureAuth(user);
  if (method === "telegram") Telegram.sendMessage(user.telegramChatId, `Secure Auth was turned OFF for ${user.username}.`);
  return ok("Secure Auth disabled", { enabled: false, method: null });
};

const clearSecureAuth = async (user) => {
  await UserModel.updateOne({ _id: user._id }, { $set: { twoFactorEnabled: false, twoFactorSecret: null, twoFactorMethod: null, telegramChatId: null } });
  await client.del(keyOf.code("login", user._id));
  await client.del(keyOf.code("disable", user._id));
  await client.del(keyOf.appSetup(user._id));
};

// owner only (operating panel): who has Secure Auth on. No secret, no chat id goes out.
const adminList = async (loginData, body) => {
  if (!loginData || loginData.userType !== "owner") return fail("Only owner can see Secure Auth users");
  const where = { twoFactorEnabled: true };
  const search = `${body && body.username ? body.username : ""}`.trim().replace(/[^a-zA-Z0-9_.-]/g, "");
  if (search) where.checkUsername = { $regex: search.toUpperCase() };
  const users = await UserModel.find(where, { username: 1, name: 1, userType: 1, twoFactorEnabled: 1, twoFactorMethod: 1, twoFactorSecret: 1, telegramChatId: 1, status: 1 }).sort({ username: 1 }).limit(500).lean();
  const list = users.filter((user) => methodOf(user)).map((user) => ({ username: user.username, name: user.name, userType: user.userType, status: user.status, method: methodOf(user) }));
  return ok("Secure Auth users", { list: list, total: list.length });
};

// owner only: a user who lost the phone / the Telegram account
const adminReset = async (loginData, body) => {
  if (!loginData || loginData.userType !== "owner") return fail("Only owner can reset Secure Auth");
  const username = `${body.username || ""}`.trim();
  if (!username) return fail("username is required");
  const user = await UserModel.findOne({ $or: [{ username: username }, { checkUsername: username.toUpperCase() }] }).lean();
  if (!user) return fail("user not found");
  if (!methodOf(user)) return fail("Secure Auth is not enabled for this user");
  const method = methodOf(user);
  await clearSecureAuth(user);
  if (method === "telegram") Telegram.sendMessage(user.telegramChatId, `Secure Auth was turned OFF for ${user.username} by the admin.`);
  console.log(`[secureAuth] reset for ${user.username} by ${loginData.username}`);
  return ok(`Secure Auth reset for ${user.username}`);
};

// ───────────────────────── Telegram bot ─────────────────────────
const HELP_TEXT = "To connect, open the Secure Auth page of your account, choose 'Enable using Telegram', and send the Connection ID here like this:\n/connect 12345678";

const handleTelegramUpdate = async (update) => {
  const message = update && update.message ? update.message : null;
  if (!message || !message.chat || message.chat.type !== "private" || typeof message.text !== "string") return;
  const chatId = `${message.chat.id}`;
  const match = message.text.trim().match(/^(?:\/start|\/connect)?(?:@\w+)?\s*(\d{8})$/i);
  if (!match) { await Telegram.sendMessage(chatId, HELP_TEXT); return; }

  const tries = await client.incr(keyOf.chat(chatId));
  if (tries === 1) await client.expire(keyOf.chat(chatId), 600);
  if (tries > CHAT_MAX_TRIES) { await Telegram.sendMessage(chatId, "Too many attempts. Please try again after 10 minutes."); return; }

  const connectionId = match[1];
  const userId = await client.get(keyOf.connect(connectionId));
  if (!userId) { await Telegram.sendMessage(chatId, "This Connection ID is wrong or expired. Get a new one from the Secure Auth page."); return; }
  const user = await UserModel.findOne({ _id: userId }).lean();
  if (!user || methodOf(user)) { await Telegram.sendMessage(chatId, "This Connection ID can not be used."); return; }
  await UserModel.updateOne({ _id: user._id }, { $set: { twoFactorEnabled: true, twoFactorMethod: "telegram", telegramChatId: chatId, twoFactorSecret: null } });
  await client.del(keyOf.connect(connectionId));
  await client.del(keyOf.connectOfUser(user._id));
  await client.del(keyOf.chat(chatId));
  await Telegram.sendMessage(chatId, `Connected. Secure Auth is now ON for ${user.username}. From now on your login code will come here.`);
};

// Without a public URL (local / no webhook): long polling, one process at a time (redis lock).
let pollingStarted = false;
const startTelegramPolling = () => {
  if (pollingStarted || process.env.TELEGRAM_POLLING !== "true" || !Telegram.isConfigured()) return;
  pollingStarted = true;
  const owner = `${process.pid}-${Date.now()}`;
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  (async () => {
    let offset = 0;
    let failures = 0; // failures in a row: each one doubles the pause (up to 5 minutes), so a limited bot is left alone
    for (;;) {
      try {
        const holder = await client.get("secureAuth:tgPoll");
        if (holder && holder !== owner) { await wait(15000); continue; }
        await client.set("secureAuth:tgPoll", owner, "EX", 60);
        const data = await Telegram.call("getUpdates", { offset: offset, timeout: 25, allowed_updates: ["message"] }, 35000);
        for (const update of data && Array.isArray(data.result) ? data.result : []) {
          offset = update.update_id + 1;
          try { await handleTelegramUpdate(update); } catch (error) { console.log("[secureAuth] telegram update failed:", error.message); }
        }
        // health of the poller, readable without the process log: redis key secureAuth:tgPollState
        await client.set("secureAuth:tgPollState", JSON.stringify({ ok: true, at: new Date().toISOString(), updates: data && Array.isArray(data.result) ? data.result.length : 0 }), "EX", 3600);
        failures = 0;
        await wait(1000); // never a tight loop, whatever Telegram answers
      } catch (error) {
        // 429: Telegram says how long to stay away (retry_after seconds)
        const retryAfter = Number(error && error.response && error.response.data && error.response.data.parameters ? error.response.data.parameters.retry_after : 0);
        console.log("[secureAuth] telegram polling:", Telegram.failText(error));
        try { await client.set("secureAuth:tgPollState", JSON.stringify({ ok: false, at: new Date().toISOString(), error: Telegram.failText(error) }), "EX", 3600); } catch (_) { /* redis down: nothing to record */ }
        failures += 1;
        const backoff = Math.min(300, 15 * Math.pow(2, failures - 1));
        await wait(Math.max(retryAfter + 2, backoff) * 1000);
      }
    }
  })();
};

module.exports = { status, appSetup, appVerify, telegramConnect, disable, adminList, adminReset, loginSecondStep, handleTelegramUpdate, startTelegramPolling, methodOf };

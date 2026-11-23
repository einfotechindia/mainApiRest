// Secure Auth end to end on a throw-away user (a copy of C1000 under another name, removed at the end). Local DB only.
// Telegram is a local stand-in server, no real message is sent.
//   node test/secureAuth.test.js
process.chdir(require("path").join(__dirname, ".."));
require("dotenv").config();
const http = require("http");
const crypto = require("crypto");

const sent = []; // messages our code asked "Telegram" to send
const fakeTelegram = http.createServer((req, res) => {
  let raw = "";
  req.on("data", (chunk) => { raw += chunk; });
  req.on("end", () => {
    const body = raw ? JSON.parse(raw) : {};
    if (req.url.endsWith("/sendMessage")) {
      if (fakeTelegram.down) { res.writeHead(500, { "Content-Type": "application/json" }); return res.end(JSON.stringify({ ok: false })); }
      sent.push(body);
    }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: true, result: [] }));
  });
});

(async () => {
  await new Promise((resolve) => fakeTelegram.listen(0, "127.0.0.1", resolve));
  process.env.TELEGRAM_API_BASE = `http://127.0.0.1:${fakeTelegram.address().port}`;
  process.env.TELEGRAM_BOT_TOKEN = "TEST";
  process.env.TELEGRAM_BOT_USERNAME = "secure_auth_test_bot";
  process.env.TELEGRAM_POLLING = "false";

  const mongoose = require("mongoose");
  const bcrypt = require("bcrypt");
  const speakeasy = require("speakeasy");
  const UserModel = require("../Models/User/User.model");
  const { client } = require("../Helpers/RedisHelper");
  const service = require("../Services/User/SecureAuth.service");
  const UserService = require("../Services/User/User.service");

  await mongoose.connect(process.env.DATABASE_URL, { serverSelectionTimeoutMS: 8000 });
  if (!/localhost|127\.0\.0\.1/.test(String(process.env.DATABASE_URL))) { console.log("local database only"); process.exit(1); }

  let failed = 0;
  const check = (name, ok, extra = "") => { if (!ok) failed++; console.log(ok ? "OK    " : "WRONG ", name, ok ? "" : extra); };
  const source = await UserModel.findOne({ username: "C1000" }).lean();
  const id = new mongoose.Types.ObjectId();
  const username = "SATEST" + Date.now();
  const password = crypto.randomBytes(9).toString("hex");
  await UserModel.collection.insertOne({ ...source, _id: id, userId: id, username, checkUsername: username.toUpperCase(), password: await bcrypt.hash(password, 10), coins: 0, twoFactorEnabled: false, twoFactorSecret: null, twoFactorMethod: null, telegramChatId: null, authenticateToken: "" });
  const me = { userId: `${id}`, username, userType: "client", isDemoClient: false };
  const chatId = 777000111;
  const lastCode = () => { const text = sent.length ? sent[sent.length - 1].text : ""; const found = text.match(/^(\d{6}) /); return found ? found[1] : ""; };
  const login = (otp) => new Promise((resolve) => {
    const res = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { resolve(body); return this; }, send(body) { resolve(typeof body === "string" ? JSON.parse(body) : body); return this; }, setHeader() {}, set() { return this; }, header() { return this; }, cookie() { return this; } };
    const body = { username, password, isClient: true, host: "http://localhost:3001" };
    if (otp) body.otpCode = otp;
    UserService.UserLogin({ body, headers: { "user-agent": "Mozilla/5.0 (Macintosh) secure-auth-test", accept: "application/json", "accept-language": "en", origin: "http://localhost:3001", host: "localhost:5001" }, ip: "127.0.0.1", connection: { remoteAddress: "127.0.0.1" }, socket: { remoteAddress: "127.0.0.1" } }, res);
  });
  const loggedIn = (body) => Boolean(body && body.error === false && body.token);
  const stored = () => UserModel.findOne({ _id: id }, { twoFactorEnabled: 1, twoFactorSecret: 1, twoFactorMethod: 1, telegramChatId: 1 }).lean();

  try {
    let r = await service.status(me);
    check("status: disabled at the start", r.data.enabled === false && r.data.telegramAvailable === true);
    check("login without Secure Auth works", loggedIn(await login()));
    check("demo ID can not enable", (await service.appSetup({ ...me, isDemoClient: true })).status === "error");

    // ── Google Authenticator ──
    // app codes change every 30s: start early in a step so the whole block runs inside it
    while ((Date.now() / 1000) % 30 > 8) await new Promise((resolve) => setTimeout(resolve, 500));
    const stepTime = Math.floor(Date.now() / 1000);
    const setup = await service.appSetup(me);
    check("app setup gives a QR and a key", setup.status === "success" && /^data:image\/png/.test(setup.data.qrCode) && setup.data.manualKey.length >= 16);
    check("account untouched until a code is verified", (await stored()).twoFactorEnabled === false && !(await stored()).twoFactorSecret);
    check("wrong app code refused", (await service.appVerify(me, { otpCode: "000000" })).status === "error");
    const codeNow = () => speakeasy.totp({ secret: setup.data.manualKey, encoding: "base32", time: stepTime });
    r = await service.appVerify(me, { otpCode: codeNow() });
    check("right app code enables", r.status === "success" && (await stored()).twoFactorMethod === "app");
    check("second setup refused while enabled", (await service.appSetup(me)).status === "error" && (await service.telegramConnect(me, { password })).status === "error");
    r = await login();
    check("login now asks for the app code", r.error === false && r.data && r.data.requires2FA === true && r.data.method === "app" && !r.token);
    check("login with a wrong app code refused", (await login("123123")).error === true);
    check("login with the code used at setup refused (replay)", (await login(codeNow())).error === true);
    const next = speakeasy.totp({ secret: setup.data.manualKey, encoding: "base32", time: stepTime + 30 });
    check("login with a fresh app code works", loggedIn(await login(next)));
    check("disable with a wrong password refused", (await service.disable(me, { password: "wrong-one", otpCode: next })).status === "error");
    check("disable without a code asks for it", (await service.disable(me, { password })).data.codeRequired === true && (await stored()).twoFactorEnabled === true);
    check("disable with a used code refused", (await service.disable(me, { password, otpCode: next })).status === "error");
    await UserModel.updateOne({ _id: id }, { $set: { twoFactorMethod: null } }); // an account enabled before the method field existed
    check("older account (no method saved) still counts as app", (await service.status(me)).data.method === "app");
    const later = speakeasy.totp({ secret: setup.data.manualKey, encoding: "base32", time: stepTime - 30 });
    r = await service.disable(me, { password, otpCode: later });
    check("disable with password + code works", r.status === "success" && (await stored()).twoFactorEnabled === false && !(await stored()).twoFactorSecret, r.message);
    check("login works again without a code", loggedIn(await login()));

    // ── Telegram ──
    check("connect with a wrong password refused", (await service.telegramConnect(me, { password: "wrong-one" })).status === "error");
    const connect = await service.telegramConnect(me, { password });
    check("connect gives an 8 digit Connection ID and the bot link", connect.status === "success" && /^\d{8}$/.test(connect.data.connectionId) && connect.data.botLink.endsWith(`?start=${connect.data.connectionId}`));
    await service.handleTelegramUpdate({ message: { chat: { id: chatId, type: "private" }, text: "hello" } });
    check("bot answers other text with help, nothing enabled", /Connection ID/.test(sent[sent.length - 1].text) && (await stored()).twoFactorEnabled === false);
    await service.handleTelegramUpdate({ message: { chat: { id: chatId, type: "private" }, text: "/connect 00000000" } });
    check("wrong Connection ID refused", /wrong or expired/.test(sent[sent.length - 1].text) && (await stored()).twoFactorEnabled === false);
    await service.handleTelegramUpdate({ message: { chat: { id: -100123, type: "group" }, text: `/connect ${connect.data.connectionId}` } });
    check("a group chat can not connect", (await stored()).twoFactorEnabled === false);
    const second = await service.telegramConnect(me, { password });
    await service.handleTelegramUpdate({ message: { chat: { id: chatId, type: "private" }, text: `/connect ${connect.data.connectionId}` } });
    check("an older Connection ID stops working when a new one is made", (await stored()).twoFactorEnabled === false);
    await service.handleTelegramUpdate({ message: { chat: { id: chatId, type: "private" }, text: `/start ${second.data.connectionId}` } });
    let saved = await stored();
    check("right Connection ID connects the chat", saved.twoFactorEnabled === true && saved.twoFactorMethod === "telegram" && saved.telegramChatId === `${chatId}` && /Connected/.test(sent[sent.length - 1].text));
    await service.handleTelegramUpdate({ message: { chat: { id: 999, type: "private" }, text: `/connect ${second.data.connectionId}` } });
    check("the Connection ID works once", (await stored()).telegramChatId === `${chatId}`);

    const before = sent.length;
    r = await login();
    check("login asks for the Telegram code and sends it to the chat", r.data && r.data.requires2FA === true && r.data.method === "telegram" && sent.length === before + 1 && `${sent[sent.length - 1].chat_id}` === `${chatId}` && lastCode().length === 6);
    const code = lastCode();
    await login();
    check("asking again within 45s does not send another code", sent.length === before + 1);
    const wrongCode = code === "111111" ? "222222" : "111111";
    check("login with a wrong Telegram code refused", (await login(wrongCode)).error === true);
    check("login with the Telegram code works", loggedIn(await login(code)));
    check("the same Telegram code does not work twice", (await login(code)).error === true);
    for (let i = 0; i < 2; i++) await client.del(`secureAuth:tgCode:login:${id}`);
    await login(); const lockCode = lastCode();
    for (let i = 0; i < 5; i++) await login(lockCode === "111111" ? "222222" : "111111");
    check("after 5 wrong codes even the right one is refused", (await login(lockCode)).error === true);

    fakeTelegram.down = true;
    await client.del(`secureAuth:tgCode:login:${id}`);
    r = await login();
    check("Telegram down: login says the code could not be sent (no token)", r.error === true && !r.token);
    fakeTelegram.down = false;

    r = await service.disable(me, { password });
    check("disable sends a code to Telegram first", r.data && r.data.codeSent === true && /turn OFF/.test(sent[sent.length - 1].text) && (await stored()).twoFactorEnabled === true);
    r = await service.disable(me, { password, otpCode: lastCode() });
    saved = await stored();
    check("disable with password + Telegram code works", r.status === "success" && saved.twoFactorEnabled === false && saved.telegramChatId === null);
    check("login works again without a code", loggedIn(await login()));

    // ── owner reset, wrong password limit ──
    const again = await service.telegramConnect(me, { password });
    await service.handleTelegramUpdate({ message: { chat: { id: chatId, type: "private" }, text: again.data.connectionId } });
    check("a bare Connection ID also connects", (await stored()).twoFactorEnabled === true);
    check("a client can not reset someone", (await service.adminReset(me, { username })).status === "error");
    check("a client can not see the list", (await service.adminList(me, {})).status === "error");
    const listed = await service.adminList({ userId: "x", username: "owner-test", userType: "owner" }, { username });
    check("owner list shows the user and its method, nothing secret", listed.data.total === 1 && listed.data.list[0].method === "telegram" && !/Secret|ChatId|password/i.test(JSON.stringify(listed.data)));
    r = await service.adminReset({ userId: "x", username: "owner-test", userType: "owner" }, { username });
    check("owner reset clears Secure Auth and tells the Telegram chat", r.status === "success" && (await stored()).twoFactorEnabled === false && /by the admin/.test(sent[sent.length - 1].text));
    check("after the reset the user is off the list", (await service.adminList({ userId: "x", username: "owner-test", userType: "owner" }, { username })).data.total === 0);
    for (let i = 0; i < 5; i++) await service.telegramConnect(me, { password: "wrong-one" });
    check("after 5 wrong passwords the right one is refused for a while", (await service.telegramConnect(me, { password })).status === "error");
    check("no code or password went out in any reply", !JSON.stringify([setup.message, connect.message, r]).includes(password));
  } catch (error) {
    failed++; console.log("test crashed:", error);
  } finally {
    await UserModel.collection.deleteOne({ _id: id });
    const keys = await client.keys(`secureAuth:*${id}*`);
    for (const key of keys) await client.del(key);
    await client.del(`secureAuth:tgChat:${chatId}`); await client.del("secureAuth:tgChat:999");
    console.log(failed ? `FAILED: ${failed}` : "all passed", "| test user removed:", !(await UserModel.findOne({ _id: id })));
    process.exit(failed ? 1 : 0);
  }
})();

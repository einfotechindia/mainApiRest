// Secure Auth end to end on a throw-away user (a copy of C1000 under another name, removed at the end). Local DB only.
//   node test/secureAuth.test.js
process.chdir(require("path").join(__dirname, ".."));
require("dotenv").config();
const http = require("http");
const crypto = require("crypto");

(async () => {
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
  await UserModel.collection.insertOne({ ...source, _id: id, userId: id, username, checkUsername: username.toUpperCase(), password: await bcrypt.hash(password, 10), coins: 0, twoFactorEnabled: false, twoFactorSecret: null, twoFactorMethod: null, authenticateToken: "" });
  const me = { userId: `${id}`, username, userType: "client", isDemoClient: false };
  const login = (otp) => new Promise((resolve) => {
    const res = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { resolve(body); return this; }, send(body) { resolve(typeof body === "string" ? JSON.parse(body) : body); return this; }, setHeader() {}, set() { return this; }, header() { return this; }, cookie() { return this; } };
    const body = { username, password, isClient: true, host: "http://localhost:3001" };
    if (otp) body.otpCode = otp;
    UserService.UserLogin({ body, headers: { "user-agent": "Mozilla/5.0 (Macintosh) secure-auth-test", accept: "application/json", "accept-language": "en", origin: "http://localhost:3001", host: "localhost:5001" }, ip: "127.0.0.1", connection: { remoteAddress: "127.0.0.1" }, socket: { remoteAddress: "127.0.0.1" } }, res);
  });
  const loggedIn = (body) => Boolean(body && body.error === false && body.token);
  const stored = () => UserModel.findOne({ _id: id }, { twoFactorEnabled: 1, twoFactorSecret: 1, twoFactorMethod: 1 }).lean();

  try {
    let r = await service.status(me);
    check("status: disabled at the start", r.data.enabled === false && r.data.method === null);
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
    check("second setup refused while enabled", (await service.appSetup(me)).status === "error");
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

    // ── owner list / reset, wrong password limit ──
    const setup2 = await service.appSetup(me);
    await service.appVerify(me, { otpCode: speakeasy.totp({ secret: setup2.data.manualKey, encoding: "base32" }) });
    check("enabled again for the owner checks", (await stored()).twoFactorEnabled === true);
    check("a client can not reset someone", (await service.adminReset(me, { username })).status === "error");
    check("a client can not see the list", (await service.adminList(me, {})).status === "error");
    const listed = await service.adminList({ userId: "x", username: "owner-test", userType: "owner" }, { username });
    check("owner list shows the user and its method, nothing secret", listed.data.total === 1 && listed.data.list[0].method === "app" && !/Secret|password/i.test(JSON.stringify(listed.data)));
    r = await service.adminReset({ userId: "x", username: "owner-test", userType: "owner" }, { username });
    check("owner reset clears Secure Auth", r.status === "success" && (await stored()).twoFactorEnabled === false && !(await stored()).twoFactorSecret);
    check("after the reset the user is off the list", (await service.adminList({ userId: "x", username: "owner-test", userType: "owner" }, { username })).data.total === 0);
    check("login works again without a code", loggedIn(await login()));
    const setup3 = await service.appSetup(me);
    await service.appVerify(me, { otpCode: speakeasy.totp({ secret: setup3.data.manualKey, encoding: "base32" }) });
    for (let i = 0; i < 5; i++) await service.disable(me, { password: "wrong-one", otpCode: "123456" });
    check("after 5 wrong passwords the right one is refused for a while", (await service.disable(me, { password })).status === "error");
    check("no password went out in any reply", !JSON.stringify([setup.message, r, listed]).includes(password));
  } catch (error) {
    failed++; console.log("test crashed:", error);
  } finally {
    await UserModel.collection.deleteOne({ _id: id });
    const keys = await client.keys(`secureAuth:*${id}*`);
    for (const key of keys) await client.del(key);
    console.log(failed ? `FAILED: ${failed}` : "all passed", "| test user removed:", !(await UserModel.findOne({ _id: id })));
    process.exit(failed ? 1 : 0);
  }
})();

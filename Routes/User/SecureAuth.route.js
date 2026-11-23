// /v1/secureAuth : second step at login (Google Authenticator or Telegram) for the client site
const express = require("express");
const { verifyToken } = require("../../Middlewares/VerifyToken");
const { rateLimit } = require("../../Middlewares/routeRateLimit");
const router = express.Router();
const SecureAuthController = require("../../Controllers/User/secureAuth.controller");

router.post("/status", verifyToken, SecureAuthController.status);
router.post("/app/setup", verifyToken, rateLimit(5, 300, "secureAuthAppSetup"), SecureAuthController.appSetup);
router.post("/app/verify", verifyToken, rateLimit(10, 300, "secureAuthAppVerify"), SecureAuthController.appVerify);
router.post("/telegram/connect", verifyToken, rateLimit(5, 300, "secureAuthTgConnect"), SecureAuthController.telegramConnect);
router.post("/disable", verifyToken, rateLimit(10, 300, "secureAuthDisable"), SecureAuthController.disable);
router.post("/adminList", verifyToken, rateLimit(60, 60, "secureAuthAdminList"), SecureAuthController.adminList);
router.post("/adminReset", verifyToken, rateLimit(20, 60, "secureAuthAdminReset"), SecureAuthController.adminReset);
// called by Telegram (no login token): guarded by the webhook secret header
router.post("/telegram/webhook", SecureAuthController.telegramWebhook);

module.exports = router;

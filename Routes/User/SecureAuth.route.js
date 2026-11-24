// /v1/secureAuth : second step at login (Google Authenticator) for the client site
const express = require("express");
const { verifyToken } = require("../../Middlewares/VerifyToken");
const { rateLimit } = require("../../Middlewares/routeRateLimit");
const router = express.Router();
const SecureAuthController = require("../../Controllers/User/secureAuth.controller");

router.post("/status", verifyToken, SecureAuthController.status);
router.post("/app/setup", verifyToken, rateLimit(5, 300, "secureAuthAppSetup"), SecureAuthController.appSetup);
router.post("/app/verify", verifyToken, rateLimit(10, 300, "secureAuthAppVerify"), SecureAuthController.appVerify);
router.post("/disable", verifyToken, rateLimit(10, 300, "secureAuthDisable"), SecureAuthController.disable);
router.post("/adminList", verifyToken, rateLimit(60, 60, "secureAuthAdminList"), SecureAuthController.adminList);
router.post("/adminReset", verifyToken, rateLimit(20, 60, "secureAuthAdminReset"), SecureAuthController.adminReset);

module.exports = router;

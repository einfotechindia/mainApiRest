// Manual casino result (rounds the provider never declared). Mounted at /v1/casinoManualResult.
// Owner and staff only; staff need the "diamondCasinoDeclare" permission (see API_PERMISSION_MAP in Middlewares/VerifyToken.js).
const express = require("express");
const { verifyToken, isOwnerAndStaff } = require("../../Middlewares/VerifyToken");
const router = express.Router();
const controller = require("../../Controllers/diamondCasino/casinoManualResult.controller");

router.post("/manualPendingRounds", verifyToken, isOwnerAndStaff, controller.manualPendingRounds);
router.post("/manualRoundDetail", verifyToken, isOwnerAndStaff, controller.manualRoundDetail);
router.post("/manualProviderRetry", verifyToken, isOwnerAndStaff, controller.manualProviderRetry);
router.post("/manualPreview", verifyToken, isOwnerAndStaff, controller.manualPreview);
router.post("/manualDeclare", verifyToken, isOwnerAndStaff, controller.manualDeclare);
router.post("/manualHistory", verifyToken, isOwnerAndStaff, controller.manualHistory);

module.exports = router;

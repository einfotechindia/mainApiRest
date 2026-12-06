const express = require("express");
const router = express.Router();
const { centerPanelAuth } = require("../../Middlewares/CenterPanelAuth");
const { verifyToken, isOwnerAndStaff } = require("../../Middlewares/VerifyToken");
const C = require("../../Controllers/CenterPanel/CenterPanel.controller");

// Staff Panel: View logs (normal JWT auth)
router.post("/logs", verifyToken, isOwnerAndStaff, C.GetCenterPanelLogs);
// Staff Panel: which CenterPanel operations this site takes (on / off per decision)
router.post("/setting", verifyToken, isOwnerAndStaff, C.GetCenterPanelSetting);
router.post("/settingSave", verifyToken, isOwnerAndStaff, C.SaveCenterPanelSetting);

// CenterPanel Secured APIs (HMAC-SHA256)
router.post("/fancyDecision", centerPanelAuth, C.FancyDecision);
router.post("/fancyRollback", centerPanelAuth, C.FancyRollback);
router.post("/cancelFancy", centerPanelAuth, C.CancelFancy);
router.post("/betfairDecisionManual", centerPanelAuth, C.BetfairDecisionManual);
router.post("/bookmakerDecision", centerPanelAuth, C.BookmakerDecision);
router.post("/betsDelete", centerPanelAuth, C.BetsDelete);
router.post("/eventWiseCheckupReport", centerPanelAuth, C.eventWiseCheckupReport);
router.post("/betfairDecisionAutomatic", centerPanelAuth, C.BetfairDecisionAutomatic);

router.post("/betfairMarketDecision", centerPanelAuth, C.BetfairMarketDecision);
router.post("/bookmakerOddsAutomatic", centerPanelAuth, C.BookmakerOddsAutomatic);
router.post("/fancyAutomaticDecision", centerPanelAuth, C.FancyAutomaticDecision);
router.post("/eventHealthReport", centerPanelAuth, C.EventHealthReport);

module.exports = router;

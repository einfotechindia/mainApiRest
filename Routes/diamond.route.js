const express = require("express");
const { verifyToken } = require("../Middlewares/VerifyToken");
const router = express.Router();
const diamondController = require("../Controllers/Diamond/diamond.controller");

router.post(
  "/depositWithdrawTotal",
  verifyToken,
  diamondController.depositWithdrawTotal
);

router.post(
  "/userListNew",
  verifyToken,
  diamondController.userListNew
);

router.post(
  "/blockInternationalCasinoProviders",
  verifyToken,
  diamondController.blockInternationalCasinoProviders
);

router.post(
  "/getInternationalCasinoBlockMarket",
  verifyToken,
  diamondController.getInternationalCasinoBlockMarket
);


router.post(
  "/diamondDepositWithdraw",
  verifyToken,
  diamondController.diamondDepositWithdraw
);


router.post(
  "/diamondSettlement",
  verifyToken,
  diamondController.diamondSettlement
);


router.post(
  "/diamondBalanceSheet",
  verifyToken,
  diamondController.diamondBalanceSheet
);


router.post(
  "/diamondDashboard",
  verifyToken,
  diamondController.diamondDashboard
);


router.post(
  "/diamondAccountStatement",
  verifyToken,
  diamondController.diamondAccountStatement
);


// client's Account Statement page: statement by report type (Services/Reports/diamond.service.js)
router.post(
  "/clientStatementByReportType",
  verifyToken,
  (req, res) => require("../Services/Reports/diamond.service").clientStatementByReportType(req, res)
);


// Account Statement page (diamondAdmin /app/report/accountstatement): entries of crickTransaction with filters
router.post("/accountStatementReport", verifyToken, diamondController.accountStatementReport);

// Current Bets page (diamondAdmin /app/reports/currentbets): open bets of my downline from the 5 bet lists
router.post("/currentBets", verifyToken, diamondController.currentBets);

// Secure Auth page (diamondAdmin): login password first, then the Google Authenticator QR
router.post("/secureAuthSetup", verifyToken, diamondController.secureAuthSetup);

// Game Report page (diamondAdmin /app/reports/gamereport): games of the date range, then client / master totals
router.post("/gameReportList", verifyToken, diamondController.gameReportList);
router.post("/gameReport", verifyToken, diamondController.gameReport);

// Total Profit Loss page (diamondAdmin /app/reports/totalprofitloss): sports / casino / third party blocks
router.post("/totalProfitLoss", verifyToken, diamondController.totalProfitLoss);

// User Register Detail page (diamondAdmin /app/reports/userregisterdetail): clients of my downline with deposits / balances
router.post("/userRegisterDetail", verifyToken, diamondController.userRegisterDetail);
// score of the super over / cricket casino round (vendor answer cached 2s in Redis)
router.post("/casinoScore", verifyToken, diamondController.casinoScore);
// operating panel: set one video URL (base + eventId / casino type) or the video type on every casino (owner only)
router.post("/casinoVideoBulkUpdate", verifyToken, diamondController.casinoVideoBulkUpdate);
// operating panel: download every casino as JSON / replace the whole casino list from such a file (owner only)
router.post("/casinoListExport", verifyToken, diamondController.casinoListExport);
router.post("/casinoListImport", verifyToken, diamondController.casinoListImport);

// Multi Login (diamondAdmin /app/multiLogin) — see Services/Reports/multiLogin.service.js for the whole flow.
// Managing (parent, or a multi login with "Login User creation"):
router.post("/multiLogin/create", verifyToken, diamondController.multiLoginCreate);
router.post("/multiLogin/list", verifyToken, diamondController.multiLoginList);
router.post("/multiLogin/update", verifyToken, diamondController.multiLoginUpdate);
router.post("/multiLogin/changeStatus", verifyToken, diamondController.multiLoginChangeStatus);
router.post("/multiLogin/changePassword", verifyToken, diamondController.multiLoginChangePassword);
router.post("/multiLogin/authReset", verifyToken, diamondController.multiLoginAuthReset);
// For the multi login itself (its privileges, its own Google Authenticator):
router.post("/multiLogin/me", verifyToken, diamondController.multiLoginMe);
router.post("/multiLogin/authSetup", verifyToken, diamondController.multiLoginAuthSetup);
router.post("/multiLogin/authVerify", verifyToken, diamondController.multiLoginAuthVerify);
// Sign in (no token yet; wrong tries are limited inside the service)
router.post("/multiLogin/login", diamondController.multiLoginLogin);


// without verification
router.post(
  "/getUndeclareBetsListGroupwise",
  diamondController.getUndeclareBetsListGroupwise
);





module.exports = router;

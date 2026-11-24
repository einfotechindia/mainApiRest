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


// without verification
router.post(
  "/getUndeclareBetsListGroupwise",
  diamondController.getUndeclareBetsListGroupwise
);





module.exports = router;

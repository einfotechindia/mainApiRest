const express = require("express");
const { verifyToken } = require("../../Middlewares/VerifyToken");
const router = express.Router();
const matkaController = require("../../Controllers/matka/Matka.Controller");
const matkaResultController = require("../../Controllers/matka/matkaResult.controller");


router.post("/createMatka", verifyToken, matkaController.createMatka);
router.post("/updateMatka", verifyToken, matkaController.updateMatka);
router.post("/getMatkaList", verifyToken, matkaController.getMatkaList);
router.post(
  "/getMatkaByMatkaEventId",
  verifyToken,
  matkaController.getMatkaByMatkaEventId
);
router.post("/matkaPlaceBet", verifyToken, matkaController.matkaPlaceBet);
router.post("/matkaBetList", verifyToken, matkaController.matkaBetList);
router.post(
  "/matkaGameTypeList",
  verifyToken,
  matkaController.matkaGameTypeList
);
router.post("/deleteMatkaBets", verifyToken, matkaController.deleteMatkaBets);
router.post(
  "/dayWiseMatkaReport",
  verifyToken,
  matkaController.dayWiseMatkaReport
);
router.post("/countMatkaBets", verifyToken, matkaController.countMatkaBets);
router.post(
  "/getProfitLossPosMatka",
  verifyToken,
  matkaController.getProfitLossPosMatka
);
router.post("/updateMatkaTypes", verifyToken, matkaController.updateMatkaTypes);
// operating panel: add a new game type (owner / staff)
router.post("/createMatkaGameType", verifyToken, matkaController.createMatkaGameType);
router.post(
  "/getResultPanelList",
  verifyToken,
  matkaController.getResultPanelList
);

router.post(
  "/matkaReportByUser",
  verifyToken,
  matkaController.matkaReportByUser
);

router.post(
  "/matkaBetDelete",
  verifyToken,
  matkaController.matkaBetDelete
);

router.post(
  "/matkaBetCancel",
  verifyToken,
  matkaController.matkaBetCancel
);


// operating panel: download the matka list / matka game types as JSON, or replace the whole list from such a file (owner only)
router.post("/matkaListExport", verifyToken, matkaController.matkaListExport);
router.post("/matkaListImport", verifyToken, matkaController.matkaListImport);
router.post("/matkaGameTypeExport", verifyToken, matkaController.matkaGameTypeExport);
router.post("/matkaGameTypeImport", verifyToken, matkaController.matkaGameTypeImport);
// resultController
router.post("/matkaResult", verifyToken, matkaResultController.matkaResult);




module.exports = router;

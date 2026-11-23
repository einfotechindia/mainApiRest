// End-to-end check of manual declare with a round that costs nothing: a copy of C1000's last settled roulette12 bet is
// inserted under a made-up round id, the round is CANCELLED (stake back, profit/loss 0) through the service, and then
// the copy and everything written for that round id is removed again. Local DB only.
//   node test/casino/manualResultDeclare.test.js
process.chdir(require("path").join(__dirname, "../.."));
require("dotenv").config();
const mongoose = require("mongoose");
const service = require("../../Services/DiamondCasino/CasinoManualResult.service");
const casinoBetModel = require("../../Models/BetsList/CasinoBetsList.model");
const TransactionLogModel = require("../../Models/TransactionLog.model");
const StatementModel = require("../../Models/Statement.model");
const CasinoManualResultModel = require("../../Models/Casino/CasinoManualResult.model");
const UserModel = require("../../Models/User/User.model");
const { client } = require("../../Helpers/RedisHelper");

(async () => {
  await mongoose.connect(process.env.DATABASE_URL, { serverSelectionTimeoutMS: 8000 });
  if (!/localhost|127\.0\.0\.1/.test(String(process.env.DATABASE_URL))) { console.log("local database only"); process.exit(1); }
  const source = await casinoBetModel.findOne({ "userInfo.username": "C1000", casinoType: "roulette12", isDeclare: 1 }).sort({ _id: -1 }).lean();
  const roundId = "MANUALTEST" + Date.now();
  const user = { userId: "test-runner", username: "test-runner", userType: "owner" };
  const coinsOf = async () => (await UserModel.findOne({ userId: source.clientId }, { coins: 1 }).lean()).coins;
  const before = await coinsOf();
  let failed = 0;
  const check = (name, ok, extra = "") => { if (!ok) failed++; console.log(ok ? "OK    " : "WRONG ", name, extra); };
  try {
    const copy = { ...source, _id: new mongoose.Types.ObjectId(), roundId, isDeclare: 0, isPartiallyDeclare: 0, profitLoss: 0, result: "", showResult: "", createdAt: Date.now() - 10 * 60 * 1000 };
    delete copy.resultDetails;
    await casinoBetModel.collection.insertOne(copy);

    const young = await casinoBetModel.collection.insertOne({ ...copy, _id: new mongoose.Types.ObjectId(), roundId: roundId + "Y", createdAt: Date.now() });
    const preview = await service.preview({ roundId, void: true }, user);
    check("preview (cancel round)", preview.status == "success" && preview.data.summary.clientProfitLoss == 0, JSON.stringify(preview.data && preview.data.summary));

    const password = process.env.CASINO_MANUAL_RESULT_PASSWORD || process.env.BETS_DELETE_PASSWORD;
    const wrongHash = await service.declare({ roundId, void: true, previewHash: "0".repeat(64), password }, user, "");
    check("declare with another preview hash is refused", wrongHash.status == "error", wrongHash.message);
    const tooYoung = await service.declare({ roundId: roundId + "Y", void: true, previewHash: "0".repeat(64), password }, user, "");
    check("declare of a round with a fresh bet is refused", tooYoung.status == "error", tooYoung.message);
    await casinoBetModel.collection.deleteOne({ _id: young.insertedId });

    const declared = await service.declare({ roundId, void: true, previewHash: preview.data.previewHash, password, remark: "automated test" }, user, "127.0.0.1");
    check("declare (cancel round)", declared.status == "success", declared.message);
    const after = await casinoBetModel.findOne({ roundId }).lean();
    check("bet settled with 0", after && Number(after.isDeclare) == 1 && Number(after.profitLoss) == 0 && after.resultDetails && after.resultDetails.manualVoid === true, `isDeclare ${after && after.isDeclare} profitLoss ${after && after.profitLoss} show "${after && after.showResult}"`);
    const again = await service.declare({ roundId, void: true, previewHash: preview.data.previewHash, password }, user, "");
    check("second declare of the same round is refused", again.status == "error", again.message);
    const audit = await CasinoManualResultModel.findOne({ roundId }).lean();
    check("audit row written", !!audit && audit.mode == "void" && audit.settled === true, audit ? `by ${audit.declaredBy.username}, bets ${audit.betsCount}` : "");
    check("client coins unchanged", (await coinsOf()) == before, `${before} -> ${await coinsOf()}`);
  } finally {
    await casinoBetModel.collection.deleteMany({ roundId: { $in: [roundId, roundId + "Y"] } });
    await TransactionLogModel.deleteMany({ marketId: roundId });
    await StatementModel.deleteMany({ marketId: roundId });
    await mongoose.connection.db.collection("cricktransactionlogs").deleteMany({ marketId: roundId });
    await CasinoManualResultModel.deleteMany({ roundId });
    try { await client.srem("diamondUndeclaredRoundId", roundId); } catch (error) { /* nothing to clean */ }
    console.log("test round removed; coins now", await coinsOf(), "(before", before + ")");
  }
  console.log(failed ? `FAILED ${failed}` : "ALL OK");
  process.exit(failed ? 1 : 0);
})();

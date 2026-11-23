// Cards-only manual result through the service, on throwaway copies of C1000's own settled bets (local DB only):
//   1. preview with the round's real cards must give the amount the bet was really settled at
//   2. cards that cannot decide a bet are refused
//   3. a full declare with cards that return the stake (Baccarat 2 tie) settles the copy at 0 through the normal job
// Every copy and everything written for its round id is removed again.   node test/casino/manualResultCards.test.js
process.chdir(require("path").join(__dirname, "../.."));
require("dotenv").config();
const mongoose = require("mongoose");
const service = require("../../Services/DiamondCasino/CasinoManualResult.service");
const cardForms = require("../../Services/DiamondCasino/manualResult/cardForms");
const Bet = require("../../Models/BetsList/CasinoBetsList.model");
const TransactionLogModel = require("../../Models/TransactionLog.model");
const StatementModel = require("../../Models/Statement.model");
const CasinoManualResultModel = require("../../Models/Casino/CasinoManualResult.model");
const UserModel = require("../../Models/User/User.model");

(async () => {
  await mongoose.connect(process.env.DATABASE_URL, { serverSelectionTimeoutMS: 8000 });
  if (!/localhost|127\.0\.0\.1/.test(String(process.env.DATABASE_URL))) { console.log("local database only"); process.exit(1); }
  const user = { userId: "test-runner", username: "test-runner", userType: "owner" };
  const made = [];
  let failed = 0;
  const check = (name, ok, extra = "") => { if (!ok) failed++; console.log(ok ? "OK    " : "WRONG ", name, extra); };
  const copyOf = async (source, tag) => {
    const roundId = "MANUALCARDS" + tag + Date.now();
    const copy = { ...source, _id: new mongoose.Types.ObjectId(), roundId, isDeclare: 0, isPartiallyDeclare: 0, profitLoss: 0, result: "", showResult: "", createdAt: Date.now() - 10 * 60 * 1000 };
    delete copy.resultDetails;
    await Bet.collection.insertOne(copy);
    made.push(roundId);
    return roundId;
  };
  try {
    // 1. real cards -> the real amount
    for (const type of [...cardForms.types(), ...cardForms.legacyTypes()]) {
      const form = cardForms.get(type);
      const source = await Bet.findOne({ "userInfo.username": "C1000", casinoType: type, isDeclare: 1, "resultDetails.manual": { $ne: true }, [`resultDetails.${form.field}`]: { $exists: true } }).sort({ _id: -1 }).lean();
      if (!source) { console.log("  -   ", type, "no settled C1000 bet to copy"); continue; }
      const real = source.resultDetails;
      const roundId = await copyOf(source, type);
      const cards = form.number ? { number: parseInt(real[form.field], 10) } : { slots: String(real[form.field]).split(",").map((card) => card.trim()), win: form.win ? String(real.win) : undefined };
      const preview = await service.preview({ roundId, cards }, user);
      const row = preview.data ? preview.data.rows[0] : null;
      check(`${type}: ${source.playerName} by cards`, preview.status == "success" && row && (form.legacy || row.check == "cards") && Number(row.profitLoss) == Number(source.profitLoss), preview.status == "success" ? `${row.profitLoss} (provider settled ${source.profitLoss}) | shown "${preview.data.showResult}"` : preview.message);
    }

    // 2. undecided: 1 Card One-Day with two kings (the provider decides by suit)
    const teen1 = await Bet.findOne({ "userInfo.username": "C1000", casinoType: "teen1", sid: { $in: ["1", "2", 1, 2] }, isDeclare: 1 }).sort({ _id: -1 }).lean();
    if (teen1) {
      const roundId = await copyOf(teen1, "undecided");
      const preview = await service.preview({ roundId, cards: { slots: ["KSS", "KHH"] } }, user);
      check("teen1: equal ranks are undecided", preview.status == "success" && preview.data.blocked === true && preview.data.rows[0].check == "undecided", preview.data ? preview.data.warnings[0].slice(0, 70) : preview.message);
      const declared = await service.declare({ roundId, cards: { slots: ["KSS", "KHH"] }, previewHash: preview.data.previewHash, password: process.env.CASINO_MANUAL_RESULT_PASSWORD || process.env.BETS_DELETE_PASSWORD, acceptWarnings: true }, user, "");
      check("teen1: undecided cards cannot be declared", declared.status == "error", declared.message);
    } else console.log("  -    no teen1 main bet of C1000 to copy");
    const bad = made.length ? await service.preview({ roundId: made[0], cards: { slots: ["ZZZ"] } }, user) : { status: "error", message: "-" };
    check("a card that does not exist is refused", bad.status == "error", bad.message);

    // 3. full declare, zero effect: Baccarat 2, Player / Banker bet with a tie (stake back)
    const baccarat = await Bet.findOne({ "userInfo.username": "C1000", casinoType: "baccarat2", sid: { $in: ["1", "2", 1, 2] }, isDeclare: 1 }).sort({ _id: -1 }).lean();
    if (baccarat) {
      const coinsOf = async () => (await UserModel.findOne({ userId: baccarat.clientId }, { coins: 1 }).lean()).coins;
      const before = await coinsOf();
      const roundId = await copyOf(baccarat, "declare");
      const cards = { slots: ["KDD", "2CC", "8DD", "6SS", "", ""] }; // Player 8, Banker 8
      const preview = await service.preview({ roundId, cards }, user);
      check("baccarat2 tie: preview returns the stake", preview.status == "success" && preview.data.rows[0].profitLoss == 0 && preview.data.rows[0].check == "cards" && !preview.data.blocked, preview.data ? `shown "${preview.data.showResult}"` : preview.message);
      const declared = await service.declare({ roundId, cards, previewHash: preview.data.previewHash, password: process.env.CASINO_MANUAL_RESULT_PASSWORD || process.env.BETS_DELETE_PASSWORD, remark: "automated test", acceptWarnings: true }, user, "127.0.0.1");
      const after = await Bet.findOne({ roundId }).lean();
      check("baccarat2 tie: declared and settled by the normal job", declared.status == "success" && after && Number(after.isDeclare) == 1 && Number(after.profitLoss) == 0 && after.resultDetails.manualCards === true, `${declared.message} | cards saved "${after && after.resultDetails && after.resultDetails.cards}"`);
      check("client coins unchanged", (await coinsOf()) == before, `${before} -> ${await coinsOf()}`);
    } else console.log("  -    no baccarat2 Player / Banker bet of C1000 to copy");
  } finally {
    await Bet.collection.deleteMany({ roundId: { $in: made } });
    await TransactionLogModel.deleteMany({ marketId: { $in: made } });
    await StatementModel.deleteMany({ marketId: { $in: made } });
    await mongoose.connection.db.collection("cricktransactionlogs").deleteMany({ marketId: { $in: made } });
    await CasinoManualResultModel.deleteMany({ roundId: { $in: made } });
    console.log("removed", made.length, "test rounds");
  }
  console.log(failed ? `FAILED ${failed}` : "ALL OK");
  process.exit(failed ? 1 : 0);
})();

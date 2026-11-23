// casinoBetUndo guards (no bet is placed or removed by this test):
//   closed / old round, wrong casino, not a client, bad mode -> all refused
//   node test/casino/betUndo.test.js
process.chdir(require("path").join(__dirname, "../.."));
require("dotenv").config();
const mongoose = require("mongoose");
const { casinoBetUndo, casinoLastRoundBets } = require("../../Controllers/diamondCasino/casinoBetUndo.controller");
const casinoBetModel = require("../../Models/BetsList/CasinoBetsList.model");

const call = (handler, body, user) => new Promise((resolve) => {
  const res = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(data) { resolve(data); return this; }, send(data) { resolve(data); return this; } };
  handler({ body, loggedInUser: user }, res);
});

(async () => {
  if (mongoose.connection.readyState != 1) await mongoose.connect(process.env.DATABASE_URL, { serverSelectionTimeoutMS: 8000 });
  const bet = await casinoBetModel.findOne({ casinoType: "roulette12", isDeclare: 1 }).sort({ _id: -1 }).lean();
  const client = { userId: String(bet.clientId), userType: "client" };
  const before = await casinoBetModel.countDocuments({ clientId: bet.clientId });
  const cases = [
    ["old round (already declared)", { roundId: bet.roundId, eventId: 3092, casinoType: "roulette12", mode: "clear" }, client],
    ["round id that is not the live one", { roundId: "1", eventId: 3092, casinoType: "roulette12", mode: "undo" }, client],
    ["casino not on the list", { roundId: bet.roundId, eventId: 3081, casinoType: "lucky5", mode: "clear" }, client],
    ["casinoType does not match eventId", { roundId: bet.roundId, eventId: 3081, casinoType: "roulette12", mode: "clear" }, client],
    ["bad mode", { roundId: bet.roundId, eventId: 3092, casinoType: "roulette12", mode: "all" }, client],
    ["not a client", { roundId: bet.roundId, eventId: 3092, casinoType: "roulette12", mode: "clear" }, { userId: String(bet.clientId), userType: "agent" }],
  ];
  let failed = 0;
  for (const [name, body, user] of cases) {
    const out = await call(casinoBetUndo, body, user);
    const refused = out && out.error === true;
    if (!refused) failed++;
    console.log(refused ? "OK    " : "WRONG ", name, "->", out && out.message);
  }
  const after = await casinoBetModel.countDocuments({ clientId: bet.clientId });
  if (before != after) failed++;
  console.log(before == after ? "OK    " : "WRONG ", "no bet removed:", before, "->", after);
  const last = await call(casinoLastRoundBets, { roundId: "", eventId: 3092, casinoType: "roulette12" }, client);
  console.log(last && last.error === false ? "OK    " : "WRONG ", "last round bets:", last && last.data && last.data.roundId, (last.data.bets || []).length, "bets");
  console.log(failed ? `FAILED ${failed}` : "ALL OK");
  process.exit(failed ? 1 : 0);
})();

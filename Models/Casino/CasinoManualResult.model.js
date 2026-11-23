const mongoose = require("mongoose");
const Schema = mongoose.Schema;

// Audit log of every result given by hand (or round cancelled) from the manual result screen.
let CasinoManualResultSchema = new Schema(
  {
    roundId: { type: String, required: true, index: true },
    casinoType: { type: String, required: true },
    eventId: { type: Number, required: true },
    // "result" = a result was entered, "void" = round cancelled (stake back), "provider" = provider result fetched on retry
    mode: { type: String, enum: ["result", "void", "provider"], required: true },
    resultDetails: {},
    showResult: { type: String, default: "" },
    remark: { type: String, default: "" },
    betsCount: { type: Number, default: 0 },
    totalStake: { type: Number, default: 0 },
    // what the clients got in total (+ = clients won)
    clientProfitLoss: { type: Number, default: 0 },
    // per bet: what was shown in the preview and declared
    bets: [{ _id: false, betId: Schema.Types.ObjectId, username: String, playerName: String, betType: String, amount: Number, profitLoss: Number }],
    warnings: [String],
    settled: { type: Boolean, default: false },
    declaredBy: { userId: String, username: String, name: String, userType: String },
    ip: { type: String, default: "" },
    createdAt: { type: Number, default: () => Date.now(), index: true },
  },
  { versionKey: false }
);

module.exports = mongoose.model("CasinoManualResult", CasinoManualResultSchema, "CasinoManualResult");

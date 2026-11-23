// Manual result service, read-only part: pending rounds, round detail (form + examples) and the preview (dry run).
// Nothing is declared by this test.   node test/casino/manualResult.test.js [roundId]
process.chdir(require("path").join(__dirname, "../.."));
require("dotenv").config();
const mongoose = require("mongoose");
const service = require("../../Services/DiamondCasino/CasinoManualResult.service");

(async () => {
  await mongoose.connect(process.env.DATABASE_URL, { serverSelectionTimeoutMS: 8000 });
  const pending = await service.pendingRounds({ fromDate: "2020-01-01" });
  console.log("pending rounds:", pending.data.length);
  pending.data.slice(0, 15).forEach((round) => console.log("  ", round.roundId, round.casinoType, "bets", round.betsCount, "stake", round.totalStake, "age", round.ageMinutes + "m", round.canDeclare ? "" : "(not yet)", round.waitingSettlement ? "(waiting settlement)" : ""));
  const roundId = process.argv[2] || (pending.data.find((round) => round.canDeclare && !round.waitingSettlement) || {}).roundId;
  if (!roundId) { console.log("no round to look at"); process.exit(0); }
  const detail = await service.roundDetail({ roundId });
  if (detail.status != "success") { console.log("detail:", detail.message); process.exit(1); }
  const data = detail.data;
  console.log("\nround", data.roundId, data.casinoName, "| live:", data.isLive, "| bets:", data.summary.betsCount, "| form source:", data.form.source);
  console.log("fields:", data.form.fields.map((field) => field.name + (field.required ? "*" : "")).join(", "));
  data.form.examples.slice(0, 2).forEach((example) => console.log("example:", JSON.stringify(example.fields).slice(0, 260), "=>", example.showResult));
  const user = { userId: "test", username: "test" };
  const voided = await service.preview({ roundId, void: true }, user);
  console.log("\nvoid preview:", JSON.stringify(voided.data.summary));
  if (data.form.examples[0]) {
    const preview = await service.preview({ roundId, result: data.form.examples[0].fields }, user);
    console.log("preview with example 1:", preview.status, preview.message, preview.data ? JSON.stringify(preview.data.summary) : "", "| show:", preview.data && preview.data.showResult);
    (preview.data ? preview.data.rows : []).slice(0, 8).forEach((row) => console.log("  ", row.username, row.playerName, row.betType, row.amount, "=>", row.profitLoss, row.check, row.expected === undefined ? "" : "cards say " + row.expected));
    (preview.data ? preview.data.warnings : []).forEach((warning) => console.log("  WARNING:", warning));
  }
  const bad = await service.preview({ roundId, result: {} }, user);
  console.log("empty result:", bad.status, bad.message);
  const noPassword = await service.declare({ roundId, void: true, previewHash: voided.data.previewHash, password: "wrong-password" }, user, "");
  console.log("declare with a wrong password:", noPassword.status, noPassword.message);
  process.exit(0);
})();

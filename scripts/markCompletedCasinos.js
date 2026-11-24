// Sets isCompleted on the diamond casinos whose work is finished (page built, real bet placed, settlement checked).
// The flag can be changed afterwards from the operating panel (Diamond Casino list).
//   node scripts/markCompletedCasinos.js          -> shows what would change
//   node scripts/markCompletedCasinos.js apply    -> writes it
require("dotenv").config({ path: require("path").join(__dirname, "../.env") });
const mongoose = require("mongoose");
const DiamondCasinoList = require("../Models/Casino/DiamondCasinoList.model");
const { client } = require("../Helpers/RedisHelper");

const COMPLETED = [
  // rule-file casinos, real bet + settlement checked
  "trio", "trap", "teensin", "notenum", "lottcard", "ab3", "ab4", "race2", "cmeter1", "lucky7eu", "baccarat2", "worli2", "cricketv3",
  "baccarat", "dtl20", "poker20", "ab20", "dt6", "lucky7", "dt202", "superover", "lucky7eu2", "superover3", "teen120", "superover2",
  "ourroullete", "teen1", "race17", "patti2", "sicbo2", "teen6", "teen32", "sicbo", "dum10", "dt20", "poker6",
  // older-code casinos, real bet + settlement checked
  "3cardj", "cmatch20", "poker", "teen20b", "teenmuf", "teen20c", "teen33", "teen41", "teen42", "lucky15", "aaa2", "roulette11",
  "roulette13", "roulette12", "joker20", "teen3", "joker1", "joker120", "dolidana", "teenunique", "poison", "poison20", "queen",
  // real bet + settlement checked on 2026-11-24 (rule files added after the older code paid some bets wrongly, and two older-code casinos)
  "lucky5", "mogambo", "btable", "btable2", "teen20", "race20", "aaa", "card32eu", "goal2", "teen9", "Teen", "goal",
  // 2026-11-24 (later): abj moved to a rule file, teen8 Total / Any settle, worli and card32 bet through the page
  "abj", "teen8", "worli", "card32", "ballbyball",
];

(async () => {
  const apply = process.argv[2] === "apply";
  await mongoose.connect(process.env.DATABASE_URL, { serverSelectionTimeoutMS: 8000 });
  const all = await DiamondCasinoList.find({}, { eventId: 1, shortName: 1, isCompleted: 1 }).sort({ eventId: 1 }).lean();
  const missing = COMPLETED.filter((name) => !all.some((casino) => casino.shortName === name));
  const done = all.filter((casino) => COMPLETED.includes(casino.shortName));
  const pending = all.filter((casino) => !COMPLETED.includes(casino.shortName));
  console.log(`completed (${done.length}):`, done.map((casino) => casino.shortName).join(", "));
  console.log(`not completed (${pending.length}):`, pending.map((casino) => casino.shortName).join(", "));
  if (missing.length) console.log("in the list but not in the database:", missing.join(", "));
  if (apply) {
    await DiamondCasinoList.updateMany({ shortName: { $in: COMPLETED } }, { $set: { isCompleted: true } });
    await DiamondCasinoList.updateMany({ shortName: { $nin: COMPLETED } }, { $set: { isCompleted: false } });
    for (const casino of all) await client.del(`diamondCasinoList_${casino.eventId}`);
    await client.del("diamondCasinoList");
    console.log("written, cache cleared");
  } else {
    console.log("dry run: add 'apply' to write");
  }
  process.exit(0);
})();

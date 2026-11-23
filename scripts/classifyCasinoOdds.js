// Which diamond casinos have FIXED odds (the same back rate for a selection every time) and which have MOVING odds
// (rates change while the game runs, or the market has a lay side)? Custom odds (panel > Odds Setting) are only for
// the fixed ones. This script watches every casino's feed for a while and decides from what it sees.
//   node scripts/classifyCasinoOdds.js [passes=10] [secondsBetweenPasses=25]            -> report only
//   node scripts/classifyCasinoOdds.js 10 25 apply                                       -> also saves customOddsAllowed
//   node scripts/classifyCasinoOdds.js 20 12 apply only=teen32,dtl20                     -> just these casinos
// A casino seen in fewer than MIN_SAMPLES rounds is not trusted as "fixed" (too little to go on) and is not allowed.
// A casino is allowed only if: fixed odds seen, custom odds supported for it (Helpers/CasinoCustomOdds.js),
// and it is not in NEVER (the owner's own exclusions).
require("dotenv").config({ path: require("path").join(__dirname, "../.env") });
const axios = require("axios");
const fs = require("fs");
const mongoose = require("mongoose");
const DiamondCasinoList = require("../Models/Casino/DiamondCasinoList.model");
const { client } = require("../Helpers/RedisHelper");
const { feedSelections, customOddsSupported } = require("../Helpers/CasinoCustomOdds");

const MIN_SAMPLES = 5;
const NEVER = ["teen9", "Teen"]; // the owner said: rates move in Teenpatti Test and Teenpatti One Day
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// lay rate of the same selection, wherever the feed keeps it
const laySeen = (feed) => {
  let found = false;
  const look = (item) => {
    if (!item || typeof item !== "object") return;
    for (const field of ["l1", "l", "lay"]) if (Number(item[field]) > 0) found = true;
    for (const child of Array.isArray(item.odds) ? item.odds : []) { if (child && `${child.otype}`.toLowerCase() === "lay" && Number(child.odds) > 0) found = true; look(child); }
    for (const section of Array.isArray(item.section) ? item.section : []) look(section);
  };
  for (const listName of ["t2", "t3", "t4", "sub"]) for (const item of Array.isArray(feed[listName]) ? feed[listName] : []) look(item);
  return found;
};

(async () => {
  const passes = Number(process.argv[2]) || 10;
  const gap = Number(process.argv[3]) || 25;
  const apply = process.argv.includes("apply");
  await mongoose.connect(process.env.DATABASE_URL, { serverSelectionTimeoutMS: 8000 });
  const onlyArg = process.argv.find((value) => value.startsWith("only="));
  const only = onlyArg ? onlyArg.slice(5).split(",").map((value) => value.trim()).filter((value) => value) : [];
  const casinos = (await DiamondCasinoList.find({ isVirtual: { $ne: true } }, { eventId: 1, shortName: 1, name: 1, cacheURL: 1 }).sort({ eventId: 1 }).lean())
    .filter((casino) => only.length === 0 || only.includes(casino.shortName));
  const seen = {}; // shortName -> { rates: { key: Set }, names: {}, lay: bool, samples: n }
  for (let pass = 1; pass <= passes; pass++) {
    for (const casino of casinos) {
      if (!casino.cacheURL) continue;
      const record = seen[casino.shortName] || (seen[casino.shortName] = { rates: {}, names: {}, lay: false, samples: 0 });
      try {
        const body = (await axios.get(casino.cacheURL, { timeout: 7000 })).data;
        const feed = body && body.data && body.data.data ? body.data.data : null;
        if (feed && typeof feed === "object") {
          const list = feedSelections(feed).filter((item) => Number(item.rate) > 0);
          if (list.length > 0) record.samples += 1;
          for (const item of list) { (record.rates[item.key] || (record.rates[item.key] = new Set())).add(Number(item.rate)); record.names[item.key] = item.name; }
          if (laySeen(feed)) record.lay = true;
        }
      } catch (error) { /* a missed sample */ }
      await sleep(350); // the provider refuses a burst
    }
    console.log(`pass ${pass} of ${passes} done`);
    if (pass < passes) await sleep(gap * 1000);
  }

  const report = [];
  for (const casino of casinos) {
    const record = seen[casino.shortName] || { rates: {}, names: {}, lay: false, samples: 0 };
    const moving = Object.keys(record.rates).filter((key) => record.rates[key].size > 1);
    let kind = "no data";
    if (record.samples > 0) kind = record.lay || moving.length > 0 ? "moving" : "fixed";
    const example = moving.length > 0 ? `${record.names[moving[0]]}: ${[...record.rates[moving[0]]].slice(0, 5).join(" / ")}` : record.lay ? "has a lay side" : "";
    const enough = record.samples >= MIN_SAMPLES;
    const allowed = kind === "fixed" && enough && customOddsSupported(casino.shortName) && !NEVER.includes(casino.shortName);
    report.push({ eventId: casino.eventId, shortName: casino.shortName, name: casino.name, kind, samples: record.samples, selections: Object.keys(record.rates).length, example, allowed,
      why: allowed ? "" : kind === "no data" ? "no rates seen" : kind === "moving" ? "rates move" : !customOddsSupported(casino.shortName) ? "pays by its own table" : NEVER.includes(casino.shortName) ? "excluded by the owner" : "seen too few times to be sure" });
  }
  for (const row of report) console.log(`${row.allowed ? "ALLOW " : "no    "} ${String(row.eventId).padEnd(7)} ${row.shortName.padEnd(12)} ${row.kind.padEnd(8)} samples ${String(row.samples).padEnd(3)} ${row.why}${row.example ? ` (${row.example})` : ""}`);
  console.log(`\nallowed (${report.filter((row) => row.allowed).length}): ${report.filter((row) => row.allowed).map((row) => row.shortName).join(", ")}`);
  if (only.length === 0) fs.writeFileSync(require("path").join(__dirname, "casinoOddsReport.json"), JSON.stringify(report, null, 1));
  if (apply) {
    for (const row of report) {
      // a casino that showed no rates this time keeps what it had
      if (row.kind === "no data") continue;
      await DiamondCasinoList.updateOne({ eventId: row.eventId, shortName: row.shortName }, { $set: { customOddsAllowed: row.allowed } });
      await client.del(`diamondCasinoList_${row.eventId}`);
    }
    await client.del("diamondCasinoList");
    console.log("customOddsAllowed saved, cache cleared");
  }
  process.exit(0);
})();

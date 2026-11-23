// Cards-only manual result for the older-code casinos, checked against the provider:
//   the last real results of each casino are rebuilt from their cards alone (Services/DiamondCasino/manualResult/
//   legacyBuilders.js) and every field the builder produces must be identical to the provider's (spaces aside).
//   node test/casino/cardFormLegacy.test.js [casinoType ...]
process.chdir(require("path").join(__dirname, "../.."));
const axios = require("axios");
const cardForms = require("../../Services/DiamondCasino/manualResult/cardForms");

const get = async (url) => { for (let i = 0; i < 4; i++) { try { const d = (await axios.get(url, { timeout: 10000 })).data; if (d) return d; } catch (e) { } await new Promise((r) => setTimeout(r, 1200)); } return null; };
const tidy = (value) => String(value === undefined || value === null ? "" : value).replace(/\s+/g, " ").replace(/\s*([|#~:,])\s*/g, "$1").trim();

(async () => {
  const types = process.argv.length > 2 ? process.argv.slice(2) : cardForms.legacyTypes(true);
  const failedTypes = [];
  for (const type of types) {
    const form = cardForms.get(type, true);
    const feed = await get("https://casinoapi.tresting.com/v2/api/casinoData?casinoType=" + type);
    const list = feed && feed.data && feed.data.result ? (feed.data.result.res || feed.data.result) : [];
    let results = 0, same = 0, undecided = 0; const wrong = [];
    for (const row of (Array.isArray(list) ? list : []).slice(0, 10)) {
      await new Promise((r) => setTimeout(r, 150));
      const q = await get("https://casinoapi.tresting.com/v1/apiCalls?apiType=raviDiamondResultRoundWise&roundId=" + row.mid);
      const real = q && q.data && (q.data[0] || q.data.t1); if (!real || real[form.field] === undefined) continue;
      results++;
      let built;
      try {
        built = cardForms.build(type, form.number ? { number: parseInt(real[form.field], 10) } : { slots: String(real[form.field]).split(",").map((card) => card.trim()), win: form.win ? String(real.win) : undefined }, true);
      } catch (error) {
        if (error instanceof cardForms.Undecided) { undecided++; continue; }
        wrong.push(`${row.mid}: ${error.message} | ${String(real[form.field]).split(",").filter((c) => c != "1").join(",")}`); continue;
      }
      const differences = Object.keys(built).filter((key) => key != "builtForOlderCode" && tidy(built[key]) != tidy(real[key]));
      if (differences.length == 0) same++;
      else wrong.push(differences.map((key) => `${key}: built "${tidy(built[key])}" provider "${tidy(real[key])}"`).join(" ; ") + ` | ${String(real[form.field]).split(",").filter((c) => c != "1").join(",")}`);
    }
    const ok = results > 0 && same > 0 && wrong.length == 0;
    if (!ok) failedTypes.push(type);
    console.log(ok ? "PASS" : "FAIL", type.padEnd(11), `${results} real results | ${same} rebuilt identically | ${undecided} undecided` + (wrong.length ? ` | ${wrong.length} WRONG: ${wrong.slice(0, 2).join(" || ")}` : ""));
  }
  console.log(failedTypes.length ? `\nFAILED: ${failedTypes.join(", ")}` : "\nALL PASSED");
  process.exit(failedTypes.length ? 1 : 0);
})().catch((e) => { console.error("THREW", e); process.exit(1); });

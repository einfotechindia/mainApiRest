// Cards-only manual result, checked against the provider:
//   for every casino in Services/DiamondCasino/manualResult/cardForms.js, the last real results are rebuilt from their
//   cards alone (as the operator would pick them) and every live selection is settled both ways:
//     rule.settle(real provider result)   vs   rule.expect(cards-only result)   <- what a cards-only manual result pays
//   They must be equal for every bet the cards can decide. Nothing is saved.
//   node test/casino/cardForm.test.js [casinoType ...]
process.chdir(require("path").join(__dirname, "../.."));
const axios = require("axios");
const casinoRules = require("../../Services/DiamondCasino/casinoRules");
const cardForms = require("../../Services/DiamondCasino/manualResult/cardForms");

const get = async (url) => { for (let i = 0; i < 4; i++) { try { const d = (await axios.get(url, { timeout: 10000 })).data; if (d) return d; } catch (e) { } await new Promise((r) => setTimeout(r, 1200)); } return null; };
const amount = (x) => (x === null || x === undefined || Number.isNaN(Number(x)) ? 0 : Number(x));

(async () => {
  const types = process.argv.length > 2 ? process.argv.slice(2) : cardForms.types();
  let failed = 0;
  for (const type of types) {
    const rule = casinoRules.get(type);
    const form = cardForms.get(type);
    if (!rule || !form || typeof rule.expect != "function") { failed++; console.log("FAIL", type, "no rule / form / expect"); continue; }
    const feed = await get("https://casinoapi.tresting.com/v2/api/casinoData?casinoType=" + type);
    const feedData = feed && feed.data && feed.data.data;
    let parsed = null;
    try { parsed = feedData ? rule.parseFeed(rule.openFeedForTest(feedData)) : null; } catch (e) { parsed = null; }
    if (!parsed || !parsed.selections.length) { failed++; console.log("FAIL", type, "feed not available"); continue; }
    const list = (feed.data.result && (feed.data.result.res || feed.data.result)) || [];
    let results = 0, same = 0, undecided = 0, formatOff = 0; const wrong = [];
    for (const row of (Array.isArray(list) ? list : []).slice(0, 10)) {
      const q = await get("https://casinoapi.tresting.com/v1/apiCalls?apiType=raviDiamondResultRoundWise&roundId=" + row.mid);
      const real = q && q.data && (q.data[0] || q.data.t1); if (!real) continue;
      const realCards = String(real[form.field] === undefined ? "" : real[form.field]);
      let built;
      try {
        built = cardForms.build(type, form.number ? { number: parseInt(realCards || real.win, 10) } : { slots: realCards.split(",").map((card) => card.trim()), win: form.win ? String(real.win) : undefined });
      } catch (e) { wrong.push(`${row.mid}: cannot rebuild "${realCards}" win ${real.win} (${e.message})`); continue; }
      results++;
      if (!form.number && built[form.field] != realCards.split(",").map((card) => card.trim()).join(",")) formatOff++;
      const cardsOnly = { ...built, win: built.win === undefined ? "0" : built.win, manual: true, manualCards: true };
      for (const s of parsed.selections) for (const betType of (!rule.backOnly && s.lay > 0 ? ["L", "K"] : ["L"])) {
        const base = { isVirtual: false, casinoType: type, eventId: rule.eventId, betType, sid: s.sid, playerName: s.nat, betFor: rule.betForOf(s), amount: 100, profit: betType == "L" ? 98 : 100, loss: betType == "L" ? -100 : -98, odds: 1.98 };
        const byCards = rule.expect({ ...base }, cardsOnly);
        if (byCards === undefined || byCards === null) { undecided++; continue; }
        const byProvider = amount(rule.settle({ ...base, resultDetails: real, result: real.win }));
        if (Number(byCards) === byProvider) same++;
        else wrong.push(`${s.nat}/${betType}: cards ${byCards} provider ${byProvider} | ${realCards} | ${real.rdesc || real.newdesc || real.desc || real.win}`);
      }
    }
    const ok = results > 0 && same > 0 && wrong.length == 0 && formatOff == 0;
    if (!ok) failed++;
    console.log(ok ? "PASS" : "FAIL", type.padEnd(12), `${results} real results | ${same} bets equal | ${undecided} undecided by cards` + (formatOff ? ` | ${formatOff} card strings rebuilt differently` : "") + (wrong.length ? ` | ${wrong.length} WRONG: ${wrong.slice(0, 3).join(" || ")}` : ""));
  }
  console.log(failed ? `\n${failed} FAILED` : "\nALL PASSED");
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error("THREW", e); process.exit(1); });

// Generic test for a rule file:  node test/casino/ruleCasino.test.js <casinoType | path-to-rule-file>
//   1. odds check on every selection of the live feed (forced open with rule.openFeedForTest):
//      right payload accepted; wrong betFor / rate / round rejected; closed feed rejected
//   2. settlement of every selection (back, and lay where the feed has a lay rate) on the last real results:
//      rule.settle() must equal rule.expect() (the independent calculation)
//   3. rule.cases (hand-written situations)
process.chdir("/Users/shubhamgupta/Desktop/code/projects/main/api");
const path = require("path");
const root = process.cwd();
const axios = require("module").createRequire(root + "/package.json")("axios");
const svc = require(path.join(root, "Services/DiamondCasino/DiamondCasino.service"));
const { client } = require(path.join(root, "Helpers/RedisHelper"));
const arg = process.argv[2];
if (!arg) { console.log("usage: node test/casino/ruleCasino.test.js <casinoType | file>"); process.exit(1); }
const rule = arg.includes("/") || arg.endsWith(".js") ? require(path.resolve(arg)) : require(path.join(root, "Services/DiamondCasino/casinoRules", arg + ".js"));
let fail = 0; const ok = (name, cond, extra = "") => { if (!cond) fail++; console.log((cond ? "PASS " : "FAIL ") + name, extra); };
const get = async (u) => { for (let i = 0; i < 4; i++) { try { const d = (await axios.get(u, { timeout: 10000 })).data; if (d) return d; } catch (e) { } await new Promise((r) => setTimeout(r, 1200)); } return null; };
const amount = (x) => (x === null || x === undefined || Number.isNaN(Number(x)) ? 0 : Number(x));

(async () => {
  const type = rule.casinoType;
  const feed = await get("https://casinoapi.tresting.com/v2/api/casinoData?casinoType=" + (rule && rule.feedType ? rule.feedType : type));
  const feedData = feed && feed.data && feed.data.data;
  const parsedLive = feedData ? rule.parseFeed(feedData) : null;
  ok(`${type}: live feed parsed`, !!parsedLive && parsedLive.selections.length > 0, parsedLive ? parsedLive.selections.length + " selections, round " + parsedLive.roundId : "feed not available");
  if (!parsedLive) { console.log("\n1 FAILED"); process.exit(1); }

  // ---- 1. odds check
  const openRaw = () => ({ ...feed, data: { ...feed.data, data: rule.openFeedForTest(feedData) } });
  const parsed = rule.parseFeed(openRaw().data.data);
  const rounds = new Set();
  let bad = [];
  for (const s of parsed.selections) {
    const roundId = String(s.roundId ? s.roundId : parsed.roundId); rounds.add(roundId);
    const body = () => ({ roundId, sid: String(s.sid), rate: String(s.back), amount: 100, casinoType: type, eventId: String(rule.eventId), betFor: rule.betForOf(s), isLay: false, isLayBack: !rule.backOnly, layBackType: "back", ...(rule.testBody ? rule.testBody(s) : {}) });
    if (!s.open || !(s.back > 0)) { bad.push(`${s.sid}:${s.nat} not open after openFeedForTest`); continue; }
    const r = await svc.checkCasinoOddsByRule(rule, openRaw(), body(), {});
    const sids = r.data ? r.data.allOddsData.map((x) => String(x.sid)) : [];
    if (r.status != "success" || r.data.nat != s.nat || Number(r.data.rate) != Number(s.decimalOdds ? s.decimalOdds : s.back) || !sids.includes(String(s.sid)) || sids.includes("lose") != !!(rule.allCanLose && rule.allCanLose(s.market))) bad.push(`${s.sid}:${s.nat} -> ${r.message} [${sids.join()}]`);
    if ((await svc.checkCasinoOddsByRule(rule, openRaw(), { ...body(), betFor: "x" + body().betFor }, {})).status != "error") bad.push(`${s.sid} wrong betFor accepted`);
    if ((await svc.checkCasinoOddsByRule(rule, openRaw(), { ...body(), rate: String(s.back + 1) }, {})).status != "error") bad.push(`${s.sid} wrong rate accepted`);
    if ((await svc.checkCasinoOddsByRule(rule, openRaw(), { ...body(), roundId: roundId + "9" }, {})).status != "error") bad.push(`${s.sid} wrong round accepted`);
    if (rule.backOnly && (await svc.checkCasinoOddsByRule(rule, openRaw(), { ...body(), isLay: true, layBackType: "lay" }, {})).status != "error") bad.push(`${s.sid} lay accepted on a back-only game`);
  }
  ok(`${type}: odds check on ${parsed.selections.length} selections (right payload accepted; wrong betFor / rate / round rejected)`, bad.length == 0, bad.slice(0, 5).join(" | "));
  for (const rid of rounds) await client.srem("diamondUndeclaredRoundId", rid);
  const markets = {}; parsed.selections.forEach((s) => { (markets[s.market] = markets[s.market] || []).push(s.nat); });
  console.log("     markets:", Object.entries(markets).map(([m, n]) => `${m} (betFor ${JSON.stringify(rule.betForOf(parsed.selections.find((s) => s.market == m)))}${rule.allCanLose && rule.allCanLose(m) ? ", all can lose" : ""}): ${n.length > 6 ? n.slice(0, 5).join(", ") + ", … " + n.length : n.join(", ")}`).join(" || "));

  // ---- 2. settlement on real results
  const list = (feed.data.result && (feed.data.result.res || feed.data.result)) || [];
  let checked = 0, skipped = 0, mism = [], shown = [], results = 0;
  for (const row of (Array.isArray(list) ? list : []).slice(0, 10)) {
    const q = await get("https://casinoapi.tresting.com/v1/apiCalls?apiType=raviDiamondResultRoundWise&roundId=" + row.mid);
    const m = q && q.data && (q.data[0] || q.data.t1); if (!m) continue;
    results++; shown.push(String(rule.showResult(m)));
    for (const s of parsed.selections) for (const betType of (!rule.backOnly && s.lay > 0 ? ["L", "K"] : ["L"])) {
      const bet = { isVirtual: false, casinoType: type, eventId: rule.eventId, betType, sid: s.sid, playerName: s.nat, betFor: rule.betForOf(s), amount: 100, profit: betType == "L" ? 98 : 100, loss: betType == "L" ? -100 : -98, result: m.win, resultDetails: m, ...(rule.testBet ? rule.testBet(s) : {}) };
      const want = rule.expect ? rule.expect(bet, m) : undefined;
      if (want === undefined) { skipped++; continue; }
      const got = amount(rule.settle(bet)); checked++;
      if (got !== Number(want)) mism.push(`${s.nat}/${betType}: got ${got} want ${want} | ${m.card || m.cards || ""} | ${m.rdesc || m.newdesc || m.win}`);
    }
  }
  ok(`${type}: ${results} real results, ${checked} settlements == independent calculation (${skipped} not recomputed)`, results > 0 && checked > 0 && mism.length == 0, mism.slice(0, 6).join(" || "));
  ok(`${type}: result text`, shown.length > 0 && shown.every((x) => x && x != "undefined"), [...new Set(shown)].slice(0, 6).join(" ; "));

  // ---- 3. hand-written cases
  for (const c of rule.cases || []) { const got = amount(rule.settle({ isVirtual: false, casinoType: type, ...c.bet })); ok(`${type}: case "${c.name}"`, got === Number(c.want), `got ${got} want ${c.want}`); }
  ok(`${type}: has payload example and notes`, !!rule.payload && rule.payload.casinoType == type && Array.isArray(rule.notes) && rule.notes.length > 0);

  console.log(fail ? `\n${fail} FAILED` : "\nALL PASSED");
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error("THREW", e); process.exit(1); });

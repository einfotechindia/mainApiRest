// teen8 (Teenpatti Open): odds check on the live feed and settlement on real results
process.chdir("/Users/shubhamgupta/Desktop/code/projects/main/api");
const Module = require("module"), fs = require("fs"), path = require("path");
const root = process.cwd();
const axios = Module.createRequire(root + "/package.json")("axios");
const loadWithInternals = (rel, names) => {
  const file = path.join(root, rel);
  const m = new Module(file, module); m.filename = file; m.paths = Module._nodeModulePaths(path.dirname(file));
  m._compile(fs.readFileSync(file, "utf8") + `\n;module.exports.__t = { ${names.join(",")} };`, file);
  return m.exports;
};
const svc = require(path.join(root, "Services/DiamondCasino/DiamondCasino.service"));
const { client } = require(path.join(root, "Helpers/RedisHelper"));
const { selectionResult, showResultConvert } = loadWithInternals("Controllers/diamondCasino/diamondResult.Controller.js", ["selectionResult", "showResultConvert"]).__t;
const { expectAmount } = require("./expectSideBets");
let fail = 0; const ok = (name, cond, extra="") => { if (!cond) fail++; console.log((cond ? "PASS " : "FAIL ") + name, extra); };
const get = async (u) => { for (let i = 0; i < 4; i++) { try { const d = (await axios.get(u, { timeout: 10000 })).data; if (d) return d; } catch (e) { } await new Promise(r => setTimeout(r, 1200)); } return null; };

(async () => {
  const feed = await get("https://casinoapi.tresting.com/v2/api/casinoData?casinoType=teen8");
  const d = feed && feed.data && feed.data.data;
  if (!d || !d.t2) { ok("live feed", false, "not available"); process.exit(1); }
  const mid = String(d.t1[0].mid);
  const open = () => { const f = JSON.parse(JSON.stringify(feed)); f.data.data.t2.forEach((s) => { s.gstatus = "1"; if (!(Number(s.rate) > 0)) s.rate = "1.98"; }); return f; };
  // controller sets isLayBack false / layBackType back for teen8
  const body = (s, o = {}) => ({ roundId:mid, sid:String(s.sid), rate:String(s.rate), amount:100, casinoType:"teen8", eventId:"3049", betFor:s.nation, isLay:false, isLayBack:false, layBackType:"back", ...o });
  let bad = [];
  for (const s of open().data.data.t2) {
    const r = await svc.checkCasinoOdds(open(), body(s), {});
    const allowed = Number(s.sid) <= 16;
    if (allowed && (r.status != "success" || r.data.nat != s.nation || r.data.allOddsData.map(x => String(x.sid)).join() != s.sid + ",lose")) bad.push(s.sid + ":" + s.nation + " " + r.message);
    if (!allowed && r.status != "error") bad.push(s.sid + ":" + s.nation + " should be rejected");
  }
  ok(`odds check on ${d.t2.length} selections (Player / Pair plus accepted, Total / Any rejected)`, bad.length == 0, bad.slice(0, 4).join(" | "));
  const p1 = open().data.data.t2[0];
  let r = await svc.checkCasinoOdds(open(), body(p1, { betFor:"Player 2" }), {}); ok("betFor != selection rejected", r.status == "error", r.message);
  r = await svc.checkCasinoOdds(open(), body(p1, { rate:"2.5" }), {}); ok("wrong rate rejected", r.status == "error", r.message);
  r = await svc.checkCasinoOdds(open(), body(p1, { roundId:"103261123201008" }), {}); ok("old round rejected", r.status == "error", r.message);
  const closed = JSON.parse(JSON.stringify(feed)); closed.data.data.t2.forEach((s) => { s.gstatus = "0"; });
  r = await svc.checkCasinoOdds(closed, body(p1), {}); ok("closed rejected", r.status == "error", r.message);
  await client.srem("diamondUndeclaredRoundId", mid, "103261123201008");

  let checked = 0, skipped = 0, mism = [], shown = [];
  for (const row of feed.data.result || []) {
    const q = await get("https://casinoapi.tresting.com/v1/apiCalls?apiType=raviDiamondResultRoundWise&roundId=" + row.mid);
    const m = q && q.data && (q.data[0] || q.data.t1); if (!m) continue;
    shown.push(await showResultConvert(m));
    for (const s of d.t2.filter((x) => Number(x.sid) <= 16)) {
      const bet = { isVirtual:false, casinoType:"teen8", betType:"L", sid:s.sid, playerName:s.nation, betFor:s.nation, amount:100, profit:98, loss:-100, result:m.win, resultDetails:m };
      const want = expectAmount(bet, m);
      if (want === undefined) { skipped++; continue; }
      const got = Number(await selectionResult(bet)); checked++;
      if (got !== Number(want)) mism.push(`${s.nation}: got ${got} want ${want} | win=${m.win} | ${m.newdesc}`);
    }
  }
  ok(`real results: ${checked} settlements == independent calculation from the cards (${skipped} equal hands left to the provider)`, checked > 0 && mism.length == 0, mism.slice(0, 5).join(" || "));
  ok("result text", shown.length > 0, [...new Set(shown)].slice(0, 5).join(" ; "));

  const res = { win:"1,3", cards:"KSS,4SS,KDD,10DD,6DD,10CC,7DD,8DD,QCC,3CC,7SS,9DD,3DD,8CC,6CC,KCC,8SS,2DD,5CC,5DD,JCC,6HH,9HH,5HH,AHH,4HH,3HH", newdesc:"1  3 #8 : Pair | 2 : Straight Flush#x#" };
  const B = (sid, o = {}) => ({ isVirtual:false, casinoType:"teen8", betType:"L", sid, playerName:"x", amount:100, profit:98, loss:-100, result:res.win, resultDetails:res, ...o });
  ok("Player in win list wins, other loses", (await selectionResult(B(3))) == 98 && (await selectionResult(B(2))) == -100);
  ok("Pair plus: Pair 100, Straight Flush 4000, none -100", (await selectionResult(B(16))) == 100 && (await selectionResult(B(10))) == 4000 && (await selectionResult(B(9))) == -100);
  ok("no winner round: Player bets lose", (await selectionResult(B(1, { resultDetails:{ ...res, win:"" } }))) == -100);
  ok("cards not complete -> refund", (await selectionResult(B(1, { resultDetails:{ ...res, cards:"KSS,4SS" } }))) === 0);
  ok("Total / Any bet (should never exist) -> refund", (await selectionResult(B(17))) === 0 && (await selectionResult(B(25))) === 0);
  console.log(fail ? `\n${fail} FAILED` : "\nALL PASSED");
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error("THREW", e); process.exit(1); });

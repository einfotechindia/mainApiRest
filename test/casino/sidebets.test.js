// teen33, teen41, teen42, aaa2, teenmuf, teen20b, teen20c: every selection of the live feed is checked for the
// odds check, and settled on the last real results; the amount must equal an independently computed one.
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
const { expectAmount, SIDE_BET_CASINOS } = require("./expectSideBets");
let fail = 0; const ok = (name, cond, extra="") => { if (!cond) fail++; console.log((cond ? "PASS " : "FAIL ") + name, extra); };
const get = async (u) => { for (let i = 0; i < 4; i++) { try { const d = (await axios.get(u, { timeout: 10000 })).data; if (d) return d; } catch (e) { } await new Promise(r => setTimeout(r, 1200)); } return null; };
const EVENT = { teen33:"3068", teen41:"3069", teen42:"3070", aaa2:"3075", teenmuf:"3066", teen20b:"3063", teen20c:"3067" };
const LOSE = ["Pair", "Pair1", "top9", "uo", "Total", "Total1"];

(async () => {
  for (const type of SIDE_BET_CASINOS.filter((x) => x !== "teen8")) {   // teen8 has its own test (t1 / t2 feed)
    const feed = await get("https://casinoapi.tresting.com/v2/api/casinoData?casinoType=" + type);
    const d = feed && feed.data && feed.data.data;
    if (!d || !d.sub) { ok(`${type}: live feed`, false, "not available"); continue; }
    // ---- odds check on every selection, with the feed forced open
    const open = () => { const f = JSON.parse(JSON.stringify(feed)); f.data.data.sub.forEach((s) => { s.gstatus = "OPEN"; if (!(s.b > 0)) s.b = 1.98; }); return f; };
    const rounds = new Set([String(d.mid)]);
    let bad = [];
    for (const s of open().data.data.sub) {
      const body = { roundId:String(d.mid), sid:String(s.sid), rate:String(s.b), amount:100, casinoType:type, eventId:EVENT[type], betFor:s.subtype, isLay:false, isLayBack:true, layBackType:"back" };
      const r = await svc.checkCasinoOdds(open(), body, {});
      const sids = r.data ? r.data.allOddsData.map((x) => String(x.sid)) : [];
      const wantLose = LOSE.includes(s.subtype);
      if (r.status != "success" || r.data.nat != s.nat || !sids.includes(String(s.sid)) || sids.includes("lose") != wantLose) bad.push(s.sid + ":" + s.nat + " " + r.message + " [" + sids.join() + "]");
      const w = await svc.checkCasinoOdds(open(), { ...body, betFor: s.nat + "x" }, {});
      if (w.status != "error") bad.push(s.sid + " wrong betFor accepted");
      const o = await svc.checkCasinoOdds(open(), { ...body, rate: String(s.b + 1) }, {});
      if (o.status != "error") bad.push(s.sid + " wrong rate accepted");
    }
    ok(`${type}: odds check on ${d.sub.length} selections (betFor = subtype, wrong betFor / rate rejected)`, bad.length == 0, bad.slice(0, 4).join(" | "));
    for (const rid of rounds) await client.srem("diamondUndeclaredRoundId", rid);

    // ---- settlement on real results
    let checked = 0, skipped = 0, mism = [], shown = [];
    for (const row of (feed.data.result && feed.data.result.res) || []) {
      const q = await get("https://casinoapi.tresting.com/v1/apiCalls?apiType=raviDiamondResultRoundWise&roundId=" + row.mid);
      const m = q && q.data && (q.data[0] || q.data.t1); if (!m) continue;
      shown.push(await showResultConvert(m));
      for (const s of d.sub) for (const betType of (s.l !== undefined ? ["L", "K"] : ["L"])) {
        const bet = { isVirtual:false, casinoType:type, betType, sid:s.sid, playerName:s.nat, betFor:s.subtype, amount:100, profit:98, loss:-100, result:m.win, resultDetails:m };
        if (betType == "K") { bet.profit = 100; bet.loss = -98; }
        const want = expectAmount(bet, m);
        if (want === undefined) { skipped++; continue; }
        const got = Number(await selectionResult(bet)); checked++;
        if (got !== Number(want)) mism.push(`${m.card} ${s.nat}/${betType}: got ${got} want ${want} (${m.rdesc})`);
      }
    }
    ok(`${type}: real results, ${checked} settlements == independent calculation (${skipped} left to the provider's tie-break)`, checked > 0 && mism.length == 0, mism.slice(0, 5).join(" | "));
    ok(`${type}: result text`, shown.length > 0 && shown.every((x) => x && !String(x).includes("#")), [...new Set(shown)].join(", "));
  }

  // ---- rule cases that real rounds may not have shown
  const B = (casinoType, sid, playerName, rdesc, card, o = {}) => ({ isVirtual:false, casinoType, betType:"L", sid, playerName, amount:100, profit:100, loss:-100, result:"1", resultDetails:{ rdesc, card }, ...o });
  ok("teen41: exactly 21 -> Under and Over both lose", (await selectionResult(B("teen41", 3, "Player B Under 21", "Player A#B : (21)", "QSS,8SS,JHH,9CC,9DD,4CC"))) == -100 && (await selectionResult(B("teen41", 4, "Player B Over 21", "Player A#B : (21)", "QSS,8SS,JHH,9CC,9DD,4CC"))) == -100);
  ok("aaa2: card 7 -> Under 7 / Over 7 lose half", (await selectionResult(B("aaa2", 21, "Under 7", "Akbar#Odd#Black#Tie#7", "7SS"))) == -50 && (await selectionResult(B("aaa2", 22, "Over 7", "Akbar#Odd#Black#Tie#7", "7SS"))) == -50);
  ok("aaa2: Card 7 wins on 7, Card A wins on Ace", (await selectionResult(B("aaa2", 14, "Card 7", "Akbar#Odd#Black#Tie#7", "7SS"))) == 100 && (await selectionResult(B("aaa2", 8, "Card A", "Amar#Odd#Red#Under 7#1", "AHH"))) == 100);
  ok("aaa2: lay Akbar wins when Amar comes", (await selectionResult(B("aaa2", 2, "Akbar", "Amar#Odd#Red#Under 7#3", "3HH", { betType:"K", profit:100, loss:-215 }))) == 100);
  for (const [cardNo, pay] of [[9, 300], [8, 400], [7, 500], [6, 800], [5, 3000]]) ok(`teenmuf: Top 9 with card ${cardNo} pays ${pay}`, (await selectionResult(B("teenmuf", 3, "Top 9 A", `Player A#A : Card ${cardNo}#Player A (A : 6  |  B : 9)`, ""))) == pay);
  ok("teenmuf: Top 9 B loses when only A made it", (await selectionResult(B("teenmuf", 4, "Top 9 B", "Player A#A : Card 7#Player A (A : 6  |  B : 9)", ""))) == -100);
  ok("teenmuf: both Top 9", (await selectionResult(B("teenmuf", 4, "Top 9 B", "Player A#A : Card 7 | B : Card 9#Player A (A : 6  |  B : 9)", ""))) == 300);
  for (const [hand, pay] of [["Pair", 100], ["Flush", 400], ["Straight", 600], ["Trio", 3000], ["Straight Flush", 4000]]) ok(`teen20b: Pair Plus ${hand} pays ${pay}`, (await selectionResult(B("teen20b", 3, "Pair Plus A", `Player A#Player B(High Baccarat)~(A : 1 | B : 3)#Player A (A : 24 | B : 23)#A : ${hand}#A : Black | B : Red`, ""))) == pay);
  ok("teen20c: Pair Plus B with both sides", (await selectionResult(B("teen20c", 4, "Pair Plus B", "Player A#Player B(High Baccarat)~(A : 1 | B : 3)#Player A (A : 24 | B : 23)#A : Pair | B : Flush#A : Black | B : Red", ""))) == 400);
  ok("teen20b: Pair Plus with unknown hand name -> refund", (await selectionResult(B("teen20b", 3, "Pair Plus A", "Player A#x#Player A (A : 24 | B : 23)#A : Something#A : Black | B : Red", ""))) === 0);
  ok("teen20b: Total tie -> half of the stake back", (await selectionResult(B("teen20b", 11, "Total A", "Player A#Player B(High Baccarat)~(A : 1 | B : 2)#Tie (A : 24 | B : 24)##A : Red | B : Red", ""))) == -50);
  ok("no rdesc -> refund", (await selectionResult(B("teen20c", 7, "Black A", "", ""))) === 0 && (await selectionResult(B("teenmuf", 5, "M Baccarat A", "", ""))) === 0);

  console.log(fail ? `\n${fail} FAILED` : "\nALL PASSED");
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error("THREW", e); process.exit(1); });

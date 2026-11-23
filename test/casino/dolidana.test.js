// dolidana (Doli Dana): odds check + position + result (asli feed aur asli results pe bhi)
process.chdir("/Users/shubhamgupta/Desktop/code/projects/main/api");
const Module = require("module"), fs = require("fs"), path = require("path"), axios = require("module").createRequire("/Users/shubhamgupta/Desktop/code/projects/main/api/package.json")("axios");
const root = process.cwd();
const loadWithInternals = (rel, names) => {
  const file = path.join(root, rel);
  const m = new Module(file, module); m.filename = file; m.paths = Module._nodeModulePaths(path.dirname(file));
  m._compile(fs.readFileSync(file, "utf8") + `\n;module.exports.__t = { ${names.join(",")} };`, file);
  return m.exports;
};
const svc = require(path.join(root, "Services/DiamondCasino/DiamondCasino.service"));
const { client } = require(path.join(root, "Helpers/RedisHelper"));
const { selectionResult, showResultConvert } = loadWithInternals("Controllers/diamondCasino/diamondResult.Controller.js", ["selectionResult", "showResultConvert"]).__t;

const BASE = "193261123172100", ROLL = "193261123172100001";
const defs = [[1,"Player A","main",1.97],[2,"Player B","main",1.97],[3,"Any Pair","anypair",5.75],
  ...[1,2,3,4,5,6].map((n,i)=>[4+i,`${n}-${n} Pair`,"sumpair",29.5]),
  ...[29.8,15.4,10.6,8.2,6.76,5.8,6.76,8.2,10.6,15.4,29.8].map((b,i)=>[10+i,`Sum Total ${i+2}`,"sumtotal",b]),
  [21,"Odd","oddeven",1.95],[22,"Even","oddeven",1.95],[23,"Lucky 7","lucky7",0],[24,"Greater than 7","lucky7",2],[25,"Less than 7","lucky7",2]];
const live = (o = {}) => ({ message:"Data Fetched", code:0, error:false, data: { data: { mid:Number(BASE), gtype:"dolidana", status:"success",
  sub: defs.map(([sid,nat,subtype,b]) => ({ mid: subtype == "main" ? BASE : ROLL, sid, nat, b, bs:1, l:0, ls:0, sr:sid, gstatus: b ? "OPEN" : "SUSPENDED", subtype, etype: subtype == "main" ? "Match" : "Fancy", ...o })) } } });
const body = (o = {}) => ({ roundId:BASE, sid:"3", rate:"5.75", amount:100, casinoType:"dolidana", eventId:"3091", betFor:"anypair", isLay:false, isLayBack:true, layBackType:"back", ...o });
let fail = 0; const ok = (name, cond, extra="") => { if (!cond) fail++; console.log((cond ? "PASS " : "FAIL ") + name, extra); };
const sids = (r) => r.data.allOddsData.map(x => x.sid).join(",");

(async () => {
  // ---- odds
  let r = await svc.checkCasinoOdds(live(), body(), {});
  ok("Any Pair (frontend round mid) -> bet on roll mid", r.status == "success" && r.data.roundId === ROLL && r.data.rate == 5.75 && r.data.nat == "Any Pair" && sids(r) == "3,lose", r.message + " " + JSON.stringify({ roundId:r.data?.roundId, all: r.data && sids(r) }));
  const anyPairOdds = r.data.allOddsData;
  r = await svc.checkCasinoOdds(live(), body({ roundId: ROLL }), {});
  ok("Any Pair (frontend roll mid)", r.status == "success" && r.data.roundId === ROLL);
  r = await svc.checkCasinoOdds(live(), body({ sid:"1", rate:"1.97", betFor:"main" }), {});
  ok("Player A main -> round mid", r.status == "success" && String(r.data.roundId) === BASE && sids(r) == "1,2", r.message + " " + (r.data && sids(r)));
  const mainOdds = r.data.allOddsData;
  r = await svc.checkCasinoOdds(live(), body({ sid:"1", rate:"1.97", betFor:"main", roundId: ROLL }), {});
  ok("main with roll mid rejected", r.status == "error", r.message);
  r = await svc.checkCasinoOdds(live(), body({ sid:"6", rate:"29.5", betFor:"sumpair" }), {});
  ok("3-3 Pair", r.status == "success" && sids(r) == "4,5,6,7,8,9,lose" && r.data.roundId === ROLL);
  const pairOdds = r.data.allOddsData;
  r = await svc.checkCasinoOdds(live(), body({ sid:"15", rate:"5.8", betFor:"sumtotal" }), {});
  ok("Sum Total 7", r.status == "success" && sids(r) == "10,11,12,13,14,15,16,17,18,19,20" && r.data.nat == "Sum Total 7");
  const sumOdds = r.data.allOddsData;
  r = await svc.checkCasinoOdds(live(), body({ sid:"21", rate:"1.95", betFor:"oddeven" }), {});
  ok("Odd", r.status == "success" && sids(r) == "21,22");
  r = await svc.checkCasinoOdds(live(), body({ sid:"24", rate:"2", betFor:"lucky7" }), {});
  ok("Greater than 7", r.status == "success" && sids(r) == "23,24,25");
  r = await svc.checkCasinoOdds(live(), body({ sid:"23", rate:"0", betFor:"lucky7" }), {});
  ok("Lucky 7 with rate 0 rejected", r.status == "error", r.message);
  r = await svc.checkCasinoOdds(live(), body({ betFor:"Any Pair" }), {});
  ok("betFor = nat (not subtype) rejected", r.status == "error", r.message);
  r = await svc.checkCasinoOdds(live(), body({ betFor:"main" }), {});
  ok("wrong subtype rejected", r.status == "error", r.message);
  r = await svc.checkCasinoOdds(live(), body({ rate:"5.8" }), {});
  ok("wrong rate rejected", r.status == "error", r.message);
  r = await svc.checkCasinoOdds(live(), body({ roundId:"193261123171846" }), {});
  ok("old round rejected", r.status == "error", r.message);
  r = await svc.checkCasinoOdds(live({ gstatus:"SUSPENDED" }), body(), {});
  ok("suspended rejected", r.status == "error", r.message);
  r = await svc.checkCasinoOdds(live(), body({ isLay:true, layBackType:"lay", rate:"0" }), {});
  ok("lay rejected (l = 0)", r.status == "error", r.message);

  // ---- position
  const B = (sid, odds, amount = 100) => ({ betType:"L", amount, sid, odds, casinoType:"dolidana" });
  let p = await svc.getCasinoPosition([B(3, 5.75)], anyPairOdds);
  ok("pos Any Pair", p.positionArray[3] == "475.00" && p.positionArray.lose == "-100.00", JSON.stringify(p.positionArray));
  p = await svc.getCasinoPosition([B(1, 1.97), B(2, 1.97)], mainOdds);
  ok("pos A + B net", p.positionArray[1] == "-3.00" && p.positionArray[2] == "-3.00", JSON.stringify(p.positionArray));
  p = await svc.getCasinoPosition([B(4, 29.5), B(6, 29.5)], pairOdds);
  ok("pos two pairs", p.positionArray[4] == "2750.00" && p.positionArray[5] == "-200.00" && p.positionArray.lose == "-200.00", JSON.stringify(p.positionArray));
  p = await svc.getCasinoPosition([B(15, 5.8)], sumOdds);
  ok("pos Sum 7", p.positionArray[15] == "480.00" && p.positionArray[10] == "-100.00" && Math.min(...p.amountPos) == -100);

  // ---- result: user ke sample
  const mainRes = { rid:BASE, ename:"Doli dana", rdesc:"Player A#Player A", card:"5,6", winnat:"5,6", win:"11" };
  const rollRes = (card, rdesc) => ({ rid:ROLL, ename:"Doli dana", rdesc, card, winnat:card, win:String(card.split(",").reduce((a,b)=>a+Number(b),0)) });
  ok("showResult main", (await showResultConvert(mainRes)) == "Player A", await showResultConvert(mainRes));
  ok("showResult roll", (await showResultConvert(rollRes("1,4", "Player A#No#-#5#Odd#Less than 7"))) == "1,4 (Total 5)");
  const bet = (sid, nat, res, o = {}) => ({ isVirtual:false, eventId:3091, casinoType:"dolidana", betType:"L", sid, playerName:nat, amount:100, profit:"P", loss:"L", result:res ? res.win : undefined, resultDetails:res, ...o });
  ok("main: Player A wins (5,6)", (await selectionResult(bet(1, "Player A", mainRes))) == "P");
  ok("main: Player B loses", (await selectionResult(bet(2, "Player B", mainRes))) == "L");
  const mainB = { rid:"193261123171846", ename:"Doli dana", rdesc:"Player B#Player A", card:"1,2", win:"3" };
  ok("main: Player B wins (1,2)", (await selectionResult(bet(2, "Player B", mainB))) == "P" && (await selectionResult(bet(1, "Player A", mainB))) == "L");
  ok("main: no winner in result -> refund", (await selectionResult(bet(1, "Player A", { rdesc:"", card:"5,6", win:"11" }, { result:"11" }))) === 0);
  ok("main: manual result 2", (await selectionResult(bet(2, "Player B", undefined, { result:"2", resultDetails: undefined }))) == "P");

  // saare 36 dice combo x 23 fancy selection
  let wrong = 0, n = 0;
  for (let a = 1; a <= 6; a++) for (let b = 1; b <= 6; b++) {
    const t = a + b, res = rollRes(`${a},${b}`, "x");
    const expect = (sid) => sid == 3 ? a == b : sid <= 9 ? (a == b && a == sid - 3) : sid <= 20 ? t == sid - 8 : sid == 21 ? t % 2 == 1 : sid == 22 ? t % 2 == 0 : sid == 23 ? t == 7 : sid == 24 ? t > 7 : t < 7;
    for (let sid = 3; sid <= 25; sid++) { n++; if ((await selectionResult(bet(sid, defs[sid-1][1], res))) != (expect(sid) ? "P" : "L")) wrong++; }
  }
  ok(`all ${n} dice/selection combos`, wrong == 0, "wrong: " + wrong);
  ok("bad dice -> refund", (await selectionResult(bet(3, "Any Pair", { card:"7,1", rdesc:"x", win:"8" }))) === 0 && (await selectionResult(bet(21, "Odd", { card:"", rdesc:"", win:"" }))) === 0);
  ok("manual dice result '3,3'", (await selectionResult(bet(6, "3-3 Pair", undefined, { result:"3,3", resultDetails: undefined }))) == "P");

  // ---- asli feed + asli results: mera dice wala hisaab provider ke rdesc se mile
  try {
    const feed = (await axios.get("https://casinoapi.tresting.com/v2/api/casinoData?casinoType=dolidana", { timeout: 10000 })).data;
    const x = feed.data.data;
    ok("live feed format", x.gtype == "dolidana" && x.sub.length == 25 && x.sub.every((s, i) => s.sid == defs[i][0] && s.nat == defs[i][1] && s.subtype == defs[i][2]));
    let checked = 0, mismatch = [];
    for (const row of feed.data.result.res) {
      // chalu roll ka result abhi declare nahi hota, provider us pe error deta hai — use chhod do
      let q; try { q = (await axios.get("https://casinoapi.tresting.com/v1/apiCalls?apiType=raviDiamondResultRoundWise&roundId=" + row.mid, { timeout: 10000 })).data; } catch (e) { continue; }
      const m = q.data && (q.data[0] || q.data.t1); if (!m) continue;
      const parts = m.rdesc.split("#");
      if (parts.length == 2) { // main
        for (const [sid, nat] of [[1,"Player A"],[2,"Player B"]]) { checked++; if (((await selectionResult(bet(sid, nat, m))) == "P") != (parts[0] == nat)) mismatch.push(row.mid + ":" + sid); }
      } else {                 // roll: [thrower, anyPair, pair, total, oddEven, lucky7]
        const [, anyPair, pair, total, oddEven, l7] = parts;
        const want = (sid) => sid == 3 ? anyPair == "Yes" : sid <= 9 ? (pair + " Pair") == defs[sid-1][1] : sid <= 20 ? `Sum Total ${total}` == defs[sid-1][1] : sid <= 22 ? oddEven == defs[sid-1][1] : l7 == defs[sid-1][1];
        for (let sid = 3; sid <= 25; sid++) { checked++; if (((await selectionResult(bet(sid, defs[sid-1][1], m))) == "P") != want(sid)) mismatch.push(row.mid + ":" + sid + " rdesc=" + m.rdesc + " card=" + m.card); }
      }
    }
    ok(`real results vs provider rdesc (${checked} checks on ${feed.data.result.res.length} results)`, checked > 0 && mismatch.length == 0, mismatch.slice(0, 5).join(" | "));
  } catch (e) { ok("live check", false, e.message); }

  await client.srem("diamondUndeclaredRoundId", BASE, ROLL, "193261123171846");
  console.log(fail ? `\n${fail} FAILED` : "\nALL PASSED");
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error("THREW", e); process.exit(1); });

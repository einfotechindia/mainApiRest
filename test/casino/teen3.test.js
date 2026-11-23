// teen3 (Instant Teenpatti): odds check + position + result
process.chdir("/Users/shubhamgupta/Desktop/code/projects/main/api");
const Module = require("module"), fs = require("fs"), path = require("path");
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

const mkSub = (o = {}) => [[1,"Player A",1.66,1.7],[2,"Player B",2.4,2.5]].map(([sid,nat,b,l]) => ({ sid, nat, b, bs:1000, l, ls:1000, sr:sid, gstatus:"OPEN", min:100, max:200000, subtype:"teen3", etype:"match", ...o }));
const live = (sub = mkSub()) => ({ message:"Data Fetched", code:0, error:false, data: { data: { mid:150261123164901, gtype:"teen3", sub, status:"success" } } });
// controller isLay se ye do field banata hai
const body = (o = {}) => { const b = { roundId:"150261123164901", sid:"1", rate:"1.66", amount:100, casinoType:"teen3", eventId:"3084", betFor:"teen3", isLay:false, ...o }; b.isLayBack = true; b.layBackType = b.isLay ? "lay" : "back"; return b; };
let fail = 0; const ok = (name, cond, extra="") => { if (!cond) fail++; console.log((cond ? "PASS " : "FAIL ") + name, extra); };

(async () => {
  let r = await svc.checkCasinoOdds(live(), body(), {});
  ok("back odds match", r.status == "success" && r.data.rate == 1.66 && r.data.nat == "Player A" && r.data.allOddsData.length == 2, JSON.stringify({ sid:r.data?.sid, nat:r.data?.nat, rate:r.data?.rate, roundId:r.data?.roundId, betFor:r.data?.betFor }));
  const all = r.data.allOddsData;
  r = await svc.checkCasinoOdds(live(), body({ isLay:true, rate:"1.7" }), {});
  ok("lay odds match (uses l)", r.status == "success" && r.data.rate == 1.7, r.message);
  r = await svc.checkCasinoOdds(live(), body({ isLay:true, rate:"1.66" }), {});
  ok("lay with back rate rejected", r.status == "error", r.message);
  r = await svc.checkCasinoOdds(live(), body({ rate:"1.80" }), {});
  ok("wrong rate rejected", r.status == "error", r.message);
  r = await svc.checkCasinoOdds(live(), body({ roundId:"150261123164821" }), {});
  ok("wrong round rejected", r.status == "error", r.message);
  r = await svc.checkCasinoOdds(live(mkSub({ gstatus:"SUSPENDED", b:0, l:0 })), body({ rate:"0" }), {});
  ok("suspended (sample data) rejected", r.status == "error", r.message);
  r = await svc.checkCasinoOdds(live(mkSub({ l:0 })), body({ isLay:true, rate:"0" }), {});
  ok("lay rate 0 rejected", r.status == "error", r.message);

  // position: back 100 on A @1.66 ; lay 100 on A @1.7
  let p = await svc.getCasinoPosition([{ betType:"L", amount:100, sid:1, odds:1.66, casinoType:"teen3" }], all);
  ok("position back A", p.positionArray[1] == "66.00" && p.positionArray[2] == "-100.00", JSON.stringify(p.positionArray));
  p = await svc.getCasinoPosition([{ betType:"K", amount:100, sid:1, odds:1.7, casinoType:"teen3" }], all);
  ok("position lay A", p.positionArray[1] == "-70.00" && p.positionArray[2] == "100.00", JSON.stringify(p.positionArray));

  const result = { rid:"150261123164901", ename:"Instant Teenpatti", rdesc:"Player A", card:"KSS,8SS,QHH,9CC,10DD,4CC", winnat:"Player A", win:"1" };
  ok("showResult provider", (await showResultConvert(result)) == "Player A");
  ok("showResult manual", (await showResultConvert({ gtype:"teen3", win:"2" })) == "Player B");
  const bet = (o) => ({ isVirtual:false, eventId:3084, casinoType:"teen3", amount:100, result:"1", resultDetails:result, ...o });
  ok("back A wins",  (await selectionResult(bet({ sid:1, betType:"L", profit:"66.00", loss:"-100.00" }))) == "66.00");
  ok("back B loses", (await selectionResult(bet({ sid:2, betType:"L", profit:"140.00", loss:"-100.00" }))) == "-100.00");
  ok("lay A loses",  (await selectionResult(bet({ sid:1, betType:"K", profit:"100.00", loss:"-70.00" }))) == "-70.00");
  ok("lay B wins",   (await selectionResult(bet({ sid:2, betType:"K", profit:"100.00", loss:"-150.00" }))) == "100.00");
  // tie — paisa wapas
  for (const win of ["0", 0, "3", ""]) {
    ok("tie (win=" + JSON.stringify(win) + ") back refund", (await selectionResult(bet({ sid:1, betType:"L", profit:"66.00", loss:"-100.00", result: win }))) === 0);
    ok("tie (win=" + JSON.stringify(win) + ") lay refund",  (await selectionResult(bet({ sid:2, betType:"K", profit:"100.00", loss:"-150.00", result: win }))) === 0);
  }
  ok("showResult tie", (await showResultConvert({ gtype:"teen3", win:"0" })) == "Tie");
  ok("lucky15 not refunded on odd win", (await selectionResult({ isVirtual:false, casinoType:"lucky15", betType:"L", sid:2, result:"0", profit:"531.00", loss:"-100.00" })) == "-100.00");
  // purane games pe asar nahi
  ok("lucky15 still ok", (await selectionResult({ isVirtual:false, casinoType:"lucky15", betType:"L", sid:2, result:"2", profit:"531.00", loss:"-100.00" })) == "531.00");
  ok("Teen untouched (not in new rule)", (await selectionResult({ isVirtual:false, eventId:9, casinoType:"Teen", betType:"L", sid:1, result:"1", profit:"5", loss:"-1" })) == 0);

  await client.srem("diamondUndeclaredRoundId", "150261123164901", "150261123164821");
  console.log(fail ? `\n${fail} FAILED` : "\nALL PASSED");
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error("THREW", e); process.exit(1); });

// cmatch20 (Cricket Match 20-20): odds check + position + result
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

const rates = [["9.5","10.5"],["4.8","5.2"],["3.23","3.43"],["2.45","2.55"],["1.98","2.02"],["1.65","1.69"],["1.42","1.45"],["1.24","1.27"],["1.1","1.12"]];
const live = (o = {}) => ({ message:"Data Fetched", code:0, error:false, data: { data: {
  t1: [{ mid:"125261123165434", autotime:"9", C2:"241", C5:"229", C7:"19.4" }],
  t2: rates.map(([b1,l1], i) => ({ mid:"125261123165434", sid:String(i+1), nat:`Run ${i+2}`, b1, l1, gtype:"cmatch20", gstatus:"ACTIVE", min:100, max:300000, ...o })),
  status:"success" } } });
const body = (o = {}) => { const b = { roundId:"125261123165434", sid:"1", rate:"9.5", amount:100, casinoType:"cmatch20", eventId:"3045", betFor:"Run 2", isLay:false, ...o }; b.isLayBack = true; b.layBackType = b.isLay ? "lay" : "back"; return b; };
let fail = 0; const ok = (name, cond, extra="") => { if (!cond) fail++; console.log((cond ? "PASS " : "FAIL ") + name, extra); };

(async () => {
  let r = await svc.checkCasinoOdds(live(), body(), {});
  ok("back odds match", r.status == "success" && r.data.rate == 9.5 && r.data.nat == "Run 2", JSON.stringify({ sid:r.data?.sid, nat:r.data?.nat, rate:r.data?.rate, roundId:r.data?.roundId, betFor:r.data?.betFor, all:r.data?.allOddsData?.map(x=>x.sid) }));
  const all = r.data.allOddsData;
  r = await svc.checkCasinoOdds(live(), body({ isLay:true, rate:"10.5" }), {});
  ok("lay odds match (l1)", r.status == "success" && r.data.rate == 10.5, r.message);
  r = await svc.checkCasinoOdds(live(), body({ sid:"9", rate:"1.1", betFor:"Run 10" }), {});
  ok("Run 10 back match", r.status == "success" && r.data.nat == "Run 10");
  r = await svc.checkCasinoOdds(live(), body({ rate:"9.6" }), {});
  ok("wrong rate rejected", r.status == "error", r.message);
  r = await svc.checkCasinoOdds(live(), body({ roundId:"125261123165544" }), {});
  ok("wrong round rejected (user ka sample payload)", r.status == "error", r.message);
  r = await svc.checkCasinoOdds(live(), body({ betFor:"Run 9" }), {});
  ok("betFor != selection rejected", r.status == "error", r.message);
  r = await svc.checkCasinoOdds(live({ gstatus:"SUSPENDED", b1:"0", l1:"0" }), body({ rate:"0" }), {});
  ok("suspended rejected", r.status == "error", r.message);
  r = await svc.checkCasinoOdds(live(), body({ sid:"15" }), {});
  ok("unknown sid rejected", r.status == "error", r.message);
  const b2 = body(); delete b2.isLay; b2.isLayBack = false; b2.layBackType = "back";
  r = await svc.checkCasinoOdds(live(), b2, {});
  ok("works without isLay field", r.status == "success" && r.data.rate == 9.5, r.message);

  // position (exposure)
  const back = { betType:"L", amount:100, sid:"1", odds:9.5, casinoType:"cmatch20" };
  const lay  = { betType:"K", amount:100, sid:"1", odds:10.5, casinoType:"cmatch20" };
  let p = await svc.getCasinoPosition([back], all);
  ok("position back", p.positionArray["1"] == "850.00" && p.positionArray.lose == "-100.00" && Math.min(...p.amountPos) == -100, JSON.stringify(p.positionArray));
  p = await svc.getCasinoPosition([lay], all);
  ok("position lay", p.positionArray["1"] == "-950.00" && p.positionArray.lose == "100.00" && Math.min(...p.amountPos) == -950, JSON.stringify(p.positionArray));
  p = await svc.getCasinoPosition([back, lay], all);
  ok("position back+lay net", p.positionArray["1"] == "-100.00" && p.positionArray.lose == "0.00", JSON.stringify(p.positionArray));

  // result — card ke run 1..10; Run N back jeete agar N + card >= 12
  ok("showResult", (await showResultConvert({ mid:"125261123165434", sid:"", win:"2", cards:"2DD", desc:"", newdesc:"2", gtype:"cmatch20" })) == "2");
  const bet = (run, type, card) => ({ isVirtual:false, eventId:3045, casinoType:"cmatch20", sid:String(run-1), playerName:`Run ${run}`, betFor:`Run ${run}`, betType:type, amount:100, profit:"P", loss:"L", result:card });
  let wrong = 0, checked = 0;
  for (let run = 2; run <= 10; run++) for (let card = 1; card <= 10; card++) {
    const win = run + card >= 12;
    if ((await selectionResult(bet(run, "L", String(card)))) != (win ? "P" : "L")) wrong++;
    if ((await selectionResult(bet(run, "K", String(card)))) != (win ? "L" : "P")) wrong++;
    checked += 2;
  }
  ok(`all ${checked} run/card back+lay combos`, wrong == 0, "wrong: " + wrong);
  ok("sample: card 2 -> Run 10 back wins", (await selectionResult(bet(10, "L", "2"))) == "P");
  ok("sample: card 2 -> Run 9 back loses", (await selectionResult(bet(9, "L", "2"))) == "L");
  ok("sample: card 2 -> Run 2 lay wins",  (await selectionResult(bet(2, "K", "2"))) == "P");
  ok("card 10 -> Run 2 back wins", (await selectionResult(bet(2, "L", "10"))) == "P");
  ok("card 1 -> Run 10 back loses", (await selectionResult(bet(10, "L", "1"))) == "L");
  ok("sid fallback when playerName missing", (await selectionResult({ ...bet(10, "L", "2"), playerName: "" })) == "P");
  for (const bad of ["", "0", "11", "abc", undefined]) ok("bad result " + JSON.stringify(bad) + " -> refund", (await selectionResult(bet(5, "L", bad))) === 0);
  // win probability sanity vs odds: Run N jeetne ke card = N-1 of 10
  ok("rule fits odds (10/wins ~ back rate)", rates.every(([b1], i) => { const wins = i + 1; return Math.abs(10 / wins - Number(b1)) / (10 / wins) < 0.06; }));

  await client.srem("diamondUndeclaredRoundId", "125261123165434", "125261123165544");
  console.log(fail ? `\n${fail} FAILED` : "\nALL PASSED");
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error("THREW", e); process.exit(1); });

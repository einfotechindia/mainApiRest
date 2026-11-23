// 3cardj (3 Cards Judgement): odds check + position + result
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

const live = (g = "1") => ({ message:"Data Fetched", code:0, error:false, data: { data: {
  t1: [{ mid:"128261123170258", autotime:"16", gtype:"3cardj", min:100, max:50000 }],
  t2: [{ mid:"128261123170258", sid:"1", rate:"1.78", nat:"Yes", gstatus:g }, { mid:"128261123170258", sid:"2", rate:"1.84", nat:"No", gstatus:g }],
  status:"success" } } });
// controller 3cardj ke liye isLayBack=false, layBackType="back" set karta hai (isLay kuch bhi aaye)
const body = (o = {}) => ({ roundId:"128261123170258", sid:"1", rate:"1.78", amount:100, casinoType:"3cardj", eventId:"3039", betFor:"Q,J,10", isLay:"false", isLayBack:false, layBackType:"back", ...o });
let fail = 0; const ok = (name, cond, extra="") => { if (!cond) fail++; console.log((cond ? "PASS " : "FAIL ") + name, extra); };

(async () => {
  let r = await svc.checkCasinoOdds(live(), body(), {});
  ok("Yes odds match", r.status == "success" && r.data.rate == 1.78 && r.data.nat == "Yes" && r.data.betFor == "Q,J,10", JSON.stringify({ sid:r.data?.sid, nat:r.data?.nat, rate:r.data?.rate, roundId:r.data?.roundId, betFor:r.data?.betFor, all:r.data?.allOddsData?.map(x=>x.sid) }) + " " + r.message);
  const all = r.data.allOddsData;
  r = await svc.checkCasinoOdds(live(), body({ sid:"2", rate:"1.84" }), {});
  ok("No odds match", r.status == "success" && r.data.rate == 1.84 && r.data.nat == "No", r.message);
  r = await svc.checkCasinoOdds(live(), body({ rate:"1.84" }), {});
  ok("wrong rate rejected", r.status == "error", r.message);
  r = await svc.checkCasinoOdds(live(), body({ roundId:"128261123170357" }), {});
  ok("wrong round rejected (sample payload ka round)", r.status == "error", r.message);
  r = await svc.checkCasinoOdds(live("0"), body(), {});
  ok("closed (gstatus 0) rejected", r.status == "error", r.message);
  for (const bad of ["Q,J", "Q,J,10,9", "Q,Q,10", "Q,J,11", "", "A,2,3,4,5,6,7,8,9,10,J,Q,K", "Q,J,X"]) {
    r = await svc.checkCasinoOdds(live(), body({ betFor: bad }), {});
    ok("bad cards " + JSON.stringify(bad) + " rejected", r.status == "error", r.message);
  }
  r = await svc.checkCasinoOdds(live(), body({ betFor: "a, k ,10" }), {});
  ok("lowercase/spaces accepted", r.status == "success");

  // position: 100 on Yes @1.78 ; phir 100 on No @1.84 (same cards)
  const yes = { betType:"L", amount:100, sid:"1", odds:1.78, casinoType:"3cardj" };
  const no  = { betType:"L", amount:100, sid:"2", odds:1.84, casinoType:"3cardj" };
  let p = await svc.getCasinoPosition([yes], all);
  ok("position Yes", p.positionArray["1"] == "78.00" && p.positionArray["2"] == "-100.00", JSON.stringify(p.positionArray));
  p = await svc.getCasinoPosition([yes, no], all);
  ok("position Yes+No", p.positionArray["1"] == "-22.00" && p.positionArray["2"] == "-16.00", JSON.stringify(p.positionArray));

  // result
  const res = { mid:"128261123170258", sid:"3K10", win:"0", cards:"3DD,KHH,10HH", desc:"", newdesc:"3  K  10", mtime:"x", gtype:"3cardj" };
  ok("showResult", (await showResultConvert(res)) == "3 K 10", await showResultConvert(res));
  const bet = (sid, cards, o = {}) => ({ isVirtual:false, eventId:3039, casinoType:"3cardj", betType:"L", sid, betFor:cards, amount:100, profit:"P", loss:"L", result:"0", resultDetails:res, ...o });
  ok("Yes Q,J,10 wins (10 aaya)", (await selectionResult(bet("1", "Q,J,10"))) == "P");
  ok("No  Q,J,10 loses",          (await selectionResult(bet("2", "Q,J,10"))) == "L");
  ok("Yes A,2,4 loses (koi nahi aaya)", (await selectionResult(bet("1", "A,2,4"))) == "L");
  ok("No  A,2,4 wins",            (await selectionResult(bet("2", "A,2,4"))) == "P");
  ok("Yes 1,2,3 wins (3 aaya; '1' = A)", (await selectionResult(bet("1", "1,2,3"))) == "P");
  ok("'1' not confused with 10",  (await selectionResult(bet("1", "A,2,4", { resultDetails: { cards:"10DD,9HH,8CC" } }))) == "L");
  ok("Ace in result",             (await selectionResult(bet("1", "A,2,4", { resultDetails: { cards:"ADD,9HH,8CC" } }))) == "P");
  ok("duplicate ranks in result (3A3)", (await selectionResult(bet("2", "K,Q,J", { resultDetails: { cards:"3DD,AHH,3CC" } }))) == "P");
  ok("manual result '3,K,10'",    (await selectionResult(bet("1", "Q,J,10", { resultDetails: undefined, result:"3,K,10" }))) == "P");
  ok("showResult manual",         (await showResultConvert({ gtype:"3cardj", win:"3,K,10" })) == "3 K 10");
  ok("no cards -> refund",        (await selectionResult(bet("1", "Q,J,10", { resultDetails: { cards:"" }, result:"0" }))) === 0);
  ok("2 cards only -> refund",    (await selectionResult(bet("1", "Q,J,10", { resultDetails: { cards:"3DD,KHH" } }))) === 0);

  await client.srem("diamondUndeclaredRoundId", "128261123170258", "128261123170357");
  console.log(fail ? `\n${fail} FAILED` : "\nALL PASSED");
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error("THREW", e); process.exit(1); });

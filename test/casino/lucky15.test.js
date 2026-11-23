// lucky15: odds check + position + result, user ke diye sample data pe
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
const ctl = loadWithInternals("Controllers/diamondCasino/diamondResult.Controller.js", ["selectionResult", "showResultConvert"]);
const { selectionResult, showResultConvert } = ctl.__t;

const sub = [[1,"0 Runs",4.21],[2,"1 Runs",6.31],[3,"2 Runs",4.21],[4,"4 Runs",6.31],[5,"6 Runs",6.31],[6,"Wicket",12.62]]
  .map(([sid,nat,b]) => ({ sid, nat, b, bs:25000, l:0, ls:0, sr:1, gstatus:"OPEN", visible:0, min:50, max:25000, subtype:"lucky15", etype:"match" }));
const live = (over = {}) => ({ data: { message:"Data Fetched", code:0, error:false, data: { data: { mid:161261123161739, gtype:"lucky15", sub: over.sub || sub, status:"success" } } } }).data;
const body = (o = {}) => ({ roundId:"161261123161739", sid:"1", rate:"4.21", amount:100, casinoType:"lucky15", eventId:"3074", betFor:"runs", layBackType:"back", ...o });
let fail = 0; const ok = (name, cond, extra="") => { if (!cond) fail++; console.log((cond ? "PASS " : "FAIL ") + name, extra); };

(async () => {
  // ---- odds check
  let r = await svc.checkCasinoOdds(live(), body(), {});
  ok("odds match", r.status == "success", JSON.stringify({ sid: r.data?.sid, nat: r.data?.nat, rate: r.data?.rate, roundId: r.data?.roundId, betFor: r.data?.betFor, all: r.data?.allOddsData?.length }));
  const good = r.data;
  r = await svc.checkCasinoOdds(live(), body({ rate: "7.77" }), {});
  ok("wrong rate rejected", r.status == "error", r.message);
  r = await svc.checkCasinoOdds(live(), body({ roundId: "161261123162032" }), {});
  ok("wrong round rejected", r.status == "error", r.message);
  r = await svc.checkCasinoOdds(live({ sub: sub.map(x => ({ ...x, gstatus: "SUSPENDED" })) }), body(), {});
  ok("suspended rejected", r.status == "error", r.message);
  r = await svc.checkCasinoOdds(live(), body({ sid: "9" }), {});
  ok("unknown sid rejected", r.status == "error", r.message);
  r = await svc.checkCasinoOdds(live(), body({ sid: "6", rate: "12.62" }), {});
  ok("wicket odds match", r.status == "success" && r.data.nat == "Wicket" && r.data.rate == 12.62);

  // ---- position (exposure): 100 on "0 Runs" @4.21, phir 100 on "Wicket" @12.62
  const bet1 = { betType: "L", amount: 100, sid: good.sid, odds: 4.21, casinoType: "lucky15" };
  const bet2 = { betType: "L", amount: 100, sid: 6, odds: 12.62, casinoType: "lucky15" };
  let p = await svc.getCasinoPosition([bet1], good.allOddsData);
  ok("position 1 bet", JSON.stringify(p.positionArray) == JSON.stringify({1:"321.00",2:"-100.00",3:"-100.00",4:"-100.00",5:"-100.00",6:"-100.00"}), JSON.stringify(p.positionArray));
  p = await svc.getCasinoPosition([bet1, bet2], good.allOddsData);
  ok("position 2 bets", p.positionArray[1] == "221.00" && p.positionArray[6] == "1062.00" && p.positionArray[2] == "-200.00", JSON.stringify(p.positionArray));

  // ---- result
  const result = { rid:"161261123161739", mtime:"11/23/2026 4:17:39 PM", ename:"Lucky 15", rdesc:"1 Run", card:"1", winnat:"1 Run", win:"2" };
  ok("showResult from provider", (await showResultConvert(result)) == "1 Run", await showResultConvert(result));
  ok("showResult manual", (await showResultConvert({ gtype:"lucky15", win:"6" })) == "Wicket");
  const bet = (o) => ({ isVirtual:false, eventId:3074, casinoType:"lucky15", betType:"L", amount:100, profit:"531.00", loss:"-100.00", result:"2", resultDetails: result, playerName:"1 Runs", ...o });
  ok("win  (sid 2, result 2)", (await selectionResult(bet({ sid: 2 }))) == "531.00");
  ok("win  (sid as string)", (await selectionResult(bet({ sid: "2" }))) == "531.00");
  ok("lose (sid 1, result 2)", (await selectionResult(bet({ sid: 1, playerName:"0 Runs" }))) == "-100.00");
  ok("lose (wicket, result 2)", (await selectionResult(bet({ sid: 6, playerName:"Wicket" }))) == "-100.00");
  ok("win  (wicket, result 6)", (await selectionResult(bet({ sid: 6, result:"6" }))) == "531.00");
  // purane game pe asar nahi: lucky5 abhi bhi rdesc se chalta hai
  ok("lucky5 untouched", (await selectionResult({ isVirtual:false, eventId:1, casinoType:"lucky5", betType:"L", profit:"90", loss:"-100", sid:1, result:"1", playerName:"Low Card", resultDetails:{ rdesc:"Low Card#Odd" } })) == "90");

  await client.srem("diamondUndeclaredRoundId", "161261123161739", "161261123162032");
  console.log(fail ? `\n${fail} FAILED` : "\nALL PASSED");
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error("THREW", e); process.exit(1); });

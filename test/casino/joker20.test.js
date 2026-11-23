// joker20 (Teenpatti Joker 20-20): odds check + position + result (asli results pe bhi)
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
let fail = 0; const ok = (name, cond, extra="") => { if (!cond) fail++; console.log((cond ? "PASS " : "FAIL ") + name, extra); };
const defs = [[1,"Player A","joker20",1.98],[2,"Player B","joker20",1.98],[3,"Joker Even","joker20f",2.1],[4,"Joker Odd","joker20f",1.79],[5,"Joker Red","joker20f",1.95],[6,"Joker Black","joker20f",1.95],[7,"Joker Spade","joker20f",3.75],[8,"Joker Heart","joker20f",3.75],[9,"Joker Diamond","joker20f",3.75],[10,"Joker Club","joker20f",3.75]];
const MID = "169261123192828";
const live = (o = {}) => ({ message:"Data Fetched", code:0, error:false, data: { data: { mid:Number(MID), gtype:"joker20", status:"success", sub: defs.map(([sid,nat,subtype,b]) => ({ sid, nat, b, bs:1, l:0, ls:0, sr:sid, gstatus:"OPEN", subtype, etype:"Fancy", ...o })) } } });
const body = (o = {}) => ({ roundId:MID, sid:"1", rate:"1.98", amount:100, casinoType:"joker20", eventId:"3083", betFor:"winner", isLay:false, isLayBack:true, layBackType:"back", ...o });
const sids = (r) => r.data.allOddsData.map(x => x.sid).join(",");

(async () => {
  let r = await svc.checkCasinoOdds(live(), body(), {});
  ok("Player A back", r.status == "success" && r.data.rate == 1.98 && sids(r) == "1,2", r.message);
  r = await svc.checkCasinoOdds(live(), body({ sid:"5", rate:"1.95", betFor:"color" }), {});
  ok("Joker Red (color)", r.status == "success" && r.data.nat == "Joker Red" && sids(r) == "5,6", r.message);
  const color = r.data.allOddsData;
  r = await svc.checkCasinoOdds(live(), body({ sid:"4", rate:"1.79", betFor:"oddEven" }), {});
  ok("Joker Odd (oddEven)", r.status == "success" && sids(r) == "3,4", r.message);
  r = await svc.checkCasinoOdds(live(), body({ sid:"9", rate:"3.75", betFor:"suit" }), {});
  ok("Joker Diamond (suit)", r.status == "success" && sids(r) == "7,8,9,10", r.message);
  for (const bad of ["Joker Red", "joker20f", "suit", "winner", ""]) { r = await svc.checkCasinoOdds(live(), body({ sid:"5", rate:"1.95", betFor: bad }), {}); ok("Joker Red with betFor " + JSON.stringify(bad) + " rejected", r.status == "error", r.message); }
  r = await svc.checkCasinoOdds(live(), body({ rate:"2" }), {});
  ok("wrong rate rejected", r.status == "error", r.message);
  r = await svc.checkCasinoOdds(live(), body({ isLay:true, layBackType:"lay", rate:"0" }), {});
  ok("lay rejected (l = 0)", r.status == "error", r.message);
  r = await svc.checkCasinoOdds(live({ gstatus:"SUSPENDED", b:0 }), body({ rate:"0" }), {});
  ok("suspended rejected", r.status == "error", r.message);
  // ek hi market ki dono taraf: Red 100 + Black 100 -> worst case -5
  let p = await svc.getCasinoPosition([{ betType:"L", amount:100, sid:5, odds:1.95, casinoType:"joker20" }, { betType:"L", amount:100, sid:6, odds:1.95, casinoType:"joker20" }], color);
  ok("exposure Red + Black nets to -5", Math.min(...p.amountPos) == -5, JSON.stringify(p.positionArray));

  const res = (rdesc, win) => ({ rid:MID, ename:"Teenpatti Joker 20-20", rdesc, card:"6CC,2HH,KCC,10HH,AHH,5DD,ADD", winnat:rdesc.split("#")[0], win });
  ok("showResult", (await showResultConvert(res("Player B#Even#Black#Club", "2"))) == "Player B");
  const bet = (sid, o = {}) => ({ isVirtual:false, casinoType:"joker20", betType:"L", sid, playerName:defs[sid-1][1], amount:100, profit:"P", loss:"L", result:"2", resultDetails:res("Player B#Even#Black#Club", "2"), ...o });
  const want = { 1:"L", 2:"P", 3:"P", 4:"L", 5:"L", 6:"P", 7:"L", 8:"L", 9:"L", 10:"P" };
  let wrong = []; for (let sid = 1; sid <= 10; sid++) { const g = await selectionResult(bet(sid)); if (g != want[sid]) wrong.push(sid + ":" + g); }
  ok(`10 selections on "Player B#Even#Black#Club"`, wrong.length == 0, wrong.join(" "));
  ok("short rdesc -> refund", (await selectionResult(bet(5, { resultDetails:{ rdesc:"Player B" } }))) === 0);
  try {
    const feed = (await axios.get("https://casinoapi.tresting.com/v2/api/casinoData?casinoType=joker20", { timeout: 10000 })).data;
    ok("live feed format", feed.data.data.gtype == "joker20" && feed.data.data.sub.every((s, i) => s.sid == defs[i][0] && s.nat == defs[i][1] && s.subtype == defs[i][2]));
    let checked = 0, mism = [];
    for (const row of feed.data.result.res) {
      let m; try { const q = (await axios.get("https://casinoapi.tresting.com/v1/apiCalls?apiType=raviDiamondResultRoundWise&roundId=" + row.mid, { timeout: 10000 })).data; m = q.data && (q.data[0] || q.data.t1); } catch (e) { continue; }
      if (!m) continue;
      const c = String(m.card).split(",")[0]; const rank = c.slice(0, -2), suit = c.slice(-2); const num = { A:1, J:11, Q:12, K:13 }[rank] || Number(rank);
      const fromCard = { 3: num % 2 == 0, 4: num % 2 == 1, 5: suit == "HH" || suit == "DD", 6: suit == "SS" || suit == "CC", 7: suit == "SS", 8: suit == "HH", 9: suit == "DD", 10: suit == "CC", 1: String(m.win) == "1", 2: String(m.win) == "2" };
      for (let sid = 1; sid <= 10; sid++) { checked++; const g = await selectionResult(bet(sid, { result:m.win, resultDetails:m })); if ((g == "P") != fromCard[sid]) mism.push(row.mid + ":" + sid + " card=" + c + " rdesc=" + m.rdesc); }
    }
    ok(`real results vs joker card (${checked} checks)`, checked > 0 && mism.length == 0, mism.slice(0, 4).join(" | "));
  } catch (e) { ok("live check", false, e.message); }
  await client.srem("diamondUndeclaredRoundId", MID);
  console.log(fail ? `\n${fail} FAILED` : "\nALL PASSED");
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error("THREW", e); process.exit(1); });

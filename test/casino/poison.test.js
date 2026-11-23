// poison / poison20 (Teenpatti Poison): odds check + position + result (asli results pe bhi)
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
const defs = [[1,"Player A","",1.98],[2,"Player B","",1.98],[3,"Poison Even","o",2.1],[4,"Poison Odd","o",1.79],[5,"Poison Red","r",1.95],[6,"Poison Black","r",1.95],[7,"Poison Spade","c",3.75],[8,"Poison Heart","c",3.75],[9,"Poison Diamond","c",3.75],[10,"Poison Club","c",3.75]];

(async () => {
  for (const [type, eventId, ename] of [["poison", "3097", "Teenpatti Poison One Day"], ["poison20", "3098", "Teenpatti Poison 20-20"]]) {
    const MID = "174261123190150";
    const live = (o = {}) => ({ message:"Data Fetched", code:0, error:false, data: { data: { mid:Number(MID), gtype:type, status:"success",
      sub: defs.map(([sid,nat,suf,b]) => ({ sid, nat, b, bs:1, l: sid <= 2 ? 2.02 : 0, ls:1, sr:sid, gstatus:"OPEN", min:100, max:300000, gtype:type, subtype:type+suf, etype:"match", ...o })) } } });
    const body = (o = {}) => ({ roundId:MID, sid:"1", rate:"1.98", amount:100, casinoType:type, eventId, betFor:type, isLay:false, isLayBack:true, layBackType:"back", ...o });
    const sids = (r) => r.data.allOddsData.map(x => x.sid).join(",");
    let r = await svc.checkCasinoOdds(live(), body(), {});
    ok(`${type}: Player A back`, r.status == "success" && r.data.rate == 1.98 && r.data.nat == "Player A" && sids(r) == "1,2", r.message);
    const mainOdds = r.data.allOddsData;
    r = await svc.checkCasinoOdds(live(), body({ isLay:true, layBackType:"lay", rate:"2.02" }), {});
    ok(`${type}: Player A lay (l)`, r.status == "success" && r.data.rate == 2.02, r.message);
    r = await svc.checkCasinoOdds(live(), body({ sid:"4", rate:"1.79", betFor:type+"o" }), {});
    ok(`${type}: Poison Odd`, r.status == "success" && sids(r) == "3,4", r.message);
    r = await svc.checkCasinoOdds(live(), body({ sid:"6", rate:"1.95", betFor:type+"r" }), {});
    ok(`${type}: Poison Black`, r.status == "success" && sids(r) == "5,6", r.message);
    r = await svc.checkCasinoOdds(live(), body({ sid:"8", rate:"3.75", betFor:type+"c" }), {});
    ok(`${type}: Poison Heart`, r.status == "success" && sids(r) == "7,8,9,10", r.message);
    const suitOdds = r.data.allOddsData;
    r = await svc.checkCasinoOdds(live(), body({ sid:"8", rate:"3.75", betFor:"Poison Heart" }), {});
    ok(`${type}: betFor = nat rejected`, r.status == "error", r.message);
    r = await svc.checkCasinoOdds(live(), body({ sid:"8", rate:"3.75", betFor:type }), {});
    ok(`${type}: wrong subtype rejected`, r.status == "error", r.message);
    r = await svc.checkCasinoOdds(live(), body({ rate:"2" }), {});
    ok(`${type}: wrong rate rejected`, r.status == "error", r.message);
    r = await svc.checkCasinoOdds(live(), body({ roundId:"174261123190013" }), {});
    ok(`${type}: old round rejected`, r.status == "error", r.message);
    r = await svc.checkCasinoOdds(live({ gstatus:"SUSPENDED", b:0, l:0 }), body({ rate:"0" }), {});
    ok(`${type}: suspended rejected`, r.status == "error", r.message);
    r = await svc.checkCasinoOdds(live(), body({ sid:"8", rate:"0", betFor:type+"c", isLay:true, layBackType:"lay" }), {});
    ok(`${type}: lay on market without lay rejected`, r.status == "error", r.message);

    let p = await svc.getCasinoPosition([{ betType:"L", amount:100, sid:1, odds:1.98, casinoType:type }, { betType:"L", amount:100, sid:2, odds:1.98, casinoType:type }], mainOdds);
    ok(`${type}: position A + B`, p.positionArray[1] == "-2.00" && p.positionArray[2] == "-2.00", JSON.stringify(p.positionArray));
    p = await svc.getCasinoPosition([{ betType:"L", amount:100, sid:8, odds:3.75, casinoType:type }], suitOdds);
    ok(`${type}: position Heart`, p.positionArray[8] == "275.00" && p.positionArray[7] == "-100.00" && Math.min(...p.amountPos) == -100);

    const res = (rdesc, win) => ({ rid:MID, ename, rdesc, card:"10HH,3DD,10SS,1,1,1,1", winnat:rdesc.split("#")[0], win });
    ok(`${type}: showResult`, (await showResultConvert(res("Player A#Even#Red#Heart", "1"))) == "Player A");
    ok(`${type}: showResult manual`, (await showResultConvert({ gtype:type, win:"2" })) == "Player B");
    const bet = (sid, o = {}) => ({ isVirtual:false, casinoType:type, betType:"L", sid, playerName:defs[sid-1][1], amount:100, profit:"P", loss:"L", result:"1", resultDetails:res("Player A#Even#Red#Heart", "1"), ...o });
    const want = { 1:"P", 2:"L", 3:"P", 4:"L", 5:"P", 6:"L", 7:"L", 8:"P", 9:"L", 10:"L" };
    let wrong = []; for (let sid = 1; sid <= 10; sid++) { const g = await selectionResult(bet(sid)); if (g != want[sid]) wrong.push(sid + ":" + g); const k = await selectionResult(bet(sid, { betType:"K" })); if (k != (want[sid] == "P" ? "L" : "P")) wrong.push(sid + "K:" + k); }
    ok(`${type}: 10 selections back + lay on "Player A#Even#Red#Heart"`, wrong.length == 0, wrong.join(" "));
    ok(`${type}: no rdesc -> refund (fancy)`, (await selectionResult(bet(8, { resultDetails:{ rdesc:"" } }))) === 0);
    ok(`${type}: short rdesc -> refund (fancy)`, (await selectionResult(bet(4, { resultDetails:{ rdesc:"Player A" } }))) === 0);
    ok(`${type}: tie / unknown winner -> refund`, (await selectionResult(bet(1, { resultDetails:{ rdesc:"Tie#Even#Red#Heart" } }))) === 0);
    ok(`${type}: manual main result 2`, (await selectionResult(bet(2, { resultDetails: undefined, result:"2" }))) == "P");

    // asli results: mera hisaab == provider ke rdesc + poison card (pehla card) se nikla hisaab
    try {
      const feed = (await axios.get("https://casinoapi.tresting.com/v2/api/casinoData?casinoType=" + type, { timeout: 10000 })).data;
      ok(`${type}: live feed format`, feed.data.data.gtype == type && feed.data.data.sub.length == 10 && feed.data.data.sub.every((s, i) => s.sid == defs[i][0] && s.nat == defs[i][1] && s.subtype == type + defs[i][2]));
      let checked = 0, mism = [];
      for (const row of feed.data.result.res) {
        let m; try { const q = (await axios.get("https://casinoapi.tresting.com/v1/apiCalls?apiType=raviDiamondResultRoundWise&roundId=" + row.mid, { timeout: 10000 })).data; m = q.data && (q.data[0] || q.data.t1); } catch (e) { continue; }
        if (!m) continue;
        const c = String(m.card).split(",")[0]; const rank = c.slice(0, -2), suit = c.slice(-2);
        const num = { A:1, J:11, Q:12, K:13 }[rank] || Number(rank);
        const fromCard = { 3: num % 2 == 0, 4: num % 2 == 1, 5: suit == "HH" || suit == "DD", 6: suit == "SS" || suit == "CC", 7: suit == "SS", 8: suit == "HH", 9: suit == "DD", 10: suit == "CC", 1: String(m.win) == "1", 2: String(m.win) == "2" };
        for (let sid = 1; sid <= 10; sid++) { checked++; const g = await selectionResult(bet(sid, { result:m.win, resultDetails:m })); if ((g == "P") != fromCard[sid]) mism.push(row.mid + ":" + sid + " card=" + c + " rdesc=" + m.rdesc); }
      }
      ok(`${type}: real results vs poison card (${checked} checks)`, checked > 0 && mism.length == 0, mism.slice(0, 4).join(" | "));
    } catch (e) { ok(`${type}: live check`, false, e.message); }
    await client.srem("diamondUndeclaredRoundId", MID, "174261123190013");
  }
  console.log(fail ? `\n${fail} FAILED` : "\nALL PASSED");
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error("THREW", e); process.exit(1); });

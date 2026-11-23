// roulette12 (Beach Roulette): asli live feed ke saare 146 selection pe odds check + result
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
const { selectionResult, showResultConvert, getRouletteWinningNumbers } = loadWithInternals("Controllers/diamondCasino/diamondResult.Controller.js", ["selectionResult", "showResultConvert", "getRouletteWinningNumbers"]).__t;
let fail = 0; const ok = (name, cond, extra="") => { if (!cond) fail++; console.log((cond ? "PASS " : "FAIL ") + name, extra); };
const clone = (x) => JSON.parse(JSON.stringify(x));

(async () => {
  const feed = (await axios.get("https://casinoapi.tresting.com/v2/api/casinoData?casinoType=roulette12", { timeout: 10000 })).data;
  const MID = String(feed.data.data.mid);
  const open = (s = 1) => { const f = clone(feed); f.data.data.sub.forEach(x => x.s = s); return f; };
  const body = (o = {}) => ({ roundId:MID, sid:"7", rate:"36", amount:100, casinoType:"roulette12", eventId:"3092", betFor:"6", isLay:false, isLayBack:true, layBackType:"back", ...o });
  ok("live feed: 146 selections, gtype roulette12", feed.data.data.gtype == "roulette12" && feed.data.data.sub.length == 146);

  let r = await svc.checkCasinoOdds(open(), body(), {});
  ok("straight 6 (user ka payload)", r.status == "success" && r.data.rate == 36 && r.data.nat == "6" && r.data.sid == 7 && String(r.data.roundId) == MID && r.data.allOddsData.map(x => x.sid).join() == "7,lose", r.message + " " + JSON.stringify({ sid:r.data?.sid, nat:r.data?.nat, rate:r.data?.rate, all:r.data?.allOddsData?.map(x=>x.sid) }));
  const all = r.data.allOddsData;
  r = await svc.checkCasinoOdds(open(0), body(), {});
  ok("closed (s = 0) rejected", r.status == "error", r.message);
  r = await svc.checkCasinoOdds(open(), body({ rate:"35" }), {});
  ok("wrong rate rejected", r.status == "error", r.message);
  r = await svc.checkCasinoOdds(open(), body({ roundId:"175261123172920" }), {});
  ok("old round rejected", r.status == "error", r.message);
  r = await svc.checkCasinoOdds(open(), body({ betFor:"7" }), {});
  ok("betFor != selection rejected", r.status == "error", r.message);
  r = await svc.checkCasinoOdds(open(), body({ sid:"200" }), {});
  ok("unknown sid rejected", r.status == "error", r.message);
  r = await svc.checkCasinoOdds(open(), body({ isLay:true, layBackType:"lay", rate:"0" }), {});
  ok("lay rejected", r.status == "error", r.message);

  // saare 146 selection: odds match + naam samajh aana + rate ka number ki ginti se mel (b = 36 / ginti)
  let bad = [];
  for (const s of feed.data.data.sub) {
    const q = await svc.checkCasinoOdds(open(), body({ sid:String(s.i), rate:String(s.b), betFor:s.n }), {});
    const nums = getRouletteWinningNumbers(s.n);
    if (q.status != "success" || q.data.nat != s.n || !nums || new Set(nums).size != nums.length || Math.round(36 / nums.length) != s.b) bad.push(`${s.i}:${s.n}@${s.b}->${nums && nums.length}`);
  }
  ok("all 146 selections: odds ok, numbers parsed, rate == 36 / count", bad.length == 0, bad.slice(0, 8).join(" | "));

  // position: har chip ka exposure = stake
  let p = await svc.getCasinoPosition([{ betType:"L", amount:100, sid:7, odds:36, casinoType:"roulette12" }, { betType:"L", amount:50, sid:7, odds:36, casinoType:"roulette12" }], all);
  ok("position 2 chips on 6", p.positionArray[7] == "5250.00" && p.positionArray.lose == "-150.00", JSON.stringify(p.positionArray));

  // result
  const res = (win) => ({ rid:MID, ename:"Beach Roulette", rdesc:String(win), card:String(win), winnat:String(win), win:String(win) });
  ok("showResult 13", (await showResultConvert(res("13"))) == "13");
  ok("showResult 04 -> 4", (await showResultConvert(res("04"))) == "4");
  const bet = (nat, win, o = {}) => ({ isVirtual:false, eventId:3092, casinoType:"roulette12", betType:"L", sid:1, playerName:nat, betFor:nat, amount:100, profit:"P", loss:"L", result:win, resultDetails:res(win), ...o });
  const cases = [["13","13","P"],["13","12","L"],["6","06","P"],["0","00","P"],["0","0","P"],["0,1","00","P"],["0,1","01","P"],["0,1","02","L"],["12,15","13","L"],["13,14,15","13","P"],["10,11,13,14","13","P"],["11,12,14,15","13","L"],
    ["1st 12","12","P"],["1st 12","13","L"],["2nd 12","13","P"],["3rd 12","36","P"],["3rd 12","24","L"],
    ["1st Column","13","P"],["1st Column","34","P"],["2nd Column","13","L"],["2nd Column","35","P"],["3rd Column","36","P"],["3rd Column","13","L"],
    ["1 to 18","18","P"],["1 to 18","19","L"],["19 to 36","19","P"],["Red","13","L"],["Black","13","P"],["Red","12","P"],["Red","36","P"],["Black","35","P"],["Odd","13","P"],["Even","13","L"],["Even","36","P"],
    ["Red","00","L"],["Black","00","L"],["Odd","00","L"],["Even","00","L"],["1 to 18","00","L"],["1st 12","00","L"],["1st Column","00","L"],["3rd Column","00","L"],["0,1,2","00","P"],["0,2,3","01","L"],["0,1,2,3","03","P"]];
  let wrong = [];
  for (const [nat, win, want] of cases) { const got = await selectionResult(bet(nat, win)); if (got != want) wrong.push(`${nat}/${win}: ${got} != ${want}`); }
  ok(`${cases.length} win/loss cases`, wrong.length == 0, wrong.join(" | "));
  ok("red + black = 1..36, 18 each", getRouletteWinningNumbers("Red").length == 18 && getRouletteWinningNumbers("Black").length == 18 && new Set([...getRouletteWinningNumbers("Red"), ...getRouletteWinningNumbers("Black")]).size == 36);
  for (const badWin of ["", "37", "abc", undefined, "-1"]) ok("bad result " + JSON.stringify(badWin) + " -> refund", (await selectionResult(bet("Red", badWin))) === 0);
  ok("unknown selection name -> refund", (await selectionResult(bet("4th Column", "13"))) === 0);

  await client.srem("diamondUndeclaredRoundId", MID, "175261123172920");
  console.log(fail ? `\n${fail} FAILED` : "\nALL PASSED");
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error("THREW", e); process.exit(1); });

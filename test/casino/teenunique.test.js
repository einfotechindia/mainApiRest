// teenunique (Unique Teenpatti): odds check + position + haath ka muqabla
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
const { selectionResult, showResultConvert, getTeenpattiHandScore, compareTeenpattiHands } = loadWithInternals("Controllers/diamondCasino/diamondResult.Controller.js", ["selectionResult", "showResultConvert", "getTeenpattiHandScore", "compareTeenpattiHands"]).__t;
let fail = 0; const ok = (name, cond, extra="") => { if (!cond) fail++; console.log((cond ? "PASS " : "FAIL ") + name, extra); };
const MID = "172261123191257";
const live = (o = {}) => ({ message:"Data Fetched", code:0, error:false, data: { data: { mid:MID, lt:20, ft:30, card:"1,1,1,1,1,1", gtype:"teenunique", status:"success", sub:[{ b:1.98, bs:300000, l:0, ls:0, sr:1, gstatus:"OPEN", min:100, max:100000, subtype:"teenunique", etype:"fancy", ...o }] } } });
const body = (o = {}) => ({ roundId:MID, sid:"1", rate:"1.98", amount:100, casinoType:"teenunique", eventId:"3096", betFor:"1,3,5", isLay:false, isLayBack:true, layBackType:"back", ...o });

(async () => {
  let r = await svc.checkCasinoOdds(live(), body(), {});
  ok("odds match", r.status == "success" && r.data.rate == 1.98 && r.data.sid == 1 && r.data.nat == "Cards 1,3,5" && r.data.betFor == "1,3,5" && r.data.allOddsData.map(x => x.sid).join() == "1,lose", r.message + " " + JSON.stringify({ sid:r.data?.sid, nat:r.data?.nat, rate:r.data?.rate, roundId:r.data?.roundId }));
  const all = r.data.allOddsData;
  for (const bad of ["1,2", "1,2,3,4", "1,1,2", "1,2,7", "0,1,2", "", "a,b,c", "1,2,3,4,5,6"]) { r = await svc.checkCasinoOdds(live(), body({ betFor: bad }), {}); ok("bad cards " + JSON.stringify(bad) + " rejected", r.status == "error", r.message); }
  r = await svc.checkCasinoOdds(live(), body({ betFor: " 6, 2 ,4 " }), {});
  ok("spaces / any order accepted", r.status == "success" && r.data.nat == "Cards 6,2,4");
  r = await svc.checkCasinoOdds(live(), body({ rate:"1.95" }), {});
  ok("wrong rate rejected", r.status == "error", r.message);
  r = await svc.checkCasinoOdds(live(), body({ roundId:"172261123191046" }), {});
  ok("old round rejected", r.status == "error", r.message);
  r = await svc.checkCasinoOdds(live({ gstatus:"SUSPENDED", b:0 }), body({ rate:"0" }), {});
  ok("closed rejected", r.status == "error", r.message);
  r = await svc.checkCasinoOdds(live({ l:2.02 }), body({ isLay:true, layBackType:"lay", rate:"2.02" }), {});
  ok("lay rejected", r.status == "error", r.message);
  let p = await svc.getCasinoPosition([{ betType:"L", amount:100, sid:1, odds:1.98, casinoType:"teenunique" }], all);
  ok("position", p.positionArray[1] == "98.00" && p.positionArray.lose == "-100.00", JSON.stringify(p.positionArray));

  // ---- haath ka darja
  const beats = (a, b) => compareTeenpattiHands(getTeenpattiHandScore(a.split(",")), getTeenpattiHandScore(b.split(",")));
  const order = ["AHH,KHH,QHH", "AHH,2HH,3HH", "KHH,QHH,JHH", "4HH,3HH,2HH", "ASS,AHH,ADD", "2SS,2HH,2DD", "ASS,KHH,QDD", "ASS,2HH,3DD", "KSS,QHH,JDD", "4SS,3HH,2DD", "AHH,KHH,JHH", "AHH,KHH,10HH", "7HH,5HH,2HH", "5HH,3HH,2HH", "ASS,AHH,KDD", "ASS,AHH,2DD", "KSS,KHH,ADD", "2SS,2HH,3DD", "ASS,KHH,JDD", "ASS,QHH,JDD", "KSS,QHH,10DD", "5SS,3HH,2DD"];
  let bad = []; for (let i = 0; i < order.length; i++) for (let j = 0; j < order.length; j++) { const want = i < j ? 1 : i > j ? -1 : 0; if (beats(order[i], order[j]) != want) bad.push(order[i] + " vs " + order[j]); }
  ok(`hand ranking: ${order.length} hands in order (${order.length * order.length} comparisons)`, bad.length == 0, bad.slice(0, 4).join(" | "));
  ok("same ranks, different suits -> equal", beats("ASS,KHH,JDD", "AHH,KDD,JCC") == 0);
  ok("pair: higher pair wins over kicker", beats("3SS,3HH,2DD", "2SS,2HH,ADD") == 1);
  ok("pair: same pair, kicker decides", beats("9SS,9HH,KDD", "9DD,9CC,QSS") == 1);
  ok("invalid card -> null", getTeenpattiHandScore(["1", "KHH", "QDD"]) === null && getTeenpattiHandScore(["ASS", "KHH"]) === null);

  // ---- settlement
  const res = (card) => ({ rid:MID, ename:"Unique Teenpatti", rdesc:"Won", card, winnat:"Result", win:"0" });
  ok("showResult", (await showResultConvert(res("JSS,JDD,9HH,ASS,ACC,KCC"))) == "JSS,JDD,9HH,ASS,ACC,KCC");
  const bet = (betFor, card, o = {}) => ({ isVirtual:false, eventId:3096, casinoType:"teenunique", betType:"L", sid:1, playerName:"Cards " + betFor, betFor, amount:100, profit:"P", loss:"L", result:"0", resultDetails:res(card), ...o });
  // JSS,JDD,9HH | ASS,ACC,KCC : pair of J vs pair of A
  ok("1,2,3 (pair J) loses to 4,5,6 (pair A)", (await selectionResult(bet("1,2,3", "JSS,JDD,9HH,ASS,ACC,KCC"))) == "L");
  ok("4,5,6 (pair A) wins", (await selectionResult(bet("4,5,6", "JSS,JDD,9HH,ASS,ACC,KCC"))) == "P");
  ok("order of positions does not matter", (await selectionResult(bet("6,4,5", "JSS,JDD,9HH,ASS,ACC,KCC"))) == "P");
  // 8DD,10DD,8SS,QCC,10CC,JSS : 1,3,5 = 8,8,10 (pair 8) vs 10,Q,J (sequence) -> lose ; 2,4,6 = 10,Q,J sequence wins
  ok("pair loses to sequence", (await selectionResult(bet("1,3,5", "8DD,10DD,8SS,QCC,10CC,JSS"))) == "L");
  ok("sequence wins", (await selectionResult(bet("2,4,6", "8DD,10DD,8SS,QCC,10CC,JSS"))) == "P");
  ok("exact tie -> refund", (await selectionResult(bet("1,2,3", "ASS,KHH,JDD,AHH,KDD,JCC"))) === 0);
  ok("cards not all dealt -> refund", (await selectionResult(bet("1,2,3", "2HH,5CC,QDD,8DD,JSS,1"))) === 0);
  ok("no cards -> refund", (await selectionResult(bet("1,2,3", ""))) === 0);
  ok("bad positions -> refund", (await selectionResult(bet("1,2,9", "JSS,JDD,9HH,ASS,ACC,KCC"))) === 0);
  // har 20 tarah ka chunav: ulta chunav hamesha ulta nateeja de
  const combos = []; for (let a = 1; a <= 4; a++) for (let b = a + 1; b <= 5; b++) for (let c = b + 1; c <= 6; c++) combos.push([a, b, c]);
  let wrong = 0; for (const table of ["JSS,JDD,9HH,ASS,ACC,KCC", "2HH,5CC,QDD,8DD,JSS,QHH", "6HH,JDD,10SS,3CC,7HH,4HH"]) for (const c of combos) { const other = [1,2,3,4,5,6].filter(x => !c.includes(x)); const x = await selectionResult(bet(c.join(","), table)), y = await selectionResult(bet(other.join(","), table)); if (!((x == "P" && y == "L") || (x == "L" && y == "P") || (x === 0 && y === 0))) wrong++; }
  ok("all 20 selections x 3 tables: opposite selection gives opposite result", wrong == 0, "wrong: " + wrong);

  await client.srem("diamondUndeclaredRoundId", MID, "172261123191046");
  console.log(fail ? `\n${fail} FAILED` : "\nALL PASSED");
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error("THREW", e); process.exit(1); });

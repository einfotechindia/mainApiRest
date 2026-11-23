// joker1 / joker120 (Unlimited Joker): odds check, joker card rules, settlement with and without a joker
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
const { selectionResult, getTeenpattiHandScore, getTeenpattiBestScoreWithJoker, compareTeenpattiHands } = loadWithInternals("Controllers/diamondCasino/diamondResult.Controller.js", ["selectionResult", "getTeenpattiHandScore", "getTeenpattiBestScoreWithJoker", "compareTeenpattiHands"]).__t;
let fail = 0; const ok = (name, cond, extra="") => { if (!cond) fail++; console.log((cond ? "PASS " : "FAIL ") + name, extra); };
const MID = "168261123192705";

(async () => {
  for (const type of ["joker1", "joker120"]) {
    const live = (card = "1,1,1,1,1,1", o = {}) => ({ message:"x", code:0, error:false, data: { data: { mid:Number(MID), card, gtype:type, sub:[{ sid:14, nat:"Player A", b:2.07, l: type == "joker1" ? 2.2 : 0, gstatus:"OPEN", subtype:"jokerno", etype:"match", ...o }, { sid:140, nat:"Player B", b:1.85, l: type == "joker1" ? 1.92 : 0, gstatus:"OPEN", subtype:"jokerno", etype:"match", ...o }] } } });
    const body = (o = {}) => ({ roundId:MID, sid:"14", rate:"2.07", amount:100, casinoType:type, eventId:"3088", betFor:"jokerno", isLay:false, isLayBack:true, layBackType:"back", ...o });
    let r = await svc.checkCasinoOdds(live(), body(), {});
    ok(`${type}: Player A back, no joker`, r.status == "success" && r.data.rate == 2.07 && r.data.allOddsData.map(x => x.sid).join() == "14,140", r.message);
    r = await svc.checkCasinoOdds(live(), body({ rate:"2.5" }), {});
    ok(`${type}: wrong rate rejected`, r.status == "error", r.message);
    r = await svc.checkCasinoOdds(live(), body({ roundId:"168261123192446" }), {});
    ok(`${type}: old round rejected`, r.status == "error", r.message);
    r = await svc.checkCasinoOdds(live(), body({ betFor:"winner" }), {});
    ok(`${type}: betFor != subtype rejected`, r.status == "error", r.message);
    const b1 = body({ jokerCard:" k " }); r = await svc.checkCasinoOdds(live(), b1, {});
    ok(`${type}: joker K accepted before cards (normalised)`, r.status == "success" && b1.jokerCard === "K", r.message + " " + b1.jokerCard);
    r = await svc.checkCasinoOdds(live(), body({ jokerCard:"11" }), {});
    ok(`${type}: invalid joker rejected`, r.status == "error", r.message);
    r = await svc.checkCasinoOdds(live("9SS,1,1,1,1,1"), body({ jokerCard:"9" }), {});
    ok(`${type}: joker after a card is dealt rejected`, r.status == "error", r.message);
    r = await svc.checkCasinoOdds(live("9SS,1,1,1,1,1"), body(), {});
    ok(`${type}: bet without joker after a card is dealt accepted`, r.status == "success", r.message);
    if (type == "joker1") { r = await svc.checkCasinoOdds(live(), body({ sid:"140", rate:"1.92", isLay:true, layBackType:"lay" }), {}); ok("joker1: Player B lay", r.status == "success" && r.data.rate == 1.92, r.message); }
    else { r = await svc.checkCasinoOdds(live(), body({ isLay:true, layBackType:"lay", rate:"0" }), {}); ok("joker120: lay rejected (l = 0)", r.status == "error", r.message); }
  }

  // ---- best hand with a joker (rules page examples of the reference site)
  const best = (cards, joker) => getTeenpattiBestScoreWithJoker(cards.split(","), joker);
  const cmp = (a, ja, b, jb) => compareTeenpattiHands(best(a, ja), best(b, jb));
  ok("rules example 1: joker 2 -> 2,8,4 beats K,Q,10", cmp("2CC,8HH,4DD", "2", "KHH,QCC,10SS", "2") == 1);
  ok("rules example 2: joker 4 -> 4,9c,Ac beats color A,J,Q of diamonds", cmp("4HH,9CC,ACC", "4", "ADD,JDD,QDD", "4") == 1);
  ok("joker pairs up: joker + 6,6 = trail of 6 (real joker20 round)", best("5SS,6HH,6SS", "5")[0] == 5 && cmp("5SS,6HH,6SS", "5", "9HH,QSS,9CC", "5") == 1);
  ok("joker completes a pure sequence", best("7HH,8HH,2CC", "2")[0] == 6);
  ok("three jokers = A-K-Q pure sequence", JSON.stringify(best("5SS,5HH,5DD", "5")) == "[6,15]");
  ok("no joker card in hand -> unchanged", JSON.stringify(best("KHH,QCC,10SS", "2")) == JSON.stringify(getTeenpattiHandScore(["KHH", "QCC", "10SS"])));
  ok("empty joker -> unchanged", JSON.stringify(best("2CC,8HH,4DD", "")) == JSON.stringify(getTeenpattiHandScore(["2CC", "8HH", "4DD"])));
  ok("pure sequence beats trail", compareTeenpattiHands(getTeenpattiHandScore(["4HH", "3HH", "2HH"]), getTeenpattiHandScore(["ASS", "AHH", "ADD"])) == 1);

  // ---- settlement
  const res = (card, rdesc) => ({ rid:MID, ename:"Unlimited Joker 20-20", rdesc, card, winnat:"Result", win: rdesc == "Player A" ? "1" : "2" });
  const bet = (nat, card, rdesc, o = {}) => ({ isVirtual:false, casinoType:"joker120", betType:"L", sid: nat == "Player A" ? 14 : 140, playerName:nat, betFor:"jokerno", amount:100, profit:"P", loss:"L", result: rdesc == "Player A" ? "1" : "2", resultDetails:res(card, rdesc), jokerCard:"", ...o });
  // table: A = 2CC,8HH,4DD ; B = KHH,QCC,10SS  -> provider (no joker) says Player B
  const T1 = "2CC,KHH,8HH,QCC,4DD,10SS";
  ok("no joker: follows provider (B wins)", (await selectionResult(bet("Player A", T1, "Player B"))) == "L" && (await selectionResult(bet("Player B", T1, "Player B"))) == "P");
  ok("joker 2: Player A now wins", (await selectionResult(bet("Player A", T1, "Player B", { jokerCard:"2" }))) == "P" && (await selectionResult(bet("Player B", T1, "Player B", { jokerCard:"2" }))) == "L");
  ok("joker 2, lay Player B wins", (await selectionResult(bet("Player B", T1, "Player B", { jokerCard:"2", betType:"K", casinoType:"joker1" }))) == "P");
  ok("joker K helps B too (both hands): B stays winner", (await selectionResult(bet("Player B", T1, "Player B", { jokerCard:"K" }))) == "P");
  ok("joker not on table: same as provider", (await selectionResult(bet("Player B", T1, "Player B", { jokerCard:"7" }))) == "P");
  ok("joker + cards not complete -> refund", (await selectionResult(bet("Player A", "2CC,KHH,8HH,1,1,1", "Player B", { jokerCard:"2" }))) === 0);
  // A = 5SS,5HH,KDD ; B = 5DD,5CC,KSS with joker 5 -> both best hands equal -> refund
  ok("joker makes both hands equal -> refund", (await selectionResult(bet("Player A", "5SS,5DD,5HH,5CC,KDD,KSS", "Player A", { jokerCard:"5" }))) === 0);

  // ---- asli results: bina joker ke mera haath ka hisaab provider ke nateeje se mile
  let n = 0, bad = [];
  for (const type of ["joker1", "joker120", "teen3"]) {
    try {
      const feed = (await axios.get("https://casinoapi.tresting.com/v2/api/casinoData?casinoType=" + type, { timeout: 10000 })).data;
      for (const row of feed.data.result.res) {
        let m; try { const q = (await axios.get("https://casinoapi.tresting.com/v1/apiCalls?apiType=raviDiamondResultRoundWise&roundId=" + row.mid, { timeout: 10000 })).data; m = q.data && (q.data[0] || q.data.t1); } catch (e) { continue; }
        if (!m || !m.card) continue; const c = m.card.split(","); if (c.length != 6 || c.includes("1")) continue;
        const w = compareTeenpattiHands(getTeenpattiHandScore([c[0], c[2], c[4]]), getTeenpattiHandScore([c[1], c[3], c[5]]));
        n++; if ((w > 0 ? "1" : w < 0 ? "2" : "0") != String(m.win)) bad.push(type + " " + m.card + " win=" + m.win);
      }
    } catch (e) { }
  }
  ok(`real results without joker: my hand comparison == provider winner (${n} hands)`, n > 0 && bad.length == 0, bad.slice(0, 4).join(" | "));

  await client.srem("diamondUndeclaredRoundId", MID, "168261123192446");
  console.log(fail ? `\n${fail} FAILED` : "\nALL PASSED");
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error("THREW", e); process.exit(1); });

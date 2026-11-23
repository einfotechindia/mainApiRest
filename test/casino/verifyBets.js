// Settlement checker (read-only): given round ids, waits for the provider result and for the
// cron to settle the bets, then compares each bet's profitLoss with an independently computed
// expectation. By default it only watches (the cron settles). With SETTLE=1 it runs saveResult
// for these rounds itself as soon as the provider has declared them (use when the cron is off).
//   node verifyBets.js <roundId> [<roundId> ...]        (env WAIT_SECONDS default 240, SETTLE=1)
process.chdir("/Users/shubhamgupta/Desktop/code/projects/main/api");
const path = require("path");
const req = require("module").createRequire(path.join(process.cwd(), "package.json"));
req("dotenv").config();
const mongoose = req("mongoose"), axios = req("axios");

const ROUNDS = process.argv.slice(2);
const WAIT = Number(process.env.WAIT_SECONDS || 240) * 1000;
const RESULT_URL = "https://casinoapi.tresting.com/v1/apiCalls?apiType=raviDiamondResultRoundWise&roundId=";
const RED = [1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const { expectAmount, SIDE_BET_CASINOS } = require("./expectSideBets");

// true = selection came, false = it did not, null = void (stake back)
function selectionCame(bet, m) {
  const win = String(m.win);
  const name = String(bet.playerName || "");
  switch (bet.casinoType) {
    case "lucky15": return String(bet.sid) === win;
    case "teen3": return win === "1" || win === "2" ? String(bet.sid) === win : null;
    case "cmatch20": return Number(name.replace(/\D/g, "")) + Number(win) >= 12;
    case "3cardj": {
      const ranks = String(m.cards || "").split(",").map((c) => c.trim().replace(/(SS|HH|DD|CC)$/, ""));
      const hit = String(bet.betFor).split(",").some((c) => ranks.includes(c.trim().toUpperCase()));
      return String(bet.sid) === "1" ? hit : !hit;
    }
    case "dolidana": {
      const parts = String(m.rdesc || "").split("#");
      if (name === "Player A" || name === "Player B") return parts[0].trim() === name;
      const [, anyPair, pair, total, oddEven, l7] = parts;   // provider's own text for the roll
      if (name === "Any Pair") return anyPair === "Yes";
      if (/ Pair$/.test(name)) return pair + " Pair" === name;
      if (/^Sum Total/.test(name)) return "Sum Total " + total === name;
      if (name === "Odd" || name === "Even") return oddEven === name;
      return l7 === name;
    }
    case "joker1":
    case "joker120": {
      if (bet.jokerCard) {
        // separately written evaluator: joker rank is wild in both hands; Pure Sequence > Trail > Sequence > Color > Pair > High
        const RV = { A: 14, K: 13, Q: 12, J: 11 };
        const P = (c) => { const x = String(c).trim().toUpperCase(); return { r: x.slice(0, -2), v: RV[x.slice(0, -2)] || Number(x.slice(0, -2)), s: x.slice(-2) }; };
        const sc = (h) => { const v = h.map((c) => c.v).sort((a, b) => b - a), fl = h.every((c) => c.s === h[0].s), tr = v[0] === v[2], low = v.join() === "14,3,2", sq = !tr && (low || (v[0] - v[1] === 1 && v[1] - v[2] === 1)), sr = v.join() === "14,13,12" ? 15 : low ? 14 : v[0];
          if (sq && fl) return 6e6 + sr; if (tr) return 5e6 + v[0]; if (sq) return 4e6 + sr; if (fl) return 3e6 + v[0] * 400 + v[1] * 20 + v[2];
          if (v[0] === v[1]) return 2e6 + v[0] * 20 + v[2]; if (v[1] === v[2]) return 2e6 + v[1] * 20 + v[0]; return 1e6 + v[0] * 400 + v[1] * 20 + v[2]; };
        const deck = []; for (const r of ["A", "K", "Q", "J", "10", "9", "8", "7", "6", "5", "4", "3", "2"]) for (const s of ["SS", "HH", "DD", "CC"]) deck.push(P(r + s));
        const best = (h) => { const fixed = h.filter((c) => c.r !== String(bet.jokerCard).toUpperCase()); let top = sc(h); const rec = (cur) => { if (cur.length === 3) { top = Math.max(top, sc(cur)); return; } for (const d of deck) rec([...cur, d]); }; if (fixed.length < 3) rec(fixed); return top; };
        const c = String(m.card || "").split(",").map(P); if (c.length !== 6) return undefined;
        const a = best([c[0], c[2], c[4]]), b = best([c[1], c[3], c[5]]);
        return a === b ? null : (a > b ? "Player A" : "Player B") === name;
      }
      const winner = String(m.rdesc || "").split("#")[0].trim();
      return winner === "Player A" || winner === "Player B" ? winner === name : undefined;
    }
    case "teenunique": {
      // separately written evaluator: 3 chosen positions vs the other 3
      const all = String(m.card || "").split(",").map((c) => c.trim());
      const pos = String(bet.betFor).split(",").map((x) => Number(x.trim()));
      const val = (c) => ({ A: 14, K: 13, Q: 12, J: 11 })[c.slice(0, -2)] || Number(c.slice(0, -2));
      const score = (hand) => {
        const v = hand.map(val).sort((a, b) => b - a), flush = new Set(hand.map((c) => c.slice(-2))).size === 1;
        const trail = v[0] === v[2], low = v.join() === "14,3,2", seq = !trail && (low || (v[0] - v[1] === 1 && v[1] - v[2] === 1));
        if (trail) return 5e6 + v[0];
        if (seq) return (flush ? 6e6 : 4e6) + (v.join() === "14,13,12" ? 15 : low ? 14 : v[0]);
        if (flush) return 3e6 + v[0] * 400 + v[1] * 20 + v[2];
        if (v[0] === v[1]) return 2e6 + v[0] * 20 + v[2];
        if (v[1] === v[2]) return 2e6 + v[1] * 20 + v[0];
        return 1e6 + v[0] * 400 + v[1] * 20 + v[2];
      };
      const mine = score(pos.map((p) => all[p - 1])), theirs = score(all.filter((c, i) => !pos.includes(i + 1)));
      return mine === theirs ? null : mine > theirs;
    }
    case "poison":
    case "poison20":
    case "joker20": {
      const parts = String(m.rdesc || "").split("#").map((x) => x.trim());
      if (name === "Player A" || name === "Player B") return parts[0] === "Player A" || parts[0] === "Player B" ? parts[0] === name : null;
      const want = name.replace(/^(Poison|Joker) /, "");
      const sid = Number(bet.sid);
      return sid <= 4 ? parts[1] === want : sid <= 6 ? parts[2] === want : parts[3] === want;
    }
    case "roulette11":
    case "roulette12":
    case "roulette13": {
      const n = Number(win);
      if (/^\d+(,\d+)*$/.test(name)) return name.split(",").map(Number).includes(n);
      const table = {
        "1st 12": n >= 1 && n <= 12, "2nd 12": n >= 13 && n <= 24, "3rd 12": n >= 25,
        "1st Column": n >= 1 && n % 3 === 1, "2nd Column": n >= 1 && n % 3 === 2, "3rd Column": n >= 1 && n % 3 === 0,
        "1 to 18": n >= 1 && n <= 18, "19 to 36": n >= 19, "Red": RED.includes(n), "Black": n >= 1 && !RED.includes(n),
        "Odd": n % 2 === 1, "Even": n >= 1 && n % 2 === 0,
      };
      return name in table ? table[name] : undefined;
    }
    default: return undefined;
  }
}

(async () => {
  if (!ROUNDS.length) { console.log("usage: node verifyBets.js <roundId> ..."); process.exit(1); }
  await mongoose.connect(process.env.DATABASE_URL, { serverSelectionTimeoutMS: 8000 });
  const Bet = req("./Models/BetsList/CasinoBetsList.model");
  const started = Date.now();
  const results = {};
  let bets = [];
  let settled = false;
  while (Date.now() - started < WAIT) {
    for (const r of ROUNDS) {
      if (results[r]) continue;
      try { const q = (await axios.get(RESULT_URL + r, { timeout: 8000 })).data; results[r] = q.data && (q.data[0] || q.data.t1); } catch (e) { }
    }
    if (process.env.SETTLE === "1" && !settled && ROUNDS.every((r) => results[r])) {
      settled = true;
      const ctl = req("./Controllers/diamondCasino/diamondResult.Controller");
      const res = { status() { return res; }, json(b) { console.log("saveResult:", b.message, JSON.stringify(b.data)); return res; } };
      await ctl.saveResult({ body: { declaredRoundIdArray: ROUNDS } }, res);
      await sleep(3000);
    }
    bets = await Bet.find({ roundId: { $in: ROUNDS } }).lean();
    if (ROUNDS.every((r) => results[r]) && bets.length && bets.every((b) => b.isDeclare)) break;
    await sleep(5000);
  }
  let wrong = 0, pending = 0;
  for (const b of bets) {
    const m = results[b.roundId];
    const row = { game: b.casinoType, round: b.roundId, sel: b.playerName, betFor: b.betFor, ...(b.jokerCard ? { joker: b.jokerCard } : {}), type: b.betType === "K" ? "Lay" : "Back", odds: b.odds, profit: b.profit, loss: b.loss };
    if (!m) { pending++; console.log("NO RESULT  ", JSON.stringify(row)); continue; }
    row.result = m.cards || m.card || m.win; row.showResult = b.showResult;
    if (!b.isDeclare) { pending++; console.log("NOT SETTLED", JSON.stringify(row)); continue; }
    const ruleFile = req("./Services/DiamondCasino/casinoRules").get(b.casinoType);
    if (ruleFile) {
      const want = ruleFile.expect ? ruleFile.expect(b, m) : undefined;
      if (want === undefined) { console.log("NOT RECOMPUTED", JSON.stringify({ ...row, profitLoss: b.profitLoss, rdesc: m.rdesc })); continue; }
      const good = Number(b.profitLoss) === Number(want);
      if (!good) wrong++;
      console.log(good ? "OK         " : "WRONG      ", JSON.stringify({ ...row, profitLoss: b.profitLoss, expected: want, rdesc: m.rdesc }));
      continue;
    }
    if (SIDE_BET_CASINOS.includes(b.casinoType)) {
      // these have payout tables / half losses, so the expected amount comes from expectSideBets.js
      const want = expectAmount(b, m);
      if (want === undefined) { console.log("PROVIDER TIE-BREAK", JSON.stringify({ ...row, profitLoss: b.profitLoss, rdesc: m.rdesc })); continue; }
      const good = Number(b.profitLoss) === Number(want);
      if (!good) wrong++;
      console.log(good ? "OK         " : "WRONG      ", JSON.stringify({ ...row, profitLoss: b.profitLoss, expected: want, rdesc: m.rdesc }));
      continue;
    }
    const came = selectionCame(b, m);
    if (came === undefined) { wrong++; console.log("NO RULE    ", JSON.stringify(row)); continue; }
    const betWon = came === null ? null : (b.betType === "K" ? !came : came);
    const expected = betWon === null ? 0 : betWon ? Number(b.profit) : Number(b.loss);
    const ok = Number(b.profitLoss) === expected;
    if (!ok) wrong++;
    console.log(ok ? "OK         " : "WRONG      ", JSON.stringify({ ...row, profitLoss: b.profitLoss, expected: (betWon === null ? "VOID " : betWon ? "WIN " : "LOSE ") + expected }));
  }
  console.log(`bets: ${bets.length} | wrong: ${wrong} | not settled: ${pending} | waited ${Math.round((Date.now() - started) / 1000)}s`);
  process.exit(wrong || pending ? 1 : 0);
})().catch((e) => { console.log("FAILED:", e && e.message || e); process.exit(1); });

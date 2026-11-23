// Sic Bo (sicbo, eventId 3099) — three dice. sicbo2.js reuses this file through module.exports.build.
//
//   feed   : data.sub[] = { sid, nat, b, l: 0, gstatus: "OPEN"|"SUSPENDED", subtype: "sicbo", etype: "Fancy" }, round = data.mid,
//            data.card = "1,1,1" while the round runs (placeholder)
//   result : { rid, ename: "Sic Bo", rdesc: "1,3,6", card: "1,3,6", winnat: "1,3,6", win: "10" }  (win = total of the three dice)
//
// The feed rate b is "b TO 1" (Small = 1, Triple = 150), NOT a decimal rate: a winning bet pays stake x b.
// The bet-placing code stores profit = stake x (rate - 1), so settlement here does not use bet.profit; it pays from
// the fixed table below, and a bet is only accepted while the feed rate equals the table.
//
//   sid  selection                 pays   wins when
//   1    Small                     1      total 4-10 and the dice are not a triple
//   2    BIG                       1      total 11-17 and the dice are not a triple
//   3    Any Triple                30     all three dice the same
//   4/5  ODD / Even                1      total odd / even and the dice are not a triple
//   6-11 Double N                  8      at least two dice show N
//   12-17 Triple N                 150    all three dice show N
//   18-31 Total 4 … Total 17       50,20,15,12,8,6,6,6,6,8,12,15,20,50
//   32-46 Combination A and B      5      one die shows A and another shows B
//   47-52 Single N                 1/2/3  N on one / two / three dice pays 1 / 2 / 3 (reference site's Rules popup)
const { settleAmount, stakeOf } = require("./_helpers");

const TOTAL_PAYS = { 4: 50, 5: 20, 6: 15, 7: 12, 8: 8, 9: 6, 10: 6, 11: 6, 12: 6, 13: 8, 14: 12, 15: 15, 16: 20, 17: 50 };
// Small / BIG / ODD / Even lose when the three dice are a triple — stated in the reference site's Rules popup and on
// the board itself ("1:1 Lose if Any Triple").
const TRIPLE_BEATS_EVEN_MONEY_BETS = true;

// selection name -> { kind, a, b, pays } or null (unknown / blocked)
const readSelection = (name) => {
  const text = String(name === undefined || name === null ? "" : name).trim().toUpperCase().replace(/\s+/g, " ");
  let match;
  if (text == "SMALL") return { kind: "small", pays: 1 };
  if (text == "BIG") return { kind: "big", pays: 1 };
  if (text == "ODD") return { kind: "odd", pays: 1 };
  if (text == "EVEN") return { kind: "even", pays: 1 };
  if (text == "ANY TRIPLE") return { kind: "anyTriple", pays: 30 };
  if ((match = text.match(/^DOUBLE ([1-6])$/))) return { kind: "double", a: Number(match[1]), pays: 8 };
  if ((match = text.match(/^TRIPLE ([1-6])$/))) return { kind: "triple", a: Number(match[1]), pays: 150 };
  if ((match = text.match(/^TOTAL (\d{1,2})$/))) return TOTAL_PAYS[Number(match[1])] ? { kind: "total", a: Number(match[1]), pays: TOTAL_PAYS[Number(match[1])] } : null;
  if ((match = text.match(/^COMBINATION ([1-6]) AND ([1-6])$/))) return match[1] != match[2] ? { kind: "combination", a: Number(match[1]), b: Number(match[2]), pays: 5 } : null;
  if ((match = text.match(/^SINGLE ([1-6])$/))) return { kind: "single", a: Number(match[1]), pays: 1 };
  return null;
};

// "1,3,6" -> [1, 3, 6]; anything else (also the "1,1,1" placeholder cannot be told apart, so the total is checked too) -> null
const readDice = (text) => {
  const parts = String(text === undefined || text === null ? "" : text).split(",").map((part) => part.trim());
  if (parts.length != 3 || !parts.every((part) => /^[1-6]$/.test(part))) return null;
  return parts.map(Number);
};

const cameFor = (selection, dice) => {
  const total = dice[0] + dice[1] + dice[2];
  const isTriple = dice[0] == dice[1] && dice[1] == dice[2];
  const count = (face) => dice.filter((die) => die == face).length;
  const tripleLoses = isTriple && TRIPLE_BEATS_EVEN_MONEY_BETS;
  switch (selection.kind) {
    case "small": return total >= 4 && total <= 10 && !tripleLoses;
    case "big": return total >= 11 && total <= 17 && !tripleLoses;
    case "odd": return total % 2 == 1 && !tripleLoses;
    case "even": return total % 2 == 0 && !tripleLoses;
    case "anyTriple": return isTriple;
    case "double": return count(selection.a) >= 2;
    case "triple": return count(selection.a) == 3;
    case "total": return total == selection.a;
    case "combination": return count(selection.a) >= 1 && count(selection.b) >= 1;
    case "single": return count(selection.a) >= 1;
    default: return null;
  }
};

const build = (casinoType, eventId, ename, exampleRound) => ({
  casinoType,
  eventId,
  resultNames: [ename],
  backOnly: true, // l is always 0, also in open rounds

  parseFeed(feedData) {
    if (!feedData || !Array.isArray(feedData.sub)) return null;
    return {
      roundId: String(feedData.mid),
      // selections this file does not know (anything new) are left out, so they cannot be bet on
      selections: feedData.sub
        .filter((item) => item && readSelection(item.nat))
        .map((item) => ({
          sid: item.sid,
          nat: item.nat,
          back: Number(item.b) || 0,
          // feed rate is "b to 1"; the bet is stored at decimal odds so the saved profit is stake × b
          decimalOdds: (Number(item.b) || 0) + 1,
          lay: 0,
          open: item.gstatus == "OPEN",
          market: item.nat, // every selection is its own bet
        })),
    };
  },

  betForOf(selection) {
    return selection.nat;
  },

  allCanLose() {
    return true;
  },

  // the feed rate must be the rate this file pays; otherwise the user would see one payout and get another
  validateBet(bodyData, selection) {
    const known = readSelection(selection.nat);
    if (!known || known.pays != selection.back) return "This bet is not available";
    return null;
  },

  settle(bet) {
    const details = bet.resultDetails || {};
    const selection = readSelection(bet.playerName);
    const dice = readDice(details.card);
    if (!selection || !dice) return null;
    // win is the total of the dice; if it does not match, the result is not trusted
    const total = dice[0] + dice[1] + dice[2];
    const win = bet.result !== undefined && bet.result !== null && bet.result !== "" ? bet.result : details.win;
    if (Number(win) != total) return null;
    if (bet.betType != "L") return null; // no lay in this game
    // Single N pays once per die showing N (1 / 2 / 3 times the stake)
    const times = selection.kind == "single" ? dice.filter((die) => die == selection.a).length : selection.pays;
    return settleAmount(bet, cameFor(selection, dice), { win: stakeOf(bet) * times, lose: -stakeOf(bet) });
  },

  showResult(resultData) {
    const dice = readDice(resultData.card);
    if (!dice) return String(resultData.win);
    return `${dice.join(",")} (Total ${dice[0] + dice[1] + dice[2]})`;
  },

  // ───────── tests ─────────
  // independent: by sid (not by name), dice from winnat, sorted-dice arithmetic
  expect(bet, result) {
    const dice = String(result.winnat || result.rdesc || "").split(",").map(Number).sort((x, y) => x - y);
    if (dice.length != 3 || dice.some((die) => !(die >= 1 && die <= 6))) return undefined;
    const [low, mid, high] = dice;
    const sum = low + mid + high;
    const allSame = low == high;
    const pairFace = low == mid ? low : mid == high ? mid : 0;
    const sid = Number(bet.sid);
    const amount = Math.abs(bet.amount);
    const pay = (came, times) => (bet.betType != "L" ? 0 : came ? amount * times : -amount);
    if (sid == 1) return pay(!allSame && sum <= 10, 1);
    if (sid == 2) return pay(!allSame && sum >= 11, 1);
    if (sid == 3) return pay(allSame, 30);
    if (sid == 4) return pay(!allSame && sum % 2 != 0, 1);
    if (sid == 5) return pay(!allSame && sum % 2 == 0, 1);
    if (sid >= 6 && sid <= 11) return pay(pairFace == sid - 5, 8);
    if (sid >= 12 && sid <= 17) return pay(allSame && low == sid - 11, 150);
    if (sid >= 18 && sid <= 31) return pay(sum == sid - 14, [50, 20, 15, 12, 8, 6, 6, 6, 6, 8, 12, 15, 20, 50][sid - 18]);
    if (sid >= 32 && sid <= 46) {
      const pairs = ["12", "13", "14", "15", "16", "23", "24", "25", "26", "34", "35", "36", "45", "46", "56"];
      const [first, second] = pairs[sid - 32].split("").map(Number);
      return pay(dice.indexOf(first) >= 0 && dice.indexOf(second) >= 0, 5);
    }
    if (sid >= 47 && sid <= 52) {
      const hits = (low == sid - 46) + (mid == sid - 46) + (high == sid - 46);
      return pay(hits > 0, hits);
    }
    return undefined;
  },

  openFeedForTest(feedData) {
    const copy = JSON.parse(JSON.stringify(feedData));
    copy.sub.forEach((item) => {
      item.gstatus = "OPEN";
      const known = readSelection(item.nat);
      if (known && !(item.b > 0)) item.b = known.pays;
    });
    return copy;
  },

  cases: (() => {
    const result = (dice) => ({ rid: exampleRound, ename, rdesc: dice, card: dice, winnat: dice, win: String(dice.split(",").reduce((sum, die) => sum + Number(die), 0)) });
    const bet = (sid, name, dice, extra = {}) => ({ sid, playerName: name, betFor: name, betType: "L", amount: 100, profit: 0, loss: -100, result: result(dice).win, resultDetails: result(dice), ...extra });
    return [
      { name: "Small wins 1 to 1 on 1,3,6 (stored profit 0 is not used)", bet: bet(1, "Small", "1,3,6"), want: 100 },
      { name: "BIG loses on total 10", bet: bet(2, "BIG", "1,3,6"), want: -100 },
      { name: "BIG wins on 5,5,6", bet: bet(2, "BIG", "5,5,6"), want: 100 },
      { name: "triple 2,2,2 (total 6): Small loses", bet: bet(1, "Small", "2,2,2"), want: -100 },
      { name: "triple 5,5,5 (total 15): BIG loses", bet: bet(2, "BIG", "5,5,5"), want: -100 },
      { name: "triple 5,5,5: ODD loses", bet: bet(4, "ODD", "5,5,5"), want: -100 },
      { name: "triple 2,2,2: Even loses", bet: bet(5, "Even", "2,2,2"), want: -100 },
      { name: "triple 6,6,6 (total 18): BIG loses", bet: bet(2, "BIG", "6,6,6"), want: -100 },
      { name: "triple 1,1,1 (total 3): Small loses", bet: bet(1, "Small", "1,1,1"), want: -100 },
      { name: "ODD wins on 1,2,4", bet: bet(4, "ODD", "1,2,4"), want: 100 },
      { name: "Any Triple pays 30", bet: bet(3, "Any Triple", "4,4,4"), want: 3000 },
      { name: "Any Triple loses on 4,4,5", bet: bet(3, "Any Triple", "4,4,5"), want: -100 },
      { name: "Triple 4 pays 150", bet: bet(15, "Triple 4", "4,4,4"), want: 15000 },
      { name: "Triple 4 loses on 5,5,5", bet: bet(15, "Triple 4", "5,5,5"), want: -100 },
      { name: "Double 4 pays 8 on 4,1,4", bet: bet(9, "Double 4", "4,1,4"), want: 800 },
      { name: "Double 4 also wins on 4,4,4", bet: bet(9, "Double 4", "4,4,4"), want: 800 },
      { name: "Double 4 loses on 4,5,6", bet: bet(9, "Double 4", "4,5,6"), want: -100 },
      { name: "Total 4 pays 50", bet: bet(18, "Total 4", "1,1,2"), want: 5000 },
      { name: "Total 17 pays 50", bet: bet(31, "Total 17", "6,5,6"), want: 5000 },
      { name: "Total 10 pays 6", bet: bet(24, "Total 10", "1,3,6"), want: 600 },
      { name: "Total 12 wins on triple 4,4,4", bet: bet(26, "Total 12", "4,4,4"), want: 600 },
      { name: "Total 9 loses on total 10", bet: bet(23, "Total 9", "1,3,6"), want: -100 },
      { name: "Combination 1 and 6 pays 5", bet: bet(36, "Combination 1 and 6", "6,3,1"), want: 500 },
      { name: "Combination 3 and 4 loses on 3,3,5", bet: bet(41, "Combination 3 and 4", "3,3,5"), want: -100 },
      { name: "Combination 3 and 4 wins on 3,4,4", bet: bet(41, "Combination 3 and 4", "3,4,4"), want: 500 },
      { name: "Single 1 on one die pays 1", bet: bet(47, "Single 1", "1,4,3"), want: 100 },
      { name: "Single 1 on two dice pays 2", bet: bet(47, "Single 1", "1,1,3"), want: 200 },
      { name: "Single 6 on three dice pays 3", bet: bet(52, "Single 6", "6,6,6"), want: 300 },
      { name: "Single 2 loses on 1,4,3", bet: bet(48, "Single 2", "1,4,3"), want: -100 },
      { name: "win does not match the dice: stake back", bet: bet(1, "Small", "1,3,6", { result: "11" }), want: 0 },
      { name: "dice missing: stake back", bet: bet(1, "Small", "1,3,6", { resultDetails: { win: "10", card: "1,3" } }), want: 0 },
      { name: "lay bet is not part of this game: stake back", bet: bet(1, "Small", "1,3,6", { betType: "K" }), want: 0 },
    ];
  })(),

  payload: { roundId: exampleRound, sid: "24", rate: "6", amount: 100, casinoType, eventId: String(eventId), betFor: "Total 10", isLay: false },
  notes: [
    "betFor = sub[].nat of that selection exactly (\"Small\", \"BIG\", \"ODD\", \"Even\", \"Any Triple\", \"Double 3\", \"Triple 6\", \"Total 10\", \"Combination 1 and 6\")",
    "Back only — there is no lay rate (isLay is ignored)",
    "The rate is \"rate TO 1\": a win pays amount x rate (Small 1, Double 8, Any Triple 30, Triple 150, Total 4/17 50, 5/16 20, 6/15 15, 7/14 12, 8/13 8, 9-12 6, Combination 5) — show the possible win as amount x rate, not amount x (rate - 1)",
    "Small = total 4-10, BIG = total 11-17; Small / BIG / ODD / Even lose when all three dice are the same",
    "Double N wins with two or three dice on N; Combination A and B wins when both A and B are among the dice",
    "Single N (sid 47-52, betFor \"Single 1\" … \"Single 6\", rate 1): pays amount x 1 / x 2 / x 3 when N shows on one / two / three dice",
    "Each selection is its own bet, exposure = stake. Result: card = the three dice (\"1,3,6\"), win = their total",
  ],
});

module.exports = build("sicbo", 3099, "Sic Bo", "155261123205943");
module.exports.build = build;

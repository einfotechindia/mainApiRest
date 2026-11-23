// Teenpatti Test (teen9, eventId 3048) — three hands of three cards: Tiger, Lion, Dragon.
//   feed   : { t1: [{ mid, autotime, C1 … C9 }], t2: [{ mid, nation: "Winner" | "Pair" | "Flush" | "Straight" | "Trio" | "Straight Flush",
//              tsection, trate, tstatus, lsection, lrate, lstatus, dsectionid, drate, dstatus }] }
//            every row carries one selection per hand: Tiger 11 … 16, Lion 21 … 26, Dragon 31 … 36
//            (x1 Winner, x2 Pair, x3 Flush, x4 Straight, x5 Trio, x6 Straight Flush); back only
//   result : { win: "21" (the winning hand's Winner sid), sid: "21,22" (EVERY winning sid), cards: 9 cards dealt Tiger, Lion, Dragon in turn,
//              newdesc: "Lion#L : Pair", gtype: "teen9" }
// The older code paid only "sid == win", so Pair / Flush / Straight / Trio / Straight Flush were never paid.
// A bet wins when its sid is in the result's list of winning sids.
const { parseCard, parseCards, teenpattiScore, teenpattiHandName, compareScores, settleAmount } = require("./_helpers");

const HANDS = [
  { key: "t", name: "Tiger", base: 10, sidField: "tsection", rateField: "trate", statusField: "tstatus", letter: "T" },
  { key: "l", name: "Lion", base: 20, sidField: "lsection", rateField: "lrate", statusField: "lstatus", letter: "L" },
  { key: "d", name: "Dragon", base: 30, sidField: "dsectionid", rateField: "drate", statusField: "dstatus", letter: "D" },
];
const KINDS = ["Winner", "Pair", "Flush", "Straight", "Trio", "Straight Flush"];
const OFFSET_OF_HAND_NAME = { PAIR: 2, FLUSH: 3, STRAIGHT: 4, TRIO: 5, "STRAIGHT FLUSH": 6 };
const knownSid = (sid) => [1, 2, 3].includes(Math.floor(sid / 10)) && sid % 10 >= 1 && sid % 10 <= 6;
const isTrue = (value) => String(value).toLowerCase() == "true" || String(value) == "1";

module.exports = {
  casinoType: "teen9",
  eventId: 3048,
  resultNames: [],
  backOnly: true,

  parseFeed(feedData) {
    if (!feedData || !Array.isArray(feedData.t1) || !feedData.t1[0] || !Array.isArray(feedData.t2)) return null;
    const round = feedData.t1[0];
    if (!round.mid || round.mid == "0") return null;
    const cardShown = ["C1", "C2", "C3", "C4", "C5", "C6", "C7", "C8", "C9"].some((key) => parseCard(round[key]));
    const selections = [];
    for (const row of feedData.t2) {
      const kind = String(row.nation === undefined ? row.nat : row.nation).trim();
      const offset = KINDS.findIndex((name) => name.toLowerCase() == kind.toLowerCase()) + 1;
      if (!offset) continue;
      for (const hand of HANDS) {
        const sid = Number(row[hand.sidField]);
        if (sid != hand.base + offset) continue; // unexpected numbering: not offered
        selections.push({
          sid: String(sid),
          nat: `${hand.name} ${KINDS[offset - 1]}`,
          back: Number(row[hand.rateField]) || 0,
          lay: 0,
          open: isTrue(row[hand.statusField]) && !cardShown && String(row.mid) == String(round.mid),
          // the three winners are one market; every hand bet is on its own
          market: offset == 1 ? "winner" : `${hand.name} ${KINDS[offset - 1]}`,
        });
      }
    }
    return { roundId: String(round.mid), selections };
  },

  betForOf(selection) {
    return selection.market;
  },

  // equal best hands: the provider names a winner, so one Winner always comes; a hand bet can simply lose
  allCanLose(market) {
    return market != "winner";
  },

  validateBet(bodyData, selection) {
    return knownSid(Number(selection.sid)) ? null : "This bet is not available";
  },

  settle(bet) {
    const result = bet.resultDetails;
    const sid = Number(bet.sid);
    if (!knownSid(sid) || bet.betType != "L") return null;
    if (!result) {
      // the older manual result screen saves only the win code (bet.result): enough for the three Winner bets
      const win = Number(bet.result);
      if (sid % 10 == 1 && [11, 21, 31].includes(win)) return settleAmount(bet, sid == win);
      return null;
    }
    const win = Number(result.win);
    if (![11, 21, 31].includes(win)) return null;
    if (sid % 10 == 1) return settleAmount(bet, sid == win);
    // hand bets need the list of winning sids; it always holds the winner's sid
    const winners = String(result.sid === undefined || result.sid === null ? "" : result.sid).split(",").map((value) => value.trim()).filter((value) => value);
    if (winners.length == 0 || !winners.includes(String(win)) || winners.some((value) => !knownSid(Number(value)))) return null;
    return settleAmount(bet, winners.includes(String(sid)));
  },

  showResult(resultData) {
    return { 11: "Tiger", 21: "Lion", 31: "Dragon" }[String(resultData.win)] || String(resultData.win);
  },

  // independent: only the cards (Tiger = cards 1, 4, 7; Lion = 2, 5, 8; Dragon = 3, 6, 9)
  expect(bet, result) {
    const cards = parseCards(result.cards || result.card);
    const sid = Number(bet.sid);
    if (cards.length != 9 || !knownSid(sid)) return undefined;
    const hands = [0, 1, 2].map((index) => [cards[index], cards[index + 3], cards[index + 6]]);
    const handIndex = Math.floor(sid / 10) - 1;
    if (sid % 10 == 1) {
      const scores = hands.map((hand) => teenpattiScore(hand));
      const best = scores.reduce((top, score) => (compareScores(score, top) > 0 ? score : top), scores[0]);
      const top = scores.map((score, index) => (compareScores(score, best) == 0 ? index : -1)).filter((index) => index >= 0);
      if (top.length != 1) return undefined; // equal hands: provider's call
      return settleAmount(bet, top[0] == handIndex);
    }
    const hand = hands[handIndex];
    const name = teenpattiHandName(hand);
    // runs through the ace are the provider's reading
    if (hand.some((card) => card.rank == "A") && ["STRAIGHT", "STRAIGHT FLUSH"].includes(name)) return undefined;
    if (hand.some((card) => card.rank == "A") && hand.some((card) => card.rank == "2" || card.rank == "K")) {
      const ranks = hand.map((card) => card.rank).sort().join("");
      if (["2AK", "23A", "AKQ"].includes(ranks)) return undefined;
    }
    return settleAmount(bet, OFFSET_OF_HAND_NAME[name] == sid % 10);
  },

  openFeedForTest(feedData) {
    const copy = JSON.parse(JSON.stringify(feedData));
    ["C1", "C2", "C3", "C4", "C5", "C6", "C7", "C8", "C9"].forEach((key) => { copy.t1[0][key] = "1"; });
    copy.t2.forEach((row) => {
      row.mid = copy.t1[0].mid;
      HANDS.forEach((hand) => { row[hand.statusField] = "True"; if (!(Number(row[hand.rateField]) > 0)) row[hand.rateField] = "2.94"; });
    });
    return copy;
  },

  cases: (() => {
    const lionPair = { win: "21", sid: "21,22", cards: "6SS,2HH,AHH,7HH,8SS,4CC,KDD,2SS,8DD", newdesc: "Lion#L : Pair", gtype: "teen9" };
    const bet = (sid, playerName, resultDetails = lionPair, profit = 194) => ({ sid, playerName, betFor: sid % 10 == 1 ? "winner" : playerName, betType: "L", amount: 100, profit, loss: -100, resultDetails });
    return [
      { name: "Lion wins", bet: bet(21, "Lion Winner"), want: 194 },
      { name: "Tiger loses", bet: bet(11, "Tiger Winner"), want: -100 },
      { name: "Lion Pair wins (the older code paid this as a loss)", bet: bet(22, "Lion Pair", lionPair, 400), want: 400 },
      { name: "Tiger Pair loses", bet: bet(12, "Tiger Pair", lionPair, 400), want: -100 },
      { name: "Lion Flush loses", bet: bet(23, "Lion Flush", lionPair, 1100), want: -100 },
      { name: "two hands with a pair: both Pair bets win", bet: bet(12, "Tiger Pair", { win: "11", sid: "11,12,22", cards: "3CC,6HH,QDD,QCC,9SS,4DD,QSS,6DD,JSS", newdesc: "Tiger#T : Pair | L : Pair", gtype: "teen9" }, 400), want: 400 },
      { name: "winning sid list does not hold the winner: stake back", bet: bet(22, "Lion Pair", { ...lionPair, sid: "22" }, 400), want: 0 },
      { name: "older manual result (only bet.result): Winner settles", bet: { sid: 31, playerName: "Dragon Winner", betFor: "winner", betType: "L", amount: 100, profit: 194, loss: -100, result: "31" }, want: 194 },
      { name: "older manual result: a hand bet gets the stake back", bet: { sid: 32, playerName: "Dragon Pair", betFor: "Dragon Pair", betType: "L", amount: 100, profit: 400, loss: -100, result: "31" }, want: 0 },
    ];
  })(),

  payload: { roundId: "112261124014518", sid: "22", rate: "5", amount: 100, casinoType: "teen9", eventId: "3048", betFor: "Lion Pair", isLay: false },
  notes: [
    "feed: t1[0].mid = roundId; every t2 row (Winner, Pair, Flush, Straight, Trio, Straight Flush) carries Tiger (tsection / trate / tstatus), Lion (lsection / lrate / lstatus) and Dragon (dsectionid / drate / dstatus)",
    "sid = the section id (Tiger 11-16, Lion 21-26, Dragon 31-36); rate = that hand's rate; open when its status is \"True\"",
    "betFor: the three Winner selections (11, 21, 31) -> winner | every other one -> '<Tiger|Lion|Dragon> <Pair|Flush|Straight|Trio|Straight Flush>' (e.g. 'Lion Pair')",
    "back only. eventId is 3048 (the page used to send 3031)",
    "a hand bet wins when that hand is exactly that kind, whoever wins the round",
  ],
};

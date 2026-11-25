// Poker 1-Day (casinoType poker, eventId 3051) — Texas hold'em, Player A against Player B.
//   feed   : { t1: [{ mid, autotime, C1 … C9 }],
//              t2: [{ mid, sid: "1" Player A | "2" Player B, nation, b1, l1, gstatus: "ACTIVE" | "SUSPENDED" }],
//              t3: [{ mid, sid: "3" A 2 card Bonus | "4" A 7 card bonus | "5" B 2 card Bonus | "6" B 7 card bonus,
//                     nation, b1: "2", gstatus, gtype: "pokerfancy" }] }
//              cards: C1 C2 Player A, C3 C4 Player B, C5 … C9 the board
//   result : { win: "11" Player A | "21" Player B, cards: "…9 cards…",
//              newdesc: "Player B#A : -  |  B : -#A : Straight  |  B : Flush" }
//              part 2 = the 2 card bonus of A and B, part 3 = the 7 card bonus ("-" = none)
// Player A / Player B: decimal odds, back and lay.
// Bonus bets (back only) pay from a table, not from the feed's rate (always 2): "1 TO 3" = 3 times the stake as profit.
//   2 cards: Pair (2-10) 3, A/Q or A/J Off Suited 5, Pair (JQK) 10, A/K Off Suited 15, A/Q or A/J Suited 20,
//            A/K Suited 25, A/A 30
//   7 cards: Three of a Kind 3, Straight 4, Flush 6, Full House 8, Four of a Kind 30, Straight Flush 50, Royal Flush 100
//   (the table of the reference site's poker page). No bonus hand: the stake is lost.
// The bet is saved at the feed's rate (2); the table amount is paid at settlement.
// A result naming neither player (a tie) returns the stakes of Player A / Player B (ASSUMED: no tie was seen).
const { parseCards, settleAmount, stakeOf } = require("./_helpers");
const { bestOfSeven, compareHands } = require("./poker9");

const MATCH = "match";
const BONUS = {
  3: { player: "A", kind: 2 },
  4: { player: "A", kind: 7 },
  5: { player: "B", kind: 2 },
  6: { player: "B", kind: 7 },
};
const TWO_CARD_PAYOUT = { "PAIR (2-10)": 3, "A/Q OR A/J OFF SUITED": 5, "PAIR (JQK)": 10, "A/K OFF SUITED": 15, "A/Q OR A/J SUITED": 20, "A/K SUITED": 25, "A/A": 30 };
const SEVEN_CARD_PAYOUT = { "THREE OF A KIND": 3, "STRAIGHT": 4, "FLUSH": 6, "FULL HOUSE": 8, "FOUR OF A KIND": 30, "STRAIGHT FLUSH": 50, "ROYAL FLUSH": 100 };
const WINNER = { 11: "1", 21: "2" };
const isOpen = (item, roundId) => String(item.gstatus).toUpperCase() == "ACTIVE" && String(item.mid) == String(roundId);

// "A : Pair (JQK)  |  B : -" -> { A: "PAIR (JQK)", B: "-" }; null when unreadable
const bonusTexts = (part) => {
  const found = {};
  for (const piece of String(part || "").split("|")) {
    const match = piece.match(/^\s*([AB])\s*:\s*(.*?)\s*$/);
    if (match) found[match[1]] = match[2].toUpperCase().replace(/\s+/g, " ");
  }
  return found.A !== undefined && found.B !== undefined ? found : null;
};

// the 2 card bonus hand of two parsed hole cards (the table's name), or "-"
function twoCardHand([first, second]) {
  const high = Math.max(first.high, second.high);
  const low = Math.min(first.high, second.high);
  const suited = first.suit == second.suit;
  if (high == low) return high == 14 ? "A/A" : high >= 11 ? "PAIR (JQK)" : "PAIR (2-10)";
  if (high != 14) return "-";
  if (low == 13) return suited ? "A/K SUITED" : "A/K OFF SUITED";
  if (low == 12 || low == 11) return suited ? "A/Q OR A/J SUITED" : "A/Q OR A/J OFF SUITED";
  return "-";
}
// the 7 card bonus hand (the table's name), or "-"
function sevenCardHand(cards) {
  const score = bestOfSeven(cards);
  const names = { 3: "THREE OF A KIND", 4: "STRAIGHT", 5: "FLUSH", 6: "FULL HOUSE", 7: "FOUR OF A KIND" };
  if (score[0] == 8) return score[1] == 14 ? "ROYAL FLUSH" : "STRAIGHT FLUSH";
  return names[score[0]] || "-";
}
// the amount of a bonus bet for the hand it got; null when the hand name is unknown
const bonusAmount = (bet, kind, hand) => {
  if (hand == "-") return settleAmount(bet, false);
  const times = (kind == 2 ? TWO_CARD_PAYOUT : SEVEN_CARD_PAYOUT)[hand];
  if (!times) return null;
  return settleAmount(bet, true, { win: stakeOf(bet) * times });
};

module.exports = {
  casinoType: "poker",
  eventId: 3051,
  resultNames: [], // the result carries gtype "poker"
  backOnly: false,

  parseFeed(feedData) {
    if (!feedData || !Array.isArray(feedData.t1) || !feedData.t1[0] || !Array.isArray(feedData.t2)) return null;
    const roundId = feedData.t1[0].mid;
    if (!roundId || roundId == "0") return null;
    const selections = [];
    for (const item of feedData.t2) {
      if (!WINNER[10 * Number(item.sid) + 1]) continue;
      const back = Number(item.b1) || 0;
      const lay = Number(item.l1) || 0;
      selections.push({ sid: item.sid, nat: String(item.nation || item.nat || "").trim(), back, lay, open: isOpen(item, roundId) && (back > 0 || lay > 0), market: MATCH });
    }
    for (const item of Array.isArray(feedData.t3) ? feedData.t3 : []) {
      if (!BONUS[Number(item.sid)]) continue;
      const back = Number(item.b1) || 0;
      selections.push({ sid: item.sid, nat: String(item.nation || item.nat || "").trim(), back, lay: 0, open: isOpen(item, roundId) && back > 0, market: String(item.nation || "").trim() });
    }
    return { roundId: String(roundId), selections };
  },

  // the page sends the selection's name ("Player A", "Player A 2 card Bonus")
  betForOf(selection) {
    return selection.nat;
  },

  // Player A / B: one of them wins (a tie returns the stakes). A bonus is its own market and loses without a bonus hand
  allCanLose(market) {
    return market != MATCH;
  },

  validateBet(bodyData, selection) {
    if (BONUS[Number(selection.sid)] && bodyData.layBackType == "lay") return "Odds are expired please do bet again";
    return null;
  },

  settle(bet) {
    const result = bet.resultDetails || {};
    const parts = String(result.newdesc || "").split("#").map((part) => part.trim());
    const sid = Number(bet.sid);
    if (sid == 1 || sid == 2) {
      const winner = WINNER[Number(result.win)];
      if (!winner) return null;
      // the name must say the same player as the win code
      if (parts[0] != (winner == "1" ? "Player A" : "Player B")) return null;
      return settleAmount(bet, String(sid) == winner);
    }
    const bonus = BONUS[sid];
    if (!bonus || bet.betType != "L") return null;
    const texts = bonusTexts(bonus.kind == 2 ? parts[1] : parts[2]);
    if (!texts) return null;
    return bonusAmount(bet, bonus.kind, texts[bonus.player]);
  },

  showResult(resultData) {
    return String(resultData.newdesc || "").split("#")[0].trim() || String(resultData.win);
  },

  // ───────── tests ─────────
  expect(bet, result) {
    const cards = parseCards(result.cards);
    if (cards.length != 9) return undefined;
    const handA = [cards[0], cards[1]];
    const handB = [cards[2], cards[3]];
    const board = cards.slice(4);
    const sid = Number(bet.sid);
    if (sid == 1 || sid == 2) {
      const difference = compareHands(bestOfSeven([...handA, ...board]), bestOfSeven([...handB, ...board]));
      if (difference == 0) return undefined; // a tie: the provider's way is not known
      return settleAmount(bet, (difference > 0) == (sid == 1));
    }
    const bonus = BONUS[sid];
    if (!bonus || bet.betType != "L") return undefined;
    const hole = bonus.player == "A" ? handA : handB;
    return bonusAmount(bet, bonus.kind, bonus.kind == 2 ? twoCardHand(hole) : sevenCardHand([...hole, ...board]));
  },

  openFeedForTest(feedData) {
    const copy = JSON.parse(JSON.stringify(feedData));
    const roundId = copy.t1[0].mid;
    copy.t2.forEach((item) => { item.gstatus = "ACTIVE"; item.mid = roundId; item.b1 = Number(item.b1) > 0 ? item.b1 : "1.98"; item.l1 = Number(item.l1) > 0 ? item.l1 : "2.02"; });
    (copy.t3 || []).forEach((item) => { item.gstatus = "ACTIVE"; item.mid = roundId; item.b1 = "2"; });
    return copy;
  },

  cases: (() => {
    const resultDetails = { mid: "108261125185933", sid: "11", win: "11", cards: "10SS,KDD,8HH,6HH,5HH,AHH,QHH,JHH,9DD", newdesc: "Player A#A : -  |  B : -#A : Straight  |  B : Flush", gtype: "poker" };
    const pair = { mid: "108261125185933", sid: "11", win: "11", cards: "JDD,JCC,5CC,10DD,4CC,7DD,8HH,2HH,KHH", newdesc: "Player A#A : Pair (JQK)  |  B : -#A : -  |  B : -", gtype: "poker" };
    const main = (sid, betType = "L", details = resultDetails) => ({ sid: String(sid), playerName: sid == 1 ? "Player A" : "Player B", betFor: sid == 1 ? "Player A" : "Player B", betType, amount: 100, profit: betType == "L" ? 90 : 100, loss: betType == "L" ? -100 : -110, resultDetails: details });
    const names = { 3: "Player A 2 card Bonus", 4: "Player A 7 card bonus", 5: "Player B 2 card Bonus", 6: "Player B 7 card bonus" };
    const bonus = (sid, details = resultDetails) => ({ sid: String(sid), playerName: names[sid], betFor: names[sid], betType: "L", amount: 100, profit: 100, loss: -100, resultDetails: details });
    return [
      { name: "Player A back wins", bet: main(1), want: 90 },
      { name: "Player B back loses", bet: main(2), want: -100 },
      { name: "Player A lay loses", bet: main(1, "K"), want: -110 },
      { name: "Player B lay wins", bet: main(2, "K"), want: 100 },
      { name: "A 7 card bonus: Straight pays 4 times", bet: bonus(4), want: 400 },
      { name: "B 7 card bonus: Flush pays 6 times", bet: bonus(6), want: 600 },
      { name: "A 2 card bonus: none, stake lost", bet: bonus(3), want: -100 },
      { name: "A 2 card bonus: Pair (JQK) pays 10 times", bet: bonus(3, pair), want: 1000 },
      { name: "B 2 card bonus: none, stake lost", bet: bonus(5, pair), want: -100 },
      { name: "a tie (no player named): stake back", bet: main(1, "L", { ...resultDetails, win: "0", newdesc: "Tie#A : -  |  B : -#A : -  |  B : -" }), want: 0 },
      { name: "win code and name disagree: stake back", bet: main(1, "L", { ...resultDetails, newdesc: "Player B#A : -  |  B : -#A : -  |  B : -" }), want: 0 },
      { name: "unknown bonus hand name: stake back", bet: bonus(4, { ...resultDetails, newdesc: "Player A#A : -  |  B : -#A : Something  |  B : -" }), want: 0 },
    ];
  })(),

  payload: { roundId: "108261125191442", sid: "4", rate: "2", amount: 100, casinoType: "poker", eventId: "3051", betFor: "Player A 7 card bonus", isLay: false },
  notes: [
    "Player A / Player B: sid 1 / 2, betFor = the name, rate = b1 (back) or l1 with isLay true (lay)",
    "Bonus: sid 3 A 2 card, 4 A 7 card, 5 B 2 card, 6 B 7 card; betFor = the feed's nation, rate = b1 (2), back only",
    "A bonus pays from its table (e.g. Straight = 4 times the stake), the stake is lost when the player has no bonus hand",
  ],
};

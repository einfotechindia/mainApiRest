// The Trap (eventId 3011) — cards are dealt one by one: 1st to Player A, 2nd to Player B, 3rd to A, …
// Points: A = 1, 2-10, J = 11, Q = 12, K = 13. A side whose total lands on 13, 14 or 15 is trapped and loses;
// a side whose total goes above 15 wins.
//   feed   : data.sub[] = { sid, nat, b, l, gstatus: "OPEN"|"SUSPENDED", subtype, odds }, round = data.mid, cards = data.card
//            sid 1, 2      : Player A / Player B (subtype trap; only Player A carries rates: back and lay)
//            sid 3 … 16    : "Card n", odds = [{ sid: 1, nat: "High", b }, { sid: 2, nat: "Low", b }]   (subtype highlow)
//            sid 17 … 30   : "Card n", odds = [{ sid: 3, nat: "JQK", b, l }]                             (picture card)
//   result : { rdesc: "Player B  (A:14, B:7)#Low,Tie,High#No,No,No", card: "6DD,7CC,8CC,1,1,…", win: "2", ename: "The Trap" }
//            rdesc = winner (totals) # High / Low / Tie of every dealt card # picture card Yes / No of every dealt card
// High / Low of a card: Low = A-6, High = 8-K. A 7 is declared "Tie": half of the stake is lost.
// (INFERRED, the provider's rules page does not mention High / Low: the first card is quoted at exactly 2 for both sides,
//  which only leaves a house margin when the 7 costs something; the same provider's 7 Up / 7 Down rule is "lose half".)
const { parseCards, settleAmount, rdescParts } = require("./_helpers");

const MAIN = "trap";
const PICTURE = "JQK";
// "Card 4 JQK" -> 4
const HIGH_LOW = ["High", "Low"];
// "Card 4 High" -> { card: 4, pick: "High" }
const highLowOf = (bet) => {
  const match = String(bet.playerName || "").match(/^Card (\d+) (High|Low)$/);
  return match ? { card: Number(match[1]), pick: match[2] } : null;
};
const cardNumberOf = (bet) => {
  const match = String(bet.playerName || "").match(/^Card (\d+) JQK$/);
  return match ? Number(match[1]) : null;
};

module.exports = {
  casinoType: "trap",
  eventId: 3011,
  resultNames: ["The Trap"],
  backOnly: false,

  parseFeed(feedData) {
    if (!feedData || !Array.isArray(feedData.sub)) return null;
    const selections = [];
    for (const item of feedData.sub) {
      const isOpen = item.gstatus == "OPEN";
      if (item.subtype == MAIN && !Array.isArray(item.odds)) {
        selections.push({ sid: item.sid, nat: item.nat, back: Number(item.b) || 0, lay: Number(item.l) || 0, open: isOpen, market: MAIN });
        continue;
      }
      if (!Array.isArray(item.odds) || !/^Card \d+$/.test(String(item.nat))) continue;
      for (const odd of item.odds) {
        if (HIGH_LOW.includes(odd.nat)) {
          // High and Low of one card are one market, back only
          selections.push({ sid: `${item.sid}-${odd.sid}`, nat: `${item.nat} ${odd.nat}`, back: Number(odd.b) || 0, lay: 0, open: isOpen, market: `${item.nat} HighLow` });
          continue;
        }
        if (odd.nat != PICTURE) continue;
        const nat = `${item.nat} ${PICTURE}`;
        selections.push({ sid: `${item.sid}-${odd.sid}`, nat, back: Number(odd.b) || 0, lay: Number(odd.l) || 0, open: isOpen, market: nat });
      }
    }
    return { roundId: String(feedData.mid), selections };
  },

  // "trap" for Player A / Player B, "Card n JQK" for the picture card bet of card n
  betForOf(selection) {
    return selection.market;
  },

  allCanLose() {
    return true;
  },

  validateBet(bodyData, selection) {
    if (/ HighLow$/.test(String(selection.market)) && bodyData.layBackType == "lay") return "This bet is not available";
    return null;
  },

  settle(bet) {
    const result = bet.resultDetails || {};
    const parts = rdescParts(result);
    if (parts.length != 3) return null;

    if (String(bet.betFor) == MAIN) {
      const winner = result.win == "1" ? "Player A" : result.win == "2" ? "Player B" : null;
      if (!winner || !parts[0].startsWith(winner + " ")) return null; // win and text must agree
      if (bet.playerName != "Player A" && bet.playerName != "Player B") return null;
      return settleAmount(bet, bet.playerName == winner);
    }

    const highLow = highLowOf(bet);
    if (highLow) {
      if (bet.betType != "L" || String(bet.betFor) != `Card ${highLow.card} HighLow`) return null;
      const came = parts[1].split(",").map((value) => value.trim())[highLow.card - 1];
      if (came == "Tie") return Number(bet.loss) / 2; // a 7: half of the stake is lost
      if (!HIGH_LOW.includes(came)) return null; // that card was never dealt / unreadable -> stake back
      return settleAmount(bet, came == highLow.pick);
    }

    const cardNumber = cardNumberOf(bet);
    if (!cardNumber || String(bet.betFor) != bet.playerName) return null;
    const answer = parts[2].split(",").map((value) => value.trim())[cardNumber - 1];
    if (answer != "Yes" && answer != "No") return null; // that card was never dealt / unreadable -> stake back
    return settleAmount(bet, answer == "Yes");
  },

  showResult(resultData) {
    return rdescParts(resultData)[0] || resultData.win;
  },

  // ───────── tests ─────────
  expect(bet, result) {
    const cards = parseCards(result.card);
    if (cards.length == 0) return undefined;
    if (String(bet.betFor) == MAIN) {
      const totals = [0, 0];
      let winner = null;
      for (let index = 0; index < cards.length && winner === null; index++) {
        const side = index % 2;
        totals[side] += cards[index].low;
        if (totals[side] >= 13 && totals[side] <= 15) winner = 1 - side;
        else if (totals[side] > 15) winner = side;
      }
      if (winner === null) return undefined;
      return settleAmount(bet, bet.playerName == (winner == 0 ? "Player A" : "Player B"));
    }
    const highLow = highLowOf(bet);
    if (highLow) {
      if (bet.betType != "L" || highLow.card > cards.length) return 0;
      const value = cards[highLow.card - 1].low;
      if (value == 7) return Number(bet.loss) / 2;
      return settleAmount(bet, (value > 7 ? "High" : "Low") == highLow.pick);
    }
    const cardNumber = cardNumberOf(bet);
    if (!cardNumber) return undefined;
    if (cardNumber > cards.length) return 0; // card not dealt: stake back
    return settleAmount(bet, cards[cardNumber - 1].low >= 11);
  },

  openFeedForTest(feedData) {
    const copy = JSON.parse(JSON.stringify(feedData));
    copy.sub.forEach((item) => {
      item.gstatus = "OPEN";
      if (item.subtype == MAIN && !Array.isArray(item.odds)) {
        if (!(item.b > 0)) item.b = 1.81;
        if (!(item.l > 0)) item.l = 1.85;
      }
      (item.odds || []).forEach((odd) => {
        if (HIGH_LOW.includes(odd.nat)) { if (!(odd.b > 0)) odd.b = 2; return; }
        if (odd.nat != PICTURE) return;
        if (!(odd.b > 0)) odd.b = 4.17;
        if (!(odd.l > 0)) odd.l = 4.5;
      });
    });
    return copy;
  },

  cases: [
    { name: "A trapped on 14: Player B wins", bet: { sid: 2, playerName: "Player B", betFor: "trap", betType: "L", amount: 100, profit: 90, loss: -100, resultDetails: { rdesc: "Player B  (A:14, B:7)#Low,Tie,High#No,No,No", card: "6DD,7CC,8CC,1,1,1,1,1,1,1,1,1,1,1", win: "2" } }, want: 90 },
    { name: "A trapped on 14: lay Player A wins", bet: { sid: 1, playerName: "Player A", betFor: "trap", betType: "K", amount: 100, profit: 100, loss: -85, resultDetails: { rdesc: "Player B  (A:14, B:7)#Low,Tie,High#No,No,No", card: "6DD,7CC,8CC,1,1,1,1,1,1,1,1,1,1,1", win: "2" } }, want: 100 },
    { name: "A crosses 15: lay Player A loses", bet: { sid: 1, playerName: "Player A", betFor: "trap", betType: "K", amount: 100, profit: 100, loss: -85, resultDetails: { rdesc: "Player A  (A:16, B:12)#High,High,Low#Yes,Yes,No", card: "QCC,QSS,4SS,1,1,1,1,1,1,1,1,1,1,1", win: "1" } }, want: -85 },
    { name: "win and text disagree: stake back", bet: { sid: 1, playerName: "Player A", betFor: "trap", betType: "L", amount: 100, profit: 81, loss: -100, resultDetails: { rdesc: "Player B  (A:14, B:7)#Low,Tie,High#No,No,No", card: "6DD,7CC,8CC", win: "1" } }, want: 0 },
    { name: "picture card on card 2", bet: { sid: "18-3", playerName: "Card 2 JQK", betFor: "Card 2 JQK", betType: "L", amount: 100, profit: 309, loss: -100, resultDetails: { rdesc: "Player A  (A:7, B:13)#Tie,High#No,Yes", card: "7SS,KSS,1,1,1,1,1,1,1,1,1,1,1,1", win: "1" } }, want: 309 },
    { name: "lay picture card on card 2 loses", bet: { sid: "18-3", playerName: "Card 2 JQK", betFor: "Card 2 JQK", betType: "K", amount: 100, profit: 100, loss: -341, resultDetails: { rdesc: "Player A  (A:7, B:13)#Tie,High#No,Yes", card: "7SS,KSS,1,1,1,1,1,1,1,1,1,1,1,1", win: "1" } }, want: -341 },
    { name: "card that was never dealt: stake back", bet: { sid: "21-3", playerName: "Card 5 JQK", betFor: "Card 5 JQK", betType: "L", amount: 100, profit: 285, loss: -100, resultDetails: { rdesc: "Player A  (A:7, B:13)#Tie,High#No,Yes", card: "7SS,KSS,1,1,1,1,1,1,1,1,1,1,1,1", win: "1" } }, want: 0 },
    { name: "Card 1 Low wins on a 6", bet: { sid: "3-2", playerName: "Card 1 Low", betFor: "Card 1 HighLow", betType: "L", amount: 100, profit: 100, loss: -100, resultDetails: { rdesc: "Player B  (A:14, B:7)#Low,Tie,High#No,No,No", card: "6DD,7CC,8CC", win: "2" } }, want: 100 },
    { name: "Card 1 High loses on a 6", bet: { sid: "3-1", playerName: "Card 1 High", betFor: "Card 1 HighLow", betType: "L", amount: 100, profit: 100, loss: -100, resultDetails: { rdesc: "Player B  (A:14, B:7)#Low,Tie,High#No,No,No", card: "6DD,7CC,8CC", win: "2" } }, want: -100 },
    { name: "Card 2 High on a 7: half the stake is lost", bet: { sid: "4-1", playerName: "Card 2 High", betFor: "Card 2 HighLow", betType: "L", amount: 100, profit: 104, loss: -100, resultDetails: { rdesc: "Player B  (A:14, B:7)#Low,Tie,High#No,No,No", card: "6DD,7CC,8CC", win: "2" } }, want: -50 },
    { name: "Card 5 High, card never dealt: stake back", bet: { sid: "7-1", playerName: "Card 5 High", betFor: "Card 5 HighLow", betType: "L", amount: 100, profit: 100, loss: -100, resultDetails: { rdesc: "Player B  (A:14, B:7)#Low,Tie,High#No,No,No", card: "6DD,7CC,8CC", win: "2" } }, want: 0 },
  ],

  payload: { roundId: "135261123210312", sid: "17-3", rate: "4.17", amount: 100, casinoType: "trap", eventId: "3011", betFor: "Card 1 JQK", isLay: false },
  notes: [
    "Player A / Player B: sid = sub.sid (1 / 2), betFor = trap, rate = sub.b (isLay false) or sub.l (isLay true). The feed gives rates only on Player A; to back Player B, lay Player A",
    "Picture card of card n (sub sid 17-30, odds[].nat = JQK): sid = '<sub.sid>-<odds.sid>' (e.g. 17-3 for Card 1), betFor = '<sub.nat> JQK' (e.g. Card 1 JQK), rate = odds.b (isLay false) or odds.l (isLay true)",
    "Only the sub item with gstatus OPEN can be bet on (the next card to be dealt); rates change after every card, so always send the current rate",
    "High / Low of card n (sub sid 3-16, odds[].nat = High / Low): sid = '<sub.sid>-<odds.sid>' (e.g. 3-1 = Card 1 High, 3-2 = Card 1 Low), betFor = '<sub.nat> HighLow' (e.g. Card 1 HighLow), rate = odds.b, back only",
    "Low = A-6, High = 8-K; when that card is a 7 both High and Low lose half of the amount",
  ],
};

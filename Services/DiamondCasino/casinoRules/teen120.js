// 1 Card 20-20 (teen120) — one card to the Player, one card to the Dealer, the higher card wins (A is the highest).
//   feed   : data.sub[] = { sid, nat, b, l, gstatus: "OPEN"|"SUSPENDED", subtype }, round = data.mid, cards = data.card ("player,dealer")
//            sid 1 Player (2), sid 2 Dealer (2)  subtype "teen120";  sid 3 Tie (50) subtype "tie";  sid 4 Pair (12) subtype "pair".
//            Back only. All bets close before the first card.
//   result : { rdesc: "Dealer#No", card: "4SS,6HH", winnat: "Dealer", win: "2", ename: "1 CARD 20-20" }
//            rdesc = winner ("Player" | "Dealer" | "Tie") # Pair ("Yes" | "No").
//   Pair = both cards of the same rank. Tie = same rank and same suit (the game uses several decks).
//   Same rank but different suit: the provider decides the winner by suit; we take the winner from the result text.
const { parseCards, settleAmount, rdescParts } = require("./_helpers");

const NAME_OF_SID = { 1: "Player", 2: "Dealer", 3: "Tie", 4: "Pair" };
const WIN_OF_NAME = { Player: "1", Dealer: "2" };

module.exports = {
  casinoType: "teen120",
  eventId: 3071,
  resultNames: ["1 CARD 20-20"],
  backOnly: true,

  parseFeed(feedData) {
    if (!feedData || !Array.isArray(feedData.sub)) return null;
    return {
      roundId: String(feedData.mid),
      selections: feedData.sub.filter((item) => NAME_OF_SID[item.sid] && item.nat == NAME_OF_SID[item.sid]).map((item) => ({
        sid: item.sid,
        nat: item.nat,
        back: Number(item.b) || 0,
        lay: 0,
        open: item.gstatus == "OPEN",
        market: item.subtype,
      })),
    };
  },

  betForOf(selection) {
    return selection.market;
  },

  // teen120: a tie beats both Player and Dealer; tie / pair: single selections
  allCanLose() {
    return true;
  },

  validateBet() {
    return null;
  },

  settle(bet) {
    const result = bet.resultDetails;
    const sid = Number(bet.sid);
    if (!result || !NAME_OF_SID[sid] || bet.betType != "L") return null;
    const parts = rdescParts(result);
    const winner = parts[0];
    if (winner != "Player" && winner != "Dealer" && winner != "Tie") return null;
    // the text and the win field must agree on Player / Dealer
    if (WIN_OF_NAME[winner] && String(result.win) != WIN_OF_NAME[winner]) return null;
    if (winner == "Tie" && (String(result.win) == "1" || String(result.win) == "2")) return null;

    // the text is checked against the two cards; when they do not say the same thing the stake is returned
    const cards = parseCards(result.card);
    if (cards.length != 2) return null;
    const sameRank = cards[0].high == cards[1].high;
    const sameCard = sameRank && cards[0].suit == cards[1].suit;
    if ((winner == "Tie") != sameCard) return null;

    if (sid == 1 || sid == 2) return settleAmount(bet, NAME_OF_SID[sid] == winner); // on a Tie both lose
    if (sid == 3) return settleAmount(bet, winner == "Tie");
    const pair = String(parts[1] || "").toUpperCase();
    if (pair != "YES" && pair != "NO") return null;
    if ((pair == "YES") != sameRank) return null;
    return settleAmount(bet, pair == "YES");
  },

  showResult(resultData) {
    return rdescParts(resultData)[0] || resultData.winnat || resultData.win;
  },

  // independent: from the two cards
  expect(bet, result) {
    const cards = parseCards(result.card);
    if (cards.length != 2) return undefined;
    const sid = Number(bet.sid);
    const sameRank = cards[0].high == cards[1].high;
    const sameCard = sameRank && cards[0].suit == cards[1].suit;
    if (sid == 4) return settleAmount(bet, sameRank);
    if (sid == 3) return settleAmount(bet, sameCard);
    if (sameRank && !sameCard) return undefined; // decided by suit: provider's decision
    if (sameCard) return settleAmount(bet, false);
    return settleAmount(bet, NAME_OF_SID[sid] == (cards[0].high > cards[1].high ? "Player" : "Dealer"));
  },

  openFeedForTest(feedData) {
    const copy = JSON.parse(JSON.stringify(feedData));
    copy.sub.forEach((item) => { item.gstatus = "OPEN"; if (!(item.b > 0)) item.b = 2; });
    return copy;
  },

  cases: [
    { name: "Dealer wins: Player bet loses", bet: { sid: 1, playerName: "Player", betType: "L", amount: 100, profit: 100, loss: -100, resultDetails: { rdesc: "Dealer#No", card: "4SS,6HH", winnat: "Dealer", win: "2" } }, want: -100 },
    { name: "Dealer wins: Dealer bet wins", bet: { sid: 2, playerName: "Dealer", betType: "L", amount: 100, profit: 100, loss: -100, resultDetails: { rdesc: "Dealer#No", card: "4SS,6HH", winnat: "Dealer", win: "2" } }, want: 100 },
    { name: "same rank, different suit: Pair wins", bet: { sid: 4, playerName: "Pair", betType: "L", amount: 100, profit: 1100, loss: -100, resultDetails: { rdesc: "Player#Yes", card: "9SS,9DD", winnat: "Player", win: "1" } }, want: 1100 },
    { name: "same rank, different suit: Tie loses", bet: { sid: 3, playerName: "Tie", betType: "L", amount: 100, profit: 4900, loss: -100, resultDetails: { rdesc: "Player#Yes", card: "9SS,9DD", winnat: "Player", win: "1" } }, want: -100 },
    { name: "tie: Tie wins", bet: { sid: 3, playerName: "Tie", betType: "L", amount: 100, profit: 4900, loss: -100, resultDetails: { rdesc: "Tie#Yes", card: "9SS,9SS", winnat: "Tie", win: "0" } }, want: 4900 },
    { name: "tie: Player bet loses", bet: { sid: 1, playerName: "Player", betType: "L", amount: 100, profit: 100, loss: -100, resultDetails: { rdesc: "Tie#Yes", card: "9SS,9SS", winnat: "Tie", win: "0" } }, want: -100 },
    { name: "pair text missing: Pair stake back", bet: { sid: 4, playerName: "Pair", betType: "L", amount: 100, profit: 1100, loss: -100, resultDetails: { rdesc: "Dealer", card: "4SS,6HH", winnat: "Dealer", win: "2" } }, want: 0 },
    { name: "text says Tie but the cards differ: stake back", bet: { sid: 1, playerName: "Player", betType: "L", amount: 100, profit: 100, loss: -100, resultDetails: { rdesc: "Tie#Yes", card: "9SS,9DD", winnat: "Tie", win: "0" } }, want: 0 },
    { name: "pair text against the cards: stake back", bet: { sid: 4, playerName: "Pair", betType: "L", amount: 100, profit: 1100, loss: -100, resultDetails: { rdesc: "Dealer#Yes", card: "4SS,6HH", winnat: "Dealer", win: "2" } }, want: 0 },
    { name: "winner unreadable: stake back", bet: { sid: 2, playerName: "Dealer", betType: "L", amount: 100, profit: 100, loss: -100, resultDetails: { rdesc: "", card: "4SS,6HH", win: "2" } }, want: 0 },
  ],

  payload: { roundId: "146261123210255", sid: "4", rate: "12", amount: 100, casinoType: "teen120", eventId: "3071", betFor: "pair", isLay: false },
  notes: [
    "betFor = sub[].subtype: \"teen120\" for Player (sid 1) and Dealer (sid 2), \"tie\" for Tie (sid 3), \"pair\" for Pair (sid 4)",
    "back only, isLay is ignored; rates are decimal (profit = stake x (rate - 1))",
    "card = \"player card,dealer card\"; higher card wins, A is the highest",
    "Pair wins when both cards have the same rank; Tie wins only when rank and suit are both the same",
    "on a Tie the Player and Dealer bets lose",
  ],
};

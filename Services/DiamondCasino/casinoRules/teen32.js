// Instant Teenpatti 2.0 (teen32) — Player A against Player B, three cards each; five cards are already open while betting.
//   feed   : data.sub[] = { sid, nat, b, l, gstatus: "OPEN"|"SUSPENDED", subtype: "teen32" }, round = data.mid, cards = data.card
//            sid 1 Player A, sid 2 Player B; back and lay (only the favourite is open in a round).
//   result : { rdesc: "Player A", card: "2HH,8HH,2SS,9HH,3CC,2DD", winnat: "Player A", win: "1", ename: "Instant Teenpatti 2.0" }
//            cards alternate: 1st, 3rd, 5th = Player A; 2nd, 4th, 6th = Player B.
const { parseCards, teenpattiScore, compareScores, settleAmount, rdescParts } = require("./_helpers");

const NAME_OF_SID = { 1: "Player A", 2: "Player B" };

module.exports = {
  casinoType: "teen32",
  eventId: 3095,
  resultNames: ["Instant Teenpatti 2.0"],
  backOnly: false,

  parseFeed(feedData) {
    if (!feedData || !Array.isArray(feedData.sub)) return null;
    return {
      roundId: String(feedData.mid),
      selections: feedData.sub.filter((item) => NAME_OF_SID[item.sid] && item.nat == NAME_OF_SID[item.sid]).map((item) => ({
        sid: item.sid,
        nat: item.nat,
        back: Number(item.b) || 0,
        lay: Number(item.l) || 0,
        open: item.gstatus == "OPEN",
        market: "teen32",
      })),
    };
  },

  betForOf(selection) {
    return selection.market;
  },

  // equal hands: nobody wins
  allCanLose() {
    return true;
  },

  validateBet() {
    return null;
  },

  settle(bet) {
    const result = bet.resultDetails;
    const name = NAME_OF_SID[Number(bet.sid)];
    if (!result || !name) return null;
    const winner = rdescParts(result)[0];
    // the text and the win field must name the same player; anything else (tie, cancelled) returns the stake
    if (winner != "Player A" && winner != "Player B") return null;
    if (String(result.win) != (winner == "Player A" ? "1" : "2")) return null;
    return settleAmount(bet, name == winner);
  },

  showResult(resultData) {
    return rdescParts(resultData)[0] || resultData.winnat || resultData.win;
  },

  // independent: teenpatti ranking of the two hands from the cards
  expect(bet, result) {
    const cards = parseCards(result.card);
    if (cards.length != 6) return undefined;
    const compared = compareScores(teenpattiScore([cards[0], cards[2], cards[4]]), teenpattiScore([cards[1], cards[3], cards[5]]));
    if (compared == 0) return undefined; // equal hands: provider's decision
    return settleAmount(bet, NAME_OF_SID[Number(bet.sid)] == (compared > 0 ? "Player A" : "Player B"));
  },

  openFeedForTest(feedData) {
    const copy = JSON.parse(JSON.stringify(feedData));
    copy.sub.forEach((item) => { item.gstatus = "OPEN"; if (!(item.b > 0)) item.b = 1.93; if (!(item.l > 0)) item.l = 1.98; });
    return copy;
  },

  cases: [
    { name: "back Player B, B wins", bet: { sid: 2, playerName: "Player B", betType: "L", amount: 100, profit: 93, loss: -100, resultDetails: { rdesc: "Player B", card: "2HH,8HH,2SS,9HH,3CC,9SS", winnat: "Player B", win: "2" } }, want: 93 },
    { name: "lay Player A, B wins", bet: { sid: 1, playerName: "Player A", betType: "K", amount: 100, profit: 100, loss: -98, resultDetails: { rdesc: "Player B", card: "2HH,8HH,2SS,9HH,3CC,9SS", winnat: "Player B", win: "2" } }, want: 100 },
    { name: "lay Player A, A wins", bet: { sid: 1, playerName: "Player A", betType: "K", amount: 100, profit: 100, loss: -98, resultDetails: { rdesc: "Player A", card: "2HH,8HH,2SS,9HH,3CC,2DD", winnat: "Player A", win: "1" } }, want: -98 },
    { name: "no winner in the result: stake back", bet: { sid: 1, playerName: "Player A", betType: "L", amount: 100, profit: 93, loss: -100, resultDetails: { rdesc: "Tie", card: "2HH,2DD,5SS,5CC,9CC,9SS", winnat: "Tie", win: "0" } }, want: 0 },
    { name: "text and win field disagree: stake back", bet: { sid: 1, playerName: "Player A", betType: "L", amount: 100, profit: 93, loss: -100, resultDetails: { rdesc: "Player A", card: "2HH,8HH,2SS,9HH,3CC,2DD", win: "2" } }, want: 0 },
  ],

  payload: { roundId: "154261123210246", sid: "1", rate: "1.8", amount: 100, casinoType: "teen32", eventId: "3095", betFor: "teen32", isLay: false },
  notes: [
    "betFor = \"teen32\" (sub[].subtype) for both Player A (sid 1) and Player B (sid 2)",
    "back and lay both exist (isLay true sends the l rate); usually only one of the two players is OPEN in a round",
    "cards alternate: 1st, 3rd, 5th Player A; 2nd, 4th, 6th Player B; the last card is dealt after betting closes",
    "a round without a winner (equal hands / cancelled): stake back",
  ],
};

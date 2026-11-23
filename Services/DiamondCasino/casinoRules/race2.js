// Race to 2nd — casinoType race2, eventId 3017
//   feed   : { mid, card: "5HH,6HH,7SS,1", sub: [{ sid 1..4, nat: "Player A".."Player D", b, l, gstatus, subtype: "race2" }] }
//            one card per player (A, B, C, D in that order); odds keep running between cards, a player is suspended once his card is out
//   result : { rdesc: "Player B", winnat: "Player B", win: "2", card: "3CC,10SS,JCC,10HH", ename: "Race to 2nd" }
// Rule: the player holding the SECOND highest card wins (A high; equal ranks are separated by suit — seen so far: Spade > Heart > Diamond).
const { parseCards, settleAmount } = require("./_helpers");

const PLAYERS = ["Player A", "Player B", "Player C", "Player D"];

module.exports = {
  casinoType: "race2",
  eventId: 3017,
  resultNames: ["Race to 2nd"],
  backOnly: false,

  parseFeed(feedData) {
    if (!feedData || !Array.isArray(feedData.sub) || !feedData.mid) return null;
    const selections = feedData.sub
      .filter((item) => item.subtype == "race2" && PLAYERS.indexOf(String(item.nat).trim()) + 1 == Number(item.sid))
      .map((item) => ({
        sid: item.sid,
        nat: String(item.nat).trim(),
        back: Number(item.b) || 0,
        lay: Number(item.l) || 0,
        open: item.gstatus == "OPEN",
        market: item.subtype,
      }));
    return selections.length ? { roundId: String(feedData.mid), selections } : null;
  },

  betForOf(selection) {
    return selection.market;
  },

  // exactly one of the four players always wins
  allCanLose() {
    return false;
  },

  validateBet() {
    return null;
  },

  settle(bet) {
    const winner = String(bet.resultDetails && bet.resultDetails.rdesc ? bet.resultDetails.rdesc : "").trim();
    const player = String(bet.playerName || "").trim();
    if (!PLAYERS.includes(winner) || !PLAYERS.includes(player)) return null;
    if (PLAYERS.indexOf(player) + 1 != Number(bet.sid)) return null;
    return settleAmount(bet, player == winner);
  },

  showResult(resultData) {
    return String(resultData.rdesc || resultData.winnat || "").trim() || resultData.win;
  },

  // independent: second highest of the four cards; when equal ranks decide it (suit order is the provider's), use the win field
  expect(bet, result) {
    const cards = parseCards(result.card);
    let winnerIndex = -1;
    if (cards.length == 4) {
      const order = cards.map((card, index) => ({ index, high: card.high })).sort((a, b) => b.high - a.high);
      if (order[0].high != order[1].high && order[1].high != order[2].high) winnerIndex = order[1].index;
    }
    if (winnerIndex == -1) {
      if (!["1", "2", "3", "4"].includes(String(result.win))) return undefined;
      winnerIndex = Number(result.win) - 1;
    }
    return settleAmount(bet, bet.playerName == PLAYERS[winnerIndex]);
  },

  openFeedForTest(feedData) {
    const copy = JSON.parse(JSON.stringify(feedData));
    copy.sub.forEach((item) => { item.gstatus = "OPEN"; if (!(item.b > 0)) item.b = 3.79; if (!(item.l > 0)) item.l = 4.21; });
    return copy;
  },

  cases: (() => {
    const bet = (sid, betType, rdesc, card) => ({ sid, playerName: PLAYERS[sid - 1], betFor: "race2", betType, amount: 100, profit: betType == "L" ? 279 : 100, loss: betType == "L" ? -100 : -321, resultDetails: { rdesc, card, win: String(PLAYERS.indexOf(rdesc) + 1) } });
    return [
      { name: "second highest card wins (back)", bet: bet(4, "L", "Player D", "7CC,AHH,3CC,JSS"), want: 279 },
      { name: "highest card does not win (back)", bet: bet(2, "L", "Player D", "7CC,AHH,3CC,JSS"), want: -100 },
      { name: "lay on the winner loses", bet: bet(4, "K", "Player D", "7CC,AHH,3CC,JSS"), want: -321 },
      { name: "lay on a loser wins", bet: bet(1, "K", "Player D", "7CC,AHH,3CC,JSS"), want: 100 },
      { name: "equal ranks: provider's winner is used", bet: bet(2, "L", "Player B", "3CC,10SS,JCC,10HH"), want: 279 },
      { name: "result text missing: stake back", bet: bet(2, "L", "", "3CC,10SS,JCC,10HH"), want: 0 },
    ];
  })(),

  payload: { roundId: "151261123210230", sid: "2", rate: "3.79", amount: 100, casinoType: "race2", eventId: "3017", betFor: "race2", isLay: false },
  notes: [
    "betFor = sub[].subtype = 'race2' for all four players (one market, exactly one winner)",
    "back (sub[].b) and lay (sub[].l) both available; send isLay true with rate = l for a lay bet",
    "each player gets one card; the player with the SECOND highest card wins (A is high, equal ranks are separated by suit by the provider)",
    "odds keep changing while cards come out; a player whose card is already out is SUSPENDED",
  ],
};

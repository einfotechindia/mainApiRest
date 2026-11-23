// 1 Card One-Day (teen1) — one card to the Player, then one card to the Dealer; the higher card wins (A is the highest).
//   feed   : data.sub[] = { sid, nat, b, l, gstatus: "OPEN"|"SUSPENDED", subtype }, round = data.mid, cards = data.card ("player,dealer")
//            sid 1 Player, sid 2 Dealer  subtype "teen1"  — before the first card both are back only (1.98);
//                                                           after the Player's card only the favourite is open, with back and lay.
//            sid 3 "7 Up Player", 4 "7 Down Player", 5 "7 Up Dealer", 6 "7 Down Dealer"  subtype "updown" (rate 2, back only)
//   result : { rdesc: "Player#P : Up  |  D : Down", card: "KDD,3HH", winnat: "Player", win: "1", ename: "1 CARD ONE-DAY" }
//            rdesc = winner # 7 up / down of the Player's card | of the Dealer's card ("Up", "Down", or "Tie" when the card is a 7; A is Down)
//   Same rank: the provider decides by suit; the winner is always taken from the result text.
//
//   7 Up / 7 Down (provider rules page): 7 Down = A, 2-6; 7 Up = 8-K; when the card is a 7 ("Tie" in the result) both
//   7 Up and 7 Down lose HALF of the bet amount. They stay valid when Player and Dealer tie.
const { parseCards, settleAmount, rdescParts } = require("./_helpers");

const NAME_OF_SID = { 1: "Player", 2: "Dealer" };
const WIN_OF_NAME = { Player: "1", Dealer: "2" };
// 7 up / down selections: whose card and which side
const UP_DOWN = { 3: { who: "P", pick: "UP" }, 4: { who: "P", pick: "DOWN" }, 5: { who: "D", pick: "UP" }, 6: { who: "D", pick: "DOWN" } };
const UP_DOWN_NAME = { 3: "7 Up Player", 4: "7 Down Player", 5: "7 Up Dealer", 6: "7 Down Dealer" };
const UP_DOWN_MARKET = "updown";
const isUpDownItem = (item) => UP_DOWN_NAME[item.sid] && String(item.nat).trim() == UP_DOWN_NAME[item.sid];
// a 7: half of the stake is lost
const halfLoss = (bet) => (bet.betType == "L" ? Number(bet.loss) / 2 : 0);

// "P : Up  |  D : Down" -> { P: "UP", D: "DOWN" } ("TIE" for a 7); unreadable side left out
function upDownFromText(text) {
  const sides = {};
  String(text || "").split("|").forEach((part) => {
    const match = part.trim().match(/^([PD])\s*:\s*(Up|Down|Tie)$/i);
    if (match) sides[match[1].toUpperCase()] = match[2].toUpperCase();
  });
  return sides;
}

module.exports = {
  casinoType: "teen1",
  eventId: 3085,
  resultNames: ["1 CARD ONE-DAY"],
  backOnly: false,

  parseFeed(feedData) {
    if (!feedData || !Array.isArray(feedData.sub)) return null;
    return {
      roundId: String(feedData.mid),
      selections: feedData.sub.filter((item) => (NAME_OF_SID[item.sid] && item.nat == NAME_OF_SID[item.sid]) || isUpDownItem(item)).map((item) => {
        const upDown = isUpDownItem(item);
        return {
          sid: item.sid,
          nat: String(item.nat).trim(),
          back: Number(item.b) || 0,
          lay: upDown ? 0 : Number(item.l) || 0, // 7 Up / 7 Down is back only
          open: item.gstatus == "OPEN",
          market: upDown ? UP_DOWN_MARKET : "teen1",
        };
      }),
    };
  },

  betForOf(selection) {
    return selection.market;
  },

  allCanLose() {
    return true;
  },

  validateBet(bodyData, selection) {
    const sid = Number(selection.sid);
    if (!NAME_OF_SID[sid] && !UP_DOWN[sid]) return "This bet is not available";
    if (UP_DOWN[sid] && bodyData.layBackType == "lay") return "This bet is not available";
    return null;
  },

  settle(bet) {
    const result = bet.resultDetails;
    const sid = Number(bet.sid);
    if (!result) return null;
    const parts = rdescParts(result);

    if (NAME_OF_SID[sid]) {
      const winner = parts[0];
      if (winner != "Player" && winner != "Dealer") return null; // no winner / cancelled: stake back
      if (String(result.win) != WIN_OF_NAME[winner]) return null;
      return settleAmount(bet, NAME_OF_SID[sid] == winner);
    }

    if (UP_DOWN[sid]) {
      const side = upDownFromText(parts[1])[UP_DOWN[sid].who];
      if (bet.betType != "L") return null;
      if (side == "TIE") return halfLoss(bet); // the card is a 7: half of the stake is lost
      if (side != "UP" && side != "DOWN") return null; // unreadable: stake back
      return settleAmount(bet, side == UP_DOWN[sid].pick);
    }
    return null;
  },

  showResult(resultData) {
    return rdescParts(resultData)[0] || resultData.winnat || resultData.win;
  },

  // independent: from the two cards
  expect(bet, result) {
    const cards = parseCards(result.card);
    if (cards.length != 2) return undefined;
    const sid = Number(bet.sid);
    if (NAME_OF_SID[sid]) {
      if (cards[0].high == cards[1].high) return undefined; // same rank, decided by suit: provider's decision
      return settleAmount(bet, NAME_OF_SID[sid] == (cards[0].high > cards[1].high ? "Player" : "Dealer"));
    }
    if (UP_DOWN[sid]) {
      const value = cards[UP_DOWN[sid].who == "P" ? 0 : 1].low; // A = 1 (Down)
      if (bet.betType != "L") return 0;
      if (value == 7) return halfLoss(bet);
      return settleAmount(bet, UP_DOWN[sid].pick == (value > 7 ? "UP" : "DOWN"));
    }
    return undefined;
  },

  openFeedForTest(feedData) {
    const copy = JSON.parse(JSON.stringify(feedData));
    copy.sub.forEach((item) => { item.gstatus = "OPEN"; if (!(item.b > 0)) item.b = NAME_OF_SID[item.sid] ? 1.98 : 2; if (NAME_OF_SID[item.sid] && !(item.l > 0)) item.l = 2.02; });
    return copy;
  },

  cases: [
    { name: "back Player, Player wins", bet: { sid: 1, playerName: "Player", betType: "L", amount: 100, profit: 98, loss: -100, resultDetails: { rdesc: "Player#P : Up  |  D : Down", card: "KDD,3HH", winnat: "Player", win: "1" } }, want: 98 },
    { name: "lay Dealer, Player wins", bet: { sid: 2, playerName: "Dealer", betType: "K", amount: 100, profit: 100, loss: -16, resultDetails: { rdesc: "Player#P : Up  |  D : Down", card: "KDD,3HH", winnat: "Player", win: "1" } }, want: 100 },
    { name: "lay Dealer, Dealer wins", bet: { sid: 2, playerName: "Dealer", betType: "K", amount: 100, profit: 100, loss: -16, resultDetails: { rdesc: "Dealer#P : Down  |  D : Up", card: "3SS,QHH", winnat: "Dealer", win: "2" } }, want: -16 },
    { name: "A beats 9 (A is the highest)", bet: { sid: 2, playerName: "Dealer", betType: "L", amount: 100, profit: 98, loss: -100, resultDetails: { rdesc: "Dealer#P : Up  |  D : Down", card: "9CC,AHH", winnat: "Dealer", win: "2" } }, want: 98 },
    { name: "no winner in the result: stake back", bet: { sid: 1, playerName: "Player", betType: "L", amount: 100, profit: 98, loss: -100, resultDetails: { rdesc: "Tie#P : Up  |  D : Up", card: "9CC,9CC", win: "0" } }, want: 0 },
    { name: "text and win field disagree: stake back", bet: { sid: 1, playerName: "Player", betType: "L", amount: 100, profit: 98, loss: -100, resultDetails: { rdesc: "Player#P : Up  |  D : Down", card: "KDD,3HH", win: "2" } }, want: 0 },
    { name: "7 Up Player on a 7: half the stake is lost", bet: { sid: 3, playerName: "7 Up Player", betType: "L", amount: 100, profit: 100, loss: -100, resultDetails: { rdesc: "Dealer#P : Tie  |  D : Down", card: "7HH,ACC", winnat: "Dealer", win: "2" } }, want: -50 },
    { name: "7 Down Dealer, dealer card A: wins", bet: { sid: 6, playerName: "7 Down Dealer", betType: "L", amount: 100, profit: 100, loss: -100, resultDetails: { rdesc: "Dealer#P : Tie  |  D : Down", card: "7HH,ACC", winnat: "Dealer", win: "2" } }, want: 100 },
  ],

  payload: { roundId: "145261123210303", sid: "1", rate: "1.98", amount: 100, casinoType: "teen1", eventId: "3085", betFor: "teen1", isLay: false },
  notes: [
    "betFor = \"teen1\" (sub[].subtype) for Player (sid 1) and Dealer (sid 2)",
    "before the first card both are back only; after the Player's card only the favourite is OPEN and it has back and lay (isLay true sends the l rate)",
    "card = \"player card,dealer card\"; higher card wins, A is the highest; the same rank is decided by the provider (suit)",
    "7 Up Player / 7 Down Player / 7 Up Dealer / 7 Down Dealer (sid 3-6): betFor = \"updown\" (sub[].subtype), rate = sub.b (2), back only",
    "7 Down = A, 2-6; 7 Up = 8-K; when that card is a 7 both 7 Up and 7 Down lose half of the amount",
  ],
};

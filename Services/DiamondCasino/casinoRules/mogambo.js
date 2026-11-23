// Mogambo (mogambo, eventId 3080) — Daga / Teja get two cards, Mogambo one; the highest card wins (A is the highest).
// Equal ranks are separated by suit: Spade > Heart > Club > Diamond (provider rules page).
//   feed   : { mid, card: "7HH,5HH,8DD" (Daga/Teja, Daga/Teja, Mogambo; "1" = not dealt), sub[] = { sid, nat, b, l, bbhav, lbhav, gstatus, subtype } }
//              sid 1 "Mogambo", sid 2 "Daga / Teja"   subtype mogambo
//              sid 3 "3 Card Total"                   subtype total   (line market: b / l are the LINE, bbhav / lbhav the price)
//   result : { rdesc: "Mogambo#20" | "Daga/Teja#23" (winner # total of the three cards), card, winnat, win: "1" Mogambo | "2" Daga/Teja }
// The older code compared the bet's name with the result text, so "Daga / Teja" (the result says "Daga/Teja") was never paid.
// "3 Card Total" is NOT offered: it is a line bet (rate 21 is the line, not a price); the common bet flow would treat the
// line as decimal odds. It needs its own handling before it can be opened.
const { parseCards, settleAmount, rdescParts } = require("./_helpers");

const NAME_OF_SID = { 1: "Mogambo", 2: "Daga / Teja" };
const WINNER_OF_TEXT = { MOGAMBO: 1, "DAGA/TEJA": 2, "DAGA / TEJA": 2 };
const SUIT_POWER = { SS: 4, HH: 3, CC: 2, DD: 1 };
const isMain = (item) => NAME_OF_SID[Number(item.sid)] && String(item.nat).trim() == NAME_OF_SID[Number(item.sid)];

module.exports = {
  casinoType: "mogambo",
  eventId: 3080,
  resultNames: ["Mogambo"],
  backOnly: false,

  parseFeed(feedData) {
    if (!feedData || !feedData.mid || !Array.isArray(feedData.sub)) return null;
    return {
      roundId: String(feedData.mid),
      selections: feedData.sub.map((item) => ({
        sid: item.sid,
        nat: String(item.nat).trim(),
        back: Number(item.b) || 0,
        lay: isMain(item) ? Number(item.l) || 0 : 0,
        open: item.gstatus == "OPEN",
        market: isMain(item) ? "mogambo" : String(item.nat).trim(),
        blocked: !isMain(item),
      })),
    };
  },

  betForOf(selection) {
    return selection.market;
  },

  // one of the two always wins
  allCanLose() {
    return false;
  },

  validateBet(bodyData, selection) {
    return !selection || selection.blocked ? "This bet is not available" : null;
  },

  settle(bet) {
    const sid = Number(bet.sid);
    if (!NAME_OF_SID[sid] || String(bet.playerName).trim() != NAME_OF_SID[sid]) return null; // 3 Card Total / unknown: stake back
    const result = bet.resultDetails;
    if (!result) return null;
    const winner = WINNER_OF_TEXT[String(rdescParts(result)[0] || "").toUpperCase()];
    if (!winner || String(result.win) != String(winner)) return null; // text and win code must agree
    return settleAmount(bet, sid == winner);
  },

  showResult(resultData) {
    return rdescParts(resultData)[0] || resultData.winnat || resultData.win;
  },

  // independent: only the cards
  expect(bet, result) {
    const sid = Number(bet.sid);
    if (!NAME_OF_SID[sid]) return 0;
    const cards = parseCards(result.card);
    if (cards.length != 3) return undefined;
    const power = (card) => card.high * 10 + SUIT_POWER[card.suit];
    const best = Math.max(power(cards[0]), power(cards[1]));
    if (power(cards[2]) == best) return undefined; // the very same card (several decks): provider's call
    return settleAmount(bet, sid == (power(cards[2]) > best ? 1 : 2));
  },

  openFeedForTest(feedData) {
    const copy = JSON.parse(JSON.stringify(feedData));
    copy.sub = copy.sub.filter(isMain);
    copy.sub.forEach((item) => { item.gstatus = "OPEN"; if (!(item.b > 0)) item.b = 1.98; });
    return copy;
  },

  cases: (() => {
    const dagaWon = { rdesc: "Daga/Teja#23", card: "4DD,QDD,7DD", winnat: "Daga/Teja", win: "2" };
    const mogamboWon = { rdesc: "Mogambo#20", card: "7HH,5HH,8DD", winnat: "Mogambo", win: "1" };
    const bet = (sid, playerName, betType, resultDetails, betFor = "mogambo") => ({ sid, playerName, betFor, betType, amount: 100, profit: betType == "L" ? 47 : 100, loss: betType == "L" ? -100 : -50, resultDetails });
    return [
      { name: "Daga / Teja wins (the older code paid this as a loss)", bet: bet(2, "Daga / Teja", "L", dagaWon), want: 47 },
      { name: "Mogambo loses when Daga / Teja wins", bet: bet(1, "Mogambo", "L", dagaWon), want: -100 },
      { name: "Mogambo wins", bet: bet(1, "Mogambo", "L", mogamboWon), want: 47 },
      { name: "lay Daga / Teja wins when Mogambo wins", bet: bet(2, "Daga / Teja", "K", mogamboWon), want: 100 },
      { name: "lay Daga / Teja loses when Daga / Teja wins", bet: bet(2, "Daga / Teja", "K", dagaWon), want: -50 },
      { name: "text and win code disagree: stake back", bet: bet(1, "Mogambo", "L", { rdesc: "Mogambo#20", card: "7HH,5HH,8DD", win: "2" }), want: 0 },
      { name: "3 Card Total (not offered): stake back", bet: bet(3, "3 Card Total", "L", dagaWon, "3 Card Total"), want: 0 },
    ];
  })(),

  payload: { roundId: "192261124001051", sid: "2", rate: "1.47", amount: 100, casinoType: "mogambo", eventId: "3080", betFor: "mogambo", isLay: false },
  notes: [
    "Mogambo (sid 1) / Daga / Teja (sid 2): betFor = sub[].subtype = 'mogambo', rate = sub.b (isLay false) or sub.l when the feed shows a lay rate (isLay true)",
    "card = 'daga/teja card, daga/teja card, mogambo card'; the highest card wins (A highest), equal ranks by suit Spade > Heart > Club > Diamond",
    "3 Card Total (sid 3) is NOT available (the API answers 'This bet is not available'): it is a line bet and needs its own handling",
  ],
};

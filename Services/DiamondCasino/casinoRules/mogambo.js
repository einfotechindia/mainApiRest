// Mogambo (mogambo, eventId 3080) — Daga / Teja get two cards, Mogambo one; the highest card wins (A is the highest).
// Equal ranks are separated by suit: Spade > Heart > Club > Diamond (provider rules page).
//   feed   : { mid, card: "7HH,5HH,8DD" (Daga/Teja, Daga/Teja, Mogambo; "1" = not dealt), sub[] = { sid, nat, b, l, bbhav, lbhav, gstatus, subtype } }
//              sid 1 "Mogambo", sid 2 "Daga / Teja"   subtype mogambo
//              sid 3 "3 Card Total"                   subtype total   (line market: b / l are the LINE, bbhav / lbhav the price)
//   result : { rdesc: "Mogambo#20" | "Daga/Teja#23" (winner # total of the three cards), card, winnat, win: "1" Mogambo | "2" Daga/Teja }
// The older code compared the bet's name with the result text, so "Daga / Teja" (the result says "Daga/Teja") was never paid.
// "3 Card Total" (sid 3) — a session line on the total of the three cards (A = 1 … 10 = 10, J = 11, Q = 12, K = 13), the
// total the provider writes after the winner in rdesc ("Daga/Teja#23"). Yes = line b at price bbhav, No = line l at price lbhav
// (both lines are usually the same, e.g. 20 / 20 at 70 / 90):
//   Yes wins when the total is the Yes line or more: profit = stake x bbhav / 100, else the stake is lost.
//   No wins when the total is below the No line: profit = the stake, else the loss is stake x lbhav / 100.
//   Yes = back at 1 + bbhav / 100, No = lay at 1 + lbhav / 100, betFor "total:<Yes line>:<No line>" (same as 2 Cards Teenpatti).
const { parseCards, settleAmount, rdescParts } = require("./_helpers");

const NAME_OF_SID = { 1: "Mogambo", 2: "Daga / Teja" };
const WINNER_OF_TEXT = { MOGAMBO: 1, "DAGA/TEJA": 2, "DAGA / TEJA": 2 };
const SUIT_POWER = { SS: 4, HH: 3, CC: 2, DD: 1 };
const isMain = (item) => NAME_OF_SID[Number(item.sid)] && String(item.nat).trim() == NAME_OF_SID[Number(item.sid)];
const TOTAL_SID = 3;
const TOTAL = "3 Card Total";
const isTotal = (item) => Number(item.sid) == TOTAL_SID && String(item.nat).trim() == TOTAL && item.subtype == "total";
const round2 = (value) => Math.round(value * 100) / 100;
const lineRate = (line, price) => (Number(line) > 0 && Number(price) > 0 ? round2(1 + Number(price) / 100) : 0);
const linesOf = (betFor) => { const match = String(betFor || "").match(/^total:(\d+):(\d+)$/); return match ? { lineYes: Number(match[1]), lineNo: Number(match[2]) } : null; };
// rdesc "Daga/Teja#23" -> 23
const totalOf = (resultDetails) => { const value = String(rdescParts(resultDetails)[1] || "").trim(); return /^\d+$/.test(value) ? Number(value) : null; };

module.exports = {
  casinoType: "mogambo",
  eventId: 3080,
  resultNames: ["Mogambo"],
  backOnly: false,

  parseFeed(feedData) {
    if (!feedData || !feedData.mid || !Array.isArray(feedData.sub)) return null;
    return {
      roundId: String(feedData.mid),
      selections: feedData.sub.map((item) => (isTotal(item) ? {
        sid: item.sid,
        nat: TOTAL,
        back: lineRate(item.b, item.bbhav),
        lay: lineRate(item.l, item.lbhav),
        lineYes: Number(item.b) || 0,
        lineNo: Number(item.l) || 0,
        open: item.gstatus == "OPEN",
        market: TOTAL,
        blocked: false,
      } : {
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
    if (selection.market == TOTAL) return `total:${selection.lineYes || 0}:${selection.lineNo || 0}`;
    return selection.market;
  },

  // Mogambo / Daga Teja: one of the two always wins; the total line has one selection, so "lose" is its other outcome
  allCanLose(market) {
    return market == TOTAL;
  },

  validateBet(bodyData, selection) {
    return !selection || selection.blocked ? "This bet is not available" : null;
  },

  settle(bet) {
    const sid = Number(bet.sid);
    if (sid == TOTAL_SID && String(bet.playerName).trim() == TOTAL) {
      const lines = linesOf(bet.betFor);
      const total = totalOf(bet.resultDetails);
      if (!lines || total === null) return null; // unreadable: stake back
      // Yes (back) came at the Yes line or over; No (lay) is won only below the No line
      return settleAmount(bet, bet.betType == "K" ? total >= lines.lineNo : total >= lines.lineYes);
    }
    if (!NAME_OF_SID[sid] || String(bet.playerName).trim() != NAME_OF_SID[sid]) return null; // unknown: stake back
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
    if (sid == TOTAL_SID) {
      const lines = linesOf(bet.betFor);
      const cards = parseCards(result.card);
      if (!lines || cards.length != 3) return undefined;
      const total = cards.reduce((sum, card) => sum + card.low, 0);
      return settleAmount(bet, bet.betType == "K" ? total >= lines.lineNo : total >= lines.lineYes);
    }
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
    copy.sub = copy.sub.filter((item) => isMain(item) || isTotal(item));
    copy.sub.forEach((item) => { item.gstatus = "OPEN"; if (isTotal(item)) { item.b = 20; item.bbhav = 70; item.l = 20; item.lbhav = 90; return; } if (!(item.b > 0)) item.b = 1.98; });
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
      // dagaWon total 23, mogamboWon total 20
      { name: "3 Card Total Yes 20: total 23 wins 70", bet: { ...bet(3, "3 Card Total", "L", dagaWon, "total:20:20"), profit: 70 }, want: 70 },
      { name: "3 Card Total Yes 21: total 20 loses", bet: { ...bet(3, "3 Card Total", "L", mogamboWon, "total:21:21"), profit: 80 }, want: -100 },
      { name: "3 Card Total Yes 20: total 20 (the line itself) wins", bet: { ...bet(3, "3 Card Total", "L", mogamboWon, "total:20:20"), profit: 70 }, want: 70 },
      { name: "3 Card Total No 20: total 20 loses 90", bet: { ...bet(3, "3 Card Total", "K", mogamboWon, "total:20:20"), profit: 100, loss: -90 }, want: -90 },
      { name: "3 Card Total No 24: total 23 wins the stake", bet: { ...bet(3, "3 Card Total", "K", dagaWon, "total:24:24"), profit: 100, loss: -100 }, want: 100 },
      { name: "3 Card Total with an old betFor: stake back", bet: bet(3, "3 Card Total", "L", dagaWon, "3 Card Total"), want: 0 },
    ];
  })(),

  payload: { roundId: "192261124001051", sid: "2", rate: "1.47", amount: 100, casinoType: "mogambo", eventId: "3080", betFor: "mogambo", isLay: false },
  notes: [
    "Mogambo (sid 1) / Daga / Teja (sid 2): betFor = sub[].subtype = 'mogambo', rate = sub.b (isLay false) or sub.l when the feed shows a lay rate (isLay true)",
    "card = 'daga/teja card, daga/teja card, mogambo card'; the highest card wins (A highest), equal ranks by suit Spade > Heart > Club > Diamond",
    "3 Card Total (sid 3): Yes = back with rate 1 + bbhav / 100 (70 -> 1.7), No = lay (isLay true) with rate 1 + lbhav / 100; betFor 'total:<b>:<l>' with the lines shown (e.g. total:20:20)",
  ],
};

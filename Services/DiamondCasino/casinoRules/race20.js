// Race 20 (race20, eventId 3036) — cards (A … Q) are dealt one by one; the suit that gets its 5th card first wins
// ("K of spade" … = the king of that suit reaches the finish).
//   feed   : { t1: [{ mid, autotime, desc: "4DD,6DD,1,…" }], t2: [{ mid, sid, nat, b1, l1, gstatus: "ACTIVE" | "SUSPENDED", min, max }] }
//              sid 1 K of spade, 2 K of heart, 3 K of club, 4 K of diamond   (back and lay)
//              sid 5 Total points, 6 Total card                              (line markets: b1 / l1 are the LINE)
//              sid 7 … 12 "Win with 5 / 6 / 7 / 15 / 16 / 17"                (back only: the race ends with exactly that many cards)
//   result : { win: "1" spade | "2" heart | "3" club | "4" diamond, cards: "4DD,6DD,…,1,1", desc: "Heart | Point : 72 | Cards : 10", newdesc: "K Heart#72#10" }
//   Suits in this (older t1 / t2) feed: HH = spade, CC = club (black) | DD = heart, SS = diamond (red).
// The older code settled every selection by "sid == win", so "Win with N" was never paid.
// Total points / Total card (provider rules: "Total cards" = cards drawn till the end of the round, "Total point" = the sum of
// their values, A = 1 … 10 = 10, J = 11, Q = 12) are session lines: Yes = line b1, No = line l1. The feed carries no price for
// them (bs1 / ls1 are only the size); the reference page always shows Total points No 100 / Yes 100 and Total cards No 105 /
// Yes 90, so those fixed prices are used:
//   Yes wins when the total is the Yes line or more: profit = stake x Yes price / 100, else the stake is lost.
//   No wins when the total is below the No line: profit = the stake, else the loss is stake x No price / 100.
//   Yes = back at 1 + Yes price / 100, No = lay at 1 + No price / 100; betFor "total:<b1>:<l1>" (the lines shown).
// The result gives both totals: desc "Heart | Point : 72 | Cards : 10".
const { parseCards, settleAmount } = require("./_helpers");

const SUIT_SID = { SPADE: 1, HEART: 2, CLUB: 3, DIAMOND: 4 };
const SUIT_OF_CODE = { HH: "SPADE", DD: "HEART", CC: "CLUB", SS: "DIAMOND" };
const NAME_OF_SID = { 1: "K of spade", 2: "K of heart", 3: "K of club", 4: "K of diamond" };
const OPEN_STATUS = ["ACTIVE", "OPEN", "1"];
// "Win with 15" -> 15
// fixed prices per 100 of the two session lines, as on the reference page
const LINE_PRICES = { 5: { yes: 100, no: 100 }, 6: { yes: 90, no: 105 } };
const LINE_NAMES = { 5: "Total points", 6: "Total card" };
const isLineItem = (item) => LINE_NAMES[Number(item.sid)] && String(item.nat).trim().toLowerCase() == LINE_NAMES[Number(item.sid)].toLowerCase();
const lineRate = (line, price) => (Number(line) > 0 ? Math.round((1 + price / 100) * 100) / 100 : 0);
const linesOf = (betFor) => { const match = String(betFor || "").match(/^total:(\d+):(\d+)$/); return match ? { lineYes: Number(match[1]), lineNo: Number(match[2]) } : null; };
// Yes (back) came at the Yes line or over; No (lay) is won only below the No line
const lineAmount = (bet, total) => {
  const lines = linesOf(bet.betFor);
  if (!lines || total === null || total === undefined) return null;
  return settleAmount(bet, bet.betType == "K" ? total >= lines.lineNo : total >= lines.lineYes);
};
const winWithOf = (name) => { const match = String(name || "").trim().match(/^Win with (\d+)$/i); return match ? Number(match[1]) : null; };
const marketOf = (item) => {
  const sid = Number(item.sid);
  if (NAME_OF_SID[sid] && String(item.nat).trim().toLowerCase() == NAME_OF_SID[sid].toLowerCase()) return "cards";
  if (sid >= 7 && sid <= 12 && winWithOf(item.nat)) return "winWith";
  return null;
};

function amountFor(bet, outcome) {
  const sid = Number(bet.sid);
  if (sid >= 1 && sid <= 4) return settleAmount(bet, outcome.winner == sid);
  const count = winWithOf(bet.playerName);
  if (sid >= 7 && sid <= 12 && count) return bet.betType == "L" ? settleAmount(bet, outcome.cards == count) : null;
  return null;
}

module.exports = {
  casinoType: "race20",
  eventId: 3036,
  resultNames: [],
  backOnly: false,

  parseFeed(feedData) {
    if (!feedData || !Array.isArray(feedData.t1) || !feedData.t1[0] || !Array.isArray(feedData.t2)) return null;
    const round = feedData.t1[0];
    if (!round.mid || round.mid == "0") return null;
    const dealt = parseCards(round.desc).length;
    const selections = feedData.t2.map((item) => {
      if (isLineItem(item)) {
        const prices = LINE_PRICES[Number(item.sid)];
        return {
          sid: item.sid,
          nat: LINE_NAMES[Number(item.sid)],
          back: lineRate(item.b1, prices.yes),
          lay: lineRate(item.l1, prices.no),
          lineYes: Number(item.b1) || 0,
          lineNo: Number(item.l1) || 0,
          open: OPEN_STATUS.includes(String(item.gstatus).toUpperCase()) && String(item.mid) == String(round.mid),
          market: LINE_NAMES[Number(item.sid)],
          blocked: false,
        };
      }
      const market = marketOf(item);
      return {
        sid: item.sid,
        nat: String(item.nat).trim(),
        back: Number(item.b1) || 0,
        lay: market == "cards" ? Number(item.l1) || 0 : 0,
        // "Win with N" only before the first card
        open: OPEN_STATUS.includes(String(item.gstatus).toUpperCase()) && String(item.mid) == String(round.mid) && (market != "winWith" || dealt == 0),
        market: market ? market : String(item.nat).trim(),
        blocked: !market,
      };
    });
    return { roundId: String(round.mid), selections };
  },

  betForOf(selection) {
    if (selection.lineYes !== undefined) return `total:${selection.lineYes || 0}:${selection.lineNo || 0}`;
    return selection.market;
  },

  // one suit always wins; the race can end with a card count nobody bet on
  allCanLose(market) {
    return market != "cards";
  },

  validateBet(bodyData, selection) {
    if (!selection || selection.blocked) return "This bet is not available";
    if (selection.market == "winWith" && bodyData.layBackType == "lay") return "This bet is not available";
    return null;
  },

  settle(bet) {
    // the older manual result screen saves only the win code on the bet (bet.result): enough for the four kings
    const result = bet.resultDetails || (bet.result !== undefined && bet.result !== null && String(bet.result) !== "" ? { win: bet.result } : null);
    if (!result) return null;
    // "Heart | Point : 72 | Cards : 10"
    const match = String(result.desc || "").trim().match(/^(Spade|Heart|Club|Diamond)\s*\|\s*Point\s*:\s*(\d+)\s*\|\s*Cards\s*:\s*(\d+)$/i);
    const winner = Number(result.win);
    const sid = Number(bet.sid);
    if (sid >= 1 && sid <= 4) {
      if (![1, 2, 3, 4].includes(winner)) return null;
      if (match && SUIT_SID[match[1].toUpperCase()] != winner) return null; // text and win code must agree
      return amountFor(bet, { winner });
    }
    if (!match) return null;
    if (LINE_NAMES[sid] && String(bet.playerName).trim() == LINE_NAMES[sid]) return lineAmount(bet, Number(sid == 5 ? match[2] : match[3]));
    return amountFor(bet, { winner, cards: Number(match[3]) });
  },

  showResult(resultData) {
    return resultData.desc ? String(resultData.desc) : String(resultData.win);
  },

  // independent: only the cards
  expect(bet, result) {
    const cards = parseCards(result.cards || result.card);
    const count = { SPADE: 0, HEART: 0, CLUB: 0, DIAMOND: 0 };
    let winner = null;
    for (const card of cards) {
      if (winner) return undefined; // cards after the finish: not a clean record
      count[SUIT_OF_CODE[card.suit]] += 1;
      if (count[SUIT_OF_CODE[card.suit]] == 5) winner = SUIT_SID[SUIT_OF_CODE[card.suit]];
    }
    if (!winner) return undefined;
    if (LINE_NAMES[Number(bet.sid)]) {
      const amount = lineAmount(bet, Number(bet.sid) == 5 ? cards.reduce((sum, card) => sum + card.low, 0) : cards.length);
      return amount === null ? undefined : amount;
    }
    const amount = amountFor(bet, { winner, cards: cards.length });
    return amount === null ? 0 : amount;
  },

  openFeedForTest(feedData) {
    const copy = JSON.parse(JSON.stringify(feedData));
    copy.t1[0].desc = "1,1,1,1,1";
    copy.t2 = copy.t2.filter((item) => marketOf(item) || isLineItem(item));
    copy.t2.forEach((item) => {
      item.gstatus = "ACTIVE"; item.mid = copy.t1[0].mid;
      if (isLineItem(item)) { item.b1 = Number(item.sid) == 5 ? "83" : "13"; item.l1 = Number(item.sid) == 5 ? "79" : "13"; return; }
      if (!(Number(item.b1) > 0)) item.b1 = "3.85"; if (marketOf(item) == "cards" && !(Number(item.l1) > 0)) item.l1 = "4.15";
    });
    return copy;
  },

  cases: (() => {
    const heart = { win: "2", cards: "4DD,6DD,6HH,7HH,JCC,9HH,8DD,2DD,10HH,9DD,1,1", desc: "Heart | Point : 72 | Cards : 10", newdesc: "K Heart#72#10", gtype: "race20" };
    const bet = (sid, playerName, betType, resultDetails = heart, betFor = sid <= 4 ? "cards" : "winWith") => ({ sid, playerName, betFor, betType, amount: 100, profit: betType == "L" ? 285 : 100, loss: betType == "L" ? -100 : -315, resultDetails });
    return [
      { name: "K of heart wins", bet: bet(2, "K of heart", "L"), want: 285 },
      { name: "K of spade loses", bet: bet(1, "K of spade", "L"), want: -100 },
      { name: "lay K of heart loses", bet: bet(2, "K of heart", "K"), want: -315 },
      { name: "lay K of club wins", bet: bet(3, "K of club", "K"), want: 100 },
      { name: "10 cards: Win with 7 loses", bet: bet(9, "Win with 7", "L"), want: -100 },
      { name: "7 cards: Win with 7 wins (the older code paid this as a loss)", bet: bet(9, "Win with 7", "L", { win: "1", cards: "2HH,3HH,4DD,5HH,6CC,7HH,8HH", desc: "Spade | Point : 35 | Cards : 7", gtype: "race20" }), want: 285 },
      { name: "text and win code disagree: stake back", bet: bet(2, "K of heart", "L", { ...heart, win: "3" }), want: 0 },
      { name: "only the win code (older manual result): main bet settles", bet: bet(2, "K of heart", "L", { win: "2", gtype: "race20" }), want: 285 },
      // heart: 72 points, 10 cards
      { name: "Total points Yes 70: 72 wins 100", bet: { ...bet(5, "Total points", "L", heart, "total:70:66"), profit: 100 }, want: 100 },
      { name: "Total points Yes 83: 72 loses", bet: { ...bet(5, "Total points", "L", heart, "total:83:79"), profit: 100 }, want: -100 },
      { name: "Total points No 79: 72 wins the stake", bet: { ...bet(5, "Total points", "K", heart, "total:83:79"), profit: 100, loss: -100 }, want: 100 },
      { name: "Total card Yes 13: 10 cards loses", bet: { ...bet(6, "Total card", "L", heart, "total:13:13"), profit: 90 }, want: -100 },
      { name: "Total card No 13: 10 cards wins the stake", bet: { ...bet(6, "Total card", "K", heart, "total:13:13"), profit: 100, loss: -105 }, want: 100 },
      { name: "Total card No 10: 10 cards (the line itself) loses 105", bet: { ...bet(6, "Total card", "K", heart, "total:10:10"), profit: 100, loss: -105 }, want: -105 },
      { name: "Total with an old betFor: stake back", bet: bet(5, "Total points", "L", heart, "Total points"), want: 0 },
    ];
  })(),

  payload: { roundId: "130261124014505", sid: "2", rate: "3.85", amount: 100, casinoType: "race20", eventId: "3036", betFor: "cards", isLay: false },
  notes: [
    "K of spade / heart / club / diamond (sid 1-4): betFor = cards, rate = b1 (isLay false) or l1 (isLay true)",
    "Win with 5 / 6 / 7 / 15 / 16 / 17 (sid 7-12): betFor = winWith, rate = b1, back only, only before the first card; it wins when the race ends with exactly that many cards",
    "Total points (sid 5): Yes = back at rate 2 (price 100), No = lay (isLay true) at rate 2 (price 100); Total card (sid 6): Yes = back at 1.9 (price 90), No = lay at 2.05 (price 105); betFor 'total:<b1>:<l1>' (e.g. total:83:79)",
    "suit letters in this feed: HH = spade, CC = club (black), DD = heart, SS = diamond (red)",
  ],
};

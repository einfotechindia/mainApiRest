// Race 20 (race20, eventId 3036) — cards (A … Q) are dealt one by one; the suit that gets its 5th card first wins
// ("K of spade" … = the king of that suit reaches the finish).
//   feed   : { t1: [{ mid, autotime, desc: "4DD,6DD,1,…" }], t2: [{ mid, sid, nat, b1, l1, gstatus: "ACTIVE" | "SUSPENDED", min, max }] }
//              sid 1 K of spade, 2 K of heart, 3 K of club, 4 K of diamond   (back and lay)
//              sid 5 Total points, 6 Total card                              (line markets: b1 / l1 are the LINE)
//              sid 7 … 12 "Win with 5 / 6 / 7 / 15 / 16 / 17"                (back only: the race ends with exactly that many cards)
//   result : { win: "1" spade | "2" heart | "3" club | "4" diamond, cards: "4DD,6DD,…,1,1", desc: "Heart | Point : 72 | Cards : 10", newdesc: "K Heart#72#10" }
//   Suits in this (older t1 / t2) feed: HH = spade, CC = club (black) | DD = heart, SS = diamond (red).
// The older code settled every selection by "sid == win", so "Win with N" was never paid.
// Total points / Total card are NOT offered: they are line bets (the rate is the line, not a price); the common bet flow
// would treat the line as decimal odds (and the older code settled a lay on them as a win every time).
const { parseCards, settleAmount } = require("./_helpers");

const SUIT_SID = { SPADE: 1, HEART: 2, CLUB: 3, DIAMOND: 4 };
const SUIT_OF_CODE = { HH: "SPADE", DD: "HEART", CC: "CLUB", SS: "DIAMOND" };
const NAME_OF_SID = { 1: "K of spade", 2: "K of heart", 3: "K of club", 4: "K of diamond" };
const OPEN_STATUS = ["ACTIVE", "OPEN", "1"];
// "Win with 15" -> 15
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
    const amount = amountFor(bet, { winner, cards: cards.length });
    return amount === null ? 0 : amount;
  },

  openFeedForTest(feedData) {
    const copy = JSON.parse(JSON.stringify(feedData));
    copy.t1[0].desc = "1,1,1,1,1";
    copy.t2 = copy.t2.filter((item) => marketOf(item));
    copy.t2.forEach((item) => { item.gstatus = "ACTIVE"; item.mid = copy.t1[0].mid; if (!(Number(item.b1) > 0)) item.b1 = "3.85"; if (marketOf(item) == "cards" && !(Number(item.l1) > 0)) item.l1 = "4.15"; });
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
      { name: "Total points (not offered): stake back", bet: bet(5, "Total points", "L", heart, "Total points"), want: 0 },
      { name: "lay Total card (not offered): stake back", bet: bet(6, "Total card", "K", heart, "Total card"), want: 0 },
    ];
  })(),

  payload: { roundId: "130261124014505", sid: "2", rate: "3.85", amount: 100, casinoType: "race20", eventId: "3036", betFor: "cards", isLay: false },
  notes: [
    "K of spade / heart / club / diamond (sid 1-4): betFor = cards, rate = b1 (isLay false) or l1 (isLay true)",
    "Win with 5 / 6 / 7 / 15 / 16 / 17 (sid 7-12): betFor = winWith, rate = b1, back only, only before the first card; it wins when the race ends with exactly that many cards",
    "Total points / Total card (sid 5, 6) are NOT available (the API answers 'This bet is not available'): they are line bets and need their own handling",
    "suit letters in this feed: HH = spade, CC = club (black), DD = heart, SS = diamond (red)",
  ],
};

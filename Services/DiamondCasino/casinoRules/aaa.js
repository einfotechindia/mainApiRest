// Amar Akbar Anthony (aaa, eventId 3056) — one card is drawn.
//   feed   : { t1: [{ mid, autotime, C1 }], t2: [{ mid, sid, nat, b1, l1, gtype, gstatus: "ACTIVE" | "SUSPENDED", min, max }] }
//              sid 1 Amar (A-6), 2 Akbar (7-10), 3 Anthony (J, Q, K)     back and lay
//              sid 4 Even, 5 Odd | 6 Red, 7 Black | 8 … 20 Card A … Card K | 21 Under 7, 22 Over 7     back only
//   result : { win: "1" | "2" | "3", cards: "ASS", desc: "Amar | Red | Odd | Under 7 | Card A", newdesc: "Amar#Odd#Red#Under 7#A", gtype: "aaa" }
//   Suits in this (older t1 / t2) feed: HH = spade, CC = club (black) | DD = heart, SS = diamond (red).
// Card 7 (provider rules page): Under 7 and Over 7 both lose HALF the stake. The older code made them lose all of it.
// Everything is settled from the rank and colour in the result text; the name and the win code must agree with the rank.
const { parseCards, settleAmount, stakeOf } = require("./_helpers");

const RED_SUITS = ["DD", "SS"];
const RANK_OF_TEXT = { A: 1, 1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7, 8: 8, 9: 9, 10: 10, J: 11, Q: 12, K: 13 };
const OPEN_STATUS = ["ACTIVE", "OPEN", "1"];
const mainOfRank = (rank) => (rank <= 6 ? 1 : rank <= 10 ? 2 : 3);
const MAIN_OF_NAME = { AMAR: 1, AKBAR: 2, ANTHONY: 3 };

const marketOfSid = (sid) => {
  if (sid >= 1 && sid <= 3) return "aaa";
  if (sid == 4 || sid == 5) return "oddEven";
  if (sid == 6 || sid == 7) return "color";
  if (sid >= 8 && sid <= 20) return "cards";
  if (sid == 21 || sid == 22) return "underOver";
  return null;
};

// newdesc "Amar#Odd#Red#Under 7#A" -> { rank: 1..13, red }; null when a part is missing or the parts contradict each other
function readResult(resultDetails) {
  if (!resultDetails) return null;
  const parts = String(resultDetails.newdesc || "").split("#").map((part) => part.trim().toUpperCase());
  if (parts.length != 5) return null;
  const rank = RANK_OF_TEXT[parts[4]];
  if (!rank || !["RED", "BLACK"].includes(parts[2]) || !["ODD", "EVEN"].includes(parts[1])) return null;
  if (MAIN_OF_NAME[parts[0]] != mainOfRank(rank) || String(resultDetails.win) != String(mainOfRank(rank))) return null;
  if ((parts[1] == "ODD") != (rank % 2 == 1)) return null;
  return { rank, red: parts[2] == "RED" };
}

function amountFor(bet, outcome) {
  const sid = Number(bet.sid);
  const rank = outcome.rank;
  if (sid >= 1 && sid <= 3) return settleAmount(bet, mainOfRank(rank) == sid);
  if (bet.betType != "L") return null; // the side bets are back only
  if (sid == 4) return settleAmount(bet, rank % 2 == 0);
  if (sid == 5) return settleAmount(bet, rank % 2 == 1);
  if (sid == 6) return settleAmount(bet, outcome.red);
  if (sid == 7) return settleAmount(bet, !outcome.red);
  if (sid >= 8 && sid <= 20) return settleAmount(bet, rank == sid - 7);
  if (sid == 21 || sid == 22) {
    if (rank == 7) return -stakeOf(bet) / 2;
    return settleAmount(bet, sid == 21 ? rank < 7 : rank > 7);
  }
  return null;
}

module.exports = {
  casinoType: "aaa",
  eventId: 3056,
  resultNames: [],
  backOnly: false,

  parseFeed(feedData) {
    if (!feedData || !Array.isArray(feedData.t1) || !feedData.t1[0] || !Array.isArray(feedData.t2)) return null;
    const round = feedData.t1[0];
    if (!round.mid || round.mid == "0") return null;
    const cardShown = parseCards(round.C1).length > 0;
    return {
      roundId: String(round.mid),
      selections: feedData.t2.map((item) => {
        const sid = Number(item.sid);
        const market = marketOfSid(sid);
        return {
          sid: item.sid,
          nat: String(item.nat).trim(),
          back: Number(item.b1) || 0,
          lay: market == "aaa" ? Number(item.l1) || 0 : 0,
          open: OPEN_STATUS.includes(String(item.gstatus).toUpperCase()) && !cardShown && String(item.mid) == String(round.mid),
          market: market ? market : String(item.nat),
        };
      }),
    };
  },

  betForOf(selection) {
    return selection.market;
  },

  // a 7: Under and Over both lose (half)
  allCanLose(market) {
    return market == "underOver";
  },

  validateBet(bodyData, selection) {
    const market = marketOfSid(Number(selection.sid));
    if (!market) return "This bet is not available";
    if (market != "aaa" && bodyData.layBackType == "lay") return "This bet is not available";
    return null;
  },

  settle(bet) {
    const outcome = readResult(bet.resultDetails);
    if (!outcome) {
      // the older manual result screen saves only the win code (bet.result): enough for Amar / Akbar / Anthony
      const sid = Number(bet.sid);
      const win = Number(bet.resultDetails ? bet.resultDetails.win : bet.result);
      if (!bet.resultDetails && sid >= 1 && sid <= 3 && [1, 2, 3].includes(win)) return settleAmount(bet, sid == win);
      return null;
    }
    return amountFor(bet, outcome);
  },

  showResult(resultData) {
    const parts = String(resultData.newdesc || "").split("#").map((part) => part.trim());
    if (parts.length == 5 && parts[0]) return `${parts[0]} | ${parts[2]} | Card ${parts[4]}`;
    return { 1: "Amar", 2: "Akbar", 3: "Anthony" }[String(resultData.win)] || String(resultData.win);
  },

  // independent: only the card
  expect(bet, result) {
    const cards = parseCards(result.cards || result.card);
    if (cards.length != 1) return undefined;
    const amount = amountFor(bet, { rank: cards[0].low, red: RED_SUITS.includes(cards[0].suit) });
    return amount === null ? 0 : amount;
  },

  openFeedForTest(feedData) {
    const copy = JSON.parse(JSON.stringify(feedData));
    copy.t1[0].C1 = "1";
    copy.t2.forEach((item) => { item.gstatus = "ACTIVE"; item.mid = copy.t1[0].mid; if (!(Number(item.b1) > 0)) item.b1 = "2"; });
    return copy;
  },

  cases: (() => {
    const seven = { win: "2", cards: "7DD", desc: "Akbar | Red | Odd | Tie | Card 7", newdesc: "Akbar#Odd#Red#Tie#7", gtype: "aaa" };
    const ace = { win: "1", cards: "ASS", desc: "Amar | Red | Odd | Under 7 | Card A", newdesc: "Amar#Odd#Red#Under 7#A", gtype: "aaa" };
    const bet = (sid, playerName, betType, resultDetails, profit = 100) => ({ sid, playerName, betFor: marketOfSid(sid), betType, amount: 100, profit: betType == "L" ? profit : 100, loss: betType == "L" ? -100 : -profit, resultDetails });
    return [
      { name: "Ace: Amar wins", bet: bet(1, "Amar", "L", ace, 112), want: 112 },
      { name: "Ace: lay Amar loses", bet: bet(1, "Amar", "K", ace, 122), want: -122 },
      { name: "Ace: Under 7 wins", bet: bet(21, "Under 7", "L", ace), want: 100 },
      { name: "Ace: Card A wins, Red wins, Odd wins", bet: bet(8, "Card A", "L", ace, 1100), want: 1100 },
      { name: "7: Under 7 loses half (the older code took the whole stake)", bet: bet(21, "Under 7", "L", seven), want: -50 },
      { name: "7: Over 7 loses half", bet: bet(22, "Over 7", "L", seven), want: -50 },
      { name: "7: Akbar wins", bet: bet(2, "Akbar", "L", seven, 215), want: 215 },
      { name: "7: Card 7 wins", bet: bet(14, "Card 7", "L", seven, 1100), want: 1100 },
      { name: "name and rank disagree: stake back", bet: bet(1, "Amar", "L", { ...ace, newdesc: "Akbar#Odd#Red#Under 7#A" }), want: 0 },
      { name: "older manual result (only bet.result): main bet settles", bet: { sid: 3, playerName: "Anthony", betFor: "aaa", betType: "L", amount: 100, profit: 315, loss: -100, result: "3" }, want: 315 },
      { name: "nothing at all: stake back", bet: { sid: 5, playerName: "Odd", betFor: "oddEven", betType: "L", amount: 100, profit: 83, loss: -100 }, want: 0 },
    ];
  })(),

  payload: { roundId: "121261124014512", sid: "1", rate: "2.12", amount: 100, casinoType: "aaa", eventId: "3056", betFor: "aaa", isLay: false },
  notes: [
    "feed: t1[0].mid = roundId, t2[] = selections (rate = b1, lay rate = l1, open when gstatus == \"ACTIVE\")",
    "betFor by sid: 1-3 aaa (Amar / Akbar / Anthony, back and lay) | 4-5 oddEven | 6-7 color | 8-20 cards (Card A … Card K) | 21-22 underOver — all of these back only",
    "Amar = A-6, Akbar = 7-10, Anthony = J, Q, K. Card 7: Under 7 and Over 7 both lose half of the amount",
    "suit letters in this feed: HH = spade, CC = club (black), DD = heart, SS = diamond (red)",
  ],
};

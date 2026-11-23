// Lucky 7 - C (lucky7eu2, eventId 3062) — one card is drawn.
//   feed   : { mid, card, sub[] = { sid, nat, b, l (always 0), gstatus: "OPEN" | "SUSPENDED", subtype: "lucky7eu2" } }
//   result : { rid, win: "1" low | "2" high | "0" seven, card: "9DD", winnat: "High Card", ename: "Lucky 7 - C",
//              rdesc: "High Card#Odd#Red#9#8 9 10" }
//   On a 7  : rdesc "Tie#Odd#Black#7#"  -> Low / High lose HALF the stake, no Line wins, Odd / colour / Card 7 settle normally.
//   Suits in this (newer "sub") feed are the usual ones: SS = spade, CC = club (black)  |  HH = heart, DD = diamond (red).
//   (This is different from the older lucky7 feed, where HH is black and SS is red.)
const { parseCards, settleAmount, stakeOf, rdescParts } = require("./_helpers");

const RED_SUITS = ["HH", "DD"]; // verified on real results: 9DD / KHH / JHH = Red, 3SS / 7SS / 10SS / 7CC = Black
const RANK_OF_TEXT = { A: 1, 1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7, 8: 8, 9: 9, 10: 10, J: 11, Q: 12, K: 13 };
const LINE_OF_TEXT = { "1 2 3": 1, "4 5 6": 2, "8 9 10": 3, "J Q K": 4 };
const lineOfRank = (rank) => (rank <= 3 ? 1 : rank <= 6 ? 2 : rank == 7 ? 0 : rank <= 10 ? 3 : 4);

const marketOfSid = (sid) => {
  if (sid == 1 || sid == 2) return "lowHigh";
  if (sid == 3 || sid == 4) return "oddEven";
  if (sid == 5 || sid == 6) return "color";
  if (sid >= 7 && sid <= 19) return "cards";
  if (sid >= 20 && sid <= 23) return "line";
  return null;
};

// rdesc -> { winner: "LOW" | "HIGH" | "TIE", oddEven, color, rank: 1..13, line: 0..4 }
// null when any part is missing / unknown / contradicts another part (then the stake is returned).
function readResult(resultDetails) {
  const tokens = rdescParts(resultDetails).map((token) => token.toUpperCase());
  if (tokens.length < 4) return null;
  const winner = { "LOW CARD": "LOW", "HIGH CARD": "HIGH", TIE: "TIE" }[tokens[0]];
  const oddEven = tokens[1] == "EVEN" || tokens[1] == "ODD" ? tokens[1] : null;
  const color = tokens[2] == "RED" || tokens[2] == "BLACK" ? tokens[2] : null;
  const rank = RANK_OF_TEXT[tokens[3]];
  const lineText = tokens[4] === undefined ? "" : tokens[4];
  const line = lineText == "" ? 0 : LINE_OF_TEXT[lineText];
  if (!winner || !oddEven || !color || !rank || line === undefined) return null;

  // the parts must agree with each other
  if (winner != (rank < 7 ? "LOW" : rank > 7 ? "HIGH" : "TIE")) return null;
  if (oddEven != (rank % 2 == 0 ? "EVEN" : "ODD")) return null;
  if (line != lineOfRank(rank)) return null;
  return { winner, oddEven, color, rank, line };
}

function amountFor(bet, outcome) {
  const sid = Number(bet.sid);
  if (sid == 1 || sid == 2) {
    if (outcome.winner == "TIE") return settleAmount(bet, false, { lose: -stakeOf(bet) / 2 });
    return settleAmount(bet, outcome.winner == (sid == 1 ? "LOW" : "HIGH"));
  }
  if (sid == 3) return settleAmount(bet, outcome.oddEven == "EVEN");
  if (sid == 4) return settleAmount(bet, outcome.oddEven == "ODD");
  if (sid == 5) return settleAmount(bet, outcome.color == "RED");
  if (sid == 6) return settleAmount(bet, outcome.color == "BLACK");
  if (sid >= 7 && sid <= 19) return settleAmount(bet, outcome.rank == sid - 6);
  if (sid >= 20 && sid <= 23) return settleAmount(bet, outcome.line == sid - 19);
  return null;
}

module.exports = {
  casinoType: "lucky7eu2",
  eventId: 3062,
  resultNames: ["Lucky 7 - C"],
  backOnly: true,

  parseFeed(feedData) {
    if (!feedData || !feedData.mid || !Array.isArray(feedData.sub)) return null;
    const cardShown = parseCards(feedData.card).length > 0; // card already on the table -> nothing can be open
    return {
      roundId: String(feedData.mid),
      selections: feedData.sub.map((item) => {
        const market = marketOfSid(Number(item.sid));
        return {
          sid: item.sid,
          nat: item.nat,
          back: Number(item.b) || 0,
          lay: 0,
          open: item.gstatus == "OPEN" && !cardShown,
          market: market ? market : String(item.nat),
        };
      }),
    };
  },

  betForOf(selection) {
    return selection.market;
  },

  // 7: Low and High both lose (half), no Line wins
  allCanLose(market) {
    return market != "oddEven" && market != "color" && market != "cards";
  },

  validateBet(bodyData, selection) {
    return marketOfSid(Number(selection.sid)) ? null : "This bet is not available";
  },

  settle(bet) {
    const outcome = readResult(bet.resultDetails);
    if (!outcome) return null;
    return amountFor(bet, outcome);
  },

  showResult(resultData) {
    const tokens = rdescParts(resultData);
    if (tokens.length >= 4 && tokens[0]) return `${tokens[0]} | ${tokens[1]} | ${tokens[2]} | Card ${tokens[3]}`;
    return resultData.winnat ? String(resultData.winnat) : String(resultData.win);
  },

  // independent: only the card is used
  expect(bet, result) {
    const cards = parseCards(result.card || result.cards);
    if (cards.length != 1) return undefined;
    const rank = cards[0].low;
    return amountFor(bet, {
      winner: rank < 7 ? "LOW" : rank > 7 ? "HIGH" : "TIE",
      oddEven: rank % 2 == 0 ? "EVEN" : "ODD",
      color: RED_SUITS.includes(cards[0].suit) ? "RED" : "BLACK",
      rank,
      line: lineOfRank(rank),
    });
  },

  openFeedForTest(feedData) {
    const copy = JSON.parse(JSON.stringify(feedData));
    copy.card = "1";
    copy.sub.forEach((item) => { item.gstatus = "OPEN"; if (!(item.b > 0)) item.b = 2; });
    return copy;
  },

  cases: [
    { name: "7: Low loses half", bet: { sid: 1, playerName: "Low Card", betType: "L", amount: 100, profit: 100, loss: -100, resultDetails: { win: "0", card: "7CC", rdesc: "Tie#Odd#Black#7#" } }, want: -50 },
    { name: "7: High loses half", bet: { sid: 2, playerName: "High Card", betType: "L", amount: 100, profit: 100, loss: -100, resultDetails: { win: "0", card: "7CC", rdesc: "Tie#Odd#Black#7#" } }, want: -50 },
    { name: "7: Odd wins", bet: { sid: 4, playerName: "Odd", betType: "L", amount: 100, profit: 79, loss: -100, resultDetails: { win: "0", card: "7CC", rdesc: "Tie#Odd#Black#7#" } }, want: 79 },
    { name: "7: Black wins", bet: { sid: 6, playerName: "Black", betType: "L", amount: 100, profit: 95, loss: -100, resultDetails: { win: "0", card: "7CC", rdesc: "Tie#Odd#Black#7#" } }, want: 95 },
    { name: "7: Card 7 wins", bet: { sid: 13, playerName: "Card 7", betType: "L", amount: 100, profit: 1100, loss: -100, resultDetails: { win: "0", card: "7CC", rdesc: "Tie#Odd#Black#7#" } }, want: 1100 },
    { name: "7: every Line loses", bet: { sid: 21, playerName: "Line 2", betType: "L", amount: 100, profit: 300, loss: -100, resultDetails: { win: "0", card: "7CC", rdesc: "Tie#Odd#Black#7#" } }, want: -100 },
    { name: "Ace: Card 1 wins (stored as Card A)", bet: { sid: 7, playerName: "Card A", betType: "L", amount: 100, profit: 1100, loss: -100, resultDetails: { win: "1", card: "ADD", rdesc: "Low Card#Odd#Red#A#1 2 3" } }, want: 1100 },
    { name: "King: Line 4 wins", bet: { sid: 23, playerName: "Line 4", betType: "L", amount: 100, profit: 300, loss: -100, resultDetails: { win: "2", card: "KHH", rdesc: "High Card#Odd#Red#K#J Q K" } }, want: 300 },
    { name: "result text contradicts itself: stake back", bet: { sid: 2, playerName: "High Card", betType: "L", amount: 100, profit: 100, loss: -100, resultDetails: { win: "2", card: "3SS", rdesc: "High Card#Odd#Black#3#1 2 3" } }, want: 0 },
    { name: "no result details: stake back", bet: { sid: 1, playerName: "Low Card", betType: "L", amount: 100, profit: 100, loss: -100, result: "1" }, want: 0 },
  ],

  payload: { roundId: "134261123210144", sid: "1", rate: "2", amount: 100, casinoType: "lucky7eu2", eventId: "3062", betFor: "lowHigh", isLay: false },
  notes: [
    "feed: data.mid = roundId, data.sub[] = selections (rate = sub[].b, open when gstatus == \"OPEN\")",
    "betFor by sid: 1-2 lowHigh | 3-4 oddEven | 5-6 color | 7-19 cards (Card 1 = Ace … Card K) | 20-23 line (Line 1 = A 2 3, Line 2 = 4 5 6, Line 3 = 8 9 10, Line 4 = J Q K)",
    "the feed's subtype is \"lucky7eu2\" for every selection, so it cannot be used as betFor — use the values above",
    "back only (no lay); rate is a decimal rate (2 = even money, 12 = 11x profit)",
    "card 7: Low Card and High Card lose half the stake; no Line wins; Odd, the colour and Card 7 settle normally",
    "suit letters in this feed are the usual ones: SS = spade, CC = club (black), HH = heart, DD = diamond (red) — not the same as lucky7",
  ],
};

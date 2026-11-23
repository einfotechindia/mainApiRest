// Lucky 6 (lucky5, eventId 3081) — one card is drawn from A … J (8 decks, no Q / K).
//   feed   : { mid, card, sub[] = { sid, nat, b, l (always 0), gstatus: "OPEN" | "SUSPENDED", subtype: "lucky5" } }
//   result : { rid, win: "1" low | "2" high | "0" six, card: "8SS", winnat: "High Card", ename: "Lucky 6", rdesc: "High Card#Even#Black#8" }
//   On a 6  : rdesc "Tie#Even#Red#6" -> Low / High lose HALF the stake (provider rules page); Even, the colour and Card 6 settle normally.
//   Suits (newer "sub" feed): SS = spade, CC = club (black) | HH = heart, DD = diamond (red).
// The older code compared the bet's name with the result text and so never paid "Card N" (the text says "8", not "Card 8").
const { parseCards, settleAmount, stakeOf, rdescParts } = require("./_helpers");

const RED_SUITS = ["HH", "DD"];
const RANK_OF_TEXT = { A: 1, 1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7, 8: 8, 9: 9, 10: 10, J: 11 };

const marketOfSid = (sid) => {
  if (sid == 1 || sid == 2) return "lowHigh";
  if (sid == 3 || sid == 4) return "oddEven";
  if (sid == 5 || sid == 6) return "color";
  if (sid >= 7 && sid <= 17) return "cards";
  return null;
};

// rdesc -> { winner: "LOW" | "HIGH" | "TIE", oddEven, color, rank: 1..11 }; null when a part is missing or contradicts another
function readResult(resultDetails) {
  const tokens = rdescParts(resultDetails).map((token) => token.toUpperCase());
  if (tokens.length < 4) return null;
  const winner = { "LOW CARD": "LOW", "HIGH CARD": "HIGH", TIE: "TIE" }[tokens[0]];
  const oddEven = tokens[1] == "EVEN" || tokens[1] == "ODD" ? tokens[1] : null;
  const color = tokens[2] == "RED" || tokens[2] == "BLACK" ? tokens[2] : null;
  const rank = RANK_OF_TEXT[tokens[3]];
  if (!winner || !oddEven || !color || !rank) return null;
  if (winner != (rank < 6 ? "LOW" : rank > 6 ? "HIGH" : "TIE")) return null;
  if (oddEven != (rank % 2 == 0 ? "EVEN" : "ODD")) return null;
  return { winner, oddEven, color, rank };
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
  if (sid >= 7 && sid <= 17) return settleAmount(bet, outcome.rank == sid - 6);
  return null;
}

module.exports = {
  casinoType: "lucky5",
  eventId: 3081,
  resultNames: ["Lucky 6"],
  backOnly: true,

  parseFeed(feedData) {
    if (!feedData || !feedData.mid || !Array.isArray(feedData.sub)) return null;
    const cardShown = parseCards(feedData.card).length > 0; // card already on the table -> nothing can be open
    return {
      roundId: String(feedData.mid),
      selections: feedData.sub.map((item) => {
        const market = marketOfSid(Number(item.sid));
        return { sid: item.sid, nat: item.nat, back: Number(item.b) || 0, lay: 0, open: item.gstatus == "OPEN" && !cardShown, market: market ? market : String(item.nat) };
      }),
    };
  },

  betForOf(selection) {
    return selection.market;
  },

  // 6: Low and High both lose (half)
  allCanLose(market) {
    return market == "lowHigh";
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
    if (cards.length != 1 || cards[0].low > 11) return undefined;
    const rank = cards[0].low;
    return amountFor(bet, {
      winner: rank < 6 ? "LOW" : rank > 6 ? "HIGH" : "TIE",
      oddEven: rank % 2 == 0 ? "EVEN" : "ODD",
      color: RED_SUITS.includes(cards[0].suit) ? "RED" : "BLACK",
      rank,
    });
  },

  openFeedForTest(feedData) {
    const copy = JSON.parse(JSON.stringify(feedData));
    copy.card = "1";
    copy.sub.forEach((item) => { item.gstatus = "OPEN"; if (!(item.b > 0)) item.b = 2; });
    return copy;
  },

  cases: [
    { name: "8: Card 8 wins (the older code paid this as a loss)", bet: { sid: 14, playerName: "Card 8", betType: "L", amount: 100, profit: 900, loss: -100, resultDetails: { win: "2", card: "8SS", rdesc: "High Card#Even#Black#8" } }, want: 900 },
    { name: "8: Card 9 loses", bet: { sid: 15, playerName: "Card 9", betType: "L", amount: 100, profit: 900, loss: -100, resultDetails: { win: "2", card: "8SS", rdesc: "High Card#Even#Black#8" } }, want: -100 },
    { name: "8: High Card wins", bet: { sid: 2, playerName: "High Card", betType: "L", amount: 100, profit: 100, loss: -100, resultDetails: { win: "2", card: "8SS", rdesc: "High Card#Even#Black#8" } }, want: 100 },
    { name: "6: Low loses half", bet: { sid: 1, playerName: "Low Card", betType: "L", amount: 100, profit: 100, loss: -100, resultDetails: { win: "0", card: "6DD", rdesc: "Tie#Even#Red#6" } }, want: -50 },
    { name: "6: High loses half", bet: { sid: 2, playerName: "High Card", betType: "L", amount: 100, profit: 100, loss: -100, resultDetails: { win: "0", card: "6DD", rdesc: "Tie#Even#Red#6" } }, want: -50 },
    { name: "6: Even wins", bet: { sid: 3, playerName: "Even", betType: "L", amount: 100, profit: 110, loss: -100, resultDetails: { win: "0", card: "6DD", rdesc: "Tie#Even#Red#6" } }, want: 110 },
    { name: "6: Card 6 wins", bet: { sid: 12, playerName: "Card 6", betType: "L", amount: 100, profit: 900, loss: -100, resultDetails: { win: "0", card: "6DD", rdesc: "Tie#Even#Red#6" } }, want: 900 },
    { name: "Ace: Card 1 wins (stored as Card A)", bet: { sid: 7, playerName: "Card A", betType: "L", amount: 100, profit: 900, loss: -100, resultDetails: { win: "1", card: "ADD", rdesc: "Low Card#Odd#Red#A" } }, want: 900 },
    { name: "Jack: Card J wins, Odd wins", bet: { sid: 17, playerName: "Card J", betType: "L", amount: 100, profit: 900, loss: -100, resultDetails: { win: "2", card: "JSS", rdesc: "High Card#Odd#Black#J" } }, want: 900 },
    { name: "result text contradicts itself: stake back", bet: { sid: 2, playerName: "High Card", betType: "L", amount: 100, profit: 100, loss: -100, resultDetails: { win: "2", card: "3SS", rdesc: "High Card#Odd#Black#3" } }, want: 0 },
    { name: "no result details: stake back", bet: { sid: 1, playerName: "Low Card", betType: "L", amount: 100, profit: 100, loss: -100, result: "1" }, want: 0 },
  ],

  payload: { roundId: "191261124001557", sid: "5", rate: "1.95", amount: 100, casinoType: "lucky5", eventId: "3081", betFor: "color", isLay: false },
  notes: [
    "feed: data.mid = roundId, data.sub[] = selections (rate = sub[].b, open when gstatus == \"OPEN\")",
    "betFor by sid: 1-2 lowHigh | 3-4 oddEven | 5-6 color | 7-17 cards (Card 1 = Ace … Card J)",
    "back only (no lay); rate is a decimal rate",
    "card 6: Low Card and High Card lose half the stake; Even, the colour and Card 6 settle normally",
    "suit letters: SS = spade, CC = club (black), HH = heart, DD = diamond (red)",
  ],
};

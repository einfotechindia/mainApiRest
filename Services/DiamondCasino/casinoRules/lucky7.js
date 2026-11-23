// Lucky 7 (lucky7, eventId 3058) — one card is drawn.
//   feed   : t1[0] = { mid, autotime, C1 }, t2[] = { sid, nat, rate, gstatus: "1" open | "0" closed }   (no lay)
//   result : { win: "1" low | "2" high | "0" seven, cards: "9CC", gtype: "lucky7",
//              desc: "High Card || Black || Odd || Card 9 || 8 9 10", newdesc: "High Card#Odd#Black#9#8 9 10" }
//   On a 7  : newdesc "Tie#Odd#Red#7#"  -> Low / High lose HALF the stake, no Line wins, Odd / colour / Card 7 settle normally.
//   Suits in this (older t1/t2) feed: HH = spade, CC = club (black)  |  DD = heart, SS = diamond (red).
const { parseCards, settleAmount, stakeOf } = require("./_helpers");

const RED_SUITS = ["DD", "SS"]; // verified on real results: 2DD / 9SS / 7SS = Red, 3HH / 9CC = Black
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

// Provider text -> { winner: "LOW" | "HIGH" | "TIE", oddEven: "EVEN" | "ODD", color: "RED" | "BLACK", rank: 1..13, line: 0..4 }
// null when any part is missing / unknown / contradicts another part (then the stake is returned).
function readResult(resultDetails) {
  if (!resultDetails) return null;
  let tokens = [];
  if (resultDetails.newdesc) tokens = String(resultDetails.newdesc).split("#");
  else if (resultDetails.desc && String(resultDetails.desc).includes("||")) tokens = String(resultDetails.desc).split("||");
  tokens = tokens.map((token) => token.trim().toUpperCase());
  if (tokens.length < 4) return null;

  const winner = { "LOW CARD": "LOW", "HIGH CARD": "HIGH", TIE: "TIE" }[tokens[0]];
  // odd/even and colour are found by value (their order differs between desc and newdesc)
  const oddEven = tokens.slice(1, 3).find((token) => token == "EVEN" || token == "ODD");
  const color = tokens.slice(1, 3).find((token) => token == "RED" || token == "BLACK");
  const rank = RANK_OF_TEXT[tokens[3].replace(/^CARD\s*/, "")];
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
  casinoType: "lucky7",
  eventId: 3058,
  resultNames: [], // the result carries gtype "lucky7"
  backOnly: true,

  parseFeed(feedData) {
    if (!feedData || !Array.isArray(feedData.t1) || !feedData.t1[0] || !Array.isArray(feedData.t2)) return null;
    const round = feedData.t1[0];
    if (!round.mid || round.mid == "0") return null;
    const cardShown = parseCards(round.C1).length > 0; // card already on the table -> nothing can be open
    return {
      roundId: String(round.mid),
      selections: feedData.t2.map((item) => {
        const market = marketOfSid(Number(item.sid));
        return {
          sid: item.sid,
          nat: item.nat,
          back: Number(item.rate) || 0,
          lay: 0,
          open: String(item.gstatus) == "1" && !cardShown && String(item.mid) == String(round.mid),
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
    const tokens = String(resultData.newdesc || "").split("#").map((token) => token.trim());
    if (tokens.length >= 4 && tokens[0]) return `${tokens[0]} | ${tokens[1]} | ${tokens[2]} | Card ${tokens[3]}`;
    return resultData.desc ? String(resultData.desc) : String(resultData.win);
  },

  // independent: only the card is used
  expect(bet, result) {
    const cards = parseCards(result.cards || result.card);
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
    copy.t1[0].C1 = "1";
    copy.t2.forEach((item) => { item.gstatus = "1"; item.mid = copy.t1[0].mid; if (!(Number(item.rate) > 0)) item.rate = "2"; });
    return copy;
  },

  cases: [
    { name: "7: Low loses half", bet: { sid: 1, playerName: "LOW Card", betType: "L", amount: 100, profit: 100, loss: -100, resultDetails: { win: "0", cards: "7SS", desc: "Tie || Red || Odd || Card 7 || ", newdesc: "Tie#Odd#Red#7#" } }, want: -50 },
    { name: "7: High loses half", bet: { sid: 2, playerName: "HIGH Card", betType: "L", amount: 100, profit: 100, loss: -100, resultDetails: { win: "0", cards: "7SS", desc: "Tie || Red || Odd || Card 7 || ", newdesc: "Tie#Odd#Red#7#" } }, want: -50 },
    { name: "7: Odd wins", bet: { sid: 4, playerName: "Odd", betType: "L", amount: 100, profit: 79, loss: -100, resultDetails: { win: "0", cards: "7SS", newdesc: "Tie#Odd#Red#7#" } }, want: 79 },
    { name: "7: Card 7 wins", bet: { sid: 13, playerName: "Card 7", betType: "L", amount: 100, profit: 1100, loss: -100, resultDetails: { win: "0", cards: "7SS", newdesc: "Tie#Odd#Red#7#" } }, want: 1100 },
    { name: "7: every Line loses", bet: { sid: 22, playerName: "Line 3", betType: "L", amount: 100, profit: 300, loss: -100, resultDetails: { win: "0", cards: "7SS", newdesc: "Tie#Odd#Red#7#" } }, want: -100 },
    { name: "Ace: Card 1 wins (stored as Card A)", bet: { sid: 7, playerName: "Card A", betType: "L", amount: 100, profit: 1100, loss: -100, resultDetails: { win: "1", cards: "ASS", newdesc: "Low Card#Odd#Red#A#1 2 3" } }, want: 1100 },
    { name: "Ace: Line 1 wins", bet: { sid: 20, playerName: "Line 1", betType: "L", amount: 100, profit: 300, loss: -100, resultDetails: { win: "1", cards: "ASS", newdesc: "Low Card#Odd#Red#A#1 2 3" } }, want: 300 },
    { name: "only desc (no newdesc) still read", bet: { sid: 6, playerName: "Black", betType: "L", amount: 100, profit: 95, loss: -100, resultDetails: { win: "2", cards: "9CC", desc: "High Card || Black || Odd || Card 9 || 8 9 10" } }, want: 95 },
    { name: "result text contradicts itself: stake back", bet: { sid: 1, playerName: "LOW Card", betType: "L", amount: 100, profit: 100, loss: -100, resultDetails: { win: "1", cards: "9CC", newdesc: "Low Card#Odd#Black#9#8 9 10" } }, want: 0 },
    { name: "no result details: stake back", bet: { sid: 1, playerName: "LOW Card", betType: "L", amount: 100, profit: 100, loss: -100, result: "1" }, want: 0 },
  ],

  payload: { roundId: "106261123210052", sid: "1", rate: "2", amount: 100, casinoType: "lucky7", eventId: "3058", betFor: "lowHigh", isLay: false },
  notes: [
    "feed: t1[0].mid = roundId, t2[] = selections (rate = t2[].rate, open when gstatus == \"1\")",
    "betFor by sid: 1-2 lowHigh | 3-4 oddEven | 5-6 color | 7-19 cards (Card 1 = Ace … Card K) | 20-23 line (Line 1 = A 2 3, Line 2 = 4 5 6, Line 3 = 8 9 10, Line 4 = J Q K)",
    "back only (no lay); rate is a decimal rate (2 = even money, 12 = 11x profit)",
    "card 7: LOW Card and HIGH Card lose half the stake; no Line wins; Odd, the colour and Card 7 settle normally",
    "suit letters in this feed: HH = spade, CC = club (black), DD = heart, SS = diamond (red)",
  ],
};

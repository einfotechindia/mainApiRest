// 20-20 Dragon Tiger Lion (dtl20, eventId 3047) — one card each for Dragon (C1), Tiger (C2), Lion (C3).
//   feed   : t1[0] = { mid, autotime, C1, C2, C3 }, t2[] = { sid, nat, b1, gstatus: "1" open | "0" closed }   (no lay)
//            sid 1-18 Dragon, 21-38 Tiger, 41-58 Lion; inside each block:
//            +0 Winner, +1 Black, +2 Red, +3 Odd, +4 Even, +5 … +17 the hand's card A, 2 … K
//   result : { win: "1" dragon | "21" tiger | "41" lion, cards: "7HH,6DD,10HH", desc: "Lion", gtype: "dtl20",
//              newdesc: "Lion#D : Black  |  T : Red  |  L : Black#D : Odd  |  T : Even  |  L : Even#D : 7  |  T : 6  |  L : 10" }
//   Highest card wins (A lowest, K highest). When the highest rank is shared the provider still names one winner
//   (tie-break by suit); settle() always takes the winner from the provider's text + win code, never from a guess.
//   Suits in this feed: HH = spade, CC = club (black)  |  DD = heart, SS = diamond (red).
const { parseCards, settleAmount } = require("./_helpers");

const RED_SUITS = ["DD", "SS"];
const RANK_OF_TEXT = { A: 1, 1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7, 8: 8, 9: 9, 10: 10, J: 11, Q: 12, K: 13 };
const HANDS = [
  { key: "D", name: "DRAGON", base: 1, win: "1" },
  { key: "T", name: "TIGER", base: 21, win: "21" },
  { key: "L", name: "LION", base: 41, win: "41" },
];
const handOfSid = (sid) => HANDS.find((hand) => sid >= hand.base && sid <= hand.base + 17);

const marketOfSid = (sid) => {
  const hand = handOfSid(sid);
  if (!hand) return null;
  const offset = sid - hand.base;
  if (offset == 0) return "winner";
  if (offset <= 2) return "color" + hand.key;
  if (offset <= 4) return "oddEven" + hand.key;
  return "card" + hand.key;
};

// "D : Black  |  T : Red  |  L : Black" -> { D: "BLACK", T: "RED", L: "BLACK" } or null
function readTriple(text) {
  const values = {};
  for (const piece of String(text || "").split("|")) {
    const [key, value] = piece.split(":").map((token) => token.trim().toUpperCase());
    if (!["D", "T", "L"].includes(key) || !value || values[key]) return null;
    values[key] = value;
  }
  return Object.keys(values).length == 3 ? values : null;
}

// newdesc -> { winner: "DRAGON" | "TIGER" | "LION", D: { color, oddEven, rank }, T: {…}, L: {…} }; null when unreadable
function readResult(resultDetails) {
  if (!resultDetails || !resultDetails.newdesc) return null;
  const parts = String(resultDetails.newdesc).split("#");
  if (parts.length != 4) return null;
  const winnerHand = HANDS.find((hand) => hand.name == parts[0].trim().toUpperCase());
  const colors = readTriple(parts[1]);
  const oddEvens = readTriple(parts[2]);
  const ranks = readTriple(parts[3]);
  if (!winnerHand || !colors || !oddEvens || !ranks) return null;
  // the win code must say the same winner
  const win = String(resultDetails.win === undefined ? "" : resultDetails.win);
  if (win != "" && win != winnerHand.win) return null;

  const outcome = { winner: winnerHand.name };
  for (const hand of HANDS) {
    const color = colors[hand.key];
    const oddEven = oddEvens[hand.key];
    const rank = RANK_OF_TEXT[ranks[hand.key]];
    if ((color != "RED" && color != "BLACK") || (oddEven != "ODD" && oddEven != "EVEN") || !rank) return null;
    if (oddEven != (rank % 2 == 0 ? "EVEN" : "ODD")) return null; // text contradicts itself
    outcome[hand.key] = { color, oddEven, rank };
  }
  // the named winner must hold the highest rank (shared or not)
  if (outcome[winnerHand.key].rank != Math.max(outcome.D.rank, outcome.T.rank, outcome.L.rank)) return null;
  return outcome;
}

function amountFor(bet, outcome) {
  const sid = Number(bet.sid);
  const hand = handOfSid(sid);
  if (!hand) return null;
  const offset = sid - hand.base;
  const values = outcome[hand.key];
  if (offset == 0) return settleAmount(bet, outcome.winner == hand.name);
  if (offset == 1) return settleAmount(bet, values.color == "BLACK");
  if (offset == 2) return settleAmount(bet, values.color == "RED");
  if (offset == 3) return settleAmount(bet, values.oddEven == "ODD");
  if (offset == 4) return settleAmount(bet, values.oddEven == "EVEN");
  return settleAmount(bet, values.rank == offset - 4); // offset 5 = A … 17 = K
}

module.exports = {
  casinoType: "dtl20",
  eventId: 3047,
  resultNames: [], // the result carries gtype "dtl20"
  backOnly: true,

  parseFeed(feedData) {
    if (!feedData || !Array.isArray(feedData.t1) || !feedData.t1[0] || !Array.isArray(feedData.t2)) return null;
    const round = feedData.t1[0];
    if (!round.mid || round.mid == "0") return null;
    const cardShown = parseCards([round.C1, round.C2, round.C3].join(",")).length > 0; // 20-20: no betting once a card is out
    return {
      roundId: String(round.mid),
      selections: feedData.t2.map((item) => {
        const market = marketOfSid(Number(item.sid));
        return {
          sid: item.sid,
          nat: item.nat,
          back: Number(item.b1) || 0,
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

  // every known market always has exactly one winner (the provider names one winner even when ranks are shared)
  allCanLose(market) {
    return !/^(winner|(color|oddEven|card)[DTL])$/.test(String(market));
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
    if (resultData.desc) return String(resultData.desc);
    const hand = HANDS.find((item) => item.win == String(resultData.win));
    return hand ? hand.name.charAt(0) + hand.name.slice(1).toLowerCase() : String(resultData.win);
  },

  // independent: the three cards; when the highest rank is shared the winner comes from the win code
  expect(bet, result) {
    const cards = parseCards(result.cards || result.card);
    if (cards.length != 3) return undefined;
    const outcome = {};
    HANDS.forEach((hand, index) => {
      const card = cards[index];
      outcome[hand.key] = { color: RED_SUITS.includes(card.suit) ? "RED" : "BLACK", oddEven: card.low % 2 == 0 ? "EVEN" : "ODD", rank: card.low };
    });
    const top = Math.max(...cards.map((card) => card.low));
    const topHands = HANDS.filter((hand) => outcome[hand.key].rank == top);
    let winnerHand = topHands.length == 1 ? topHands[0] : topHands.find((hand) => hand.win == String(result.win));
    if (!winnerHand) return undefined;
    outcome.winner = winnerHand.name;
    return amountFor(bet, outcome);
  },

  openFeedForTest(feedData) {
    const copy = JSON.parse(JSON.stringify(feedData));
    copy.t1[0].C1 = "1"; copy.t1[0].C2 = "1"; copy.t1[0].C3 = "1";
    copy.t2.forEach((item) => { item.gstatus = "1"; item.mid = copy.t1[0].mid; if (!(Number(item.b1) > 0)) item.b1 = "2.94"; });
    return copy;
  },

  cases: [
    { name: "Lion wins: Winner L", bet: { sid: 41, playerName: "Winner L", betType: "L", amount: 100, profit: 194, loss: -100, resultDetails: { win: "41", cards: "7HH,6DD,10HH", desc: "Lion", newdesc: "Lion#D : Black  |  T : Red  |  L : Black#D : Odd  |  T : Even  |  L : Even#D : 7  |  T : 6  |  L : 10" } }, want: 194 },
    { name: "Lion wins: Winner D loses", bet: { sid: 1, playerName: "Winner D", betType: "L", amount: 100, profit: 194, loss: -100, resultDetails: { win: "41", cards: "7HH,6DD,10HH", desc: "Lion", newdesc: "Lion#D : Black  |  T : Red  |  L : Black#D : Odd  |  T : Even  |  L : Even#D : 7  |  T : 6  |  L : 10" } }, want: -100 },
    { name: "Tiger card 6: Tiger 6 wins", bet: { sid: 31, playerName: "Tiger 6", betType: "L", amount: 100, profit: 1100, loss: -100, resultDetails: { win: "41", cards: "7HH,6DD,10HH", desc: "Lion", newdesc: "Lion#D : Black  |  T : Red  |  L : Black#D : Odd  |  T : Even  |  L : Even#D : 7  |  T : 6  |  L : 10" } }, want: 1100 },
    { name: "Dragon card K: Dragon K wins", bet: { sid: 18, playerName: "Dragon K", betType: "L", amount: 100, profit: 1100, loss: -100, resultDetails: { win: "1", cards: "KSS,10HH,3HH", desc: "Dragon", newdesc: "Dragon#D : Red  |  T : Black  |  L : Black#D : Odd  |  T : Even  |  L : Odd#D : K  |  T : 10  |  L : 3" } }, want: 1100 },
    { name: "Lion card A: Lion A wins", bet: { sid: 46, playerName: "Lion A", betType: "L", amount: 100, profit: 1100, loss: -100, resultDetails: { win: "21", cards: "5HH,6SS,ACC", desc: "Tiger", newdesc: "Tiger#D : Black  |  T : Red  |  L : Black#D : Odd  |  T : Even  |  L : Odd#D : 5  |  T : 6  |  L : A" } }, want: 1100 },
    { name: "Red T wins on SS (diamond)", bet: { sid: 23, playerName: "Red T", betType: "L", amount: 100, profit: 97, loss: -100, resultDetails: { win: "21", cards: "5HH,6SS,ACC", desc: "Tiger", newdesc: "Tiger#D : Black  |  T : Red  |  L : Black#D : Odd  |  T : Even  |  L : Odd#D : 5  |  T : 6  |  L : A" } }, want: 97 },
    { name: "shared top rank: the provider's winner is used", bet: { sid: 21, playerName: "Winner T", betType: "L", amount: 100, profit: 194, loss: -100, resultDetails: { win: "21", cards: "KSS,KHH,3HH", desc: "Tiger", newdesc: "Tiger#D : Red  |  T : Black  |  L : Black#D : Odd  |  T : Odd  |  L : Odd#D : K  |  T : K  |  L : 3" } }, want: 194 },
    { name: "named winner does not hold the top card: stake back", bet: { sid: 1, playerName: "Winner D", betType: "L", amount: 100, profit: 194, loss: -100, resultDetails: { win: "1", cards: "7HH,6DD,10HH", desc: "Dragon", newdesc: "Dragon#D : Black  |  T : Red  |  L : Black#D : Odd  |  T : Even  |  L : Even#D : 7  |  T : 6  |  L : 10" } }, want: 0 },
    { name: "newdesc and win disagree: stake back", bet: { sid: 41, playerName: "Winner L", betType: "L", amount: 100, profit: 194, loss: -100, resultDetails: { win: "1", cards: "7HH,6DD,10HH", desc: "Lion", newdesc: "Lion#D : Black  |  T : Red  |  L : Black#D : Odd  |  T : Even  |  L : Even#D : 7  |  T : 6  |  L : 10" } }, want: 0 },
    { name: "no result details: stake back", bet: { sid: 1, playerName: "Winner D", betType: "L", amount: 100, profit: 194, loss: -100, result: "1" }, want: 0 },
  ],

  payload: { roundId: "119261123210134", sid: "1", rate: "2.94", amount: 100, casinoType: "dtl20", eventId: "3047", betFor: "winner", isLay: false },
  notes: [
    "feed: t1[0].mid = roundId, t2[] = selections (rate = b1, open when gstatus == \"1\")",
    "sid blocks: 1-18 Dragon (D), 21-38 Tiger (T), 41-58 Lion (L)",
    "betFor: Winner D / T / L (sid 1, 21, 41) -> winner | Black / Red (sid 2-3, 22-23, 42-43) -> colorD / colorT / colorL | Odd / Even (sid 4-5, 24-25, 44-45) -> oddEvenD / oddEvenT / oddEvenL | card A … K (sid 6-18, 26-38, 46-58) -> cardD / cardT / cardL",
    "back only (no lay); rate is a decimal rate",
    "highest card wins (A lowest); when the highest rank is shared the provider still declares one winner — there is no tie selection",
    "suit letters in this feed: HH = spade, CC = club (black), DD = heart, SS = diamond (red)",
  ],
};

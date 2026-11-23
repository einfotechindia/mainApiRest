// 20-20 Dragon Tiger (dt20, eventId 3035) — one card for Dragon (C1), one for Tiger (C2); eight decks.
//   feed   : t1[0] = { mid, autotime, C1, C2 }, t2[] = { mid, sid, nat, rate, gstatus: "1" open | "0" closed }; back only,
//            all bets close before the cards are shown
//   result : { win: "1" dragon | "2" tiger | "3" tie, cards: "6HH,KSS", gtype: "dt20",
//              desc: "Tiger|No Pair*Black|Even|Card6*Red|Odd|CardK" }   (winner|pair * dragon colour|odd-even|card * tiger …)
// Rules (reference site's Rules image): higher card wins (A = 1 … K = 13). Same rank with different suits is decided by
// suit, Spade > Heart > Club > Diamond. Same rank AND same suit is a Tie: Tie pays 49:1 and Dragon / Tiger lose.
// Pair (same rank) pays 11:1. Suits in this feed: HH = spade, CC = club (black) | DD = heart, SS = diamond (red).
const { parseCards, settleAmount } = require("./_helpers");

const SUIT_NAME = { HH: "SPADE", DD: "HEART", CC: "CLUB", SS: "DIAMOND" };
const SUIT_POWER = { SPADE: 4, HEART: 3, CLUB: 2, DIAMOND: 1 };
const RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];

// sid -> market: 1-3 winner | 4 pair | 5-6 / 22-23 odd-even | 7-8 / 24-25 colour | 9-21 / 26-38 exact card
const marketOfSid = (sid) => {
  if (sid >= 1 && sid <= 3) return "winner";
  if (sid == 4) return "pair";
  if (sid < 5 || sid > 38) return null;
  const hand = sid <= 21 ? "dragon" : "tiger";
  const index = sid <= 21 ? sid - 5 : sid - 22;
  return hand + (index <= 1 ? "OddEven" : index <= 3 ? "Color" : "Cards");
};

// one hand's text "Black|Even|Card6" -> { color, oddEven, rank } or null
function readHand(text) {
  const tokens = String(text || "").split("|").map((token) => token.trim().toUpperCase());
  if (tokens.length != 3) return null;
  const color = tokens.find((token) => token == "RED" || token == "BLACK");
  const oddEven = tokens.find((token) => token == "EVEN" || token == "ODD");
  const card = tokens.find((token) => /^CARD(10|[2-9AJQK])$/.test(token));
  if (!color || !oddEven || !card) return null;
  return { color, oddEven, rank: card.replace("CARD", "") };
}

// desc -> { winner: "DRAGON" | "TIGER" | "TIE", pair, dragon, tiger }; null when unreadable or when win says otherwise
function readResult(resultDetails) {
  if (!resultDetails || !resultDetails.desc) return null;
  const blocks = String(resultDetails.desc).split("*");
  if (blocks.length != 3) return null;
  const main = blocks[0].split("|").map((token) => token.trim().toUpperCase());
  if (main.length != 2) return null;
  const winner = ["DRAGON", "TIGER", "TIE"].includes(main[0]) ? main[0] : null;
  const pair = main[1] == "IS PAIR" ? true : main[1] == "NO PAIR" ? false : null;
  const dragon = readHand(blocks[1]);
  const tiger = readHand(blocks[2]);
  if (!winner || pair === null || !dragon || !tiger) return null;
  if (pair != (dragon.rank == tiger.rank)) return null; // text contradicts itself
  if (winner == "TIE" && !pair) return null;
  const win = String(resultDetails.win === undefined ? "" : resultDetails.win);
  if (win != { DRAGON: "1", TIGER: "2", TIE: "3" }[winner]) return null;
  return { winner, pair, dragon, tiger };
}

function amountFor(bet, outcome) {
  const sid = Number(bet.sid);
  if (bet.betType != "L") return null; // no lay in this game
  if (sid == 1) return settleAmount(bet, outcome.winner == "DRAGON");
  if (sid == 2) return settleAmount(bet, outcome.winner == "TIGER");
  if (sid == 3) return settleAmount(bet, outcome.winner == "TIE");
  if (sid == 4) return settleAmount(bet, outcome.pair);
  if (sid >= 5 && sid <= 38) {
    const hand = sid <= 21 ? outcome.dragon : outcome.tiger;
    const index = sid <= 21 ? sid - 5 : sid - 22;
    if (index == 0) return settleAmount(bet, hand.oddEven == "EVEN");
    if (index == 1) return settleAmount(bet, hand.oddEven == "ODD");
    if (index == 2) return settleAmount(bet, hand.color == "RED");
    if (index == 3) return settleAmount(bet, hand.color == "BLACK");
    return settleAmount(bet, hand.rank == RANKS[index - 4]);
  }
  return null;
}

module.exports = {
  casinoType: "dt20",
  eventId: 3035,
  resultNames: [], // the result carries gtype "dt20"
  backOnly: true,

  parseFeed(feedData) {
    if (!feedData || !Array.isArray(feedData.t1) || !feedData.t1[0] || !Array.isArray(feedData.t2)) return null;
    const round = feedData.t1[0];
    if (!round.mid || round.mid == "0") return null;
    const cardShown = parseCards(round.C1).length > 0 || parseCards(round.C2).length > 0;
    return {
      roundId: String(round.mid),
      selections: feedData.t2.map((item) => {
        const market = marketOfSid(Number(item.sid));
        return {
          sid: item.sid,
          nat: item.nat,
          back: Number(item.rate) || 0,
          lay: 0,
          open: String(item.gstatus) == "1" && !cardShown && (item.mid === undefined || String(item.mid) == String(round.mid)),
          market: market ? market : String(item.nat),
        };
      }),
    };
  },

  betForOf(selection) {
    return selection.market;
  },

  // Dragon / Tiger / Tie, Even / Odd and Red / Black always have one winner; Pair and the exact card can lose alone
  // (the 13 cards of one hand are one market, so that one has a winner too)
  allCanLose(market) {
    return market == "pair";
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
    const main = String(resultData.desc || "").split("*")[0].split("|").map((token) => token.trim());
    if (main[0]) return main[1] == "Is Pair" ? `${main[0]} (Pair)` : main[0];
    return resultData.win == "1" ? "Dragon" : resultData.win == "2" ? "Tiger" : resultData.win == "3" ? "Tie" : String(resultData.win);
  },

  // independent: only the two cards are used
  expect(bet, result) {
    const cards = parseCards(result.cards || result.card);
    if (cards.length != 2) return undefined;
    const hands = cards.map((card) => {
      const suit = SUIT_NAME[card.suit];
      return { value: card.low, rank: card.rank, suit, color: suit == "HEART" || suit == "DIAMOND" ? "RED" : "BLACK", oddEven: card.low % 2 == 0 ? "EVEN" : "ODD" };
    });
    const [dragon, tiger] = hands;
    const pair = dragon.value == tiger.value;
    const winner = pair && dragon.suit == tiger.suit ? "TIE" : (pair ? SUIT_POWER[dragon.suit] > SUIT_POWER[tiger.suit] : dragon.value > tiger.value) ? "DRAGON" : "TIGER";
    return amountFor(bet, { winner, pair, dragon, tiger });
  },

  openFeedForTest(feedData) {
    const copy = JSON.parse(JSON.stringify(feedData));
    copy.t1[0].C1 = "1";
    copy.t1[0].C2 = "1";
    copy.t2.forEach((item) => {
      item.gstatus = "1";
      if (item.mid !== undefined) item.mid = copy.t1[0].mid;
      if (!(Number(item.rate) > 0)) item.rate = "2";
    });
    return copy;
  },

  cases: (() => {
    const tiger = { win: "2", cards: "6HH,KSS", desc: "Tiger|No Pair*Black|Even|Card6*Red|Odd|CardK" };
    const pairTiger = { win: "2", cards: "KDD,KHH", desc: "Tiger|Is Pair*Red|Odd|CardK*Black|Odd|CardK" };
    const tie = { win: "3", cards: "9CC,9CC", desc: "Tie|Is Pair*Black|Odd|Card9*Black|Odd|Card9" };
    const bet = (sid, name, details, profit = 100) => ({ sid, playerName: name, betType: "L", amount: 100, profit, loss: -100, result: details.win, resultDetails: details });
    return [
      { name: "Tiger wins: back Tiger", bet: bet(2, "Tiger", tiger), want: 100 },
      { name: "Tiger wins: back Dragon loses", bet: bet(1, "Dragon", tiger), want: -100 },
      { name: "Tiger wins: Tie loses", bet: bet(3, "Tie", tiger, 4900), want: -100 },
      { name: "no pair: Pair loses", bet: bet(4, "Pair", tiger, 1100), want: -100 },
      { name: "Dragon Even wins on a 6", bet: bet(5, "Dragon Even", tiger, 110), want: 110 },
      { name: "Dragon Black wins on a spade", bet: bet(8, "Dragon Black", tiger, 95), want: 95 },
      { name: "Dragon Card 6 wins", bet: bet(14, "Dragon Card 6", tiger, 1100), want: 1100 },
      { name: "Dragon Card 7 loses", bet: bet(15, "Dragon Card 7", tiger, 1100), want: -100 },
      { name: "Tiger Odd wins on a K", bet: bet(23, "Tiger Odd", tiger, 79), want: 79 },
      { name: "Tiger Red wins on a diamond", bet: bet(24, "Tiger Red", tiger, 95), want: 95 },
      { name: "Tiger Card K wins", bet: bet(38, "Tiger Card K", tiger, 1100), want: 1100 },
      { name: "same rank, spade beats heart: Tiger wins and Pair wins", bet: bet(4, "Pair", pairTiger, 1100), want: 1100 },
      { name: "same rank, different suit is not a Tie", bet: bet(3, "Tie", pairTiger, 4900), want: -100 },
      { name: "same rank and suit: Tie wins 49 to 1", bet: bet(3, "Tie", tie, 4900), want: 4900 },
      { name: "Tie: Dragon loses", bet: bet(1, "Dragon", tie), want: -100 },
      { name: "Tie: Tiger loses", bet: bet(2, "Tiger", tie), want: -100 },
      { name: "desc and win disagree: stake back", bet: bet(2, "Tiger", { ...tiger, win: "1" }), want: 0 },
      { name: "no result details: stake back", bet: { sid: 1, playerName: "Dragon", betType: "L", amount: 100, profit: 100, loss: -100, result: "1" }, want: 0 },
    ];
  })(),

  payload: { roundId: "116261123225707", sid: "1", rate: "2", amount: 100, casinoType: "dt20", eventId: "3035", betFor: "winner", isLay: false },
  notes: [
    "feed: t1[0].mid = roundId, t2[] = selections (rate = t2[].rate, open when gstatus == \"1\"); back only",
    "betFor by sid: 1-3 winner (Dragon, Tiger, Tie) | 4 pair | 5-6 dragonOddEven | 7-8 dragonColor | 9-21 dragonCards (A…K) | 22-23 tigerOddEven | 24-25 tigerColor | 26-38 tigerCards (A…K)",
    "rate sent = t2[].rate minus the casino's oddsDifference setting (the page shows the same value)",
    "same rank, different suit: decided by suit (Spade > Heart > Club > Diamond). Same rank and same suit: Tie (49:1), Dragon and Tiger lose. Pair = same rank (11:1)",
    "suit letters in this feed: HH = spade, CC = club (black), DD = heart, SS = diamond (red)",
  ],
};

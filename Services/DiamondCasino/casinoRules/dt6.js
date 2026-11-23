// 1 Day Dragon Tiger (dt6, eventId 3057) — one card for Dragon (C1), one for Tiger (C2); single deck.
//   feed   : t1[0] = { mid, autotime, C1, C2 }, t2[] = { sid, nat, b1, l1, gstatus: "ACTIVE" | "SUSPENDED" }
//            Before any card: everything open, back only. After the Dragon card is shown the Dragon side bets close,
//            the Tiger side bets stay open at new rates, and ONE of Dragon / Tiger (the favourite) stays open with back AND lay.
//   result : { win: "1" dragon | "2" tiger, cards: "QCC,6DD", gtype: "dt6",
//              desc: "Dragon|No Pair*Black|Even|Club*Red|Even|Heart"      (winner|pair * dragon colour|odd-even|suit * tiger …)
//              newdesc: "Dragon#No#D : Even  |  T : Even#D : Black  |  T : Red#D : Club  |  T : Heart" }
//   Higher card wins (A lowest, K highest). Same rank = "Pair" wins AND the winner is still decided, by suit:
//   Spade > Heart > Club > Diamond (real round ACC,ASS -> Dragon; the in-play rates agree with this order).
//   Suits in this feed: HH = spade, CC = club (black)  |  DD = heart, SS = diamond (red).
const { parseCards, settleAmount } = require("./_helpers");

const SUIT_NAME = { HH: "SPADE", DD: "HEART", CC: "CLUB", SS: "DIAMOND" };
const SUIT_POWER = { SPADE: 4, HEART: 3, CLUB: 2, DIAMOND: 1 };
const COLOR_OF_SUIT = { SPADE: "BLACK", CLUB: "BLACK", HEART: "RED", DIAMOND: "RED" };
// side bets of one hand in feed order: Dragon sid 4-11, Tiger sid 12-19
const SIDE_BETS = ["EVEN", "ODD", "RED", "BLACK", "SPADE", "HEART", "DIAMOND", "CLUB"];

const marketOfSid = (sid) => {
  if (sid == 1 || sid == 2) return "winner";
  if (sid == 3) return "pair";
  if (sid < 4 || sid > 19) return null;
  const hand = sid <= 11 ? "dragon" : "tiger";
  const index = (sid - 4) % 8;
  return hand + (index <= 1 ? "OddEven" : index <= 3 ? "Color" : "Suit");
};

// one hand's text "Black|Even|Club" -> { color, oddEven, suit } or null
function readHand(text) {
  const tokens = String(text || "").split("|").map((token) => token.trim().toUpperCase());
  const color = tokens.find((token) => token == "RED" || token == "BLACK");
  const oddEven = tokens.find((token) => token == "EVEN" || token == "ODD");
  const suit = tokens.find((token) => SUIT_POWER[token]);
  if (tokens.length != 3 || !color || !oddEven || !suit) return null;
  if (COLOR_OF_SUIT[suit] != color) return null; // text contradicts itself
  return { color, oddEven, suit };
}

// desc -> { winner: "DRAGON" | "TIGER", pair: bool, dragon: {color, oddEven, suit}, tiger: {…} }; null when unreadable
function readResult(resultDetails) {
  if (!resultDetails || !resultDetails.desc) return null;
  const blocks = String(resultDetails.desc).split("*");
  if (blocks.length != 3) return null;
  const main = blocks[0].split("|").map((token) => token.trim().toUpperCase());
  if (main.length != 2) return null;
  const winner = main[0] == "DRAGON" || main[0] == "TIGER" ? main[0] : null;
  const pair = main[1] == "IS PAIR" ? true : main[1] == "NO PAIR" ? false : null;
  const dragon = readHand(blocks[1]);
  const tiger = readHand(blocks[2]);
  if (!winner || pair === null || !dragon || !tiger) return null;
  // the win field must say the same winner
  const win = String(resultDetails.win === undefined ? "" : resultDetails.win);
  if (win != "" && win != (winner == "DRAGON" ? "1" : "2")) return null;
  return { winner, pair, dragon, tiger };
}

function amountFor(bet, outcome) {
  const sid = Number(bet.sid);
  if (sid == 1) return settleAmount(bet, outcome.winner == "DRAGON");
  if (sid == 2) return settleAmount(bet, outcome.winner == "TIGER");
  if (sid == 3) return settleAmount(bet, outcome.pair);
  if (sid >= 4 && sid <= 19) {
    const hand = sid <= 11 ? outcome.dragon : outcome.tiger;
    const wanted = SIDE_BETS[(sid - 4) % 8];
    return settleAmount(bet, hand.oddEven == wanted || hand.color == wanted || hand.suit == wanted);
  }
  return null;
}

module.exports = {
  casinoType: "dt6",
  eventId: 3057,
  resultNames: [], // the result carries gtype "dt6"
  backOnly: false,

  parseFeed(feedData) {
    if (!feedData || !Array.isArray(feedData.t1) || !feedData.t1[0] || !Array.isArray(feedData.t2)) return null;
    const round = feedData.t1[0];
    if (!round.mid || round.mid == "0") return null;
    const tigerShown = parseCards(round.C2).length > 0; // both cards out -> nothing can be open
    return {
      roundId: String(round.mid),
      selections: feedData.t2.map((item) => {
        const market = marketOfSid(Number(item.sid));
        return {
          sid: item.sid,
          nat: item.nat,
          back: Number(item.b1) || 0,
          lay: Number(item.l1) || 0,
          open: item.gstatus == "ACTIVE" && !tigerShown && String(item.mid) == String(round.mid),
          market: market ? market : String(item.nat),
        };
      }),
    };
  },

  betForOf(selection) {
    return selection.market;
  },

  // only Pair can lose alone; every other market always has exactly one winner
  allCanLose(market) {
    return !["winner", "dragonOddEven", "dragonColor", "dragonSuit", "tigerOddEven", "tigerColor", "tigerSuit"].includes(market);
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
    return String(resultData.win);
  },

  // independent: only the two cards are used
  expect(bet, result) {
    const cards = parseCards(result.cards || result.card);
    if (cards.length != 2) return undefined;
    const hands = cards.map((card) => {
      const suit = SUIT_NAME[card.suit];
      return { rank: card.low, suit, color: COLOR_OF_SUIT[suit], oddEven: card.low % 2 == 0 ? "EVEN" : "ODD" };
    });
    const [dragon, tiger] = hands;
    const pair = dragon.rank == tiger.rank;
    if (pair && dragon.suit == tiger.suit) return undefined; // cannot happen with one deck
    const dragonWins = pair ? SUIT_POWER[dragon.suit] > SUIT_POWER[tiger.suit] : dragon.rank > tiger.rank;
    return amountFor(bet, { winner: dragonWins ? "DRAGON" : "TIGER", pair, dragon, tiger });
  },

  openFeedForTest(feedData) {
    const copy = JSON.parse(JSON.stringify(feedData));
    copy.t1[0].C2 = "1";
    copy.t2.forEach((item) => {
      item.gstatus = "ACTIVE";
      item.mid = copy.t1[0].mid;
      if (!(Number(item.b1) > 0)) item.b1 = "1.98";
      if ((item.sid == 1 || item.sid == 2) && !(Number(item.l1) > 0)) item.l1 = "2.02"; // so lay settlement is tested too
    });
    return copy;
  },

  cases: [
    { name: "same rank: Pair wins", bet: { sid: 3, playerName: "Pair", betType: "L", amount: 100, profit: 1100, loss: -100, resultDetails: { win: "1", cards: "ACC,ASS", desc: "Dragon|Is Pair*Black|Odd|Club*Red|Odd|Diamond" } }, want: 1100 },
    { name: "same rank: Dragon (club) beats Tiger (diamond)", bet: { sid: 1, playerName: "Dragon", betType: "L", amount: 100, profit: 98, loss: -100, resultDetails: { win: "1", cards: "ACC,ASS", desc: "Dragon|Is Pair*Black|Odd|Club*Red|Odd|Diamond" } }, want: 98 },
    { name: "same rank: back Tiger loses", bet: { sid: 2, playerName: "Tiger", betType: "L", amount: 100, profit: 98, loss: -100, resultDetails: { win: "1", cards: "ACC,ASS", desc: "Dragon|Is Pair*Black|Odd|Club*Red|Odd|Diamond" } }, want: -100 },
    { name: "lay Tiger wins when Dragon wins", bet: { sid: 2, playerName: "Tiger", betType: "K", amount: 100, profit: 100, loss: -20, resultDetails: { win: "1", cards: "QCC,6DD", desc: "Dragon|No Pair*Black|Even|Club*Red|Even|Heart" } }, want: 100 },
    { name: "lay Tiger loses when Tiger wins", bet: { sid: 2, playerName: "Tiger", betType: "K", amount: 100, profit: 100, loss: -20, resultDetails: { win: "2", cards: "5CC,QSS", desc: "Tiger|No Pair*Black|Odd|Club*Red|Even|Diamond" } }, want: -20 },
    { name: "no pair: Pair loses", bet: { sid: 3, playerName: "Pair", betType: "L", amount: 100, profit: 1100, loss: -100, resultDetails: { win: "2", cards: "5CC,QSS", desc: "Tiger|No Pair*Black|Odd|Club*Red|Even|Diamond" } }, want: -100 },
    { name: "Tiger Diamond (SS) wins", bet: { sid: 18, playerName: "Tiger Diamond", betType: "L", amount: 100, profit: 279, loss: -100, resultDetails: { win: "2", cards: "5CC,QSS", desc: "Tiger|No Pair*Black|Odd|Club*Red|Even|Diamond" } }, want: 279 },
    { name: "Dragon Spade (HH) wins", bet: { sid: 8, playerName: "Dragon Spade", betType: "L", amount: 100, profit: 279, loss: -100, resultDetails: { win: "1", cards: "9HH,2HH", desc: "Dragon|No Pair*Black|Odd|Spade*Black|Even|Spade" } }, want: 279 },
    { name: "desc and win disagree: stake back", bet: { sid: 1, playerName: "Dragon", betType: "L", amount: 100, profit: 98, loss: -100, resultDetails: { win: "2", cards: "QCC,6DD", desc: "Dragon|No Pair*Black|Even|Club*Red|Even|Heart" } }, want: 0 },
    { name: "no result details: stake back", bet: { sid: 1, playerName: "Dragon", betType: "L", amount: 100, profit: 98, loss: -100, result: "1" }, want: 0 },
  ],

  payload: { roundId: "118261123210153", sid: "1", rate: "1.98", amount: 100, casinoType: "dt6", eventId: "3057", betFor: "winner", isLay: false },
  notes: [
    "feed: t1[0].mid = roundId, t2[] = selections (back = b1, lay = l1, open when gstatus == \"ACTIVE\")",
    "betFor by sid: 1-2 winner | 3 pair | 4-5 dragonOddEven | 6-7 dragonColor | 8-11 dragonSuit | 12-13 tigerOddEven | 14-15 tigerColor | 16-19 tigerSuit",
    "lay exists only on Dragon / Tiger (sid 1-2) and only after the Dragon card is shown (then l1 > 0 on the one that stays open); send isLay: true with rate = l1. All other selections are back only (l1 = 0)",
    "betting continues after the Dragon card: Tiger side bets and Pair stay open with new rates, so always send the current b1",
    "same rank: Pair wins and Dragon / Tiger is still decided by suit (Spade > Heart > Club > Diamond) — there is no tie",
    "suit letters in this feed: HH = spade, CC = club (black), DD = heart, SS = diamond (red)",
  ],
};

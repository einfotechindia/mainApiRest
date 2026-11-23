// 20-20 Poker (poker20) — Texas hold'em, Player A against Player B, every bet is placed before any card is shown.
//   feed   : t1/t2 format. data.t1[0] = { mid, autotime, C1..C9 }, data.t2[] = { mid, nation, sid, rate, gstatus: "1" open | "0" closed }
//            sid 11 / 21 = "Winner" (Player A / Player B); sid 12-19 / 22-29 = the final hand of Player A / Player B:
//            x2 One Pair, x3 Two Pair, x4 Three of a Kind, x5 Straight, x6 Flush, x7 Full House, x8 Four of a Kind, x9 Straight Flush
//            Back only (no lay rate in the feed). Rates are decimal odds (One Pair 2, Two Pair 3.75 … Straight Flush 501).
//   result : { mid, sid: "11,12,22" (the winning sids), win: "11" | "21", cards: "JSS,9CC,8SS,AHH,2DD,8DD,JDD,10CC,4DD",
//              desc: "Player A##Pair##Pair", newdesc: "Player A#A : One Pair  |  B : One Pair", gtype: "poker20" }
//            a player with nothing (high card) is written "A : -" or "A :  " and has no hand sid in the list ("21,,22").
//            cards: 1st + 2nd = Player A, 3rd + 4th = Player B, last five = the board.
const { parseCards, compareScores, settleAmount } = require("./_helpers");

// hand names of the feed (sid's last digit) -> category number of pokerScore()
const HAND_OF_DIGIT = { 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7, 8: 8, 9: 9 };
// names the provider writes in newdesc -> category (1 = nothing / high card)
const CATEGORY_OF_TEXT = {
  "HIGH CARD": 1, "ONE PAIR": 2, "PAIR": 2, "TWO PAIR": 3, "THREE OF A KIND": 4, "STRAIGHT": 5, "FLUSH": 6,
  "FULL HOUSE": 7, "FOUR OF A KIND": 8, "STRAIGHT FLUSH": 9, "ROYAL FLUSH": 9,
};
const SIDE_NAMES = { 1: "Player A", 2: "Player B" };

// score of exactly 5 parsed cards: [category, tie-breakers…]; bigger wins
// 9 Straight Flush, 8 Four of a Kind, 7 Full House, 6 Flush, 5 Straight, 4 Three of a Kind, 3 Two Pair, 2 One Pair, 1 High Card
function fiveCardScore(cards) {
  const values = cards.map((card) => card.high).sort((a, b) => b - a);
  const isFlush = cards.every((card) => card.suit == cards[0].suit);
  const counts = {};
  values.forEach((value) => { counts[value] = (counts[value] || 0) + 1; });
  // ranks ordered by how many times they appear, then by rank
  const groups = Object.keys(counts).map(Number).sort((a, b) => counts[b] - counts[a] || b - a);
  let straightHigh = 0;
  if (groups.length == 5) {
    if (values[0] - values[4] == 4) straightHigh = values[0];
    if (values[0] == 14 && values[1] == 5 && values[4] == 2) straightHigh = 5; // A-2-3-4-5
  }
  if (straightHigh && isFlush) return [9, straightHigh];
  if (counts[groups[0]] == 4) return [8, groups[0], groups[1]];
  if (counts[groups[0]] == 3 && counts[groups[1]] == 2) return [7, groups[0], groups[1]];
  if (isFlush) return [6, ...values];
  if (straightHigh) return [5, straightHigh];
  if (counts[groups[0]] == 3) return [4, ...groups];
  if (counts[groups[0]] == 2 && counts[groups[1]] == 2) return [3, ...groups];
  if (counts[groups[0]] == 2) return [2, ...groups];
  return [1, ...values];
}

// best 5-card score out of 7 parsed cards
function pokerScore(cards) {
  if (!cards || cards.length != 7) return null;
  let best = null;
  for (let first = 0; first < 7; first++) {
    for (let second = first + 1; second < 7; second++) {
      const score = fiveCardScore(cards.filter((card, index) => index != first && index != second));
      if (!best || compareScores(score, best) > 0) best = score;
    }
  }
  return best;
}

// "A : One Pair  |  B : Flush" -> { 1: 2, 2: 6 } (category per side); a side that cannot be read is left out.
// A hand with nothing is written as "-" or left empty ("A : -  |  B : One Pair", "A :   |  B :  ") -> category 1.
function handsFromText(resultDetails) {
  const text = String(resultDetails && resultDetails.newdesc ? resultDetails.newdesc : "").split("#")[1] || "";
  const hands = {};
  text.split("|").forEach((part) => {
    const match = part.trim().match(/^([AB])\s*:\s*(.*)$/i);
    if (!match) return;
    const name = match[2].trim().replace(/\s+/g, " ").toUpperCase();
    const category = name == "" || name == "-" ? 1 : CATEGORY_OF_TEXT[name];
    if (category) hands[match[1].toUpperCase() == "A" ? 1 : 2] = category;
  });
  return hands;
}

// winning sids the provider lists in result.sid ("11,12,22"); null when the field is missing
function winningSids(resultDetails) {
  if (!resultDetails || resultDetails.sid === undefined || resultDetails.sid === null || String(resultDetails.sid).trim() == "") return null;
  return String(resultDetails.sid).split(",").map((value) => value.trim()).filter((value) => value);
}

module.exports = {
  casinoType: "poker20",
  eventId: 3052,
  resultNames: ["20-20 Poker"],
  backOnly: true,

  parseFeed(feedData) {
    if (!feedData || !Array.isArray(feedData.t1) || !feedData.t1[0] || !Array.isArray(feedData.t2)) return null;
    const roundId = String(feedData.t1[0].mid);
    const selections = [];
    feedData.t2.forEach((item) => {
      const sid = Number(item.sid);
      const side = Math.floor(sid / 10);
      const digit = sid % 10;
      if (!SIDE_NAMES[side] || digit < 1 || digit > 9) return;
      selections.push({
        sid: String(item.sid),
        nat: `${SIDE_NAMES[side]} ${item.nation}`,
        back: Number(item.rate) || 0,
        lay: 0,
        open: String(item.gstatus) == "1" && String(item.mid) == roundId,
        market: digit == 1 ? "winner" : side == 1 ? "handA" : "handB",
      });
    });
    return { roundId, selections };
  },

  betForOf(selection) {
    return selection.market;
  },

  // winner: a split pot has no winner; handA / handB: a hand with nothing (high card) loses every hand bet
  allCanLose() {
    return true;
  },

  validateBet() {
    return null;
  },

  settle(bet) {
    const result = bet.resultDetails;
    if (!result || bet.betType != "L") return null;
    const sid = Number(bet.sid);
    const side = Math.floor(sid / 10);
    const digit = sid % 10;
    if (!SIDE_NAMES[side]) return null;
    const listed = winningSids(result);

    if (digit == 1) {
      // Winner: win is "11" (Player A) or "21" (Player B); the text and the sid list must say the same
      const win = String(result.win || "").trim();
      const textWinner = String(result.newdesc || "").split("#")[0].trim();
      if (win != "11" && win != "21") return null; // split pot / unreadable: stake back
      if (textWinner != SIDE_NAMES[win == "11" ? 1 : 2]) return null;
      if (listed && !listed.includes(win)) return null;
      return settleAmount(bet, String(sid) == win);
    }

    // hand bets: the bet wins when that player's final hand is exactly this hand
    const hands = handsFromText(result);
    if (!hands[side] || !HAND_OF_DIGIT[digit]) return null;
    // "nothing" is only an empty text, so it is trusted only together with the provider's list of winning sids
    if (hands[side] == 1 && !listed) return null;
    if (listed) {
      const listedHands = listed.filter((value) => Math.floor(Number(value) / 10) == side && Number(value) % 10 != 1);
      const expected = hands[side] == 1 ? [] : [String(side * 10 + hands[side])];
      if (listedHands.join() != expected.join()) return null; // text and sid list disagree: stake back
    }
    return settleAmount(bet, hands[side] == HAND_OF_DIGIT[digit]);
  },

  showResult(resultData) {
    const text = String(resultData.newdesc || "").split("#")[0].trim();
    if (text) return text;
    if (resultData.win == "11") return "Player A";
    if (resultData.win == "21") return "Player B";
    return String(resultData.win);
  },

  // independent: best five of seven cards for each player, worked out from the cards
  expect(bet, result) {
    const cards = parseCards(result.cards);
    if (cards.length != 9) return undefined;
    const board = cards.slice(4);
    const scores = { 1: pokerScore([cards[0], cards[1], ...board]), 2: pokerScore([cards[2], cards[3], ...board]) };
    const sid = Number(bet.sid);
    const side = Math.floor(sid / 10);
    const digit = sid % 10;
    if (digit == 1) {
      const compared = compareScores(scores[1], scores[2]);
      if (compared == 0) return undefined; // split pot: provider's decision
      return settleAmount(bet, side == (compared > 0 ? 1 : 2));
    }
    return settleAmount(bet, scores[side][0] == digit);
  },

  openFeedForTest(feedData) {
    const copy = JSON.parse(JSON.stringify(feedData));
    copy.t2.forEach((item) => { item.gstatus = "1"; item.mid = copy.t1[0].mid; if (!(Number(item.rate) > 0)) item.rate = "2"; });
    return copy;
  },

  cases: [
    { name: "Player A straight: A Straight bet wins", bet: { sid: "15", playerName: "Player A Straight", betType: "L", amount: 100, profit: 1500, loss: -100, resultDetails: { mid: "1", sid: "11,15,22", win: "11", cards: "QDD,9CC,QHH,7CC,8DD,4HH,10HH,10DD,JCC", newdesc: "Player A#A : Straight  |  B : One Pair", gtype: "poker20" } }, want: 1500 },
    { name: "Player A straight: A One Pair bet loses", bet: { sid: "12", playerName: "Player A One Pair", betType: "L", amount: 100, profit: 100, loss: -100, resultDetails: { mid: "1", sid: "11,15,22", win: "11", cards: "QDD,9CC,QHH,7CC,8DD,4HH,10HH,10DD,JCC", newdesc: "Player A#A : Straight  |  B : One Pair", gtype: "poker20" } }, want: -100 },
    { name: "Player B winner bet loses when A wins", bet: { sid: "21", playerName: "Player B Winner", betType: "L", amount: 100, profit: 98, loss: -100, resultDetails: { mid: "1", sid: "11,15,22", win: "11", cards: "QDD,9CC,QHH,7CC,8DD,4HH,10HH,10DD,JCC", newdesc: "Player A#A : Straight  |  B : One Pair", gtype: "poker20" } }, want: -100 },
    { name: "Player A has nothing (\"A : -\"): A One Pair loses", bet: { sid: "12", playerName: "Player A One Pair", betType: "L", amount: 100, profit: 100, loss: -100, resultDetails: { mid: "1", sid: "21,,22", win: "21", cards: "2SS,6SS,KSS,JDD,KHH,5DD,9SS,3HH,7CC", newdesc: "Player B#A : -  |  B : One Pair", gtype: "poker20" } }, want: -100 },
    { name: "both have nothing (empty text): B Two Pair loses", bet: { sid: "23", playerName: "Player B Two Pair", betType: "L", amount: 100, profit: 275, loss: -100, resultDetails: { mid: "1", sid: "11", win: "11", cards: "9SS,2CC,3HH,8CC,KCC,7SS,ADD,4CC,5SS", newdesc: "Player A#A :   |  B :  ", gtype: "poker20" } }, want: -100 },
    { name: "empty hand text but a hand sid is listed: stake back", bet: { sid: "23", playerName: "Player B Two Pair", betType: "L", amount: 100, profit: 275, loss: -100, resultDetails: { mid: "1", sid: "11,23", win: "11", cards: "9SS,2CC,3HH,8CC,KCC,7SS,ADD,4CC,5SS", newdesc: "Player A#A :   |  B :  ", gtype: "poker20" } }, want: 0 },
    { name: "A flush against B full house (own cards + board)", bet: { sid: "27", playerName: "Player B Full House", betType: "L", amount: 100, profit: 2800, loss: -100, resultDetails: { mid: "1", sid: "21,16,27", win: "21", cards: "AHH,2HH,9SS,9DD,9HH,KHH,KSS,4HH,3CC", newdesc: "Player B#A : Flush  |  B : Full House", gtype: "poker20" } }, want: 2800 },
    { name: "no winner in the result (split pot): winner stake back", bet: { sid: "11", playerName: "Player A Winner", betType: "L", amount: 100, profit: 98, loss: -100, resultDetails: { mid: "1", sid: "15,25", win: "0", cards: "2DD,3CC,2HH,3SS,10DD,JHH,QHH,KDD,ACC", newdesc: "Tie#A : Straight  |  B : Straight", gtype: "poker20" } }, want: 0 },
    { name: "hand text and sid list disagree: stake back", bet: { sid: "12", playerName: "Player A One Pair", betType: "L", amount: 100, profit: 100, loss: -100, resultDetails: { mid: "1", sid: "11,13,22", win: "11", cards: "JSS,9CC,8SS,AHH,2DD,8DD,JDD,10CC,4DD", newdesc: "Player A#A : One Pair  |  B : One Pair", gtype: "poker20" } }, want: 0 },
    { name: "hand text missing: stake back", bet: { sid: "22", playerName: "Player B One Pair", betType: "L", amount: 100, profit: 100, loss: -100, resultDetails: { mid: "1", win: "11", cards: "JSS,9CC,8SS,AHH,2DD,8DD,JDD,10CC,4DD", newdesc: "Player A", gtype: "poker20" } }, want: 0 },
  ],

  payload: { roundId: "109261123210249", sid: "13", rate: "3.75", amount: 100, casinoType: "poker20", eventId: "3052", betFor: "handA", isLay: false },
  notes: [
    "feed is t1/t2: round = t1[0].mid, selections = t2[] { sid, nation, rate, gstatus \"1\" = open }; back only, isLay is ignored",
    "betFor: \"winner\" for sid 11 (Player A) and 21 (Player B); \"handA\" for sid 12-19 (Player A's final hand); \"handB\" for sid 22-29 (Player B's final hand)",
    "sid first digit = player (1 = A, 2 = B); last digit = 1 Winner, 2 One Pair, 3 Two Pair, 4 Three of a Kind, 5 Straight, 6 Flush, 7 Full House, 8 Four of a Kind, 9 Straight Flush",
    "a hand bet wins only when that player's best five cards (2 own + 5 board) are exactly that hand; rate is decimal (profit = stake x (rate - 1))",
    "cards in the result: 1st + 2nd Player A, 3rd + 4th Player B, last five the board; all bets close before the first card",
    "a round without a winner (split pot): Winner bets get the stake back",
  ],
};

// Poker 6 Players (the provider calls it poker9; eventId 3050) — Texas hold'em between 6 players.
//   feed   : { t1: [{ mid, autotime, gtype: "poker9", C1 … C17 }],
//              t2: [{ mid, sid, nation, rate, gstatus: "1" open | "0" closed, min, max }] }
//              sid 11 … 16 Player 1 … Player 6 ("Hands"): open before the cards at 5.2 each, the rates then move as the
//                cards come out; a player who can not win any more is closed (rate 0)
//              sid 21 High Card, 22 Pair, 23 Two Pair, 24 Three of a Kind, 25 Straight, 26 Flush, 27 Full House,
//                  28 Four of a Kind, 29 Straight Flush ("Pattern" = the winning hand's rank): open only before the cards
//              cards: C1 … C12 are the hole cards dealt in turn (Player n holds Cn and Cn+6), C13 … C17 the board
//   result : { win: "14", sid: "14,23", cards: "…17 cards…", newdesc: "Player 4#Two pairs", gtype: "poker9" }
//              sid = the winning player's sid and the winning pattern's sid (the pattern's sid is sometimes missing:
//              the text after # is what counts)
// Rates are decimal odds (total return for 1 staked), back only.
// Split pot (two players with the same best hand): the provider declares "Tie Game" and names neither a player nor a
// pattern — { win: "0", sid: ",", newdesc: "Tie Game#" } (seen on round 110261124213325, two king-high straights).
// Nothing is declared, so every bet of that round, Hands and Pattern, gets its stake back (ASSUMED: the provider's
// rules for a tie were not available; the result gives nothing to pay or to charge).
const { parseCards, settleAmount } = require("./_helpers");

const PLAYER_SIDS = [11, 12, 13, 14, 15, 16];
const PATTERN_SID = { "HIGH CARD": 21, "PAIR": 22, "TWO PAIR": 23, "THREE OF A KIND": 24, "STRAIGHT": 25, "FLUSH": 26, "FULL HOUSE": 27, "FOUR OF A KIND": 28, "STRAIGHT FLUSH": 29 };
// category of the evaluator below -> pattern sid
const CATEGORY_SID = { 0: 21, 1: 22, 2: 23, 3: 24, 4: 25, 5: 26, 6: 27, 7: 28, 8: 29 };
const marketOfSid = (sid) => (PLAYER_SIDS.includes(sid) ? "hands" : sid >= 21 && sid <= 29 ? "pattern" : null);
// "Two pairs" / "Two Pair" / "Royal Flush" -> the feed's name
const patternKey = (text) => {
  const name = String(text || "").trim().toUpperCase().replace(/\s+/g, " ");
  if (name == "TWO PAIRS") return "TWO PAIR";
  if (name == "ROYAL FLUSH") return "STRAIGHT FLUSH";
  if (name == "FOUR OF A KINDS" || name == "QUADS") return "FOUR OF A KIND";
  if (name == "THREE OF A KINDS" || name == "TRIO" || name == "SET") return "THREE OF A KIND";
  return name;
};

// best 5 card poker hand out of 5-7 parsed cards: [category, tie-breakers…]; bigger wins
// 8 straight flush, 7 four of a kind, 6 full house, 5 flush, 4 straight, 3 three of a kind, 2 two pair, 1 pair, 0 high card
function scoreFive(cards) {
  const ranks = cards.map((card) => card.high).sort((a, b) => b - a);
  const flush = cards.every((card) => card.suit == cards[0].suit);
  const unique = [...new Set(ranks)];
  let straightHigh = 0;
  if (unique.length == 5) {
    if (ranks[0] - ranks[4] == 4) straightHigh = ranks[0];
    else if (ranks.join() == "14,5,4,3,2") straightHigh = 5; // A-2-3-4-5
  }
  const counts = {};
  ranks.forEach((rank) => { counts[rank] = (counts[rank] || 0) + 1; });
  // ranks ordered by how many there are, then by rank
  const groups = Object.keys(counts).map(Number).sort((a, b) => counts[b] - counts[a] || b - a);
  const shape = groups.map((rank) => counts[rank]).join("");
  if (straightHigh && flush) return [8, straightHigh];
  if (shape == "41") return [7, ...groups];
  if (shape == "32") return [6, ...groups];
  if (flush) return [5, ...ranks];
  if (straightHigh) return [4, straightHigh];
  if (shape == "311") return [3, ...groups];
  if (shape == "221") return [2, ...groups];
  if (shape == "2111") return [1, ...groups];
  return [0, ...ranks];
}
const compare = (first, second) => {
  for (let index = 0; index < Math.max(first.length, second.length); index++) {
    const difference = (first[index] || 0) - (second[index] || 0);
    if (difference != 0) return difference;
  }
  return 0;
};
function bestOfSeven(cards) {
  let best = null;
  for (let skipA = 0; skipA < cards.length; skipA++) {
    for (let skipB = skipA + 1; skipB < cards.length; skipB++) {
      const score = scoreFive(cards.filter((card, index) => index != skipA && index != skipB));
      if (!best || compare(score, best) > 0) best = score;
    }
  }
  return best;
}

// the 17 cards -> { winners: [player sid…], patternSid }; null when the deal is not complete
function playHand(cardsText) {
  const cards = parseCards(cardsText);
  if (cards.length != 17) return null;
  const board = cards.slice(12);
  const scores = PLAYER_SIDS.map((sid, index) => ({ sid, score: bestOfSeven([cards[index], cards[index + 6], ...board]) }));
  const top = scores.reduce((best, item) => (compare(item.score, best) > 0 ? item.score : best), scores[0].score);
  return { winners: scores.filter((item) => compare(item.score, top) == 0).map((item) => item.sid), patternSid: CATEGORY_SID[top[0]] };
}

// provider's result -> { player: sid | null (none / several named), patternSid | null }; null when its parts disagree
function readResult(resultDetails) {
  if (!resultDetails) return null;
  const sids = String(resultDetails.sid || "").split(",").map((value) => Number(value.trim())).filter((value) => value);
  const players = sids.filter((sid) => PLAYER_SIDS.includes(sid));
  const patterns = sids.filter((sid) => sid >= 21 && sid <= 29);
  const parts = String(resultDetails.newdesc || "").split("#").map((part) => part.trim());
  let player = null;
  if (players.length == 1) {
    // the win code and the name must say the same player
    if (String(resultDetails.win) != String(players[0])) return null;
    const named = String(parts[0] || "").match(/^Player (\d)$/i);
    if (!named || 10 + Number(named[1]) != players[0]) return null;
    player = players[0];
  }
  // The pattern is read from the text: the provider sometimes leaves its sid out of the list
  // (round 110261124212829: sid "14," with "Player 4#Full house"). When the sid is there it must say the same.
  let patternSid = null;
  const named = PATTERN_SID[patternKey(parts[1])];
  if (patterns.length > 1) return null;
  if (patterns.length == 1 && named != patterns[0]) return null;
  if (named && player) patternSid = named; // a pattern is only declared together with a winner
  return { player, patternSid };
}

module.exports = {
  casinoType: "poker9",
  eventId: 3050,
  resultNames: [],
  backOnly: true,

  parseFeed(feedData) {
    if (!feedData || !Array.isArray(feedData.t1) || !feedData.t1[0] || !Array.isArray(feedData.t2)) return null;
    const round = feedData.t1[0];
    if (!round.mid || round.mid == "0") return null;
    let cardsOut = 0;
    for (let index = 1; index <= 17; index++) if (parseCards(round[`C${index}`]).length > 0) cardsOut += 1;
    const selections = [];
    for (const item of feedData.t2) {
      const sid = Number(item.sid);
      const market = marketOfSid(sid);
      if (!market) continue;
      const rate = Number(item.rate) || 0;
      selections.push({
        sid: item.sid,
        nat: String(item.nation || item.nat || "").trim(),
        back: rate,
        lay: 0,
        // the winning hand's rank can be bet only before any card is out; nothing once all 17 are out
        open: String(item.gstatus) == "1" && rate > 1 && String(item.mid) == String(round.mid) && cardsOut < 17 && (market == "hands" || cardsOut == 0),
        market,
      });
    }
    if (selections.length == 0) return null;
    return { roundId: String(round.mid), selections };
  },

  betForOf(selection) {
    return selection.market;
  },

  // one player and one pattern always win (a split pot: the player bets are returned)
  allCanLose() {
    return false;
  },

  validateBet(bodyData, selection) {
    if (!marketOfSid(Number(selection.sid))) return "This bet is not available";
    return null;
  },

  settle(bet) {
    if (bet.betType != "L") return null; // no lay in this game
    const sid = Number(bet.sid);
    const market = marketOfSid(sid);
    if (!market || String(bet.betFor) != market) return null;
    const outcome = readResult(bet.resultDetails);
    if (!outcome) return null;
    if (market == "hands") {
      if (!outcome.player) return null; // no single winner named: stake back
      return settleAmount(bet, outcome.player == sid);
    }
    if (!outcome.patternSid) return null;
    return settleAmount(bet, outcome.patternSid == sid);
  },

  showResult(resultData) {
    const parts = String(resultData.newdesc || "").split("#").map((part) => part.trim()).filter((part) => part);
    if (parts.length > 0) return parts.join(" | ");
    const sid = Number(resultData.win);
    return PLAYER_SIDS.includes(sid) ? `Player ${sid - 10}` : String(resultData.win);
  },

  // independent: the hands are played out from the 17 cards
  expect(bet, result) {
    const played = playHand(result.cards || result.card);
    if (!played) return undefined;
    const sid = Number(bet.sid);
    if (marketOfSid(sid) == "hands") {
      if (played.winners.length != 1) return undefined; // split pot: the provider's call
      return settleAmount(bet, played.winners[0] == sid);
    }
    // a split pot is a "Tie Game": the provider names no pattern either
    if (marketOfSid(sid) == "pattern") return played.winners.length == 1 ? settleAmount(bet, played.patternSid == sid) : undefined;
    return 0;
  },

  openFeedForTest(feedData) {
    const copy = JSON.parse(JSON.stringify(feedData));
    for (let index = 1; index <= 17; index++) copy.t1[0][`C${index}`] = "1";
    const pattern = { 21: "100", 22: "5.8", 23: "3.1", 24: "6.8", 25: "5.7", 26: "8.7", 27: "8.7", 28: "80", 29: "100" };
    copy.t2.forEach((item) => { item.gstatus = "1"; item.mid = copy.t1[0].mid; if (!(Number(item.rate) > 1)) item.rate = pattern[item.sid] || "5.2"; });
    return copy;
  },

  cases: (() => {
    const twoPairs = { win: "14", sid: "14,23", cards: "10HH,JHH,10SS,KCC,10DD,7HH,7DD,KDD,ASS,ACC,9CC,7CC,AHH,9DD,QSS,3HH,QCC", newdesc: "Player 4#Two pairs", gtype: "poker9" };
    const flush = { win: "12", sid: "12,26", cards: "5CC,3CC,KHH,5HH,6DD,QHH,6CC,7CC,QDD,3DD,5DD,ASS,QCC,KDD,8DD,10CC,8CC", newdesc: "Player 2#Flush", gtype: "poker9" };
    const bet = (sid, playerName, resultDetails, profit) => ({ sid, playerName, betFor: marketOfSid(sid), betType: "L", amount: 100, profit, loss: -100, resultDetails });
    return [
      { name: "the winning player is paid", bet: bet(14, "Player 4", twoPairs, 420), want: 420 },
      { name: "another player loses", bet: bet(13, "Player 3", twoPairs, 420), want: -100 },
      { name: "the winning pattern is paid (Two pairs = Two Pair)", bet: bet(23, "Two Pair", twoPairs, 210), want: 210 },
      { name: "another pattern loses", bet: bet(22, "Pair", twoPairs, 480), want: -100 },
      { name: "Flush result: Player 2 and Flush win", bet: bet(26, "Flush", flush, 770), want: 770 },
      { name: "Flush result: Player 2 wins", bet: bet(12, "Player 2", flush, 420), want: 420 },
      { name: "win code and name disagree: stake back", bet: bet(14, "Player 4", { ...twoPairs, newdesc: "Player 5#Two pairs" }, 420), want: 0 },
      { name: "pattern sid missing from the list: the text decides", bet: bet(27, "Full House", { win: "14", sid: "14,", cards: "QDD,KSS,7CC,9SS,5CC,4DD,6SS,JHH,3DD,KHH,ACC,QSS,4HH,9HH,KDD,8CC,9DD", newdesc: "Player 4#Full house", gtype: "poker9" }, 770), want: 770 },
      { name: "pattern text and sid disagree: stake back", bet: bet(23, "Two Pair", { ...twoPairs, newdesc: "Player 4#Flush" }, 210), want: 0 },
      { name: "two players named (split pot): player bets get the stake back", bet: bet(14, "Player 4", { ...twoPairs, sid: "13,14,23" }, 420), want: 0 },
      { name: "two players named: no single winner, so the pattern bet is returned too", bet: bet(23, "Two Pair", { ...twoPairs, sid: "13,14,23" }, 210), want: 0 },
      { name: "Tie Game (split pot): player bets get the stake back", bet: bet(12, "Player 2", { win: "0", sid: ",", cards: "JCC,KCC,4DD,QCC,6CC,3CC,10DD,QSS,8DD,9DD,2CC,ACC,9SS,JHH,7HH,10SS,KDD", newdesc: "Tie Game#", gtype: "poker9" }, 420), want: 0 },
      { name: "Tie Game: pattern bets get the stake back too", bet: bet(25, "Straight", { win: "0", sid: ",", cards: "JCC,KCC,4DD,QCC,6CC,3CC,10DD,QSS,8DD,9DD,2CC,ACC,9SS,JHH,7HH,10SS,KDD", newdesc: "Tie Game#", gtype: "poker9" }, 470), want: 0 },
      { name: "betFor of the other market: stake back", bet: { ...bet(14, "Player 4", twoPairs, 420), betFor: "pattern" }, want: 0 },
      { name: "no result details: stake back", bet: { sid: 14, playerName: "Player 4", betFor: "hands", betType: "L", amount: 100, profit: 420, loss: -100 }, want: 0 },
    ];
  })(),

  payload: { roundId: "110261124212419", sid: "14", rate: "5.2", amount: 100, casinoType: "poker9", eventId: "3050", betFor: "hands" },
  notes: [
    "sid = the feed's sid, rate = t2.rate of that selection (decimal odds), back only (do not send isLay true)",
    "betFor: 'hands' for Player 1 … Player 6 (sid 11-16), 'pattern' for the winning hand's rank (sid 21-29)",
    "Player rates move while the cards come out: send the rate shown at that moment; a selection with rate 0 / gstatus 0 is closed",
    "Pattern bets are taken only before the first card",
    "Cards: Player n holds C(n) and C(n+6); C13 … C17 are the board",
  ],
};
// the hand evaluator, shared with poker.js (Poker 1-Day)
module.exports.bestOfSeven = bestOfSeven;
module.exports.compareHands = compare;

// Baccarat 2 (baccarat2, eventId 3033) — 8 decks.
//   feed   : t1[0] = { mid, autotime, C1 … C6 }, t2[] = { sid, nat, b1, gstatus: "1" open | "0" closed }   (no lay)
//            b1 is a "to 1" payout (Player 1, Tie 8, Player / Banker Pair 11, Score 1-4 7.5, Score 5-6 4, Score 7 4.5,
//            Score 8 3, Score 9 2.5), NOT a decimal rate. The platform works with decimal rates
//            (profit = stake × (rate − 1)), so parseFeed gives back = b1 (what the frontend sends as rate) and
//            decimalOdds = b1 + 1 (what the bet is saved at).
//   result : { win: "1" player | "2" banker | "3" tie, cards: "8DD,5CC,8CC,7HH,1,JCC", desc: "Player",
//              gtype: "baccarat" (NOT "baccarat2"), newdesc: "Player#Player Pair#6" = winner # pair ("-" when none) # score }
//   cards  : C1, C3, C5 = Player (C5 = third card), C2, C4, C6 = Banker; "1" = no card. A = 1, 2-9 = face, 10/J/Q/K = 0, total mod 10.
//   Rules  : Tie -> Player (and Banker) stake is returned, Tie pays. Pair = the hand's first two cards have the same rank.
//            Score = the WINNING hand's total. On a tie the provider's score is 0, so every Score bet loses
//            (real rounds: an 8-8 tie and a 7-7 tie both gave "Tie Game#-#0").
//   BANKER (provider rules page): "In case of Banker winning, if banker's point sum is equals to 6, then payout will be 50%"
//   -> bankerRule "half6": 1 to 1, but half the profit when Banker wins with a total of 6.
const { parseCard, settleAmount } = require("./_helpers");

const NAT_OF_SID = { 1: "Player", 2: "Banker", 3: "Tie", 4: "Player Pair", 5: "Banker Pair", 6: "Score 1-4", 7: "Score 5-6", 8: "Score 7", 9: "Score 8", 10: "Score 9" };
const MARKET_OF_SID = { 1: "winner", 2: "winner", 3: "winner", 4: "Player Pair", 5: "Banker Pair", 6: "score", 7: "score", 8: "score", 9: "score", 10: "score" };
// Score selections: [lowest, highest] winning score
const SCORE_RANGE_OF_SID = { 6: [1, 4], 7: [5, 6], 8: [7, 7], 9: [8, 8], 10: [9, 9] };
const BANKER_SID = 2;

const knownSid = (item) => NAT_OF_SID[Number(item.sid)] !== undefined && NAT_OF_SID[Number(item.sid)] == String(item.nat).trim();
const baccaratValue = (card) => (card.low >= 10 ? 0 : card.low);

// "8DD,5CC,8CC,7HH,1,JCC" -> { player: [cards], banker: [cards], playerTotal, bankerTotal } or null
function readHands(cardText) {
  const slots = String(cardText || "").split(",").map((slot) => parseCard(slot));
  if (slots.length != 6) return null;
  const player = [slots[0], slots[2], slots[4]];
  const banker = [slots[1], slots[3], slots[5]];
  if (!player[0] || !player[1] || !banker[0] || !banker[1]) return null;
  const total = (hand) => hand.filter((card) => card).reduce((sum, card) => sum + baccaratValue(card), 0) % 10;
  return { player: player.filter((card) => card), banker: banker.filter((card) => card), playerTotal: total(player), bankerTotal: total(banker) };
}

// newdesc -> { winner: "PLAYER" | "BANKER" | "TIE", playerPair, bankerPair, score: 0..9 } or null
function readResult(resultDetails) {
  if (!resultDetails || !resultDetails.newdesc) return null;
  const parts = String(resultDetails.newdesc).split("#").map((part) => part.trim().toUpperCase());
  if (parts.length != 3) return null;
  const winner = { PLAYER: "PLAYER", BANKER: "BANKER", "TIE GAME": "TIE", TIE: "TIE" }[parts[0]];
  if (!winner) return null;
  const win = String(resultDetails.win === undefined ? "" : resultDetails.win);
  if (win != "" && win != { PLAYER: "1", BANKER: "2", TIE: "3" }[winner]) return null; // text and win code disagree

  let playerPair = false;
  let bankerPair = false;
  if (parts[1] != "-") {
    const both = parts[1].includes("BOTH");
    playerPair = both || parts[1].includes("PLAYER");
    bankerPair = both || parts[1].includes("BANKER");
    if (!playerPair && !bankerPair) return null; // unknown pair text
  }
  if (!/^[0-9]$/.test(parts[2])) return null;
  const score = Number(parts[2]);
  // a winner always has a score of 1-9; a tie is given as 0
  if ((winner == "TIE") != (score == 0)) return null;
  return { winner, playerPair, bankerPair, score };
}

function amountFor(bet, outcome, rule) {
  const sid = Number(bet.sid);
  if (sid == 1) return outcome.winner == "TIE" ? 0 : settleAmount(bet, outcome.winner == "PLAYER");
  if (sid == BANKER_SID) {
    // only reachable when bankerRule has been set (the selection is not offered otherwise)
    if (outcome.winner == "TIE") return 0;
    if (outcome.winner != "BANKER") return settleAmount(bet, false);
    if (rule.bankerRule == "flat") return settleAmount(bet, true);
    if (rule.bankerRule == "half6") return settleAmount(bet, true, outcome.score == 6 ? { win: Number(bet.profit) / 2 } : {});
    return null;
  }
  if (sid == 3) return settleAmount(bet, outcome.winner == "TIE");
  if (sid == 4) return settleAmount(bet, outcome.playerPair);
  if (sid == 5) return settleAmount(bet, outcome.bankerPair);
  const range = SCORE_RANGE_OF_SID[sid];
  if (range) return settleAmount(bet, outcome.score >= range[0] && outcome.score <= range[1]);
  return null;
}

const rule = {
  casinoType: "baccarat2",
  eventId: 3033,
  resultNames: [], // the result carries gtype "baccarat", so the result text comes from baccarat.js (same wording)
  backOnly: true,

  // Banker payout rule: "half6" = half profit when Banker wins with a total of 6 (provider rules page).
  // null = Banker is not offered (bets on it are refused); "flat" = always 1 to 1.
  bankerRule: "half6",

  parseFeed(feedData) {
    if (!feedData || !Array.isArray(feedData.t1) || !feedData.t1[0] || !Array.isArray(feedData.t2)) return null;
    const round = feedData.t1[0];
    if (!round.mid || round.mid == "0") return null;
    const cardShown = [round.C1, round.C2, round.C3, round.C4, round.C5, round.C6].some((card) => parseCard(card)); // dealing started
    const selections = feedData.t2
      .filter((item) => knownSid(item) && (Number(item.sid) != BANKER_SID || rule.bankerRule))
      .map((item) => {
        const payout = Number(item.b1) || 0;
        return {
          sid: item.sid,
          nat: item.nat,
          back: payout > 0 ? payout : 0, // the raw feed rate ("to 1" payout); the frontend sends this
          // the bet is stored at decimal odds so the saved profit is stake × b1
          decimalOdds: Math.round((payout + 1) * 100) / 100,
          lay: 0,
          open: String(item.gstatus) == "1" && !cardShown && String(item.mid) == String(round.mid),
          market: MARKET_OF_SID[Number(item.sid)],
        };
      });
    return { roundId: String(round.mid), selections };
  },

  betForOf(selection) {
    return selection.market;
  },

  // winner: Player / Tie both lose when Banker wins (Banker itself is not offered). score: all lose on a tie.
  // The pair bets can simply lose.
  allCanLose(market) {
    if (market == "winner") return !rule.bankerRule;
    return true;
  },

  validateBet(bodyData, selection) {
    if (Number(selection.sid) == BANKER_SID && !rule.bankerRule) return "This bet is not available";
    return NAT_OF_SID[Number(selection.sid)] ? null : "This bet is not available";
  },

  settle(bet) {
    const outcome = readResult(bet.resultDetails);
    if (!outcome) return null;
    return amountFor(bet, outcome, rule);
  },

  showResult(resultData) {
    if (resultData.desc) return String(resultData.desc);
    return { 1: "Player", 2: "Banker", 3: "Tie Game" }[String(resultData.win)] || String(resultData.win);
  },

  // independent: only the cards are used
  expect(bet, result) {
    const hands = readHands(result.cards || result.card);
    if (!hands) return undefined;
    const isPair = (hand) => hand[0].rank == hand[1].rank;
    const winner = hands.playerTotal > hands.bankerTotal ? "PLAYER" : hands.playerTotal < hands.bankerTotal ? "BANKER" : "TIE";
    const outcome = {
      winner,
      playerPair: isPair(hands.player),
      bankerPair: isPair(hands.banker),
      score: winner == "TIE" ? 0 : Math.max(hands.playerTotal, hands.bankerTotal),
    };
    const amount = amountFor(bet, outcome, rule);
    return amount === null ? undefined : amount;
  },

  openFeedForTest(feedData) {
    const copy = JSON.parse(JSON.stringify(feedData));
    ["C1", "C2", "C3", "C4", "C5", "C6"].forEach((key) => { copy.t1[0][key] = "1"; });
    copy.t2.forEach((item) => { item.gstatus = "1"; item.mid = copy.t1[0].mid; if (!(Number(item.b1) > 0)) item.b1 = "1"; });
    return copy;
  },

  cases: [
    { name: "tie: Player stake returned", bet: { sid: 1, playerName: "Player", betType: "L", amount: 100, profit: 100, loss: -100, resultDetails: { win: "3", cards: "KDD,2CC,8DD,6SS,1,1", desc: "Tie Game", newdesc: "Tie Game#-#0" } }, want: 0 },
    { name: "tie: Tie pays 8 to 1", bet: { sid: 3, playerName: "Tie", betType: "L", amount: 100, profit: 800, loss: -100, resultDetails: { win: "3", cards: "KDD,2CC,8DD,6SS,1,1", desc: "Tie Game", newdesc: "Tie Game#-#0" } }, want: 800 },
    { name: "8-8 tie: Score 8 loses (score is 0 on a tie)", bet: { sid: 9, playerName: "Score 8", betType: "L", amount: 100, profit: 300, loss: -100, resultDetails: { win: "3", cards: "KDD,2CC,8DD,6SS,1,1", desc: "Tie Game", newdesc: "Tie Game#-#0" } }, want: -100 },
    { name: "Player wins with 4: Score 1-4 pays 7.5 to 1", bet: { sid: 6, playerName: "Score 1-4", betType: "L", amount: 100, profit: 750, loss: -100, resultDetails: { win: "1", cards: "JHH,5CC,10HH,8DD,4CC,JDD", desc: "Player", newdesc: "Player#-#4" } }, want: 750 },
    { name: "Banker wins with 6: Score 5-6 pays 4 to 1", bet: { sid: 7, playerName: "Score 5-6", betType: "L", amount: 100, profit: 400, loss: -100, resultDetails: { win: "2", cards: "9DD,6SS,ADD,JSS,5HH,1", desc: "Banker", newdesc: "Banker#-#6" } }, want: 400 },
    { name: "Banker wins with 6: Score 7 loses", bet: { sid: 8, playerName: "Score 7", betType: "L", amount: 100, profit: 450, loss: -100, resultDetails: { win: "2", cards: "9DD,6SS,ADD,JSS,5HH,1", desc: "Banker", newdesc: "Banker#-#6" } }, want: -100 },
    { name: "Banker wins with 9: Score 9 pays 2.5 to 1", bet: { sid: 10, playerName: "Score 9", betType: "L", amount: 100, profit: 250, loss: -100, resultDetails: { win: "2", cards: "10CC,JCC,4SS,10DD,2DD,9HH", desc: "Banker", newdesc: "Banker#-#9" } }, want: 250 },
    { name: "Banker wins: Player loses", bet: { sid: 1, playerName: "Player", betType: "L", amount: 100, profit: 100, loss: -100, resultDetails: { win: "2", cards: "10CC,JCC,4SS,10DD,2DD,9HH", desc: "Banker", newdesc: "Banker#-#9" } }, want: -100 },
    { name: "Banker wins with 9: Banker pays 1 to 1", bet: { sid: 2, playerName: "Banker", betType: "L", amount: 100, profit: 100, loss: -100, resultDetails: { win: "2", cards: "10CC,JCC,4SS,10DD,2DD,9HH", desc: "Banker", newdesc: "Banker#-#9" } }, want: 100 },
    { name: "Banker wins with 6: Banker pays half", bet: { sid: 2, playerName: "Banker", betType: "L", amount: 100, profit: 100, loss: -100, resultDetails: { win: "2", cards: "9DD,6SS,ADD,JSS,5HH,1", desc: "Banker", newdesc: "Banker#-#6" } }, want: 50 },
    { name: "Player wins: Banker loses", bet: { sid: 2, playerName: "Banker", betType: "L", amount: 100, profit: 100, loss: -100, resultDetails: { win: "1", cards: "JHH,5CC,10HH,8DD,4CC,JDD", desc: "Player", newdesc: "Player#-#4" } }, want: -100 },
    { name: "tie: Banker stake returned", bet: { sid: 2, playerName: "Banker", betType: "L", amount: 100, profit: 100, loss: -100, resultDetails: { win: "3", cards: "KDD,2CC,8DD,6SS,1,1", desc: "Tie Game", newdesc: "Tie Game#-#0" } }, want: 0 },
    { name: "player pair: Player Pair pays 11 to 1", bet: { sid: 4, playerName: "Player Pair", betType: "L", amount: 100, profit: 1100, loss: -100, resultDetails: { win: "1", cards: "8DD,5CC,8CC,7HH,1,JCC", desc: "Player", newdesc: "Player#Player Pair#6" } }, want: 1100 },
    { name: "player pair: Banker Pair loses", bet: { sid: 5, playerName: "Banker Pair", betType: "L", amount: 100, profit: 1100, loss: -100, resultDetails: { win: "1", cards: "8DD,5CC,8CC,7HH,1,JCC", desc: "Player", newdesc: "Player#Player Pair#6" } }, want: -100 },
    { name: "winner with score 0 (impossible): stake back", bet: { sid: 6, playerName: "Score 1-4", betType: "L", amount: 100, profit: 750, loss: -100, resultDetails: { win: "1", cards: "JHH,5CC,10HH,8DD,4CC,JDD", desc: "Player", newdesc: "Player#-#0" } }, want: 0 },
    { name: "no result details: stake back", bet: { sid: 1, playerName: "Player", betType: "L", amount: 100, profit: 100, loss: -100, result: "1" }, want: 0 },
  ],

  payload: { roundId: "105261123210126", sid: "1", rate: "1", amount: 100, casinoType: "baccarat2", eventId: "3033", betFor: "winner", isLay: false },
  notes: [
    "feed: t1[0].mid = roundId, t2[] = selections (open when gstatus == \"1\")",
    "RATE: t2[].b1 is a \"to 1\" payout (Player 1, Tie 8, Score 1-4 7.5 …). Send rate = b1 as it is (Player \"1\", Tie \"8\", Player / Banker Pair \"11\", Score 1-4 \"7.5\", Score 5-6 \"4\", Score 7 \"4.5\", Score 8 \"3\", Score 9 \"2.5\"); sending b1 + 1 is rejected. The bet is saved at b1 + 1 (decimal), so a win pays amount x b1 — show the possible win as amount x rate, not amount x (rate - 1)",
    "betFor: Player / Banker / Tie (sid 1, 2, 3) -> winner | Score 1-4 … Score 9 (sid 6-10) -> score | Player Pair, Banker Pair (sid 4, 5) -> the selection's own nat",
    "Banker (sid 2): rate = b1 (1). It pays 1 to 1, but only half the profit when Banker wins with a total of 6",
    "back only (no lay)",
    "Tie: Player stake is returned and every Score bet loses (Score = the winning hand's total)",
    "cards: C1, C3, C5 = Player; C2, C4, C6 = Banker",
  ],
};

module.exports = rule;

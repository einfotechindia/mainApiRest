// Baccarat (baccarat, eventId 3044) — 8 decks.
//   feed   : t1[0] = { mid, autotime, C1 … C6 }, t2[] = { sid, nat, b1, gstatus: "1" open | "0" closed }   (no lay)
//            b1 is a "to 1" payout (Player 1, Tie 8, Player Pair 11, Perfect Pair 25, Big 0.54, Small 1.5, Either Pair 5),
//            NOT a decimal rate. The platform works with decimal rates (profit = stake × (rate − 1)),
//            so parseFeed gives back = b1 (what the frontend sends as rate) and decimalOdds = b1 + 1 (what the bet is saved at).
//   result : { win: "1" player | "2" banker | "3" tie, cards: "JDD,QDD,QHH,3SS,8SS,1", desc: "Player", gtype: "baccarat",
//              newdesc: "Banker#Player Pair#No#Yes#Big"   = winner # pair ("-" when none) # perfect pair # either pair # big/small }
//   cards  : C1, C3, C5 = Player (C5 = third card), C2, C4, C6 = Banker; "1" = no card. A = 1, 2-9 = face, 10/J/Q/K = 0, total mod 10.
//   Rules  : Tie -> Player (and Banker) stake is returned, Tie pays. Pair = the hand's first two cards have the same rank.
//            Perfect Pair = a pair of the same suit in either hand. Either Pair = Player Pair or Banker Pair.
//            Small = 4 cards on the table, Big = 5 or 6.
//   BANKER is NOT offered: the feed quotes 1 to 1 like Player, but the provider's rule for it (flat / 5% commission /
//   half payout when Banker wins with 6) cannot be read from the feed or the results. See bankerRule below.
const { parseCard, settleAmount } = require("./_helpers");

const NAT_OF_SID = { 1: "Player", 2: "Banker", 3: "Tie", 4: "Player Pair", 5: "Banker Pair", 6: "Perfect Pair", 7: "Big", 8: "Small", 9: "Either Pair" };
const MARKET_OF_SID = { 1: "winner", 2: "winner", 3: "winner", 4: "Player Pair", 5: "Banker Pair", 6: "Perfect Pair", 7: "bigSmall", 8: "bigSmall", 9: "Either Pair" };
const BANKER_SID = 2;

const knownSid = (item) => NAT_OF_SID[Number(item.sid)] !== undefined && NAT_OF_SID[Number(item.sid)] == String(item.nat).trim();
const baccaratValue = (card) => (card.low >= 10 ? 0 : card.low);

// "JDD,QDD,QHH,3SS,8SS,1" -> { player: [cards], banker: [cards], playerTotal, bankerTotal } or null
function readHands(cardText) {
  const slots = String(cardText || "").split(",").map((slot) => parseCard(slot));
  if (slots.length != 6) return null;
  const player = [slots[0], slots[2], slots[4]];
  const banker = [slots[1], slots[3], slots[5]];
  if (!player[0] || !player[1] || !banker[0] || !banker[1]) return null;
  const total = (hand) => hand.filter((card) => card).reduce((sum, card) => sum + baccaratValue(card), 0) % 10;
  return { player: player.filter((card) => card), banker: banker.filter((card) => card), playerTotal: total(player), bankerTotal: total(banker) };
}

// newdesc -> { winner: "PLAYER" | "BANKER" | "TIE", playerPair, bankerPair, perfectPair, eitherPair, big } or null
function readResult(resultDetails) {
  if (!resultDetails || !resultDetails.newdesc) return null;
  const parts = String(resultDetails.newdesc).split("#").map((part) => part.trim().toUpperCase());
  if (parts.length != 5) return null;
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
  if (!["YES", "NO"].includes(parts[2]) || !["YES", "NO"].includes(parts[3])) return null;
  const perfectPair = parts[2] == "YES";
  const eitherPair = parts[3] == "YES";
  if (eitherPair != (playerPair || bankerPair) || (perfectPair && !eitherPair)) return null; // text contradicts itself
  if (parts[4] != "BIG" && parts[4] != "SMALL") return null;
  return { winner, playerPair, bankerPair, perfectPair, eitherPair, big: parts[4] == "BIG" };
}

function amountFor(bet, outcome, rule) {
  const sid = Number(bet.sid);
  if (sid == 1) return outcome.winner == "TIE" ? 0 : settleAmount(bet, outcome.winner == "PLAYER");
  if (sid == BANKER_SID) {
    // only reachable when bankerRule has been set (the selection is not offered otherwise)
    if (outcome.winner == "TIE") return 0;
    if (outcome.winner != "BANKER") return settleAmount(bet, false);
    if (rule.bankerRule == "flat") return settleAmount(bet, true);
    if (rule.bankerRule == "half6") {
      if (outcome.bankerTotal === undefined) return null;
      return settleAmount(bet, true, outcome.bankerTotal == 6 ? { win: Number(bet.profit) / 2 } : {});
    }
    return null;
  }
  if (sid == 3) return settleAmount(bet, outcome.winner == "TIE");
  if (sid == 4) return settleAmount(bet, outcome.playerPair);
  if (sid == 5) return settleAmount(bet, outcome.bankerPair);
  if (sid == 6) return settleAmount(bet, outcome.perfectPair);
  if (sid == 7) return settleAmount(bet, outcome.big);
  if (sid == 8) return settleAmount(bet, !outcome.big);
  if (sid == 9) return settleAmount(bet, outcome.eitherPair);
  return null;
}

const rule = {
  casinoType: "baccarat",
  eventId: 3044,
  resultNames: [], // the result carries gtype "baccarat" (Baccarat 2 results carry the same gtype)
  backOnly: true,

  // Banker payout rule. null = Banker is not offered (bets on it are refused).
  // Set ONLY after the provider's rule is confirmed: "flat" (always 1 to 1) or "half6" (half profit when Banker wins with a total of 6).
  bankerRule: null,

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

  // bigSmall: exactly one comes. winner: Player / Tie both lose when Banker wins (Banker itself is not offered).
  // The pair bets can simply lose.
  allCanLose(market) {
    if (market == "winner") return !rule.bankerRule;
    return market != "bigSmall";
  },

  validateBet(bodyData, selection) {
    if (Number(selection.sid) == BANKER_SID && !rule.bankerRule) return "This bet is not available";
    return NAT_OF_SID[Number(selection.sid)] ? null : "This bet is not available";
  },

  settle(bet) {
    const outcome = readResult(bet.resultDetails);
    if (!outcome) return null;
    if (Number(bet.sid) == BANKER_SID) {
      const hands = readHands(bet.resultDetails.cards);
      if (hands) outcome.bankerTotal = hands.bankerTotal;
    }
    return amountFor(bet, outcome, rule);
  },

  // also used for Baccarat 2 results (same gtype)
  showResult(resultData) {
    if (resultData.desc) return String(resultData.desc);
    return { 1: "Player", 2: "Banker", 3: "Tie Game" }[String(resultData.win)] || String(resultData.win);
  },

  // independent: only the cards are used
  expect(bet, result) {
    const hands = readHands(result.cards || result.card);
    if (!hands) return undefined;
    const isPair = (hand) => hand[0].rank == hand[1].rank;
    const isPerfect = (hand) => isPair(hand) && hand[0].suit == hand[1].suit;
    const outcome = {
      winner: hands.playerTotal > hands.bankerTotal ? "PLAYER" : hands.playerTotal < hands.bankerTotal ? "BANKER" : "TIE",
      playerPair: isPair(hands.player),
      bankerPair: isPair(hands.banker),
      perfectPair: isPerfect(hands.player) || isPerfect(hands.banker),
      eitherPair: isPair(hands.player) || isPair(hands.banker),
      big: hands.player.length + hands.banker.length > 4,
      bankerTotal: hands.bankerTotal,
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
    { name: "tie: Player stake returned", bet: { sid: 1, playerName: "Player", betType: "L", amount: 100, profit: 100, loss: -100, resultDetails: { win: "3", cards: "2SS,2DD,KDD,JCC,5HH,5SS", desc: "Tie Game", newdesc: "Tie Game#-#No#No#Big" } }, want: 0 },
    { name: "tie: Tie pays 8 to 1", bet: { sid: 3, playerName: "Tie", betType: "L", amount: 100, profit: 800, loss: -100, resultDetails: { win: "3", cards: "2SS,2DD,KDD,JCC,5HH,5SS", desc: "Tie Game", newdesc: "Tie Game#-#No#No#Big" } }, want: 800 },
    { name: "Player wins", bet: { sid: 1, playerName: "Player", betType: "L", amount: 100, profit: 100, loss: -100, resultDetails: { win: "1", cards: "9DD,7CC,JHH,KHH,1,1", desc: "Player", newdesc: "Player#-#No#No#Small" } }, want: 100 },
    { name: "Banker wins: Player loses", bet: { sid: 1, playerName: "Player", betType: "L", amount: 100, profit: 100, loss: -100, resultDetails: { win: "2", cards: "7HH,6CC,8HH,2SS,1,1", desc: "Banker", newdesc: "Banker#-#No#No#Small" } }, want: -100 },
    { name: "Banker bet (not offered) found at settlement: stake back", bet: { sid: 2, playerName: "Banker", betType: "L", amount: 100, profit: 100, loss: -100, resultDetails: { win: "2", cards: "7HH,6CC,8HH,2SS,1,1", desc: "Banker", newdesc: "Banker#-#No#No#Small" } }, want: 0 },
    { name: "4 cards: Small pays 1.5 to 1", bet: { sid: 8, playerName: "Small", betType: "L", amount: 100, profit: 150, loss: -100, resultDetails: { win: "1", cards: "9DD,7CC,JHH,KHH,1,1", desc: "Player", newdesc: "Player#-#No#No#Small" } }, want: 150 },
    { name: "5 cards: Big pays 0.54 to 1", bet: { sid: 7, playerName: "Big", betType: "L", amount: 100, profit: 54, loss: -100, resultDetails: { win: "1", cards: "JDD,QDD,QHH,3SS,8SS,1", desc: "Player", newdesc: "Player#-#No#No#Big" } }, want: 54 },
    { name: "player pair of different suits: Player Pair wins", bet: { sid: 4, playerName: "Player Pair", betType: "L", amount: 100, profit: 1100, loss: -100, resultDetails: { win: "2", cards: "KCC,KSS,KHH,2SS,KCC,4CC", desc: "Banker", newdesc: "Banker#Player Pair#No#Yes#Big" } }, want: 1100 },
    { name: "player pair of different suits: Either Pair wins", bet: { sid: 9, playerName: "Either Pair", betType: "L", amount: 100, profit: 500, loss: -100, resultDetails: { win: "2", cards: "KCC,KSS,KHH,2SS,KCC,4CC", desc: "Banker", newdesc: "Banker#Player Pair#No#Yes#Big" } }, want: 500 },
    { name: "player pair of different suits: Perfect Pair loses", bet: { sid: 6, playerName: "Perfect Pair", betType: "L", amount: 100, profit: 2500, loss: -100, resultDetails: { win: "2", cards: "KCC,KSS,KHH,2SS,KCC,4CC", desc: "Banker", newdesc: "Banker#Player Pair#No#Yes#Big" } }, want: -100 },
    { name: "player pair of different suits: Banker Pair loses", bet: { sid: 5, playerName: "Banker Pair", betType: "L", amount: 100, profit: 1100, loss: -100, resultDetails: { win: "2", cards: "KCC,KSS,KHH,2SS,KCC,4CC", desc: "Banker", newdesc: "Banker#Player Pair#No#Yes#Big" } }, want: -100 },
    { name: "same card twice: Perfect Pair pays 25 to 1", bet: { sid: 6, playerName: "Perfect Pair", betType: "L", amount: 100, profit: 2500, loss: -100, resultDetails: { win: "2", cards: "6SS,JCC,6SS,3HH,8SS,1", desc: "Banker", newdesc: "Banker#Player Pair#Yes#Yes#Big" } }, want: 2500 },
    { name: "unknown pair text: stake back", bet: { sid: 4, playerName: "Player Pair", betType: "L", amount: 100, profit: 1100, loss: -100, resultDetails: { win: "2", cards: "6SS,JCC,6SS,3HH,8SS,1", desc: "Banker", newdesc: "Banker#Pair#Yes#Yes#Big" } }, want: 0 },
    { name: "no result details: stake back", bet: { sid: 1, playerName: "Player", betType: "L", amount: 100, profit: 100, loss: -100, result: "1" }, want: 0 },
  ],

  payload: { roundId: "104261123210128", sid: "1", rate: "1", amount: 100, casinoType: "baccarat", eventId: "3044", betFor: "winner", isLay: false },
  notes: [
    "feed: t1[0].mid = roundId, t2[] = selections (open when gstatus == \"1\")",
    "RATE: t2[].b1 is a \"to 1\" payout (Player 1, Tie 8, Big 0.54 …). Send rate = b1 as it is (Player \"1\", Tie \"8\", Player Pair \"11\", Perfect Pair \"25\", Big \"0.54\", Small \"1.5\", Either Pair \"5\"); sending b1 + 1 is rejected. The bet is saved at b1 + 1 (decimal), so a win pays amount x b1 — show the possible win as amount x rate, not amount x (rate - 1)",
    "betFor: Player / Tie (sid 1, 3) -> winner | Big / Small (sid 7, 8) -> bigSmall | Player Pair, Banker Pair, Perfect Pair, Either Pair (sid 4, 5, 6, 9) -> the selection's own nat",
    "Banker (sid 2) is NOT available for betting — hide or disable it (the provider's Banker payout rule is not confirmed)",
    "back only (no lay)",
    "Tie: Player stake is returned. Small = 4 cards dealt, Big = 5 or 6. Perfect Pair = same rank and same suit in one hand's first two cards",
    "cards: C1, C3, C5 = Player; C2, C4, C6 = Banker",
  ],
};

module.exports = rule;

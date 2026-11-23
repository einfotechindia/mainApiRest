// 29Card Baccarat (casinoType teensin, eventId 3012) — deck of 29 cards: 2-8 of every suit and the 9 of spades.
// Cards alternate Player A, Player B (A = 1st, 3rd, 5th card). Points = last digit of the sum of the 3 cards; more points wins.
//   feed   : data.sub[] = { sid, nat, b, l, gstatus: "OPEN"|"SUSPENDED", subtype }, round = data.mid, cards = data.card
//   result : { rdesc: "Player A  (A: 3 | B: 3)#Player A#Player A  |  Player B#B : Flush#Yes", card: "9SS,3DD,7DD,8DD,7SS,2CC", win: "1", ename: "29Card Baccarat" }
//            rdesc = winner (points) # High Card winner # who has a pair ("-" = nobody) # Color Plus # Lucky 9 (Yes / No)
// Color Plus A / B pays by the table shown on the reference site's page ("Color Plus Rules"): Straight 1 to 2, Flush 1 to 5,
// Trio 1 to 20, Straight Flush 1 to 30 (taken as profit = stake x that number); any other hand loses. The hand is the
// one the provider names in rdesc ("A : Straight"); the feed rate (2) is not what is paid.
const { parseCards, settleAmount, rdescParts, stakeOf } = require("./_helpers");

const BLOCKED_SUBTYPES = [];
const COLOR_PLUS_PAYS = { Straight: 2, Flush: 5, Trio: 20, "Straight Flush": 30 };
// "A : Straight" / "A : Flush  |  B : Trio" / "-" -> { "Player A": "Straight" }; unknown wording -> null
const colorPlusHands = (text) => {
  const hands = {};
  const entries = String(text || "").split("|").map((entry) => entry.trim()).filter((entry) => entry && entry != "-");
  for (const entry of entries) {
    const match = entry.match(/^([AB]) : (.+)$/);
    if (!match || !COLOR_PLUS_PAYS[match[2].trim()]) return null;
    hands["Player " + match[1]] = match[2].trim();
  }
  return hands;
};
const PLAYERS = ["Player A", "Player B"];
// "Pair A" -> "Player A"
const playerOf = (bet) => {
  const match = String(bet.playerName || "").match(/\b([AB])$/);
  return match ? "Player " + match[1] : null;
};
// "Player A  |  Player B" -> ["Player A", "Player B"]; "-" -> []; anything else -> null
const playersIn = (text) => {
  const names = String(text || "").split("|").map((name) => name.trim()).filter((name) => name && name != "-");
  return names.every((name) => PLAYERS.includes(name)) ? names : null;
};

module.exports = {
  casinoType: "teensin",
  eventId: 3012,
  resultNames: ["29Card Baccarat", "29 Card Baccarat"],
  backOnly: false, // Lucky 9 has a lay rate

  parseFeed(feedData) {
    if (!feedData || !Array.isArray(feedData.sub)) return null;
    return {
      roundId: String(feedData.mid),
      selections: feedData.sub
        .filter((item) => item.subtype && !BLOCKED_SUBTYPES.includes(item.subtype))
        .map((item) => ({
          sid: item.sid,
          nat: item.nat,
          back: Number(item.b) || 0,
          lay: Number(item.l) || 0,
          open: item.gstatus == "OPEN",
          market: item.subtype,
        })),
    };
  },

  betForOf(selection) {
    return selection.market;
  },

  allCanLose() {
    return true;
  },

  validateBet(bodyData, selection) {
    if (BLOCKED_SUBTYPES.includes(selection.market)) return "This bet is not available";
    return null;
  },

  settle(bet) {
    const result = bet.resultDetails || {};
    const parts = rdescParts(result);
    if (parts.length != 5) return null;
    const key = String(bet.betFor);

    if (key == "lucky9") {
      if (parts[4] != "Yes" && parts[4] != "No") return null;
      return settleAmount(bet, parts[4] == "Yes");
    }

    const player = playerOf(bet);
    if (!player) return null;

    if (key == "teensin") {
      const winner = result.win == "1" ? "Player A" : result.win == "2" ? "Player B" : null;
      if (!winner || !parts[0].startsWith(winner + " ")) return null; // win and text must agree
      return settleAmount(bet, player == winner);
    }
    if (key == "highcard") {
      const names = playersIn(parts[1]);
      if (!names || names.length != 1) return null; // no single High Card winner named -> stake back
      return settleAmount(bet, names[0] == player);
    }
    if (key == "pair") {
      if (parts[2] == "") return null;
      const names = playersIn(parts[2]);
      if (!names) return null;
      return settleAmount(bet, names.includes(player));
    }
    if (key == "colorplus") {
      if (parts[3] == "" || bet.betType != "L") return null;
      const hands = colorPlusHands(parts[3]);
      if (!hands) return null; // a hand name this file does not know: stake back
      const hand = hands[player];
      return settleAmount(bet, !!hand, { win: stakeOf(bet) * (hand ? COLOR_PLUS_PAYS[hand] : 0), lose: -stakeOf(bet) });
    }
    return null;
  },

  showResult(resultData) {
    return rdescParts(resultData)[0] || resultData.win;
  },

  // ───────── tests ─────────
  expect(bet, result) {
    const cards = parseCards(result.card);
    if (cards.length != 6) return undefined;
    const key = String(bet.betFor);
    if (key == "lucky9") return settleAmount(bet, cards.some((card) => card.rank == "9"));

    const hands = { "Player A": [cards[0], cards[2], cards[4]], "Player B": [cards[1], cards[3], cards[5]] };
    const player = playerOf(bet);
    const other = player == "Player A" ? "Player B" : "Player A";
    if (!player) return undefined;
    const points = (hand) => hand.reduce((sum, card) => sum + card.low, 0) % 10;
    const top = (hand) => Math.max(...hand.map((card) => card.low));

    if (key == "teensin") {
      if (points(hands[player]) == points(hands[other])) return undefined; // equal points: provider's tie-break
      return settleAmount(bet, points(hands[player]) > points(hands[other]));
    }
    if (key == "highcard") {
      if (top(hands[player]) == top(hands[other])) return undefined; // same top rank: provider's tie-break
      return settleAmount(bet, top(hands[player]) > top(hands[other]));
    }
    if (key == "pair") {
      const ranks = new Set(hands[player].map((card) => card.rank)).size;
      if (ranks == 1) return undefined; // three of a kind: provider decides whether it counts as a pair
      return settleAmount(bet, ranks == 2);
    }
    if (key == "colorplus") {
      // independent: the hand worked out from the three cards
      if (bet.betType != "L") return 0;
      const hand = hands[player];
      const values = hand.map((card) => card.low).sort((x, y) => x - y);
      const sameSuit = hand.every((card) => card.suit == hand[0].suit);
      const sameRank = values[0] == values[2];
      const inRow = values[0] + 1 == values[1] && values[1] + 1 == values[2];
      const times = sameRank ? 20 : inRow && sameSuit ? 30 : sameSuit ? 5 : inRow ? 2 : 0;
      return times ? Math.abs(bet.amount) * times : -Math.abs(bet.amount);
    }
    return undefined;
  },

  openFeedForTest(feedData) {
    const copy = JSON.parse(JSON.stringify(feedData));
    copy.sub.forEach((item) => { item.gstatus = "OPEN"; if (!(item.b > 0)) item.b = 1.98; });
    return copy;
  },

  cases: [
    { name: "equal points: provider's winner is used", bet: { sid: 2, playerName: "Player B", betFor: "teensin", betType: "L", amount: 100, profit: 98, loss: -100, resultDetails: { rdesc: "Player A  (A: 7 | B: 7)#Player A#Player B#-#No", card: "7HH,3CC,2CC,7CC,8CC,7SS", win: "1" } }, want: -100 },
    { name: "win and text disagree: stake back", bet: { sid: 1, playerName: "Player A", betFor: "teensin", betType: "L", amount: 100, profit: 98, loss: -100, resultDetails: { rdesc: "Player B  (A: 4 | B: 7)#Player A#Player B#-#No", card: "2SS,5HH,5SS,6SS,7CC,6DD", win: "1" } }, want: 0 },
    { name: "both have a pair: Pair B wins too", bet: { sid: 6, playerName: "Pair B", betFor: "pair", betType: "L", amount: 100, profit: 225, loss: -100, resultDetails: { rdesc: "Player A  (A: 2 | B: 1)#Player A#Player A  |  Player B#-#No", card: "8DD,3HH,7HH,4HH,7DD,4SS", win: "1" } }, want: 225 },
    { name: "nobody has a pair", bet: { sid: 5, playerName: "Pair A", betFor: "pair", betType: "L", amount: 100, profit: 225, loss: -100, resultDetails: { rdesc: "Player A  (A: 5 | B: 3)#Player B#-#B : Flush#Yes", card: "7HH,6SS,2CC,8SS,6HH,9SS", win: "1" } }, want: -100 },
    { name: "High Card without a single winner: stake back", bet: { sid: 3, playerName: "High Card A", betFor: "highcard", betType: "L", amount: 100, profit: 98, loss: -100, resultDetails: { rdesc: "Player A  (A: 5 | B: 3)#-#-#-#No", card: "7HH,6SS,2CC,7SS,6HH,3SS", win: "1" } }, want: 0 },
    { name: "Lucky 9 lay wins when no 9 came", bet: { sid: 9, playerName: "Lucky 9", betFor: "lucky9", betType: "K", amount: 100, profit: 100, loss: -410, resultDetails: { rdesc: "Player A  (A: 6 | B: 2)#Player B#Player A#-#No", card: "4CC,7CC,6DD,3SS,6HH,2DD", win: "1" } }, want: 100 },
    { name: "Lucky 9 lay loses when the 9 came", bet: { sid: 9, playerName: "Lucky 9", betFor: "lucky9", betType: "K", amount: 100, profit: 100, loss: -410, resultDetails: { rdesc: "Player A  (A: 3 | B: 3)#Player A#Player A#-#Yes", card: "9SS,3DD,7DD,8DD,7SS,2CC", win: "1" } }, want: -410 },
  ],

  payload: { roundId: "137261123210035", sid: "5", rate: "3.25", amount: 100, casinoType: "teensin", eventId: "3012", betFor: "pair", isLay: false },
  notes: [
    "betFor = sub[].subtype (teensin for Player A / Player B, highcard for High Card A / B, pair for Pair A / B, lucky9 for Lucky 9)",
    "Player A / B, High Card A / B and Pair A / B are back only; Lucky 9 has back (isLay false) and lay (isLay true)",
    "Color Plus A / B: betFor 'colorplus', back only, rate = sub.b (2). It pays by the table, not by the rate: Straight 2x, Flush 5x, Trio 20x, Straight Flush 30x the amount; any other hand loses the amount",
    "Pair A and Pair B can both win in the same round",
    "Lucky 9 wins when the 9 of spades is among the 6 cards",
  ],
};

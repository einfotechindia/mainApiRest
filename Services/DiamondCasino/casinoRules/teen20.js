// 20-20 Teenpatti (teen20, eventId 3030) — Player A against Player B, three cards each; every bet closes before the cards.
//   feed   : { t1: [{ mid, autotime, C1 … C6 }], t2: [{ mid, nation, sid, rate, gstatus: "1" open | "0" closed, min, max }] }
//              sid 1 Player A, 3 Player B | 2 Pair plus A, 4 Pair plus B | 5 3 Baccarat A, 6 3 Baccarat B |
//              7 Black A, 8 Red A, 9 Black B, 10 Red B | 11 Total A, 12 Total B          (back only)
//   result : { win: "1" Player A | "3" Player B | "0" tie, cards: "QDD,3DD,5HH,2SS,KCC,8HH" (A, B, A, B, A, B), gtype: "teen20",
//              newdesc: "Player A#Player A(High Baccarat)~(A : 5 | B : 3)#Player A (A : 30  |  B : 13)#A : Pair  |  B : Flush#A : Black  |  B : Red" }
//            newdesc = winner # 3 Baccarat winner # Total winner (or "Tie") # Pair plus hands # colour of each hand
//   Suits in this (older t1 / t2) feed: HH = spade, CC = club (black) | DD = heart, SS = diamond (red).
// Rules (provider rules page):
//   Pair plus pays by the hand, not by the rate: Pair 1x, Flush 4x, Straight 6x, Trio 30x, Straight Flush 40x the stake.
//   3 Baccarat: trio first, then three face cards, then the higher last digit of the total (ties by the provider's own rule):
//     the winner is always taken from the result text.
//   Total: sum of the three cards (A = 1 … K = 13); equal totals: half of the stake is lost.
//   Colour of a hand: the colour of at least two of its cards.
//   Main bet on a tie (win "0"): half of the stake is lost (kept from the older code).
// The older code settled every selection by "sid == win", so only Player A / Player B were ever paid.
const { parseCard, parseCards, teenpattiScore, teenpattiHandName, compareScores, settleAmount, stakeOf } = require("./_helpers");

const NAME_OF_SID = { 1: "Player A", 2: "Pair plus A", 3: "Player B", 4: "Pair plus B", 5: "3 Baccarat A", 6: "3 Baccarat B", 7: "Black A", 8: "Red A", 9: "Black B", 10: "Red B", 11: "Total A", 12: "Total B" };
const MARKET_OF_SID = { 1: "odds", 3: "odds", 2: "Pair plus A", 4: "Pair plus B", 5: "baccarat", 6: "baccarat", 7: "colorA", 8: "colorA", 9: "colorB", 10: "colorB", 11: "total", 12: "total" };
const SIDE_OF_SID = { 1: "A", 3: "B", 2: "A", 4: "B", 5: "A", 6: "B", 7: "A", 8: "A", 9: "B", 10: "B", 11: "A", 12: "B" };
const PAIR_PLUS_PAYS = { PAIR: 1, FLUSH: 4, STRAIGHT: 6, TRIO: 30, "STRAIGHT FLUSH": 40 };
const RED_SUITS = ["DD", "SS"];
const sideOfText = (text) => {
  const value = String(text || "").trim().toUpperCase();
  if (value.startsWith("PLAYER A")) return "A";
  if (value.startsWith("PLAYER B")) return "B";
  if (value.startsWith("TIE")) return "TIE";
  return null;
};
// "A : Pair  |  B : Flush" -> { A: "PAIR", B: "FLUSH" }; "" -> {}; unknown wording -> null
const handsOfText = (text) => {
  const hands = {};
  for (const entry of String(text || "").split("|").map((value) => value.trim()).filter((value) => value)) {
    const match = entry.toUpperCase().match(/^([AB])\s*:\s*([A-Z ]+)$/);
    if (!match || !PAIR_PLUS_PAYS[match[2].trim()]) return null;
    hands[match[1]] = match[2].trim();
  }
  return hands;
};
// "A : Black  |  B : Red" -> { A: "BLACK", B: "RED" } or null
const coloursOfText = (text) => {
  const colours = {};
  for (const entry of String(text || "").split("|").map((value) => value.trim())) {
    const match = entry.toUpperCase().match(/^([AB])\s*:\s*(BLACK|RED)$/);
    if (!match) return null;
    colours[match[1]] = match[2];
  }
  return colours.A && colours.B ? colours : null;
};

// outcome = { winner: "A" | "B" | "TIE" | null, baccarat: "A" | "B" | null, total: "A" | "B" | "TIE" | null, hands: {} | null, colours: {} | null }
function amountFor(bet, outcome) {
  const sid = Number(bet.sid);
  const side = SIDE_OF_SID[sid];
  if (!side || bet.betType != "L") return null;
  if (sid == 1 || sid == 3) {
    if (!outcome.winner) return null;
    if (outcome.winner == "TIE") return -stakeOf(bet) / 2;
    return settleAmount(bet, outcome.winner == side);
  }
  if (sid == 2 || sid == 4) {
    if (!outcome.hands) return null;
    const pays = PAIR_PLUS_PAYS[outcome.hands[side]];
    return settleAmount(bet, !!pays, { win: stakeOf(bet) * (pays || 0), lose: -stakeOf(bet) });
  }
  if (sid == 5 || sid == 6) {
    if (outcome.baccarat != "A" && outcome.baccarat != "B") return null;
    return settleAmount(bet, outcome.baccarat == side);
  }
  if (sid >= 7 && sid <= 10) {
    if (!outcome.colours) return null;
    return settleAmount(bet, outcome.colours[side] == (sid == 7 || sid == 9 ? "BLACK" : "RED"));
  }
  if (sid == 11 || sid == 12) {
    if (!outcome.total) return null;
    if (outcome.total == "TIE") return -stakeOf(bet) / 2;
    return settleAmount(bet, outcome.total == side);
  }
  return null;
}

module.exports = {
  casinoType: "teen20",
  eventId: 3030,
  resultNames: [],
  backOnly: true,

  parseFeed(feedData) {
    if (!feedData || !Array.isArray(feedData.t1) || !feedData.t1[0] || !Array.isArray(feedData.t2)) return null;
    const round = feedData.t1[0];
    if (!round.mid || round.mid == "0") return null;
    const cardShown = [round.C1, round.C2, round.C3, round.C4, round.C5, round.C6].some((card) => parseCard(card));
    const selections = feedData.t2
      .filter((item) => NAME_OF_SID[Number(item.sid)] && String(item.nation === undefined ? item.nat : item.nation).trim().toLowerCase() == NAME_OF_SID[Number(item.sid)].toLowerCase())
      .map((item) => ({
        sid: item.sid,
        nat: NAME_OF_SID[Number(item.sid)],
        back: Number(item.rate) || 0,
        lay: 0,
        open: String(item.gstatus) == "1" && !cardShown && String(item.mid) == String(round.mid),
        market: MARKET_OF_SID[Number(item.sid)],
      }));
    return { roundId: String(round.mid), selections };
  },

  betForOf(selection) {
    return selection.market;
  },

  // equal hands / equal totals: both sides lose (half); a Pair plus bet is alone in its market; baccarat is decided by the provider
  allCanLose(market) {
    return market != "colorA" && market != "colorB";
  },

  validateBet(bodyData, selection) {
    return NAME_OF_SID[Number(selection.sid)] ? null : "This bet is not available";
  },

  settle(bet) {
    // the older manual result screen saves only the win code on the bet (bet.result): enough for Player A / Player B
    const result = bet.resultDetails || (bet.result !== undefined && bet.result !== null && String(bet.result) !== "" ? { win: bet.result } : null);
    if (!result) return null;
    const win = String(result.win === undefined ? "" : result.win);
    const parts = String(result.newdesc || "").split("#").map((part) => part.trim());
    const hasText = parts.length == 5;
    let winner = { 1: "A", 3: "B", 0: "TIE" }[win] || null;
    // when the text is there it must name the same winner as the win code
    if (hasText && winner && winner != "TIE" && sideOfText(parts[0]) != winner) winner = null;
    return amountFor(bet, {
      winner,
      baccarat: hasText ? sideOfText(parts[1]) : null,
      total: hasText ? sideOfText(parts[2]) : null,
      hands: hasText ? handsOfText(parts[3]) : null,
      colours: hasText ? coloursOfText(parts[4]) : null,
    });
  },

  showResult(resultData) {
    return { 1: "player A", 3: "player B" }[String(resultData.win)] || "Tie";
  },

  // independent: only the cards
  expect(bet, result) {
    const cards = parseCards(result.cards || result.card);
    if (cards.length != 6) return undefined;
    const hands = { A: [cards[0], cards[2], cards[4]], B: [cards[1], cards[3], cards[5]] };
    const sid = Number(bet.sid);
    if (sid == 1 || sid == 3) {
      const compared = compareScores(teenpattiScore(hands.A), teenpattiScore(hands.B));
      if (compared == 0) return undefined; // provider's call
      return amountFor(bet, { winner: compared > 0 ? "A" : "B" });
    }
    if (sid == 2 || sid == 4) {
      const names = {};
      ["A", "B"].forEach((side) => { const name = teenpattiHandName(hands[side]); if (PAIR_PLUS_PAYS[name]) names[side] = name; });
      // the provider does not count K-A-2 as a straight and its A-2-3 / Q-K-A reading is its own: leave ace-high runs to it
      const hand = hands[SIDE_OF_SID[sid]];
      if (hand.some((card) => card.rank == "A") && ["STRAIGHT", "STRAIGHT FLUSH"].includes(teenpattiHandName(hand))) return undefined;
      return amountFor(bet, { hands: names });
    }
    if (sid == 5 || sid == 6) {
      const special = (hand) => hand.every((card) => card.rank == hand[0].rank) || hand.every((card) => card.low >= 11);
      const points = (hand) => hand.reduce((sum, card) => sum + (card.low >= 10 ? 0 : card.low), 0) % 10;
      if (special(hands.A) || special(hands.B) || points(hands.A) == points(hands.B)) return undefined;
      return amountFor(bet, { baccarat: points(hands.A) > points(hands.B) ? "A" : "B" });
    }
    if (sid >= 7 && sid <= 10) {
      const colourOf = (hand) => (hand.filter((card) => RED_SUITS.includes(card.suit)).length >= 2 ? "RED" : "BLACK");
      return amountFor(bet, { colours: { A: colourOf(hands.A), B: colourOf(hands.B) } });
    }
    if (sid == 11 || sid == 12) {
      const total = (hand) => hand.reduce((sum, card) => sum + card.low, 0);
      return amountFor(bet, { total: total(hands.A) == total(hands.B) ? "TIE" : total(hands.A) > total(hands.B) ? "A" : "B" });
    }
    return undefined;
  },

  openFeedForTest(feedData) {
    const copy = JSON.parse(JSON.stringify(feedData));
    ["C1", "C2", "C3", "C4", "C5", "C6"].forEach((key) => { copy.t1[0][key] = "1"; });
    copy.t2.forEach((item) => { item.gstatus = "1"; item.mid = copy.t1[0].mid; if (!(Number(item.rate) > 0)) item.rate = "1.98"; });
    return copy;
  },

  cases: (() => {
    const text = "Player B#Player A(High Baccarat)~(A : 8 | B : 4)#Player B (A : 8  |  B : 14)#A : Pair  |  B : Flush#A : Black  |  B : Red";
    const won = { win: "3", cards: "ACC,3SS,AHH,4SS,6CC,7SS", newdesc: text, gtype: "teen20" };
    const bet = (sid, resultDetails = won, profit = 98) => ({ sid, playerName: NAME_OF_SID[sid], betFor: MARKET_OF_SID[sid], betType: "L", amount: 100, profit, loss: -100, resultDetails });
    return [
      { name: "Player B wins", bet: bet(3), want: 98 },
      { name: "Player A loses", bet: bet(1), want: -100 },
      { name: "Pair plus A, a pair: 1x (the older code paid this as a loss)", bet: bet(2), want: 100 },
      { name: "Pair plus B, a flush: 4x", bet: bet(4), want: 400 },
      { name: "3 Baccarat A wins", bet: bet(5), want: 98 },
      { name: "3 Baccarat B loses", bet: bet(6), want: -100 },
      { name: "Black A wins", bet: bet(7), want: 98 },
      { name: "Red A loses", bet: bet(8), want: -100 },
      { name: "Red B wins", bet: bet(10), want: 98 },
      { name: "Total B wins", bet: bet(12), want: 98 },
      { name: "Total A loses", bet: bet(11), want: -100 },
      { name: "Pair plus A, nothing: stake lost", bet: bet(2, { ...won, newdesc: "Player B#Player A(High Baccarat)~(A : 8 | B : 4)#Player B (A : 8  |  B : 14)##A : Black  |  B : Red" }), want: -100 },
      { name: "equal totals: Total loses half", bet: bet(11, { ...won, newdesc: "Player B#Player A(High Point Card)~(A : 9 | B : 9)#Tie (A : 19  |  B : 19)##A : Red  |  B : Black" }), want: -50 },
      { name: "tie (win 0): main bet loses half", bet: bet(1, { win: "0", cards: "ACC,ASS,KHH,KDD,QCC,QSS", gtype: "teen20" }), want: -50 },
      { name: "only the win code (older manual result): main bet settles", bet: bet(1, { win: "1", gtype: "teen20" }), want: 98 },
      { name: "only the win code: side bet gets the stake back", bet: bet(5, { win: "1", gtype: "teen20" }), want: 0 },
      { name: "text and win code name different winners: stake back", bet: bet(1, { ...won, win: "1" }), want: 0 },
      { name: "older manual result (only bet.result): main bet settles", bet: { sid: 1, playerName: "Player A", betFor: "odds", betType: "L", amount: 100, profit: 98, loss: -100, result: "1" }, want: 98 },
      { name: "nothing at all: stake back", bet: { sid: 1, playerName: "Player A", betFor: "odds", betType: "L", amount: 100, profit: 98, loss: -100 }, want: 0 },
    ];
  })(),

  payload: { roundId: "102261124014429", sid: "1", rate: "1.98", amount: 100, casinoType: "teen20", eventId: "3030", betFor: "odds", isLay: false },
  notes: [
    "feed: t1[0].mid = roundId, t2[] = selections (name in nation, rate in rate, open when gstatus == \"1\")",
    "betFor by sid: 1, 3 (Player A / B) odds | 2 'Pair plus A' | 4 'Pair plus B' | 5-6 baccarat | 7-8 colorA | 9-10 colorB | 11-12 total",
    "back only (no lay)",
    "Pair plus pays by the hand, not by the rate: Pair 1x, Flush 4x, Straight 6x, Trio 30x, Straight Flush 40x the amount; nothing -> the amount is lost",
    "Total: equal totals -> half of the amount is lost. Main bet on a tie -> half of the amount is lost",
    "suit letters in this feed: HH = spade, CC = club (black), DD = heart, SS = diamond (red)",
  ],
};

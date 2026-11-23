// "Cards only" manual result for the casinos that are settled by the older code in
// Controllers/diamondCasino/diamondResult.Controller.js (selectionResult), which reads the provider's result fields.
//
// Each builder turns the picked cards into the SAME fields the provider sends for that casino (win and the text the
// settlement reads). The bets are then settled by the unchanged older code, exactly as after a provider result.
// test/casino/cardFormLegacy.test.js rebuilds the provider's last real results from their cards and requires the
// built fields to be identical; a casino whose builder does not reproduce them is not offered.
//
// A builder throws Undecided when the cards alone do not fix the result (equal hands, a value whose provider wording
// was never seen, …): that round must be given with the full form.
//
//   ctx.cards : parsed cards in slot order (null = empty slot)   { rank, low (A = 1 … K = 13), high (A = 14), suit: "spade"|"heart"|"diamond"|"club", code }
//   ctx.codes : the same cards as provider codes ("KDD"), "1" for an empty slot
//   ctx.win   : winner picked by the operator (only where the form has one)
const { teenpattiScore, teenpattiHandName, compareScores } = require("../casinoRules/_helpers");

class Undecided extends Error {}
const undecided = (message) => { throw new Undecided(message); };

const ALL_RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
const slot = (label, optional = false) => ({ label, optional });
const alternate = (count, first, second) => Array.from({ length: count }, (_, index) => slot(`${index % 2 == 0 ? first : second} ${Math.floor(index / 2) + 1}`));
const numbered = (count, label, requiredCount) => Array.from({ length: count }, (_, index) => slot(`${label} ${index + 1}`, index >= requiredCount));

const isRed = (card) => card.suit == "heart" || card.suit == "diamond";
const colour = (card) => (isRed(card) ? "Red" : "Black");
const oddEven = (card) => (card.low % 2 == 1 ? "Odd" : "Even");
const SUIT_WORD = { spade: "Spade", heart: "Heart", diamond: "Diamond", club: "Club" };
const sumLow = (cards) => cards.reduce((sum, card) => sum + card.low, 0);
const baccarat = (cards) => cards.reduce((sum, card) => sum + (card.low >= 10 ? 0 : card.low), 0) % 10;
// the helpers' teenpatti code wants { high, suit } with any consistent suit value
const hand = (cards) => cards.map((card) => ({ high: card.high, suit: card.suit }));
const handA = (cards) => [cards[0], cards[2], cards[4]];
const handB = (cards) => [cards[1], cards[3], cards[5]];
// 1 = Player A, -1 = Player B; equal hands cannot be decided from the cards
const teenpattiWinner = (cards) => {
  const result = compareScores(teenpattiScore(hand(handA(cards))), teenpattiScore(hand(handB(cards))));
  if (result == 0) undecided("Both hands are equal: the provider decides this round");
  return result > 0 ? "A" : "B";
};
// majority colour of a 3 card hand
const handColour = (cards) => (cards.filter(isRed).length >= 2 ? "Red" : "Black");
const PAIR_PLUS = { PAIR: "Pair", FLUSH: "Flush", STRAIGHT: "Straight", TRIO: "Trio", "STRAIGHT FLUSH": "Straight Flush" };
const pairPlusText = (cards, separator) =>
  [["A", handA(cards)], ["B", handB(cards)]]
    .map(([side, list]) => [side, PAIR_PLUS[teenpattiHandName(hand(list))]])
    .filter(([, name]) => name)
    .map(([side, name]) => `${side} : ${name}`)
    .join(separator);

// ───────── builders ─────────

// 20-20 Teenpatti B / C: "winner#3 baccarat#total#pair plus#colours"
const teen20bc = ({ cards }) => {
  const winner = teenpattiWinner(cards);
  const pointsA = baccarat(handA(cards));
  const pointsB = baccarat(handB(cards));
  // 3 Baccarat has special hands (a trio, three face cards) and tie rules that the points alone do not give
  const special = (list) => list.every((card) => card.rank == list[0].rank) || list.every((card) => card.low >= 11);
  if (special(handA(cards)) || special(handB(cards))) undecided("3 Baccarat: a trio or three face cards is decided by the provider's own rule");
  if (pointsA == pointsB) undecided("3 Baccarat is equal: the provider's tie rule is needed");
  const totalA = sumLow(handA(cards));
  const totalB = sumLow(handB(cards));
  const totalText = totalA == totalB ? "Tie" : `Player ${totalA > totalB ? "A" : "B"}`;
  return {
    win: winner == "A" ? "1" : "2",
    winnat: `Player ${winner}`,
    rdesc: [
      `Player ${winner}`,
      `Player ${pointsA > pointsB ? "A" : "B"}(High Baccarat)~(A : ${pointsA} | B : ${pointsB})`,
      `${totalText} (A : ${totalA} | B : ${totalB})`,
      pairPlusText(cards, " | "),
      `A : ${handColour(handA(cards))} | B : ${handColour(handB(cards))}`,
    ].join("#"),
  };
};

// Queen / Jack Top Open Teenpatti: "winner#B : Under 21(17)"
const teen4x = ({ cards }) => {
  const winner = teenpattiWinner(cards);
  const total = sumLow(handB(cards));
  if (total == 21) undecided("Player B's total is exactly 21: the provider's wording for it is needed");
  return { win: winner == "A" ? "1" : "2", winnat: `Player ${winner}`, rdesc: `Player ${winner}#B : ${total < 21 ? "Under" : "Over"} 21(${total})` };
};

// plain winner games: rdesc is the winner's name
const winnerOnly = (winnat) => ({ cards }) => {
  const winner = teenpattiWinner(cards);
  return { win: winner == "A" ? "1" : "2", winnat: winnat || `Player ${winner}`, rdesc: `Player ${winner}` };
};

// Teenpatti Poison / Joker 20-20: the first card is the poison / joker card; the winner is picked by the operator
const firstCardGame = ({ cards, win }) => {
  const first = cards[0];
  const winner = win == "1" ? "Player A" : "Player B";
  return { win, winnat: winner, rdesc: [winner, oddEven(first), colour(first), SUIT_WORD[first.suit]].join("#") };
};

const LINES = [["A", "2", "3"], ["4", "5", "6"], ["8", "9", "10"], ["J", "Q", "K"]];
const BOLLYWOOD = (card) => {
  if (card.rank == "A") return card.suit == "spade" ? ["1", "Don"] : ["2", "Amar Akbar Anthony"];
  if (card.suit == "spade") return ["3", "Sahib Bibi Aur Ghulam"];
  if (card.rank == "K") return card.suit == "heart" ? ["5", "Kis Kis Ko Pyaar Karoon"] : ["4", "Dharam Veer"];
  if (card.rank == "Q") return ["5", "Kis Kis Ko Pyaar Karoon"];
  return ["6", "Ghulam"];
};
const baratiOrDulha = (card) => (card.rank == "J" || card.rank == "A" ? "Barati" : "Dulha Dulhan");
const amarAkbarAnthony = (card) => (card.low <= 6 ? ["1", "Amar"] : card.low <= 10 ? ["2", "Akbar"] : ["3", "Anthony"]);

const FORMS = {
  // ── one card ──
  lucky7eu: {
    field: "cards", suits: "old", slots: [slot("Card")],
    build: ({ cards }) => {
      const card = cards[0];
      if (card.low == 7) undecided("Card 7: the provider's wording for a 7 is needed");
      const line = LINES.find((ranks) => ranks.includes(card.rank)).map((rank) => (rank == "A" ? "1" : rank)).join(" ");
      const parts = [card.low < 7 ? "Low Card" : "High Card", oddEven(card), colour(card), card.rank, line];
      return { win: card.low < 7 ? "1" : "2", desc: [parts[0], parts[1], parts[2], `Card ${parts[3]}`, parts[4]].join(" || "), newdesc: parts.join("#") };
    },
  },
  lucky5: {
    field: "card", suits: "usual", ranks: ALL_RANKS.slice(0, 11), slots: [slot("Card")],
    build: ({ cards }) => {
      const card = cards[0];
      const name = card.low == 6 ? "Tie" : card.low < 6 ? "Low Card" : "High Card";
      return { win: card.low == 6 ? "0" : card.low < 6 ? "1" : "2", winnat: name, rdesc: [name, oddEven(card), colour(card), card.rank].join("#") };
    },
  },
  aaa: {
    field: "cards", suits: "old", slots: [slot("Card")],
    build: ({ cards }) => {
      const card = cards[0];
      if (card.low == 7) undecided("Card 7: the provider's wording for a 7 is needed");
      const [win, name] = amarAkbarAnthony(card);
      const underOver = card.low < 7 ? "Under 7" : "Over 7";
      return { win, desc: [name, colour(card), oddEven(card), underOver, `Card ${card.rank}`].join(" | "), newdesc: [name, oddEven(card), colour(card), underOver, card.rank].join("#") };
    },
  },
  aaa2: {
    field: "card", suits: "usual", slots: [slot("Card")],
    build: ({ cards }) => {
      const card = cards[0];
      if (card.low == 7) undecided("Card 7: the provider's wording for a 7 is needed");
      const [win, name] = amarAkbarAnthony(card);
      return { win, winnat: name, rdesc: [name, oddEven(card), colour(card), card.low < 7 ? "Under 7" : "Over 7", card.rank].join("#") };
    },
  },
  btable: {
    field: "cards", suits: "old", ranks: ["A", "J", "Q", "K"], slots: [slot("Card")],
    build: ({ cards }) => {
      const card = cards[0];
      const [win, name] = BOLLYWOOD(card);
      return { win, desc: [name, oddEven(card), colour(card), baratiOrDulha(card), `Card ${card.rank}`].join(" | "), newdesc: [name, card.low % 2 == 1 ? "Yes" : "No", baratiOrDulha(card), colour(card), card.rank].join("#") };
    },
  },
  btable2: {
    field: "card", suits: "usual", ranks: ["A", "J", "Q", "K"], slots: [slot("Card")],
    build: ({ cards }) => {
      const card = cards[0];
      const [win, name] = BOLLYWOOD(card);
      return { win, winnat: name, rdesc: [name, card.low % 2 == 1 ? "Yes" : "No", baratiOrDulha(card), colour(card), card.rank].join("#") };
    },
  },
  cmatch20: {
    field: "cards", suits: "old", ranks: ALL_RANKS.slice(0, 10), slots: [slot("Card")],
    build: ({ cards }) => ({ win: String(cards[0].low), newdesc: String(cards[0].low), desc: "" }),
  },

  // ── cards are all the older code needs ──
  "3cardj": {
    field: "cards", suits: "old", slots: numbered(3, "Card", 3),
    build: ({ cards }) => ({ win: "0", sid: cards.map((card) => card.rank).join(""), newdesc: cards.map((card) => card.rank).join("  "), desc: "" }),
  },
  teenunique: {
    field: "card", suits: "usual", slots: numbered(6, "Card", 6),
    build: () => ({ win: "0", winnat: "Result", rdesc: "Won" }),
  },

  // ── Player A against Player B (cards alternate A, B) ──
  teen3: { field: "card", suits: "usual", slots: alternate(6, "Player A card", "Player B card"), build: winnerOnly() },
  teen33: { field: "card", suits: "usual", slots: alternate(6, "Player A card", "Player B card"), build: winnerOnly() },
  joker1: { field: "card", suits: "usual", slots: alternate(6, "Player A card", "Player B card"), build: winnerOnly("Result") },
  joker120: { field: "card", suits: "usual", slots: alternate(6, "Player A card", "Player B card"), build: winnerOnly("Result") },
  Teen: {
    field: "cards", suits: "old", slots: alternate(6, "Player A card", "Player B card"),
    build: ({ cards }) => ({ win: teenpattiWinner(cards) == "A" ? "1" : "2" }),
  },
  teen41: { field: "card", suits: "usual", slots: alternate(6, "Player A card", "Player B card"), build: teen4x },
  teen42: { field: "card", suits: "usual", slots: alternate(6, "Player A card", "Player B card"), build: teen4x },
  teen20b: { field: "card", suits: "usual", slots: alternate(6, "Player A card", "Player B card"), build: teen20bc },
  teen20c: { field: "card", suits: "usual", slots: alternate(6, "Player A card", "Player B card"), build: teen20bc },

  // ── first card is special, winner picked by the operator ──
  poison: { field: "card", suits: "usual", slots: [slot("Poison card"), ...numbered(6, "Card", 1)], win: { required: true, options: [["1", "Player A"], ["2", "Player B"]], hint: "the winner is not worked out from the cards" }, build: firstCardGame },
  poison20: { field: "card", suits: "usual", slots: [slot("Poison card"), ...numbered(6, "Card", 1)], win: { required: true, options: [["1", "Player A"], ["2", "Player B"]], hint: "the winner is not worked out from the cards" }, build: firstCardGame },
  joker20: { field: "card", suits: "usual", slots: [slot("Joker card"), ...numbered(6, "Card", 6)], win: { required: true, options: [["1", "Player A"], ["2", "Player B"]], hint: "the winner is not worked out from the cards" }, build: firstCardGame },

  // ── other games ──
  mogambo: {
    field: "card", suits: "usual", slots: [slot("Daga / Teja 1"), slot("Daga / Teja 2"), slot("Mogambo")],
    build: ({ cards }) => {
      // Mogambo wins when his card is higher than both of the others (A is the highest); the same rank is decided by
      // the suit (spade > heart > club > diamond), as in casinoRules/mogambo.js. The very same card (several decks) is
      // the provider's call.
      const power = (card) => card.high * 10 + { spade: 4, heart: 3, club: 2, diamond: 1 }[card.suit];
      const best = Math.max(power(cards[0]), power(cards[1]));
      if (power(cards[2]) == best) undecided("Mogambo's card is the same as a Daga / Teja card");
      const mogamboWins = power(cards[2]) > best;
      const name = mogamboWins ? "Mogambo" : "Daga/Teja";
      return { win: mogamboWins ? "1" : "2", winnat: name, rdesc: `${name}#${sumLow(cards)}` };
    },
  },
  race20: {
    field: "cards", suits: "old", ranks: ALL_RANKS.slice(0, 12), slots: numbered(24, "Card", 5),
    build: ({ cards }) => {
      // the suit that gets its 5th card first wins; the deal stops there
      const dealt = cards.filter((card) => card);
      const count = { spade: 0, heart: 0, diamond: 0, club: 0 };
      dealt.forEach((card, index) => {
        if (Object.values(count).some((value) => value >= 5)) undecided(`A suit already had 5 cards before card ${index + 1}`);
        count[card.suit] += 1;
      });
      const winner = Object.keys(count).find((suit) => count[suit] >= 5);
      if (!winner) undecided("No suit has 5 cards yet");
      const points = sumLow(dealt);
      return { win: { spade: "1", heart: "2", club: "3", diamond: "4" }[winner], desc: `${SUIT_WORD[winner]} | Point : ${points} | Cards : ${dealt.length}`, newdesc: `K ${SUIT_WORD[winner]}#${points}#${dealt.length}` };
    },
  },
  abj: {
    field: "cards", suits: "old", slots: [slot("Joker"), ...numbered(50, "Card", 1)],
    build: ({ cards }) => {
      // the first card is the joker; cards then go Bahar, Andar, Bahar, … until one has the joker's rank
      const joker = cards[0];
      const dealt = cards.slice(1).filter((card) => card);
      const hit = dealt.findIndex((card) => card.rank == joker.rank);
      if (hit == -1) undecided("No card of the joker's rank has come yet");
      if (hit != dealt.length - 1) undecided("Cards were picked after the one that matches the joker");
      const side = (hit + 1) % 2 == 1 ? "Bahar" : "Andar";
      return { win: side == "Andar" ? "1" : "2", desc: "", newdesc: [side, SUIT_WORD[joker.suit], oddEven(joker), joker.rank].join("#") };
    },
  },
};

// roulette: the number, two digits, in every field
["roulette11", "roulette12", "roulette13"].forEach((type) => {
  FORMS[type] = {
    field: "card", number: { min: 0, max: 36, label: "Number" },
    build: ({ number }) => {
      const text = String(number).padStart(2, "0");
      return { card: text, win: text, winnat: text, rdesc: text };
    },
  };
});

module.exports = { FORMS, Undecided };

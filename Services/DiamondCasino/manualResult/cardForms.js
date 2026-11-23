// "Cards only" manual result: what the operator picks for a casino, and how it becomes the result object.
//
// A casino is listed here only when its rule file (../casinoRules/<type>.js) can settle every bet from the cards alone
// (rule.expect — the independent calculation that is checked against real provider results by
// test/casino/cardForm.test.js). In this mode the bets are settled by rule.expect, not by the provider's text.
// A bet the cards cannot decide (e.g. equal ranks that the provider separates by suit) makes the whole result
// "undecided": it must then be given with the full form.
//
//   field  : result field that carries the cards ("card" or "cards")
//   slots  : one entry per card position, in the provider's order; optional = may stay empty (sent as "1")
//   suits  : how this casino's results spell the suits
//              usual -> SS spade, HH heart, DD diamond, CC club
//              old   -> HH spade, DD heart, SS diamond, CC club      (the older t1 / t2 games)
//   ranks  : ranks that exist in the game (default A … K)
//   win    : winner picked beside the cards — required = always, otherwise only needed when the cards cannot tell
//   number : the result is a number, not cards (roulette)
const legacy = require("./legacyBuilders");

const ALL_RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
const A_TO_10 = ALL_RANKS.slice(0, 10);
const slot = (label, optional = false) => ({ label, optional });
const alternate = (count, first, second, optionalFrom = count) =>
  Array.from({ length: count }, (_, index) => slot(`${index % 2 == 0 ? first : second} ${Math.floor(index / 2) + 1}`, index >= optionalFrom));

const FORMS = {
  teen1: { field: "card", suits: "usual", slots: [slot("Player"), slot("Dealer")] },
  teen120: { field: "card", suits: "usual", slots: [slot("Player"), slot("Dealer")] },
  teen32: { field: "card", suits: "usual", slots: alternate(6, "Player A card", "Player B card") },
  // has its own rule file since 2026-11-24 (side bets need the full calculation, not just the winner)
  teen20: { field: "cards", suits: "old", slots: alternate(6, "Player A card", "Player B card") },
  teen6: { field: "card", suits: "usual", slots: alternate(6, "Player A card", "Player B card") },
  teensin: { field: "card", suits: "usual", ranks: ["2", "3", "4", "5", "6", "7", "8", "9"], slots: alternate(6, "Player A card", "Player B card") },
  trio: { field: "card", suits: "usual", slots: [slot("Card 1"), slot("Card 2"), slot("Card 3")] },
  trap: { field: "card", suits: "usual", slots: alternate(14, "Player A card", "Player B card", 2) },
  notenum: { field: "card", suits: "usual", ranks: A_TO_10, slots: [1, 2, 3, 4, 5, 6].map((number) => slot(`Card ${number}`)) },
  race17: { field: "card", suits: "usual", slots: [1, 2, 3, 4, 5].map((number) => slot(`Card ${number}`, number > 1)) },
  race2: {
    field: "card", suits: "usual", slots: ["Player A", "Player B", "Player C", "Player D"].map((name) => slot(name)),
    win: { required: false, options: [["1", "Player A"], ["2", "Player B"], ["3", "Player C"], ["4", "Player D"]], hint: "only needed when two players hold the same rank" },
  },
  patti2: {
    field: "card", suits: "usual", slots: alternate(4, "Player A card", "Player B card"),
    win: { required: true, options: [["1", "Player A"], ["2", "Player B"], ["0", "Tie (stake back)"]], hint: "the winner of the main bet is not worked out from the cards" },
  },
  lucky7eu2: { field: "card", suits: "usual", slots: [slot("Card")] },
  lucky7: { field: "cards", suits: "old", slots: [slot("Card")] },
  dt20: { field: "cards", suits: "old", slots: [slot("Dragon"), slot("Tiger")] },
  dt202: { field: "cards", suits: "old", slots: [slot("Dragon"), slot("Tiger")] },
  dt6: { field: "cards", suits: "old", slots: [slot("Dragon"), slot("Tiger")] },
  dtl20: {
    field: "cards", suits: "old", slots: [slot("Dragon"), slot("Tiger"), slot("Lion")],
    win: { required: false, options: [["1", "Dragon"], ["21", "Tiger"], ["41", "Lion"]], hint: "only needed when the highest rank is shared" },
  },
  baccarat: { field: "cards", suits: "old", slots: [slot("Player 1"), slot("Banker 1"), slot("Player 2"), slot("Banker 2"), slot("Player 3", true), slot("Banker 3", true)] },
  baccarat2: { field: "cards", suits: "old", slots: [slot("Player 1"), slot("Banker 1"), slot("Player 2"), slot("Banker 2"), slot("Player 3", true), slot("Banker 3", true)] },
  lottcard: { field: "cards", suits: "old", ranks: A_TO_10, slots: [slot("Card 1"), slot("Card 2"), slot("Card 3")] },
  worli2: { field: "cards", suits: "old", ranks: A_TO_10, slots: [slot("Card 1"), slot("Card 2"), slot("Card 3")] },
  poker20: { field: "cards", suits: "old", slots: [slot("Player A 1"), slot("Player A 2"), slot("Player B 1"), slot("Player B 2"), slot("Board 1"), slot("Board 2"), slot("Board 3"), slot("Board 4"), slot("Board 5")] },
  ourroullete: { field: "card", number: { min: 0, max: 36, label: "Number" } },
};

// Casinos settled by the older code: the picked cards are turned into the provider's own result fields
// (see legacyBuilders.js) and the older code settles the bets as usual. Each entry carries its build().
Object.entries(legacy.FORMS).forEach(([type, form]) => { FORMS[type] = { ...form, legacy: true }; });

// Written but NOT offered yet: the provider's feed for these was empty when the forms were checked (2026-11-24), so they
// could not be compared with real results. Move a name out of this list once "node test/casino/cardForm.test.js <type>" passes.
const NOT_VERIFIED = ["dt202", "dtl20"];
// set by test/casino/cardFormLegacy.test.js results: builders that did not reproduce the provider's real results
const LEGACY_NOT_VERIFIED = [];

const SUIT_CODES = {
  usual: { spade: "SS", heart: "HH", diamond: "DD", club: "CC" },
  old: { spade: "HH", heart: "DD", diamond: "SS", club: "CC" },
};

const get = (casinoType, includeHeld = false) => (!includeHeld && (NOT_VERIFIED.includes(casinoType) || LEGACY_NOT_VERIFIED.includes(casinoType)) ? null : FORMS[casinoType] || null);

// what the panel needs to draw the picker
const describe = (casinoType) => {
  const form = get(casinoType);
  if (!form) return null;
  if (form.number) return { type: "number", number: form.number };
  return {
    type: "cards",
    slots: form.slots,
    ranks: form.ranks || ALL_RANKS,
    suits: Object.entries(SUIT_CODES[form.suits]).map(([name, code]) => ({ name, code })),
    win: form.win ? { required: !!form.win.required, hint: form.win.hint, options: form.win.options.map(([value, label]) => ({ value, label })) } : null,
  };
};

// operator input { slots: ["KDD", "", …], win, number } -> the result fields; throws a readable error on bad input
const build = (casinoType, input, includeHeld = false) => {
  const form = get(casinoType, includeHeld);
  if (!form) throw new Error("This casino has no cards-only form");
  const data = input || {};
  if (form.number && form.legacy) {
    const number = Number(String(data.number === undefined || data.number === null ? "" : data.number).trim());
    if (!Number.isInteger(number) || number < form.number.min || number > form.number.max) throw new Error(`${form.number.label} must be ${form.number.min} to ${form.number.max}`);
    return { ...form.build({ number }), builtForOlderCode: true };
  }
  if (form.number) {
    const number = Number(String(data.number === undefined || data.number === null ? "" : data.number).trim());
    if (!Number.isInteger(number) || number < form.number.min || number > form.number.max) throw new Error(`${form.number.label} must be ${form.number.min} to ${form.number.max}`);
    return { [form.field]: String(number), win: String(number) };
  }
  const ranks = form.ranks || ALL_RANKS;
  const codes = Object.values(SUIT_CODES[form.suits]);
  const given = Array.isArray(data.slots) ? data.slots : [];
  const cards = form.slots.map((position, index) => {
    const value = String(given[index] === undefined || given[index] === null ? "" : given[index]).trim().toUpperCase();
    if (value === "" || value === "1") {
      if (!position.optional) throw new Error(`${position.label} is required`);
      return "1";
    }
    const match = value.match(/^(A|[2-9]|10|J|Q|K)(SS|HH|DD|CC)$/);
    if (!match || !ranks.includes(match[1]) || !codes.includes(match[2])) throw new Error(`${position.label}: "${value}" is not a card of this game`);
    return value;
  });
  if (form.legacy) {
    // an empty position may only be followed by empty positions (cards are dealt in order)
    const firstEmpty = cards.indexOf("1");
    if (firstEmpty != -1 && cards.slice(firstEmpty).some((card) => card != "1")) throw new Error("A card is picked after an empty position");
    let win = "";
    if (form.win) {
      win = String(data.win === undefined || data.win === null ? "" : data.win).trim();
      if (win === "" && form.win.required) throw new Error("Winner is required");
      if (win !== "" && !form.win.options.some(([value]) => value === win)) throw new Error("Winner is not one of the choices");
    }
    const nameOfCode = Object.entries(SUIT_CODES[form.suits]).reduce((all, [name, code]) => ({ ...all, [code]: name }), {});
    const parsed = cards.map((code) => {
      if (code == "1") return null;
      const match = code.match(/^(A|[2-9]|10|J|Q|K)(SS|HH|DD|CC)$/);
      const low = ALL_RANKS.indexOf(match[1]) + 1;
      return { code, rank: match[1], low, high: low == 1 ? 14 : low, suit: nameOfCode[match[2]] };
    });
    return { [form.field]: cards.join(","), ...form.build({ cards: parsed, codes: cards, win }), builtForOlderCode: true };
  }
  const result = { [form.field]: cards.join(",") };
  if (form.win) {
    const win = String(data.win === undefined || data.win === null ? "" : data.win).trim();
    if (win !== "") {
      if (!form.win.options.some(([value]) => value === win)) throw new Error("Winner is not one of the choices");
      result.win = win;
    } else if (form.win.required) {
      throw new Error("Winner is required");
    }
  }
  return result;
};

// "8DD,2CC,1" -> "8♥, 2♣" in this casino's suit spelling (for the result text shown on the bets)
const SYMBOL = { spade: "♠", heart: "♥", diamond: "♦", club: "♣" };
const display = (casinoType, cardText) => {
  const form = get(casinoType);
  if (!form || form.number) return String(cardText === undefined || cardText === null ? "" : cardText);
  const nameOfCode = Object.entries(SUIT_CODES[form.suits]).reduce((all, [name, code]) => ({ ...all, [code]: name }), {});
  return String(cardText || "").split(",").map((card) => card.trim()).filter((card) => card && card != "1")
    .map((card) => { const match = card.match(/^(A|[2-9]|10|J|Q|K)(SS|HH|DD|CC)$/); return match ? match[1] + SYMBOL[nameOfCode[match[2]]] : card; })
    .join(", ");
};

const offered = (type) => !NOT_VERIFIED.includes(type) && !LEGACY_NOT_VERIFIED.includes(type);
module.exports = {
  display, get, describe, build,
  Undecided: legacy.Undecided,
  // rule-file casinos (settled by rule.expect) and older-code casinos (provider fields built from the cards)
  types: () => Object.keys(FORMS).filter((type) => !FORMS[type].legacy && offered(type)),
  legacyTypes: (includeHeld = false) => Object.keys(FORMS).filter((type) => FORMS[type].legacy && (includeHeld || offered(type))),
  notVerified: () => [...NOT_VERIFIED, ...LEGACY_NOT_VERIFIED],
};

// Shared helpers for the rule files in this folder.

// "10HH" -> { rank: "10", suit: "HH", high: 10 (A = 14), low: 10 (A = 1, J = 11, Q = 12, K = 13) }. Invalid -> null.
const RANK_HIGH = { A: 14, K: 13, Q: 12, J: 11 };
function parseCard(card) {
  const match = String(card === undefined || card === null ? "" : card).trim().toUpperCase().match(/^(10|[2-9AJQK])(SS|HH|DD|CC)$/);
  if (!match) return null;
  const high = RANK_HIGH[match[1]] ? RANK_HIGH[match[1]] : Number(match[1]);
  return { rank: match[1], suit: match[2], high, low: match[1] == "A" ? 1 : high, isRed: match[2] == "HH" || match[2] == "DD" };
}

// "KSS,1,8HH" -> parsed cards, skipping the face-down placeholder "1" and empty slots
function parseCards(cards) {
  return String(cards || "").split(",").map((card) => card.trim()).filter((card) => card && card != "1").map(parseCard).filter((card) => card);
}

// Teenpatti score of 3 parsed cards: [category, tie-breakers…]; bigger wins.
// Provider ranking: 6 Pure Sequence > 5 Trail > 4 Sequence > 3 Color > 2 Pair > 1 High Card.
// Sequences: A-K-Q highest, then A-2-3, then K-Q-J … 4-3-2.
function teenpattiScore(cards) {
  if (!cards || cards.length != 3 || cards.some((card) => !card)) return null;
  const values = cards.map((card) => card.high).sort((a, b) => b - a);
  const isSameSuit = cards.every((card) => card.suit == cards[0].suit);
  const isTrail = values[0] == values[2];
  const isAceLow = values[0] == 14 && values[1] == 3 && values[2] == 2;
  const isSequence = !isTrail && ((values[0] - 1 == values[1] && values[1] - 1 == values[2]) || isAceLow);
  if (isSequence) {
    let sequenceRank = values[0];
    if (values[0] == 14 && values[1] == 13) sequenceRank = 15;
    if (isAceLow) sequenceRank = 14;
    return [isSameSuit ? 6 : 4, sequenceRank];
  }
  if (isTrail) return [5, values[0]];
  if (isSameSuit) return [3, ...values];
  if (values[0] == values[1]) return [2, values[0], values[2]];
  if (values[1] == values[2]) return [2, values[1], values[0]];
  return [1, ...values];
}

// "PAIR" | "FLUSH" | "STRAIGHT" | "TRIO" | "STRAIGHT FLUSH" | "HIGH"
function teenpattiHandName(cards) {
  const score = teenpattiScore(cards);
  if (!score) return null;
  return { 6: "STRAIGHT FLUSH", 5: "TRIO", 4: "STRAIGHT", 3: "FLUSH", 2: "PAIR", 1: "HIGH" }[score[0]];
}

// 1 = first bigger, -1 = second bigger, 0 = equal
function compareScores(first, second) {
  for (let index = 0; index < Math.max(first.length, second.length); index++) {
    const a = first[index] ? first[index] : 0;
    const b = second[index] ? second[index] : 0;
    if (a != b) return a > b ? 1 : -1;
  }
  return 0;
}

// Signed amount for a bet.
//   came: true (selection came), false (it did not), null (void -> stake back, returns 0)
//   options.win  : profit to pay when a BACK bet wins (payout-table bets); default bet.profit
//   options.lose : amount when a BACK bet loses (e.g. half loss);          default bet.loss
// Lay bets ("K") are reversed; a lay bet on a payout-table / half-loss selection is not supported -> 0.
function settleAmount(bet, came, options = {}) {
  if (came === null || came === undefined) return 0;
  if (bet.betType == "L") {
    if (came) return options.win !== undefined ? options.win : bet.profit;
    return options.lose !== undefined ? options.lose : bet.loss;
  }
  if (bet.betType == "K") {
    if (options.win !== undefined || options.lose !== undefined) return 0;
    return came ? bet.loss : bet.profit;
  }
  return 0;
}

const stakeOf = (bet) => Math.abs(Number(bet.amount));
// rdesc "Player A#Even#Red" -> ["Player A", "Even", "Red"]
const rdescParts = (resultDetails) => String(resultDetails && resultDetails.rdesc ? resultDetails.rdesc : "").split("#").map((part) => part.trim());

module.exports = { parseCard, parseCards, teenpattiScore, teenpattiHandName, compareScores, settleAmount, stakeOf, rdescParts };

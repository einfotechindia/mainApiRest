// 1 Card Meter — casinoType cmeter1, eventId 3018
//   feed   : { mid, card: "1,1" (placeholders), sub: [{ sid: 1, nat: "Fighter A", b: 13, gstatus, subtype: "cmeter1", etype: "Fancy" }, { sid: 2, nat: "Fighter B", … }] }
//   result : { rdesc: "Fighter B#3", card: "5HH,8CC", winnat: "Fighter B", win: "2", ename: "1 Card Meter" }  (card = Fighter A's card, Fighter B's card)
//
// Rules (reference site's Rules popup): 8 decks, A = 1 … J = 11, Q = 12, K = 13. One card each; the higher card wins
// and the bet is settled on the POINT DIFFERENCE: the winner's backer wins difference x stake, the loser's backer
// loses difference x stake (12 times the stake is the most). Same value, different suit: Spade > Heart > Club >
// Diamond decides and it counts as 1 point. Same value and same suit: tie, stake back. 2% is charged on winnings only.
//
// This is a meter bet, not fixed odds: b = 13 is only the cap (13 - 1 = 12 times). So a bet is saved with
// profit = 12 x stake and loss = 12 x stake (lossTimes below), and the real amount is worked out here at settlement.
const { parseCards } = require("./_helpers");

const FIGHTERS = ["Fighter A", "Fighter B"];
const MAX_POINTS = 12;
const WIN_COMMISSION = 0.02; // "2% will be charged on winning amount only"
const SUIT_RANK = { SS: 4, HH: 3, CC: 2, DD: 1 };

// "5HH,8CC" -> { winner: 0 | 1, points } ; tie (same value and suit) -> { winner: -1, points: 0 } ; unreadable -> null
const readFight = (cardText) => {
  const cards = parseCards(cardText);
  if (cards.length != 2 || String(cardText).split(",").length != 2) return null;
  const [cardA, cardB] = cards;
  if (cardA.low != cardB.low) return { winner: cardA.low > cardB.low ? 0 : 1, points: Math.abs(cardA.low - cardB.low) };
  if (cardA.suit == cardB.suit) return { winner: -1, points: 0 };
  return { winner: SUIT_RANK[cardA.suit] > SUIT_RANK[cardB.suit] ? 0 : 1, points: 1 };
};

const money = (value) => Math.round(value * 100) / 100;

module.exports = {
  casinoType: "cmeter1",
  eventId: 3018,
  resultNames: ["1 Card Meter"],
  backOnly: true,
  // a back bet can lose more than its stake: exposure is taken from the bet's saved loss (see getCasinoPosition)
  meterLoss: true,

  parseFeed(feedData) {
    if (!feedData || !Array.isArray(feedData.sub) || !feedData.mid) return null;
    const selections = feedData.sub
      .filter((item) => item.subtype == "cmeter1" && FIGHTERS.indexOf(String(item.nat).trim()) + 1 == Number(item.sid))
      .map((item) => ({
        sid: item.sid,
        nat: String(item.nat).trim(),
        back: Number(item.b) || 0,
        lay: 0,
        // the bet can lose up to 12 times its stake
        lossTimes: MAX_POINTS,
        open: item.gstatus == "OPEN",
        market: item.subtype,
      }));
    return selections.length ? { roundId: String(feedData.mid), selections } : null;
  },

  betForOf(selection) {
    return selection.market;
  },

  // one of the two fighters wins, or it is a tie and the stake comes back
  allCanLose() {
    return false;
  },

  // the cap in the feed must be the 12 times this file reserves; anything else is a game this file does not know
  validateBet(bodyData, selection) {
    if (selection.back != MAX_POINTS + 1) return "This bet is not available";
    return null;
  },

  settle(bet) {
    const details = bet.resultDetails || {};
    const fighter = FIGHTERS.indexOf(String(bet.playerName || "").trim());
    if (fighter == -1 || fighter + 1 != Number(bet.sid)) return null;
    if (bet.betType != "L") return null; // no lay in this game
    const fight = readFight(details.card);
    if (!fight) return null;
    if (fight.winner == -1) return 0; // same value and same suit: stake back
    // the provider's own winner and points must say the same, otherwise the result is not trusted
    const win = bet.result !== undefined && bet.result !== null && bet.result !== "" ? bet.result : details.win;
    if (Number(win) != fight.winner + 1) return null;
    const text = String(details.rdesc || "").split("#").map((part) => part.trim());
    if (text[0] != FIGHTERS[fight.winner] || Number(text[1]) != fight.points) return null;
    if (!(fight.points >= 1 && fight.points <= MAX_POINTS)) return null;
    const amount = Math.abs(Number(bet.amount)) * fight.points;
    return fighter == fight.winner ? money(amount * (1 - WIN_COMMISSION)) : -amount;
  },

  showResult(resultData) {
    const text = String(resultData.rdesc || "").split("#").map((part) => part.trim());
    if (FIGHTERS.includes(text[0]) && text[1]) return `${text[0]} (${text[1]} point${text[1] == "1" ? "" : "s"})`;
    return String(resultData.winnat || resultData.win || "");
  },

  // ───────── tests ─────────
  // independent: the provider's own text "Fighter B#3" (winner # points), not the cards
  expect(bet, result) {
    const text = String(result.rdesc || "").split("#");
    const winner = text[0] == "Fighter A" ? 1 : text[0] == "Fighter B" ? 2 : 0;
    const points = Number(text[1]);
    if (!winner || !(points >= 1 && points <= 12)) return undefined;
    if (bet.betType != "L") return 0;
    const stake = Math.abs(bet.amount);
    return Number(bet.sid) == winner ? Math.round(stake * points * 98) / 100 : -stake * points;
  },

  openFeedForTest(feedData) {
    const copy = JSON.parse(JSON.stringify(feedData));
    copy.sub.forEach((item) => { item.gstatus = "OPEN"; if (!(item.b > 0)) item.b = MAX_POINTS + 1; });
    return copy;
  },

  cases: (() => {
    const result = (card, rdesc, win) => ({ rid: "153261123212041", ename: "1 Card Meter", rdesc, card, winnat: rdesc.split("#")[0], win });
    const bet = (sid, card, rdesc, win, extra = {}) => ({ sid, playerName: FIGHTERS[sid - 1], betFor: "cmeter1", betType: "L", amount: 100, profit: 1200, loss: -1200, result: win, resultDetails: result(card, rdesc, win), ...extra });
    return [
      { name: "B wins by 3: backer of B wins 3 x stake less 2%", bet: bet(2, "5HH,8CC", "Fighter B#3", "2"), want: 294 },
      { name: "B wins by 3: backer of A loses 3 x stake", bet: bet(1, "5HH,8CC", "Fighter B#3", "2"), want: -300 },
      { name: "A wins by 12 (K against A): 12 x stake less 2%", bet: bet(1, "KSS,ADD", "Fighter A#12", "1"), want: 1176 },
      { name: "A wins by 12: backer of B loses 12 x stake", bet: bet(2, "KSS,ADD", "Fighter A#12", "1"), want: -1200 },
      { name: "7 against K: B wins by 6", bet: bet(2, "7CC,KHH", "Fighter B#6", "2"), want: 588 },
      { name: "same value, Spade beats Heart: 1 point", bet: bet(1, "9SS,9HH", "Fighter A#1", "1"), want: 98 },
      { name: "same value, Club beats Diamond: loser loses 1 x stake", bet: bet(1, "9DD,9CC", "Fighter B#1", "2"), want: -100 },
      { name: "same value and same suit: stake back", bet: bet(1, "9SS,9SS", "Tie", "0"), want: 0 },
      { name: "provider's winner disagrees with the cards: stake back", bet: bet(2, "5HH,8CC", "Fighter A#3", "1"), want: 0 },
      { name: "provider's points disagree with the cards: stake back", bet: bet(2, "5HH,8CC", "Fighter B#4", "2"), want: 0 },
      { name: "a card missing: stake back", bet: bet(2, "5HH", "Fighter B#3", "2"), want: 0 },
      { name: "lay bet is not part of this game: stake back", bet: bet(2, "5HH,8CC", "Fighter B#3", "2", { betType: "K" }), want: 0 },
    ];
  })(),

  payload: { roundId: "153261123212141", sid: "1", rate: "13", amount: 100, casinoType: "cmeter1", eventId: "3018", betFor: "cmeter1", isLay: false },
  notes: [
    "betFor = sub[].subtype = 'cmeter1' for both fighters; back only (isLay is ignored); rate = sub[].b (13)",
    "Meter bet: the result is the point difference of the two cards (A = 1 … K = 13). The winner's backer wins difference x amount (2% is cut from the winning), the loser's backer loses difference x amount — up to 12 x amount",
    "So the bet needs 12 x amount free balance and shows exposure 12 x amount; show 'max win / max loss = 12 x amount' on the bet slip, not amount x (rate - 1) against a loss of amount",
    "Same value, different suit: Spade > Heart > Club > Diamond wins 1 point. Same value and same suit: tie, stake back",
  ],
};

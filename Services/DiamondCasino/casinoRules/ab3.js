// Andar Bahar 50 cards — casinoType ab3, eventId 3015
//   feed   : { mid (one id for the whole 50-card game), card: "5DD,9CC,…,1,1" (50 slots, "1" = not dealt yet),
//              sub: [{ sid: 26, nat: "Card 26", b: 2, gstatus }]                      the card that is being bet on now
//              child: [{ sid: 1-13 "Andar A".."Andar K", sid: 21-33 "Bahar A".."Bahar K", b: 1 = can be bet now, l: how many of that rank are left }] }
//   result : { card: all 50 cards in the order dealt, rdesc: "Win", win: "0" } — the provider publishes no winner per bet
//
// Rules (reference site's Rules popup): cards are dealt Bahar, Andar, Bahar, … (card 1, 3, 5 … = Bahar; 2, 4, 6 … = Andar)
// up to the 50th card; bets are taken on every card up to the 46th. A bet says "this rank will fall on Andar / Bahar":
// it is decided by the next card of that rank, counted from the card the bet was placed on.
//   - When the next card is a Bahar card, both Andar and Bahar can be bet. A Bahar bet that wins on that very card
//     pays 25% of the stake (card 1 to 31) or 20% (card 33 to 45); every other win pays 100%.
//   - When the next card is an Andar card, only Bahar can be bet; a win pays 100%.
//   - A rank that does not come again within the 50 cards: the bet is cancelled, stake back.
//
// A bet is the pair (card being bet on, child): sid "26-27" = on card 26, child 27 (Bahar 7); nat / betFor "Card 26 Bahar 7".
const { parseCard, stakeOf } = require("./_helpers");

const RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
const sideOfCard = (position) => (position % 2 == 1 ? "Bahar" : "Andar");

// child sid -> { side, rank } ; 1-13 Andar A..K, 21-33 Bahar A..K
const readChild = (childSid) => {
  const sid = Number(childSid);
  if (sid >= 1 && sid <= 13) return { side: "Andar", rank: RANKS[sid - 1] };
  if (sid >= 21 && sid <= 33) return { side: "Bahar", rank: RANKS[sid - 21] };
  return null;
};

// "26-27" -> { position: 26, side: "Bahar", rank: "7", name: "Card 26 Bahar 7" }
const readBetSid = (betSid, LAST_BET_CARD) => {
  const match = String(betSid === undefined || betSid === null ? "" : betSid).match(/^(\d{1,3})-(\d{1,2})$/);
  if (!match) return null;
  const position = Number(match[1]);
  const child = readChild(match[2]);
  if (!child || !(position >= 1 && position <= LAST_BET_CARD)) return null;
  return { position, side: child.side, rank: child.rank, name: `Card ${position} ${child.side} ${child.rank}` };
};

// ab3 (50 cards): stake multiplier of a winning bet / of a losing bet
const AB3 = {
  casinoType: "ab3", eventId: 3015, resultNames: ["ANDAR BAHAR 50 CARDS", "Andar Bahar 50 Cards"], total: 50, lastBet: 46,
  // on a Bahar card both sides can be bet, on an Andar card only Bahar
  allowed: (turn, side) => turn == "Bahar" || side == "Bahar",
  winTimes: (bet, cameAt) => (bet.side == "Bahar" && cameAt == bet.position ? (bet.position <= 31 ? 0.25 : 0.2) : 1),
  loseTimes: () => 1,
};
// ab4 (150 cards, 3 decks; reference site's Rules popup): the side that is NOT getting the next card is the one on offer
// (next card on Bahar -> bet Andar, next card on Andar -> bet Bahar), bets up to the 144th card. A win pays 100%.
// If the very next card is the chosen rank (it then falls on the other side) only 80% of the stake is lost.
// Bets still undecided after the 150th card are cancelled.
const AB4 = {
  casinoType: "ab4", eventId: 3016, resultNames: ["ANDAR BAHAR 150 CARDS", "Andar Bahar 150 Cards"], total: 150, lastBet: 144,
  allowed: (turn, side) => turn != side,
  winTimes: () => 1,
  loseTimes: (bet, cameAt) => (cameAt == bet.position ? 0.8 : 1),
};

const build = (game) => { const TOTAL_CARDS = game.total; const LAST_BET_CARD = game.lastBet; const rule = {
  casinoType: game.casinoType,
  eventId: game.eventId,
  resultNames: game.resultNames,
  backOnly: true,

  parseFeed(feedData) {
    if (!feedData || !Array.isArray(feedData.sub) || !Array.isArray(feedData.child) || !feedData.mid) return null;
    const current = feedData.sub[0];
    if (!current) return null;
    const position = Number(current.sid);
    if (!(position >= 1 && position <= LAST_BET_CARD) || String(current.nat).trim() != `Card ${position}`) return null;
    // the card being bet on must still be face down and every card before it must be out
    // (ab3 sends all slots with "1" for the cards to come, ab4 sends only the cards already dealt)
    const cards = String(feedData.card || "").split(",").map((card) => card.trim()).filter((card) => card);
    const cardHidden = cards.length <= TOTAL_CARDS && (cards[position - 1] === undefined || cards[position - 1] == "1") && cards.length >= position - 1 && cards.slice(0, position - 1).every((card) => parseCard(card));
    const turn = sideOfCard(position);
    const selections = [];
    feedData.child.forEach((item) => {
      const child = readChild(item.sid);
      if (!child || String(item.nat).trim() != `${child.side} ${child.rank}`) return;
      // only the side(s) this game offers on this card; a rank with no card left cannot be bet
      const allowed = Number(item.b) == 1 && Number(item.l) > 0 && game.allowed(turn, child.side);
      if (!allowed) return;
      const name = `Card ${position} ${child.side} ${child.rank}`;
      selections.push({ sid: `${position}-${item.sid}`, nat: name, back: Number(current.b) || 0, lay: 0, open: current.gstatus == "OPEN" && cardHidden, market: name });
    });
    return { roundId: String(feedData.mid), selections };
  },

  // every bet is its own bet: exposure = stake
  betForOf(selection) {
    return selection.market;
  },

  allCanLose() {
    return true;
  },

  // the rate must be the 2 (100%) this file pays from
  validateBet(bodyData, selection) {
    if (selection.back != 2) return "This bet is not available";
    return null;
  },

  settle(bet) {
    const pick = readBetSid(bet.sid, LAST_BET_CARD);
    if (!pick || pick.name != String(bet.playerName || "").trim()) return null;
    if (bet.betType != "L") return null; // no lay in this game
    const details = bet.resultDetails || {};
    const cards = String(details.card || "").split(",").map((card) => parseCard(card));
    // the whole game must be there: every card readable
    if (cards.length != TOTAL_CARDS || cards.some((card) => !card)) return null;
    let cameAt = 0;
    for (let position = pick.position; position <= TOTAL_CARDS; position++) {
      if (cards[position - 1].rank == pick.rank) { cameAt = position; break; }
    }
    if (!cameAt) return 0; // the rank did not come again: bet cancelled
    if (sideOfCard(cameAt) != pick.side) return -Math.round(stakeOf(bet) * game.loseTimes(pick, cameAt) * 100) / 100;
    return Math.round(stakeOf(bet) * game.winTimes(pick, cameAt) * 100) / 100;
  },

  showResult(resultData) {
    const cards = String(resultData.card || "").split(",").filter((card) => card && card != "1");
    return cards.length ? `${cards.length} cards` : String(resultData.rdesc || resultData.win || "");
  },

  // ───────── tests ─────────
  // independent: by the bet name (not the sid), walking the rank letters of the card string
  expect(bet, result) {
    const match = String(bet.playerName).match(/^Card (\d+) (Andar|Bahar) (10|[2-9AJQK])$/);
    const ranks = String(result.card || "").split(",").map((card) => card.trim().replace(/(SS|HH|DD|CC)$/, ""));
    if (!match || ranks.length != TOTAL_CARDS || ranks.some((rank) => !/^(10|[2-9AJQK])$/.test(rank))) return undefined;
    if (bet.betType != "L") return 0;
    const from = Number(match[1]);
    const index = ranks.findIndex((rank, at) => at + 1 >= from && rank == match[3]);
    if (index == -1) return 0;
    const onBahar = index % 2 == 0;
    const nextCard = index + 1 == from;
    if (game.casinoType == "ab4") {
      if (onBahar != (match[2] == "Bahar")) return nextCard ? -Math.abs(bet.amount) * 0.8 : -Math.abs(bet.amount);
      return Math.abs(bet.amount);
    }
    if (onBahar != (match[2] == "Bahar")) return -Math.abs(bet.amount);
    const sameCard = nextCard && match[2] == "Bahar";
    return Math.abs(bet.amount) * (sameCard ? (from <= 31 ? 0.25 : 0.2) : 1);
  },

  // a closed / finished feed: put the game back on card 11 (a Bahar card) with everything on offer
  openFeedForTest(feedData) {
    const copy = JSON.parse(JSON.stringify(feedData));
    const cards = String(copy.card || "").split(",");
    const position = copy.sub && copy.sub[0] && Number(copy.sub[0].sid) >= 1 && Number(copy.sub[0].sid) <= LAST_BET_CARD ? Number(copy.sub[0].sid) : 11;
    const sample = ["5DD", "9CC", "KDD", "6HH", "9DD", "10SS", "9SS", "5CC", "2CC", "QHH", "ACC", "7SS", "5SS", "8SS", "8DD", "7DD", "ADD", "5HH", "JSS", "KSS", "8HH", "JHH", "JDD", "4HH", "8CC", "3SS", "3HH", "4CC", "6SS", "QSS", "2DD", "KHH", "10HH", "6DD", "4SS", "QDD", "2SS", "7HH", "ASS", "10DD", "3CC", "6CC", "JCC", "KCC", "QCC", "2HH"];
    copy.card = Array.from({ length: TOTAL_CARDS }, (_, index) => (index < position - 1 ? (parseCard(cards[index]) ? cards[index] : sample[index]) : "1")).join(",");
    copy.sub = [{ ...(copy.sub && copy.sub[0] ? copy.sub[0] : {}), sid: position, nat: `Card ${position}`, b: 2, gstatus: "OPEN", subtype: game.casinoType }];
    copy.child.forEach((item) => { item.b = 1; if (!(item.l > 0)) item.l = 1; });
    return copy;
  },

  cases: game.casinoType != "ab3" ? game.cases : (() => {
    // 50 cards; ranks by position: 1:5 2:9 3:K 4:6 5:9 6:10 7:9 8:5 9:2 10:Q 11:A 12:7 13:5 14:8 15:8 16:7 17:A 18:5 19:J 20:K …
    const card = "5DD,9CC,KDD,6HH,9DD,10SS,9SS,5CC,2CC,QHH,ACC,7SS,5SS,8SS,8DD,7DD,ADD,5HH,JSS,KSS,8HH,JHH,JDD,4HH,8CC,3SS,3HH,4CC,6SS,QSS,2DD,KHH,10HH,6DD,4SS,QDD,2SS,7HH,ASS,10DD,3CC,6CC,JCC,KCC,QCC,2HH,4DD,3DD,10CC,7CC";
    const details = { rdesc: "Win", win: "0", card };
    const bet = (sid, name, extra = {}) => ({ sid, playerName: name, betFor: name, betType: "L", amount: 100, profit: 100, loss: -100, result: "0", resultDetails: details, ...extra });
    return [
      { name: "Bahar bet wins on the very card it was placed on (card 11, A): 25%", bet: bet("11-21", "Card 11 Bahar A"), want: 25 },
      { name: "Andar bet on the same card loses when the rank falls on Bahar", bet: bet("11-1", "Card 11 Andar A"), want: -100 },
      { name: "Bahar bet placed on card 9 wins later on card 11: 100%", bet: bet("9-21", "Card 9 Bahar A"), want: 100 },
      { name: "Andar bet wins on a later Andar card (7 on card 12): 100%", bet: bet("11-7", "Card 11 Andar 7"), want: 100 },
      { name: "Bahar bet placed on an Andar card (12) loses when the rank falls there", bet: bet("12-27", "Card 12 Bahar 7"), want: -100 },
      { name: "Bahar bet on card 33 (10) wins on that card: 20%", bet: bet("33-30", "Card 33 Bahar 10"), want: 20 },
      { name: "Bahar bet on card 31 (2) wins on that card: 25%", bet: bet("31-22", "Card 31 Bahar 2"), want: 25 },
      { name: "next card of the rank decides, not a later one (9 from card 3: card 5 is Bahar)", bet: bet("3-9", "Card 3 Andar 9"), want: -100 },
      { name: "rank does not come again (5 after card 19): stake back", bet: bet("19-25", "Card 19 Bahar 5"), want: 0 },
      { name: "sid and name disagree: stake back", bet: bet("11-21", "Card 11 Bahar K"), want: 0 },
      { name: "game not complete (49 cards): stake back", bet: bet("11-21", "Card 11 Bahar A", { resultDetails: { ...details, card: card.split(",").slice(0, 49).join(",") } }), want: 0 },
      { name: "bet on card 47 does not exist: stake back", bet: bet("47-21", "Card 47 Bahar A"), want: 0 },
      { name: "lay bet is not part of this game: stake back", bet: bet("11-21", "Card 11 Bahar A", { betType: "K" }), want: 0 },
    ];
  })(),

  payload: { roundId: "4261123213041", sid: "26-27", rate: "2", amount: 100, casinoType: game.casinoType, eventId: String(game.eventId), betFor: "Card 26 Bahar 7", isLay: false },
  notes: game.casinoType != "ab3" ? game.notes : [
    "sid = '<sub[0].sid>-<child[].sid>' (the card being bet on, then the chosen child); betFor = 'Card <n> <child nat>' e.g. 'Card 26 Bahar 7'; rate = sub[0].b (2); back only",
    "child[].b = 1 means that child can be bet now, child[].l is how many cards of that rank are left (0 = cannot be bet). On an Andar card (even number) only the Bahar children are open",
    "The bet is decided by the next card of that rank from the bet's card onward: it wins if that card falls on the chosen side (odd cards = Bahar, even = Andar)",
    "Win pays 100% of the amount, except a Bahar bet that wins on the very card it was placed on: 25% (card 1-31) or 20% (card 33-45)",
    "One round id for the whole 50-card game; bets are settled when the game is over. A rank that does not come again: bet cancelled, amount back",
  ],
}; return rule; };

// ab4 test cases: 150 cards = this 50-card row three times (ranks by position: 1:5 2:9 3:K 4:6 5:9 6:10 7:9 8:5 9:2 10:Q 11:A 12:7 …)
const ROW = "5DD,9CC,KDD,6HH,9DD,10SS,9SS,5CC,2CC,QHH,ACC,7SS,5SS,8SS,8DD,7DD,ADD,5HH,JSS,KSS,8HH,JHH,JDD,4HH,8CC,3SS,3HH,4CC,6SS,QSS,2DD,KHH,10HH,6DD,4SS,QDD,2SS,7HH,ASS,10DD,3CC,6CC,JCC,KCC,QCC,2HH,4DD,3DD,10CC,7CC";
const ab4Details = { rdesc: "Win", win: "0", card: [ROW, ROW, ROW].join(",") };
const ab4Bet = (sid, name, extra = {}) => ({ sid, playerName: name, betFor: name, betType: "L", amount: 100, profit: 100, loss: -100, result: "0", resultDetails: ab4Details, ...extra });
AB4.cases = [
  { name: "Andar bet on a Bahar card (11): the rank comes on that very card -> only 80% lost", bet: ab4Bet("11-1", "Card 11 Andar A"), want: -80 },
  { name: "Bahar bet on an Andar card (12): the rank comes on that very card -> only 80% lost", bet: ab4Bet("12-27", "Card 12 Bahar 7"), want: -80 },
  { name: "Andar bet on card 11 wins when the rank next falls on Andar (7 on card 12)", bet: ab4Bet("11-7", "Card 11 Andar 7"), want: 100 },
  { name: "Bahar bet on card 10 wins when the rank next falls on Bahar (A on card 11)", bet: ab4Bet("10-21", "Card 10 Bahar A"), want: 100 },
  { name: "rank falls later on the other side (not the next card): full loss", bet: ab4Bet("9-1", "Card 9 Andar A"), want: -100 },
  { name: "bet late in the game is decided in the third deck (card 144, 4 on card 147 = Bahar)", bet: ab4Bet("144-24", "Card 144 Bahar 4"), want: 100 },
  { name: "rank does not come again: stake back", bet: ab4Bet("144-25", "Card 144 Bahar 5"), want: 0 },
  { name: "bet on card 145 does not exist: stake back", bet: ab4Bet("145-1", "Card 145 Andar A"), want: 0 },
  { name: "game not complete (149 cards): stake back", bet: ab4Bet("11-7", "Card 11 Andar 7", { resultDetails: { ...ab4Details, card: ab4Details.card.split(",").slice(0, 149).join(",") } }), want: 0 },
  { name: "sid and name disagree: stake back", bet: ab4Bet("11-7", "Card 11 Andar K"), want: 0 },
];
AB4.notes = [
  "sid = '<sub[0].sid>-<child[].sid>' (the card being bet on, then the chosen child); betFor = 'Card <n> <child nat>' e.g. 'Card 128 Bahar 7'; rate = sub[0].b (2); back only",
  "Only the side that is NOT getting the next card can be bet: on a Bahar card (odd number) the Andar children, on an Andar card (even) the Bahar children; child[].b = 1 means open, child[].l = cards of that rank left",
  "The bet is decided by the next card of that rank from the bet's card onward: it wins 100% if that card falls on the chosen side",
  "If the very next card is the chosen rank (so it falls on the other side) only 80% of the amount is lost; any later loss is the full amount",
  "3 decks, 150 cards are dealt, bets up to card 144, one round id for the whole game; bets not decided by the 150th card are cancelled, amount back",
];

module.exports = build(AB3);
module.exports.build = build;
module.exports.AB4 = AB4;

// Andar Bahar 2 (abj, eventId 3043) — a Joker card is opened, then cards go one by one to Bahar, Andar, Bahar, Andar …
// The game ends on the first card with the Joker's rank; that side wins.
//   feed   : { t1: [{ mid, autotime, C1 (the Joker), cards: "9SS,5HH,QCC,…,1,1" }],
//              t2: [{ mid, sid, nat, b1, gstatus: "1" open | "0" closed }] }
//              sid 1 SA, 2 1st Bet, 3 2nd Bet (Andar) | 4 SB, 5 1st Bet, 6 2nd Bet (Bahar)
//              sid 7 … 19 Joker A … Joker K | 20 Joker Spade, 21 Joker Club, 22 Joker Heart, 23 Joker Diamond
//              sid 24 Joker Odd, 25 Joker Even
//            Phases seen on the feed: before the Joker everything but the 2nd bets is open (Joker bets too);
//            with the Joker out SA / SB / 1st bets stay open; after one card each side only the 2nd bets open.
//   result : { win: "1" Andar | "2" Bahar, cards: "9CC,6SS,4CC,…,9SS,1,1", newdesc: "Andar#Club#Odd#9", gtype: "abj" }
//            newdesc = winner # Joker suit # Joker odd / even # Joker rank
//   Suits in this (older t1 / t2) feed: HH = spade, CC = club | DD = heart, SS = diamond.
// Provider rules page (reference site, Andar Bahar 2 > Rules):
//   - Side bet SA / SB: the Joker's rank comes as the FIRST card of that side (Bahar: 1st dealt card, Andar: 2nd dealt card),
//     pays 1 to 14 (feed rate 15).
//   - 1st Bet: pays 1 to 1 when its side wins; only 1 to 0.5 (half) when the game ends on that side's first card.
//   - 2nd Bet (offered after one card each side did not match): pays 1 to 1 when its side wins.
// The older code paid Andar bets when Bahar won (and the other way round), ignored the half payout and the side bets.
const { parseCards, settleAmount, stakeOf } = require("./_helpers");

const ANDAR = 1, BAHAR = 2;
const SUIT_SID = { HH: 20, CC: 21, DD: 22, SS: 23 };
const SUIT_NAME = { HH: "SPADE", CC: "CLUB", DD: "HEART", SS: "DIAMOND" };
const RANK_TEXT = { 1: "A", 11: "J", 12: "Q", 13: "K" };
const NAMES = { 1: "SA", 2: "1st Bet A", 3: "2nd Bet A", 4: "SB", 5: "1st Bet B", 6: "2nd Bet B" };

const marketOfSid = (sid) => {
  if (sid >= 1 && sid <= 6) return "andarBahar";
  if (sid >= 7 && sid <= 19) return "cards";
  if (sid >= 20 && sid <= 23) return "color";
  if (sid == 24 || sid == 25) return "oddEven";
  return null;
};

// cards "9CC,6SS,…,9SS,1,1" -> { joker, dealt: number of cards after the Joker, winner }; null when the game is not complete
function readGame(cardsText) {
  const cards = parseCards(cardsText);
  if (cards.length < 2) return null;
  const joker = cards[0];
  const dealt = cards.slice(1);
  // the last card must be the first one with the Joker's rank
  const firstMatch = dealt.findIndex((card) => card.rank == joker.rank);
  if (firstMatch != dealt.length - 1) return null;
  return { joker, dealt: dealt.length, winner: dealt.length % 2 == 1 ? BAHAR : ANDAR };
}

function amountFor(bet, game) {
  if (bet.betType != "L") return null; // no lay in this game
  const sid = Number(bet.sid);
  const half = stakeOf(bet) / 2;
  if (sid == 1) return settleAmount(bet, game.winner == ANDAR && game.dealt == 2);
  if (sid == 4) return settleAmount(bet, game.winner == BAHAR && game.dealt == 1);
  if (sid == 2) return game.winner == ANDAR ? (game.dealt == 2 ? half : bet.profit) : bet.loss;
  if (sid == 5) return game.winner == BAHAR ? (game.dealt == 1 ? half : bet.profit) : bet.loss;
  if (sid == 3 || sid == 6) {
    // a 2nd bet exists only when one card each side did not match
    if (game.dealt < 3) return null;
    return settleAmount(bet, game.winner == (sid == 3 ? ANDAR : BAHAR));
  }
  if (sid >= 7 && sid <= 19) return settleAmount(bet, game.joker.low == sid - 6);
  if (sid >= 20 && sid <= 23) return settleAmount(bet, SUIT_SID[game.joker.suit] == sid);
  if (sid == 24) return settleAmount(bet, game.joker.low % 2 == 1);
  if (sid == 25) return settleAmount(bet, game.joker.low % 2 == 0);
  return null;
}

// the provider's own text must say the same as the cards, otherwise the result is not trusted
function readResult(resultDetails) {
  if (!resultDetails) return null;
  const game = readGame(resultDetails.cards);
  if (!game) return null;
  if (String(resultDetails.win) != String(game.winner)) return null;
  const parts = String(resultDetails.newdesc || "").split("#").map((part) => part.trim().toUpperCase());
  if (parts.length != 4) return null;
  if (parts[0] != (game.winner == ANDAR ? "ANDAR" : "BAHAR")) return null;
  if (parts[1] != SUIT_NAME[game.joker.suit]) return null;
  if (parts[2] != (game.joker.low % 2 == 1 ? "ODD" : "EVEN")) return null;
  if (parts[3] != String(RANK_TEXT[game.joker.low] ? RANK_TEXT[game.joker.low] : game.joker.low)) return null;
  return game;
}

module.exports = {
  casinoType: "abj",
  eventId: 3043,
  resultNames: [],
  backOnly: true,
  // the page shows and sends the provider's rate as it is (as the older code took it): Odds Difference is not applied
  ignoreOddsDifference: true,

  parseFeed(feedData) {
    if (!feedData || !Array.isArray(feedData.t1) || !feedData.t1[0] || !Array.isArray(feedData.t2)) return null;
    const round = feedData.t1[0];
    if (!round.mid || round.mid == "0") return null;
    const cardsOut = parseCards(round.cards).length; // Joker included
    const selections = [];
    for (const item of feedData.t2) {
      const sid = Number(item.sid);
      const market = marketOfSid(sid);
      if (!market) continue;
      // The provider opens and closes each bet itself (gstatus). Checked again here so a late status can not let a bet in:
      // Joker bets only before the Joker, side / 1st bets before any card is dealt, 2nd bets never once a 4th card is out
      // or while only one card of the pair is dealt.
      let phaseOk = false;
      if (sid >= 7) phaseOk = cardsOut == 0;
      else if (sid == 3 || sid == 6) phaseOk = cardsOut == 3 || cardsOut == 0;
      else phaseOk = cardsOut <= 1;
      selections.push({
        sid: item.sid,
        nat: NAMES[sid] ? NAMES[sid] : String(item.nat).trim(),
        back: Number(item.b1) || 0,
        lay: 0,
        open: String(item.gstatus) == "1" && Number(item.b1) > 0 && String(item.mid) == String(round.mid) && phaseOk,
        market,
      });
    }
    if (selections.length == 0) return null;
    return { roundId: String(round.mid), selections };
  },

  betForOf(selection) {
    return selection.market;
  },

  // Andar / Bahar bets can all lose together (a side bet and the other side's bets); of the Joker rank / suit /
  // odd-even bets exactly one always wins
  allCanLose(market) {
    return market == "andarBahar";
  },

  validateBet(bodyData, selection) {
    if (!marketOfSid(Number(selection.sid))) return "This bet is not available";
    return null;
  },

  settle(bet) {
    const game = readResult(bet.resultDetails);
    if (!game) return null;
    if (String(bet.betFor) != marketOfSid(Number(bet.sid))) return null;
    return amountFor(bet, game);
  },

  showResult(resultData) {
    const parts = String(resultData.newdesc || "").split("#").map((part) => part.trim());
    if (parts.length == 4 && parts[0]) return `${parts[0]} | Joker ${parts[3]} ${parts[1]}`;
    return { 1: "Andar", 2: "Bahar" }[String(resultData.win)] || String(resultData.win);
  },

  // independent: only the cards
  expect(bet, result) {
    const game = readGame(result.cards || result.card);
    if (!game) return undefined;
    const amount = amountFor(bet, game);
    return amount === null ? 0 : amount;
  },

  openFeedForTest(feedData) {
    const copy = JSON.parse(JSON.stringify(feedData));
    copy.t1[0].C1 = "1";
    copy.t1[0].cards = "1,1,1";
    const rates = (sid) => (sid == 1 || sid == 4 ? "15.00" : sid <= 6 ? "2.00" : sid <= 19 ? "12.00" : sid <= 23 ? "3.85" : sid == 24 ? "1.83" : "2.12");
    copy.t2.forEach((item) => { item.gstatus = "1"; item.mid = copy.t1[0].mid; if (!(Number(item.b1) > 0)) item.b1 = rates(Number(item.sid)); });
    return copy;
  },

  cases: (() => {
    const long = { win: "1", cards: "9CC,6SS,4CC,7HH,8CC,4DD,8SS,KCC,8DD,2DD,3SS,7DD,3HH,AHH,4SS,2HH,6CC,ASS,9SS,1,1,1", newdesc: "Andar#Club#Odd#9", gtype: "abj" }; // 18 cards dealt
    const firstBahar = { win: "2", cards: "4SS,4DD,1,1,1", newdesc: "Bahar#Diamond#Even#4", gtype: "abj" };       // 1 card dealt
    const firstAndar = { win: "1", cards: "QHH,5CC,QDD,1,1", newdesc: "Andar#Spade#Even#Q", gtype: "abj" };       // 2 cards dealt
    const bet = (sid, playerName, resultDetails, profit = 100) => ({ sid, playerName, betFor: marketOfSid(sid), betType: "L", amount: 100, profit, loss: -100, resultDetails });
    return [
      { name: "Andar wins late: 1st Bet Andar pays 1 to 1", bet: bet(2, "1st Bet A", long), want: 100 },
      { name: "Andar wins late: 2nd Bet Andar pays 1 to 1", bet: bet(3, "2nd Bet A", long), want: 100 },
      { name: "Andar wins late: Bahar bets lose", bet: bet(5, "1st Bet B", long), want: -100 },
      { name: "Andar wins late: 2nd Bet Bahar loses", bet: bet(6, "2nd Bet B", long), want: -100 },
      { name: "Andar wins late: side bet Andar loses", bet: bet(1, "SA", long, 1400), want: -100 },
      { name: "first card is the Joker's rank: side bet Bahar pays 1 to 14", bet: bet(4, "SB", firstBahar, 1400), want: 1400 },
      { name: "first card: 1st Bet Bahar pays half", bet: bet(5, "1st Bet B", firstBahar), want: 50 },
      { name: "first card: 1st Bet Andar loses", bet: bet(2, "1st Bet A", firstBahar), want: -100 },
      { name: "first card: side bet Andar loses", bet: bet(1, "SA", firstBahar, 1400), want: -100 },
      { name: "Andar's first card: side bet Andar pays 1 to 14", bet: bet(1, "SA", firstAndar, 1400), want: 1400 },
      { name: "Andar's first card: 1st Bet Andar pays half", bet: bet(2, "1st Bet A", firstAndar), want: 50 },
      { name: "Andar's first card: side bet Bahar loses", bet: bet(4, "SB", firstAndar, 1400), want: -100 },
      { name: "a 2nd bet on a game that ended in two cards can not exist: stake back", bet: bet(3, "2nd Bet A", firstAndar), want: 0 },
      { name: "Joker 9 wins, Joker 8 loses", bet: bet(15, "Joker 9", long, 1100), want: 1100 },
      { name: "Joker 8 loses", bet: bet(14, "Joker 8", long, 1100), want: -100 },
      { name: "Joker Club wins (CC = club)", bet: bet(21, "Joker Club", long, 285), want: 285 },
      { name: "Joker Spade wins on QHH (HH = spade)", bet: bet(20, "Joker Spade", firstAndar, 285), want: 285 },
      { name: "Joker Odd wins on 9", bet: bet(24, "Joker Odd", long, 83), want: 83 },
      { name: "Joker Even wins on Q (12)", bet: bet(25, "Joker Even", firstAndar, 112), want: 112 },
      { name: "winner in the text and the cards disagree: stake back", bet: bet(2, "1st Bet A", { ...long, win: "2", newdesc: "Bahar#Club#Odd#9" }), want: 0 },
      { name: "game not finished (no card of the Joker's rank): stake back", bet: bet(2, "1st Bet A", { ...long, cards: "9CC,6SS,4CC,1,1" }), want: 0 },
      { name: "betFor of another market: stake back", bet: { ...bet(2, "1st Bet A", long), betFor: "cards" }, want: 0 },
    ];
  })(),

  payload: { roundId: "124261124050705", sid: "2", rate: "2", amount: 100, casinoType: "abj", eventId: "3043", betFor: "andarBahar" },
  notes: [
    "sid = the feed's sid, rate = t2.b1 of that selection, back only (do not send isLay true)",
    "betFor: 'andarBahar' for sid 1-6 (SA, 1st Bet, 2nd Bet, SB, 1st Bet, 2nd Bet), 'cards' for Joker A … Joker K (7-19), 'color' for the Joker suits (20-23), 'oddEven' for Joker Odd / Even (24-25)",
    "Joker bets are taken only before the Joker is opened; SA / SB / 1st bets until the first card is dealt; 2nd bets only after one card each side",
    "1st Bet pays half the stake when the game ends on that side's first card; the side bets SA / SB pay 1 to 14 only then",
  ],
};

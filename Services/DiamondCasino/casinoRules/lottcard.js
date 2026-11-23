// Lottery (casinoType lottcard, eventId 3014) — 3 cards (A-10) make a 3 digit number: A = 1, 2-9, 10 = 0.
//   feed   : { t1: [{ mid, autotime, C1, C2, C3 }], t2: [{ mid, nat: "Single"|"Double"|"Triple", sid: "1"|"2"|"3", rate, gstatus: "1" open | "0" closed }] }
//            rates while open: Single 9.5, Double 95, Triple 900 (total return for 1 staked)
//   result : { mid, sid: "780", win: "0", cards: "7DD,8CC,10CC", newdesc: "7  8  0", gtype: "lottcard" }
// The player chooses the number, so every number is its own selection:
//   Triple 000 … 999 -> sid "3-000" … "3-999", wins when the 3 cards give exactly that number in the dealt order.
// Single and Double are NOT offered: the feed and the results do not show which digit(s) of the number they are played on.
const { parseCards, settleAmount } = require("./_helpers");

const TRIPLE = "Triple";
// "Triple 045" -> "045"
const numberOf = (bet) => {
  const match = String(bet.playerName || "").match(/^Triple (\d{3})$/);
  return match ? match[1] : null;
};
const isHidden = (card) => String(card) == "1";

module.exports = {
  casinoType: "lottcard",
  eventId: 3014,
  resultNames: [], // the result carries gtype "lottcard"
  backOnly: true,

  parseFeed(feedData) {
    if (!feedData || !Array.isArray(feedData.t1) || !feedData.t1[0] || !Array.isArray(feedData.t2)) return null;
    const round = feedData.t1[0];
    const triple = feedData.t2.find((item) => item.nat == TRIPLE);
    if (!triple) return null;
    const rate = Number(triple.rate) || 0;
    // open only while no card of this round is visible
    const isOpen = String(triple.gstatus) == "1" && rate > 0 && String(triple.mid) == String(round.mid) && isHidden(round.C1) && isHidden(round.C2) && isHidden(round.C3);
    const selections = [];
    for (let number = 0; number < 1000; number++) {
      const digits = String(number).padStart(3, "0");
      const nat = `${TRIPLE} ${digits}`;
      selections.push({ sid: `${triple.sid}-${digits}`, nat, back: rate, lay: 0, open: isOpen, market: nat });
    }
    return { roundId: String(round.mid), selections };
  },

  // "Triple 045": every number is its own exposure group (exposure = the stakes placed)
  betForOf(selection) {
    return selection.market;
  },

  allCanLose() {
    return true;
  },

  validateBet(bodyData, selection) {
    if (!/^Triple \d{3}$/.test(String(selection.nat))) return "This bet is not available";
    return null;
  },

  settle(bet) {
    const number = numberOf(bet);
    const result = bet.resultDetails || {};
    if (!number || String(bet.betFor) != bet.playerName) return null;
    // "7  8  0" -> "780"; the result's sid must say the same number
    const digits = String(result.newdesc || "").trim().split(/\s+/);
    if (digits.length != 3 || !digits.every((digit) => /^\d$/.test(digit))) return null;
    const drawn = digits.join("");
    if (!/^\d{1,3}$/.test(String(result.sid)) || String(result.sid).padStart(3, "0") != drawn) return null;
    return settleAmount(bet, drawn == number);
  },

  showResult(resultData) {
    return String(resultData.newdesc || "").trim().split(/\s+/).join(" ") || resultData.sid || resultData.win;
  },

  // ───────── tests ─────────
  expect(bet, result) {
    const number = numberOf(bet);
    const cards = parseCards(result.cards);
    if (!number || cards.length != 3 || cards.some((card) => card.low > 10)) return undefined;
    return settleAmount(bet, cards.map((card) => card.low % 10).join("") == number);
  },

  openFeedForTest(feedData) {
    const copy = JSON.parse(JSON.stringify(feedData));
    copy.t1[0].C1 = "1"; copy.t1[0].C2 = "1"; copy.t1[0].C3 = "1";
    copy.t2.forEach((item) => {
      item.gstatus = "1";
      item.mid = copy.t1[0].mid;
      if (!(Number(item.rate) > 0)) item.rate = { Single: "9.5", Double: "95", Triple: "900" }[item.nat] || "0";
    });
    return copy;
  },

  cases: (() => {
    const resultDetails = { mid: "133261123205323", sid: "503", win: "0", cards: "5SS,10HH,3DD", desc: "", newdesc: "5  0  3", gtype: "lottcard" };
    const bet = (number, details = resultDetails) => ({ sid: "3-" + number, playerName: "Triple " + number, betFor: "Triple " + number, betType: "L", amount: 100, profit: 89900, loss: -100, resultDetails: details });
    return [
      { name: "exact number wins (10 = 0)", bet: bet("503"), want: 89900 },
      { name: "same digits in another order lose", bet: bet("530"), want: -100 },
      { name: "one digit off loses", bet: bet("504"), want: -100 },
      { name: "number starting with 0", bet: bet("053", { sid: "053", win: "0", cards: "10SS,5HH,3DD", newdesc: "0  5  3", gtype: "lottcard" }), want: 89900 },
      { name: "sid and text disagree: stake back", bet: bet("503", { sid: "513", win: "0", cards: "5SS,10HH,3DD", newdesc: "5  0  3", gtype: "lottcard" }), want: 0 },
      { name: "unreadable result: stake back", bet: bet("503", { sid: "", win: "0", cards: "", newdesc: "", gtype: "lottcard" }), want: 0 },
      { name: "Single bet (not offered): stake back", bet: { sid: "1", playerName: "Single", betFor: "3", betType: "L", amount: 100, profit: 850, loss: -100, resultDetails }, want: 0 },
    ];
  })(),

  payload: { roundId: "133261123210239", sid: "3-045", rate: "900", amount: 100, casinoType: "lottcard", eventId: "3014", betFor: "Triple 045" },
  notes: [
    "Only Triple is available. One bet = one 3 digit number (000-999): sid = '3-<number>' (t2 sid of Triple, a dash, the 3 digits with leading zeros, e.g. 3-045), betFor = 'Triple <number>' (e.g. Triple 045), rate = t2.rate of Triple (900 while open)",
    "For several numbers send one bet per number",
    "The number wins only when the 3 cards give exactly that number in the dealt order (A = 1, 10 = 0); rate is the total return, so 100 on a winner pays 89900 profit",
    "Bets are taken only while t2.gstatus is 1 and no card is visible; back only (do not send isLay true)",
    "Single and Double are not available: do not show them as bettable",
  ],
};

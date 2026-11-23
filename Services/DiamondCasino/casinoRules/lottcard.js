// Lottery (casinoType lottcard, eventId 3014) — 3 cards (A-10) make a 3 digit number: A = 1, 2-9, 10 = 0.
//   feed   : { t1: [{ mid, autotime, C1, C2, C3 }], t2: [{ mid, nat: "Single"|"Double"|"Triple", sid: "1"|"2"|"3", rate, gstatus: "1" open | "0" closed }] }
//            rates while open: Single 9.5, Double 95, Triple 900 (total return for 1 staked)
//   result : { mid, sid: "780", win: "0", cards: "7DD,8CC,10CC", newdesc: "7  8  0", gtype: "lottcard" }
// The player chooses the number, so every number is its own selection (reference site, Rules > Payout):
//   Single 0 … 9      -> sid "1-0" … "1-9"     : the FIRST card                     (1 to 9.5)
//   Double 00 … 99    -> sid "2-00" … "2-99"   : the FIRST and SECOND card, in order (1 to 95)
//   Triple 000 … 999  -> sid "3-000" … "3-999" : all three cards, in the dealt order (1 to 900)
// Stake limits of the reference (per bet): Single 20K, Double 5K, Triple 3K.
const { parseCards, settleAmount } = require("./_helpers");

const KINDS = { Single: { digits: 1, maxStake: 20000 }, Double: { digits: 2, maxStake: 5000 }, Triple: { digits: 3, maxStake: 3000 } };
// "Triple 045" -> { kind: "Triple", number: "045" }; "Double 07" -> { kind: "Double", number: "07" }
const pickOf = (name) => {
  const match = String(name || "").match(/^(Single|Double|Triple) (\d{1,3})$/);
  if (!match || match[2].length != KINDS[match[1]].digits) return null;
  return { kind: match[1], number: match[2] };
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
    const noCardOut = isHidden(round.C1) && isHidden(round.C2) && isHidden(round.C3);
    const selections = [];
    for (const kind of Object.keys(KINDS)) {
      const market = feedData.t2.find((item) => item.nat == kind);
      if (!market) continue;
      const rate = Number(market.rate) || 0;
      // open only while no card of this round is visible
      const isOpen = String(market.gstatus) == "1" && rate > 0 && String(market.mid) == String(round.mid) && noCardOut;
      const size = KINDS[kind].digits;
      for (let number = 0; number < Math.pow(10, size); number++) {
        const digits = String(number).padStart(size, "0");
        const nat = `${kind} ${digits}`;
        selections.push({ sid: `${market.sid}-${digits}`, nat, back: rate, lay: 0, open: isOpen, market: nat });
      }
    }
    if (selections.length == 0) return null;
    return { roundId: String(round.mid), selections };
  },

  // "Triple 045" / "Double 07" / "Single 5": every number is its own exposure group (exposure = the stakes placed)
  betForOf(selection) {
    return selection.market;
  },

  allCanLose() {
    return true;
  },

  validateBet(bodyData, selection) {
    const pick = pickOf(selection.nat);
    if (!pick) return "This bet is not available";
    if (Number(bodyData.amount) > KINDS[pick.kind].maxStake) return `Maximum stake for ${pick.kind} is ${KINDS[pick.kind].maxStake}`;
    return null;
  },

  settle(bet) {
    const pick = pickOf(bet.playerName);
    const result = bet.resultDetails || {};
    if (!pick || String(bet.betFor) != bet.playerName) return null;
    // "7  8  0" -> "780"; the result's sid must say the same number
    const digits = String(result.newdesc || "").trim().split(/\s+/);
    if (digits.length != 3 || !digits.every((digit) => /^\d$/.test(digit))) return null;
    const drawn = digits.join("");
    if (!/^\d{1,3}$/.test(String(result.sid)) || String(result.sid).padStart(3, "0") != drawn) return null;
    // Single = first card, Double = first two, Triple = all three
    return settleAmount(bet, drawn.slice(0, pick.number.length) == pick.number);
  },

  showResult(resultData) {
    return String(resultData.newdesc || "").trim().split(/\s+/).join(" ") || resultData.sid || resultData.win;
  },

  // ───────── tests ─────────
  expect(bet, result) {
    const pick = pickOf(bet.playerName);
    const cards = parseCards(result.cards);
    if (!pick || cards.length != 3 || cards.some((card) => card.low > 10)) return undefined;
    return settleAmount(bet, cards.slice(0, pick.number.length).map((card) => card.low % 10).join("") == pick.number);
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
      { name: "Single on the first card wins", bet: { sid: "1-5", playerName: "Single 5", betFor: "Single 5", betType: "L", amount: 100, profit: 850, loss: -100, resultDetails }, want: 850 },
      { name: "Single on the second card's digit loses", bet: { sid: "1-0", playerName: "Single 0", betFor: "Single 0", betType: "L", amount: 100, profit: 850, loss: -100, resultDetails }, want: -100 },
      { name: "Double on the first two cards wins", bet: { sid: "2-50", playerName: "Double 50", betFor: "Double 50", betType: "L", amount: 100, profit: 9400, loss: -100, resultDetails }, want: 9400 },
      { name: "Double on the last two cards loses", bet: { sid: "2-03", playerName: "Double 03", betFor: "Double 03", betType: "L", amount: 100, profit: 9400, loss: -100, resultDetails }, want: -100 },
      { name: "Double in the other order loses", bet: { sid: "2-05", playerName: "Double 05", betFor: "Double 05", betType: "L", amount: 100, profit: 9400, loss: -100, resultDetails }, want: -100 },
      { name: "old Single bet without a digit: stake back", bet: { sid: "1", playerName: "Single", betFor: "3", betType: "L", amount: 100, profit: 850, loss: -100, resultDetails }, want: 0 },
      { name: "wrong number of digits for the kind: stake back", bet: { sid: "2-5", playerName: "Double 5", betFor: "Double 5", betType: "L", amount: 100, profit: 9400, loss: -100, resultDetails }, want: 0 },
    ];
  })(),

  payload: { roundId: "133261123210239", sid: "3-045", rate: "900", amount: 100, casinoType: "lottcard", eventId: "3014", betFor: "Triple 045" },
  notes: [
    "One bet = one number. Single 0-9: sid '1-<digit>', betFor 'Single <digit>'. Double 00-99: sid '2-<2 digits>', betFor 'Double <2 digits>'. Triple 000-999: sid '3-<3 digits>', betFor 'Triple <3 digits>' (leading zeros kept, e.g. 3-045 / Triple 045). rate = t2.rate of that kind",
    "For several numbers send one bet per number",
    "Single wins on the first card, Double on the first two cards in order, Triple on all three in the dealt order (A = 1, 10 = 0); rate is the total return, so 100 on a Triple winner pays 89900 profit",
    "Bets are taken only while t2.gstatus is 1 and no card is visible; back only (do not send isLay true)",
    "Stake per bet: Single up to 20000, Double up to 5000, Triple up to 3000",
  ],
};

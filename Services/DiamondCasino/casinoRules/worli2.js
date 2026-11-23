// Instant Worli (casinoType worli2, eventId 3040) — 3 cards (A-10); the result is the last digit of their sum (A = 1, 10 = 0).
//   feed   : { t1: [{ mid, autotime, C1, C2, C3 }], t2: [{ mid, sid: "1", gstatus: "1" open | "0" closed }] }   (no selections and no rate in the feed)
//   result : { mid, sid: "240", win: "6", cards: "10HH,2HH,4HH", newdesc: "240#6", gtype: "worli2" }             (win = the digit)
// The player chooses a digit, so every digit is its own selection: sid "1-0" … "1-9", nat "0 Single" … "9 Single".
// The rate is not in the feed: fixed 9 (total return for 1 staked), the rate the reference site shows for a single digit.
// Bets are taken only while no card of the round is visible. The feed keeps gstatus "1" after the first two cards are shown;
// with one card left a fixed rate leaves the house no margin, so those bets are refused.
// Line / Odd / Even / pana bets are not offered (one bet = one digit).
const { parseCards, settleAmount } = require("./_helpers");

const RATE = 9;
const MARKET = "single";
// "7 Single" -> "7"
const digitOf = (bet) => {
  const match = String(bet.playerName || "").match(/^(\d) Single$/);
  return match ? match[1] : null;
};
const isHidden = (card) => String(card) == "1";

module.exports = {
  casinoType: "worli2",
  eventId: 3040,
  resultNames: [], // the result carries gtype "worli2"
  backOnly: true,

  parseFeed(feedData) {
    if (!feedData || !Array.isArray(feedData.t1) || !feedData.t1[0] || !Array.isArray(feedData.t2) || !feedData.t2[0]) return null;
    const round = feedData.t1[0];
    const market = feedData.t2[0];
    if (!round.mid) return null;
    const isOpen = String(market.gstatus) == "1" && String(market.mid) == String(round.mid) && isHidden(round.C1) && isHidden(round.C2) && isHidden(round.C3);
    const selections = [];
    for (let digit = 0; digit <= 9; digit++) {
      selections.push({ sid: `${market.sid}-${digit}`, nat: `${digit} Single`, back: RATE, lay: 0, open: isOpen, market: MARKET });
    }
    return { roundId: String(round.mid), selections };
  },

  betForOf() {
    return MARKET;
  },

  // exactly one digit comes in every round
  allCanLose() {
    return false;
  },

  validateBet(bodyData, selection) {
    if (!/^\d Single$/.test(String(selection.nat))) return "This bet is not available";
    return null;
  },

  settle(bet) {
    const digit = digitOf(bet);
    const result = bet.resultDetails || {};
    if (!digit || String(bet.betFor) != MARKET) return null;
    const drawn = String(result.win);
    // "240#6": the digit in the text must be the same as win
    const text = String(result.newdesc || "").split("#").map((part) => part.trim());
    if (!/^\d$/.test(drawn) || text.length != 2 || text[1] != drawn) return null;
    return settleAmount(bet, drawn == digit);
  },

  showResult(resultData) {
    const text = String(resultData.newdesc || "").split("#").map((part) => part.trim()).filter((part) => part);
    return text.length == 2 ? `${text[0]} - ${text[1]}` : String(resultData.win);
  },

  // ───────── tests ─────────
  expect(bet, result) {
    const digit = digitOf(bet);
    const cards = parseCards(result.cards);
    if (!digit || cards.length != 3 || cards.some((card) => card.low > 10)) return undefined;
    return settleAmount(bet, String(cards.reduce((sum, card) => sum + card.low, 0) % 10) == digit);
  },

  openFeedForTest(feedData) {
    const copy = JSON.parse(JSON.stringify(feedData));
    copy.t1[0].C1 = "1"; copy.t1[0].C2 = "1"; copy.t1[0].C3 = "1";
    copy.t2[0].gstatus = "1";
    copy.t2[0].mid = copy.t1[0].mid;
    return copy;
  },

  cases: (() => {
    const resultDetails = { mid: "127261123205821", sid: "240", win: "6", cards: "10HH,2HH,4HH", desc: "", newdesc: "240#6", gtype: "worli2" };
    const bet = (digit, details = resultDetails) => ({ sid: "1-" + digit, playerName: digit + " Single", betFor: "single", betType: "L", amount: 100, profit: 800, loss: -100, resultDetails: details });
    return [
      { name: "the drawn digit wins", bet: bet("6"), want: 800 },
      { name: "another digit loses", bet: bet("2"), want: -100 },
      { name: "digit 0 wins on a sum of 10", bet: bet("0", { sid: "334", win: "0", cards: "3DD,4CC,3CC", newdesc: "334#0", gtype: "worli2" }), want: 800 },
      { name: "digit 0 loses when 6 came", bet: bet("0"), want: -100 },
      { name: "win and text disagree: stake back", bet: bet("6", { sid: "240", win: "6", cards: "10HH,2HH,4HH", newdesc: "240#5", gtype: "worli2" }), want: 0 },
      { name: "unreadable result: stake back", bet: bet("6", { sid: "", win: "", cards: "", newdesc: "", gtype: "worli2" }), want: 0 },
      { name: "bet of the earlier code (no digit in the name): stake back", bet: { sid: "5", playerName: "5", betFor: "5", betType: "L", amount: 100, profit: 800, loss: -100, resultDetails }, want: 0 },
    ];
  })(),

  payload: { roundId: "127261123210014", sid: "1-7", rate: "9", amount: 100, casinoType: "worli2", eventId: "3040", betFor: "single" },
  notes: [
    "One bet = one digit 0-9: sid = '<t2[0].sid>-<digit>' (e.g. 1-7 for digit 7), betFor = single, rate = 9 (fixed, not in the feed)",
    "This replaces the earlier format (digit in betFor): the digit now travels in sid",
    "For Line 1 / Line 2 / Odd / Even send one bet per digit; there is no combined bet",
    "The digit wins when it is the last digit of the sum of the 3 cards (A = 1, 10 = 0); rate is the total return, so 100 on the winner pays 800 profit",
    "Bets are taken only while t2[0].gstatus is 1 and C1, C2, C3 are all still '1' (no card shown); after the first card every bet is refused",
    "Back only (do not send isLay true)",
  ],
};

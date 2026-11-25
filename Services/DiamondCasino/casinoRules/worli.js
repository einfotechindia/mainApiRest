// Worli Matka (casinoType worli, eventId 3054) — 3 cards (A-10); the result is the last digit of their sum (A = 1, 10 = 0).
//   feed   : { t1: [{ mid, autotime, C1, C2, C3 }], t2: [{ mid?, sid: "1".."13" (one row per tab: Single, Pana, SP …), gstatus: "1" open | "0" }] }
//   result : { mid, sid: "580", win: "3", cards: "10CC,8HH,5CC", newdesc: "580#3", gtype: "worli" }   (win = the digit)
// Only the Single tab is taken: one digit, or LINE 1 (1-5) / LINE 2 (6-0) / ODD (1,3,5,7,9) / EVEN (2,4,6,8,0).
// The rate is not in the feed. A digit pays 9.5 (the rate the reference site shows). A line / odd / even bet covers five
// digits: the reference shows 9.5 for it too, the stake being spread over the five digits, so the whole stake returns 1.9.
// The page sends those rates as they are (no Odds Difference: it is meant for feed rates, not for these fixed ones).
// The other tabs (Pana, SP, DP …) need a three-digit pana the page does not ask for, so they are refused.
// Bets are taken only while no card of the round is visible: with a fixed rate a shown card leaves the house no margin.
const { parseCards, settleAmount } = require("./_helpers");

const DIGIT_RATE = 9.5;
const GROUP_RATE = 1.9;
const SINGLE = "single";
const GROUPS = {
  "LINE 1": { sid: 10, digits: ["1", "2", "3", "4", "5"] },
  "LINE 2": { sid: 11, digits: ["6", "7", "8", "9", "0"] },
  ODD: { sid: 12, digits: ["1", "3", "5", "7", "9"] },
  EVEN: { sid: 13, digits: ["2", "4", "6", "8", "0"] },
};
const isHidden = (card) => String(card) == "1";
// the digits a bet wins on: "7" -> ["7"], "ODD" -> the five odd digits, anything else -> null
const digitsOf = (name) => {
  const label = String(name || "").trim().toUpperCase();
  if (/^\d$/.test(label)) return [label];
  return GROUPS[label] ? GROUPS[label].digits : null;
};
// "580#3" with win "3" -> "3"; null when win and the text disagree
const drawnDigit = (result) => {
  const drawn = String(result && result.win);
  const text = String((result && result.newdesc) || "").split("#").map((part) => part.trim());
  if (!/^\d$/.test(drawn) || text.length != 2 || text[1] != drawn) return null;
  return drawn;
};

module.exports = {
  casinoType: "worli",
  eventId: 3054,
  resultNames: [], // the result carries gtype "worli"
  backOnly: true,
  ignoreOddsDifference: true,

  parseFeed(feedData) {
    if (!feedData || !Array.isArray(feedData.t1) || !feedData.t1[0] || !Array.isArray(feedData.t2)) return null;
    const round = feedData.t1[0];
    const single = feedData.t2.find((row) => String(row.sid) == "1");
    if (!round.mid || !single) return null;
    const isOpen = String(single.gstatus) == "1" && (!single.mid || String(single.mid) == String(round.mid)) &&
      isHidden(round.C1) && isHidden(round.C2) && isHidden(round.C3);
    const selections = [];
    for (let digit = 0; digit <= 9; digit++) {
      selections.push({ sid: digit, nat: String(digit), back: DIGIT_RATE, lay: 0, open: isOpen, market: SINGLE });
    }
    for (const [name, group] of Object.entries(GROUPS)) {
      selections.push({ sid: group.sid, nat: name, back: GROUP_RATE, lay: 0, open: isOpen, market: name });
    }
    return { roundId: String(round.mid), selections };
  },

  // the page sends the cell label: "7", "LINE 1", "ODD"
  betForOf(selection) {
    return selection.nat;
  },

  // a digit: exactly one comes. A line / odd / even is its own market and loses on the other five digits
  allCanLose(market) {
    return market != SINGLE;
  },

  validateBet(bodyData, selection) {
    if (!digitsOf(selection.nat)) return "This bet is not available";
    return null;
  },

  settle(bet) {
    const digits = digitsOf(bet.playerName);
    const drawn = drawnDigit(bet.resultDetails);
    if (!digits || !drawn) return null;
    return settleAmount(bet, digits.includes(drawn));
  },

  showResult(resultData) {
    const text = String(resultData.newdesc || "").split("#").map((part) => part.trim()).filter((part) => part);
    return text.length == 2 ? `${text[0]} - ${text[1]}` : String(resultData.win);
  },

  // ───────── tests ─────────
  expect(bet, result) {
    const digits = digitsOf(bet.playerName);
    const cards = parseCards(result.cards);
    if (!digits || cards.length != 3 || cards.some((card) => card.low > 10)) return undefined;
    return settleAmount(bet, digits.includes(String(cards.reduce((sum, card) => sum + card.low, 0) % 10)));
  },

  openFeedForTest(feedData) {
    const copy = JSON.parse(JSON.stringify(feedData));
    copy.t1[0].C1 = "1"; copy.t1[0].C2 = "1"; copy.t1[0].C3 = "1";
    copy.t1[0].autotime = "20";
    copy.t2.forEach((row) => { row.gstatus = "1"; });
    return copy;
  },

  cases: (() => {
    const resultDetails = { mid: "126261125190157", sid: "580", win: "3", cards: "10CC,8HH,5CC", desc: "", newdesc: "580#3", gtype: "worli" };
    const digitBet = (digit, details = resultDetails) => ({ sid: digit, playerName: digit, betFor: digit, betType: "L", amount: 100, profit: 850, loss: -100, resultDetails: details });
    const groupBet = (name, details = resultDetails) => ({ sid: GROUPS[name].sid, playerName: name, betFor: name, betType: "L", amount: 100, profit: 90, loss: -100, resultDetails: details });
    const zero = { mid: "126261125190633", sid: "470", win: "1", cards: "10CC,4CC,7SS", newdesc: "470#1", gtype: "worli" };
    const eight = { mid: "126261125190500", sid: "260", win: "8", cards: "2HH,6DD,10DD", newdesc: "260#8", gtype: "worli" };
    return [
      { name: "the drawn digit wins", bet: digitBet("3"), want: 850 },
      { name: "another digit loses", bet: digitBet("1"), want: -100 },
      { name: "LINE 1 wins on 3", bet: groupBet("LINE 1"), want: 90 },
      { name: "LINE 2 loses on 3", bet: groupBet("LINE 2"), want: -100 },
      { name: "ODD wins on 3", bet: groupBet("ODD"), want: 90 },
      { name: "EVEN loses on 3", bet: groupBet("EVEN"), want: -100 },
      { name: "EVEN wins on 8", bet: groupBet("EVEN", eight), want: 90 },
      { name: "LINE 2 wins on 8", bet: groupBet("LINE 2", eight), want: 90 },
      { name: "ODD wins on 1", bet: groupBet("ODD", zero), want: 90 },
      { name: "win and text disagree: stake back", bet: digitBet("3", { ...resultDetails, newdesc: "580#4" }), want: 0 },
      { name: "unreadable result: stake back", bet: groupBet("ODD", { sid: "", win: "", cards: "", newdesc: "", gtype: "worli" }), want: 0 },
      { name: "a bet of another tab: stake back", bet: { sid: 1, playerName: "1 Pana", betFor: "1", betType: "L", amount: 100, profit: 850, loss: -100, resultDetails }, want: 0 },
    ];
  })(),

  payload: { roundId: "126261125190157", sid: "12", rate: "1.9", amount: 100, casinoType: "worli", eventId: "3054", betFor: "ODD", nat: "ODD Single" },
  notes: [
    "Single tab only: sid = the digit (0-9) with betFor = the digit and rate 9.5, or sid 10 LINE 1 / 11 LINE 2 / 12 ODD / 13 EVEN with betFor = that label and rate 1.9",
    "Rates are fixed and sent as they are (no Odds Difference)",
    "A digit wins when it is the last digit of the sum of the 3 cards (A = 1, 10 = 0); a line / odd / even wins when the digit is one of its five",
    "Bets are taken only while t2 sid 1 gstatus is 1 and C1, C2, C3 are all still '1' (no card shown)",
    "Pana, SP, DP and the other tabs are refused (they need a three-digit pana)",
    "Back only (do not send isLay true)",
  ],
};

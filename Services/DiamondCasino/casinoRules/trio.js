// Trio (eventId 3010) — 3 cards are dealt after betting closes; every bet is about those 3 cards.
//   feed   : data.sub[] = { sid, nat, b, l, bbhav, lbhav, gstatus: "OPEN"|"SUSPENDED", subtype }, round = data.mid, cards = data.card
//   result : { rdesc: "Yes (26)#J Q K#Black#Odd#", card: "7CC,KDD,6SS", win: "0", ename: "Trio" }
//            rdesc = Session (total) # 3 Card Judgement groups that came # Two Red/Black Only # Two Odd/Even Only # hand
// Card points: A = 1, 2-10, J = 11, Q = 12, K = 13.
const { parseCards, teenpattiHandName, settleAmount, rdescParts } = require("./_helpers");

const SESSION = "trio"; // subtype of the "Session" selection
const HAND_OF = { pair2: "PAIR", flush: "FLUSH", straight: "STRAIGHT", trio1: "TRIO", straightflush: "STRAIGHT FLUSH" };
const round2 = (value) => Math.round(value * 100) / 100;

module.exports = {
  casinoType: "trio",
  eventId: 3010,
  resultNames: ["Trio"],
  backOnly: false,

  parseFeed(feedData) {
    if (!feedData || !Array.isArray(feedData.sub)) return null;
    return {
      roundId: String(feedData.mid),
      selections: feedData.sub.map((item) => {
        const isOpen = item.gstatus == "OPEN";
        if (item.subtype == SESSION) {
          // Session is a line bet: b / l = the line (21), bbhav / lbhav = the price per 100.
          // Shown to the bet flow as decimal odds: back (Yes) = 1 + bbhav/100, lay (No) = 1 + lbhav/100.
          // It is only open while the Yes line and the No line are the same number (the result says just "Yes" or "No").
          const line = Number(item.b);
          const sameLine = line > 0 && line == Number(item.l);
          const yesPrice = Number(item.bbhav);
          const noPrice = Number(item.lbhav);
          return {
            sid: item.sid,
            nat: item.nat,
            back: sameLine && yesPrice > 0 ? round2(1 + yesPrice / 100) : 0,
            lay: sameLine && noPrice > 0 ? round2(1 + noPrice / 100) : 0,
            open: isOpen && sameLine,
            market: item.subtype,
          };
        }
        return { sid: item.sid, nat: item.nat, back: Number(item.b) || 0, lay: Number(item.l) || 0, open: isOpen, market: item.subtype };
      }),
    };
  },

  betForOf(selection) {
    return selection.market;
  },

  // every selection is its own yes / no question
  allCanLose() {
    return true;
  },

  validateBet() {
    return null;
  },

  settle(bet) {
    const parts = rdescParts(bet.resultDetails);
    if (parts.length != 5) return null;
    const key = String(bet.betFor);

    if (key == SESSION) {
      const match = parts[0].match(/^(Yes|No)\s*\(\s*\d+\s*\)$/i);
      if (!match) return null;
      return settleAmount(bet, match[1].toLowerCase() == "yes");
    }
    if (key == "124" || key == "jqk1") {
      const groups = parts[1].split("|").map((group) => group.trim()).filter((group) => group);
      if (!groups.every((group) => group == "1 2 4" || group == "J Q K")) return null;
      return settleAmount(bet, groups.includes(key == "124" ? "1 2 4" : "J Q K"));
    }
    if (key == "red2" || key == "black2") {
      if (!["", "Red", "Black"].includes(parts[2])) return null;
      return settleAmount(bet, parts[2] == (key == "red2" ? "Red" : "Black"));
    }
    if (key == "odd2" || key == "even2") {
      if (!["", "Odd", "Even"].includes(parts[3])) return null;
      return settleAmount(bet, parts[3] == (key == "odd2" ? "Odd" : "Even"));
    }
    if (HAND_OF[key]) {
      const hand = parts[4].toUpperCase();
      if (!["", "PAIR", "FLUSH", "STRAIGHT", "TRIO", "STRAIGHT FLUSH"].includes(hand)) return null;
      return settleAmount(bet, hand == HAND_OF[key]);
    }
    return null;
  },

  showResult(resultData) {
    const text = rdescParts(resultData).filter((part) => part).join(" | ");
    return text || resultData.win;
  },

  // ───────── tests ─────────
  expect(bet, result) {
    const cards = parseCards(result.card);
    if (cards.length != 3) return undefined;
    const key = String(bet.betFor);
    const count = (check) => cards.filter(check).length;
    if (key == SESSION) {
      const total = cards[0].low + cards[1].low + cards[2].low;
      return settleAmount(bet, total >= 21); // the line is 21; real rounds with exactly 21 were declared "Yes (21)"
    }
    if (key == "124") return settleAmount(bet, count((card) => [1, 2, 4].includes(card.low)) > 0);
    if (key == "jqk1") return settleAmount(bet, count((card) => card.low >= 11) > 0);
    if (key == "red2") return settleAmount(bet, count((card) => card.isRed) == 2);
    if (key == "black2") return settleAmount(bet, count((card) => !card.isRed) == 2);
    if (key == "odd2") return settleAmount(bet, count((card) => card.low % 2 == 1) == 2);
    if (key == "even2") return settleAmount(bet, count((card) => card.low % 2 == 0) == 2);
    if (HAND_OF[key]) return settleAmount(bet, teenpattiHandName(cards) == HAND_OF[key]);
    return undefined;
  },

  openFeedForTest(feedData) {
    const copy = JSON.parse(JSON.stringify(feedData));
    copy.sub.forEach((item) => {
      item.gstatus = "OPEN";
      if (item.subtype == SESSION) {
        if (!(item.b > 0) || item.b != item.l) { item.b = 21; item.l = 21; }
        if (!(item.bbhav > 0)) item.bbhav = 80;
        if (!(item.lbhav > 0)) item.lbhav = 100;
      } else if (!(item.b > 0)) item.b = 1.98;
    });
    return copy;
  },

  cases: [
    { name: "Session Yes, back wins", bet: { sid: 1, playerName: "Session", betFor: "trio", betType: "L", amount: 100, profit: 80, loss: -100, resultDetails: { rdesc: "Yes (26)#J Q K#Black#Odd#", card: "7CC,KDD,6SS", win: "0" } }, want: 80 },
    { name: "Session Yes, lay (No) loses", bet: { sid: 1, playerName: "Session", betFor: "trio", betType: "K", amount: 100, profit: 100, loss: -100, resultDetails: { rdesc: "Yes (26)#J Q K#Black#Odd#", card: "7CC,KDD,6SS", win: "0" } }, want: -100 },
    { name: "Session No, lay (No) wins", bet: { sid: 1, playerName: "Session", betFor: "trio", betType: "K", amount: 100, profit: 100, loss: -100, resultDetails: { rdesc: "No (19)#1 2 4#Black#Even#", card: "ACC,10DD,8CC", win: "0" } }, want: 100 },
    { name: "both judgement groups came", bet: { sid: 2, playerName: "3 Card Judgement(1 2 4)", betFor: "124", betType: "L", amount: 100, profit: 78, loss: -100, resultDetails: { rdesc: "Yes (23)#1 2 4  |  J Q K#Red##", card: "ACC,KHH,9HH", win: "0" } }, want: 78 },
    { name: "no judgement group came", bet: { sid: 3, playerName: "3 Card Judgement(J Q K)", betFor: "jqk1", betType: "L", amount: 100, profit: 78, loss: -100, resultDetails: { rdesc: "Yes (22)##Red##", card: "9HH,6DD,7SS", win: "0" } }, want: -100 },
    { name: "three odd cards: Two Odd Only loses", bet: { sid: 6, playerName: "Two Odd Only", betFor: "odd2", betType: "L", amount: 100, profit: 133, loss: -100, resultDetails: { rdesc: "Yes (25)#J Q K#Black##", card: "9SS,3CC,KDD", win: "0" } }, want: -100 },
    { name: "three odd cards: lay Two Odd Only wins", bet: { sid: 6, playerName: "Two Odd Only", betFor: "odd2", betType: "K", amount: 100, profit: 100, loss: -153, resultDetails: { rdesc: "Yes (25)#J Q K#Black##", card: "9SS,3CC,KDD", win: "0" } }, want: 100 },
    { name: "Straight pays its rate", bet: { sid: 10, playerName: "Straight", betFor: "straight", betType: "L", amount: 100, profit: 2300, loss: -100, resultDetails: { rdesc: "Yes (33)#J Q K#Red#Even#Straight", card: "QHH,10DD,JCC", win: "0" } }, want: 2300 },
    { name: "Straight Flush is not a Flush", bet: { sid: 9, playerName: "Flush", betFor: "flush", betType: "L", amount: 100, profit: 1600, loss: -100, resultDetails: { rdesc: "Yes (33)#J Q K#Red#Even#Straight Flush", card: "QHH,10HH,JHH", win: "0" } }, want: -100 },
    { name: "unreadable result: stake back", bet: { sid: 8, playerName: "Pair", betFor: "pair2", betType: "L", amount: 100, profit: 450, loss: -100, resultDetails: { rdesc: "", card: "", win: "0" } }, want: 0 },
  ],

  payload: { roundId: "141261123210044", sid: "4", rate: "2.52", amount: 100, casinoType: "trio", eventId: "3010", betFor: "red2", isLay: false },
  notes: [
    "betFor = sub[].subtype of the selection (trio, 124, jqk1, red2, black2, odd2, even2, pair2, flush, straight, trio1, straightflush)",
    "Session (subtype trio) is a line bet: sub.b / sub.l are the line (21), not the rate. Send rate = 1 + bbhav/100 for Yes (isLay false, e.g. 1.8) and rate = 1 + lbhav/100 for No (isLay true, e.g. 2)",
    "Session: Yes wins when the total of the 3 cards (A = 1, J = 11, Q = 12, K = 13) reaches the line, No wins below it",
    "3 Card Judgement, Two Red / Black / Odd / Even Only: back (isLay false) and lay (isLay true) with sub.b / sub.l",
    "Two ... Only means exactly two of the three cards; three of the same kind loses",
    "Pair, Flush, Straight, Trio, Straight Flush: back only, rate = sub.b, only the exact hand wins",
  ],
};

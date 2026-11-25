// 2 Cards Teenpatti — casinoType patti2, eventId 3087
//   feed   : { mid, card: "3SS,6CC,ADD,1", sub: [{ sid, nat, b, l, bbhav, lbhav, gstatus, subtype, etype }] }
//              sid 1,2  "Player A" / "Player B"                 subtype patti2    (back; lay appears once cards are out)
//              sid 3,4  "Total A" / "Total B"                   subtype total     (line market: b / l are the LINE (15 / 14), bbhav / lbhav the price)
//              sid 5,6  "Mini Baccarat A" / "Mini Baccarat B"   subtype Baccarat  (back only)
//              sid 7    "Color Plus"                            subtype plus      (back only, open before the first card)
//   result : { rdesc: "Player B#Player A (A : 3  |  B : 0)#A : 14  |  B : 21#No", card: "JHH,JDD,3DD,10HH", win: "2", ename: "2 Cards Teenpatti" }
//            rdesc parts: winner # mini baccarat winner (last digit of each total) # totals # color plus.  Cards alternate A, B, A, B.
//
// Color Plus (sid 7, open only before the first card, feed rate 2) pays by the table on the provider's page ("Color Plus Rules"),
// taken as profit = stake x that number, on the hand the provider names in the 4th rdesc part ("No" = nothing -> the stake is lost):
//   Three card Sequence 3 | Four card color 9 | Four card Sequence 9 | Three of a kind 12 | Three card pure Sequence 15 |
//   Four card pure Sequence 150 | Four of a kind 200        (only the best one is paid)
// Total A / Total B (provider rules: "Session is total of 2 cards value", A = 1 … 10 = 10, J = 11, Q = 12, K = 13) — a session
// line: Yes = line b at price bbhav, No = line l at price lbhav (the reference page shows No "14 / 95" and Yes "15 / 105").
//   Yes wins when the total is the Yes line or more: profit = stake x bbhav / 100, else the stake is lost.
//   No wins when the total is below the No line: profit = the stake, else the loss is stake x lbhav / 100.
//   So Yes is a back bet at the decimal rate 1 + bbhav / 100 and No a lay bet at 1 + lbhav / 100: the page sends that rate and
//   betFor "total:<Yes line>:<No line>", which ties the bet to the lines it was shown (a changed line = a refused bet).
//   Between the two lines (total 14 with No 14 / Yes 15) both sides lose.
// Mini Baccarat A / B (provider rules) — the last digit of each side's total (A = 1 … 9 = 9; 10, J, Q, K = 0), the higher wins;
//   equal last digits: both sides lose. Back only, betFor "Mini Baccarat". The result's 2nd rdesc part names the winner.
const { settleAmount, rdescParts, stakeOf, parseCards } = require("./_helpers");

const COLOR_PLUS_SID = 7;
const COLOR_PLUS = "Color Plus";
// result text (lower case, single spaces) -> profit per 1 staked
const COLOR_PLUS_PAYS = {
  "three card sequence": 3,
  "four card color": 9,
  "four card colour": 9,
  "four card sequence": 9,
  "three of a kind": 12,
  "three card pure sequence": 15,
  "four card pure sequence": 150,
  "four of a kind": 200,
};
const isColorPlusItem = (item) => Number(item.sid) == COLOR_PLUS_SID && String(item.nat).trim() == COLOR_PLUS && item.subtype == "plus";
// 4th rdesc part -> profit multiple, 0 for "No", null when the wording is unknown
const colorPlusPay = (text) => {
  const key = String(text === undefined || text === null ? "" : text).trim().replace(/\s+/g, " ").toLowerCase();
  if (key == "no") return 0;
  return COLOR_PLUS_PAYS[key] !== undefined ? COLOR_PLUS_PAYS[key] : null;
};

// tests only: best Color Plus hand of the four cards -> profit multiple (0 = nothing); undefined when an ace makes the
// run ambiguous (the provider decides whether A-2-3 / Q-K-A count)
function colorPlusFromCards(cardText) {
  const cards = parseCards(cardText);
  if (cards.length != 4) return undefined;
  const ranks = cards.map((card) => card.low);
  const sameSuit = (list) => list.every((card) => card.suit == list[0].suit);
  const isRun = (list) => { const sorted = list.map((card) => card.low).sort((x, y) => x - y); return sorted.every((value, index) => index == 0 || value == sorted[index - 1] + 1); };
  const sameRank = (list) => list.every((card) => card.low == list[0].low);
  const threes = [0, 1, 2, 3].map((skip) => cards.filter((card, index) => index != skip));
  if (sameRank(cards)) return 200;
  if (ranks.includes(1) || ranks.includes(13)) {
    // a run through the ace / king end is the provider's call
    const others = [...new Set(ranks)];
    if (others.includes(1) && (others.includes(2) || others.includes(12) || others.includes(13))) return undefined;
  }
  if (isRun(cards) && sameSuit(cards)) return 150;
  if (threes.some((list) => isRun(list) && sameSuit(list))) return 15;
  if (threes.some(sameRank)) return 12;
  if (isRun(cards)) return 9;
  if (sameSuit(cards)) return 9;
  if (threes.some(isRun)) return 3;
  return 0;
}

const PLAYERS = ["Player A", "Player B"];
const BLOCKED_MESSAGE = "This bet is not available";
const isMainItem = (item) => item.subtype == "patti2" && PLAYERS.indexOf(String(item.nat).trim()) + 1 == Number(item.sid);
const TOTALS = { 3: "Total A", 4: "Total B" };
const BACCARATS = { 5: "Mini Baccarat A", 6: "Mini Baccarat B" };
const MINI_BACCARAT = "Mini Baccarat";
const isTotalItem = (item) => item.subtype == "total" && TOTALS[Number(item.sid)] == String(item.nat).trim();
const isBaccaratItem = (item) => item.subtype == "Baccarat" && BACCARATS[Number(item.sid)] == String(item.nat).trim();
const round2 = (value) => Math.round(value * 100) / 100;
// session price per 100 -> decimal rate (105 -> 2.05); 0 when that side is closed
const lineRate = (line, price) => (Number(line) > 0 && Number(price) > 0 ? round2(1 + Number(price) / 100) : 0);
const totalBetFor = (lineYes, lineNo) => `total:${Number(lineYes) || 0}:${Number(lineNo) || 0}`;
// "total:15:14" -> { lineYes: 15, lineNo: 14 }
const linesOf = (betFor) => {
  const match = String(betFor || "").match(/^total:(\d+):(\d+)$/);
  return match ? { lineYes: Number(match[1]), lineNo: Number(match[2]) } : null;
};
// 3rd rdesc part "A : 14  |  B : 21" -> { A: 14, B: 21 }
const totalsOf = (resultDetails) => {
  const match = String(rdescParts(resultDetails)[2] || "").match(/A\s*:\s*(\d+)\s*\|\s*B\s*:\s*(\d+)/i);
  return match ? { A: Number(match[1]), B: Number(match[2]) } : null;
};
// 2nd rdesc part "Player A (A : 3  |  B : 0)" -> "Player A" / "Tie"
const miniBaccaratWinner = (resultDetails) => String(rdescParts(resultDetails)[1] || "").split("(")[0].trim();
// tests only, from the cards (dealt A, B, A, B): totals and the mini baccarat winner
const cardTotals = (cardText) => {
  const cards = parseCards(cardText);
  if (cards.length != 4) return null;
  const value = (card) => card.low; // A = 1 … K = 13
  return { A: value(cards[0]) + value(cards[2]), B: value(cards[1]) + value(cards[3]) };
};
const baccaratOf = (cardText) => {
  const cards = parseCards(cardText);
  if (cards.length != 4) return null;
  const point = (card) => (card.low >= 10 ? 0 : card.low);
  const a = (point(cards[0]) + point(cards[2])) % 10;
  const b = (point(cards[1]) + point(cards[3])) % 10;
  return a > b ? "Player A" : b > a ? "Player B" : "Tie";
};

module.exports = {
  casinoType: "patti2",
  eventId: 3087,
  resultNames: ["2 Cards Teenpatti"],
  backOnly: false,

  parseFeed(feedData) {
    if (!feedData || !Array.isArray(feedData.sub) || !feedData.mid) return null;
    const selections = feedData.sub.map((item) => {
      const main = isMainItem(item);
      if (isTotalItem(item)) {
        return {
          sid: item.sid,
          nat: String(item.nat).trim(),
          back: lineRate(item.b, item.bbhav),
          lay: lineRate(item.l, item.lbhav),
          lineYes: Number(item.b) || 0,
          lineNo: Number(item.l) || 0,
          open: item.gstatus == "OPEN",
          market: String(item.nat).trim(),
          blocked: false,
        };
      }
      if (isBaccaratItem(item)) {
        return { sid: item.sid, nat: String(item.nat).trim(), back: Number(item.b) || 0, lay: 0, open: item.gstatus == "OPEN", market: MINI_BACCARAT, blocked: false };
      }
      return {
        sid: item.sid,
        nat: String(item.nat || "").trim(),
        back: Number(item.b) || 0,
        lay: main ? Number(item.l) || 0 : 0,
        // Color Plus: only while no card is out
        open: item.gstatus == "OPEN" && (!isColorPlusItem(item) || !String(feedData.card || "").split(",").some((card) => card.trim() && card.trim() != "1")),
        market: main ? item.subtype : String(item.nat || "").trim(),
        blocked: !main && !isColorPlusItem(item),
      };
    });
    return selections.length ? { roundId: String(feedData.mid), selections } : null;
  },

  betForOf(selection) {
    if (TOTALS[Number(selection.sid)] == selection.nat && selection.lineYes !== undefined) return totalBetFor(selection.lineYes, selection.lineNo);
    return selection.market;
  },

  // equal hands: nobody wins (stake is returned)
  allCanLose() {
    return true;
  },

  validateBet(bodyData, selection) {
    if (!selection || selection.blocked) return BLOCKED_MESSAGE;
    if ((Number(selection.sid) == COLOR_PLUS_SID || selection.market == MINI_BACCARAT) && bodyData.layBackType == "lay") return BLOCKED_MESSAGE;
    return null;
  },

  settle(bet) {
    const sid = Number(bet.sid);
    const player = String(bet.playerName || "").trim();
    if (sid == COLOR_PLUS_SID && player == COLOR_PLUS) {
      const parts = rdescParts(bet.resultDetails);
      if (parts.length != 4 || bet.betType != "L") return null;
      const pays = colorPlusPay(parts[3]);
      if (pays === null) return null; // unknown wording: stake back
      return settleAmount(bet, pays > 0, { win: stakeOf(bet) * pays, lose: -stakeOf(bet) });
    }
    if (TOTALS[sid] && TOTALS[sid] == player) {
      const lines = linesOf(bet.betFor);
      const totals = totalsOf(bet.resultDetails);
      if (!lines || !totals) return null; // unreadable: stake back
      const total = sid == 3 ? totals.A : totals.B;
      // Yes (back) came: total reached the Yes line; No (lay) is won only below the No line, so for it "came" = at or over the No line
      return settleAmount(bet, bet.betType == "K" ? total >= lines.lineNo : total >= lines.lineYes);
    }
    if (BACCARATS[sid] && BACCARATS[sid] == player) {
      if (bet.betType != "L") return null;
      const winner = miniBaccaratWinner(bet.resultDetails);
      if (!PLAYERS.includes(winner) && winner.toLowerCase() != "tie") return null; // unreadable: stake back
      return settleAmount(bet, winner == PLAYERS[sid - 5]); // tie: both sides lose
    }
    if ((sid != 1 && sid != 2) || PLAYERS[sid - 1] != player) return null; // unknown selection: stake back
    const winner = rdescParts(bet.resultDetails)[0];
    if (!PLAYERS.includes(winner)) return null; // tie / unreadable: stake back
    return settleAmount(bet, player == winner);
  },

  showResult(resultData) {
    return rdescParts(resultData)[0] || resultData.winnat || resultData.win;
  },

  // independent: the win field (1 = Player A, 2 = Player B)
  expect(bet, result) {
    const sid = Number(bet.sid);
    if (sid == COLOR_PLUS_SID) {
      const pays = colorPlusFromCards(result.card);
      if (pays === undefined || bet.betType != "L") return undefined;
      return pays > 0 ? stakeOf(bet) * pays : -stakeOf(bet);
    }
    if (TOTALS[sid]) {
      const lines = linesOf(bet.betFor);
      const totals = cardTotals(result.card);
      if (!lines || !totals) return undefined;
      const total = sid == 3 ? totals.A : totals.B;
      return settleAmount(bet, bet.betType == "K" ? total >= lines.lineNo : total >= lines.lineYes);
    }
    if (BACCARATS[sid]) {
      const winner = baccaratOf(result.card);
      if (!winner || bet.betType != "L") return undefined;
      return settleAmount(bet, winner == PLAYERS[sid - 5]);
    }
    if (sid != 1 && sid != 2) return 0;
    if (result.win != "1" && result.win != "2") return 0;
    return settleAmount(bet, sid == Number(result.win));
  },

  openFeedForTest(feedData) {
    const copy = JSON.parse(JSON.stringify(feedData));
    copy.sub = copy.sub.filter((item) => isMainItem(item) || isColorPlusItem(item) || isTotalItem(item) || isBaccaratItem(item));
    copy.card = "1,1,1,1";
    copy.sub.forEach((item) => {
      item.gstatus = "OPEN";
      if (isTotalItem(item)) { item.b = 15; item.bbhav = 105; item.l = 14; item.lbhav = 95; return; }
      if (!(item.b > 0)) item.b = isColorPlusItem(item) ? 2 : isBaccaratItem(item) ? 2.1 : 1.98;
    });
    return copy;
  },

  cases: (() => {
    const won = { rdesc: "Player B#Player A (A : 3  |  B : 0)#A : 14  |  B : 21#No", card: "JHH,JDD,3DD,10HH", win: "2" };
    const bet = (sid, playerName, betType, resultDetails, betFor = "patti2") => ({ sid, playerName, betFor, betType, amount: 100, profit: betType == "L" ? 98 : 100, loss: betType == "L" ? -100 : -91, resultDetails });
    return [
      { name: "Player B wins (back)", bet: bet(2, "Player B", "L", won), want: 98 },
      { name: "Player A loses (back)", bet: bet(1, "Player A", "L", won), want: -100 },
      { name: "lay on the winner loses", bet: bet(2, "Player B", "K", won), want: -91 },
      { name: "lay on the loser wins", bet: bet(1, "Player A", "K", won), want: 100 },
      { name: "tie: stake back", bet: bet(1, "Player A", "L", { rdesc: "Tie#Tie (A : 3  |  B : 3)#A : 13  |  B : 13#No", card: "10HH,10DD,3DD,3HH", win: "0" }), want: 0 },
      // won: A has J + 3 = 14 (baccarat 3), B has J + 10 = 21 (baccarat 0)
      { name: "Mini Baccarat A wins (3 against 0)", bet: { ...bet(5, "Mini Baccarat A", "L", won, "Mini Baccarat"), profit: 110 }, want: 110 },
      { name: "Mini Baccarat B loses", bet: { ...bet(6, "Mini Baccarat B", "L", won, "Mini Baccarat"), profit: 110 }, want: -100 },
      { name: "Mini Baccarat on a tie: both sides lose", bet: { ...bet(5, "Mini Baccarat A", "L", { rdesc: "Player A#Tie (A : 3  |  B : 3)#A : 13  |  B : 3#No", card: "10HH,3DD,3HH,KDD", win: "1" }, "Mini Baccarat"), profit: 110 }, want: -100 },
      { name: "Total A Yes 15: total 14 loses", bet: { ...bet(3, "Total A", "L", won, "total:15:14"), profit: 105 }, want: -100 },
      { name: "Total B Yes 15: total 21 wins 105", bet: { ...bet(4, "Total B", "L", won, "total:15:14"), profit: 105 }, want: 105 },
      { name: "Total A No 14: total 14 (between the lines) loses 95", bet: { ...bet(3, "Total A", "K", won, "total:15:14"), profit: 100, loss: -95 }, want: -95 },
      { name: "Total B No 14: total 21 loses 95", bet: { ...bet(4, "Total B", "K", won, "total:15:14"), profit: 100, loss: -95 }, want: -95 },
      { name: "Total A No 14: total 13 wins the stake", bet: { ...bet(3, "Total A", "K", { rdesc: "Player B#Player B (A : 3  |  B : 7)#A : 13  |  B : 17#No", card: "10HH,7DD,3DD,10SS", win: "2" }, "total:15:14"), profit: 100, loss: -95 }, want: 100 },
      { name: "Total with an unreadable betFor: stake back", bet: bet(3, "Total A", "L", won, "Total A"), want: 0 },
      { name: "Color Plus, nothing came: stake lost", bet: bet(7, "Color Plus", "L", won, "Color Plus"), want: -100 },
      { name: "Color Plus, three card sequence: 3x", bet: bet(7, "Color Plus", "L", { rdesc: "Player B#Player B (A : 2  |  B : 7)#A : 12  |  B : 7#Three card Sequence", card: "5SS,4CC,7HH,3CC", win: "2" }, "Color Plus"), want: 300 },
      { name: "Color Plus, four of a kind: 200x", bet: bet(7, "Color Plus", "L", { rdesc: "Tie#Tie (A : 6  |  B : 6)#A : 6  |  B : 6#Four of a kind", card: "3SS,3CC,3HH,3DD", win: "0" }, "Color Plus"), want: 20000 },
      { name: "Color Plus, unknown wording: stake back", bet: bet(7, "Color Plus", "L", { rdesc: "Player B#Player B (A : 2  |  B : 7)#A : 12  |  B : 7#Jackpot", card: "5SS,4CC,7HH,3CC", win: "2" }, "Color Plus"), want: 0 },
    ];
  })(),

  payload: { roundId: "136261123210226", sid: "1", rate: "1.98", amount: 100, casinoType: "patti2", eventId: "3087", betFor: "patti2", isLay: false },
  notes: [
    "Player A / Player B: betFor = sub[].subtype = 'patti2'",
    "Color Plus (sid 7): betFor = 'Color Plus', rate = sub.b (2), back only, open only before the first card. It pays by the table, not by the rate: Three card Sequence 3x, Four card color 9x, Four card Sequence 9x, Three of a kind 12x, Three card pure Sequence 15x, Four card pure Sequence 150x, Four of a kind 200x the amount (only the best one); nothing -> the amount is lost",
    "back (sub[].b) always; lay (sub[].l) only when the feed shows a lay rate (after the first cards) — send isLay true with rate = l",
    "equal hands (no winner in the result): the stake is returned",
    "Total A / Total B (sid 3, 4): Yes = back with rate 1 + bbhav / 100 (105 -> 2.05), No = lay (isLay true) with rate 1 + lbhav / 100; betFor 'total:<b>:<l>' with the lines shown (e.g. total:15:14)",
    "Mini Baccarat A / B (sid 5, 6): back only, rate = sub.b, betFor 'Mini Baccarat'; equal last digits: both sides lose",
  ],
};

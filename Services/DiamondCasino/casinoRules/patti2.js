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
// Still blocked, because the settlement could not be established from the provider data:
//   Total A / Total B   — a line market (rate 15 / 14 is the line, the price is bbhav / lbhav); the common bet flow would pay (rate - 1) x stake
//   Mini Baccarat A / B — what happens on a tie (same last digit) is not in the result; the rates (2.1 / 2.1) show a tie is not a simple refund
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

module.exports = {
  casinoType: "patti2",
  eventId: 3087,
  resultNames: ["2 Cards Teenpatti"],
  backOnly: false,

  parseFeed(feedData) {
    if (!feedData || !Array.isArray(feedData.sub) || !feedData.mid) return null;
    const selections = feedData.sub.map((item) => {
      const main = isMainItem(item);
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
    return selection.market;
  },

  // equal hands: nobody wins (stake is returned)
  allCanLose() {
    return true;
  },

  // side markets are blocked (see the top of this file)
  validateBet(bodyData, selection) {
    if (!selection || selection.blocked) return BLOCKED_MESSAGE;
    if (Number(selection.sid) == COLOR_PLUS_SID && bodyData.layBackType == "lay") return BLOCKED_MESSAGE;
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
    if ((sid != 1 && sid != 2) || PLAYERS[sid - 1] != player) return null; // blocked side markets: stake back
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
    if (sid != 1 && sid != 2) return 0;
    if (result.win != "1" && result.win != "2") return 0;
    return settleAmount(bet, sid == Number(result.win));
  },

  // the blocked side markets are left out, so the generic test only walks the selections that can be bet on
  openFeedForTest(feedData) {
    const copy = JSON.parse(JSON.stringify(feedData));
    copy.sub = copy.sub.filter((item) => isMainItem(item) || isColorPlusItem(item));
    copy.card = "1,1,1,1";
    copy.sub.forEach((item) => { item.gstatus = "OPEN"; if (!(item.b > 0)) item.b = isColorPlusItem(item) ? 2 : 1.98; });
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
      { name: "Mini Baccarat is blocked: stake back", bet: bet(5, "Mini Baccarat A", "L", won, "Mini Baccarat A"), want: 0 },
      { name: "Total is blocked: stake back", bet: bet(4, "Total B", "L", won, "Total B"), want: 0 },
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
    "NOT available (the API answers 'This bet is not available'): Total A / Total B, Mini Baccarat A / B — hide or disable them",
  ],
};

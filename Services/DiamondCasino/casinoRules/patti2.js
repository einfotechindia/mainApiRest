// 2 Cards Teenpatti — casinoType patti2, eventId 3087
//   feed   : { mid, card: "3SS,6CC,ADD,1", sub: [{ sid, nat, b, l, bbhav, lbhav, gstatus, subtype, etype }] }
//              sid 1,2  "Player A" / "Player B"                 subtype patti2    (back; lay appears once cards are out)
//              sid 3,4  "Total A" / "Total B"                   subtype total     (line market: b / l are the LINE (15 / 14), bbhav / lbhav the price)
//              sid 5,6  "Mini Baccarat A" / "Mini Baccarat B"   subtype Baccarat  (back only)
//              sid 7    "Color Plus"                            subtype plus      (back only, open before the first card)
//   result : { rdesc: "Player B#Player A (A : 3  |  B : 0)#A : 14  |  B : 21#No", card: "JHH,JDD,3DD,10HH", win: "2", ename: "2 Cards Teenpatti" }
//            rdesc parts: winner # mini baccarat winner (last digit of each total) # totals # color plus.  Cards alternate A, B, A, B.
//
// ONLY the main market (Player A / Player B) is handled. Blocked, because the settlement could not be established from the provider data:
//   Total A / Total B   — a line market (rate 15 / 14 is the line, the price is bbhav / lbhav); the common bet flow would pay (rate - 1) x stake
//   Mini Baccarat A / B — what happens on a tie (same last digit) is not in the result; the rates (2.1 / 2.1) show a tie is not a simple refund
//   Color Plus          — payout table unknown and no winning round was seen
const { settleAmount, rdescParts } = require("./_helpers");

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
        open: item.gstatus == "OPEN",
        market: main ? item.subtype : String(item.nat || "").trim(),
        blocked: !main,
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
    return !selection || selection.blocked ? BLOCKED_MESSAGE : null;
  },

  settle(bet) {
    const sid = Number(bet.sid);
    const player = String(bet.playerName || "").trim();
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
    if (sid != 1 && sid != 2) return 0;
    if (result.win != "1" && result.win != "2") return 0;
    return settleAmount(bet, sid == Number(result.win));
  },

  // the blocked side markets are left out, so the generic test only walks the selections that can be bet on
  openFeedForTest(feedData) {
    const copy = JSON.parse(JSON.stringify(feedData));
    copy.sub = copy.sub.filter(isMainItem);
    copy.sub.forEach((item) => { item.gstatus = "OPEN"; if (!(item.b > 0)) item.b = 1.98; });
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
      { name: "Color Plus is blocked: stake back", bet: bet(7, "Color Plus", "L", won, "Color Plus"), want: 0 },
    ];
  })(),

  payload: { roundId: "136261123210226", sid: "1", rate: "1.98", amount: 100, casinoType: "patti2", eventId: "3087", betFor: "patti2", isLay: false },
  notes: [
    "only Player A / Player B can be bet on: betFor = sub[].subtype = 'patti2'",
    "back (sub[].b) always; lay (sub[].l) only when the feed shows a lay rate (after the first cards) — send isLay true with rate = l",
    "equal hands (no winner in the result): the stake is returned",
    "NOT available (the API answers 'This bet is not available'): Total A / Total B, Mini Baccarat A / B, Color Plus — hide or disable them",
  ],
};

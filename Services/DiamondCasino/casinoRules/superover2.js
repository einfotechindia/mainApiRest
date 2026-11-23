// Super Over 2 (IND v ENG): same game as superover (one over of 6 balls each, innings ends at 2 wickets), newer feed shape.
//   feed   : { t1: { gmid, card: "3CC|3CC|4CC|10CC|1|1", ename: "IND Vs ENG Super Over2" },
//              t2: [{ mname: "Bookmaker", gtype: "match1", status: "OPEN", section: [{ sid: 1|2, nat: "IND"|"ENG", gstatus: "ACTIVE"|"SUSPENDED",
//                      odds: [{ otype: "back", odds: 1.66 }, { otype: "lay", odds: 1.75 }] }] },
//                   { mname: "Fancy",  gtype: "fancy",  section: run-line rows ("1 over run IND", "1 over run bhav IND") }      -> NOT offered
//                   { mname: "Fancy1", gtype: "fancy1", section: ball rows (" 0.5 Over Wicket IND" …, back only) + "Common …" rows }] }
//   result : { rid, win: "1"|"2"|"0", winnat, rdesc: "IND : 21 | ENG : 14", score: [{ cid, nat, sid, ing, run, card, wkt }] }
// Settlement lives in superover.js (shared engine).
const { makeRule, scoreLines, back, lay } = require("./superover").shared;

const indWin = { rid: "79365337564", win: "1", winnat: "IND", rdesc: "IND : 21 | ENG : 14", score: [...scoreLines("IND", 1, "2 3 4 6 10 6", "CC"), ...scoreLines("ENG", 2, "A 6 3 10 4 10", "CC")] };
const tieResult = { rid: "76918820820", win: "0", winnat: "", rdesc: "IND : 15 | ENG : 15", score: [...scoreLines("IND", 1, "A A 4 K 6 3", "CC"), ...scoreLines("ENG", 2, "4 6 K 4 10 A", "CC")] };
const twoWickets = { rid: "62434184661", win: "2", winnat: "ENG", rdesc: "IND : 10 | ENG : 14", score: [...scoreLines("IND", 1, "6 4 K K", "CC"), ...scoreLines("ENG", 2, "3 10 3 A A 6", "CC")] };

module.exports = makeRule({
  casinoType: "superover2",
  eventId: 3073,
  resultNames: ["IND Vs ENG Super Over2"],
  ballsPerInnings: 6,
  tie: false,
  teamsLabel: "IND / ENG",
  matchBetFor: "match1",
  payload: { roundId: "53679226473", sid: "1", rate: "1.66", amount: 100, casinoType: "superover2", eventId: "3073", betFor: "match1", isLay: false },
  cases: [
    { name: "match: back the winner", bet: back(1, "IND", indWin, 66), want: 66 },
    { name: "match: back the loser", bet: back(2, "ENG", indWin), want: -100 },
    { name: "match: lay the winner loses", bet: lay(1, "IND", indWin, -75), want: -75 },
    { name: "match: lay the loser wins", bet: lay(2, "ENG", indWin), want: 100 },
    { name: "match tie: back gets the stake back", bet: back(2, "ENG", tieResult), want: 0 },
    { name: "match tie: lay gets the stake back", bet: lay(1, "IND", tieResult), want: 0 },
    { name: "ball 5 IND is 10: Zero wins (name with a leading space)", bet: back(36, " 0.5 Over Zero IND", indWin, 494), want: 494 },
    { name: "ball 5 IND is 10: Wicket loses", bet: back(35, " 0.5 Over Wicket IND", indWin, 494), want: -100 },
    { name: "ball 4 IND is K: Wicket wins", bet: back(29, " 0.4 Over Wicket IND", tieResult, 513), want: 513 },
    { name: "ball 2 ENG is 6: Boundry wins", bet: back(58, " 0.2 Over Boundry ENG", indWin, 264), want: 264 },
    { name: "ball 1 ENG is A: One wins", bet: back(49, " 0.1 Over One ENG", indWin, 570), want: 570 },
    { name: "ball 3 ENG is 3: Two loses", bet: back(62, " 0.3 Over Two ENG", indWin, 532), want: -100 },
    { name: "innings over after 4 balls (2 wickets): ball 5 bet gets the stake back", bet: back(40, " 0.5 Over Boundry IND", twoWickets, 274), want: 0 },
    { name: "result text and win disagree -> stake back", bet: back(1, "IND", { ...indWin, win: "2" }), want: 0 },
  ],
});

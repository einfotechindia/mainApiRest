// Mini Super Over (IND v AUS): 4 balls each, the innings ends at the FIRST wicket or when the chase is done. Same cards as superover.
//   feed   : new shape (see superover2.js): t1.gmid, t2 = [Bookmaker "match1" (IND / AUS, back + lay), Fancy (run lines, NOT offered),
//            Fancy1 "fancy1" = ball rows ("0.2 Over Wicket IND" …, back only), "Tie" (sid 9, back + lay), "Common Wicket IND" (NOT offered)]
//   result : { rid, win: "1"|"2"|"0", winnat, rdesc: "IND : 18 | AUS : 1", score: [{ cid, nat, sid, ing, run, card, wkt }] }
// Settlement lives in superover.js (shared engine).
const { makeRule, scoreLines, back, lay } = require("./superover").shared;

const indWin = { rid: "8286056161", win: "1", winnat: "IND", rdesc: "IND : 18 | AUS : 1", score: [...scoreLines("IND", 1, "6 3 3 6", "DD"), ...scoreLines("AUS", 2, "A 10 K", "DD")] };
const tieResult = { rid: "8830923162", win: "0", winnat: "", rdesc: "IND : 14 | AUS : 14", score: [...scoreLines("IND", 1, "A 4 6 3", "DD"), ...scoreLines("AUS", 2, "2 6 4 2", "DD")] };
const firstBallOut = { rid: "7430249544", win: "2", winnat: "AUS", rdesc: "IND : 0 | AUS : 4", score: [...scoreLines("IND", 1, "K", "DD"), ...scoreLines("AUS", 2, "10 4", "DD")] };

module.exports = makeRule({
  casinoType: "superover3",
  eventId: 3064,
  resultNames: ["Mini SuperOver"],
  ballsPerInnings: 4,
  tie: true,
  teamsLabel: "IND / AUS",
  matchBetFor: "match1",
  payload: { roundId: "7283839006", sid: "2", rate: "1.74", amount: 100, casinoType: "superover3", eventId: "3064", betFor: "match1", isLay: false },
  extraNotes: ['Tie (sid 9): back and lay, betFor = "Tie"; wins when both teams finish on the same runs.'],
  cases: [
    { name: "match: back the winner", bet: back(1, "IND", indWin, 98), want: 98 },
    { name: "match: back the loser", bet: back(2, "AUS", indWin), want: -100 },
    { name: "match: lay the loser wins", bet: lay(2, "AUS", indWin, -79), want: 100 },
    { name: "match: lay the winner loses", bet: lay(1, "IND", indWin, -3), want: -3 },
    { name: "match tie: back gets the stake back", bet: back(1, "IND", tieResult), want: 0 },
    { name: "match tie: lay gets the stake back", bet: lay(2, "AUS", tieResult), want: 0 },
    { name: "Tie back wins on a tie", bet: back(9, "Tie", tieResult, 1126), want: 1126 },
    { name: "Tie lay loses on a tie", bet: lay(9, "Tie", tieResult, -1376), want: -1376 },
    { name: "Tie back loses when a team wins", bet: back(9, "Tie", indWin, 1126), want: -100 },
    { name: "Tie lay wins when a team wins", bet: lay(9, "Tie", indWin, -1376), want: 100 },
    { name: "ball 1 IND is K: Wicket wins", bet: back(10, "0.1 Over Wicket IND", firstBallOut, 560), want: 560 },
    { name: "ball 1 IND is K: Zero loses", bet: back(11, "0.1 Over Zero IND", firstBallOut, 560), want: -100 },
    { name: "innings over after the first wicket: ball 2 bet gets the stake back", bet: back(16, "0.2 Over Wicket IND", firstBallOut, 525), want: 0 },
    { name: "ball 2 AUS is 4: Boundry wins", bet: back(45, "0.2 Over Boundry AUS", firstBallOut, 215), want: 215 },
    { name: "ball 1 AUS is 10: Zero wins", bet: back(35, "0.1 Over Zero AUS", firstBallOut, 560), want: 560 },
    { name: "ball 4 IND is 6: Three loses", bet: back(32, "0.4 Over Three IND", indWin, 465), want: -100 },
    { name: "ball 5 does not exist in the mini game", bet: back(99, "0.5 Over Wicket IND", indWin, 465), want: 0 },
  ],
});

// Five Five Cricket (AUS v IND, 5 overs each, card cricket: A = 1, 2, 3, 4, 6 runs, 10 = dot ball, K = wicket).
//   feed   : { t1: [{ mid, autotime, C1..C6 (cards of the current over) }],
//              t2: [{ sid: 1|2, nat: "AUS"|"IND", b1, l1, status: "ACTIVE"|"SUSPENDED", gtype: "cricketv3" }]   match odds (back + lay)
//              t3: [{ sid: 1.., nat: "Aus Over 1" … "Ind Over 5", b1 = yes line, l1 = no line, bs1 / ls1 = prices, gtype: "cricketv3fancy" }] -> NOT offered
//            NOTE: t3 sids overlap the match sids (e.g. "Aus Over 1" has sid 1) — only t2 rows are ever selections here.
//   result : { mid, win: "1"|"2" ("0" would be a tie), desc: "AUS : 58 | IND : 60", score: [{ cid, nat: "Australia", sid, ing, oc, run, card, wkt }] }
// Only match odds are offered; settlement lives in superover.js (shared engine, ball markets switched off).
const { makeRule, scoreLines, back, lay } = require("./superover").shared;

const ausWin = { mid: "8030394465", win: "1", desc: "AUS : 63 | IND : 61", score: [...scoreLines("Australia", 1, "6 6 6 6 6 6 6 6 6 6 4 4 A", "CC"), ...scoreLines("India", 2, "6 6 6 6 6 6 6 6 6 6 A K", "CC")] };
const indWin = { mid: "7979792326", win: "2", desc: "AUS : 58 | IND : 60", score: [...scoreLines("Australia", 1, "6 6 6 6 6 6 6 6 6 4 K", "CC"), ...scoreLines("India", 2, "6 6 6 6 6 6 6 6 6 6", "CC")] };
const tieResult = { mid: "1", win: "0", desc: "AUS : 60 | IND : 60", score: [...scoreLines("Australia", 1, "6 6 6 6 6 6 6 6 6 6", "CC"), ...scoreLines("India", 2, "6 6 6 6 6 6 6 6 6 6", "CC")] };

module.exports = makeRule({
  casinoType: "cricketv3",
  eventId: 3042,
  resultNames: [],
  ballsPerInnings: 0,
  tie: false,
  teamsLabel: "AUS / IND",
  matchBetFor: "cricketv3",
  payload: { roundId: "6699471172", sid: "1", rate: "1.4", amount: 100, casinoType: "cricketv3", eventId: "3042", betFor: "cricketv3", isLay: false },
  extraNotes: ['The "Aus Over 1" … "Ind Over 5" rows reuse sid 1, 2, … — a bet with sid 1 / 2 is always the match odds bet on AUS / IND.'],
  cases: [
    { name: "match: back the winner", bet: back(1, "AUS", ausWin, 40), want: 40 },
    { name: "match: back the loser", bet: back(2, "IND", ausWin), want: -100 },
    { name: "match: lay the winner loses", bet: lay(1, "AUS", ausWin, -45), want: -45 },
    { name: "match: lay the loser wins", bet: lay(2, "IND", ausWin), want: 100 },
    { name: "match: second team wins", bet: back(2, "IND", indWin, 98), want: 98 },
    { name: "match tie: back gets the stake back", bet: back(1, "AUS", tieResult), want: 0 },
    { name: "match tie: lay gets the stake back", bet: lay(2, "IND", tieResult), want: 0 },
    { name: "over (session) row is never settled", bet: back(1, "Aus Over 1", ausWin, 1400), want: 0 },
    { name: "result text and win disagree -> stake back", bet: back(1, "AUS", { ...ausWin, win: "2" }), want: 0 },
    { name: "result text unreadable -> stake back", bet: back(1, "AUS", { ...ausWin, desc: "" }), want: 0 },
  ],
});

// Super Over (card cricket): ENG v RSA, one over (6 balls) each, an innings also ends at 2 wickets or when the chase is done.
// Cards: A = 1 run, 2 = 2, 3 = 3, 4 = 4, 6 = 6, 10 = dot ball (0), K = wicket (0).
//
//   feed   : { t1: [{ mid, autotime, C1..C6 }],
//              t2: [{ sid: 1|2, nat: "ENG"|"RSA", b1, l1, status: "ACTIVE"|"SUSPENDED", gtype: "superover" }]   match odds (back + lay)
//              t3: [{ sid: 3|5, nat: "1 over run bhav ENG" | "1 over run ENG", b1 = l1 = run line, bs1 / ls1 = prices }]  session  -> NOT offered
//              t4: [{ sid, nat: "0.4 Over Wicket ENG" …, b1, l1: 0, status }, "Common Wicket ENG", "Common Boundry ENG"] ball markets (back only)
//   result : { mid, win: "1"|"2"|"0" (tie), desc: "ENG : 21 | RSA : 17",
//              score: [{ cid, nat: "ENG", sid: 1, ing: 1, run: 3, card: "3SS", wkt: false }, …] }  one entry per ball, in order
//
// The same engine serves superover2, superover3 and cricketv3 (they call makeRule below with their own settings).
const { parseCard, settleAmount } = require("./_helpers");

const clean = (text) => String(text === undefined || text === null ? "" : text).replace(/\s+/g, " ").trim();
const BALL_NAME = /^(\d+)\.(\d+) Over (Wicket|Zero|One|Two|Three|Boundry|Boundary) (.+)$/i;
const OUTCOME_OF_WORD = { wicket: "W", zero: "0", one: "1", two: "2", three: "3", boundry: "B", boundary: "B" };
const OUTCOME_OF_RUN = { 0: "0", 1: "1", 2: "2", 3: "3", 4: "B", 6: "B" };
const OUTCOME_OF_RANK = { K: "W", 10: "0", A: "1", 2: "2", 3: "3", 4: "B", 6: "B" };

// "0.4 Over Wicket ENG" -> { over: 0, ball: 4, outcome: "W", team: "ENG" }, anything else -> null
function parseBallName(name) {
  const match = clean(name).match(BALL_NAME);
  if (!match) return null;
  return { over: Number(match[1]), ball: Number(match[2]), outcome: OUTCOME_OF_WORD[match[3].toLowerCase()], team: clean(match[4]) };
}

// result text "ENG : 21 | RSA : 17" -> { teams: ["ENG", "RSA"], runs: [21, 17], win: "1" }.
// null when the text cannot be read or does not agree with `win` (then every bet of the round gets its stake back).
function readResult(resultDetails) {
  if (!resultDetails) return null;
  const text = clean(resultDetails.desc ? resultDetails.desc : resultDetails.rdesc);
  const match = text.match(/^(.+?) ?: ?(\d+) ?\| ?(.+?) ?: ?(\d+)$/);
  if (!match) return null;
  const teams = [clean(match[1]), clean(match[3])];
  const runs = [Number(match[2]), Number(match[4])];
  const win = String(resultDetails.win);
  const agrees = (win == "1" && runs[0] > runs[1]) || (win == "2" && runs[1] > runs[0]) || (win == "0" && runs[0] == runs[1]);
  if (!agrees || teams[0] == teams[1]) return null;
  return { teams, runs, win };
}

// balls of one innings in the order they were bowled (teamNumber: 1 = first team of the result text, 2 = second)
function ballsOf(resultDetails, teamNumber) {
  if (!resultDetails || !Array.isArray(resultDetails.score)) return null;
  return resultDetails.score.filter((ball) => ball && Number(ball.sid) == teamNumber).sort((a, b) => Number(a.cid) - Number(b.cid));
}

// card slots of the current innings as the feed shows them ("1" = not dealt yet); null when the feed has none
function cardSlots(feedData) {
  if (!feedData || !feedData.t1) return null;
  let slots = null;
  if (Array.isArray(feedData.t1)) {
    const row = feedData.t1[0] || {};
    slots = Object.keys(row).filter((key) => /^C\d+$/.test(key)).sort((a, b) => Number(a.slice(1)) - Number(b.slice(1))).map((key) => clean(row[key]));
  } else if (typeof feedData.t1.card == "string") {
    slots = feedData.t1.card.split(/[|,]/).map(clean);
  }
  return slots && slots.length > 0 && slots.every((card) => card) ? slots : null;
}

// settings: { casinoType, eventId, resultNames, ballsPerInnings (0 = no ball markets), tie (true when the feed has a "Tie" selection),
//             teamsLabel, payload, cases, extraNotes }
function makeRule(settings) {
  const { casinoType, ballsPerInnings, tie } = settings;

  // one feed row -> selection, or null when this row is not offered
  const toSelection = (group, sid, nat, back, lay, open) => {
    const name = clean(nat);
    const ballName = parseBallName(name);
    let market = null;
    if (group.isMatch && (Number(sid) == 1 || Number(sid) == 2) && name) market = group.betFor;
    else if (group.isBallGroup && tie && name == "Tie") market = "Tie";
    else if (group.isBallGroup && ballsPerInnings && ballName && ballName.over == 0 && ballName.ball >= 1 && ballName.ball <= ballsPerInnings) market = name;
    if (!market) return null; // session (run line) markets, "Common …" markets and anything unknown cannot be bet on
    return { sid, nat, back: Number(back) || 0, lay: Number(lay) || 0, open: open && Number(back) > 0, market };
  };

  const rule = {
    casinoType,
    eventId: settings.eventId,
    resultNames: settings.resultNames || [],
    backOnly: false,

    parseFeed(feedData) {
      if (!feedData || !Array.isArray(feedData.t2)) return null;
      const selections = [];
      let roundId = "";
      if (Array.isArray(feedData.t1)) {
        // old shape: t1[0].mid, t2 = match odds rows, t4 = ball rows
        roundId = feedData.t1[0] ? feedData.t1[0].mid : "";
        const groups = [
          { rows: feedData.t2, isMatch: true },
          { rows: Array.isArray(feedData.t4) ? feedData.t4 : [], isBallGroup: true },
        ];
        for (const group of groups) {
          for (const row of group.rows) {
            if (!row) continue;
            const selection = toSelection({ ...group, betFor: clean(row.gtype) || casinoType }, row.sid, row.nat, row.b1, row.l1, row.status == "ACTIVE");
            if (selection) selections.push(selection);
          }
        }
      } else if (feedData.t1) {
        // new shape: t1.gmid, t2 = markets [{ mname, gtype, status, section: [{ sid, nat, gstatus, odds: [{ otype, odds }] }] }]
        roundId = feedData.t1.gmid;
        for (const marketRow of feedData.t2) {
          if (!marketRow || !Array.isArray(marketRow.section)) continue;
          const group = { isMatch: marketRow.gtype == "match1", isBallGroup: marketRow.gtype == "fancy1", betFor: clean(marketRow.gtype) };
          for (const row of marketRow.section) {
            const priceOf = (type) => {
              const price = (Array.isArray(row.odds) ? row.odds : []).find((item) => item && item.otype == type);
              return price ? price.odds : 0;
            };
            const selection = toSelection(group, row.sid, row.nat, priceOf("back"), priceOf("lay"), marketRow.status == "OPEN" && row.gstatus == "ACTIVE");
            if (selection) selections.push(selection);
          }
        }
      }
      if (!roundId || String(roundId) == "0" || selections.length == 0) return null;
      return { roundId: String(roundId), selections };
    },

    // match odds: the feed's own market name; ball / Tie selections: the selection name (trimmed)
    betForOf(selection) {
      return selection.market;
    },

    // match odds: one of the two teams wins, or it is a tie and both bets are returned -> they never lose together.
    // every other selection is a market of its own.
    allCanLose(market) {
      const isMatchMarket = market == casinoType || market == "match1";
      return !isMatchMarket;
    },

    // Ball bets: the feed must show exactly (ball - 1) cards of the current innings, i.e. this ball is not dealt yet.
    // (Ball markets have no lay price: the lay rate is 0, so the odds check already rejects a lay bet.)
    validateBet(bodyData, selection, parsed, feedData) {
      const ballName = parseBallName(selection.nat);
      if (!ballName) return null;
      const cards = cardSlots(feedData);
      if (!cards || cards.filter((card) => card != "1").length != ballName.ball - 1) return "Odds are expired please do bet again";
      return null;
    },

    settle(bet) {
      const result = readResult(bet.resultDetails);
      if (!result) return null;
      const name = clean(bet.playerName);
      const sid = Number(bet.sid);

      // match odds
      const teamIndex = result.teams.indexOf(name);
      if (teamIndex != -1 && (sid == 1 || sid == 2)) {
        if (sid != teamIndex + 1) return null;
        if (result.win == "0") return 0; // tie: stake back
        return settleAmount(bet, result.win == String(sid));
      }

      if (tie && name == "Tie") return settleAmount(bet, result.win == "0");

      // one ball: "0.4 Over Wicket ENG"
      const ballName = ballsPerInnings ? parseBallName(name) : null;
      if (!ballName || ballName.over != 0 || ballName.ball < 1 || ballName.ball > ballsPerInnings) return null;
      const battingTeam = result.teams.indexOf(ballName.team);
      if (battingTeam == -1) return null;
      const balls = ballsOf(bet.resultDetails, battingTeam + 1);
      if (!balls) return null;
      const ball = balls[ballName.ball - 1];
      if (!ball) return 0; // the innings ended before this ball: stake back
      const card = parseCard(ball.card);
      const fromScore = ball.wkt === true ? "W" : ball.wkt === false ? OUTCOME_OF_RUN[Number(ball.run)] : undefined;
      if (!card || !fromScore || OUTCOME_OF_RANK[card.rank] != fromScore) return null; // card and score line disagree
      return settleAmount(bet, fromScore == ballName.outcome);
    },

    showResult(resultData) {
      const result = readResult(resultData);
      if (!result) return clean(resultData.desc ? resultData.desc : resultData.rdesc) || resultData.win;
      const winner = result.win == "0" ? "Tie" : result.teams[Number(result.win) - 1];
      return `${winner} (${result.teams[0]} : ${result.runs[0]} | ${result.teams[1]} : ${result.runs[1]})`;
    },

    // ───────── used only by tests / the settlement checker ─────────
    // Independent: totals are added up from the score lines (not read from the result text / win), balls are read from the card.
    expect(bet, result) {
      if (!Array.isArray(result.score) || result.score.length == 0) return undefined;
      const totals = [0, 0];
      for (const ball of result.score) {
        if (ball.sid != 1 && ball.sid != 2) return undefined;
        totals[ball.sid - 1] += Number(ball.run);
      }
      const name = clean(bet.playerName);
      const sid = Number(bet.sid);
      if (tie && name == "Tie") return settleAmount(bet, totals[0] == totals[1]);
      const ballName = parseBallName(name);
      if (!ballName) {
        if (sid != 1 && sid != 2) return undefined;
        if (totals[0] == totals[1]) return 0;
        return settleAmount(bet, totals[sid - 1] > totals[2 - sid]);
      }
      const cards = result.score.filter((ball) => clean(ball.nat) == ballName.team).map((ball) => String(ball.card).replace(/(SS|HH|DD|CC)$/, ""));
      const rank = cards[ballName.ball - 1];
      if (rank === undefined) return 0;
      const wanted = { W: ["K"], 0: ["10"], 1: ["A"], 2: ["2"], 3: ["3"], B: ["4", "6"] }[ballName.outcome];
      return settleAmount(bet, wanted.includes(rank));
    },

    openFeedForTest(feedData) {
      const copy = JSON.parse(JSON.stringify(feedData));
      if (Array.isArray(copy.t1)) {
        for (const key of ["t2", "t4"]) {
          (copy[key] || []).forEach((row) => {
            row.status = "ACTIVE";
            if (!(row.b1 > 0)) row.b1 = key == "t2" ? 1.5 : 6.5;
            if (key == "t2" && !(row.l1 > 0)) row.l1 = row.b1 + 0.04;
          });
        }
      } else {
        (copy.t2 || []).forEach((marketRow) => {
          marketRow.status = "OPEN";
          (marketRow.section || []).forEach((row) => {
            row.gstatus = "ACTIVE";
            (row.odds || []).forEach((price) => {
              const hasLay = marketRow.gtype == "match1" || clean(row.nat) == "Tie";
              if (price.otype == "back" && !(price.odds > 0)) price.odds = marketRow.gtype == "match1" ? 1.5 : 6.5;
              if (price.otype == "lay" && hasLay && !(price.odds > 0)) price.odds = marketRow.gtype == "match1" ? 1.54 : 8.5;
            });
          });
        });
      }
      // show exactly the cards that belong before the ball whose rows are listed (see validateBet)
      const listed = (rule.parseFeed(copy) || { selections: [] }).selections.map((selection) => parseBallName(selection.nat)).find((ballName) => ballName);
      const slots = cardSlots(copy);
      if (listed && slots) {
        const fixed = slots.map((card, index) => (index < listed.ball - 1 ? (card != "1" ? card : "2SS") : "1"));
        if (Array.isArray(copy.t1)) fixed.forEach((card, index) => { copy.t1[0]["C" + (index + 1)] = card; });
        else copy.t1.card = fixed.join("|");
      }
      return copy;
    },

    cases: settings.cases || [],
    payload: settings.payload,
    notes: [
      `Match odds (${settings.teamsLabel}): sid 1 / 2, back and lay (isLay true / false), betFor = "${settings.matchBetFor}". The market stays open ball by ball and the rate changes; often only one team has a rate, the other is suspended.`,
      "Rates are decimal: profit = amount x (rate - 1); a lay bet risks amount x (rate - 1) to win amount.",
      "Tie (both teams finish on the same runs): match odds bets get the stake back.",
      ...(ballsPerInnings
        ? [
            `Ball markets ("0.4 Over Wicket ENG", "… Zero", "… One", "… Two", "… Three", "… Boundry"): back only, betFor = the selection name with outer spaces removed (the feed sometimes puts a space in front). Boundry = a 4 or a 6; Zero = dot ball (card 10), a wicket (card K) is not Zero.`,
            "If the innings ends before that ball is bowled the stake is returned.",
          ]
        : []),
      ...(settings.extraNotes || []),
      "Not available (bets are rejected): the run-line / session rows (\"1 over run …\", \"1 over run bhav …\", \"… Over 5\") and the \"Common Wicket / Common Boundry\" rows.",
      "roundId = the game round id (t1[0].mid in the old feed shape, t1.gmid in the new one), not the mid of the market row.",
    ],
  };
  return rule;
}

// score line helper for the hand-written cases: balls("ENG", 1, "3 K 2 6 6 4") -> score entries of that innings
let nextCid = 1;
function scoreLines(team, teamNumber, cards, suit = "SS") {
  return cards.split(" ").filter(Boolean).map((rank) => ({
    cid: nextCid++, nat: team, sid: teamNumber, ing: teamNumber, oc: 1,
    run: { A: 1, 2: 2, 3: 3, 4: 4, 6: 6 }[rank] || 0, wkt: rank == "K", card: rank + suit,
  }));
}

const tieResult = { mid: "52997701122", win: "0", desc: "ENG : 17 | RSA : 17", score: [...scoreLines("ENG", 1, "A 6 K 3 4 3"), ...scoreLines("RSA", 2, "A 2 6 A A 6")] };
const engWin = { mid: "82240148202", win: "1", desc: "ENG : 21 | RSA : 17", score: [...scoreLines("ENG", 1, "3 K 2 6 6 4"), ...scoreLines("RSA", 2, "K 6 6 2 2 A")] };
const shortInnings = { mid: "65318017499", win: "2", desc: "ENG : 6 | RSA : 12", score: [...scoreLines("ENG", 1, "K 6 K"), ...scoreLines("RSA", 2, "10 6 6")] };
const back = (sid, playerName, resultDetails, profit = 50) => ({ sid, playerName, betType: "L", amount: 100, profit, loss: -100, result: resultDetails.win, resultDetails });
const lay = (sid, playerName, resultDetails, loss = -50) => ({ sid, playerName, betType: "K", amount: 100, profit: 100, loss, result: resultDetails.win, resultDetails });

module.exports = makeRule({
  casinoType: "superover",
  eventId: 3060,
  resultNames: [],
  ballsPerInnings: 6,
  tie: false,
  teamsLabel: "ENG / RSA",
  matchBetFor: "superover",
  payload: { roundId: "55466490763", sid: "2", rate: "1.44", amount: 100, casinoType: "superover", eventId: "3060", betFor: "superover", isLay: false },
  cases: [
    { name: "match: back the winner", bet: back(1, "ENG", engWin), want: 50 },
    { name: "match: back the loser", bet: back(2, "RSA", engWin), want: -100 },
    { name: "match: lay the winner loses", bet: lay(1, "ENG", engWin), want: -50 },
    { name: "match: lay the loser wins", bet: lay(2, "RSA", engWin), want: 100 },
    { name: "match tie: back gets the stake back", bet: back(1, "ENG", tieResult), want: 0 },
    { name: "match tie: lay gets the stake back", bet: lay(2, "RSA", tieResult), want: 0 },
    { name: "match: result text and win disagree -> stake back", bet: back(1, "ENG", { ...engWin, win: "2" }), want: 0 },
    { name: "match: team name on another sid -> stake back", bet: back(2, "ENG", engWin), want: 0 },
    { name: "ball 2 ENG is K: Wicket wins", bet: back(17, "0.2 Over Wicket ENG", engWin, 713), want: 713 },
    { name: "ball 2 ENG is K: Zero loses (a wicket is not a dot ball)", bet: back(18, " 0.2 Over Zero ENG", engWin, 551), want: -100 },
    { name: "ball 1 RSA (2nd innings) is 10: Zero wins", bet: back(48, "0.1 Over Zero RSA", shortInnings, 570), want: 570 },
    { name: "ball 1 RSA is 10: Wicket loses", bet: back(47, "0.1 Over Wicket RSA", shortInnings, 570), want: -100 },
    { name: "ball 4 ENG is 6: Boundry wins", bet: back(34, "0.4 Over Boundry ENG", engWin, 209), want: 209 },
    { name: "ball 6 ENG is 4: Boundry wins", bet: back(46, "0.6 Over Boundry ENG", engWin, 261), want: 261 },
    { name: "ball 1 ENG is 3: Three wins", bet: back(15, "0.1 Over Three ENG", engWin, 570), want: 570 },
    { name: "ball 1 ENG is 3: Boundry loses", bet: back(16, "0.1 Over Boundry ENG", engWin, 230), want: -100 },
    { name: "ball 6 RSA is A: One wins", bet: back(79, "0.6 Over One RSA", engWin, 475), want: 475 },
    { name: "ball 3 ENG is 2: Two wins", bet: back(26, "0.3 Over Two ENG", engWin, 513), want: 513 },
    { name: "innings over after 3 balls (2 wickets): ball 4 bet gets the stake back", bet: back(29, "0.4 Over Wicket ENG", shortInnings, 665), want: 0 },
    { name: "session row is never settled", bet: back(5, "1 over run ENG", engWin, 800), want: 0 },
    { name: "score lines missing: ball bet gets the stake back", bet: back(17, "0.2 Over Wicket ENG", { ...engWin, score: undefined }, 713), want: 0 },
  ],
});
// the engine and the case helpers, for superover2 / superover3 / cricketv3
Object.defineProperty(module.exports, "shared", { value: { makeRule, scoreLines, back, lay }, enumerable: false });

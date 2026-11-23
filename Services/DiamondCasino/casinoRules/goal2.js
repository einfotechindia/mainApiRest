// Goal 2 (goal2, eventId 3082) — who scores and how.
//   feed   : { mid, lt, card, rdesc, sub[] = { sid, nat, b, l, gstatus: "OPEN" | "SUSPENDED", subtype } }
//              subtype player : sid 1 … 12  (the players and "No Goal")                 back and lay
//              subtype method : sid 21 … 25 (Shot / Header / Penalty / Free Kick Goal, No Goal)   back and lay
//              subtype combo  : "<player> and <method>", sid = player sid x 100 + method sid   back only
//   result : { rdesc: "Lionel Messi#Header Goal" (player # method), winnat: "Lionel Messi", win: "2" (the player's sid), ename: "Goal 2" }
// The older code looked for the bet's name among the two parts of the result text, so a combo
// ("Lionel Messi and Header Goal") was never paid.
const { settleAmount, rdescParts } = require("./_helpers");

const tidy = (text) => String(text === undefined || text === null ? "" : text).replace(/\s+/g, " ").trim().toUpperCase();
const SUBTYPES = ["player", "method", "combo"];
// "Lionel Messi and Header Goal" -> ["LIONEL MESSI", "HEADER GOAL"]
const comboOf = (name) => {
  const text = tidy(name);
  const index = text.indexOf(" AND ");
  return index == -1 ? null : [text.slice(0, index), text.slice(index + 5)];
};
// which market a saved bet belongs to (betFor is the subtype; older bets carry the name there, so the sid decides)
const marketOfBet = (bet) => {
  const sid = Number(bet.sid);
  if (sid >= 1 && sid <= 12) return "player";
  if (sid >= 21 && sid <= 25) return "method";
  if (sid > 100 && comboOf(bet.playerName)) return "combo";
  return null;
};

module.exports = {
  casinoType: "goal2",
  eventId: 3082,
  resultNames: ["Goal 2"],
  backOnly: false,

  parseFeed(feedData) {
    if (!feedData || !feedData.mid || !Array.isArray(feedData.sub)) return null;
    return {
      roundId: String(feedData.mid),
      selections: feedData.sub.filter((item) => SUBTYPES.includes(item.subtype)).map((item) => ({
        sid: item.sid,
        nat: String(item.nat).trim(),
        back: Number(item.b) || 0,
        lay: item.subtype == "combo" ? 0 : Number(item.l) || 0,
        open: item.gstatus == "OPEN",
        market: item.subtype,
      })),
    };
  },

  betForOf(selection) {
    return selection.market;
  },

  // every round has exactly one player (or No Goal), one method and so one combo
  allCanLose() {
    return false;
  },

  validateBet(bodyData, selection) {
    if (selection.market == "combo" && bodyData.layBackType == "lay") return "This bet is not available";
    return null;
  },

  settle(bet) {
    const parts = rdescParts(bet.resultDetails).map(tidy);
    if (parts.length != 2 || !parts[0] || !parts[1]) return null;
    const market = marketOfBet(bet);
    const name = tidy(bet.playerName);
    if (market == "player") return settleAmount(bet, name == parts[0]);
    if (market == "method") return settleAmount(bet, name == parts[1]);
    if (market == "combo") {
      const combo = comboOf(bet.playerName);
      return bet.betType == "L" ? settleAmount(bet, combo[0] == parts[0] && combo[1] == parts[1]) : null;
    }
    return null;
  },

  showResult(resultData) {
    const parts = rdescParts(resultData);
    return parts.length == 2 && parts[0] ? `${parts[0]} | ${parts[1]}` : String(resultData.winnat || resultData.win);
  },

  // independent as far as the result allows: the player from the win code (= the player's sid) and winnat, the method from the text
  expect(bet, result) {
    const market = marketOfBet(bet);
    const method = tidy(String(result.rdesc || "").split("#")[1]);
    const sid = Number(bet.sid);
    if (market == "player") return settleAmount(bet, sid == Number(result.win));
    if (!method) return undefined;
    if (market == "method") return settleAmount(bet, tidy(bet.playerName) == method);
    if (market == "combo") return settleAmount(bet, Math.floor(sid / 100) == Number(result.win) && comboOf(bet.playerName)[1] == method);
    return undefined;
  },

  openFeedForTest(feedData) {
    const copy = JSON.parse(JSON.stringify(feedData));
    copy.sub.forEach((item) => { item.gstatus = "OPEN"; if (!(item.b > 0)) item.b = 5; });
    return copy;
  },

  cases: (() => {
    const messiHeader = { rdesc: "Lionel Messi#Header Goal", card: "1", winnat: "Lionel Messi", win: "2" };
    const bet = (sid, playerName, betFor, betType, profit = 500) => ({ sid, playerName, betFor, betType, amount: 100, profit: betType == "L" ? profit : 100, loss: betType == "L" ? -100 : -profit, resultDetails: messiHeader });
    return [
      { name: "Lionel Messi wins", bet: bet(2, "Lionel Messi", "player", "L"), want: 500 },
      { name: "Cristiano Ronaldo loses", bet: bet(1, "Cristiano Ronaldo", "player", "L"), want: -100 },
      { name: "lay Cristiano Ronaldo wins", bet: bet(1, "Cristiano Ronaldo", "player", "K"), want: 100 },
      { name: "Header Goal wins", bet: bet(22, "Header Goal", "method", "L", 292), want: 292 },
      { name: "lay Header Goal loses", bet: bet(22, "Header Goal", "method", "K", 333), want: -333 },
      { name: "Lionel Messi and Header Goal wins (the older code paid this as a loss)", bet: bet(222, "Lionel Messi and Header Goal", "combo", "L", 2500), want: 2500 },
      { name: "Lionel Messi and Shot Goal loses", bet: bet(221, "Lionel Messi and Shot Goal", "combo", "L", 1200), want: -100 },
      { name: "Cristiano Ronaldo and Header Goal loses", bet: bet(122, "Cristiano Ronaldo and Header Goal", "combo", "L", 2500), want: -100 },
      { name: "older bet saved with its name as betFor still settles", bet: bet(2, "Lionel Messi", "Lionel Messi", "L"), want: 500 },
      { name: "player No Goal loses when a goal came", bet: bet(12, "No Goal", "player", "L", 900), want: -100 },
      { name: "no result text: stake back", bet: { sid: 2, playerName: "Lionel Messi", betFor: "player", betType: "L", amount: 100, profit: 500, loss: -100, resultDetails: { win: "2" } }, want: 0 },
    ];
  })(),

  payload: { roundId: "196261124014549", sid: "222", rate: "25", amount: 100, casinoType: "goal2", eventId: "3082", betFor: "combo", isLay: false },
  notes: [
    "betFor = sub[].subtype: player (sid 1-12), method (sid 21-25), combo (\"<player> and <method>\", sid = player sid x 100 + method sid)",
    "player and method: rate = sub.b (isLay false) or sub.l (isLay true); combo: back only",
    "a combo wins only when both the player and the method came",
  ],
};

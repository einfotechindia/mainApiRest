// EXAMPLE of a rule file (not registered because the name starts with "_"; teen41 itself is handled by older code).
// Copy this shape for a new casino: Services/DiamondCasino/casinoRules/<casinoType>.js
//
// Queen Top Open Teenpatti:
//   feed   : data.sub[] = { sid, nat, b, l, gstatus: "OPEN"|"SUSPENDED", subtype }, round = data.mid, cards = data.card
//   result : { rdesc: "Player B#B : Under 21(17)", card: "QSS,7HH,JHH,5HH,9DD,5DD", win: "2", ename: "Queen Top Open Teenpatti" }
const { parseCards, settleAmount, rdescParts } = require("./_helpers");

module.exports = {
  casinoType: "teen41",
  eventId: 3069,
  // names the result API uses in "ename" (the result has no gtype for most games)
  resultNames: ["Queen Top Open Teenpatti"],
  // true when the game has no lay side at all (the controller then ignores isLay from the frontend)
  backOnly: false,

  // feedData = the object that has mid / sub / t1 / t2 (i.e. <cacheURL response>.data.data)
  // Return { roundId, selections: [{ sid, nat, back, lay, open, market, roundId? }] } or null when the feed is unusable.
  //   market  : selections with the same market share one exposure group; payload betFor must equal betForOf(selection)
  //   roundId : only when a selection runs on its own round id (default: the top-level roundId)
  //   decimalOdds : only when the feed rate is "x to 1" instead of decimal odds — set it to x + 1; the frontend still
  //                 sends the feed rate, the bet is saved at decimalOdds so the stored profit is right
  parseFeed(feedData) {
    if (!feedData || !Array.isArray(feedData.sub)) return null;
    return {
      roundId: String(feedData.mid),
      selections: feedData.sub.map((item) => ({
        sid: item.sid,
        nat: item.nat,
        back: Number(item.b) || 0,
        lay: Number(item.l) || 0,
        open: item.gstatus == "OPEN",
        market: item.subtype,
      })),
    };
  },

  // what the frontend must send in betFor for this selection
  betForOf(selection) {
    return selection.market;
  },

  // true when every selection of the market can lose together (then exposure also counts the "nobody won" case)
  allCanLose(market) {
    return market == "uo"; // B's total exactly 21: Under and Over both lose
  },

  // optional extra check at bet time; return an error message or null
  validateBet(bodyData, selection, parsed, feedData) {
    return null;
  },

  // Signed amount for a settled bet (number), or null when the result cannot be read (stake is returned).
  // bet: { sid, playerName (= nat), betFor, betType: "L" back | "K" lay, amount, profit, loss (negative), result (= win), resultDetails (= result object) }
  settle(bet) {
    const parts = rdescParts(bet.resultDetails);
    const sid = Number(bet.sid);
    if (!parts[0]) return null;
    if (sid == 1 || sid == 2) {
      if (parts[0] != "Player A" && parts[0] != "Player B") return null;
      return settleAmount(bet, bet.playerName == parts[0]);
    }
    const total = String(parts[1] || "").toUpperCase();
    if (total.includes("UNDER 21")) return settleAmount(bet, sid == 3);
    if (total.includes("OVER 21")) return settleAmount(bet, sid == 4);
    if (/\(\s*21\s*\)/.test(total)) return settleAmount(bet, false);
    return null;
  },

  // text shown as the round's result
  showResult(resultData) {
    return rdescParts(resultData)[0] || resultData.win;
  },

  // ───────── used only by tests / the settlement checker ─────────
  // INDEPENDENT expectation: recompute from the cards / win field, NOT by re-reading rdesc the same way as settle().
  // Return the signed amount, or undefined when it cannot be decided independently.
  expect(bet, result) {
    const cards = parseCards(result.card);
    const sid = Number(bet.sid);
    if (sid <= 2) {
      if (result.win != "1" && result.win != "2") return 0;
      return settleAmount(bet, bet.playerName == (result.win == "1" ? "Player A" : "Player B"));
    }
    if (cards.length != 6) return undefined;
    const total = cards[1].low + cards[3].low + cards[5].low; // Player B: 2nd, 4th, 6th card
    return settleAmount(bet, sid == 3 ? total < 21 : total > 21);
  },

  // raw feed copy with every selection open and a rate > 0 (lets the test check all selections any time)
  openFeedForTest(feedData) {
    const copy = JSON.parse(JSON.stringify(feedData));
    copy.sub.forEach((item) => { item.gstatus = "OPEN"; if (!(item.b > 0)) item.b = 1.98; });
    return copy;
  },

  // hand-written cases for situations real rounds may not show: { name, bet, want }
  cases: [
    { name: "exactly 21: Under loses", bet: { sid: 3, playerName: "Player B Under 21", betType: "L", amount: 100, profit: 83, loss: -100, resultDetails: { rdesc: "Player A#B : (21)", card: "QSS,8SS,JHH,9CC,9DD,4CC", win: "1" } }, want: -100 },
  ],

  // example payload + notes for payloadGame.js
  payload: { roundId: "159261123202954", sid: "3", rate: "1.83", amount: 100, casinoType: "teen41", eventId: "3069", betFor: "uo", isLay: false },
  notes: [
    "betFor = sub[].subtype (teen41 for Player A / Player B, uo for Under / Over 21)",
    "B's total exactly 21: Under 21 and Over 21 both lose",
  ],
};

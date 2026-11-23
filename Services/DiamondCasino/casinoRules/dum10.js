// Dus ka Dum — casinoType dum10, eventId 3100
//   feed   : { mid, card: "1" (face down) | "3HH" (this round's card once out), lcard: "6HH,7DD,6DD" (cards of the earlier rounds),
//              csum: 19 (their total), sub: [
//                { sid: 1, nat: "Next Total 30 or More", b, l, gstatus, subtype: "dum10" },          back + lay
//                { sid: 2, same name, gval "1" }                                                      never open — not offered
//                { sid: 3 "Red", 4 "Black", 5 "Even", 6 "Odd", b, l: 0, subtype: "dum10fancy" } ] }   back only
//   result : { rdesc: "8 Spade#19 | Next Total 30 or More#19 + 8 = 27 | No#Even#Black", card: "6HH,7DD,6DD,8SS" (all cards, the last one
//              is this round's), winnat: "No", win: "2" (1 = Yes, 2 = No), ename: "Dus ka Dum" }
//
// Rules (reference site's Rules popup): one deck, one card per round, the drawn card is kept aside and its points
// (A = 1 … 10 = 10, J = 11, Q = 12, K = 13) are added to the running total. "Next Total N or More" = the total after
// this round's card is N or more (N is the next ten that the card can miss: total 19 plays for 30, not 20). Odd cards: A, 3, 5, 7, 9, J, K; even: 2, 4, 6, 8, 10, Q. Red: Heart, Diamond; black: Spade, Club.
const { parseCard, settleAmount } = require("./_helpers");

const TOTAL_NAME = /^Next Total (\d+) or More$/i;
const FANCY = { 3: "Red", 4: "Black", 5: "Even", 6: "Odd" };
const SUIT_WORD = { SS: "Spade", HH: "Heart", DD: "Diamond", CC: "Club" };

// result -> { target, total, card, yes, oddEven, color } worked out from the cards, and only when the provider's own
// text says the same; otherwise null (the result is not trusted and the stake goes back)
const readRound = (details) => {
  const cardTexts = String(details && details.card ? details.card : "").split(",").map((card) => card.trim()).filter((card) => card);
  const cards = cardTexts.map(parseCard);
  if (!cards.length || cards.some((card) => !card)) return null;
  const card = cards[cards.length - 1];
  const before = cards.slice(0, -1).reduce((sum, item) => sum + item.low, 0);
  const total = before + card.low;
  // provider text: "8 Spade#19 | Next Total 30 or More#19 + 8 = 27 | No#Even#Black"
  const parts = String(details.rdesc || "").split("#").map((part) => part.trim());
  if (parts.length != 5) return null;
  // the target is the provider's (it is the next ten that is not already certain: 19 -> 30, not 20); it only has to be a ten above the old total
  const targetMatch = parts[1].match(/^(\d+) \| Next Total (\d+) or More$/);
  if (!targetMatch || Number(targetMatch[1]) != before) return null;
  const target = Number(targetMatch[2]);
  if (target % 10 != 0 || !(target > before) || target > before + 20) return null;
  const round = { target, total, card, yes: total >= target, oddEven: card.low % 2 == 1 ? "Odd" : "Even", color: card.suit == "HH" || card.suit == "DD" ? "Red" : "Black" };
  if (parts[0] != `${card.rank} ${SUIT_WORD[card.suit]}`) return null;
  if (parts[2] != `${before} + ${card.low} = ${total} | ${round.yes ? "Yes" : "No"}`) return null;
  if (parts[3] != round.oddEven || parts[4] != round.color) return null;
  if (String(details.win) != (round.yes ? "1" : "2")) return null;
  return round;
};

module.exports = {
  casinoType: "dum10",
  eventId: 3100,
  resultNames: ["Dus ka Dum"],
  backOnly: false,

  parseFeed(feedData) {
    if (!feedData || !Array.isArray(feedData.sub) || !feedData.mid) return null;
    // bets close before the card is shown
    const cardHidden = String(feedData.card) == "1" || String(feedData.card) == "";
    const selections = [];
    feedData.sub.forEach((item) => {
      const name = String(item.nat || "").trim();
      const sid = Number(item.sid);
      if (sid == 1 && TOTAL_NAME.test(name) && item.subtype == "dum10") {
        selections.push({ sid: item.sid, nat: name, back: Number(item.b) || 0, lay: Number(item.l) || 0, open: item.gstatus == "OPEN" && cardHidden, market: "dum10" });
      } else if (FANCY[sid] && FANCY[sid] == name) {
        selections.push({ sid: item.sid, nat: name, back: Number(item.b) || 0, lay: 0, open: item.gstatus == "OPEN" && cardHidden, market: sid <= 4 ? "color" : "oddEven" });
      }
    });
    return selections.length ? { roundId: String(feedData.mid), selections } : null;
  },

  betForOf(selection) {
    return selection.market;
  },

  // the total bet is a single Yes / No selection; Red / Black and Even / Odd always have one winner
  allCanLose(market) {
    return market == "dum10";
  },

  // lay only on the total bet
  validateBet(bodyData, selection) {
    if (bodyData.layBackType == "lay" && Number(selection.sid) != 1) return "This bet is not available";
    return null;
  },

  settle(bet) {
    const round = readRound(bet.resultDetails);
    if (!round) return null;
    const sid = Number(bet.sid);
    const name = String(bet.playerName || "").trim();
    if (sid == 1) {
      const match = name.match(TOTAL_NAME);
      // the bet must be on this round's target
      if (!match || Number(match[1]) != round.target) return null;
      return settleAmount(bet, round.yes);
    }
    if (!FANCY[sid] || FANCY[sid] != name || bet.betType != "L") return null;
    return settleAmount(bet, sid <= 4 ? round.color == name : round.oddEven == name);
  },

  showResult(resultData) {
    const parts = String(resultData.rdesc || "").split("#").map((part) => part.trim());
    return parts.length == 5 ? `${parts[0]} | ${parts[2]}` : String(resultData.winnat || resultData.win || "");
  },

  // ───────── tests ─────────
  // independent: only the provider's text, no card arithmetic
  expect(bet, result) {
    const parts = String(result.rdesc || "").split("#");
    if (parts.length != 5) return undefined;
    const sid = Number(bet.sid);
    if (sid == 1) {
      if (parts[1].split("|")[1].trim() != bet.playerName) return 0; // a bet on another round's target
      const yes = / \| Yes$/.test(parts[2]);
      if (bet.betType == "L") return yes ? bet.profit : bet.loss;
      return yes ? bet.loss : bet.profit;
    }
    if (bet.betType != "L") return 0;
    const came = sid == 3 ? parts[4] == "Red" : sid == 4 ? parts[4] == "Black" : sid == 5 ? parts[3] == "Even" : sid == 6 ? parts[3] == "Odd" : null;
    if (came === null) return undefined;
    return came ? bet.profit : bet.loss;
  },

  openFeedForTest(feedData) {
    const copy = JSON.parse(JSON.stringify(feedData));
    copy.card = "1";
    copy.sub.forEach((item) => {
      item.gstatus = "OPEN";
      if (!(item.b > 0)) item.b = 1.9;
      if (Number(item.sid) == 1 && !(item.l > 0)) item.l = 2;
    });
    return copy;
  },

  cases: (() => {
    const yes = { rdesc: "6 Club#27 | Next Total 30 or More#27 + 6 = 33 | Yes#Even#Black", card: "6HH,7DD,6DD,8SS,6CC", winnat: "Yes", win: "1" };
    const no = { rdesc: "8 Spade#19 | Next Total 30 or More#19 + 8 = 27 | No#Even#Black", card: "6HH,7DD,6DD,8SS", winnat: "No", win: "2" };
    const exact = { rdesc: "J Diamond#19 | Next Total 20 or More#19 + 11 = 30 | Yes#Odd#Red", card: "10HH,9SS,JDD", winnat: "Yes", win: "1" };
    const first = { rdesc: "10 Heart#0 | Next Total 10 or More#0 + 10 = 10 | Yes#Even#Red", card: "10HH", winnat: "Yes", win: "1" };
    const bet = (sid, name, betType, details, extra = {}) => ({ sid, playerName: name, betFor: sid == 1 ? "dum10" : sid <= 4 ? "color" : "oddEven", betType, amount: 100, profit: betType == "L" ? 77 : 100, loss: betType == "L" ? -100 : -85, result: details.win, resultDetails: details, ...extra });
    return [
      { name: "27 + 6 = 33: back on 30 or More wins", bet: bet(1, "Next Total 30 or More", "L", yes), want: 77 },
      { name: "27 + 6 = 33: lay on 30 or More loses", bet: bet(1, "Next Total 30 or More", "K", yes), want: -85 },
      { name: "19 + 8 = 27: back on 30 or More loses", bet: bet(1, "Next Total 30 or More", "L", no), want: -100 },
      { name: "19 + 8 = 27: lay on 30 or More wins", bet: bet(1, "Next Total 30 or More", "K", no), want: 100 },
      { name: "first card 10: total exactly 10 is 10 or More", bet: bet(1, "Next Total 10 or More", "L", first), want: 77 },
      { name: "J counts 11: 19 + 11 = 30", bet: bet(1, "Next Total 20 or More", "L", exact), want: 77 },
      { name: "bet on another target than this round's: stake back", bet: bet(1, "Next Total 40 or More", "L", yes), want: 0 },
      { name: "6 Club: Black wins", bet: bet(4, "Black", "L", yes), want: 77 },
      { name: "6 Club: Red loses", bet: bet(3, "Red", "L", yes), want: -100 },
      { name: "6 Club: Even wins", bet: bet(5, "Even", "L", yes), want: 77 },
      { name: "J Diamond: Odd wins", bet: bet(6, "Odd", "L", exact), want: 77 },
      { name: "J Diamond: Red wins", bet: bet(3, "Red", "L", exact), want: 77 },
      { name: "lay on Red is not part of this game: stake back", bet: bet(3, "Red", "K", exact), want: 0 },
      { name: "provider text disagrees with the cards: stake back", bet: bet(4, "Black", "L", { ...yes, rdesc: "6 Club#27 | Next Total 30 or More#27 + 6 = 33 | Yes#Even#Red" }), want: 0 },
      { name: "win code disagrees with the total: stake back", bet: bet(1, "Next Total 30 or More", "L", { ...yes, win: "2" }, { result: "2" }), want: 0 },
      { name: "cards missing: stake back", bet: bet(1, "Next Total 30 or More", "L", { ...yes, card: "" }), want: 0 },
    ];
  })(),

  payload: { roundId: "152261123212918", sid: "1", rate: "1.45", amount: 100, casinoType: "dum10", eventId: "3100", betFor: "dum10", isLay: false },
  notes: [
    "sid 1 'Next Total N or More' (the name changes every round): betFor 'dum10', back = sub[].b, lay = sub[].l (isLay true with rate = l)",
    "sid 2 has the same name but is never open — do not show it",
    "Red (sid 3) / Black (sid 4): betFor 'color'; Even (sid 5) / Odd (sid 6): betFor 'oddEven'; back only",
    "One card per round. Points A = 1 … 10 = 10, J = 11, Q = 12, K = 13 are added to the running total (feed csum, earlier cards in lcard); Yes wins when the new total is N or more",
    "Odd cards: A, 3, 5, 7, 9, J, K. Even cards: 2, 4, 6, 8, 10, Q. Red: Heart, Diamond. Black: Spade, Club",
    "Bets are accepted only while the round's card is still face down (feed card = '1')",
  ],
};

// Teenpatti - 2.0 (teen6) — Player A against Player B, three cards each, dealt one by one with betting before every card.
//   feed   : data.sub[] = { sid, nat, b, l, gstatus: "OPEN"|"SUSPENDED", subtype, odds }, round = data.mid, cards = data.card, data.lvl = next card
//     subtype "teen6"   sid 1 Player A, sid 2 Player B                       (b / l on the item; lay exists once a card is open)
//     subtype "uo"      sid 9 Player A Under 21, 10 Player A Over 22, 11 Player B Under 21, 12 Player B Over 22   (b on the item, back only)
//     subtype "suit"    sid 3-8   "Card 1".."Card 6", rates inside odds[] = { sid 1 Spade, 2 Diamond, 3 Club, 4 Heart }
//     subtype "oddeven" sid 13-18 "Card 1".."Card 6", rates inside odds[] = { sid 1 Odd, 2 Even }
//     subtype "cards"   sid 19-24 "Card 1".."Card 6", rates inside odds[] = { sid 1 "Card A", 2 "Card 2" … 13 "Card K" }
//     Only the next card's three markets are open. A nested rate gets our own sid = item.sid * 100 + odds.sid (Card 5 Spade = 701).
//   result : { rdesc: "Player B#Diamond  Spade  Club  Heart  Diamond  Heart#Even  Odd  Odd  Odd  Even  Odd#8  A  K  K  2  3#A : Over 22(23)  |  B : Under 21(17)",
//              card: "8DD,ASS,KCC,KHH,2DD,3HH", winnat: "Player B", win: "2", ename: "Teenpatti - 2.0" }
//     rdesc = winner # suit of card 1..6 # odd/even of card 1..6 # rank of card 1..6 # total of each player
//     cards alternate: 1st, 3rd, 5th = Player A; 2nd, 4th, 6th = Player B.
//   Total = A 1, 2-10, J 11, Q 12, K 13. Under 21 wins on 20 or less, Over 22 wins on 23 or more;
//   a total of 21 or 22 is "Draw" in the result and both Under and Over lose (the rates 2.05 / 2.3 only fit this).
const { parseCards, teenpattiScore, compareScores, settleAmount, rdescParts } = require("./_helpers");

const SUITS = { 1: "Spade", 2: "Diamond", 3: "Club", 4: "Heart" };
const SUIT_OF_CODE = { SS: "Spade", DD: "Diamond", CC: "Club", HH: "Heart" };
const ODD_EVEN = { 1: "Odd", 2: "Even" };
const RANKS = { 1: "A", 2: "2", 3: "3", 4: "4", 5: "5", 6: "6", 7: "7", 8: "8", 9: "9", 10: "10", 11: "J", 12: "Q", 13: "K" };
// nested markets: first item sid of each subtype (Card 1), names of the picks
const NESTED = {
  suit: { firstSid: 3, picks: SUITS, nameOf: (name) => name },
  oddeven: { firstSid: 13, picks: ODD_EVEN, nameOf: (name) => name },
  cards: { firstSid: 19, picks: RANKS, nameOf: (name) => "Card " + name },
};
const UNDER_OVER = { 9: { side: "A", pick: "UNDER" }, 10: { side: "A", pick: "OVER" }, 11: { side: "B", pick: "UNDER" }, 12: { side: "B", pick: "OVER" } };
const UNDER_OVER_NAT = { 9: "Player A Under 21", 10: "Player A Over 22", 11: "Player B Under 21", 12: "Player B Over 22" };
const MATCH = { 1: "Player A", 2: "Player B" };

// our sid -> what the bet is on; null for an unknown sid
function decodeSid(rawSid) {
  const sid = Number(rawSid);
  if (MATCH[sid]) return { kind: "match", name: MATCH[sid] };
  if (UNDER_OVER[sid]) return { kind: "uo", ...UNDER_OVER[sid] };
  const itemSid = Math.floor(sid / 100);
  const pickSid = sid % 100;
  for (const subtype of Object.keys(NESTED)) {
    const cardNo = itemSid - NESTED[subtype].firstSid + 1;
    if (cardNo >= 1 && cardNo <= 6 && NESTED[subtype].picks[pickSid]) return { kind: subtype, cardNo, pick: NESTED[subtype].picks[pickSid] };
  }
  return null;
}

// "Diamond  Spade  Club" -> ["Diamond", "Spade", "Club"]; null unless there are exactly 6 words
function sixWords(text) {
  const words = String(text || "").trim().split(/\s+/).filter((word) => word);
  return words.length == 6 ? words : null;
}

// "A : Over 22(23)  |  B : Under 21(17)" -> { A: "OVER", B: "UNDER" } ("DRAW" for a total of 21 / 22); unreadable side left out
function totalsFromText(text) {
  const totals = {};
  String(text || "").split("|").forEach((part) => {
    const match = part.trim().match(/^([AB])\s*:\s*(Under 21|Over 22|Draw)\s*\(\s*(\d+)\s*\)$/i);
    if (!match) return;
    const word = match[2].toUpperCase();
    totals[match[1].toUpperCase()] = word.startsWith("UNDER") ? "UNDER" : word.startsWith("OVER") ? "OVER" : "DRAW";
  });
  return totals;
}

module.exports = {
  casinoType: "teen6",
  eventId: 3093,
  resultNames: ["Teenpatti - 2.0"],
  backOnly: false,

  parseFeed(feedData) {
    if (!feedData || !Array.isArray(feedData.sub)) return null;
    const selections = [];
    feedData.sub.forEach((item) => {
      const sid = Number(item.sid);
      const open = item.gstatus == "OPEN";
      if (item.subtype == "teen6" && MATCH[sid] && item.nat == MATCH[sid]) {
        selections.push({ sid, nat: item.nat, back: Number(item.b) || 0, lay: Number(item.l) || 0, open, market: "teen6" });
        return;
      }
      if (item.subtype == "uo" && UNDER_OVER[sid] && item.nat == UNDER_OVER_NAT[sid]) {
        selections.push({ sid, nat: item.nat, back: Number(item.b) || 0, lay: 0, open, market: "uo" + UNDER_OVER[sid].side });
        return;
      }
      const nested = NESTED[item.subtype];
      if (!nested || !Array.isArray(item.odds)) return;
      const cardNo = sid - nested.firstSid + 1;
      if (cardNo < 1 || cardNo > 6 || item.nat != "Card " + cardNo) return;
      item.odds.forEach((odd) => {
        const pick = nested.picks[Number(odd.sid)];
        if (!pick || odd.nat != nested.nameOf(pick)) return; // not the pick we expect under this sid: leave it out
        selections.push({
          sid: sid * 100 + Number(odd.sid),
          nat: `${item.nat} ${item.subtype == "cards" ? pick : odd.nat}`,
          back: Number(odd.b) || 0,
          lay: 0,
          open: open && Number(odd.b) > 0,
          market: item.subtype + cardNo,
        });
      });
    });
    return { roundId: String(feedData.mid), selections };
  },

  betForOf(selection) {
    return selection.market;
  },

  // teen6: equal hands; uoA / uoB: a total of 21 or 22. The card markets always have exactly one winner.
  allCanLose(market) {
    return market == "teen6" || market == "uoA" || market == "uoB";
  },

  validateBet() {
    return null;
  },

  settle(bet) {
    const result = bet.resultDetails;
    const what = decodeSid(bet.sid);
    if (!result || !what) return null;
    const parts = rdescParts(result);

    if (what.kind == "match") {
      const winner = parts[0];
      if (winner != "Player A" && winner != "Player B") return null; // tie / cancelled: stake back
      if (String(result.win) != (winner == "Player A" ? "1" : "2")) return null;
      return settleAmount(bet, what.name == winner);
    }

    if (what.kind == "uo") {
      const total = totalsFromText(parts[4])[what.side];
      if (!total) return null;
      return settleAmount(bet, total == what.pick); // "DRAW" (21 / 22): Under and Over both lose
    }

    const words = sixWords(parts[{ suit: 1, oddeven: 2, cards: 3 }[what.kind]]);
    if (!words) return null;
    const word = words[what.cardNo - 1].toUpperCase();
    const known = Object.values(NESTED[what.kind].picks).map((pick) => pick.toUpperCase());
    if (!known.includes(word)) return null;
    return settleAmount(bet, word == what.pick.toUpperCase());
  },

  showResult(resultData) {
    return rdescParts(resultData)[0] || resultData.winnat || resultData.win;
  },

  // independent: everything from the cards
  expect(bet, result) {
    const cards = parseCards(result.card);
    const what = decodeSid(bet.sid);
    if (cards.length != 6 || !what) return undefined;
    if (what.kind == "match") {
      const compared = compareScores(teenpattiScore([cards[0], cards[2], cards[4]]), teenpattiScore([cards[1], cards[3], cards[5]]));
      if (compared == 0) return undefined; // equal hands: provider's decision
      return settleAmount(bet, what.name == (compared > 0 ? "Player A" : "Player B"));
    }
    if (what.kind == "uo") {
      const start = what.side == "A" ? 0 : 1;
      const total = cards[start].low + cards[start + 2].low + cards[start + 4].low;
      return settleAmount(bet, what.pick == "UNDER" ? total <= 20 : total >= 23);
    }
    const card = cards[what.cardNo - 1];
    if (what.kind == "suit") return settleAmount(bet, SUIT_OF_CODE[card.suit] == what.pick);
    if (what.kind == "oddeven") return settleAmount(bet, (card.low % 2 == 1 ? "Odd" : "Even") == what.pick);
    return settleAmount(bet, card.rank == what.pick);
  },

  // every market open with a rate (the live feed only opens the next card's markets)
  openFeedForTest(feedData) {
    const copy = JSON.parse(JSON.stringify(feedData));
    copy.sub.forEach((item) => {
      item.gstatus = "OPEN";
      const nested = NESTED[item.subtype];
      if (!nested) { if (!(item.b > 0)) item.b = 1.97; if (item.subtype == "teen6" && !(item.l > 0)) item.l = 2.02; return; }
      const rate = { suit: 3.85, oddeven: 1.97, cards: 12.04 }[item.subtype];
      const have = Array.isArray(item.odds) ? item.odds : [];
      item.odds = Object.keys(nested.picks).map((pickSid) => {
        const old = have.find((odd) => Number(odd.sid) == Number(pickSid));
        return { b: old && old.b > 0 ? old.b : rate, l: 0, nat: nested.nameOf(nested.picks[pickSid]), sid: Number(pickSid) };
      });
    });
    return copy;
  },

  cases: (() => {
    const draw = { rdesc: "Player A#Spade  Heart  Heart  Diamond  Heart  Heart#Even  Odd  Even  Even  Odd  Even#6  5  2  6  K  10#A : Draw(21)  |  B : Draw(21)", card: "6SS,5HH,2HH,6DD,KHH,10HH", winnat: "Player A", win: "1" };
    const normal = { rdesc: "Player B#Diamond  Spade  Club  Heart  Diamond  Heart#Even  Odd  Odd  Odd  Even  Odd#8  A  K  K  2  3#A : Over 22(23)  |  B : Under 21(17)", card: "8DD,ASS,KCC,KHH,2DD,3HH", winnat: "Player B", win: "2" };
    const bet = (sid, playerName, betType, profit, loss, resultDetails) => ({ sid, playerName, betType, amount: 100, profit, loss, resultDetails });
    return [
      { name: "total 21 (Draw): Under 21 loses", bet: bet(9, "Player A Under 21", "L", 105, -100, draw), want: -100 },
      { name: "total 21 (Draw): Over 22 loses", bet: bet(12, "Player B Over 22", "L", 130, -100, draw), want: -100 },
      { name: "total 23: Over 22 wins", bet: bet(10, "Player A Over 22", "L", 130, -100, normal), want: 130 },
      { name: "total 17: Over 22 loses", bet: bet(12, "Player B Over 22", "L", 130, -100, normal), want: -100 },
      { name: "Card 2 Spade wins (sid 401)", bet: bet(401, "Card 2 Spade", "L", 285, -100, normal), want: 285 },
      { name: "Card 2 Heart loses (sid 404)", bet: bet(404, "Card 2 Heart", "L", 285, -100, normal), want: -100 },
      { name: "Card 3 is K: Odd wins (sid 1501)", bet: bet(1501, "Card 3 Odd", "L", 83, -100, normal), want: 83 },
      { name: "Card 5 is 2: rank 2 wins (sid 2302)", bet: bet(2302, "Card 5 2", "L", 1104, -100, normal), want: 1104 },
      { name: "Card 6 is 3: rank K loses (sid 2413)", bet: bet(2413, "Card 6 K", "L", 1104, -100, normal), want: -100 },
      { name: "lay Player A, B wins", bet: bet(1, "Player A", "K", 100, -88, normal), want: 100 },
      { name: "no winner in the result: match stake back", bet: bet(1, "Player A", "L", 97, -100, { rdesc: "Tie#Spade  Heart  Heart  Diamond  Heart  Heart#Even  Odd  Even  Even  Odd  Even#6  5  2  6  K  10#A : Draw(21)  |  B : Draw(21)", card: "6SS,5HH,2HH,6DD,KHH,10HH", win: "0" }), want: 0 },
      { name: "suit list incomplete: stake back", bet: bet(401, "Card 2 Spade", "L", 285, -100, { rdesc: "Player B#Diamond  Spade  Club#Even  Odd  Odd  Odd  Even  Odd#8  A  K  K  2  3#A : Over 22(23)  |  B : Under 21(17)", card: "8DD,ASS,KCC,KHH,2DD,3HH", win: "2" }), want: 0 },
      { name: "total text unreadable: stake back", bet: bet(9, "Player A Under 21", "L", 105, -100, { rdesc: "Player B#Diamond  Spade  Club  Heart  Diamond  Heart#Even  Odd  Odd  Odd  Even  Odd#8  A  K  K  2  3", card: "8DD,ASS,KCC,KHH,2DD,3HH", win: "2" }), want: 0 },
    ];
  })(),

  payload: { roundId: "111261123210155", sid: "701", rate: "3.85", amount: 100, casinoType: "teen6", eventId: "3093", betFor: "suit5", isLay: false },
  notes: [
    "betFor per market: \"teen6\" (Player A sid 1 / Player B sid 2), \"uoA\" (sid 9 Player A Under 21, sid 10 Player A Over 22), \"uoB\" (sid 11, 12 for Player B)",
    "card markets: betFor = sub[].subtype + card number -> \"suit1\"..\"suit6\", \"oddeven1\"..\"oddeven6\", \"cards1\"..\"cards6\"",
    "card markets keep their rates inside sub[].odds[]; send sid = sub[].sid * 100 + odds[].sid and rate = odds[].b (Card 5 Spade: sub sid 7, odds sid 1 -> sid 701; Card 5 rank K: sub sid 23, odds sid 13 -> sid 2313)",
    "only Player A / Player B have lay (after the first card); every other selection is back only",
    "only the next card's suit / oddeven / cards markets are OPEN; Under / Over is open only before the first card",
    "Under 21 wins on a total of 20 or less, Over 22 wins on 23 or more (A = 1, J = 11, Q = 12, K = 13); a total of 21 or 22 loses both",
    "odd / even uses the same values: A, 3, 5, 7, 9, J, K are odd",
  ],
};

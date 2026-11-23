// Note Number (eventId 3013) — 6 cards (A-10 only) are dealt one by one; before every card the bets on that card open.
//   feed   : data.sub[] = { sid, nat, b, l, gstatus: "OPEN"|"SUSPENDED", subtype, odds }, round = data.mid, cards = data.card
//            "Odd Card n" / "Even Card n" / "Black Card n" / "Red Card n" / "Low Card n" / "High Card n" (back and lay)
//            "Card n" with odds = [{ ssid: 1, nat: "Card A", b: 9 }, … { ssid: 10, nat: "Card 10", b: 9 }] (exact card, back only)
//            "Baccarat 1" / "Baccarat 2" (subtype bacc)
//   result : { rdesc: "Odd  Odd  Odd  Even  Even  Odd#Red  Black  Black  Red  Red  Black#Low  Low  High  Low  High  Low#5  1  7  4  8  3#Baccarat 2 (B1 : 3  |  B2 : 5)",
//              card: "5HH,ASS,7CC,4DD,8HH,3CC", win: "0", ename: "Note Number" }
//            rdesc = odd/even of the 6 cards # colour # low (A-5) / high (6-10) # value (A = 1) # baccarat winner or Tie
// Baccarat 1 (cards 1-3) / Baccarat 2 (cards 4-6): last digit of the sum of the three cards (10 = 0), the higher value wins.
// Provider rules page: when both values are equal "half of the betting amount will be returned" -> half the stake is lost.
const { parseCards, settleAmount, rdescParts } = require("./_helpers");

const KINDS = { Odd: 0, Even: 0, Black: 1, Red: 1, Low: 2, High: 2 }; // word -> rdesc part
const OPPOSITE = { Odd: "Even", Even: "Odd", Black: "Red", Red: "Black", Low: "High", High: "Low" };
const words = (text) => String(text || "").trim().split(/\s+/).filter((word) => word);
// "Odd Card 5" -> { kind: "Odd", card: 5 };  "Card 5 - Card A" -> { card: 5, value: 1 }
const BACCARAT = ["Baccarat 1", "Baccarat 2"];
const BACCARAT_MARKET = "bacc";
// rdesc part 5: "Baccarat 2 (B1 : 3  |  B2 : 5)" / "Tie (B1 : 4  |  B2 : 4)" -> "Baccarat 1" | "Baccarat 2" | "Tie" | null
const baccaratWinner = (text) => {
  const match = String(text || "").trim().match(/^(Baccarat 1|Baccarat 2|Tie)\s*\(\s*B1\s*:\s*(\d)\s*\|\s*B2\s*:\s*(\d)\s*\)$/i);
  if (!match) return null;
  const first = Number(match[2]);
  const second = Number(match[3]);
  const fromPoints = first > second ? "Baccarat 1" : first < second ? "Baccarat 2" : "Tie";
  const named = match[1].toLowerCase() == "tie" ? "Tie" : match[1].toLowerCase() == "baccarat 1" ? "Baccarat 1" : "Baccarat 2";
  return named == fromPoints ? named : null; // name and points must agree
};
const readName = (name) => {
  let match = String(name || "").match(/^(Odd|Even|Black|Red|Low|High) Card ([1-6])$/);
  if (match) return { kind: match[1], card: Number(match[2]) };
  match = String(name || "").match(/^Card ([1-6]) - Card (A|[2-9]|10)$/);
  if (match) return { card: Number(match[1]), value: match[2] == "A" ? 1 : Number(match[2]) };
  return null;
};

module.exports = {
  casinoType: "notenum",
  eventId: 3013,
  resultNames: ["Note Number"],
  backOnly: false,

  parseFeed(feedData) {
    if (!feedData || !Array.isArray(feedData.sub)) return null;
    const selections = [];
    for (const item of feedData.sub) {
      const isOpen = item.gstatus == "OPEN";
      if (Array.isArray(item.odds)) {
        if (!/^Card [1-6]$/.test(String(item.nat))) continue;
        for (const odd of item.odds) {
          const nat = `${item.nat} - ${odd.nat}`;
          if (!readName(nat)) continue;
          // the ten exact values of one card are one market: only one of them can come
          selections.push({ sid: `${item.sid}-${odd.ssid}`, nat, back: Number(odd.b) || 0, lay: Number(odd.l) || 0, open: isOpen, market: String(item.nat) });
        }
        continue;
      }
      if (BACCARAT.includes(String(item.nat).trim()) && item.subtype == BACCARAT_MARKET) {
        // back only; both sides are one market
        selections.push({ sid: item.sid, nat: String(item.nat).trim(), back: Number(item.b) || 0, lay: 0, open: isOpen, market: BACCARAT_MARKET });
        continue;
      }
      if (!readName(item.nat)) continue; // anything unknown is not offered
      selections.push({ sid: item.sid, nat: item.nat, back: Number(item.b) || 0, lay: Number(item.l) || 0, open: isOpen, market: String(item.nat) });
    }
    return { roundId: String(feedData.mid), selections };
  },

  // sub.nat: "Odd Card 5" for the odd bet of card 5, "Card 5" for an exact value of card 5
  betForOf(selection) {
    return selection.market;
  },

  allCanLose() {
    return true;
  },

  validateBet(bodyData, selection) {
    if (selection.market == BACCARAT_MARKET && bodyData.layBackType == "lay") return "This bet is not available";
    return null;
  },

  settle(bet) {
    const parts = rdescParts(bet.resultDetails);
    if (BACCARAT.includes(String(bet.playerName).trim())) {
      if (parts.length != 5 || bet.betType != "L") return null;
      const winner = baccaratWinner(parts[4]);
      if (!winner) return null;
      if (winner == "Tie") return Number(bet.loss) / 2; // equal values: half of the stake is lost
      return settleAmount(bet, winner == String(bet.playerName).trim());
    }
    const name = readName(bet.playerName);
    if (!name || parts.length != 5) return null;
    if (name.kind) {
      const list = words(parts[KINDS[name.kind]]);
      const answer = list[name.card - 1];
      if (list.length != 6 || (answer != name.kind && answer != OPPOSITE[name.kind])) return null;
      return settleAmount(bet, answer == name.kind);
    }
    const values = words(parts[3]);
    const value = values[name.card - 1];
    if (values.length != 6 || !/^([1-9]|10)$/.test(String(value))) return null;
    return settleAmount(bet, Number(value) == name.value);
  },

  showResult(resultData) {
    const parts = rdescParts(resultData);
    const values = words(parts[3]).join(" ");
    return [values, parts[4]].filter((part) => part).join(" | ") || resultData.win;
  },

  // ───────── tests ─────────
  expect(bet, result) {
    const cards = String(result.card || "").split(",").map((card) => card.trim());
    if (BACCARAT.includes(String(bet.playerName).trim())) {
      const values = cards.map((card) => parseCards(card)[0]);
      if (cards.length != 6 || values.some((card) => !card || card.low > 10) || bet.betType != "L") return undefined;
      const point = (list) => list.reduce((sum, card) => sum + (card.low == 10 ? 0 : card.low), 0) % 10;
      const first = point(values.slice(0, 3));
      const second = point(values.slice(3));
      if (first == second) return Number(bet.loss) / 2;
      return settleAmount(bet, (first > second ? "Baccarat 1" : "Baccarat 2") == String(bet.playerName).trim());
    }
    const name = readName(bet.playerName);
    if (!name || cards.length != 6) return undefined;
    const card = parseCards(cards[name.card - 1])[0];
    if (!card || card.low > 10) return undefined;
    if (name.value) return settleAmount(bet, card.low == name.value);
    const came = {
      Odd: card.low % 2 == 1, Even: card.low % 2 == 0,
      Black: !card.isRed, Red: card.isRed,
      Low: card.low <= 5, High: card.low >= 6,
    };
    return settleAmount(bet, came[name.kind]);
  },

  openFeedForTest(feedData) {
    const copy = JSON.parse(JSON.stringify(feedData));
    copy.sub.forEach((item) => {
      item.gstatus = "OPEN";
      if (Array.isArray(item.odds)) item.odds.forEach((odd) => { if (!(odd.b > 0)) odd.b = 9; });
      else {
        if (!(item.b > 0)) item.b = 1.98;
        if (item.subtype != "bacc" && !(item.l > 0)) item.l = 2.02;
      }
    });
    return copy;
  },

  cases: (() => {
    const resultDetails = { rdesc: "Even  Odd  Odd  Even  Odd  Odd#Black  Red  Black  Black  Black  Black#High  Low  Low  Low  Low  High#6  1  3  2  1  9#Baccarat 2 (B1 : 0  |  B2 : 2)", card: "6SS,ADD,3SS,2CC,ASS,9CC", win: "0" };
    const bet = (sid, playerName, betFor, betType, profit, loss) => ({ sid, playerName, betFor, betType, amount: 100, profit, loss, resultDetails });
    return [
      { name: "Odd Card 2 (an ace) wins", bet: bet(2, "Odd Card 2", "Odd Card 2", "L", 101, -100), want: 101 },
      { name: "lay Odd Card 2 loses", bet: bet(2, "Odd Card 2", "Odd Card 2", "K", 100, -105), want: -105 },
      { name: "Even Card 2 loses", bet: bet(8, "Even Card 2", "Even Card 2", "L", 95, -100), want: -100 },
      { name: "Low Card 1 loses on a 6", bet: bet(25, "Low Card 1", "Low Card 1", "L", 98, -100), want: -100 },
      { name: "lay Low Card 1 wins on a 6", bet: bet(25, "Low Card 1", "Low Card 1", "K", 100, -102), want: 100 },
      { name: "Red Card 2 wins on a diamond", bet: bet(20, "Red Card 2", "Red Card 2", "L", 95, -100), want: 95 },
      { name: "exact Card A on card 5 wins", bet: bet("43-1", "Card 5 - Card A", "Card 5", "L", 800, -100), want: 800 },
      { name: "exact Card 9 on card 5 loses", bet: bet("43-9", "Card 5 - Card 9", "Card 5", "L", 800, -100), want: -100 },
      { name: "Baccarat 1 loses (B1 0, B2 2)", bet: bet(37, "Baccarat 1", "bacc", "L", 105, -100), want: -100 },
      { name: "Baccarat 2 wins (B1 0, B2 2)", bet: bet(38, "Baccarat 2", "bacc", "L", 105, -100), want: 105 },
      { name: "Baccarat tie: half the stake is lost", bet: { sid: 37, playerName: "Baccarat 1", betFor: "bacc", betType: "L", amount: 100, profit: 105, loss: -100, resultDetails: { rdesc: "Even  Odd  Odd  Even  Odd  Odd#Black  Red  Black  Black  Black  Black#High  Low  Low  Low  Low  High#6  1  3  2  3  5#Tie (B1 : 0  |  B2 : 0)", card: "6SS,ADD,3SS,2CC,3CC,5CC", win: "0" } }, want: -50 },
      { name: "Baccarat name and points disagree: stake back", bet: { sid: 37, playerName: "Baccarat 1", betFor: "bacc", betType: "L", amount: 100, profit: 105, loss: -100, resultDetails: { rdesc: "Even  Odd  Odd  Even  Odd  Odd#Black  Red  Black  Black  Black  Black#High  Low  Low  Low  Low  High#6  1  3  2  1  9#Baccarat 1 (B1 : 0  |  B2 : 2)", card: "6SS,ADD,3SS,2CC,ASS,9CC", win: "0" } }, want: 0 },
      { name: "unreadable result: stake back", bet: { sid: 2, playerName: "Odd Card 2", betFor: "Odd Card 2", betType: "L", amount: 100, profit: 101, loss: -100, resultDetails: { rdesc: "Odd  Odd#Red", card: "5HH,ASS", win: "0" } }, want: 0 },
    ];
  })(),

  payload: { roundId: "142261123205938", sid: "43-1", rate: "9", amount: 100, casinoType: "notenum", eventId: "3013", betFor: "Card 5", isLay: false },
  notes: [
    "Odd / Even / Black / Red / Low / High Card n: sid = sub.sid, betFor = sub.nat (e.g. Odd Card 5), rate = sub.b (isLay false) or sub.l (isLay true)",
    "Exact value of card n (sub item 'Card n' with odds[]): sid = '<sub.sid>-<odds.ssid>' (e.g. 43-1 = Card 5 is an ace), betFor = sub.nat (e.g. Card 5), rate = odds.b, back only",
    "Low = A to 5, High = 6 to 10; the game has only A-10 cards",
    "The feed lists only the bets of the next card; rates change from card to card, so always send the current sid and rate",
    "Baccarat 1 / Baccarat 2 (subtype bacc): sid = sub.sid, betFor = bacc, rate = sub.b, back only. Baccarat 1 = cards 1-3, Baccarat 2 = cards 4-6 (last digit of the sum, 10 = 0); equal values: half of the amount is lost",
  ],
};

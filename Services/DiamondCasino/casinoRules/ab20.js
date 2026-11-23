// Andar Bahar (20-20)  — casinoType ab20, eventId 3053
//   feed   : t1[0] = { mid, autotime, remark: "Payout : Bahar 1st Card 25% and All Other Andar-Bahar Cards 100%." }
//            t2[]  = { sid, nation, rate: "2", gstatus: "1" open | "0" closed }   sid 1..13 = Ander A..K, sid 21..33 = Bahar A..K
//            (the feed spells it "Ander"; betting is open only before the first card, there is no lay rate)
//   result : { mid, win: "0", gtype: "ab20", cards: "<Andar cards>,*,<Bahar cards>", newdesc: "5,8,2,12,4,1,923,26,31,33,30" }
//            newdesc = winning Andar sids, then winning Bahar sids, glued WITHOUT a comma between the two lists ("9"+"23" = "923").
//            The first Bahar card's selection is not in newdesc (it is the 25% payout).
// Rule: cards are dealt Bahar, Andar, Bahar, Andar … until all 13 ranks have appeared. For each rank the side that gets that rank
//       FIRST wins (so exactly one of "Ander X" / "Bahar X" wins). The very first card (Bahar's 1st) pays only 25% of the profit.
const { parseCard, settleAmount } = require("./_helpers");

const RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
const NAT_PATTERN = /^(And[ae]r|Bahar)\s+(A|[2-9]|10|J|Q|K)$/i;
const FIRST_BAHAR_SHARE = 0.25;

// "Ander 10" -> { side: "A", rank: "10", sid: 10 } ; "Bahar K" -> { side: "B", rank: "K", sid: 33 }
const selectionOf = (nat) => {
  const match = String(nat || "").trim().match(NAT_PATTERN);
  if (!match) return null;
  const side = match[1].toUpperCase() == "BAHAR" ? "B" : "A";
  const rank = match[2].toUpperCase();
  return { side, rank, sid: RANKS.indexOf(rank) + 1 + (side == "B" ? 20 : 0) };
};

// the bet's selection, only when its sid and its name say the same thing
const betSelection = (bet) => {
  const selection = selectionOf(bet.playerName);
  return selection && selection.sid == Number(bet.sid) ? selection : null;
};

// "<Andar cards>,*,<Bahar cards>" -> { andar: [cards], bahar: [cards] } or null
const splitCards = (resultData) => {
  const text = String(resultData && (resultData.cards || resultData.card) ? resultData.cards || resultData.card : "");
  const sides = text.split("*");
  if (sides.length != 2) return null;
  const read = (part) => part.split(",").map((card) => card.trim()).filter((card) => card && card != "1").map(parseCard);
  const andar = read(sides[0]);
  const bahar = read(sides[1]);
  if (andar.some((card) => !card) || bahar.some((card) => !card) || bahar.length == 0) return null;
  return { andar, bahar };
};

// newdesc -> array of winning sids, or null when it does not look right
const winningSids = (resultData) => {
  const text = String(resultData && resultData.newdesc ? resultData.newdesc : "").trim();
  if (!text) return null;
  const sids = [];
  for (const token of text.split(",").map((part) => part.trim())) {
    if (!/^\d+$/.test(token)) return null;
    if (token.length >= 3) {
      // last Andar sid glued to the first Bahar sid (Bahar sids always have 2 digits)
      sids.push(Number(token.slice(0, -2)), Number(token.slice(-2)));
    } else {
      sids.push(Number(token));
    }
  }
  if (sids.some((sid) => !((sid >= 1 && sid <= 13) || (sid >= 21 && sid <= 33)))) return null;
  return sids;
};

// provider's result: { firstBaharSid, winners: Set(sid) } — null unless every one of the 13 ranks has exactly one winning side
const readResult = (resultData) => {
  const cards = splitCards(resultData);
  const sids = winningSids(resultData);
  if (!cards || !sids) return null;
  const firstBaharSid = RANKS.indexOf(cards.bahar[0].rank) + 21;
  const winners = new Set(sids);
  winners.add(firstBaharSid);
  if (winners.size != 13) return null;
  for (let rankIndex = 1; rankIndex <= 13; rankIndex++) {
    if (winners.has(rankIndex) == winners.has(rankIndex + 20)) return null;
  }
  return { firstBaharSid, winners };
};

const quarterProfit = (bet) => Math.round(Number(bet.profit) * FIRST_BAHAR_SHARE * 100) / 100;

module.exports = {
  casinoType: "ab20",
  eventId: 3053,
  resultNames: [], // the result carries gtype "ab20" (no ename)
  backOnly: true,

  parseFeed(feedData) {
    if (!feedData || !Array.isArray(feedData.t1) || !feedData.t1[0] || !Array.isArray(feedData.t2)) return null;
    const roundId = String(feedData.t1[0].mid || "");
    if (!roundId || roundId == "0") return null;
    const selections = [];
    for (const item of feedData.t2) {
      const nat = String(item.nat || item.nation || "").trim();
      const selection = selectionOf(nat);
      if (!selection || selection.sid != Number(item.sid)) continue; // unknown selection: cannot be bet on
      if (item.mid !== undefined && String(item.mid) != roundId) continue;
      selections.push({
        sid: item.sid,
        nat,
        back: Number(item.rate || item.b1) || 0,
        lay: 0,
        open: String(item.gstatus) == "1" || String(item.gstatus).toUpperCase() == "ACTIVE" || String(item.gstatus).toUpperCase() == "OPEN",
        market: nat, // each selection is its own exposure group (see notes)
      });
    }
    return selections.length ? { roundId, selections } : null;
  },

  betForOf(selection) {
    return selection.nat;
  },

  // every selection is alone in its market and can lose
  allCanLose() {
    return true;
  },

  validateBet() {
    return null;
  },

  settle(bet) {
    const selection = betSelection(bet);
    const result = readResult(bet.resultDetails);
    if (!selection || !result) return null;
    if (bet.betType != "L") return null; // back only
    if (selection.sid == result.firstBaharSid) return settleAmount(bet, true, { win: quarterProfit(bet) });
    return settleAmount(bet, result.winners.has(selection.sid));
  },

  showResult(resultData) {
    const result = readResult(resultData);
    if (!result) return resultData.newdesc || resultData.win;
    const names = (from) => RANKS.filter((rank, index) => result.winners.has(index + 1 + from) && index + 1 + from != result.firstBaharSid).join(" ");
    return `Bahar 1st card ${RANKS[result.firstBaharSid - 21]} | Andar ${names(0)} | Bahar ${names(20)}`;
  },

  // independent: replay the deal (Bahar, Andar, Bahar, …) and see which side got each rank first
  expect(bet, result) {
    const selection = betSelection(bet);
    const cards = splitCards(result);
    if (!selection || !cards) return undefined;
    const firstSide = {};
    for (let index = 0; index < Math.max(cards.andar.length, cards.bahar.length); index++) {
      if (cards.bahar[index] && !firstSide[cards.bahar[index].rank]) firstSide[cards.bahar[index].rank] = "B";
      if (cards.andar[index] && !firstSide[cards.andar[index].rank]) firstSide[cards.andar[index].rank] = "A";
    }
    if (Object.keys(firstSide).length != 13) return undefined;
    if (firstSide[selection.rank] != selection.side) return bet.loss;
    if (selection.side == "B" && cards.bahar[0].rank == selection.rank) return Math.round(Number(bet.profit) * 25) / 100;
    return bet.profit;
  },

  openFeedForTest(feedData) {
    const copy = JSON.parse(JSON.stringify(feedData));
    copy.t2.forEach((item) => { item.gstatus = "1"; if (!(Number(item.rate) > 0)) item.rate = "2"; });
    return copy;
  },

  cases: (() => {
    // a real round (123261123205539): Bahar 1st card = 7
    const resultDetails = {
      mid: "1", win: "0", gtype: "ab20",
      cards: "5CC,8SS,2DD,QSS,JDD,4CC,ACC,2HH,3SS,8HH,10CC,8DD,JHH,KHH,7DD,6DD,8CC,9CC,*,7CC,3CC,6HH,7SS,JCC,KSS,2CC,6CC,QCC,10DD,QDD,2SS,6SS,3DD,7HH,AHH,10HH,5HH",
      newdesc: "5,8,2,12,4,1,923,26,31,33,30",
    };
    const bet = (sid, playerName, extra = {}) => ({ sid, playerName, betFor: playerName, betType: "L", amount: 100, profit: 100, loss: -100, resultDetails, ...extra });
    return [
      { name: "Bahar 1st card pays 25%", bet: bet(27, "Bahar 7"), want: 25 },
      { name: "Andar loses on the Bahar 1st card rank", bet: bet(7, "Ander 7"), want: -100 },
      { name: "Andar got the rank first", bet: bet(12, "Ander Q"), want: 100 },
      { name: "Bahar lost that rank", bet: bet(32, "Bahar Q"), want: -100 },
      { name: "Bahar got the rank first (not 1st card) pays full", bet: bet(31, "Bahar J"), want: 100 },
      { name: "last Andar sid glued to first Bahar sid (923)", bet: bet(9, "Ander 9"), want: 100 },
      { name: "glued token, Bahar part", bet: bet(23, "Bahar 3"), want: 100 },
      { name: "sid and name disagree: stake back", bet: bet(9, "Bahar 9"), want: 0 },
      { name: "newdesc missing: stake back", bet: bet(9, "Ander 9", { resultDetails: { ...resultDetails, newdesc: "" } }), want: 0 },
      { name: "newdesc incomplete: stake back", bet: bet(9, "Ander 9", { resultDetails: { ...resultDetails, newdesc: "5,8,2,12,4,1,923,26,31,33" } }), want: 0 },
    ];
  })(),

  payload: { roundId: "123261123210039", sid: "27", rate: "2", amount: 100, casinoType: "ab20", eventId: "3053", betFor: "Bahar 7", isLay: false },
  notes: [
    "feed is t1/t2 format: round = t1[0].mid, selections = t2[] (sid 1-13 = Ander A..K, sid 21-33 = Bahar A..K; the feed spells Andar as 'Ander')",
    "betFor = the selection's own name exactly as in the feed: t2[].nation (e.g. 'Ander A', 'Bahar 10')",
    "back only (no lay); rate = t2[].rate (2); bets are open only before the first card (t2[].gstatus '1')",
    "for every rank the side that receives that rank first wins; Bahar's 1st card (the very first card) pays only 25% of the profit",
    "exposure: every selection is counted on its own (backing Ander 7 and Bahar 7 together does not cancel out, because Bahar may pay only 25%)",
  ],
};

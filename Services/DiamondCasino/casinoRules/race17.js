// Race to 17 — casinoType race17, eventId 3086
//   feed   : { mid, card: "3SS,ASS,1,1,1", sub: [{ sid, nat, b, l, gstatus: "OPEN"|"SUSPENDED", subtype }] }
//            sub always has 4 rows, and two of them move to the NEXT card after every card:
//              sid 1      "Race to 17"             subtype race17
//              sid 2..6   "Big Card (7,8,9) - N"   subtype bigcard   (N = 1..5, the card about to be dealt)
//              sid 7..11  "Zero Card - N"          subtype zerocard  (N = 1..5)
//              sid 12     "Any Zero"               subtype anyzero   (open only before the first card)
//   result : { rdesc: "No (14)#Small  Small  Small  Small  Small#Yes  No  No  No  Yes#Yes", card: "KSS,6HH,6DD,2HH,10SS", win: "0", ename: "Race to 17" }
//            rdesc parts: race result (total) # Big/Small for each dealt card # zero card Yes/No for each dealt card # any zero
// Rule: card points A = 1, 2..9 = face value, 10 / J / Q / K = 0. Up to 5 cards are dealt and dealing stops as soon as the total is 17 or more.
//       Race to 17 = Yes when the total reaches 17+.  Big card = 7, 8 or 9.  Zero card = 10, J, Q or K.  Any Zero = at least one zero card dealt.
const { parseCards, settleAmount, rdescParts } = require("./_helpers");

// nat -> { kind: "race" | "big" | "zero" | "any", cardNo, sid } (the sid that nat must have), or null for anything unknown
const selectionOf = (nat) => {
  const name = String(nat || "").trim();
  if (name == "Race to 17") return { kind: "race", sid: 1, subtype: "race17" };
  if (name == "Any Zero") return { kind: "any", sid: 12, subtype: "anyzero" };
  let match = name.match(/^Big Card \(7,8,9\) - ([1-5])$/);
  if (match) return { kind: "big", cardNo: Number(match[1]), sid: 1 + Number(match[1]), subtype: "bigcard" };
  match = name.match(/^Zero Card - ([1-5])$/);
  if (match) return { kind: "zero", cardNo: Number(match[1]), sid: 6 + Number(match[1]), subtype: "zerocard" };
  return null;
};

const betSelection = (bet) => {
  const selection = selectionOf(bet.playerName);
  return selection && selection.sid == Number(bet.sid) ? selection : null;
};

const words = (text) => String(text || "").trim().split(/\s+/).filter((word) => word);
const pointsOf = (card) => (card.low >= 10 ? 0 : card.low);

module.exports = {
  casinoType: "race17",
  eventId: 3086,
  resultNames: ["Race to 17"],
  backOnly: false,

  parseFeed(feedData) {
    if (!feedData || !Array.isArray(feedData.sub) || !feedData.mid) return null;
    const selections = [];
    for (const item of feedData.sub) {
      const nat = String(item.nat || "").trim();
      const selection = selectionOf(nat);
      if (!selection || selection.sid != Number(item.sid) || selection.subtype != item.subtype) continue; // unknown: cannot be bet on
      selections.push({
        sid: item.sid,
        nat,
        back: Number(item.b) || 0,
        lay: Number(item.l) || 0,
        open: item.gstatus == "OPEN",
        market: nat, // independent yes/no bets: each one is its own exposure group
      });
    }
    return selections.length ? { roundId: String(feedData.mid), selections } : null;
  },

  // "Big Card (7,8,9) - 3" and "Big Card (7,8,9) - 4" are different bets of the same round, so betFor is the full name
  betForOf(selection) {
    return selection.nat;
  },

  allCanLose() {
    return true;
  },

  validateBet() {
    return null;
  },

  settle(bet) {
    const selection = betSelection(bet);
    if (!selection) return null;
    const parts = rdescParts(bet.resultDetails);
    if (parts.length != 4) return null;
    const yesNo = (word) => (word == "YES" ? true : word == "NO" ? false : null);
    let came = null;
    if (selection.kind == "race") {
      const match = parts[0].match(/^(Yes|No)\s*\(\s*\d+\s*\)$/i);
      came = match ? yesNo(match[1].toUpperCase()) : null;
    } else if (selection.kind == "any") {
      came = yesNo(parts[3].toUpperCase());
    } else if (selection.kind == "big") {
      const word = String(words(parts[1])[selection.cardNo - 1] || "").toUpperCase();
      came = word == "BIG" ? true : word == "SMALL" ? false : null;
    } else if (selection.kind == "zero") {
      came = yesNo(String(words(parts[2])[selection.cardNo - 1] || "").toUpperCase());
    }
    if (came === null) return null; // not readable, or that card was never dealt
    return settleAmount(bet, came);
  },

  showResult(resultData) {
    return rdescParts(resultData)[0] || resultData.winnat || resultData.win;
  },

  // independent: recompute everything from the cards
  expect(bet, result) {
    const selection = betSelection(bet);
    const cards = parseCards(result.card);
    if (!selection || cards.length == 0 || cards.length > 5) return undefined;
    const points = cards.map(pointsOf);
    const total = points.reduce((sum, value) => sum + value, 0);
    // a finished round has 5 cards, or fewer when the total already reached 17
    if (cards.length < 5 && total < 17) return undefined;
    if (selection.kind == "race") return settleAmount(bet, total >= 17);
    if (selection.kind == "any") return settleAmount(bet, cards.some((card) => card.low >= 10));
    const card = cards[selection.cardNo - 1];
    if (!card) return undefined;
    if (selection.kind == "big") return settleAmount(bet, card.low >= 7 && card.low <= 9);
    return settleAmount(bet, card.low >= 10);
  },

  openFeedForTest(feedData) {
    const copy = JSON.parse(JSON.stringify(feedData));
    copy.sub.forEach((item) => { item.gstatus = "OPEN"; if (!(item.b > 0)) item.b = 1.84; if (!(item.l > 0)) item.l = 1.88; });
    return copy;
  },

  cases: (() => {
    const five = { rdesc: "No (14)#Small  Small  Small  Small  Small#Yes  No  No  No  Yes#Yes", card: "KSS,6HH,6DD,2HH,10SS", win: "0" };
    const four = { rdesc: "Yes (17)#Small  Small  Small  Big#No  No  Yes  No#Yes", card: "3SS,6DD,10HH,8HH,1", win: "1" };
    const three = { rdesc: "Yes (20)#Big  Big  Small#No  No  No#No", card: "7CC,9DD,4DD,1,1", win: "1" };
    const bet = (sid, playerName, betType, resultDetails) => ({ sid, playerName, betFor: playerName, betType, amount: 100, profit: betType == "L" ? 84 : 100, loss: betType == "L" ? -100 : -88, resultDetails });
    return [
      { name: "total 14 after 5 cards: Race to 17 loses", bet: bet(1, "Race to 17", "L", five), want: -100 },
      { name: "total 14: lay Race to 17 wins", bet: bet(1, "Race to 17", "K", five), want: 100 },
      { name: "total exactly 17: Race to 17 wins", bet: bet(1, "Race to 17", "L", four), want: 84 },
      { name: "total exactly 17: lay loses", bet: bet(1, "Race to 17", "K", four), want: -88 },
      { name: "4th card 8 is a big card", bet: bet(5, "Big Card (7,8,9) - 4", "L", four), want: 84 },
      { name: "3rd card 10 is not a big card", bet: bet(4, "Big Card (7,8,9) - 3", "L", four), want: -100 },
      { name: "3rd card 10 is a zero card", bet: bet(9, "Zero Card - 3", "L", four), want: 84 },
      { name: "1st card K is a zero card (lay loses)", bet: bet(7, "Zero Card - 1", "K", five), want: -88 },
      { name: "2nd card 6 is not a zero card", bet: bet(8, "Zero Card - 2", "L", five), want: -100 },
      { name: "no zero card dealt: Any Zero loses", bet: bet(12, "Any Zero", "L", three), want: -100 },
      { name: "zero card dealt: Any Zero wins", bet: bet(12, "Any Zero", "L", five), want: 84 },
      { name: "card 5 never dealt: stake back", bet: bet(6, "Big Card (7,8,9) - 5", "L", three), want: 0 },
      { name: "sid and name disagree: stake back", bet: bet(5, "Big Card (7,8,9) - 3", "L", four), want: 0 },
      { name: "result text missing: stake back", bet: bet(1, "Race to 17", "L", { rdesc: "", card: "", win: "0" }), want: 0 },
    ];
  })(),

  payload: { roundId: "139261123210227", sid: "2", rate: "4.17", amount: 100, casinoType: "race17", eventId: "3086", betFor: "Big Card (7,8,9) - 1", isLay: false },
  notes: [
    "betFor = the selection's own name exactly as in the feed: sub[].nat ('Race to 17', 'Big Card (7,8,9) - 3', 'Zero Card - 3', 'Any Zero') — NOT the subtype, because Big Card - 3 and Big Card - 4 are separate bets of one round",
    "back (sub[].b) and lay (sub[].l) on every selection; send isLay true with rate = l for a lay bet",
    "sub[] changes after every card: the Big Card / Zero Card rows move to the next card (new sid and new nat), so always send the sid and nat currently in the feed",
    "points: A = 1, 2-9 = face value, 10/J/Q/K = 0; at most 5 cards, dealing stops when the total is 17 or more; Race to 17 wins on 17 or more",
    "Big Card = that card is 7, 8 or 9; Zero Card = that card is 10, J, Q or K; Any Zero = at least one 10/J/Q/K among the dealt cards (open only before the first card)",
  ],
};

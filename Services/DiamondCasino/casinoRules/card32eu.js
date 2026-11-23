// 32 Cards B (card32eu, eventId 3034) — deck of 32 cards (6 … K). Four players start with 8, 9, 10 and 11 points; each
// gets a card (6-10 = face value, J 11, Q 12, K 13) and the highest total wins. Players level on the highest total draw
// again (their points keep adding) until one is ahead.
//   feed   : { t1: [{ mid, autotime, C1 … C4 (totals), desc: "8CC,9HH,1,…" }], t2: [{ mid, sid, nation, b1, l1, gstatus: "ACTIVE" | "CLOSED", gtype }] }
//              sid 1 … 4   Player 8 / 9 / 10 / 11                         (in play: reopens for the players that are level)
//              sid 5 … 12  Player 8 Odd, Player 8 Even, … Player 11 Even  (the player's FIRST card)
//              sid 13 Any Three Card Black, 14 Any Three Card Red, 27 Two Black Two Red   (colours of the first four cards)
//              sid 15 … 23 Single 1 … 9, sid 24 Single 0                  (last digit of the sum of the first four cards)
//              sid 25 "8 & 9 Total", 26 "10 & 11 Total"                    (which pair of first cards adds up to more)
//   result : { win: "1" … "4", cards: "6DD,7HH,9HH,8SS,1,1,7DD,QHH,1,…" (four positions per deal: Player 8, 9, 10, 11; "1" = no card),
//              desc: "Player 11|8:Even,9:Odd,10:Odd,11:Even|Black:No,Red:No,2-2:Yes|0|10-11", gtype: "card32eu" }
//            desc = winner | odd / even of every player's first card | colours | single digit | bigger pair
//   Suits in this (older t1 / t2) feed: HH = spade, CC = club (black) | DD = heart, SS = diamond (red).
// The older code never paid "Single N" (it compared "Single 7" with "7") nor the two Total bets (a mistyped variable).
const { parseCard, settleAmount } = require("./_helpers");

const BASE = [8, 9, 10, 11];
const BLACK_SUITS = ["HH", "CC"];
const OPEN_STATUS = ["ACTIVE", "OPEN", "1"];

const marketOfSid = (sid) => {
  if (sid >= 1 && sid <= 4) return "card32eu";
  if (sid >= 5 && sid <= 12) return `oddEven${BASE[Math.floor((sid - 5) / 2)]}`;
  if (sid == 13 || sid == 14 || sid == 27) return "anyThree";
  if (sid >= 15 && sid <= 24) return "number";
  if (sid == 25 || sid == 26) return "total";
  return null;
};

// desc -> { winner: 1..4, parity: { 8: "ODD", … }, colours: "BLACK" | "RED" | "2-2", digit: 0..9, total: "8-9" | "10-11" | null }
// null when a part is missing / unknown or contradicts the win code
function readResult(resultDetails) {
  if (!resultDetails) return null;
  const parts = String(resultDetails.desc || "").split("|").map((part) => part.trim());
  if (parts.length != 5) return null;
  const winnerMatch = parts[0].match(/^Player (8|9|10|11)$/i);
  if (!winnerMatch) return null;
  const winner = BASE.indexOf(Number(winnerMatch[1])) + 1;
  if (String(resultDetails.win) != String(winner)) return null;

  const parity = {};
  for (const entry of parts[1].split(",")) {
    const match = entry.trim().match(/^(8|9|10|11)\s*:\s*(Odd|Even)$/i);
    if (!match) return null;
    parity[match[1]] = match[2].toUpperCase();
  }
  if (Object.keys(parity).length != 4) return null;

  const flags = {};
  for (const entry of parts[2].split(",")) {
    const match = entry.trim().match(/^(Black|Red|2-2)\s*:\s*(Yes|No)$/i);
    if (!match) return null;
    flags[match[1].toUpperCase()] = match[2].toUpperCase() == "YES";
  }
  const yes = Object.keys(flags).filter((key) => flags[key]);
  if (Object.keys(flags).length != 3 || yes.length != 1) return null;

  if (!/^[0-9]$/.test(parts[3])) return null;
  const total = parts[4] == "8-9" || parts[4] == "10-11" ? parts[4] : null; // anything else (level pairs): the Total bets get the stake back
  return { winner, parity, colours: yes[0], digit: Number(parts[3]), total };
}

function amountFor(bet, outcome) {
  const sid = Number(bet.sid);
  if (sid >= 1 && sid <= 4) return outcome.winner ? settleAmount(bet, outcome.winner == sid) : null;
  if (bet.betType != "L") return null; // the side bets are back only
  if (sid >= 5 && sid <= 12) {
    const player = BASE[Math.floor((sid - 5) / 2)];
    if (!outcome.parity) return null;
    return settleAmount(bet, outcome.parity[player] == (sid % 2 == 1 ? "ODD" : "EVEN"));
  }
  if (sid == 13) return outcome.colours ? settleAmount(bet, outcome.colours == "BLACK") : null;
  if (sid == 14) return outcome.colours ? settleAmount(bet, outcome.colours == "RED") : null;
  if (sid == 27) return outcome.colours ? settleAmount(bet, outcome.colours == "2-2") : null;
  if (sid >= 15 && sid <= 24) return outcome.digit === undefined ? null : settleAmount(bet, outcome.digit == (sid == 24 ? 0 : sid - 14));
  if (sid == 25 || sid == 26) return outcome.total ? settleAmount(bet, outcome.total == (sid == 25 ? "8-9" : "10-11")) : null;
  return null;
}

module.exports = {
  casinoType: "card32eu",
  eventId: 3034,
  resultNames: [],
  backOnly: false,

  parseFeed(feedData) {
    if (!feedData || !Array.isArray(feedData.t1) || !feedData.t1[0] || !Array.isArray(feedData.t2)) return null;
    const round = feedData.t1[0];
    if (!round.mid || round.mid == "0") return null;
    const cardShown = String(round.desc || "").split(",").some((card) => parseCard(card));
    return {
      roundId: String(round.mid),
      selections: feedData.t2.map((item) => {
        const sid = Number(item.sid);
        const market = marketOfSid(sid);
        const isMain = market == "card32eu";
        return {
          sid: item.sid,
          nat: String(item.nation === undefined ? item.nat : item.nation).trim(),
          back: Number(item.b1) || 0,
          lay: isMain ? Number(item.l1) || 0 : 0,
          // the main bet stays in play; every side bet is about the first four cards and closes with the first one
          open: OPEN_STATUS.includes(String(item.gstatus).toUpperCase()) && String(item.mid) == String(round.mid) && (isMain || !cardShown),
          market: market ? market : String(item.nation),
        };
      }),
    };
  },

  betForOf(selection) {
    return selection.market;
  },

  // level pairs: neither Total bet wins (both get the stake back); everywhere else one selection always comes
  allCanLose(market) {
    return market == "total";
  },

  validateBet(bodyData, selection) {
    const market = marketOfSid(Number(selection.sid));
    if (!market) return "This bet is not available";
    if (market != "card32eu" && bodyData.layBackType == "lay") return "This bet is not available";
    return null;
  },

  settle(bet) {
    const outcome = readResult(bet.resultDetails);
    if (!outcome) {
      // the older manual result screen saves only the win code (bet.result): enough for the four players
      const sid = Number(bet.sid);
      const win = Number(bet.result);
      if (!bet.resultDetails && sid >= 1 && sid <= 4 && [1, 2, 3, 4].includes(win)) return settleAmount(bet, sid == win);
      return null;
    }
    return amountFor(bet, outcome);
  },

  showResult(resultData) {
    const name = String(resultData.desc || "").split("|")[0].trim();
    return name || { 1: "Player 8", 2: "Player 9", 3: "Player 10", 4: "Player 11" }[String(resultData.win)] || String(resultData.win);
  },

  // independent: only the cards (four positions per deal)
  expect(bet, result) {
    const slots = String(result.cards || result.card || "").split(",").map((card) => parseCard(card));
    const first = slots.slice(0, 4);
    if (first.length != 4 || first.some((card) => !card || card.low < 6)) return undefined;
    const sid = Number(bet.sid);
    if (sid >= 1 && sid <= 4) {
      const totals = BASE.slice();
      let active = [0, 1, 2, 3];
      for (let deal = 0; deal * 4 < slots.length; deal++) {
        for (const player of active) {
          const card = slots[deal * 4 + player];
          if (!card) return undefined; // the deal stopped while players were still level
          totals[player] += card.low;
        }
        const best = Math.max(...active.map((player) => totals[player]));
        active = active.filter((player) => totals[player] == best);
        if (active.length == 1) return amountFor(bet, { winner: active[0] + 1 });
      }
      return undefined;
    }
    const blacks = first.filter((card) => BLACK_SUITS.includes(card.suit)).length;
    const left = first[0].low + first[1].low;
    const right = first[2].low + first[3].low;
    if ((sid == 25 || sid == 26) && left == right) return undefined; // level pairs: provider's call
    const amount = amountFor(bet, {
      parity: BASE.reduce((all, player, index) => ({ ...all, [player]: first[index].low % 2 == 1 ? "ODD" : "EVEN" }), {}),
      colours: blacks >= 3 ? "BLACK" : blacks <= 1 ? "RED" : "2-2",
      digit: first.reduce((sum, card) => sum + card.low, 0) % 10,
      total: left > right ? "8-9" : "10-11",
    });
    return amount === null ? 0 : amount;
  },

  openFeedForTest(feedData) {
    const copy = JSON.parse(JSON.stringify(feedData));
    copy.t1[0].desc = "1,1,1,1";
    copy.t2.forEach((item) => { item.gstatus = "ACTIVE"; item.mid = copy.t1[0].mid; if (!(Number(item.b1) > 0)) item.b1 = "1.97"; });
    return copy;
  },

  cases: (() => {
    const redraw = { win: "4", cards: "6DD,7HH,9HH,8SS,1,1,7DD,QHH,1,1,1,1", desc: "Player 11|8:Even,9:Odd,10:Odd,11:Even|Black:No,Red:No,2-2:Yes|0|10-11", gtype: "card32eu" };
    const bet = (sid, playerName, betType = "L", resultDetails = redraw, profit = 97) => ({ sid, playerName, betFor: marketOfSid(sid), betType, amount: 100, profit: betType == "L" ? profit : 100, loss: betType == "L" ? -100 : -profit, resultDetails });
    return [
      { name: "Player 11 wins after a second card", bet: bet(4, "Player 11"), want: 97 },
      { name: "Player 10 loses", bet: bet(3, "Player 10"), want: -100 },
      { name: "lay Player 10 wins", bet: bet(3, "Player 10", "K"), want: 100 },
      { name: "Player 9 Odd wins (first card 7)", bet: bet(7, "Player 9 Odd"), want: 97 },
      { name: "Player 9 Even loses", bet: bet(8, "Player 9 Even"), want: -100 },
      { name: "Two Black Two Red wins", bet: bet(27, "Two Black Two Red"), want: 97 },
      { name: "Any Three Card Red loses", bet: bet(14, "Any Three Card Red"), want: -100 },
      { name: "Single 0 wins (the older code paid this as a loss)", bet: bet(24, "Single 0", "L", redraw, 850), want: 850 },
      { name: "Single 7 loses", bet: bet(21, "Single 7", "L", redraw, 850), want: -100 },
      { name: "10 & 11 Total wins (the older code paid this as a loss)", bet: bet(26, "10 & 11 Total"), want: 97 },
      { name: "8 & 9 Total loses", bet: bet(25, "8 & 9 Total"), want: -100 },
      { name: "level pairs: Total gets the stake back", bet: bet(25, "8 & 9 Total", "L", { ...redraw, desc: "Player 11|8:Even,9:Odd,10:Odd,11:Even|Black:No,Red:No,2-2:Yes|0|Tie" }), want: 0 },
      { name: "winner name and win code disagree: stake back", bet: bet(4, "Player 11", "L", { ...redraw, win: "3" }), want: 0 },
      { name: "older manual result (only bet.result): main bet settles", bet: { sid: 2, playerName: "Player 9", betFor: "card32eu", betType: "L", amount: 100, profit: 97, loss: -100, result: "2" }, want: 97 },
    ];
  })(),

  payload: { roundId: "114261124014421", sid: "4", rate: "1.97", amount: 100, casinoType: "card32eu", eventId: "3034", betFor: "card32eu", isLay: false },
  notes: [
    "feed: t1[0].mid = roundId, t2[] = selections (name in nation, rate = b1, lay rate = l1, open when gstatus == \"ACTIVE\")",
    "betFor by sid: 1-4 card32eu | 5-6 oddEven8 | 7-8 oddEven9 | 9-10 oddEven10 | 11-12 oddEven11 | 13, 14, 27 anyThree | 15-24 number (Single 1 … 9, Single 0) | 25-26 total",
    "Player 8 … 11: back, and lay when the feed shows a lay rate; they reopen in play for the players that are level. Every other bet is back only and closes with the first card",
    "Odd / Even, the colours, Single and Total are all about the first four cards (one per player); level pairs: the Total bets get the stake back",
    "suit letters in this feed: HH = spade, CC = club (black), DD = heart, SS = diamond (red)",
  ],
};

// Unique Roulette (ourroullete, eventId 3077)
//
// What is "unique": a number that has come is REMOVED from the wheel for the following rounds, so every round is
// played on the numbers that are still left (seen live: 14 -> 13 -> 12 -> 11 numbers, the winner of each round was
// always one of the numbers still open, and it was closed in the next round). Rates are re-priced every round.
//
//   feed   : data.sub[] = { i: id, n: name, b: back rate (decimal, profit = stake x (b - 1)), s: 1 open / 0 closed } — no lay field
//            data.mid = round, data.card = "" while running, the number once it is out
//            data.sub2 = { Single, Split, Street, Corner } = this round's rate for a number bet by HOW MANY numbers
//                        its name still holds (1 / 2 / 3 / 4). Removed numbers are taken out of the names, so the old
//                        corner "1,2,4,5" becomes "1,2,4" (paid as Street) and the old split "0,3" becomes "0" (closed).
//            sub[] ids: 1-37 = straight 0-36, 38-132 + 145/146 = splits / streets / corners, 133-144 = outside bets
//   result : { rid, ename: "Unique Roulette", rdesc: "20", card: "20", winnat: "20", win: "20" } ("04" = 4)
//
// Every selection is its own bet (exposure = stake): back wins when the number is in the selection, else loses.
// 0 loses every outside bet (dozen, column, 1-18 / 19-36, red / black, odd / even).
const { settleAmount } = require("./_helpers");

const RED = [1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36];
const ONE_TO_36 = Array.from({ length: 36 }, (_, index) => index + 1);
const OUTSIDE = {
  "1ST 12": ONE_TO_36.filter((number) => number <= 12),
  "2ND 12": ONE_TO_36.filter((number) => number >= 13 && number <= 24),
  "3RD 12": ONE_TO_36.filter((number) => number >= 25),
  "1ST COLUMN": ONE_TO_36.filter((number) => number % 3 == 1), // 1, 4, 7 ... 34
  "2ND COLUMN": ONE_TO_36.filter((number) => number % 3 == 2), // 2, 5, 8 ... 35
  "3RD COLUMN": ONE_TO_36.filter((number) => number % 3 == 0), // 3, 6, 9 ... 36
  "1 TO 18": ONE_TO_36.filter((number) => number <= 18),
  "19 TO 36": ONE_TO_36.filter((number) => number >= 19),
  RED: RED,
  BLACK: ONE_TO_36.filter((number) => !RED.includes(number)),
  ODD: ONE_TO_36.filter((number) => number % 2 == 1),
  EVEN: ONE_TO_36.filter((number) => number % 2 == 0),
};
// sub2 key by how many numbers the selection holds
const SUB2_KEY = { 1: "Single", 2: "Split", 3: "Street", 4: "Corner" };

// "6" / "0,1" / "1,2,4" -> [numbers] (each 0-36, no repeats); anything else -> null
const numberList = (name) => {
  const text = String(name === undefined || name === null ? "" : name).trim();
  if (!/^\d{1,2}(,\d{1,2})*$/.test(text)) return null;
  const numbers = text.split(",").map(Number);
  if (numbers.some((number) => number > 36) || new Set(numbers).size != numbers.length) return null;
  return numbers;
};

// selection name -> { numbers, isOutside } or null when the name is not understood
const winningNumbers = (name) => {
  const numbers = numberList(name);
  if (numbers) return { numbers, isOutside: false };
  const outside = OUTSIDE[String(name === undefined || name === null ? "" : name).trim().toUpperCase()];
  return outside ? { numbers: outside, isOutside: true } : null;
};

// "04" / "13" / "0" -> 4 / 13 / 0; anything else -> null
const resultNumber = (win) => {
  const text = String(win === undefined || win === null ? "" : win).trim();
  if (!/^\d{1,2}$/.test(text)) return null;
  return Number(text) <= 36 ? Number(text) : null;
};

module.exports = {
  casinoType: "ourroullete",
  eventId: 3077,
  resultNames: ["Unique Roulette"],
  backOnly: true, // the feed has no lay field at all

  parseFeed(feedData) {
    if (!feedData || !Array.isArray(feedData.sub)) return null;
    return {
      roundId: String(feedData.mid),
      // slots whose numbers are all gone come with an empty name: they cannot be bet on, so they are left out
      selections: feedData.sub
        .filter((item) => item && item.i !== undefined && String(item.n === undefined || item.n === null ? "" : item.n).trim() != "")
        .map((item) => ({
          sid: item.i,
          nat: String(item.n),
          back: Number(item.b) || 0,
          lay: 0,
          open: item.s == 1,
          market: "sel" + item.i, // every selection is its own bet (the same name can come on two ids)
        })),
    };
  },

  // betFor = the selection's name exactly as in the feed (sub[].n): "6", "0,1", "1,2,4", "1st 12", "Red" …
  betForOf(selection) {
    return selection.nat;
  },

  allCanLose() {
    return true;
  },

  // Strict checks against this round's wheel:
  //   number bets  : every number must still be on the wheel and the rate must be sub2's rate for that many numbers
  //   outside bets : must still hold a number and the rate may not be above the fair price (numbers left / numbers held)
  validateBet(bodyData, selection, parsed, feedData) {
    const unavailable = "This bet is not available";
    const parsedName = winningNumbers(selection.nat);
    if (!parsedName) return unavailable;
    // decimal rate: at 1 or below there is nothing to win (can happen when very few numbers are left)
    if (!(selection.back > 1)) return unavailable;

    // numbers still on the wheel = the open single-number selections
    const left = new Set();
    for (const item of parsed.selections) {
      const numbers = numberList(item.nat);
      if (numbers && numbers.length == 1 && item.open && item.back > 0) left.add(numbers[0]);
    }
    if (left.size == 0) return unavailable;

    if (!parsedName.isOutside) {
      const key = SUB2_KEY[parsedName.numbers.length];
      const roundRate = key && feedData && feedData.sub2 ? Number(feedData.sub2[key]) : 0;
      if (!parsedName.numbers.every((number) => left.has(number))) return unavailable;
      if (!(roundRate > 0) || roundRate != selection.back) return unavailable;
      return null;
    }

    const held = parsedName.numbers.filter((number) => left.has(number)).length;
    if (held == 0) return unavailable;
    if (selection.back > left.size / held + 0.000001) return unavailable;
    return null;
  },

  settle(bet) {
    const details = bet.resultDetails || {};
    const number = resultNumber(bet.result !== undefined && bet.result !== null && bet.result !== "" ? bet.result : details.win);
    const selection = winningNumbers(bet.playerName);
    if (number === null || !selection) return null;
    // the result object repeats the number in card / winnat / rdesc; if one of them disagrees the result is not trusted
    for (const field of ["win", "card", "winnat", "rdesc"]) {
      if (details[field] === undefined || details[field] === null || details[field] === "") continue;
      if (resultNumber(details[field]) !== number) return null;
    }
    return settleAmount(bet, selection.numbers.includes(number));
  },

  showResult(resultData) {
    const number = resultNumber(resultData.win);
    return number === null ? String(resultData.win) : String(number);
  },

  // ───────── tests ─────────
  // independent: read the number from card and decide by arithmetic on the name (no shared tables with settle)
  expect(bet, result) {
    const number = parseInt(String(result.card !== undefined && result.card !== "" ? result.card : result.win), 10);
    if (!Number.isInteger(number) || number < 0 || number > 36) return undefined;
    const name = String(bet.playerName).toLowerCase();
    const redNumbers = "1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36".split(",").map(Number);
    let came;
    if (/^[\d,]+$/.test(name)) came = name.split(",").indexOf(String(number)) >= 0;
    else if (number == 0) came = false;
    else if (name == "1st 12") came = number <= 12;
    else if (name == "2nd 12") came = number > 12 && number <= 24;
    else if (name == "3rd 12") came = number > 24;
    else if (name == "1st column") came = (number - 1) % 3 == 0;
    else if (name == "2nd column") came = (number - 2) % 3 == 0;
    else if (name == "3rd column") came = number % 3 == 0;
    else if (name == "1 to 18") came = number < 19;
    else if (name == "19 to 36") came = number > 18;
    else if (name == "red") came = redNumbers.indexOf(number) >= 0;
    else if (name == "black") came = redNumbers.indexOf(number) < 0;
    else if (name == "odd") came = number % 2 != 0;
    else if (name == "even") came = number % 2 == 0;
    else return undefined;
    if (bet.betType != "L") return 0;
    return came ? bet.profit : bet.loss;
  },

  // a full wheel: every named selection open, number bets at the round's sub2 rate, outside bets at a rate below fair
  openFeedForTest(feedData) {
    const copy = JSON.parse(JSON.stringify(feedData));
    const defaults = { Single: 36, Split: 18, Street: 12, Corner: 9 };
    copy.sub2 = copy.sub2 || {};
    for (const key of Object.keys(defaults)) if (!(Number(copy.sub2[key]) > 0)) copy.sub2[key] = defaults[key];
    copy.sub.forEach((item) => {
      const selection = winningNumbers(item.n);
      if (!selection) return;
      item.s = 1;
      if (selection.isOutside) item.b = selection.numbers.length == 12 ? 2.9 : 1.95;
      else item.b = copy.sub2[SUB2_KEY[selection.numbers.length]] || 0;
    });
    return copy;
  },

  cases: (() => {
    const result = (win) => ({ rid: "163261123205937", ename: "Unique Roulette", rdesc: win, card: win, winnat: win, win: win });
    const bet = (name, win, extra = {}) => ({ sid: 1, playerName: name, betFor: name, betType: "L", amount: 100, profit: 1260, loss: -100, result: win, resultDetails: result(win), ...extra });
    return [
      { name: "straight 4 wins on result 04", bet: bet("4", "04"), want: 1260 },
      { name: "straight 4 loses on 14", bet: bet("4", "14"), want: -100 },
      { name: "straight 0 wins on 0", bet: bet("0", "0"), want: 1260 },
      { name: "split 0,1 wins on 00", bet: bet("0,1", "00"), want: 1260 },
      { name: "street 1,2,4 (old corner) wins on 4", bet: bet("1,2,4", "04"), want: 1260 },
      { name: "street 1,2,4 loses on 24", bet: bet("1,2,4", "24"), want: -100 },
      { name: "0 loses Even", bet: bet("Even", "0"), want: -100 },
      { name: "0 loses Black", bet: bet("Black", "00"), want: -100 },
      { name: "0 loses 1 to 18", bet: bet("1 to 18", "0"), want: -100 },
      { name: "0 loses 1st 12", bet: bet("1st 12", "0"), want: -100 },
      { name: "0 loses 3rd Column", bet: bet("3rd Column", "0"), want: -100 },
      { name: "Red wins on 36", bet: bet("Red", "36"), want: 1260 },
      { name: "Black wins on 35", bet: bet("Black", "35"), want: 1260 },
      { name: "2nd Column wins on 35", bet: bet("2nd Column", "35"), want: 1260 },
      { name: "3rd 12 loses on 24", bet: bet("3rd 12", "24"), want: -100 },
      { name: "19 to 36 wins on 19", bet: bet("19 to 36", "19"), want: 1260 },
      { name: "result not a number: stake back", bet: bet("Red", "abc"), want: 0 },
      { name: "result 37: stake back", bet: bet("Red", "37"), want: 0 },
      { name: "win and card disagree: stake back", bet: bet("4", "04", { resultDetails: { ...result("04"), card: "14" } }), want: 0 },
      { name: "unknown selection name: stake back", bet: bet("Voisins", "04"), want: 0 },
      { name: "lay is not offered: a lay bet settles 0", bet: bet("4", "04", { betType: "X" }), want: 0 },
    ];
  })(),

  payload: { roundId: "163261123210134", sid: "5", rate: "11.7", amount: 100, casinoType: "ourroullete", eventId: "3077", betFor: "4", isLay: false },
  notes: [
    "Feed is data.sub[] with short keys: i = sid, n = selection name, b = back rate, s = 1 open / 0 closed; roundId = data.mid",
    "betFor = sub[].n of that selection exactly (\"4\", \"0,1\", \"1,2,4\", \"1st 12\", \"2nd Column\", \"1 to 18\", \"Red\", \"Odd\" …)",
    "Back only — there is no lay rate (isLay is ignored)",
    "A number that has come is removed from the wheel: its selections come with s = 0 and it is cut out of the split / street / corner names, so names and rates change EVERY round — always send sid, n and b from the current feed",
    "data.sub2 = { Single, Split, Street, Corner } is this round's rate for a number bet holding 1 / 2 / 3 / 4 numbers; show only selections with s = 1 (slots with an empty n cannot be bet on)",
    "Rates are decimal: profit = amount x (rate - 1). Each chip is its own bet, exposure = stake",
    "0 loses all outside bets (dozens, columns, 1 to 18 / 19 to 36, Red / Black, Odd / Even)",
    "Result win is the number as text (\"04\" = 4)",
  ],
};

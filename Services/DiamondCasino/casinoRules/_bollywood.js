// Bollywood Casino (btable, eventId 3041) and Bollywood Casino 2 (btable2, eventId 3072) — one card from A, K, Q, J.
//   Main (sid 1-6), by card (provider rules page):
//     1 Don = A♠ | 2 Amar Akbar Anthony = A♥ A♦ A♣ | 3 Sahib Bibi Aur Ghulam = K♠ Q♠ J♠ | 4 Dharam Veer = K♦ K♣ |
//     5 Kis Kisko Pyaar Karoon = K♥ Q♥ Q♦ Q♣ | 6 Ghulam = J♥ J♦ J♣
//   7 Odd (J, K, A; lay = even = Q) | 8 Red | 9 Black | 10 Card J | 11 Card Q | 12 Card K | 13 Card A |
//   14 Dulha Dulhan K-Q | 15 Barati J-A
//   result text (btable newdesc / btable2 rdesc): "Ghulam#Yes#Barati#Red#J" = main name # odd (Yes / No) # group # colour # rank
// The older code compared the bet's name with the result text and so never paid several selections ("Card J" against "J",
// "Odd" against "Yes", "Kis KisKo Pyaar Karoon" against "Kis Kis Ko Pyaar Karoon", …). Here every bet is settled by its sid.
const { parseCards, settleAmount } = require("./_helpers");

const MAIN_SID_OF_NAME = {
  DON: 1,
  AMARAKBARANTHONY: 2,
  SAHIBBIBIAURGHULAM: 3,
  DHARAMVEER: 4,
  KISKISKOPYAARKAROON: 5,
  GHULAM: 6,
};
const squeeze = (text) => String(text === undefined || text === null ? "" : text).replace(/[^A-Za-z]/g, "").toUpperCase();
const RANK_VALUE = { A: 1, J: 11, Q: 12, K: 13 };
const CARD_SID = { J: 10, Q: 11, K: 12, A: 13 };

const marketOfSid = (sid) => {
  if (sid >= 1 && sid <= 6) return "btable";
  if (sid == 7) return "odd";
  if (sid == 8 || sid == 9) return "color";
  if (sid >= 10 && sid <= 13) return "cards";
  if (sid == 14 || sid == 15) return "dulhaBarati";
  return null;
};

// main sid of a card; suits are given as names
const mainSidOfCard = (rank, suit) => {
  if (rank == "A") return suit == "spade" ? 1 : 2;
  if (suit == "spade") return 3;
  if (rank == "K") return suit == "heart" ? 5 : 4;
  if (rank == "Q") return 5;
  return 6;
};

function amountFor(bet, outcome) {
  const sid = Number(bet.sid);
  if (sid >= 1 && sid <= 6) return settleAmount(bet, outcome.main == sid);
  if (sid == 7) return settleAmount(bet, outcome.odd);
  if (sid == 8) return settleAmount(bet, outcome.red);
  if (sid == 9) return settleAmount(bet, !outcome.red);
  if (sid >= 10 && sid <= 13) return settleAmount(bet, CARD_SID[outcome.rank] == sid);
  if (sid == 14) return settleAmount(bet, outcome.rank == "K" || outcome.rank == "Q");
  if (sid == 15) return settleAmount(bet, outcome.rank == "J" || outcome.rank == "A");
  return null;
}

// options: casinoType, eventId, resultNames, suitOfCode ({ SS: "spade", … } as this casino's results spell them),
//          textField ("newdesc" | "rdesc"), cardField ("cards" | "card"), parseFeed(feedData, marketOfSid), openFeedForTest, payload
module.exports = function build(options) {
  const { suitOfCode, textField, cardField } = options;

  // provider text -> outcome; null when a part is missing or the parts contradict each other / the win code
  const readResult = (resultDetails) => {
    if (!resultDetails) return null;
    const parts = String(resultDetails[textField] || "").split("#").map((part) => part.trim());
    if (parts.length != 5) return null;
    const main = MAIN_SID_OF_NAME[squeeze(parts[0])];
    const oddText = parts[1].toUpperCase();
    const colour = parts[3].toUpperCase();
    const rank = parts[4].toUpperCase();
    if (!main || !["YES", "NO"].includes(oddText) || !["RED", "BLACK"].includes(colour) || !RANK_VALUE[rank]) return null;
    if (String(resultDetails.win) != String(main)) return null;
    if ((oddText == "YES") != (RANK_VALUE[rank] % 2 == 1)) return null;
    if (squeeze(parts[2]) != (rank == "J" || rank == "A" ? "BARATI" : "DULHADULHAN")) return null;
    return { main, odd: oddText == "YES", red: colour == "RED", rank };
  };

  const fromCard = (result) => {
    const cards = parseCards(result[cardField] || result.card || result.cards);
    if (cards.length != 1 || !RANK_VALUE[cards[0].rank]) return null;
    const suit = suitOfCode[cards[0].suit];
    return { main: mainSidOfCard(cards[0].rank, suit), odd: RANK_VALUE[cards[0].rank] % 2 == 1, red: suit == "heart" || suit == "diamond", rank: cards[0].rank };
  };

  const resultOf = (extra) => {
    const base = { win: "6" };
    base[cardField] = options.jackOfClubs;
    base[textField] = "Ghulam#Yes#Barati#Black#J";
    return { ...base, ...extra };
  };
  const bet = (sid, playerName, betType, resultDetails) => ({ sid, playerName, betFor: marketOfSid(sid), betType, amount: 100, profit: betType == "L" ? 98 : 100, loss: betType == "L" ? -100 : -98, resultDetails });
  const kisKisko = (() => { const result = { win: "5" }; result[cardField] = options.queenOfHearts; result[textField] = "Kis Kis Ko Pyaar Karoon#No#Dulha Dulhan#Red#Q"; return result; })();

  return {
    casinoType: options.casinoType,
    eventId: options.eventId,
    resultNames: options.resultNames,
    backOnly: false,

    parseFeed(feedData) {
      return options.parseFeed(feedData, marketOfSid);
    },

    betForOf(selection) {
      return selection.market;
    },

    // Odd is a market of one selection (it loses on a Q); in every other market one selection always comes
    allCanLose(market) {
      return market == "odd";
    },

    validateBet(bodyData, selection) {
      return marketOfSid(Number(selection.sid)) ? null : "This bet is not available";
    },

    settle(bet) {
      const outcome = readResult(bet.resultDetails);
      if (!outcome) return null;
      // the card, when it can be read, must tell the same story as the text
      const card = fromCard(bet.resultDetails);
      if (card && (card.main != outcome.main || card.red != outcome.red || card.rank != outcome.rank)) return null;
      return amountFor(bet, outcome);
    },

    showResult(resultData) {
      const parts = String(resultData[textField] || "").split("#").map((part) => part.trim());
      if (parts.length == 5 && parts[0]) return `${parts[0]} | ${parts[3]} | Card ${parts[4]}`;
      return resultData.winnat ? String(resultData.winnat) : String(resultData.win);
    },

    // independent: only the card
    expect(bet, result) {
      const outcome = fromCard(result);
      if (!outcome) return undefined;
      return amountFor(bet, outcome);
    },

    openFeedForTest: options.openFeedForTest,

    cases: [
      { name: "J of clubs: Ghulam wins", bet: bet(6, "Ghulam", "L", resultOf()), want: 98 },
      { name: "J of clubs: Card J wins (the older code paid this as a loss)", bet: bet(10, "Card J", "L", resultOf()), want: 98 },
      { name: "J of clubs: Odd wins (the older code paid this as a loss)", bet: bet(7, "Odd", "L", resultOf()), want: 98 },
      { name: "J of clubs: lay Odd loses", bet: bet(7, "Odd", "K", resultOf()), want: -98 },
      { name: "J of clubs: Barati J-A wins", bet: bet(15, "Barati J-A", "L", resultOf()), want: 98 },
      { name: "J of clubs: Dulha Dulhan K-Q loses", bet: bet(14, "Dulha Dulhan K-Q", "L", resultOf()), want: -100 },
      { name: "J of clubs: Black wins, Red loses", bet: bet(8, "Red", "L", resultOf()), want: -100 },
      { name: "J of clubs: Don loses, lay Don wins", bet: bet(1, "Don", "K", resultOf()), want: 100 },
      { name: "Q of hearts: Kis Kisko Pyaar Karoon wins whatever the spelling", bet: bet(5, "Kis KisKo Pyaar Karoon", "L", kisKisko), want: 98 },
      { name: "Q of hearts: Odd loses, lay Odd wins", bet: bet(7, "Odd", "K", kisKisko), want: 100 },
      { name: "text and win code disagree: stake back", bet: bet(6, "Ghulam", "L", resultOf({ win: "2" })), want: 0 },
      { name: "no result details: stake back", bet: { sid: 6, playerName: "Ghulam", betFor: "btable", betType: "L", amount: 100, profit: 98, loss: -100, result: "6" }, want: 0 },
    ],

    payload: options.payload,
    notes: [
      "betFor by sid: 1-6 btable (the six names) | 7 odd | 8-9 color | 10-13 cards (Card J, Q, K, A) | 14-15 dulhaBarati",
      "rate = the back rate (isLay false) or the lay rate when the feed shows one (isLay true)",
      "Odd = J, K, A (a lay on Odd is a bet on Q); Dulha Dulhan = K, Q; Barati = J, A",
      "main names by card: Don A♠ | Amar Akbar Anthony A♥ A♦ A♣ | Sahib Bibi Aur Ghulam K♠ Q♠ J♠ | Dharam Veer K♦ K♣ | Kis Kisko Pyaar Karoon K♥ Q♥ Q♦ Q♣ | Ghulam J♥ J♦ J♣",
      options.suitNote,
    ],
  };
};

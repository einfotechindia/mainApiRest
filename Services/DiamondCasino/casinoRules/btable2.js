// Bollywood Casino 2 (btable2, eventId 3072) — rules and settlement are in _bollywood.js.
//   feed   : { mid, card, sub[] = { sid, nat, b, l, gstatus: "OPEN" | "SUSPENDED", subtype } }
//   result : { rdesc: "Ghulam#Yes#Barati#Black#J", card: "JCC", winnat: "Ghulam", win: "6", ename: "Bollywood Casino 2" }
//   Suits (newer "sub" feed): SS = spade, HH = heart, DD = diamond, CC = club.
const { parseCards } = require("./_helpers");

module.exports = require("./_bollywood")({
  casinoType: "btable2",
  eventId: 3072,
  resultNames: ["Bollywood Casino 2"],
  suitOfCode: { SS: "spade", HH: "heart", DD: "diamond", CC: "club" },
  textField: "rdesc",
  cardField: "card",
  jackOfClubs: "JCC",
  queenOfHearts: "QHH",
  parseFeed(feedData, marketOfSid) {
    if (!feedData || !feedData.mid || !Array.isArray(feedData.sub)) return null;
    const cardShown = parseCards(feedData.card).length > 0;
    return {
      roundId: String(feedData.mid),
      selections: feedData.sub.map((item) => {
        const market = marketOfSid(Number(item.sid));
        return { sid: item.sid, nat: String(item.nat).trim(), back: Number(item.b) || 0, lay: Number(item.l) || 0, open: item.gstatus == "OPEN" && !cardShown, market: market ? market : String(item.nat) };
      }),
    };
  },
  openFeedForTest(feedData) {
    const copy = JSON.parse(JSON.stringify(feedData));
    copy.card = "1";
    copy.sub.forEach((item) => { item.gstatus = "OPEN"; if (!(item.b > 0)) item.b = 1.97; });
    return copy;
  },
  payload: { roundId: "165261124014511", sid: "6", rate: "5.5", amount: 100, casinoType: "btable2", eventId: "3072", betFor: "btable", isLay: false },
  suitNote: "suit letters: SS = spade, HH = heart, DD = diamond, CC = club",
});

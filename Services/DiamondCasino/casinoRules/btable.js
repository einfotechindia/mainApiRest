// Bollywood Casino (btable, eventId 3041) — rules and settlement are in _bollywood.js.
//   feed   : { t1: [{ mid, autotime, C1 }], t2: [{ mid, sid, nat, b1, l1, gtype, gstatus: "ACTIVE" | "SUSPENDED", min, max }] }
//   result : { win: "6", cards: "JDD", desc: "Ghulam | Odd | Red | Barati | Card J", newdesc: "Ghulam#Yes#Barati#Red#J", gtype: "btable" }
//   Suits in this (older t1 / t2) feed: HH = spade, CC = club (black) | DD = heart, SS = diamond (red).
const { parseCard } = require("./_helpers");

const OPEN_STATUS = ["ACTIVE", "OPEN", "1"];

module.exports = require("./_bollywood")({
  casinoType: "btable",
  eventId: 3041,
  resultNames: [],
  suitOfCode: { HH: "spade", DD: "heart", SS: "diamond", CC: "club" },
  textField: "newdesc",
  cardField: "cards",
  jackOfClubs: "JCC",
  queenOfHearts: "QDD",
  parseFeed(feedData, marketOfSid) {
    if (!feedData || !Array.isArray(feedData.t1) || !feedData.t1[0] || !Array.isArray(feedData.t2)) return null;
    const round = feedData.t1[0];
    if (!round.mid || round.mid == "0") return null;
    const cardShown = !!parseCard(round.C1);
    return {
      roundId: String(round.mid),
      selections: feedData.t2.map((item) => {
        const market = marketOfSid(Number(item.sid));
        return {
          sid: item.sid,
          nat: String(item.nat).trim(),
          back: Number(item.b1) || 0,
          lay: Number(item.l1) || 0,
          open: OPEN_STATUS.includes(String(item.gstatus).toUpperCase()) && !cardShown && String(item.mid) == String(round.mid),
          market: market ? market : String(item.nat),
        };
      }),
    };
  },
  openFeedForTest(feedData) {
    const copy = JSON.parse(JSON.stringify(feedData));
    copy.t1[0].C1 = "1";
    copy.t2.forEach((item) => { item.gstatus = "ACTIVE"; item.mid = copy.t1[0].mid; if (!(Number(item.b1) > 0)) item.b1 = "1.97"; });
    return copy;
  },
  payload: { roundId: "120261124014430", sid: "6", rate: "5.5", amount: 100, casinoType: "btable", eventId: "3041", betFor: "btable", isLay: false },
  suitNote: "suit letters in this feed: HH = spade, CC = club (black), DD = heart, SS = diamond (red)",
});

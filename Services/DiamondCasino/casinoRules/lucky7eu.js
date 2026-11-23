// Lucky7 B (lucky7eu, eventId 3032) — same feed, selections, result text and rules as Lucky 7 (see lucky7.js):
//   Low / High (a 7 loses half), Even / Odd, Red / Black, Card A … K, Line 1 … 4.
// The older code compared the bet's name with the result text, so "Line 1 … 4" (the text says "J Q K", not "Line 4") was never paid.
const lucky7 = require("./lucky7");

module.exports = {
  ...lucky7,
  casinoType: "lucky7eu",
  eventId: 3032,
  resultNames: [],
  payload: { ...lucky7.payload, casinoType: "lucky7eu", eventId: "3032" },
};

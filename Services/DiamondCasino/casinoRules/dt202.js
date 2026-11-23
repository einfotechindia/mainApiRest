// 20-20 Dragon Tiger 2 (dt202, eventId 3059) — same feed, selections, results and rules as dt20 (see dt20.js).
const dt20 = require("./dt20");

module.exports = {
  ...dt20,
  casinoType: "dt202",
  eventId: 3059,
  payload: { ...dt20.payload, casinoType: "dt202", eventId: "3059" },
};

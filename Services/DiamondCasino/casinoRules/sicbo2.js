// Sic Bo 2 (sicbo2, eventId 3090) — same feed, selections (sid 1-52), rates and result shape as Sic Bo; only the table differs.
//   feed   : data.sub[] = { sid, nat, b, l: 0, gstatus, subtype: "sicbo2" }, round = data.mid
//   result : { rid, ename: "Sic Bo 2", rdesc: "2,4,6", card: "2,4,6", winnat: "2,4,6", win: "12" }
// All rules, the payout table and the blocked selections (Single 1-6) are in sicbo.js.
module.exports = require("./sicbo").build("sicbo2", 3090, "Sic Bo 2", "158261123205811");

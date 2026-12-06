// TalksTry daily report (operating panel > TalksTry > Report Cron): one settings document.
// talksTryCron.js reads it every minute and, at each time in `times` (IST), sends every owner … agent who has a mobile
// number the report of his own downline (Services/Talkstry/TalkstryReport.service.js).
const mongoose = require("mongoose");

const TalkstryReportSettingSchema = new mongoose.Schema(
  {
    // always "default": there is one setting for the site
    key: { type: String, default: "default", unique: true },
    enabled: { type: Boolean, default: false },
    // IST times "HH:mm" at which the report goes out
    times: { type: [String], default: ["23:00"] },
    // which time the report covers: today (00:00 to now), yesterday (whole day), sinceLast (since the last report)
    period: { type: String, enum: ["today", "yesterday", "sinceLast"], default: "today" },
    // who receives it (only users with a valid mobile number, active and not deleted)
    userTypes: { type: [String], default: ["owner", "subowner", "superadmin", "admin", "subadmin", "master", "superagent", "agent"] },
    // the parts of the report: keys of SECTIONS in the service
    sections: { type: mongoose.Schema.Types.Mixed, default: {} },
    // how many rows the top lists show
    topCount: { type: Number, default: 5, min: 1, max: 20 },
    // a user whose downline did nothing in the period gets no message
    skipEmpty: { type: Boolean, default: true },
    // more numbers that get the whole-site report (the owner's)
    extraNumbers: { type: [String], default: [] },

    // the last time slot sent ("2026-11-26 23:00"), so two cron processes never send one slot twice
    lastSlot: { type: String, default: "" },
    lastRunAt: { type: Date, default: null },
    // the last 20 runs: { at, slot, by, from, to, users, sent, failed, skipped, noMobile, error }
    runs: { type: [mongoose.Schema.Types.Mixed], default: [] },
  },
  { timestamps: true }
);

module.exports = mongoose.model("TalkstryReportSetting", TalkstryReportSettingSchema);

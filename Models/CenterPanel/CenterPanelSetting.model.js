const mongoose = require("mongoose");

// CenterPanel settings (operating panel > CenterPanel Logs > Settings): which CenterPanel operations this site takes.
// operations = { fancyDecision: true, bookmakerDecision: false, … } — a missing key means on (taken, as before).
// An operation that is off is refused by Controllers/CenterPanel/CenterPanel.controller.js before it runs.
const CenterPanelSettingSchema = new mongoose.Schema(
  {
    key: { type: String, default: "default", unique: true },
    operations: { type: mongoose.Schema.Types.Mixed, default: {} },
    updatedBy: { type: String, default: "" },
  },
  { timestamps: true }
);

module.exports = mongoose.model("CenterPanelSetting", CenterPanelSettingSchema);

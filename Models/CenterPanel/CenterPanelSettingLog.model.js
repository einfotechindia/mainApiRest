const mongoose = require("mongoose");

// Every on / off change of a CenterPanel operation (CenterPanel Logs page > Settings), shown on the same page.
const CenterPanelSettingLogSchema = new mongoose.Schema(
  {
    operation: { type: String, required: true },
    label: { type: String, default: "" },
    from: { type: Boolean, default: true },
    to: { type: Boolean, default: true },
    userId: { type: String, default: "" },
    username: { type: String, default: "" },
    userType: { type: String, default: "" },
    ip: { type: String, default: "" },
  },
  { timestamps: true }
);

CenterPanelSettingLogSchema.index({ createdAt: -1 });

module.exports = mongoose.model("CenterPanelSettingLog", CenterPanelSettingLogSchema);

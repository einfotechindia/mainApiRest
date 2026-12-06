const { SendResponse } = require("../../Helpers/ResponseMapper");
const S = require("../../Services/CenterPanel/CenterPanel.service");
const CenterPanelSetting = require("../../Models/CenterPanel/CenterPanelSetting.model");
const CenterPanelLog = require("../../Models/CenterPanel/CenterPanelLog.model");
const CenterPanelSettingLog = require("../../Models/CenterPanel/CenterPanelSettingLog.model");
const { client } = require("../../Helpers/RedisHelper");
const bcrypt = require("bcrypt");
const requestIp = require("request-ip");

const wrap = (fn) => async (req, res) => {
  try {
     await fn(req, res);
  }
  catch (err) {
    console.log(err.message , "err")
    return SendResponse(res, "error", err.message || "Something went wrong");
  }
};

// ─── Settings: each CenterPanel operation can be turned off from the operating panel (CenterPanel Logs page) ───
// The list the panel shows; a missing / true value = on. Kept in Redis (centerPanelSetting) and read on every hit.
const OPERATIONS = [
  { key: "fancyDecision", label: "Fancy Decision", group: "Fancy" },
  { key: "fancyAutomaticDecision", label: "Fancy Automatic Decision", group: "Fancy" },
  { key: "fancyRollback", label: "Fancy Rollback", group: "Fancy" },
  { key: "cancelFancy", label: "Cancel Fancy", group: "Fancy" },
  { key: "betfairDecisionManual", label: "Match Decision (Manual)", group: "Match" },
  { key: "betfairDecisionAutomatic", label: "Match Decision (Automatic)", group: "Match" },
  { key: "betfairMarketDecision", label: "Match Market Decision", group: "Match" },
  { key: "bookmakerDecision", label: "Bookmaker / Toss Decision", group: "Bookmaker" },
  { key: "bookmakerOddsAutomatic", label: "Bookmaker Automatic Decision", group: "Bookmaker" },
  { key: "betsDelete", label: "Bets Delete", group: "Other" },
  { key: "eventWiseCheckupReport", label: "Event Checkup Report", group: "Reports" },
  { key: "eventHealthReport", label: "Event Health Report", group: "Reports" },
];
const SETTING_CACHE = "centerPanelSetting";

const readOperations = async () => {
  const cached = await client.get(SETTING_CACHE).catch(() => null);
  if (cached) {
    try { return JSON.parse(cached); } catch (error) { /* read it again below */ }
  }
  const setting = await CenterPanelSetting.findOne({ key: "default" }).lean();
  const operations = (setting && setting.operations) || {};
  await client.set(SETTING_CACHE, JSON.stringify(operations), "EX", 3600).catch(() => null);
  return operations;
};

// a CenterPanel API whose operation is turned off answers "turned off" and does nothing; the log row of the hit says so
const guard = (operation, fn) => async (req, res) => {
  try {
    const operations = await readOperations();
    if (operations[operation] === false) {
      const ip = req.centerPanelIp;
      setImmediate(() => {
        CenterPanelLog.findOneAndUpdate(
          { ip, createdAt: { $gte: new Date(Date.now() - 5000) } },
          { operationType: operation, responseMessage: "Turned off in CenterPanel settings" },
          { sort: { createdAt: -1 } }
        ).catch(() => {});
      });
      const label = (OPERATIONS.find((item) => item.key === operation) || {}).label || operation;
      return SendResponse(res, "error", `${label} is turned off on this site`);
    }
  } catch (err) {
    // the setting could not be read: the operation runs as it did before there were settings
    console.log("CenterPanel setting read error", err.message);
  }
  return wrap(fn)(req, res);
};

// POST /v1/cp/setting  -> { operations: [{ key, label, group, enabled }], updatedAt, updatedBy }
const GetCenterPanelSetting = async (req, res) => {
  try {
    const setting = await CenterPanelSetting.findOne({ key: "default" }).lean();
    const saved = (setting && setting.operations) || {};
    return SendResponse(res, "Success", "CenterPanel setting", {
      operations: OPERATIONS.map((item) => ({ ...item, enabled: saved[item.key] !== false })),
      updatedAt: setting ? setting.updatedAt : null,
      updatedBy: setting ? setting.updatedBy : "",
      history: await CenterPanelSettingLog.find({}).sort({ createdAt: -1 }).limit(50).lean(),
    });
  } catch (err) {
    return SendResponse(res, "error", err.message || "Something went wrong");
  }
};

// the login password of the one who changes the setting (owner: user account, staff: staff account)
const passwordMatches = async (loginData, password) => {
  if (!loginData || !password) return false;
  let account = null;
  if (loginData.userType === "owner") {
    const UserModel = require("../../Models/User/User.model");
    account = await UserModel.findOne({ _id: loginData.userId, userType: "owner" }, { password: 1 }).lean();
  } else if (loginData.userType === "staff") {
    const StaffModel = require("../../Models/Staff/Staff.model");
    account = await StaffModel.findOne({ _id: loginData.userId, isDeleted: false }, { password: 1, permissions: 1 }).lean();
    // a staff may change it only with the CenterPanel Logs page given to him
    const page = account && account.permissions && account.permissions.centerPanelLogs;
    if (!page || !(page.update || page.view)) return false;
  }
  return Boolean(account && account.password && (await bcrypt.compare(`${password}`, account.password)));
};

// POST /v1/cp/settingSave  body { operations: { fancyDecision: true, bookmakerDecision: false, … }, password }
// (only known keys; the login password is asked every time; each change is written to the setting history)
const SaveCenterPanelSetting = async (req, res) => {
  try {
    const given = req.body && req.body.operations;
    if (!given || typeof given !== "object" || Array.isArray(given)) return SendResponse(res, "error", "operations is required");
    const unknown = Object.keys(given).find((key) => !OPERATIONS.some((item) => item.key === key));
    if (unknown) return SendResponse(res, "error", `Unknown operation ${unknown}`);
    if (!(await passwordMatches(req.loggedInUser, req.body.password))) return SendResponse(res, "error", "Password is wrong");

    const current = await CenterPanelSetting.findOne({ key: "default" }).lean();
    const saved = (current && current.operations) || {};
    const loginData = req.loggedInUser || {};
    const set = { updatedBy: loginData.username || "" };
    const history = [];
    Object.keys(given).forEach((key) => {
      const to = given[key] === true || given[key] === "true";
      const from = saved[key] !== false;
      set[`operations.${key}`] = to;
      if (from !== to) {
        history.push({
          operation: key, label: (OPERATIONS.find((item) => item.key === key) || {}).label || key, from, to,
          userId: `${loginData.userId || ""}`, username: loginData.username || "", userType: loginData.userType || "", ip: requestIp.getClientIp(req) || "",
        });
      }
    });
    await CenterPanelSetting.updateOne({ key: "default" }, { $set: set }, { upsert: true });
    if (history.length) await CenterPanelSettingLog.insertMany(history);
    await client.del(SETTING_CACHE).catch(() => null);
    return GetCenterPanelSetting(req, res);
  } catch (err) {
    return SendResponse(res, "error", err.message || "Something went wrong");
  }
};

module.exports = {
  GetCenterPanelLogs: wrap(S.GetCenterPanelLogs),
  GetCenterPanelSetting,
  SaveCenterPanelSetting,
  BookmakerDecision: guard("bookmakerDecision", S.BookmakerDecision),
  BetfairDecisionAutomatic: guard("betfairDecisionAutomatic", S.BetfairDecisionAutomatic),
  BetfairDecisionManual: guard("betfairDecisionManual", S.BetfairDecisionManual),
  FancyDecision: guard("fancyDecision", S.FancyDecision),
  FancyRollback: guard("fancyRollback", S.FancyRollback),
  CancelFancy: guard("cancelFancy", S.CancelFancy),
  BetsDelete: guard("betsDelete", S.BetsDelete),
  BetfairMarketDecision: guard("betfairMarketDecision", S.BetfairMarketDecision),
  BookmakerOddsAutomatic: guard("bookmakerOddsAutomatic", S.BookmakerOddsAutomatic),
  FancyAutomaticDecision: guard("fancyAutomaticDecision", S.FancyAutomaticDecision),
  eventWiseCheckupReport: guard("eventWiseCheckupReport", S.eventWiseCheckupReport),
  EventHealthReport: guard("eventHealthReport", S.EventHealthReport),
};

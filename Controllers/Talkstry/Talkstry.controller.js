const crypto = require("crypto");
const talkstryService = require("../../Services/Talkstry/Talkstry.service");
const { SendResponse } = require("../../Helpers/ResponseMapper");
const { client } = require("../../Helpers/RedisHelper");
const { sendTalkstryMessage } = require("../../Helpers/CommonHelper");

const sendError = (res, error) => {
  if (error instanceof talkstryService.TalkstryError) {
    return SendResponse(res, "error", error.message, {
      code: error.code,
      status: error.status,
      requestId: error.requestId,
      details: error.data,
    });
  }
  console.error("Talkstry controller error:", error);
  return SendResponse(res, "error", "Something went wrong");
};

const organization = async (req, res) => {
  try {
    const data = await talkstryService.getOrganization();
    // Organisation ka naam / email / id panel ko nahi bhejna — sirf connection ki jankari
    return SendResponse(res, "success", "Organization fetched", {
      connected: true,
      environment: data.environment,
    });
  } catch (error) {
    return sendError(res, error);
  }
};

const sendMessage = async (req, res) => {
  try {
    const { to, text, template, idempotencyKey } = req.body;
    const data = await talkstryService.sendMessage({
      to,
      text,
      template,
      // Panel se key na aaye to har request ek naya send maana jayega
      idempotencyKey: idempotencyKey || crypto.randomUUID(),
    });
    return SendResponse(res, "success", "Message queued", data);
  } catch (error) {
    return sendError(res, error);
  }
};

// Panel ka "send" — ek ya bulk numbers, attachment me uploadMedia se mili media id aati hai
const send = async (req, res) => {
  try {
    const { numbers, msg, title, attachment } = req.body;
    const result = await sendTalkstryMessage(numbers, msg, attachment || null, { title });
    if (result.error) return SendResponse(res, "error", result.error, result);
    return SendResponse(res, "success", `${result.sent} sent, ${result.failed} failed`, result);
  } catch (error) {
    return sendError(res, error);
  }
};

const uploadMedia = async (req, res) => {
  try {
    if (!req.file) return SendResponse(res, "error", "file is required");
    const data = await talkstryService.uploadMedia({
      buffer: req.file.buffer,
      fileName: req.file.originalname.replace(/\s+/g, "_"),
      mimeType: req.file.mimetype,
    });
    return SendResponse(res, "success", "File uploaded", data);
  } catch (error) {
    return sendError(res, error);
  }
};

const messageStatus = async (req, res) => {
  try {
    const { id } = req.body;
    if (!id) return SendResponse(res, "error", "id is required");
    const data = await talkstryService.getMessage(id);
    return SendResponse(res, "success", "Message status fetched", data);
  } catch (error) {
    return sendError(res, error);
  }
};

const sendOtp = async (req, res) => {
  try {
    const { phone, template } = req.body;
    const data = await talkstryService.sendOtp({ phone, template });
    return SendResponse(res, "success", "OTP sent", data);
  } catch (error) {
    return sendError(res, error);
  }
};

const verifyOtp = async (req, res) => {
  try {
    const { phone, code } = req.body;
    const data = await talkstryService.verifyOtp({ phone, code });
    if (!data.verified) return SendResponse(res, "error", data.message || "Invalid OTP", data);
    return SendResponse(res, "success", "OTP verified", data);
  } catch (error) {
    return sendError(res, error);
  }
};

const broadcast = async (req, res) => {
  try {
    const { text, idempotencyKey } = req.body;
    const data = await talkstryService.broadcast({
      text,
      idempotencyKey: idempotencyKey || crypto.randomUUID(),
    });
    return SendResponse(res, "success", "Broadcast queued", data);
  } catch (error) {
    return sendError(res, error);
  }
};

// TalksTry -> hum. req.body yahan raw Buffer hai (app.js me express.raw se mount hai).
// 10s ke andar 2xx dena hai warna TalksTry retry karta hai (at-least-once delivery).
const webhook = async (req, res) => {
  if (!talkstryService.verifyWebhookSignature(req.body, req.headers["talkstry-signature"])) {
    return res.status(401).json({ error: true, message: "Invalid signature" });
  }

  let event;
  try {
    event = JSON.parse(req.body.toString("utf8"));
  } catch (_) {
    return res.status(400).json({ error: true, message: "Invalid JSON" });
  }

  // Retry pe same event dobara aa sakta hai — event id se dedupe
  const eventId = req.headers["talkstry-event-id"] || event.id;
  if (eventId) {
    const isNew = await client.set(`talkstry:webhook:${eventId}`, "1", "EX", 86400, "NX").catch(() => "OK");
    if (!isNew) return res.status(200).json({ received: true, duplicate: true });
  }

  // Events: message.sent, message.delivered, message.read, message.inbound, otp.sent, otp.verified
  console.log("TalksTry webhook:", event.type, JSON.stringify(event.data || {}));

  return res.status(200).json({ received: true });
};


// ───────────── Daily report (panel > TalksTry > Report Cron; sent by talksTryCron.js) ─────────────
// Services/Talkstry/TalkstryReport.service.js builds it. POST /v1/talkstry/report/…
const reportService = require("../../Services/Talkstry/TalkstryReport.service");
const REPORT_TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

// setting + who would receive it + the last runs
const reportSetting = async (req, res) => {
  try {
    const setting = await reportService.getSetting();
    const { users, noMobile } = await reportService.receivers(setting);
    const byType = {};
    users.forEach((user) => { byType[user.userType] = (byType[user.userType] || 0) + 1; });
    return SendResponse(res, "success", "Report setting", {
      setting, sections: reportService.SECTIONS, levels: reportService.LEVELS,
      receivers: { total: users.length, byType, noMobile },
      runs: [...(setting.runs || [])].reverse(),
    });
  } catch (error) {
    return sendError(res, error);
  }
};

const reportSettingSave = async (req, res) => {
  try {
    const body = req.body || {};
    const set = {};
    if (body.enabled !== undefined) set.enabled = body.enabled === true || body.enabled === "true";
    if (body.times !== undefined) {
      const times = [...new Set((Array.isArray(body.times) ? body.times : `${body.times}`.split(/[\s,]+/)).map((t) => `${t}`.trim()).filter(Boolean))];
      const bad = times.find((t) => !REPORT_TIME.test(t));
      if (bad) return SendResponse(res, "error", `Time "${bad}" is not HH:mm (24 hour)`);
      if (times.length > 24) return SendResponse(res, "error", "At most 24 times");
      set.times = times.sort();
    }
    if (body.period !== undefined) {
      if (!["today", "yesterday", "sinceLast"].includes(body.period)) return SendResponse(res, "error", "Period must be today, yesterday or sinceLast");
      set.period = body.period;
    }
    if (body.userTypes !== undefined) {
      if (!Array.isArray(body.userTypes) || body.userTypes.some((t) => !reportService.LEVELS.includes(t))) return SendResponse(res, "error", "Unknown user type");
      set.userTypes = body.userTypes;
    }
    if (body.sections !== undefined) {
      const sections = {};
      reportService.SECTIONS.forEach((section) => { sections[section.key] = !(body.sections && body.sections[section.key] === false); });
      set.sections = sections;
    }
    if (body.topCount !== undefined) {
      const topCount = Number(body.topCount);
      if (!Number.isInteger(topCount) || topCount < 1 || topCount > 20) return SendResponse(res, "error", "Top count must be 1 to 20");
      set.topCount = topCount;
    }
    if (body.skipEmpty !== undefined) set.skipEmpty = body.skipEmpty === true || body.skipEmpty === "true";
    if (body.extraNumbers !== undefined) {
      const numbers = [...new Set((Array.isArray(body.extraNumbers) ? body.extraNumbers : `${body.extraNumbers}`.split(/[\s,;]+/)).map((n) => `${n}`.trim()).filter(Boolean))];
      const bad = numbers.find((n) => !reportService.validMobile(n));
      if (bad) return SendResponse(res, "error", `Number "${bad}" is not valid`);
      if (numbers.length > 20) return SendResponse(res, "error", "At most 20 numbers");
      set.extraNumbers = numbers;
    }
    await reportService.getSetting();
    const ReportSetting = require("../../Models/Talkstry/TalkstryReportSetting.model");
    const setting = await ReportSetting.findOneAndUpdate({ key: "default" }, { $set: set }, { new: true }).lean();
    return SendResponse(res, "success", "Report setting saved", setting);
  } catch (error) {
    return sendError(res, error);
  }
};

// the messages as they would go now (nothing is sent); body { username } = only that user's
const reportPreview = async (req, res) => {
  try {
    const setting = await reportService.getSetting();
    const { from, to } = reportService.periodRange(setting);
    let onlyUserId = null;
    if (req.body && req.body.username) {
      const UserModel = require("../../Models/User/User.model");
      const user = await UserModel.findOne({ username: `${req.body.username}`.trim(), userType: { $in: reportService.LEVELS } }, { _id: 1 }).lean();
      if (!user) return SendResponse(res, "error", "No owner / admin / master / agent with this username");
      onlyUserId = user._id;
    }
    const result = await reportService.runReport({ setting: { ...setting, skipEmpty: onlyUserId ? false : setting.skipEmpty }, from, to, send: false, onlyUserId });
    if (onlyUserId && !result.users) return SendResponse(res, "error", "This user gets no report: no valid mobile number, locked, or the level is not chosen");
    return SendResponse(res, "success", `${result.messages.length} messages`, { from, to, users: result.users, skipped: result.skipped, noMobile: result.noMobile, messages: result.messages.slice(0, 50) });
  } catch (error) {
    return sendError(res, error);
  }
};

// send the report to everyone now (the times stay as they are)
const reportSendNow = async (req, res) => {
  try {
    const setting = await reportService.getSetting();
    const { from, to } = reportService.periodRange(setting);
    const result = await reportService.runReport({ setting, from, to, by: req.loggedInUser?.username || "panel" });
    await reportService.saveRun(result);
    const { messages, ...run } = result;
    return SendResponse(res, result.failed ? "error" : "success", `Sent ${result.sent}, failed ${result.failed}, skipped ${result.skipped}`, run);
  } catch (error) {
    return sendError(res, error);
  }
};

// the report's numbers as data: body { fromDate, toDate (YYYY-MM-DD, IST), username } (no username = whole site)
const reportData = async (req, res) => {
  try {
    const body = req.body || {};
    const moment = require("moment-timezone");
    const from = body.fromDate ? moment.tz(body.fromDate, "YYYY-MM-DD", true, reportService.TZ).startOf("day") : moment().tz(reportService.TZ).startOf("day");
    const to = body.toDate ? moment.tz(body.toDate, "YYYY-MM-DD", true, reportService.TZ).endOf("day") : moment().tz(reportService.TZ);
    if (!from.isValid() || !to.isValid() || !to.isAfter(from)) return SendResponse(res, "error", "Dates must be YYYY-MM-DD, from before to");
    if (to.diff(from, "days") > 31) return SendResponse(res, "error", "At most 31 days");
    let user = null;
    if (body.username) {
      const UserModel = require("../../Models/User/User.model");
      user = await UserModel.findOne({ username: `${body.username}`.trim(), userType: { $in: reportService.LEVELS } }, { username: 1, name: 1, userType: 1 }).lean();
      if (!user) return SendResponse(res, "error", "No owner / admin / master / agent with this username");
    }
    const setting = await reportService.getSetting();
    const data = await reportService.collectData(from.toDate(), to.toDate());
    const report = reportService.userReport(data, user && user.userType !== "owner" ? user : null, setting.topCount || 5);
    if (user && user.userType === "owner") report.user = { id: String(user._id), username: user.username, name: user.name, userType: "owner" };
    return SendResponse(res, "success", "Report data", { from: from.toDate(), to: to.toDate(), ...report });
  } catch (error) {
    return sendError(res, error);
  }
};

module.exports = {
  reportSetting,
  reportSettingSave,
  reportPreview,
  reportSendNow,
  reportData,
  organization,
  sendMessage,
  send,
  uploadMedia,
  messageStatus,
  sendOtp,
  verifyOtp,
  broadcast,
  webhook,
};

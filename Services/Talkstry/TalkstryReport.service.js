// TalksTry daily report: every owner … agent with a mobile number gets the report of his own downline on TalksTry.
// Settings (times, period, who, which parts): Models/Talkstry/TalkstryReportSetting.model.js, edited from the
// operating panel (TalksTry page > Report Cron). Sent by talksTryCron.js; APIs /v1/talkstry/report/*.
//
// Where the numbers come from (all inside the period, found by _id time so the _id index is used):
//   - P/L, games, clients : statements of the clients (each settled bet / round writes the client's own P/L there),
//                           bets only; commission rows are counted apart. Site P/L = - client P/L.
//   - upline ledger       : the user's own ledger rows (ledgers, not "settle"): + = he gives that to his upline,
//                           - = he gets it (the way the ledger generators save it: -1 x the upline's part)
//   - new clients         : users (client) made in the period
//   - played              : clients with a bet placed in the period (casino, sports, fancy, matka, int. casino, games)
//   - deposit / withdraw  : "Coins deposit / withdraw" account statements of the clients + accepted online requests
const mongoose = require("mongoose");
const moment = require("moment-timezone");
const { ObjectId } = require("mongodb");
const UserModel = require("../../Models/User/User.model");
const StatementModel = require("../../Models/Statement.model");
const LedgerModel = require("../../Models/Ledger.model");
const DepositWithdrawModel = require("../../Models/BtoC/DepositWithdraw.model");
const DiamondCasinoList = require("../../Models/Casino/DiamondCasinoList.model");
const ReportSetting = require("../../Models/Talkstry/TalkstryReportSetting.model");

const TZ = "Asia/Kolkata";
const LEVELS = ["owner", "subowner", "superadmin", "admin", "subadmin", "master", "superagent", "agent"];
const LEVEL_NAMES = { owner: "Owner", subowner: "Sub Owner", superadmin: "Super Admin", admin: "Admin", subadmin: "Sub Admin", master: "Master", superagent: "Super Agent", agent: "Agent" };
// the parts of the report, in the order they are written; the panel shows them as check boxes
const SECTIONS = [
  { key: "totalPL", label: "Total profit / loss" },
  { key: "bestWorst", label: "Match / game with the most profit and the most loss" },
  { key: "topWinClients", label: "Top winning clients" },
  { key: "topLoseClients", label: "Top losing clients" },
  { key: "topWinGames", label: "Top winning games (site profit)" },
  { key: "topLoseGames", label: "Top losing games (site loss)" },
  { key: "uplineLedger", label: "Ledger with the upline (give / take)" },
  { key: "clients", label: "New clients, clients who played" },
  { key: "deposits", label: "Deposit / withdraw, new clients who deposited and who did not" },
];
const sectionOn = (setting, key) => !setting.sections || setting.sections[key] !== false;
// bet collections, for "clients who played"
const BET_COLLECTIONS = ["CasinoBetList", "oddsbetslists", "fancybetlists", "MatkaBetList", "InternationalCasinoBetList", "gamebets"];
const SPORTS_STATEMENTS = { bookmakerOdds: "Bookmaker", matchOddsOdds: "Match Odds", tossOdds: "Toss", fancyBet: "Fancy" };

const idFrom = (date) => ObjectId.createFromTime(Math.floor(new Date(date).getTime() / 1000));
const idRange = (from, to) => ({ $gte: idFrom(from), $lt: idFrom(to) });
const round = (value) => Math.round(Number(value || 0));
const money = (value) => round(value).toLocaleString("en-IN");
const signed = (value) => `${round(value) > 0 ? "+" : ""}${money(value)}`;
const str = (value) => (value === null || value === undefined ? "" : `${value}`);

// a mobile number TalksTry can take: 10 digits (+91 is added) or a full number with country code
const validMobile = (mobile) => {
  const digits = str(mobile).replace(/[^\d]/g, "");
  if (/^[6-9]\d{9}$/.test(digits)) return `+91${digits}`;
  if (/^91[6-9]\d{9}$/.test(digits)) return `+${digits}`;
  if (str(mobile).trim().startsWith("+") && /^[1-9]\d{9,14}$/.test(digits)) return `+${digits}`;
  return null;
};

// from / to of a period, IST
const periodRange = (setting, now = new Date()) => {
  const current = moment(now).tz(TZ);
  if (setting.period === "yesterday") {
    const day = current.clone().subtract(1, "day");
    return { from: day.clone().startOf("day").toDate(), to: day.clone().endOf("day").toDate() };
  }
  if (setting.period === "sinceLast" && setting.lastRunAt && current.diff(moment(setting.lastRunAt), "days") < 7) {
    return { from: new Date(setting.lastRunAt), to: current.toDate() };
  }
  return { from: current.clone().startOf("day").toDate(), to: current.toDate() };
};

const getSetting = async () => {
  let setting = await ReportSetting.findOne({ key: "default" }).lean();
  if (!setting) setting = (await ReportSetting.create({ key: "default" })).toObject();
  return setting;
};

// ── the whole period's data, once; every user's report is cut out of it ──
const collectData = async (from, to) => {
  const range = idRange(from, to);
  const db = mongoose.connection.db;

  // client statements: game P/L and commission
  const statements = await StatementModel.find(
    { _id: range, userType: "client", statementFor: { $ne: "ACCOUNT_STATEMENT" }, isDeleted: { $ne: true } },
    { userId: 1, amount: 1, statementFor: 1, eventId: 1, marketId: 1, gameType: 1, remark: 1, isComm: 1 }
  ).lean();

  // deposits / withdraws by the uplines (account statements) and accepted online requests
  const accountRows = await StatementModel.find(
    { _id: range, userType: "client", statementFor: "ACCOUNT_STATEMENT", remark: { $regex: "^Coins (deposit|withdraw)" } },
    { userId: 1, amount: 1, remark: 1 }
  ).lean();
  const onlineRows = await DepositWithdrawModel.find(
    { status: "accept", reqType: { $in: ["deposit", "withdraw"] }, updatedAt: { $gte: from, $lt: to } },
    { userId: 1, amount: 1, reqType: 1 }
  ).lean();

  // clients who placed a bet
  const played = new Set();
  for (const name of BET_COLLECTIONS) {
    try {
      const ids = await db.collection(name).distinct("userId", { _id: range });
      ids.forEach((id) => id && played.add(str(id)));
    } catch (error) { /* collection not on this site */ }
  }

  const newClients = await UserModel.find({ userType: "client", _id: range, isDeleted: { $ne: true } }, { _id: 1 }).lean();

  // the clients met above, with their uplines
  const clientIds = new Set([...statements.map((s) => str(s.userId)), ...accountRows.map((s) => str(s.userId)),
    ...onlineRows.map((s) => str(s.userId)), ...played, ...newClients.map((u) => str(u._id))].filter((id) => ObjectId.isValid(id)));
  const clientDocs = await UserModel.find(
    { _id: { $in: [...clientIds].map((id) => new ObjectId(id)) }, userType: "client" },
    { username: 1, name: 1, ...Object.fromEntries(LEVELS.map((level) => [`${level}Id`, 1])) }
  ).lean();
  const clients = new Map(clientDocs.map((doc) => [str(doc._id), doc]));

  // own ledger rows of the uplines (not cash settlements)
  const ledgerRows = await LedgerModel.aggregate([
    { $match: { _id: range, userType: { $in: LEVELS }, ledgerType: { $ne: "settle" }, isDeleted: { $in: [0, false, null] } } },
    { $group: { _id: "$userId", amount: { $sum: "$amount" } } },
  ]);
  const ledger = new Map(ledgerRows.map((row) => [str(row._id), row.amount]));

  // names of games / matches
  const casinoNames = new Map((await DiamondCasinoList.find({}, { eventId: 1, name: 1 }).lean()).map((c) => [str(c.eventId), c.name]));
  const marketIds = [...new Set(statements.filter((s) => SPORTS_STATEMENTS[s.statementFor]).map((s) => str(s.marketId)))];
  const matchNames = new Map();
  if (marketIds.length) {
    for (const name of ["oddsbetslists", "sportmarketlists"]) {
      try {
        const rows = await db.collection(name).find({ marketId: { $in: marketIds.filter((id) => !matchNames.has(id)) } }, { projection: { marketId: 1, matchName: 1 } }).toArray();
        rows.forEach((row) => row.matchName && !matchNames.has(str(row.marketId)) && matchNames.set(str(row.marketId), row.matchName));
      } catch (error) { /* not on this site */ }
    }
  }
  const gameOf = (s) => {
    if (s.statementFor === "diamondCasino") return `Casino: ${casinoNames.get(str(s.eventId)) || `Casino ${s.eventId}`}`;
    if (SPORTS_STATEMENTS[s.statementFor]) {
      const fromRemark = (str(s.remark).match(/^\((.+?)\)\s/) || [])[1];
      return `Match: ${matchNames.get(str(s.marketId)) || fromRemark || `Market ${s.marketId}`}`;
    }
    if (s.statementFor === "matka") return `Matka: ${str(s.remark).replace(/^matka For/i, "").trim() || "Matka"}`;
    if (s.statementFor === "internationalCasino") return `Int. Casino: ${s.gameType || "Casino"}`;
    if (s.statementFor === "gameBet") return `Game: ${s.gameType || "Game"}`;
    return s.statementFor;
  };
  const isComm = (s) => s.isComm === true || /Comm$/.test(str(s.statementFor)) || / Comm /i.test(str(s.remark));
  const rows = statements.map((s) => ({ userId: str(s.userId), amount: Number(s.amount) || 0, comm: isComm(s), game: isComm(s) ? null : gameOf(s) }));

  return {
    from, to, rows, clients, played, ledger,
    newClients: newClients.map((u) => str(u._id)),
    money: [
      ...accountRows.map((s) => ({ userId: str(s.userId), type: /^Coins deposit/.test(s.remark) ? "deposit" : "withdraw", amount: Math.abs(Number(s.amount) || 0) })),
      ...onlineRows.map((s) => ({ userId: str(s.userId), type: s.reqType, amount: Math.abs(Number(s.amount) || 0) })),
    ],
  };
};

// ── one user's report (owner or below), from the collected data ──
const userReport = (data, user, topCount = 5) => {
  const level = user ? user.userType : "owner";
  const mine = (clientId) => {
    if (!user) return true;
    const client = data.clients.get(clientId);
    return Boolean(client && str(client[`${level}Id`]) === str(user._id));
  };

  const byClient = new Map();
  const byGame = new Map();
  let clientPL = 0;
  let commission = 0;
  for (const row of data.rows) {
    if (!mine(row.userId)) continue;
    if (row.comm) { commission += row.amount; continue; }
    clientPL += row.amount;
    byClient.set(row.userId, (byClient.get(row.userId) || 0) + row.amount);
    byGame.set(row.game, (byGame.get(row.game) || 0) + row.amount);
  }
  const clientName = (id) => { const c = data.clients.get(id); return c ? `${c.username}${c.name ? ` (${c.name})` : ""}` : id; };
  const clientList = [...byClient.entries()].map(([id, amount]) => ({ client: clientName(id), amount: round(amount) }));
  // games from the site's side: + = site profit
  const gameList = [...byGame.entries()].map(([game, amount]) => ({ game, sitePL: round(-amount) }));

  const newClients = data.newClients.filter(mine);
  const played = [...data.played].filter(mine);
  const deposited = new Set();
  let depositAmount = 0;
  let withdrawAmount = 0;
  for (const row of data.money) {
    if (!mine(row.userId)) continue;
    if (row.type === "deposit") { deposited.add(row.userId); depositAmount += row.amount; } else withdrawAmount += row.amount;
  }
  const newDeposited = newClients.filter((id) => deposited.has(id)).length;

  return {
    user: user ? { id: str(user._id), username: user.username, name: user.name, userType: level } : { userType: "owner", username: "Site" },
    sitePL: round(-clientPL),
    commission: round(commission),
    bestGame: gameList.length ? gameList.reduce((a, b) => (b.sitePL > a.sitePL ? b : a)) : null,
    worstGame: gameList.length ? gameList.reduce((a, b) => (b.sitePL < a.sitePL ? b : a)) : null,
    topWinClients: clientList.filter((c) => c.amount > 0).sort((a, b) => b.amount - a.amount).slice(0, topCount),
    topLoseClients: clientList.filter((c) => c.amount < 0).sort((a, b) => a.amount - b.amount).slice(0, topCount),
    topWinGames: gameList.filter((g) => g.sitePL > 0).sort((a, b) => b.sitePL - a.sitePL).slice(0, topCount),
    topLoseGames: gameList.filter((g) => g.sitePL < 0).sort((a, b) => a.sitePL - b.sitePL).slice(0, topCount),
    uplineLedger: user && level !== "owner" ? round(data.ledger.get(str(user._id)) || 0) : null,
    newClients: newClients.length,
    played: played.length,
    deposited: deposited.size,
    depositAmount: round(depositAmount),
    withdrawAmount: round(withdrawAmount),
    newDeposited,
    newNotDeposited: newClients.length - newDeposited,
    empty: byClient.size === 0 && newClients.length === 0 && played.length === 0 && deposited.size === 0,
  };
};

// the message text
const reportText = (report, setting, from, to) => {
  const when = `${moment(from).tz(TZ).format("DD-MM-YYYY HH:mm")} to ${moment(to).tz(TZ).format(moment(from).tz(TZ).isSame(moment(to).tz(TZ), "day") ? "HH:mm" : "DD-MM-YYYY HH:mm")}`;
  const who = report.user.username === "Site" ? "Whole site" : `${report.user.username}${report.user.name ? ` (${report.user.name})` : ""} - ${LEVEL_NAMES[report.user.userType] || report.user.userType}`;
  const lines = [`Daily Report: ${when}`, who];
  const list = (title, items, show) => {
    lines.push("", title);
    if (!items.length) lines.push("-");
    items.forEach((item, index) => lines.push(`${index + 1}. ${show(item)}`));
  };
  if (sectionOn(setting, "totalPL")) {
    lines.push("", `Total P/L: ${signed(report.sitePL)} (${report.sitePL >= 0 ? "profit" : "loss"})`);
    if (report.commission) lines.push(`Client commission: ${money(report.commission)}`);
  }
  if (sectionOn(setting, "bestWorst")) {
    lines.push("", `Most profit: ${report.bestGame && report.bestGame.sitePL > 0 ? `${report.bestGame.game} ${signed(report.bestGame.sitePL)}` : "-"}`);
    lines.push(`Most loss: ${report.worstGame && report.worstGame.sitePL < 0 ? `${report.worstGame.game} ${signed(report.worstGame.sitePL)}` : "-"}`);
  }
  if (sectionOn(setting, "topWinClients")) list(`Top ${setting.topCount || 5} winning clients`, report.topWinClients, (c) => `${c.client} ${signed(c.amount)}`);
  if (sectionOn(setting, "topLoseClients")) list(`Top ${setting.topCount || 5} losing clients`, report.topLoseClients, (c) => `${c.client} ${signed(c.amount)}`);
  if (sectionOn(setting, "topWinGames")) list(`Top ${setting.topCount || 5} winning games`, report.topWinGames, (g) => `${g.game} ${signed(g.sitePL)}`);
  if (sectionOn(setting, "topLoseGames")) list(`Top ${setting.topCount || 5} losing games`, report.topLoseGames, (g) => `${g.game} ${signed(g.sitePL)}`);
  if (sectionOn(setting, "uplineLedger") && report.uplineLedger !== null) {
    lines.push("", report.uplineLedger > 0 ? `Upline ledger: ${money(report.uplineLedger)} to give` : report.uplineLedger < 0 ? `Upline ledger: ${money(-report.uplineLedger)} to take` : "Upline ledger: 0");
  }
  if (sectionOn(setting, "clients")) lines.push("", `New clients: ${report.newClients}`, `Clients who played: ${report.played}`);
  if (sectionOn(setting, "deposits")) {
    lines.push("", `Clients who deposited: ${report.deposited} (${money(report.depositAmount)})`, `Withdraw: ${money(report.withdrawAmount)}`,
      `New clients deposited: ${report.newDeposited}`, `New clients not deposited: ${report.newNotDeposited}`);
  }
  return lines.join("\n");
};

// the users who get a report: chosen levels, active, not deleted, with a valid mobile number
const receivers = async (setting) => {
  const levels = (setting.userTypes || []).filter((level) => LEVELS.includes(level));
  const users = await UserModel.find({ userType: { $in: levels }, status: 1, isDeleted: { $ne: true } }, { username: 1, name: 1, userType: 1, mobile: 1 }).lean();
  const withMobile = [];
  let noMobile = 0;
  for (const user of users) {
    const number = validMobile(user.mobile);
    if (number) withMobile.push({ ...user, number }); else noMobile += 1;
  }
  return { users: withMobile, noMobile };
};

// build every report and send it (send = false: only build, for the panel's preview / test)
const runReport = async ({ setting, from, to, send = true, slot = "", by = "cron", onlyUserId = null }) => {
  const { sendTalkstryMessage } = require("../../Helpers/CommonHelper");
  const data = await collectData(from, to);
  const { users, noMobile } = await receivers(setting);
  const list = onlyUserId ? users.filter((user) => str(user._id) === str(onlyUserId)) : users;
  const result = { at: new Date(), slot, by, from, to, users: list.length, sent: 0, failed: 0, skipped: 0, noMobile, errors: [], messages: [] };

  const jobs = list.map((user) => ({ user, number: user.number, report: userReport(data, user, setting.topCount || 5) }));
  // the extra numbers get the whole-site report
  if (!onlyUserId) {
    const site = userReport(data, null, setting.topCount || 5);
    (setting.extraNumbers || []).map(validMobile).filter(Boolean).forEach((number) => jobs.push({ user: null, number, report: site }));
  }

  for (const job of jobs) {
    if (setting.skipEmpty && job.report.empty) { result.skipped += 1; continue; }
    const text = reportText(job.report, setting, from, to);
    if (!send) { result.messages.push({ username: job.report.user.username, number: job.number.replace(/\d(?=\d{3})/g, "x"), text }); continue; }
    const answer = await sendTalkstryMessage(job.number, text, null, {
      title: "Daily Report",
      eventKey: `report-${slot || moment(to).tz(TZ).format("YYYYMMDDHHmm")}-${job.user ? str(job.user._id) : "site"}`,
    });
    if (answer.sent) result.sent += 1;
    else {
      result.failed += 1;
      if (result.errors.length < 10) result.errors.push(`${job.report.user.username}: ${answer.error || (answer.results[0] && answer.results[0].error) || "not sent"}`);
    }
  }
  return result;
};

// keep the last 20 runs on the setting
const saveRun = async (result) => {
  const { messages, ...run } = result;
  await ReportSetting.updateOne({ key: "default" }, { $set: { lastRunAt: result.to }, $push: { runs: { $each: [run], $slice: -20 } } });
};

// talksTryCron.js, every minute: send when now (IST) is one of the times and that slot is not sent yet
const runDue = async (now = new Date()) => {
  const setting = await getSetting();
  if (!setting.enabled) return null;
  const current = moment(now).tz(TZ);
  if (!(setting.times || []).includes(current.format("HH:mm"))) return null;
  const slot = current.format("YYYY-MM-DD HH:mm");
  // claim the slot: only one cron process gets it
  const claimed = await ReportSetting.findOneAndUpdate({ key: "default", lastSlot: { $ne: slot } }, { $set: { lastSlot: slot } }, { new: true }).lean();
  if (!claimed) return null;
  const { from, to } = periodRange(claimed, now);
  const result = await runReport({ setting: claimed, from, to, slot });
  await saveRun(result);
  return result;
};

module.exports = { LEVELS, SECTIONS, TZ, getSetting, periodRange, collectData, userReport, reportText, receivers, runReport, saveRun, runDue, validMobile };

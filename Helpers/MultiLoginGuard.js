// Multi Login guard — what a multi login may open (used by Middlewares/VerifyToken.js on every request with a
// multi login token, and by Services/Reports/multiLogin.service.js for the privilege list).
//
// A multi login's token is its parent's token plus multiLoginId, so without this check it could call every API the
// parent can. This file is a WHITELIST: an API that no privilege below names is refused for a multi login.
// The API lists come from what each diamondAdmin page calls (src/redux/_services/_services.js and the pages).
//
// Paths are written without "/v1": "user/userUpdate" = POST/PATCH /v1/user/userUpdate.
const MultiLoginModel = require("../Models/Diamond/MultiLogin.model");
const { client } = require("./RedisHelper");

// The 26 privileges of the page, in the reference site's order: key -> label shown on the page
const PRIVILEGES = [
  { key: "dashboard", label: "DashBoard" },
  { key: "marketAnalysis", label: "Market Analysis" },
  { key: "userList", label: "User List" },
  { key: "insertUser", label: "Insert User" },
  { key: "accountStatement", label: "Account Statement" },
  { key: "partyWinLoss", label: "Party Win Loss" },
  { key: "currentBets", label: "Current Bets" },
  { key: "generalLock", label: "General Lock" },
  { key: "casinoResult", label: "Casino Result" },
  { key: "liveCasinoResult", label: "Live Casino Result" },
  { key: "ourCasino", label: "Our Casino" },
  { key: "events", label: "Events" },
  { key: "marketSearchAnalysis", label: "Market Search Analysis" },
  { key: "loginUserCreation", label: "Login User creation" },
  { key: "withdraw", label: "Withdraw" },
  { key: "deposit", label: "Deposit" },
  { key: "creditReference", label: "Credit Reference" },
  { key: "userInfo", label: "User Info" },
  { key: "userPasswordChange", label: "User Password Change" },
  { key: "userLock", label: "User Lock" },
  { key: "betLock", label: "Bet Lock" },
  { key: "activeUser", label: "active user" },
  { key: "agentAssign", label: "Agent Assign" },
  { key: "userRegisterReport", label: "User Register Report" },
  { key: "totalProfitLoss", label: "Total Profitloss" },
  { key: "userWinLoss", label: "User Winloss" },
];
const PRIVILEGE_KEYS = PRIVILEGES.map((item) => item.key);
const PRIVILEGE_LABELS = Object.fromEntries(PRIVILEGES.map((item) => [item.key, item.label]));

// Open for every multi login: the header (client search, user details, sport list) and its own login tools
const COMMON_APIS = [
  "user/userSearch",
  "user/userDetails",
  "sports/matchList",
  "diamond/multiLogin/me",
  "diamond/multiLogin/authSetup",
  "diamond/multiLogin/authVerify",
];

// privilege -> the APIs its page(s) call (read-only reports and lists, or actions that have no shared API)
const PRIVILEGE_APIS = {
  dashboard: ["diamond/userListNew", "user/userAccountDetails"],
  marketAnalysis: ["halkabhari/inplayOddsPositionHalkaBhari"],
  userList: ["diamond/userListNew", "user/userAccountDetails"],
  insertUser: ["user/create", "user/domainList", "diamond/userListNew"],
  accountStatement: ["diamond/accountStatementReport", "bpexch/bpexchAccountStatement", "casino/diamondBetsList", "sports/betsList"],
  partyWinLoss: ["crick365/agentProfitLossCrick", "diamond/gameReportList", "diamond/gameReport"],
  currentBets: ["diamond/currentBets", "sports/betsList"],
  casinoResult: ["casino/roundWiseResult", "casino/resultByRoundWise"],
  liveCasinoResult: ["casino/roundWiseResult", "casino/resultByRoundWise"],
  ourCasino: ["casino/getDiamondCasinoByEventId", "casino/diamondBetsList", "casino/resultByRoundWise"],
  events: ["sports/sportByMarketId", "sports/clientListByMarketId", "sports/userPositionByMarketId", "sports/betsList", "reports/getOddsPositionForAllexch"],
  marketSearchAnalysis: ["halkabhari/inplayOddsPositionHalkaBhari", "sports/sportByMarketId", "sports/userPositionByMarketId"],
  loginUserCreation: ["diamond/multiLogin/create", "diamond/multiLogin/list", "diamond/multiLogin/update", "diamond/multiLogin/changeStatus", "diamond/multiLogin/changePassword", "diamond/multiLogin/authReset"],
  userInfo: ["user/userAccountDetails"],
  betLock: ["user/updateBulkStatus"], // bet lock of many clients at once (match page)
  activeUser: ["diamond/userListNew"],
  agentAssign: ["reports/assignAgentList", "reports/userRegisterDetail"],
  userRegisterReport: ["diamond/userRegisterDetail", "reports/userRegisterDetail"],
  totalProfitLoss: ["diamond/totalProfitLoss", "crick365/agentProfitLossCrick"],
  userWinLoss: ["crick365/agentProfitLossCrick"],
};

// user/userUpdate does many jobs (credit, password, locks, commission …): which body fields each privilege may send.
// userId / transactionPassword may always be sent. A field no privilege of this login allows -> refused.
const USER_UPDATE_FIELDS = {
  creditReference: ["creditRefrence"],
  userPasswordChange: ["password"],
  userLock: ["status"],
  betLock: ["betStatus"],
  generalLock: ["status", "betStatus"],
  userInfo: ["name", "mobile", "exposureLimit", "userMatchCommission", "userSessionCommission", "userCasinoCommission", "commissionType", "matchStatus", "casinoStatus"],
};
const USER_UPDATE_ALWAYS = ["userId", "transactionPassword"];

const sessionKey = (multiLoginId) => `multiLogin:session:${multiLoginId}`;

// the multi login's current state, from Redis (60 s) or the database; null when it does not exist / is deleted
const loadSession = async (multiLoginId) => {
  if (!multiLoginId || !/^[a-f0-9]{24}$/i.test(`${multiLoginId}`)) return null;
  const cached = await client.get(sessionKey(multiLoginId)).catch(() => null);
  if (cached) {
    try { return JSON.parse(cached); } catch (_) { /* read again below */ }
  }
  const login = await MultiLoginModel.findOne({ _id: multiLoginId, isDeleted: false }, { status: 1, authenticateToken: 1, privileges: 1, parentId: 1 }).lean();
  if (!login) return null;
  const session = { status: login.status, authToken: login.authenticateToken, privileges: login.privileges || {}, parentId: `${login.parentId}` };
  await client.set(sessionKey(multiLoginId), JSON.stringify(session), "EX", 60).catch(() => {});
  return session;
};

// called after every change of a multi login (privileges, lock, password, new login) so the next request reads it fresh
const forgetSession = async (multiLoginId) => {
  await client.del(sessionKey(multiLoginId)).catch(() => {});
};

// "/v1/user" + "/userUpdate" -> "user/userUpdate"
const apiNameOf = (req) => `${req.baseUrl || ""}${(req.route && req.route.path) || ""}`.replace(/^\/v1\//, "").replace(/^\//, "");

// Is this request allowed for this multi login? -> null (yes) or { status: "Unauthorized" | "error", message }
// Called from Middlewares/VerifyToken.js only when the token has multiLoginId.
const checkRequest = async (decodedToken, req) => {
  const session = await loadSession(decodedToken.multiLoginId);
  // gone, locked, logged in again somewhere else, password changed, or not this parent's login: the token is dead
  if (!session || Number(session.status) !== 1 || !session.authToken || session.authToken !== decodedToken.authToken || session.parentId !== `${decodedToken.userId}`) {
    return { status: "Unauthorized", message: "Your session has ended. Please login again." };
  }
  const has = (key) => session.privileges && session.privileges[key] === true;
  const api = apiNameOf(req);
  const body = req.body || {};

  if (COMMON_APIS.includes(api)) return null;
  if (PRIVILEGE_KEYS.some((key) => has(key) && (PRIVILEGE_APIS[key] || []).includes(api))) return null;

  // deposit (+coins) and withdraw (-coins) share user/updateCoins
  if (api === "user/updateCoins") {
    const coins = Number(body.coins);
    if (coins > 0 && has("deposit")) return null;
    if (coins < 0 && has("withdraw")) return null;
    return { status: "error", message: `You do not have permission for ${coins < 0 ? "Withdraw" : "Deposit"}` };
  }

  // user/userUpdate: every field sent must be allowed by one of this login's privileges
  if (api === "user/userUpdate") {
    const allowed = new Set(USER_UPDATE_ALWAYS);
    Object.entries(USER_UPDATE_FIELDS).forEach(([key, fields]) => { if (has(key)) fields.forEach((field) => allowed.add(field)); });
    const notAllowed = Object.keys(body).filter((field) => !allowed.has(field));
    if (notAllowed.length === 0 && Object.keys(body).some((field) => !USER_UPDATE_ALWAYS.includes(field))) return null;
    return { status: "error", message: "You do not have permission for this change" };
  }

  // anything else (the parent's own password, Secure Auth, settings …) is not for a multi login
  return { status: "error", message: "You do not have permission for this page" };
};

module.exports = { PRIVILEGES, PRIVILEGE_KEYS, PRIVILEGE_LABELS, checkRequest, forgetSession, apiNameOf };

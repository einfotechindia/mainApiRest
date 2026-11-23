// Manual casino result — for rounds the provider never declared.
//
// The bets of a round are settled by the SAME code as a provider result (selectionResult -> betsResultOfClient):
// this service only supplies the result object the provider would have sent, after showing exactly what it will do.
//
//   pendingRounds   rounds that still have undeclared bets
//   roundDetail     the bets of one round + the result form (fields and real examples of that casino)
//   providerRetry   ask the provider once more for that round
//   preview         dry run: what every bet would get with this result (nothing is saved)
//   declare         save the result on the bets, settle them, write the audit log
//   history         the audit log
//
// Safety: a round that is still in the live feed is refused; declare needs the preview's hash (so what is settled is
// exactly what was shown), the manual result password, and takes a lock per round.
const crypto = require("crypto");
const axios = require("axios");
const { ObjectId } = require("mongodb");
const moment = require("moment-timezone");
const { client } = require("../../Helpers/RedisHelper");
const { returnResponse } = require("../../Helpers/ResponseMapper");
const casinoBetModel = require("../../Models/BetsList/CasinoBetsList.model");
const diamondCasinoList = require("../../Models/Casino/DiamondCasinoList.model");
const CasinoManualResultModel = require("../../Models/Casino/CasinoManualResult.model");
const casinoRules = require("./casinoRules");
const cardForms = require("./manualResult/cardForms");

// required lazily: the result controller is large and requires many modules itself
const resultController = () => require("../../Controllers/diamondCasino/diamondResult.Controller");

// a round younger than this (last bet) cannot be declared by hand: the provider normally answers within a minute or two
const MIN_ROUND_AGE_MS = 2 * 60 * 1000;
// result fields the server fills itself (never typed by the operator)
const IDENTITY_FIELDS = ["mid", "rid", "mtime", "gtype", "ename", "etype", "cname", "gmid", "manual", "manualVoid", "manualBy", "manualAt"];
const MAX_FIELD_LENGTH = 600;
const UNDECLARED = { isDeclare: { $in: [0, false] }, isDeleted: { $in: [0, false] } };

const round2 = (value) => Math.round(Number(value) * 100) / 100;
const lockKey = (roundId) => `casinoManualResult__${roundId}`;

// ───────── helpers ─────────

const casinoOf = async (eventId) => diamondCasinoList.findOne({ eventId: Number(eventId) }).lean();

const undeclaredBets = (roundId) => casinoBetModel.find({ roundId: String(roundId), ...UNDECLARED }).sort({ createdAt: 1, _id: 1 }).lean();

// the last real (provider) results stored for a casino: the examples the operator copies from
const realResults = async (casinoType, limit = 5) => {
  const rows = await casinoBetModel.aggregate([
    { $match: { casinoType: casinoType, isDeclare: { $in: [1, true] }, "resultDetails.manual": { $ne: true }, resultDetails: { $exists: true, $ne: null } } },
    { $sort: { _id: -1 } },
    { $limit: 400 },
    { $group: { _id: "$roundId", resultDetails: { $first: "$resultDetails" }, showResult: { $first: "$showResult" }, createdAt: { $first: "$createdAt" } } },
    { $sort: { createdAt: -1 } },
    { $limit: limit },
  ]);
  return rows.filter((row) => row.resultDetails && typeof row.resultDetails == "object" && Object.keys(row.resultDetails).length > 0);
};

// the result object of a rule file's own test cases, when the DB has no real result of that casino yet
const ruleExamples = (casinoType) => {
  const rule = casinoRules.get(casinoType);
  if (!rule || !Array.isArray(rule.cases)) return [];
  const seen = new Set();
  const list = [];
  for (const testCase of rule.cases) {
    const details = testCase && testCase.bet ? testCase.bet.resultDetails : null;
    if (!details || typeof details != "object") continue;
    const key = JSON.stringify(details);
    if (seen.has(key)) continue;
    seen.add(key);
    list.push({ _id: "example", resultDetails: details, showResult: testCase.name || "", createdAt: 0, fromRule: true });
    if (list.length >= 5) break;
  }
  return list;
};

// which fields the operator fills for this casino, taken from what the provider really sends for it
const formOf = async (casinoType) => {
  let examples = await realResults(casinoType);
  let source = "provider";
  if (examples.length == 0) {
    examples = ruleExamples(casinoType);
    source = examples.length ? "rule" : "none";
  }
  const template = examples[0] ? examples[0].resultDetails : {};
  const names = [];
  for (const example of examples) {
    for (const key of Object.keys(example.resultDetails)) {
      if (!IDENTITY_FIELDS.includes(key) && !names.includes(key)) names.push(key);
    }
  }
  if (!names.includes("win")) names.unshift("win");
  const fields = names.map((name) => ({
    name,
    example: template[name] === undefined || template[name] === null ? "" : String(template[name]),
    required: name == "win",
  }));
  const fixed = {};
  for (const key of ["gtype", "ename", "etype", "cname"]) {
    if (template[key] !== undefined) fixed[key] = template[key];
  }
  const rule = casinoRules.get(casinoType);
  return {
    source, // provider = real results of this casino, rule = examples of the rule file, none = nothing known
    fields,
    fixed,
    hasRule: !!rule,
    notes: rule && Array.isArray(rule.notes) ? rule.notes : [],
    examples: examples.map((example) => ({
      roundId: example._id,
      showResult: example.showResult,
      fields: fields.reduce((all, field) => ({ ...all, [field.name]: example.resultDetails[field.name] === undefined || example.resultDetails[field.name] === null ? "" : String(example.resultDetails[field.name]) }), {}),
    })),
  };
};

// operator input -> the result object saved on the bets (same shape as a provider result)
const buildResultDetails = (form, input, roundId, user) => {
  const details = { ...form.fixed };
  for (const field of form.fields) {
    const raw = input ? input[field.name] : undefined;
    if (raw === undefined || raw === null) continue;
    const value = String(raw).trim();
    if (value.length > MAX_FIELD_LENGTH) throw new Error(`${field.name} is too long`);
    if (value !== "") details[field.name] = value;
  }
  if (details.win === undefined || details.win === "") throw new Error("win is required");
  details.mid = String(roundId);
  details.mtime = moment().format("M/D/YYYY h:mm:ss A");
  details.manual = true;
  details.manualBy = user.username || user.name || String(user.userId || "");
  details.manualAt = Date.now();
  return details;
};

// cards-only input -> the result object: the cards (and winner / number where the form has one), nothing else.
// manualCards makes selectionResult settle these bets with the rule file's own calculation from the cards.
const buildCardDetails = (form, casinoType, input, roundId, user) => {
  const picked = cardForms.build(casinoType, input);
  if (picked.builtForOlderCode) {
    // older-code casino: the cards were turned into the provider's own fields; the older code settles them as usual
    delete picked.builtForOlderCode;
    return {
      ...form.fixed,
      ...picked,
      mid: String(roundId),
      mtime: moment().format("M/D/YYYY h:mm:ss A"),
      manual: true,
      manualBuilt: true,
      manualBy: user.username || user.name || String(user.userId || ""),
      manualAt: Date.now(),
    };
  }
  return {
    ...form.fixed,
    ...picked,
    win: picked.win === undefined ? "0" : picked.win,
    mid: String(roundId),
    mtime: moment().format("M/D/YYYY h:mm:ss A"),
    manual: true,
    manualCards: true,
    manualBy: user.username || user.name || String(user.userId || ""),
    manualAt: Date.now(),
  };
};

const voidDetails = (roundId, user) => ({
  mid: String(roundId),
  win: "void",
  manual: true,
  manualVoid: true,
  manualBy: user.username || user.name || String(user.userId || ""),
  manualAt: Date.now(),
});

// is the round still running? (its id is anywhere in the casino's live feed)
const isRoundLive = async (casino, roundId) => {
  if (!casino || !casino.cacheURL || casino.isVirtual) return false;
  try {
    const response = await axios.get(casino.cacheURL, { timeout: 6000 });
    const feed = response.data && response.data.data ? response.data.data.data : null;
    if (!feed) return false;
    // "feed" is the running round only (the list of past results sits beside it, not inside)
    return JSON.stringify(feed).includes(String(roundId));
  } catch (error) {
    return false; // feed down: the age check still applies
  }
};

// the round, its casino and its undeclared bets, or an error text
const loadRound = async (roundId) => {
  const bets = await undeclaredBets(roundId);
  if (bets.length == 0) return { error: "No undeclared bet found for this round" };
  const casinoTypes = [...new Set(bets.map((bet) => bet.casinoType))];
  const eventIds = [...new Set(bets.map((bet) => Number(bet.eventId)))];
  if (casinoTypes.length != 1 || eventIds.length != 1) return { error: "This round id belongs to more than one casino" };
  if (bets.some((bet) => bet.isVirtual || bet.isBetfairCasino)) return { error: "Virtual / Betfair casino rounds are not declared from here" };
  const casino = await casinoOf(eventIds[0]);
  if (!casino) return { error: "casino Not Found" };
  return { bets, casino, casinoType: casinoTypes[0], eventId: eventIds[0] };
};

const tooYoung = (bets) => Date.now() - Math.max(...bets.map((bet) => Number(bet.createdAt) || 0)) < MIN_ROUND_AGE_MS;

const betRow = (bet) => ({
  betId: bet._id,
  username: bet.userInfo && bet.userInfo.username ? bet.userInfo.username : "",
  playerName: bet.playerName,
  betFor: bet.betFor,
  sid: bet.sid,
  betType: bet.betType == "K" ? "Lay" : "Back",
  odds: bet.odds,
  amount: bet.amount,
  profit: bet.profit,
  loss: bet.loss,
  createdAt: bet.createdAt,
});

// dry run of the settlement: nothing is saved
const settleDryRun = async (bets, casinoType, resultDetails) => {
  const { selectionResult, showResultConvert } = resultController();
  const isVoid = resultDetails.manualVoid === true;
  const isCards = resultDetails.manualCards === true;
  let showResult = "Cancelled (stake back)";
  if (isCards) {
    const form = cardForms.get(casinoType);
    const cardsText = cardForms.display(casinoType, resultDetails[form.field]);
    const winner = form.win && resultDetails.win !== "0" || (form.win && form.win.required) ? (form.win.options.find(([value]) => value === String(resultDetails.win)) || [])[1] : "";
    showResult = [winner, cardsText].filter((part) => part).join(" | ");
  } else if (!isVoid) {
    showResult = await showResultConvert({ ...resultDetails });
    showResult = showResult === undefined || showResult === null ? "" : String(showResult);
  }
  const rule = casinoRules.get(casinoType);
  const warnings = []; // must be confirmed before declaring
  const info = []; // shown only
  const rows = [];
  for (const bet of bets) {
    const copy = { ...bet, resultDetails: { ...resultDetails }, result: resultDetails.win, showResult };
    let amount = await selectionResult(copy);
    amount = Number(amount);
    if (Number.isNaN(amount)) amount = 0;
    const row = { ...betRow(bet), profitLoss: round2(amount), check: "" };
    if (isCards) {
      // the amount above already is the calculation from the cards; undefined = the cards cannot decide this bet
      let decided;
      try { decided = rule && typeof rule.expect == "function" ? rule.expect({ ...bet }, { ...resultDetails }) : undefined; } catch (error) { decided = undefined; }
      row.check = decided === undefined || decided === null || Number.isNaN(Number(decided)) ? "undecided" : "cards";
    } else if (!isVoid) {
      // independent check from the cards, where the rule file has one
      if (rule && typeof rule.expect == "function") {
        let expected;
        try { expected = rule.expect({ ...bet }, { ...resultDetails }); } catch (error) { expected = undefined; }
        if (expected !== undefined && expected !== null && !Number.isNaN(Number(expected))) {
          if (round2(expected) == round2(amount)) row.check = "ok";
          else {
            row.check = "mismatch";
            row.expected = round2(expected);
          }
        }
      }
    }
    rows.push(row);
  }
  if (isCards) {
    const undecided = rows.filter((row) => row.check == "undecided").length;
    if (undecided > 0) {
      warnings.push(`${undecided} bet(s) cannot be decided from these cards alone (for example equal ranks that the provider separates by suit). Pick the winner if the form has one, or use the full form.`);
    }
    info.push("Cards only: every bet is settled by this casino's own calculation from the cards.");
  } else if (!isVoid) {
    if (rows.every((row) => row.profitLoss == 0)) {
      warnings.push("Every bet gets its stake back with this result: the result was not understood (check the spelling of every field against the examples).");
    }
    const mismatches = rows.filter((row) => row.check == "mismatch").length;
    if (mismatches > 0) {
      warnings.push(`${mismatches} bet(s) settle differently from what the cards alone say: the result text and the cards do not agree.`);
    }
    if (!showResult) warnings.push("The result has no display text.");
    if (resultDetails.manualBuilt === true) info.push("Cards only: the result text was built from the picked cards and the bets are settled by this casino's usual code.");
    else if (!rule) info.push("This casino is settled by the older code: there is no independent card check, read the preview carefully.");
    else if (rows.every((row) => row.check == "")) info.push("The cards could not be checked independently for these bets, read the preview carefully.");
  }
  const totalStake = round2(rows.reduce((sum, row) => sum + Number(row.amount || 0), 0));
  const clientProfitLoss = round2(rows.reduce((sum, row) => sum + row.profitLoss, 0));
  // what is declared must be exactly what was previewed
  const previewHash = crypto
    .createHash("sha256")
    .update(JSON.stringify({ result: { ...resultDetails, mtime: undefined, manualAt: undefined }, bets: rows.map((row) => [String(row.betId), row.profitLoss]) }))
    .digest("hex");
  return {
    showResult,
    rows,
    warnings,
    info,
    // cards-only results with an undecided bet can never be declared (not even with the warnings accepted)
    blocked: isCards && rows.some((row) => row.check == "undecided"),
    previewHash,
    summary: {
      betsCount: rows.length,
      totalStake,
      clientProfitLoss,
      won: rows.filter((row) => row.profitLoss > 0).length,
      lost: rows.filter((row) => row.profitLoss < 0).length,
      returned: rows.filter((row) => row.profitLoss == 0).length,
    },
  };
};

const buildFromBody = async (bodyData, round, user) => {
  if (bodyData.void === true) return voidDetails(bodyData.roundId, user);
  const form = await formOf(round.casinoType);
  if (!form.fixed.gtype) form.fixed.gtype = round.casinoType;
  if (bodyData.cards) return buildCardDetails(form, round.casinoType, bodyData.cards, bodyData.roundId, user);
  return buildResultDetails(form, bodyData.result || {}, bodyData.roundId, user);
};

// ───────── API ─────────

const pendingRounds = async (bodyData) => {
  const match = { ...UNDECLARED };
  if (bodyData.eventId) match.eventId = Number(bodyData.eventId);
  if (bodyData.roundId) match.roundId = String(bodyData.roundId).trim();
  const from = bodyData.fromDate ? moment(bodyData.fromDate).startOf("day").valueOf() : moment().subtract(2, "day").startOf("day").valueOf();
  const to = bodyData.toDate ? moment(bodyData.toDate).endOf("day").valueOf() : moment().endOf("day").valueOf();
  if (!bodyData.roundId) match.createdAt = { $gte: from, $lte: to };

  const rounds = await casinoBetModel.aggregate([
    { $match: match },
    {
      $group: {
        _id: "$roundId",
        eventId: { $first: "$eventId" },
        casinoType: { $first: "$casinoType" },
        firstBetAt: { $min: "$createdAt" },
        lastBetAt: { $max: "$createdAt" },
        betsCount: { $sum: 1 },
        totalStake: { $sum: "$amount" },
        users: { $addToSet: "$clientId" },
        selections: { $addToSet: "$playerName" },
        partially: { $max: "$isPartiallyDeclare" },
        isVirtual: { $max: "$isVirtual" },
      },
    },
    { $sort: { lastBetAt: -1 } },
    { $limit: 500 },
  ]);
  const casinos = await diamondCasinoList.find({}, { eventId: 1, name: 1, shortName: 1 }).lean();
  const nameOf = casinos.reduce((all, casino) => ({ ...all, [casino.eventId]: casino.name }), {});
  const now = Date.now();
  return returnResponse("success", "data fetched", rounds.map((round) => ({
    roundId: round._id,
    eventId: round.eventId,
    casinoType: round.casinoType,
    casinoName: nameOf[round.eventId] || round.casinoType,
    firstBetAt: round.firstBetAt,
    lastBetAt: round.lastBetAt,
    ageMinutes: Math.floor((now - Number(round.lastBetAt || now)) / 60000),
    betsCount: round.betsCount,
    usersCount: round.users.length,
    totalStake: round2(round.totalStake),
    selections: round.selections.slice(0, 12),
    // result is saved on the bets but they are not settled yet (settlement job pending)
    waitingSettlement: Number(round.partially) == 1,
    canDeclare: !round.isVirtual && now - Number(round.lastBetAt || now) >= MIN_ROUND_AGE_MS,
    hasRule: !!casinoRules.get(round.casinoType),
    hasCardForm: !!cardForms.get(round.casinoType),
  })));
};

const roundDetail = async (bodyData) => {
  const round = await loadRound(bodyData.roundId);
  if (round.error) return returnResponse("error", round.error);
  const form = await formOf(round.casinoType);
  const live = await isRoundLive(round.casino, bodyData.roundId);
  return returnResponse("success", "data fetched", {
    roundId: String(bodyData.roundId),
    eventId: round.eventId,
    casinoType: round.casinoType,
    casinoName: round.casino.name,
    isLive: live,
    tooYoung: tooYoung(round.bets),
    waitingSettlement: round.bets.some((bet) => Number(bet.isPartiallyDeclare) == 1),
    bets: round.bets.map(betRow),
    summary: {
      betsCount: round.bets.length,
      usersCount: new Set(round.bets.map((bet) => String(bet.clientId))).size,
      totalStake: round2(round.bets.reduce((sum, bet) => sum + Number(bet.amount || 0), 0)),
    },
    form,
    // null = this casino has no cards-only form (use the full form)
    cardForm: cardForms.describe(round.casinoType),
  });
};

const preview = async (bodyData, user) => {
  const round = await loadRound(bodyData.roundId);
  if (round.error) return returnResponse("error", round.error);
  let resultDetails;
  try {
    resultDetails = await buildFromBody(bodyData, round, user);
  } catch (error) {
    return returnResponse("error", error.message);
  }
  const dryRun = await settleDryRun(round.bets, round.casinoType, resultDetails);
  return returnResponse("success", "preview ready", { roundId: String(bodyData.roundId), casinoType: round.casinoType, resultDetails, ...dryRun });
};

const providerRetry = async (bodyData, user, ip) => {
  const round = await loadRound(bodyData.roundId);
  if (round.error) return returnResponse("error", round.error);
  const { fetchRoundWiseResultAndSave } = resultController();
  const declared = await fetchRoundWiseResultAndSave([String(bodyData.roundId)], false);
  const found = Array.isArray(declared) && declared.map(String).includes(String(bodyData.roundId));
  if (!found) return returnResponse("error", "The provider still has no result for this round");
  const after = await casinoBetModel.find({ roundId: String(bodyData.roundId), isDeleted: { $in: [0, false] } }).lean();
  await CasinoManualResultModel.create({
    roundId: String(bodyData.roundId),
    casinoType: round.casinoType,
    eventId: round.eventId,
    mode: "provider",
    resultDetails: after[0] ? after[0].resultDetails : {},
    showResult: after[0] && after[0].showResult ? String(after[0].showResult) : "",
    remark: "provider result fetched on retry",
    betsCount: after.length,
    totalStake: round2(after.reduce((sum, bet) => sum + Number(bet.amount || 0), 0)),
    clientProfitLoss: round2(after.reduce((sum, bet) => sum + Number(bet.profitLoss || 0), 0)),
    bets: after.map((bet) => ({ betId: bet._id, username: bet.userInfo ? bet.userInfo.username : "", playerName: bet.playerName, betType: bet.betType, amount: bet.amount, profitLoss: bet.profitLoss })),
    settled: after.every((bet) => Number(bet.isDeclare) == 1),
    declaredBy: { userId: String(user.userId || ""), username: user.username || "", name: user.name || "", userType: user.userType || "" },
    ip: ip || "",
  });
  return returnResponse("success", "The provider result was found and saved", { roundId: String(bodyData.roundId), settled: after.every((bet) => Number(bet.isDeclare) == 1) });
};

const declare = async (bodyData, user, ip) => {
  const expectedPassword = process.env.CASINO_MANUAL_RESULT_PASSWORD || process.env.BETS_DELETE_PASSWORD;
  if (!expectedPassword) return returnResponse("error", "Manual result password is not set on the server");
  const given = Buffer.from(String(bodyData.password || ""));
  const wanted = Buffer.from(String(expectedPassword));
  if (given.length != wanted.length || !crypto.timingSafeEqual(given, wanted)) {
    return returnResponse("error", "Manual result password is wrong");
  }

  const roundId = String(bodyData.roundId);
  const locked = await client.set(lockKey(roundId), "1", "NX", "EX", 120);
  if (!locked) return returnResponse("error", "This round is being declared right now, please wait");
  try {
    const round = await loadRound(roundId);
    if (round.error) return returnResponse("error", round.error);
    if (round.bets.some((bet) => Number(bet.isPartiallyDeclare) == 1)) {
      return returnResponse("error", "This round already has a result and is waiting for settlement");
    }
    if (tooYoung(round.bets)) return returnResponse("error", "This round is too recent, wait for the provider result");
    if (await isRoundLive(round.casino, roundId)) return returnResponse("error", "This round is still running in the live feed");

    let resultDetails;
    try {
      resultDetails = await buildFromBody(bodyData, round, user);
    } catch (error) {
      return returnResponse("error", error.message);
    }
    const dryRun = await settleDryRun(round.bets, round.casinoType, resultDetails);
    if (dryRun.previewHash != bodyData.previewHash) {
      return returnResponse("error", "The bets or the result changed after the preview, please preview again");
    }
    if (dryRun.blocked) return returnResponse("error", "These cards cannot decide every bet: use the full form for this round", { warnings: dryRun.warnings });
    const blocking = dryRun.warnings.length > 0 && bodyData.acceptWarnings !== true && resultDetails.manualVoid !== true;
    if (blocking) return returnResponse("error", "The preview has warnings: confirm them to declare", { warnings: dryRun.warnings });

    const betIds = round.bets.map((bet) => bet._id);
    await casinoBetModel.updateMany(
      { _id: { $in: betIds }, ...UNDECLARED, isPartiallyDeclare: { $in: [0, false] } },
      { $set: { resultDetails: resultDetails, result: String(resultDetails.win), showResult: dryRun.showResult, isPartiallyDeclare: 1 } }
    );
    await client.srem(`diamondUndeclaredRoundId`, roundId);

    // the normal settlement job (same as after a provider result)
    await resultController().betsResultOfClient();
    const after = await casinoBetModel.find({ _id: { $in: betIds } }).lean();
    const settled = after.length > 0 && after.every((bet) => Number(bet.isDeclare) == 1);

    await CasinoManualResultModel.create({
      roundId,
      casinoType: round.casinoType,
      eventId: round.eventId,
      mode: resultDetails.manualVoid === true ? "void" : "result",
      resultDetails,
      showResult: dryRun.showResult,
      remark: String(bodyData.remark || "").slice(0, 300),
      betsCount: dryRun.summary.betsCount,
      totalStake: dryRun.summary.totalStake,
      clientProfitLoss: dryRun.summary.clientProfitLoss,
      bets: dryRun.rows.map((row) => ({ betId: row.betId, username: row.username, playerName: row.playerName, betType: row.betType, amount: row.amount, profitLoss: row.profitLoss })),
      warnings: dryRun.warnings,
      settled,
      declaredBy: { userId: String(user.userId || ""), username: user.username || "", name: user.name || "", userType: user.userType || "" },
      ip: ip || "",
    });

    return returnResponse("success", settled ? "Result declared and bets settled" : "Result saved; the settlement job will settle the bets shortly", {
      roundId,
      settled,
      showResult: dryRun.showResult,
      summary: dryRun.summary,
    });
  } finally {
    try { await client.del(lockKey(roundId)); } catch (error) { /* the lock expires on its own */ }
  }
};

const history = async (bodyData) => {
  const where = {};
  if (bodyData.roundId) where.roundId = String(bodyData.roundId).trim();
  if (bodyData.eventId) where.eventId = Number(bodyData.eventId);
  if (!bodyData.roundId) {
    const from = bodyData.fromDate ? moment(bodyData.fromDate).startOf("day").valueOf() : moment().subtract(7, "day").startOf("day").valueOf();
    const to = bodyData.toDate ? moment(bodyData.toDate).endOf("day").valueOf() : moment().endOf("day").valueOf();
    where.createdAt = { $gte: from, $lte: to };
  }
  const rows = await CasinoManualResultModel.find(where).sort({ createdAt: -1 }).limit(300).lean();
  return returnResponse("success", "data fetched", rows);
};

module.exports = { pendingRounds, roundDetail, providerRetry, preview, declare, history, MIN_ROUND_AGE_MS };

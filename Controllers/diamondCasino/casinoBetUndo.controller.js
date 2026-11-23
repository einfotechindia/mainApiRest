// Roulette chip board: Undo Bet / Clear / Repeat.
//   casinoBetUndo      : the client takes back his own bets of the round that is still open for betting
//                        (mode "undo" = his last bet, mode "clear" = all his bets of that round)
//   casinoLastRoundBets: his bets of the round he last played, for Repeat (the client places them again
//                        through the normal casinoBetPlace, so every check of bet placing still runs)
// Bet placing, result and settlement code is not touched. Exposure is rebuilt the same way casinoBetPlace does it:
// one transaction log row per (round, casinoType-betFor) holding the worst position of that group.
const { SendResponse } = require("../../Helpers/ResponseMapper");
const { updateCoinsTbl, insertTransactionLogCasino } = require("../../Helpers/TransactionHelper");
const { client } = require("../../Helpers/RedisHelper");
const casinoBetModel = require("../../Models/BetsList/CasinoBetsList.model");
const TransactionLogModel = require("../../Models/TransactionLog.model");
const UserModel = require("../../Models/User/User.model");
const { ObjectId } = require("mongodb");
const Joi = require("joi");
const DiamondCasinoService = require("../../Services/DiamondCasino/DiamondCasino.service");
const { getShareDataByUserId } = require("../../Helpers/UsersUtils");
const axios = require("axios");

// only the chip-board casinos: every selection there is its own bet (exposure = stake)
// lottcard (Lottery): its Remove / Clear / Repeat buttons; every number is its own bet as well
const UNDO_CASINOS = ["roulette11", "roulette12", "roulette13", "ourroullete", "lottcard"];
// casinos whose "is this round still open" comes from their rule file (feed is not the roulette shape)
const RULE_FEED_CASINOS = ["lottcard"];
const casinoRules = require("../../Services/DiamondCasino/casinoRules");
// removed bets are kept here for audit
const CANCELLED_COLLECTION = "CasinoBetCancelled";

const notDeclared = { isDeclare: { $in: [0, false] }, isDeleted: { $in: [0, false] } };

const casinoBetUndo = async (req, res) => {
  const bodyData = req.body;
  const loginData = req.loggedInUser;
  const JoiSchema = Joi.object({
    roundId: Joi.string().required(),
    eventId: Joi.number().required(),
    casinoType: Joi.string().valid(...UNDO_CASINOS).required(),
    mode: Joi.string().valid("undo", "clear").required(),
  }).options({ abortEarly: false, allowUnknown: true });
  const { error } = JoiSchema.validate(bodyData);
  if (error) {
    const errorMessages = error.details.map((detail) => detail.message.replace(/\"/g, ""));
    return SendResponse(res, "error", "Failed In validation", errorMessages);
  }
  if (loginData.userType !== "client") {
    return SendResponse(res, "error", "Only client Authorized");
  }

  const lockKey = `casinoBetUndo__${loginData.userId}`;
  let locked = null;
  try {
    locked = await client.set(lockKey, "1", "NX", "EX", 10);
    if (!locked) {
      return SendResponse(res, "error", "Please wait for a moment");
    }

    const casinoData = await DiamondCasinoService.getDiamondCasinoByEventId(bodyData.eventId);
    if (!casinoData.data || casinoData.data.isDisable || casinoData.data.isVirtual || casinoData.data.shortName != bodyData.casinoType) {
      return SendResponse(res, "error", "casino Not Found");
    }

    const clientData = await UserModel.findOne({ userId: new ObjectId(loginData.userId) });
    if (!clientData) {
      return SendResponse(res, "error", "user not found ! something went wrong");
    }
    const userId = clientData.userId;
    const eventId = casinoData.data.eventId;
    const casinoType = bodyData.casinoType;

    // the round must still be open for betting in the live feed
    const feedResponse = await axios.get(casinoData.data.cacheURL);
    // response body: { message, code, error, data: { data: { mid, lt, sub: [...] } } }
    const liveData = feedResponse.data && feedResponse.data.data ? feedResponse.data.data : null;
    const feed = liveData && liveData.data ? liveData.data : null;
    let openIds = [];
    if (RULE_FEED_CASINOS.includes(casinoType)) {
      const rule = casinoRules.get(casinoType);
      const parsed = rule && feed ? rule.parseFeed(feed) : null;
      if (!parsed || `${parsed.roundId}` !== `${bodyData.roundId}`) {
        return SendResponse(res, "error", "Round is closed, bets can not be changed");
      }
      openIds = parsed.selections.filter((item) => item.open).map((item) => `${item.sid}`);
    } else {
      if (!feed || !Array.isArray(feed.sub) || `${feed.mid}` !== `${bodyData.roundId}` || !(Number(feed.lt) > 0)) {
        return SendResponse(res, "error", "Round is closed, bets can not be changed");
      }
      openIds = feed.sub.filter((item) => item && item.s == 1).map((item) => `${item.i}`);
    }

    const roundWhere = { clientId: userId, eventId: eventId, roundId: `${bodyData.roundId}`, casinoType: casinoType };
    let bets = await casinoBetModel.find({ ...roundWhere, ...notDeclared }).sort({ createdAt: -1, _id: -1 }).lean();
    if (!bets || bets.length == 0) {
      return SendResponse(res, "error", "No bet found in this round");
    }
    if (bodyData.mode == "undo") {
      bets = bets.slice(0, 1);
    }
    if (bets.some((bet) => !openIds.includes(`${bet.sid}`))) {
      return SendResponse(res, "error", "Round is closed, bets can not be changed");
    }

    const removeIds = bets.map((bet) => bet._id);
    await casinoBetModel.db.collection(CANCELLED_COLLECTION).insertMany(
      bets.map((bet) => ({ ...bet, betId: bet._id, _id: new ObjectId(), cancelledAt: Date.now(), cancelMode: bodyData.mode }))
    );
    await casinoBetModel.deleteMany({ _id: { $in: removeIds }, ...notDeclared });

    // rebuild the exposure row of every group that lost a bet
    let shareData = await getShareDataByUserId(userId);
    shareData = shareData.shareData;
    const groups = [...new Set(bets.map((bet) => `${bet.betFor}`))];
    for (const betFor of groups) {
      await TransactionLogModel.deleteOne({
        userId: userId,
        marketId: `${bodyData.roundId}`,
        gameType: "diamondCasino",
        gameName: `${casinoType}-${betFor}`,
        userType: "client",
      });
      const remaining = await casinoBetModel.find({ clientId: userId, eventId: eventId, roundId: `${bodyData.roundId}`, betFor: betFor }).lean();
      if (remaining.length == 0) continue;
      const oddsData = [...new Set(remaining.map((bet) => `${bet.sid}`))].map((sid) => ({ sid: sid }));
      oddsData.push({ sid: "lose", nat: "lose" });
      const position = await DiamondCasinoService.getCasinoPosition(remaining, oddsData);
      const last = remaining[remaining.length - 1];
      await insertTransactionLogCasino(clientData, {
        gameType: "diamondCasino",
        gameName: `${casinoType}-${betFor}`,
        userType: "client",
        userId: userId,
        marketId: `${bodyData.roundId}`,
        eventId: eventId,
        selectionId: last.sid,
        amount: Math.min(...position.amountPos),
        forBet: 1,
        overallType: "diamondCasino",
        remarks: `${casinoType} (${eventId}) bet  for roundId ${bodyData.roundId} for ${last.playerName} `,
        betId: last._id,
      }, shareData);
    }

    const updateCoins = await updateCoinsTbl(userId, clientData.userType);
    return SendResponse(res, "success", bodyData.mode == "undo" ? "Last bet removed" : "All bets of this round removed", {
      ...(updateCoins && typeof updateCoins == "object" ? updateCoins : {}),
      removed: bets.length,
    });
  } catch (error) {
    console.log("Something Went Wrong in casinoBetUndo", error);
    return SendResponse(res, "error", "Something Went Wrong in casinoBetUndo");
  } finally {
    if (locked) {
      try { await client.del(lockKey); } catch (error) { /* lock expires on its own */ }
    }
  }
};

const casinoLastRoundBets = async (req, res) => {
  const bodyData = req.body;
  const loginData = req.loggedInUser;
  const JoiSchema = Joi.object({
    roundId: Joi.string().allow("").optional(), // the round now open: it is left out
    eventId: Joi.number().required(),
    casinoType: Joi.string().valid(...UNDO_CASINOS).required(),
  }).options({ abortEarly: false, allowUnknown: true });
  const { error } = JoiSchema.validate(bodyData);
  if (error) {
    const errorMessages = error.details.map((detail) => detail.message.replace(/\"/g, ""));
    return SendResponse(res, "error", "Failed In validation", errorMessages);
  }
  if (loginData.userType !== "client") {
    return SendResponse(res, "error", "Only client Authorized");
  }
  try {
    const where = {
      clientId: new ObjectId(loginData.userId),
      eventId: Number(bodyData.eventId),
      casinoType: bodyData.casinoType,
      isDeleted: { $in: [0, false] },
    };
    if (bodyData.roundId) {
      where.roundId = { $ne: `${bodyData.roundId}` };
    }
    const lastBet = await casinoBetModel.findOne(where, { roundId: 1 }).sort({ createdAt: -1, _id: -1 }).lean();
    if (!lastBet) {
      return SendResponse(res, "success", "No previous bets", { roundId: "", bets: [] });
    }
    const bets = await casinoBetModel
      .find({ ...where, roundId: lastBet.roundId }, { sid: 1, playerName: 1, betFor: 1, amount: 1, betType: 1 })
      .sort({ createdAt: 1, _id: 1 })
      .lean();
    return SendResponse(res, "success", "Last round bets", {
      roundId: lastBet.roundId,
      bets: bets.map((bet) => ({ sid: bet.sid, nat: bet.playerName, betFor: bet.betFor, amount: bet.amount, isLay: bet.betType == "K" })),
    });
  } catch (error) {
    console.log("Something Went Wrong in casinoLastRoundBets", error);
    return SendResponse(res, "error", "Something Went Wrong in casinoLastRoundBets");
  }
};

module.exports = { casinoBetUndo, casinoLastRoundBets };

const { ObjectId } = require("mongodb");
const { SendResponse } = require("../../Helpers/ResponseMapper");

const { client } = require("../../Helpers/RedisHelper");
const { UserTypes, siteSetting, fetchUrl } = require("../../Common/Constants");
const {
  _dx,
  whereHelper,
  _d,
  dateWhereCond,

} = require("../../Helpers/CommonHelper");

const matkaBetModel = require("../../Models/Matka/MatkaBets.model");
const FancyBetModel = require("../../Models/BetsList/FancyBetsList.model");



const BetService = require("../../Services/Sports/Bet.service");
const { getUserIdByUsername, getShareChainData } = require("../../Helpers/UsersUtils");

getSessionList = async (req, res) => {
  try {
    let bodyData = req.body;
    let marketId = bodyData?.marketId;
    if (!marketId) {
      return SendResponse(res, "error", "marketId is required");
    }

    let where = {
      marketId: marketId
    }

    if (bodyData.hasOwnProperty("isDeclare")) {
      where.isDeclare = bodyData.isDeclare
    }

    if (bodyData.hasOwnProperty("isDeleted")) {
      where.isDeleted = bodyData.isDeleted
    }

    if (bodyData.fromDate && bodyData.toDate) {
      where.date = dateWhereCond(bodyData.fromDate, bodyData.toDate)
    }
    const SessionList = await BetService.getSessionList(where);
    return SendResponse(res, "success", "fetch Data", SessionList);
  } catch (error) {
    console.log(error);
    return SendResponse(res, "error", "fetch Data in Session List", error);
  }
};

const getBetsList = async (req, res) => {
  try {
    const bodyData = req.body || {};
    let returnData = {};
    let where = {};
    let fancyBetData = [];
    let oddsBetData = [];
    let casinoBetData = [];
    let diamondBetData = [];
    let matkaBetData = [];

    const isClientExposure = Object.prototype.hasOwnProperty.call(bodyData, "isClientExposure");

    if (bodyData.hasOwnProperty("isDeclare")) {
      where.isDeclare = bodyData.isDeclare;
    }

    if (bodyData.hasOwnProperty("marketId")) {
      where.marketId = bodyData.marketId;
    }

    let inData = [0, false];
    if (bodyData.isDeleted == 1 || bodyData.isDeleted === true) inData = [1, true];
    where.isDeleted = { $in: inData };



    if (bodyData.selectionId) where.selectionId = bodyData.selectionId;

    if (bodyData.fromDate && bodyData.toDate) {
      const isTime = detectIsTime(bodyData.fromDate, bodyData.toDate);
      const dateWhere = await dateWhereCond(bodyData.fromDate, bodyData.toDate, false, isTime);
      if (isTime) {
        where.createdAt = dateWhere;
      } else {
        where.date = dateWhere;
      }
    }

    if (bodyData.gameId && bodyData.casinoBet) {
      where.gameId = bodyData.gameId;
    }

    if (bodyData.oddsType) {
      const oddsType = bodyData.oddsType === "bookmakerOdds" ? "bookmaker" : bodyData.oddsType;
      where.oddsType = oddsType;
    }

    if (bodyData.minAmt && bodyData.maxAmt) {
      where.amount = { $gt: bodyData.minAmt, $lt: bodyData.maxAmt };
    }

    if (bodyData.sportId) where.sportId = bodyData.sportId;

    if (bodyData.ip) {
      where.ip = bodyData.ip;
    }

    if (isClientExposure) {
      where.isDeclare = false;
      where.isDeleted = false;
      bodyData.casinoBet = true;
      bodyData.fancyBet = true;
      bodyData.oddsBet = true;
      bodyData.diamondBet = true;
      bodyData.matkaBet = true;
    }

    if (bodyData.username) {
      const userData = await getUserIdByUsername(bodyData.username);
      if (userData.status !== "success") {
        return SendResponse(res, "error", "username not found");
      }
      where.userId = userData.userDetails.userId;
    }

    const amountSort = bodyData.amountSort || false;
    const idSort = bodyData.idSort || false;


    if (bodyData.casinoBet) {
      if (bodyData.eventId) whereObj.gameId = bodyData.eventId;
      if (bodyData.roundId) whereObj.roundId = bodyData.roundId;
    }

    const tasks = [];

    if (bodyData.fancyBet) {
      const userAmountAlias = `amount`;
      const fancyCountPromise =
        bodyData.size && bodyData.pageNo ? FancyBetModel.countDocuments(whereObj) : Promise.resolve(null);

      const fancyListPromise = BetService.getFancyBetList(
        whereObj,
        ` ${userAmountAlias}  , userId , amount , selectionId , loss , profit , isComm , decisionRun , sessionName , isDeclare , createdAt , type , userInfo , ip , Ip , date , run , odds , type , deletedRemark , isDeleted , marketId , eventId  , fancyType , gtype`,
        amountSort,
        idSort,
        bodyData
      );

      tasks.push(
        Promise.all([fancyCountPromise, fancyListPromise]).then(([cnt, list]) => {
          if (cnt !== null) returnData.totalFancyCount = cnt;
          fancyBetData = Array.isArray(list) ? list : [];
          returnData.fancyBetData = fancyBetData;
        })
      );
    }

    if (bodyData.oddsBet) {
      const oddsCountPromise =
        bodyData.size && bodyData.pageNo ? BetModel.countDocuments(whereObj) : Promise.resolve(null);

      const oddsListPromise = BetService.getOddsBetList(
        whereObj,
        "userId , amount , selectionId ,  odds , type , profit , loss , teamName , userInfo , ip , date , createdAt , oddsType , isDeleted , isDeclare , positionInfo , decisionSelectionId , wonTeamName , marketId , eventId , matchName , betfairMarketId , matchName",
        bodyData
      );

      tasks.push(
        Promise.all([oddsCountPromise, oddsListPromise]).then(async ([cnt, list]) => {
          if (cnt !== null) returnData.totalOddsCount = cnt;

          oddsBetData = Array.isArray(list) ? list : [];
          returnData.oddsBetData = oddsBetData;

          if (bodyData.lastOddsInsert && oddsBetData.length > 0) {
            await client.set(`lastOddsInsertId_${marketId}_${loggedInData.userId}`, false);
          }
        })
      );
    }

    if (bodyData.diamondBet) {
      tasks.push(
        casinoBetModel.find(whereObj).then((list) => {
          diamondBetData = Array.isArray(list) ? list : [];
          returnData.diamondBetData = diamondBetData;
        })
      );
    }

    if (bodyData.casinoBet) {
      const casinoSpecific = {
        betType: 1,
        debitAmount: 1,
        creditAmount: 1,
        rollbackAmount: 1,
        rollbackReason: 1,
        gameId: 1,
        gameName: 1,
        providerName: 1,
        subProviderName: 1,
        operatorId: 1,
        roundId: 1,
        transactionId: 1,
        isDeclare: 1,
        isDeleted: 1,
        ip: 1,
        createdAt: 1,
        betDetails: 1,
        userInfo: 1,
        actualBetAmount: 1,
        marketId: 1,
        eventId: 1,
      };

      const casinoCountPromise =
        bodyData.size && bodyData.pageNo
          ? internationalCasinoBet.countDocuments(whereObj)
          : Promise.resolve(null);

      const casinoListPromise = (async () => {
        let q = internationalCasinoBet.find(whereObj, casinoSpecific).sort({ _id: -1 });

        if (bodyData.size && bodyData.pageNo) {
          q = q.skip(bodyData.size * (bodyData.pageNo - 1)).limit(bodyData.size);
        }
        return q;
      })();

      tasks.push(
        Promise.all([casinoCountPromise, casinoListPromise]).then(([cnt, list]) => {
          if (cnt !== null) returnData.totalCasinoCount = cnt; // fixed key
          casinoBetData = Array.isArray(list) ? list : [];
          returnData.casinoBetData = casinoBetData;
        })
      );
    }

    if (bodyData.matkaBet) {
      tasks.push(
        (async () => {
          const matkaWhere = { ...whereObj, isDeclare: 0 };
          const list = await matkaBetModel.find(matkaWhere);
          matkaBetData = Array.isArray(list) ? list : [];
          returnData.matkaBetData = matkaBetData;
        })()
      );
    }

    await Promise.all(tasks);

    if (isClientExposure) {
      const finalReturnData = [];

      if (Array.isArray(fancyBetData) && fancyBetData.length) {
        fancyBetData.forEach((value) => {
          finalReturnData.push({
            market: value.sessionName,
            amount: value.amount,
            type: value.type === "N" ? "NOT" : "YES",
            rate: value.run,
            time: value.createdAt,
            odds: value.odds,
            userInfo: value.userInfo,
            marketType: "fancy",
          });
        });
      }

      if (Array.isArray(oddsBetData) && oddsBetData.length) {
        oddsBetData.forEach((value) => {
          finalReturnData.push({
            market: `${value.teamName} - ${value.oddsType}`,
            amount: value.amount,
            type: value.type === "L" ? "LAGAI" : "KHAI",
            rate: value.odds,
            time: value.createdAt,
            odds: value.odds,
            userInfo: value.userInfo,
            marketType: "odds",
          });
        });
      }

      if (Array.isArray(casinoBetData) && casinoBetData.length) {
        casinoBetData.forEach((value) => {
          let rate = "";
          let type = "";
          let odds = "";

          if (value.providerName === "Diamond" && value.betDetails) {
            rate = value.betDetails.rate;
            type = value.betDetails.type;
            odds = value.betDetails.odds;
          }

          finalReturnData.push({
            market: `${value.gameName} (${value.gameId})`,
            amount: value.debitAmount,
            type,
            rate,
            time: value.createdAt,
            odds,
            userInfo: value.userInfo,
            marketType: "casino",
          });
        });
      }

      if (Array.isArray(diamondBetData) && diamondBetData.length) {
        diamondBetData.forEach((value) => {
          finalReturnData.push({
            market: `${value.casinoType} (${value.eventId})`,
            amount: value.amount,
            type: value.betType,
            rate: value.odds,
            time: value.createdAt,
            odds: value.odds,
            userInfo: value.userInfo,
            marketType: "diamondCasino",
          });
        });
      }

      if (Array.isArray(matkaBetData) && matkaBetData.length) {
        matkaBetData.forEach((value) => {
          finalReturnData.push({
            market: `${value.matkaName} (${value.gameType})`,
            amount: value.amount,
            type: value.betType,
            rate: value.rate,
            time: value.createdAt,
            odds: value.rate,
            userInfo: value.userInfo,
            marketType: "matka",
          });
        });
      }

      returnData = finalReturnData;
    }

    return SendResponse(res, "success", "Fetch List Successfuly", returnData);
  } catch (error) {
    console.log("fetch Bets List error in Bet Controller", error);
    return SendResponse(res, "error", "fetch Bets List error in Bet Controller", error);
  }
};


// filters shared by the Int. Bet List and its top-10 reports: username (any user type, downline included), date,
// round, game, provider, ip, stake range, deleted / not deleted, declared / not declared, won / lost / pending.
// Returns { where } or { error }.
const buildIntCasinoWhere = async (bodyData) => {
  const { detectIsTime } = require("../../Helpers/CommonHelper");

  // "1" / 1 / true => true, "0" / 0 / false => false, anything else (missing, "", "all") => no filter
  const toFlag = (value) => {
    if (value === true || value === 1 || value === "1" || value === "true") return true;
    if (value === false || value === 0 || value === "0" || value === "false") return false;
    return null;
  };

  let where = {};

  const isDeleted = toFlag(bodyData.isDeleted);
  if (isDeleted !== null) where.isDeleted = isDeleted;

  const isDeclare = toFlag(bodyData.isDeclare);
  if (isDeclare !== null) where.isDeclare = isDeclare;

  // result: "won" (declared, got money back) / "lost" (declared, nothing back) / "pending" (not declared)
  if (bodyData.result === "won") {
    where.isDeclare = true;
    where.creditAmount = { $gt: 0 };
  } else if (bodyData.result === "lost") {
    where.isDeclare = true;
    where.creditAmount = { $in: [0, null] };
  } else if (bodyData.result === "pending") {
    where.isDeclare = false;
  }

  const minStake = parseFloat(bodyData.minStake);
  const maxStake = parseFloat(bodyData.maxStake);
  if (!isNaN(minStake) || !isNaN(maxStake)) {
    where.debitAmount = {};
    if (!isNaN(minStake)) where.debitAmount.$gte = minStake;
    if (!isNaN(maxStake)) where.debitAmount.$lte = maxStake;
  }

  if (bodyData.providerName && String(bodyData.providerName).trim()) where.providerName = String(bodyData.providerName).trim();
  if (bodyData.ip && String(bodyData.ip).trim()) where.ip = String(bodyData.ip).trim();

  if (bodyData.fromDate && bodyData.toDate) {
    const isTime = detectIsTime(bodyData.fromDate, bodyData.toDate);
    const dateWhere = await dateWhereCond(bodyData.fromDate, bodyData.toDate, false, isTime);
    if (isTime) {
      where.createdAt = dateWhere;
    } else {
      where.date = dateWhere;
    }
  }

  if (bodyData.roundId && String(bodyData.roundId).trim()) where.roundId = String(bodyData.roundId).trim();
  if (bodyData.gameId && String(bodyData.gameId).trim()) where.gameId = String(bodyData.gameId).trim();

  // casino bets have no userId, only clientId and the upline ids (agentId, masterId ...),
  // so the user's own type decides the field: client => clientId, agent => agentId (all his downline)
  if (bodyData.username && String(bodyData.username).trim()) {
    const userData = await getUserIdByUsername(String(bodyData.username).trim());
    if (userData.status !== "success" || !userData.userDetails || !userData.userDetails.userId) {
      return { error: "username not found" };
    }
    where = whereHelper(
      { userId: userData.userDetails.userId, userType: userData.userDetails.userType },
      where
    );
  }

  return { where };
};

// operating panel Int. Bet List: the filters above, sorting, pagination and totals over the whole filtered set
const intCasinoBetList = async (req, res) => {
  try {
    const bodyData = req.body || {};
    const internationalCasinoBet = require("../../Models/BetsList/InternationalCasinoBetsList.model");

    const pageNo = Math.max(parseInt(bodyData.pageNo, 10) || 1, 1);
    const size = Math.min(Math.max(parseInt(bodyData.size, 10) || 100, 1), 1000);

    const { where, error } = await buildIntCasinoWhere(bodyData);
    if (error) return SendResponse(res, "error", error);

    const fields = {
      betType: 1,
      debitAmount: 1,
      creditAmount: 1,
      rollbackAmount: 1,
      rollbackReason: 1,
      gameId: 1,
      gameName: 1,
      providerName: 1,
      subProviderName: 1,
      roundId: 1,
      transactionId: 1,
      isDeclare: 1,
      isDeleted: 1,
      ip: 1,
      createdAt: 1,
      userInfo: 1,
      actualBetAmount: 1,
    };

    const SORTS = {
      latest: { _id: -1 },
      oldest: { _id: 1 },
      stakeDesc: { debitAmount: -1, _id: -1 },
      stakeAsc: { debitAmount: 1, _id: -1 },
      winDesc: { creditAmount: -1, _id: -1 },
    };
    const sort = SORTS[bodyData.sortBy] || SORTS.latest;

    // game / provider dropdowns: every game in the other filters, so picking one game still lists the rest
    const gamesWhere = { ...where };
    delete gamesWhere.gameId;
    delete gamesWhere.providerName;

    const [totalCount, list, totals, games, providers] = await Promise.all([
      internationalCasinoBet.countDocuments(where),
      internationalCasinoBet
        .find(where, fields)
        .sort(sort)
        .skip(size * (pageNo - 1))
        .limit(size),
      internationalCasinoBet.aggregate([
        { $match: where },
        {
          $group: {
            _id: null,
            totalStake: { $sum: { $ifNull: ["$debitAmount", 0] } },
            totalProfit: {
              $sum: {
                $cond: [
                  { $and: ["$isDeclare", { $gt: ["$creditAmount", 0] }] },
                  { $subtract: ["$creditAmount", "$debitAmount"] },
                  0,
                ],
              },
            },
            totalLoss: {
              $sum: {
                $cond: [
                  { $and: ["$isDeclare", { $eq: [{ $ifNull: ["$creditAmount", 0] }, 0] }] },
                  { $ifNull: ["$debitAmount", 0] },
                  0,
                ],
              },
            },
          },
        },
      ]),
      internationalCasinoBet.aggregate([
        { $match: gamesWhere },
        {
          $group: {
            _id: "$gameId",
            gameName: { $first: "$gameName" },
            providerName: { $first: "$providerName" },
            count: { $sum: 1 },
          },
        },
        { $sort: { count: -1 } },
        { $limit: 500 },
      ]),
      internationalCasinoBet.aggregate([
        { $match: gamesWhere },
        { $group: { _id: "$providerName", count: { $sum: 1 } } },
        { $sort: { count: -1 } },
      ]),
    ]);

    const sum = totals[0] || {};
    return SendResponse(res, "success", "Fetch List Successfuly", {
      list,
      games: games
        .filter((game) => game._id)
        .map((game) => ({ gameId: game._id, gameName: game.gameName || game._id, providerName: game.providerName || "", count: game.count })),
      providers: providers
        .filter((provider) => provider._id)
        .map((provider) => ({ providerName: provider._id, count: provider.count })),
      totalCount,
      pageNo,
      size,
      totalStake: sum.totalStake || 0,
      totalProfit: sum.totalProfit || 0,
      totalLoss: sum.totalLoss || 0,
    });
  } catch (error) {
    console.log("intCasinoBetList error in operating controller", error);
    return SendResponse(res, "error", "intCasinoBetList error", error);
  }
};

// client's net on a bet: declared => credit - debit, not declared => 0
const INT_CASINO_NET = {
  $cond: ["$isDeclare", { $subtract: [{ $ifNull: ["$creditAmount", 0] }, { $ifNull: ["$debitAmount", 0] }] }, 0],
};

// top-10 reports of the Int. Bet List, on the same filters:
// topWinners / topLosers (players by net), topPlayers (most bets), topGames (most bets), bigWins (single bets)
const intCasinoTopStats = async (req, res) => {
  try {
    const bodyData = req.body || {};
    const internationalCasinoBet = require("../../Models/BetsList/InternationalCasinoBetsList.model");

    const { where, error } = await buildIntCasinoWhere(bodyData);
    if (error) return SendResponse(res, "error", error);

    const limit = Math.min(Math.max(parseInt(bodyData.limit, 10) || 10, 1), 100);

    const playerGroup = {
      $group: {
        _id: "$clientId",
        username: { $first: "$userInfo.username" },
        name: { $first: "$userInfo.name" },
        bets: { $sum: 1 },
        stake: { $sum: { $ifNull: ["$debitAmount", 0] } },
        returned: { $sum: { $cond: ["$isDeclare", { $ifNull: ["$creditAmount", 0] }, 0] } },
        net: { $sum: INT_CASINO_NET },
        games: { $addToSet: "$gameId" },
        lastBetAt: { $max: "$createdAt" },
      },
    };
    const playerProject = { $project: { username: 1, name: 1, bets: 1, stake: 1, returned: 1, net: 1, games: { $size: "$games" }, lastBetAt: 1 } };

    const PIPELINES = {
      topWinners: [playerGroup, { $match: { net: { $gt: 0 } } }, { $sort: { net: -1 } }, { $limit: limit }, playerProject],
      topLosers: [playerGroup, { $match: { net: { $lt: 0 } } }, { $sort: { net: 1 } }, { $limit: limit }, playerProject],
      topPlayers: [playerGroup, { $sort: { bets: -1, stake: -1 } }, { $limit: limit }, playerProject],
      topGames: [
        {
          $group: {
            _id: "$gameId",
            gameName: { $first: "$gameName" },
            providerName: { $first: "$providerName" },
            bets: { $sum: 1 },
            stake: { $sum: { $ifNull: ["$debitAmount", 0] } },
            net: { $sum: INT_CASINO_NET },
            players: { $addToSet: "$clientId" },
          },
        },
        { $sort: { bets: -1, stake: -1 } },
        { $limit: limit },
        { $project: { gameName: 1, providerName: 1, bets: 1, stake: 1, net: 1, players: { $size: "$players" } } },
      ],
      bigWins: [
        { $match: { isDeclare: true, creditAmount: { $gt: 0 } } },
        { $addFields: { net: INT_CASINO_NET } },
        { $match: { net: { $gt: 0 } } },
        { $sort: { net: -1 } },
        { $limit: limit },
        {
          $project: {
            username: "$userInfo.username",
            name: "$userInfo.name",
            gameName: 1,
            providerName: 1,
            roundId: 1,
            stake: "$debitAmount",
            returned: "$creditAmount",
            net: 1,
            createdAt: 1,
          },
        },
      ],
    };

    const pipeline = PIPELINES[bodyData.type];
    if (!pipeline) return SendResponse(res, "error", "type must be one of " + Object.keys(PIPELINES).join(", "));

    const list = await internationalCasinoBet.aggregate([{ $match: where }, ...pipeline]);
    return SendResponse(res, "success", "Fetch List Successfuly", { type: bodyData.type, list });
  } catch (error) {
    console.log("intCasinoTopStats error in operating controller", error);
    return SendResponse(res, "error", "intCasinoTopStats error", error);
  }
};


module.exports = {
  getSessionList,
  getBetsList,
  intCasinoBetList,
  intCasinoTopStats
};
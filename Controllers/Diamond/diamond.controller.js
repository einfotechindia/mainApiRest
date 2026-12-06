const {
    SendResponse,
  } = require("../../Helpers/ResponseMapper");
  const { client } = require("../../Helpers/RedisHelper");
  const {
    checkUserTransactionPassword,
     gettingDirectUserByUserId,
  } = require("../../Helpers/UsersUtils");
  const { ObjectId } = require("mongodb");
  const Joi = require("joi");
  const { siteSetting } = require("../../Common/Constants");
  const {
    _dx,
    whereHelper,
    _d,
    dateWhereCond,
    _date_time,
    getSettingData
  } = require("../../Helpers/CommonHelper");
   const {
        userCashCreditData
   } = require("../../Services/Reports/bpexch.service");
  
  const UserModel = require("../../Models/User/User.model");
  const TransactionLogModel = require("../../Models/TransactionLog.model");
  const crickTransaction = require("../../Models/crickTransaction.model");
  const DepositWithdrawModel = require("../../Models/BtoC/DepositWithdraw.model");
  const InternationalCasinoBlockModel = require("../../Models/Sports/internationalCasinoBlock.model");

const { InsertUserStatement } = require("../../Helpers/StatementHelper");
const oddsBetsList = require("../../Models/BetsList/OddsBetsList.model");
const transactionHelper = require("../../Helpers/TransactionHelper")
 

  
  const moment = require("moment-timezone");
  moment.tz.setDefault("Asia/Kolkata");
  
  const depositWithdrawTotal = async (req, res) => {
    const bodyData = req.body;
    const loggedUserData = req.loggedInUser;
    const userId = loggedUserData.userId;
    const userType = loggedUserData.userType;
  
    let where = await whereHelper(loggedUserData);
    if (bodyData.fromDate && bodyData.toDate) {
      where.date = await dateWhereCond(bodyData.fromDate, bodyData.toDate);
    }
  
    if (bodyData.status) {
      where.status = bodyData.status;
    }
  
    let groupCond = {
      _id: {
        date: "$date",
      },
      totalDeposit: {
        $sum: {
          $cond: [
            {
              $and: [
                { $eq: ["$reqType", "deposit"] },
                { $eq: ["$status", "accept"] },
              ],
            },
            "$amount",
            0,
          ],
        },
      },
      totalFakeDeposit: {
        $sum: {
          $cond: [
            {
              $and: [
                { $eq: ["$reqType", "deposit"] },
                { $eq: ["$status", "cancel"] },
              ],
            },
            "$amount",
            0,
          ],
        },
      },
      totalWithdraw: {
        $sum: {
          $cond: [
            {
              $and: [
                { $eq: ["$reqType", "withdraw"] },
                { $eq: ["$status", "accept"] },
              ],
            },
            "$amount",
            0,
          ],
        },
      },
      pendingWithdraw: {
        $sum: {
          $cond: [
            {
              $and: [
                { $eq: ["$reqType", "withdraw"] },
                { $eq: ["$status", "pending"] },
              ],
            },
            "$amount",
            0,
          ],
        },
      },
      pendingDeposit: {
        $sum: {
          $cond: [
            {
              $and: [
                { $eq: ["$reqType", "deposit"] },
                { $eq: ["$status", "pending"] },
              ],
            },
            "$amount",
            0,
          ],
        },
      },
    };
  
    var resData = await DepositWithdrawModel.aggregate([
      {
        $match: where,
      },
      {
        $group: groupCond,
      },
      {
        $sort: {
          _id: 1,
        },
      },
    ]);
  
    if (res) {
      return SendResponse(res, "success", "success", resData);
    } else {
      return resData;
    }
  };

const userListNew = async (req, res) => {
  try {
    const bodyData = req.body;
    const currentUser = req.loggedInUser;
    let userWhere = {};
    
    if (bodyData.searchValue) {
      const searchRegex = new RegExp(bodyData.searchValue, "i");
      userWhere.$or = [
        { username: searchRegex },
        { checkUsername: searchRegex },
        { name: searchRegex },
        { mobile: searchRegex }
      ];
    }

    if (bodyData.username) userWhere.$or = [
        { username: bodyData.username },
        { checkUsername: bodyData.username },
    ]

    if (bodyData.name) userWhere.name = bodyData.name;
    if (bodyData.status) userWhere.status = bodyData.status;
   
    if (bodyData.creatorId) userWhere.creatorId = new ObjectId(bodyData.creatorId);

    if (bodyData.fromDate && bodyData.toDate) {
      userWhere.date = await dateWhereCond(bodyData.fromDate, bodyData.toDate);
    }
   
    if (bodyData.userId && bodyData.userType) {
      userWhere[`${bodyData.userType}Id`] = new ObjectId(bodyData.userId)
    }
    
    if (bodyData.downlineUserType) userWhere.userType = bodyData.downlineUserType;
    if (bodyData.downlineUserId) userWhere.downlineUserId = new ObjectId(bodyData.downlineUserId);

    
    if (bodyData.domain) {
      userWhere.allowedDomains = bodyData.domain
    }

    userWhere = whereHelper(currentUser, userWhere);

    userWhere = {
      ...userWhere,
      userId: { $ne: new ObjectId(currentUser.userId) }
    };



      if (bodyData.hasOwnProperty("status")) {
        userWhere.status = bodyData.status;
    }
  


    let projection = {
        profitLoss: 1,
        coins: 1,
        exposure: 1,
        username: 1,
        userType:1,
        name: 1,
        checkUsername: 1,
        createdAt: 1,
        referral: 1,
        status: 1,
        betStatus: 1,
        matchStatus: 1,
        casinoStatus: 1,
        intCasinoStatus: 1,
        matkaStatus: 1,
        userMatchShare: 1,
        creditReference: 1,
        isDirect: 1,
        userPriority: 1,
        mobile: 1,
        userPoliticsShare: 1,
        userCasinoShare: 1,
        userMatkaShare: 1,
        userMatchShare: 1,
        intCasinoShare: 1,
        userCommissionType: 1,
        intCasinoMultiply: 1,
        creatorShareData: 1,
        userMatchCommission: 1,
        userSessionCommission: 1,
        userCasinoCommission: 1,
        userMatkaCommission: 1,
        userBetfairCommission: 1,
        userId: 1,
        creatorId: 1,
        allowedDomains: 1,
        exposureLimit:1,
    }

    if (bodyData.specific) {
      projection = bodyData.specific
    }
    
    const limit = Number(bodyData.size) || 0;
    const skip = limit ? limit * (Number(bodyData.pageNo) - 1) : 0;


    const users = await UserModel.find(userWhere, projection)
      .sort({ _id: -1 })
      .skip(skip)
      .limit(limit)
      .lean();

    const totalCount = await UserModel.countDocuments(userWhere);

    if (!users.length) {
      return res.json({ status: true, totalCount, data: [] });
    }

    let userIds = []
    let ledgerMap = {}

      for (let index = 0; index < users.length; index++) {
        const element = users[index];
        userIds.push(new ObjectId(element.userId))

        let findUserId = new ObjectId(element.userId)
        let findUserType = element.userType
        let cretorUserType = element?.creatorShareData?.userType

        let ledgerMatch = {
                   [`${findUserType}Id`]:findUserId
        }


        let ledgerAmount = `${findUserType}LedgerAmount`
        let profitUserAmount = `${findUserType}ProfitLoss`
        if (findUserType == "client") {
          ledgerAmount = "amount"
          profitUserAmount = "amount"
        }



        let ledgerAgg = await crickTransaction.aggregate([
              {
                $match: ledgerMatch
              },
              {
                $group: {
                  _id: `$${findUserType}Id`,
                  userLedger: {
                    $sum: {
                      $cond: [
                        { $eq: ["$transactionType", "profitLoss"] },
                        `$${ledgerAmount}`,
                        0
                      ]
                    }
                  },
                  userProfitLoss: {
                    $sum: {
                      $cond: [
                        { $eq: ["$transactionType", "profitLoss"] },
                        `$${profitUserAmount}`,
                        0
                      ]
                    }
                  },
                userProfitLossCreatorType: {
                    $sum: {
                      $cond: [
                        { $eq: ["$transactionType", "profitLoss"] },
                        `$${cretorUserType}ProfitLoss`,
                        0
                      ]
                    }
                  },
                  settledAmount: {
                    $sum: {
                      $cond: [
                        {
                          $and: [{ $eq: ["$transactionType", "ledger"] }, { $eq: ["$userId", new ObjectId(findUserId)] } , { $ne: ["$creatorId", new ObjectId(findUserId)] }],
                        },
                        `$amount`,
                        0,
                      ],
                    },
                  },
                  clientProfitLoss: {
                    $sum: {
                      $cond: [
                        { $eq: ["$transactionType", "profitLoss"] },
                        "$amount",
                        0
                      ]
                    }
                  }

                }
              }
        ]);



       // _d(ledgerAgg[0] , "ledgerAgg[0]")
        
  
        ledgerMap[ledgerAgg[0]?._id] = ledgerAgg[0];
        users[index].userLedger = ledgerAgg[0]?.userLedger ? ledgerAgg[0]?.userLedger : 0 
        users[index].userProfitLoss = ledgerAgg[0]?.userProfitLoss ? ledgerAgg[0]?.userProfitLoss :0
        users[index].settledAmount = ledgerAgg[0]?.settledAmount ? ledgerAgg[0]?.settledAmount : 0 
        users[index].totalClientProfitLoss = ledgerAgg[0]?.clientProfitLoss ? ledgerAgg[0]?.clientProfitLoss : 0 
        users[index].totalPlayerBalance = users[index].userType == "client" ? 0 :users[index].coins 
        users[index].userProfitLossCreatorType = ledgerAgg[0]?.userProfitLossCreatorType ? ledgerAgg[0]?.userProfitLossCreatorType : 0
        
        
        if (findUserType != "client") {
          users[index].userProfitLoss = -1 * users[index].userProfitLoss
          users[index].userLedger = -1 * users[index].userLedger

          let totalClientExposure = await UserModel.aggregate([
              {
                $match: {
                   [`${findUserType}Id`]:findUserId
                }
              },
              {
                $group: {
                  _id: `$${findUserType}Id`,
                  totalClientExposure: {
                    $sum: {
                      $cond: [
                        { $eq: ["$userType", "client"] },
                        "$exposure",
                        0
                      ]
                    }
                  },
                   totalPlayerBalance: {
                    $sum: {
                      $cond: [
                        { $eq: ["$userType", "client"] },
                        "$coins",
                        0
                      ]
                    }
                  },
                  totalCreditReference: {
                      $sum: {
                        $cond: [
                          {
                            $and: [
                              { $eq: ["$creatorId", new ObjectId(findUserId)] },
                              { $ne: ["$userId", new ObjectId(findUserId)] },
                            ],
                          },
                          `$creditReference`,
                          0,
                        ],
                      },
                  },
                   selfCreditReffrence: {
                      $sum: {
                        $cond: [
                          {
                            $and: [
                              { $eq: ["$userId", new ObjectId(findUserId)] },
                            ],
                          },
                          `$creditReference`,
                          0,
                        ],
                      },
                  },
                }
              }
          ]);
          users[index].exposure = totalClientExposure[0]?.totalClientExposure ? totalClientExposure[0]?.totalClientExposure : 0 
          users[index].totalPlayerBalance = totalClientExposure[0]?.totalCreditReference ? totalClientExposure[0]?.totalCreditReference : 0 
          users[index].balance = totalClientExposure[0]?.selfCreditReffrence + users[index].totalClientProfitLoss + users[index].settledAmount
        } else {
          users[index].userProfitLoss = -1 * users[index].userProfitLossCreatorType 
         // users[index].balance = totalClientExposure[0]?.totalCreditReference + users[index].totalClientProfitLoss + users[index].settledAmount
        }
}
    
    
    let returnObj = {
      totalCount,
      data: users
    }

    if (res) {
      return SendResponse(res, "success", "success", returnObj);
    } else {
      return returnObj;
    }

  } catch (error) {
    console.log(error)
    if (res) {
      return SendResponse(res, "erroe", "success", error.message);
    } else {
      console.log(error)
    }
  }
};

const blockInternationalCasinoProviders = async (req, res) => {
  let bodyData = req.body;
  const currentUser = req.loggedInUser;
  if (currentUser.userType != "owner") {
    return SendResponse(res, "error", "not Allowed");
  }
  let userDetails = await UserModel.findOne({
    _id : new ObjectId(bodyData.subownerId)
  })

  if (!userDetails) {
    return SendResponse(res, "error", "user not found");
  }

  if (userDetails.userType !="subowner") {
    return SendResponse(res, "error", "we can block market only for subowner");
  }

  await InternationalCasinoBlockModel.deleteMany({
    subownerId : new ObjectId(bodyData.subownerId)
  })

  await InternationalCasinoBlockModel.create({
    providerArray : bodyData?.providerArray,
    subProviderArray : bodyData?.subProviderArray,
    gameIdArray: bodyData?.gameIdArray,
    subownerId :  new ObjectId(bodyData.subownerId)
  })

  let blockMarketList = await InternationalCasinoBlockModel.findOne({
    subownerId : new ObjectId(bodyData.subownerId)
  })

  await client.set(`InternationalCasinoBlockmarket_${bodyData.subownerId}` , JSON.stringify(blockMarketList))

  if (res) {
      return SendResponse(res, "success", "international casino provider update successfully done");
  } 
  
  return true
}


const getInternationalCasinoBlockMarket = async (req, res) => {
  let bodyData = req.body;
  const currentUser = req.loggedInUser;
  if (currentUser.userType != "owner") {
    return SendResponse(res, "error", "not Allowed");
  }
  
  let blockMarketList = await client.get(`InternationalCasinoBlockmarket_${bodyData.subownerId}`)
  if (!blockMarketList) {
      blockMarketList = await InternationalCasinoBlockModel.findOne({
      subownerId : new ObjectId(bodyData.subownerId)
      })
    if (!blockMarketList) {
      blockMarketList = {}
    }
    await client.set(`InternationalCasinoBlockmarket_${bodyData.subownerId}` , JSON.stringify(blockMarketList))
  } else {
    blockMarketList = JSON.parse(blockMarketList)
  }
  if (res) {
      return SendResponse(res, "success", "" , blockMarketList);
  } else {
    return blockMarketList
  }
}

const getUndeclareBetsListGroupwise = async (req, res) => {
  let bodyData = req.body;
  let where = {
        isDeclare: 0,
        isDeleted: 0,
  }
  
  if(bodyData.sportsId){
    where.sportsId = bodyData.sportsId
  }

  if(bodyData.fromDate && bodyData.toDate){
     where.date = await dateWhereCond(bodyData.fromDate, bodyData.toDate);
  }

  let idGroup = bodyData.sportIdWise ? "$sportsId" : "$marketId"
  let oddsBetsListAgg = [
    {
      $match: where
    },
    {
      $group: {
        _id: idGroup,
        totalBets: { $sum: 1 },
        matchName: { $first: "$matchName" },
        totalAmount: { $sum: "$amount" },
        sportsId: { $first: "$sportsId" },
        eventId: { $first: "$eventId" },
        lastTiming: { $last: "$createdAt" },
      }
    },
    {
      $sort: { _id: 1 }
    }
  ];

  var resData = await oddsBetsList.aggregate(oddsBetsListAgg);
  if (res) {
      return SendResponse(res, "success", "" , resData);
  } else {
    return resData
  }
}


const diamondDepositWithdraw = async (req, res) => {
  try {
    let bodyData = req.body
    const loginData = req.loggedInUser;
    let userId = bodyData.userId
    let isCash = false
    if (bodyData.isCash) {
      isCash = bodyData.isCash
    }
    let userWhere = await whereHelper(loginData, {
      userId: new ObjectId(userId),
      status: 1,
      isDeleted: false,
    })

    let settingData = await getSettingData()
    
   

    let userData = await UserModel.findOne(
      userWhere,
      {
        creatorId: 1,
        userType: 1,
        username: 1,
        coins: 1,
        name: 1,
        userId: 1,
        userId: 1,
        clientId: 1,
        agentId: 1,
        superagentId: 1,
        masterId: 1,
        subadminId: 1,
        adminId: 1,
        superadminId: 1,
        subownerId: 1,
        ownerId: 1,
        creatorShareData: 1,
        exposure: 1,
        creditReference: 1,
        status:1
      }
    );

    if (!userData) {
      return SendResponse(res, "error", "user Not Found");
    }

    if (!userData.status) {
      return SendResponse(res, "error", "User Is Inactive Please Active First");
    }

    let creatorId = userData.creatorId
    
    let creatorData = await UserModel.findOne(
      {
        userId: new ObjectId(creatorId)
      },
      {
        creatorId: 1,
        userType: 1,
        username: 1,
        coins: 1,
        name: 1,
        userId: 1,
        userId: 1,
        clientId: 1,
        agentId: 1,
        superagentId: 1,
        masterId: 1,
        subadminId: 1,
        adminId: 1,
        superadminId: 1,
        subownerId: 1,
        ownerId: 1,
        creatorShareData: 1,
        creditReference: 1,
      }
    );

     if (settingData.isTransactionPassword && settingData.isTransactionPassword == true) {
        let transactionPassword = bodyData?.transactionPassword
        if (!transactionPassword) {
          return returnResponse(res ,"error", "Transaction Password Is required");
        }
        const isTransactionPasswordCorrect =  await checkUserTransactionPassword(creatorData.userId , transactionPassword,
          creatorData.transactionPassword)
        if (!isTransactionPasswordCorrect) {
          return returnResponse(res , "error", "Transaction Password Is Wrong");
        }
     }
    
    let userCreditReffrence = userData?.creditReference ? userData?.creditReference : 0
  
    let coins = Number(bodyData.coins)
    let userCoins = userData?.coins ? userData?.coins : 0 
    let creatorCoins = creatorData?.coins ? creatorData?.coins : 0 
    const updateCoinsWithoutSign = Math.abs(coins);

    if (coins < 0 && updateCoinsWithoutSign > userCreditReffrence) {
      return SendResponse(
        res,
        "error",
        `Maximum ${userCreditReffrence} coins can be debited from user: ${userData.username}`
      );
    }


    if (coins < 0 && updateCoinsWithoutSign > userCoins) {
      return SendResponse(
        res,
        "error",
        `Maximum ${userCoins} coins can be debited from user: ${userData.username}`
      );
    }


    if (coins > 0 && coins > creatorCoins) {
      return SendResponse(
        res,
        "error",
        `Maximum ${creatorCoins} coins can be deposited ! insufficient Balance`
      );
    }

 
    let creatorDepositWithdrawType = `chips deposit to ${userData.username} by ${loginData.username}`;
    const creatorUsertypeId = `${creatorData.userType}Id`;
    let creatorCoinsUpdated = coins * -1;
    if (creatorCoinsUpdated > 0) {
      creatorDepositWithdrawType = `chips withdraw from ${userData.username} by ${loginData.username}`;
    }
    let creatorTransactionLog = {
      userId: userData.creatorId,
      userType: creatorCoins.userType,
      amount: creatorCoinsUpdated,
      overallType: "depositWithdraw",
      remarks: `${creatorDepositWithdrawType}`,
      [creatorUsertypeId]: userData.creatorId,
      userType: creatorData.userType,
      isDeclare: 1,
    }

    const UsertypeId = `${userData.userType}Id`;
    let userDepositWithdrawType = `chips deposit to ${userData.username} by ${loginData.username}`;
     if (coins < 0) {
        userDepositWithdrawType = `withdraw from  ${userData.username} by ${loginData.username}`;
    }
    let userTransactionLog = {
      userId,
      amount: coins,
      overallType: "depositWithdraw",
      userType: userData.userType,
      remarks: `${userDepositWithdrawType}`,
      [UsertypeId]: userData.userId,
      isDeclare: 1,
    }


    let creatorRemarkCrick = `chips [${creatorCoinsUpdated > 0 ? " Withdraw From" : "Deposit To"
        }  ${userData.username} by ${creatorData.username} of ${Math.abs(creatorCoinsUpdated)}- (${_date_time()})]`;

    let userRemarkCrick = `chips [${coins < 0 ? "Withdraw From" : "Deposit To"
            }  ${userData.username} by ${creatorData.username} of ${Math.abs(coins)} - (${_date_time()})]`;
    
      let crickCreatorTransaction = {
        amount: creatorCoinsUpdated,
        [creatorData.userType + "ProfitLoss"]: creatorCoinsUpdated,
        transactionType: "depositWithdrawal",
        remarks: bodyData.remark ? `${bodyData.remark} (${_date_time()})` : userRemarkCrick,
        userId: userData.creatorId,
        userType: creatorData.userType,
        creatorId: userData.creatorId,
        [creatorData.userType + "Id"]: userData.creatorId,
        [`${creatorData.userType}ProfitLoss`]: creatorCoinsUpdated,
        isCash: isCash
      };
    

     let crickUserTransaction = {
        amount: coins,
        transactionType: "depositWithdrawal",
        remarks: bodyData.remark ? `${bodyData.remark} (${_date_time()})` : creatorRemarkCrick,
        userId: userData.userId,
        userType: userData.userType,
        creatorId: userData.creatorId,
        [userData.userType + "Id"]: userData.userId,
        [`${userData.userType}ProfitLoss`]: coins,
      };


    await Promise.all([
        TransactionLogModel.create(creatorTransactionLog),
        TransactionLogModel.create(userTransactionLog),
        crickTransaction.create(crickCreatorTransaction),
        crickTransaction.create(crickUserTransaction)
     ])

    await Promise.all([
      transactionHelper.updateCoinsTbl(userData.creatorId, creatorData.userType),
      transactionHelper.updateCoinsTbl(userId, userData.userType)
    ])
  
    return SendResponse(res, "success", ` Chips ${coins < 0 ? " Withdraw From" : "Deposit To"} ${userData.username} Successfully`);

  } catch (error) {
    console.log(error, "error")
  }

}

const diamondSettlement = async (req, res) => {
  try {
    let bodyData = req.body
    const loginData = req.loggedInUser;
    let userId = bodyData.userId
    let isCash = true
    let settingData = await getSettingData()
  
    let userWhere = await whereHelper(loginData, {
      userId: new ObjectId(userId),
      status: 1,
      isDeleted: false,
    })

    let userData = await UserModel.findOne(
      userWhere,
      {
        creatorId: 1,
        userType: 1,
        username: 1,
        coins: 1,
        name: 1,
        userId: 1,
        userId: 1,
        clientId: 1,
        agentId: 1,
        superagentId: 1,
        masterId: 1,
        subadminId: 1,
        adminId: 1,
        superadminId: 1,
        subownerId: 1,
        ownerId: 1,
        creatorShareData: 1,
        exposure: 1,
        status: 1,
        creditReference: 1,
      }
    );

    if (!userData) {
      return SendResponse(res, "error", "user Not Found");
    }

    if (!userData.status) {
      return SendResponse(res, "error", "User Is Inactive Please Active First");
    }

    let creatorId = userData.creatorId

    if (loginData.userId != creatorId) {
      return SendResponse(res, "error", "only creator can do settlement please login by upperline");
    }


    let creatorData = await UserModel.findOne(
      {
        userId: new ObjectId(creatorId)
      },
      {
        creatorId: 1,
        userType: 1,
        username: 1,
        coins: 1,
        name: 1,
        userId: 1,
        userId: 1,
        clientId: 1,
        agentId: 1,
        superagentId: 1,
        masterId: 1,
        subadminId: 1,
        adminId: 1,
        superadminId: 1,
        subownerId: 1,
        ownerId: 1,
        creatorShareData: 1,
        creditReference: 1,
      }
    );


    if (settingData.isTransactionPassword && settingData.isTransactionPassword == true) {
        let transactionPassword = bodyData?.transactionPassword
        if (!transactionPassword) {
          return returnResponse(res ,"error", "Transaction Password Is required");
        }
        const isTransactionPasswordCorrect =  await checkUserTransactionPassword(creatorData.userId , transactionPassword,
          creatorData.transactionPassword)
        if (!isTransactionPasswordCorrect) {
          return returnResponse(res , "error", "Transaction Password Is Wrong");
        }
    }


    let [userCashCredit, creatorCashCredit] = await Promise.all([
      userDepsitSettlementData(userData.userId, userData.userType),
      userDepsitSettlementData(userData.creatorId ,  creatorData.userType)
    ])

    userCashCredit = userCashCredit[0] ?  userCashCredit[0] : {}
    creatorCashCredit = creatorCashCredit[0] ? creatorCashCredit[0] : {}
    

    let userTotalSettlementAmountByParent= userCashCredit.totalSettlementAmountByParent ? userCashCredit.totalSettlementAmountByParent : 0
    let userTotalProfitLossClientOrSettlement = userCashCredit.totalProfitLossClientOrSettlement ? userCashCredit.totalProfitLossClientOrSettlement : 0
    let totalSettledAmount = userTotalProfitLossClientOrSettlement + userTotalSettlementAmountByParent



    let coins = Number(bodyData.amount)
    if (!coins || coins == 0) {
      return SendResponse(
          res,
          "error",
          `amount value can not be zero`
      );
    }
    
    let updateCoins = -1 * coins
    const updateCoinsWithoutSign = Math.abs(updateCoins);
    const totalSettledAmountWithoutSign = Math.abs(totalSettledAmount);

    let userCoins = userData?.coins ? userData?.coins : 0 
    let creatorCoins = creatorData?.coins ? creatorData?.coins : 0 


    if (coins < 0) {

      if (updateCoins > totalSettledAmountWithoutSign) {
          return SendResponse(
          res,
          "error",
          `Maximum ${totalSettledAmountWithoutSign} coins can be settled from user: ${userData.username}`
        );
      }

      if (updateCoins > creatorCoins) {
          return SendResponse(
          res,
          "error",
          `you dont have balance to settle this amount please contact your upline`
        );
      }
    }


    let availableBalance = userData.coins

    if (coins > 0) {

      if (coins > totalSettledAmountWithoutSign) {
        return SendResponse(
          res,
          "error",
          `Maximum ${totalSettledAmountWithoutSign} coins can be settled from user: ${userData.username}`
        );
      }
      
      if (updateCoins > userCoins) {
          return SendResponse(
          res,
          "error",
          `you dont have balance to settle this amount maximum you can settle amount is ${userCoins} of this user`
        );
      }

       if (coins > availableBalance) {
                     return SendResponse(
                     res,
                     "error",
                       `maximum amount can settle ${availableBalance} for user ${userData.username}`
                   );
       }

    }

    let creatorDepositWithdrawType = `Settlement deposit to ${userData.username}`;
    let userDepositWithdrawType = `settlement deposit to ${userData.username}`;
    let userStatementStatus = "deposit";

    const creatorUsertypeId = `${creatorData.userType}Id`;
    let creatorCoinsUpdated = coins;
    if (creatorCoinsUpdated > 0) {
      creatorDepositWithdrawType = `Settlement withdraw for  ${userData.username}`;
    }


    let creatorTransactionLog = {
      amount: coins,
      userId: userData.creatorId,
      userType: creatorData.userType,
      overallType: "depositWithdraw",
      remarks: `${creatorDepositWithdrawType}`,
      ownerId: creatorData.ownerId,
      subownerId: creatorData.subownerId,
      superadminId: creatorData.superadminId,
      adminId: creatorData.adminId,
      subadminId: creatorData.subadminId,
      masterId: creatorData.masterId,
      superagentId: creatorData.superagentId,
      agentId: creatorData.agentId,
      clientId: creatorData.clientId,
      isDeclare: 1,
      isCash: 1,
    }

    const UsertypeId = `${userData.userType}Id`;

     if (updateCoins < 0) {
      userDepositWithdrawType = `settlment withdraw from  ${userData.username}`;
      userStatementStatus = "settlement withdraw";
     }
    
     let userTransactionLog = {
      userId,
      amount: updateCoins,
      overallType: "depositWithdraw",
      userType: userData.userType,
      remarks: `${userDepositWithdrawType}`,
      ownerId: userData.ownerId,
      subownerId: userData.subownerId,
      superadminId: userData.superadminId,
      adminId: userData.adminId,
      subadminId: userData.subadminId,
      masterId: userData.masterId,
      superagentId: userData.superagentId,
      agentId: userData.agentId,
      clientId: userData.clientId,
      isDeclare: 1,
      isCash: 1,
    }
    

    let userCrickRemark = `${bodyData?.remark ? bodyData?.remark + "- " : ""}Settlement for  ${userData.username} by ${loginData.username} of ${Math.abs(coins)} (${_date_time()})]`;

      let userCrickTransactionLog = {
        amount: updateCoins,
        transactionType: "ledger",
        remarks: userCrickRemark,
        userId: userData.userId,
        userType: userData.userType,
        ownerId: userData.ownerId,
        subownerId: userData.subownerId,
        superadminId: userData.superadminId,
        adminId: userData.adminId,
        subadminId: userData.subadminId,
        masterId: userData.masterId,
        superagentId: userData.superagentId,
        agentId: userData.agentId,
        clientId: userData.clientId,
        creatorId: userData.creatorId,
        [`${userData.userType}ProfitLoss`]: updateCoins,
        [`${userData.userType}LedgerAmount`]: updateCoins,
        isCash: true
      };
    
  
      let creatorCrickRemark = `${bodyData?.remark ? bodyData?.remark + "- " : ""}Settlement for  ${userData.username} by ${loginData.username} of ${Math.abs(coins)} (${_date_time()})]`;

      let creatorCrickTransactionLog = {
        amount: coins,
        transactionType: "ledger",
        remarks: creatorCrickRemark,
        userId: creatorData.userId,
        userType: creatorData.userType,
        ownerId: creatorData.ownerId,
        subownerId: creatorData.subownerId,
        superadminId: creatorData.superadminId,
        adminId: creatorData.adminId,
        subadminId: creatorData.subadminId,
        masterId: creatorData.masterId,
        superagentId: creatorData.superagentId,
        agentId: creatorData.agentId,
        clientId: creatorData.clientId,
        creatorId: creatorData.userId,
        [`${creatorData.userType}ProfitLoss`]: coins,
        [`${creatorData.userType}LedgerAmount`]: coins,
        isCash: true
      };
    
    
    
    // _d(userTransactionLog , "userTransactionLog")
    // _d(creatorTransactionLog, "creatorTransactionLog")
    
    // _d(userCrickTransactionLog , "userCrickTransactionLog")
    // _dx(creatorCrickTransactionLog , "creatorCrickTransactionLog")

     await Promise.all([
      crickTransaction.create(userCrickTransactionLog),
      crickTransaction.create(creatorCrickTransactionLog),
      TransactionLogModel.create(creatorTransactionLog),
      TransactionLogModel.create(userTransactionLog)
     ])
    
    await Promise.all([
      transactionHelper.updateCoinsTbl(userData.creatorId, creatorData.userType),
      transactionHelper.updateCoinsTbl(userId, userData.userType)
    ])


    return SendResponse(res, "success", "sellement Updated Successfully Done");

  } catch (error) {
    console.log(error, "error")
  }

}

const userDepsitSettlementData = async (userId, userType) => {
  let amountProfitLossType =  userType!="client" ? `$${userType}ProfitLoss` : "$amount"
  let amountLedgerType = userType != "client" ? `$${userType}LedgerAmount` : "$amount"
  
 // _d(amountLedgerType , "amountLedgerType")
  let groupUser = {
    _id: `$${userType}Id`,
    totalSettlementAmountByParent: {
      $sum: {
        $cond: [
          {
            $and: [
              { $eq: ["$transactionType", "ledger"] },
              { $eq: ["$userId", new ObjectId(userId)] },
              { $eq: ["$isCash", true] },
              { $ne: ["$creatorId", new ObjectId(userId)] },
            ],
          },
          `$amount`,
          0,
        ],
      },
    },
    totalSettlementAmountByProfitLoss:{
      $sum: {
        $cond: [
          {
            $and: [{ $eq: ["$transactionType", "profitLoss"] }],
          },
          amountLedgerType,
          0,
        ],
      },
    },
    totalProfitLoss: {
      $sum: {
        $cond: [
          {
            $and: [{ $eq: ["$transactionType", "profitLoss"] }],
          },
          amountProfitLossType,
          0,
        ],
      },
    },
    totalProfitLossClientOrSettlement: {
      $sum: {
        $cond: [
          {
            $and: [{ $eq: ["$transactionType", "profitLoss"] }],
          },
          `$amount`,
          0,
        ],
      },
    },

  }

  let userCoinsWhere = {
    [`${userType}Id`]: new ObjectId(userId)
  }

  var userResdata = await crickTransaction.aggregate([
    {
      $match: userCoinsWhere,
    },
    {
      $group: groupUser,
    },
    {
      $sort: { _id: 1 }
    }
  ]);


   return userResdata
}


let diamondBalanceSheet = async (req, res) => {
  const bodyData = req.body;
  const loggedUserData = req.loggedInUser;
  let userType = loggedUserData.userType
  let userId = loggedUserData.userId
  if (bodyData.userId && bodyData.userType) {
    userId = bodyData.userId
    userType = bodyData.userType
  }
  try {
    let query = {};
    let totalQuery = {};
    query = whereHelper(loggedUserData);
    let userData = await gettingDirectUserByUserId(userId, query)
    if (bodyData.fromDate && bodyData.toDate) {
      query.date = await dateWhereCond(bodyData.fromDate, bodyData.toDate);
    }
    let userDataObj = userData?.userDataArray
    let finalLedgerData = []
    if (bodyData.isFinalSheet) {
      isFinalSheet = bodyData.isFinalSheet
    }


    for (const [id, userData] of Object.entries(userDataObj)) {
      let fetchUserId = id
      let fetchUserType = userData.userType
      let crickWhereObj = {
        [fetchUserType + "Id"]: new ObjectId(fetchUserId),
      }


      if (bodyData.fromDate && bodyData.toDate) {
        crickWhereObj.date = await dateWhereCond(bodyData.fromDate, bodyData.toDate);
      }
      if (bodyData.gameType) {
        crickWhereObj.gameType = bodyData.gameType
      }
      if (bodyData.selectionId) {
        crickWhereObj.selectionId = bodyData.selectionId
      }
      if (bodyData.marketType) {
        crickWhereObj.marketType = bodyData.marketType
      }

      let fetchUserLedgerAmount = fetchUserType != "client" ? `${fetchUserType}LedgerAmount` : `amount`

      let crickGroup = {
        _id: `$${fetchUserType}Id`,
        userLedgerAmount: {
          $sum: {
            $cond: [
              {
                $or: [{ $eq: ["$transactionType", "profitLoss"] }],
              },
              `$${fetchUserLedgerAmount}`,
              0,
            ],
          },
        },
        userLedgerAmountClient: {
          $sum: {
            $cond: [
              {
                $or: [{ $eq: ["$transactionType", "profitLoss"] }],
              },
              `$amount`,
              0,
            ],
          },
        },
        parentCash: {
          $sum: {
            $cond: [
              {
                $and: [{ $eq: ["$transactionType", "ledger"] }, { $eq: ["$userId", new ObjectId(fetchUserId)] } , { $ne: ["$creatorId", new ObjectId(fetchUserId)] }],
              },
              `$${fetchUserLedgerAmount}`,
              0,
            ],
          },
        },
      }


     // _d(crickWhereObj , "crickWhereObj")

      let selfCrickData = await crickTransaction.aggregate([
        {
          $match: crickWhereObj,
        },
        { 
          $group: crickGroup,
        },
      ]);


     // _d(selfCrickData[0], "selfCrickData[0]")
      
      if (selfCrickData[0]) {
        let userLedgerAmount = selfCrickData[0]?.userLedgerAmount ? selfCrickData[0]?.userLedgerAmount : 0
        let parentCash = selfCrickData[0]?.parentCash ? selfCrickData[0]?.parentCash : 0
        
        let userLedgerAmountClient = selfCrickData[0]?.userLedgerAmountClient ? selfCrickData[0]?.userLedgerAmountClient : 0
        
          let pushArray = {
            balance: userLedgerAmount + parentCash,
            balanceTotalClient : userLedgerAmountClient + parentCash,
            userId: userData.userId,
            userType: userData.userType,
            username: userData.username,
            name: userData.name,
            coins: userData.coins,
            settledAmount: parentCash,
            userLedgerAmount:userLedgerAmount
          }
        
          finalLedgerData.push(pushArray)
      }
    }



    let selfWhere = {
      [userType + "Id"]: new ObjectId(userId)
    }

    if (bodyData.fromDate && bodyData.toDate) {
      selfWhere.date = await dateWhereCond(bodyData.fromDate, bodyData.toDate);
    }

    if (bodyData.gameType) {
      selfWhere.gameType = bodyData.gameType
    }

    if (bodyData.selectionId) {
      selfWhere.selectionId = bodyData.selectionId
    }

    if (bodyData.marketType) {
      selfWhere.marketType = bodyData.marketType
    }

    // let fetchUserProfitLossTypeAmount = `${userType}ProfitLoss`
    // let fetchUserLedgerTypeAmount = `${userType}LedgerAmount`

    // if (userType == "client") {
    //   fetchUserProfitLossTypeAmount = `amount`
    //   fetchUserLedgerTypeAmount = `amount`
    // }

     let fetchUserProfitLossTypeAmount = `amount`
     let  fetchUserLedgerTypeAmount = `amount`

    let crickGroup = {
      _id: `$${userType}Id`,
      marketProfitLoss: {
        $sum: {
          $cond: [
            {
              $and: [{ $eq: ["$transactionType", "profitLoss"] }, { $eq: ["$isComm", 0] },],
            },
            `$${fetchUserProfitLossTypeAmount}`,
            0,
          ],
        },
      },
    marketProfitLossClient: {
        $sum: {
          $cond: [
            {
              $and: [{ $eq: ["$transactionType", "profitLoss"] }, { $eq: ["$isComm", 0] },],
            },
            `$amount`,
            0,
          ],
        },
      },
      settlementParent: {
        $sum: {
          $cond: [
            {
              $or: [{ $eq: ["$transactionType", "profitLoss"] }],
            },
            `$${fetchUserLedgerTypeAmount}`,
            0,
          ],
        },
      },
      parentCash: {
        $sum: {
          $cond: [
            {
              $and: [{ $eq: ["$transactionType", "ledger"] }, { $eq: ["$userId", new ObjectId(userId)] }],
            },
            `$${fetchUserLedgerTypeAmount}`,
            0,
          ],
        },
      },
      myCash: {
        $sum: {
          $cond: [
            {
              $and: [{ $eq: ["$transactionType", "ledger"] }, { $eq: ["$creatorId", new ObjectId(userId)] }],
            },
            `$${fetchUserLedgerTypeAmount}`,
            0,
          ],
        },
      },
      marketCommProfitLoss: {
        $sum: {
          $cond: [
            {
              $and: [
                { $eq: ["$isComm", 1] },
                { $eq: ["$betFor", "market"] },
              ],
            },
            `$${fetchUserProfitLossTypeAmount}`,
            0,
          ],
        },
      },
      sessionCommProfitLoss: {
        $sum: {
          $cond: [
            {
              $and: [
                { $eq: ["$isComm", 1] },
                { $eq: ["$betFor", "session"] },
              ],
            },
            `$${fetchUserProfitLossTypeAmount}`,
            0,
          ],
        },
      },
    }


    let selfCrickData = await crickTransaction.aggregate([
      {
        $match: selfWhere,
      },
      {
        $group: crickGroup,
      },
    ]);


    selfCrickData.map((data) => {
      selfCrickData[0].marketProfitLoss = -1 * data.marketProfitLoss
      selfCrickData[0].marketProfitLossClient = -1 * data.marketProfitLossClient
      selfCrickData[0].sessionCommProfitLoss = -1 * data.sessionCommProfitLoss
      selfCrickData[0].marketCommProfitLoss = -1 * data.marketCommProfitLoss
      selfCrickData[0].settlementParent = -1 * (data.settlementParent + data.parentCash)
    })


    let finalReturnData = {
      downlineUserData: finalLedgerData,
      selfCrickData: selfCrickData[0] ? selfCrickData[0] : {},
    }

    return SendResponse(
      res,
      "success",
      "Ledger List fetched Successfully",
      finalReturnData
    );

  } catch (error) {
    console.log(error)
    return SendResponse(res, "error", "Ledger Error", error);
  }
};



let diamondDashboard = async (req, res) => {
  try {
      const bodyData = req.body;
      const loggedUserData = req.loggedInUser;
      let userType = loggedUserData.userType
      let userId = loggedUserData.userId
      if (bodyData.userId && bodyData.userType) {
        userId = bodyData.userId
        userType = bodyData.userType
      }
    
    let userModelquery = whereHelper(loggedUserData)

    let userResData = await UserModel.aggregate([
              {
                $match: userModelquery
              },
              {
                $group: {
                  _id: `$${userType}Id`,
                  occupiedBalance: {
                      $sum: {
                        $cond: [
                          {
                            $and: [
                              { $eq: ["$creatorId", new ObjectId(userId)] },
                              { $ne: ["$userId", new ObjectId(userId)] },
                            ],
                          },
                          `$creditReference`,
                          0,
                        ],
                      },
                  },
                  downlineAvailableBalance: {
                      $sum: {
                        $cond: [
                          {
                            $and: [
                              { $eq: ["$creatorId", new ObjectId(userId)] },
                              { $ne: ["$userId", new ObjectId(userId)] },
                            ],
                          },
                          `$coins`,
                          0,
                        ],
                      },
                  },         
                  availableBalance: {
                    $sum: {
                      $cond: [
                        { $eq: ["$userId", new ObjectId(userId)] },
                        "$coins",
                        0
                      ]
                    }
                  },
                  creditReference: {
                    $sum: {
                      $cond: [
                        { $eq: ["$userId", new ObjectId(userId)] },
                        "$creditReference",
                        0
                      ]
                    }
                  },
                }
              }
    ]);
    

    let crickWhereQuery = whereHelper(loggedUserData)
    
    let crickGroup = {
        _id: `$${userType}Id`,
        userLedgerAmountSelf: {
          $sum: {
            $cond: [
              {
                $or: [{ $eq: ["$transactionType", "profitLoss"] }],
              },
              `$${userType}LedgerAmount`,
              0,
            ],
          },
      },
      userProfitLossAmountSelf: {
          $sum: {
            $cond: [
              {
                $or: [{ $eq: ["$transactionType", "profitLoss"] }],
              },
              `$${userType}ProfitLoss`,
              0,
            ],
          },
        },
        userLedgerAmountClient: {
          $sum: {
            $cond: [
              {
                $or: [{ $eq: ["$transactionType", "profitLoss"] }],
              },
              `$amount`,
              0,
            ],
          },
        },
        settleLedger: {
          $sum: {
            $cond: [
              {
                $and: [{ $eq: ["$transactionType", "ledger"] }, { $eq: ["$userId", new ObjectId(userId)] } , { $ne: ["$creatorId", new ObjectId(userId)] }],
              },
              `$amount`,
              0,
            ],
          },
        },
      }

      let selfCrickData = await crickTransaction.aggregate([
        {
          $match: crickWhereQuery,
        },
        { 
          $group: crickGroup,
        },
      ]);

    let returnData = {}


   

    if (userResData[0]) {
      returnData.occupiedBalance = userResData[0]?.occupiedBalance
      returnData.availableBalance = userResData[0]?.availableBalance
      returnData.creditReference = userResData[0]?.creditReference
    }


    if (selfCrickData[0]) {
      returnData.userLedgerAmountSelf = selfCrickData[0]?.userLedgerAmountSelf
      returnData.userLedgerAmountClient = selfCrickData[0]?.userLedgerAmountClient
      returnData.settleLedger = selfCrickData[0]?.settleLedger
      returnData.userProfitLossAmountSelf = selfCrickData[0]?.userProfitLossAmountSelf
      returnData.finalSettlementAmountTotal = returnData?.userLedgerAmountClient + returnData?.settleLedger
    }

   returnData.allPoints = userResData[0]?.creditReference + returnData.finalSettlementAmountTotal 


  
    if (res) {
      return SendResponse(
      res,
      "success",
      "Ledger List fetched Successfully",
      returnData
    );
    } else {
      return returnData
    }

    

  } catch (error) {
    console.log(error)
    return SendResponse(res, "error", "Ledger Error", error);
  }
};


const diamondAccountStatement = async (req, res) => {
  try {
    let bodyData = req.body;
    const loginData = req.loggedInUser;
    let where = await whereHelper(loginData);
    let userType = loginData.userType
    let userId = loginData.userId

    if (bodyData.userId) {
      userId = new ObjectId(bodyData.userId);
    }

    if (bodyData.userType) {
      userType = bodyData.userType;
    }


    if (bodyData.creatorId) {
      where.creatorId = new ObjectId(bodyData.creatorId);
    }

    if (bodyData.transactionType) {
      where.transactionType = bodyData.transactionType;
    }

    where[`${userType}Id`] = userId


    let userData = await UserModel.findOne({ userId: userId }, {
      userId :1 , creatorId :1 , creatorShareData:1
    })
   

    if (bodyData.fromDate && bodyData.toDate) {
      where.date = await dateWhereCond(bodyData.fromDate, bodyData.toDate);
    }

    if (bodyData.marketId) {
      where.marketId = bodyData.marketId
    }

    if (bodyData.marketType) {
      where.marketType = bodyData.marketType
    }

    if (bodyData.selectionId) {
      where.selectionId = bodyData.selectionId
    }

    if (bodyData.gameType) {
      where.gameType = bodyData.gameType
    }

    if (bodyData.isComm && bodyData.isComm == 1) {
      where.isComm = bodyData.isComm
    }

    
    if (bodyData.gameName && bodyData.gameName == "depositWithdrawalSettlement") {
        where = {...where , ...{
            $or: [
              { transactionType: "depositWithdrawal" },
              { transactionType: "ledger", creatorId: userId  , userId :userId }, // for downline
              { transactionType: "ledger", userId: userId  , creatorId : {$ne : userId}} // entry done by upperline
            ]
        }
      }
    } 
    else {
          if (bodyData.gameName) {
          where.gameName = bodyData.gameName
        }
    }

    


    if (bodyData.sportId) {
      where.sportId = Number(bodyData.sportId)
    }


    if (bodyData.settlementType && bodyData.settlementType == "parent") {
        where = {
            userId: userId,
            creatorId: { $ne: userId },
            transactionType : "ledger"
        }
    }

    if (bodyData.settlementType && bodyData.settlementType == "child") {
        where = {
            transactionType : "ledger",
            creatorId : { $eq: userId }
        }
    }

     if (bodyData.settlementType && bodyData.settlementType == "depositWithdrawal") {
       where = {
            [`${userType}Id`] : userId,
             userId : userId,
            transactionType : "depositWithdrawal",
            creatorId : { $eq: userId }
        }
     }
    
    
    
    
    if (userType == "client") {

  
            delete where[`${loginData.userType}Id`]
            delete where[`${userType}Id`]
            where.userId = userId
      

            where = {
              ...where, ...{
                  $or: [
                    { transactionType: "depositWithdrawal" },
                    { transactionType: "profitLoss" },
                    { transactionType: "ledger", userId: userId, creatorId: { $ne: userId } }
                  ]
              }
            }

            if (bodyData.settlementType && bodyData.settlementType == "parent") {
                where = {
                    userId: userId,
                    creatorId: { $ne: userId },
                    transactionType : "ledger"
                }
            }
            
            if (bodyData.settlementType && bodyData.settlementType == "depositWithdrawal") {
              where = {
                    userId : userId,
                    transactionType : "depositWithdrawal",
                }
            }
      
      
      
      
        if (bodyData.gameName && bodyData.gameName == "settlement") {
          where = {
              $or: [
                { transactionType: "ledger",  userId: userId }, // for downline
              ]
           }
          }
      

    }
    
  
    let group = {
      _id: {
        remarks: `$remarks`,
        marketId: `$marketId`,
      },
      userAmount: { $sum: `$amount` },
      amount: { $sum: `$amount` },
      marketId: { $first: `$marketId` },
      transactionType: { $first: `$transactionType` },
      eventId: { $first: `$eventId` },
      result: { $first: `$result` },
      isComm: { $first: `$isComm` },
      createdAt: { $first: `$createdAt` },
      date: { $first: `$date` },
      selectionId: { $first: `$selectionId` },
      transactionId: { $first: `$transactionId` },
      seriesId: { $first: `$seriesId` },
      sportId: { $first: `$sportId` },
      marketType: { $first: `$marketType` },
      creatorId: { $first: `$creatorId` },
      userId: { $first: `$userId` },
      gameType: { $first: `$gameType` },
      userType: { $first: `$userType` },
    }



  
    if (bodyData.userType == "client") {
      group._id =  {
        remarks: `$remarks`,
        marketId: `$marketId`,
        selectionId: `$selectionId`,
      }
    }



   // _d(group , "group")


    let resData = await crickTransaction.aggregate([
        {
          $match: where,
        },
        {
          $group: group,
        },
        { $sort: { createdAt : 1 } }
    ]);



    // if (bodyData.userType == "client") {
    //   resData = await crickTransaction.find(where).sort({ _id: -1 }); 
    //   resData = JSON.parse(JSON.stringify(resData))
    // }

    // resData.map((data, key) => {
    //   if ((bodyData.userType == "client" && data.transactionType == "ledger")) {
    //     resData[key].userAmount = -1 * data.userAmount
    //   }
      
    //   if ((bodyData.userType != "client" && data.transactionType == "profitLoss")) {
    //     resData[key].userAmount = data.userAmount
    //   }
    // })


        let skipUserAmount = { $sum: `$amount` }
        const openingWhere = { ...where };
        delete openingWhere.date;
        delete openingWhere.createdAt;
        const openingCutoffMs = moment
            .tz(bodyData.fromDate, ["DD-MM-YYYY", "YYYY-MM-DD", moment.ISO_8601], "Asia/Kolkata")
            .startOf("day")
            .valueOf();

          const [openingBalanceData] = await crickTransaction.aggregate([
            {
              $match: openingWhere,
            },
            {
              $match: {
                date: { $lt: openingCutoffMs },
              },
            },
            {
              $group: {
                _id: null,
                totalSkipped: skipUserAmount,
              },
            },
            {
              $project: {
                _id: 0,
                totalSkipped: { $ifNull: ["$totalSkipped", 0] },
              },
            },
          ]);
          const openingBalance = openingBalanceData?.totalSkipped || 0;

     
    return SendResponse(
      res,
      "success",
      openingBalance,
      resData
    );
  } catch (e) {
    console.log(`error in accountStatement In Crick` , e);
  }
};


// ───────────────────────── Account Statement (diamondAdmin /app/report/accountstatement) ─────────────────────────
// POST /v1/diamond/accountStatementReport
// body: { userId?        a user of my downline (a client picked in "Search By Client Name"); empty = my own statement
//         accountType?   "" all | "dw" Deposit/Withdraw | "sports" | "casino" | "thirdParty"
//         gameType?      one game (the "Game Name" box, e.g. "teen20"), fromDate / toDate "YYYY-MM-DD" (India time),
//         search?        text in the description, pageNo (1…), size (1-1000, default 25) }
// Every entry comes from crickTransaction (deposit / withdraw, every bet result, cash ledger). For the user U (type T):
//   deposit / withdraw : transactionType depositWithdrawal with userId = U        → amount (+ deposit, − withdraw)
//   bet results        : transactionType profitLoss with <T>Id = U                 → <T>ProfitLoss (U's own share)
//   cash ledger        : transactionType ledger with userId or creatorId = U       → <T>LedgerAmount
// Entries where U's amount is 0 (e.g. no share in that bet) are left out.
// Answer: { openingBalance (before fromDate), totalCredit, totalDebit, total, pageNo, size, list: newest first with
//           closing = balance after that entry, fromTo for deposit / withdraw ("SA100 → A100"), gameTypes (for the Game Name box) }
const STATEMENT_TYPES = ["owner", "subowner", "superadmin", "admin", "subadmin", "master", "superagent", "agent", "client"];
// typed search text is matched as plain text, never as a pattern
const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const accountStatementReport = async (req, res) => {
  try {
    const bodyData = req.body || {};
    const loginData = req.loggedInUser;

    // ── whose statement: mine, or a user of my downline (never someone else's) ──
    let target = await UserModel.findOne({ _id: new ObjectId(loginData.userId) }, { _id: 1, username: 1, userType: 1 }).lean();
    if (bodyData.userId && `${bodyData.userId}` !== `${loginData.userId}`) {
      if (!ObjectId.isValid(`${bodyData.userId}`)) return SendResponse(res, "error", "User is not valid");
      const asked = await UserModel.findOne({ _id: new ObjectId(`${bodyData.userId}`) }).lean();
      const isMine = asked && loginData.userType !== "client" && asked[`${loginData.userType}Id`] && `${asked[`${loginData.userType}Id`]}` === `${loginData.userId}`;
      if (!isMine) return SendResponse(res, "error", "This user is not in your downline");
      target = asked;
    }
    if (!target || !STATEMENT_TYPES.includes(target.userType)) return SendResponse(res, "error", "User not found");
    const userId = target._id;
    const type = target.userType;

    // ── input checks ──
    const accountType = `${bodyData.accountType || ""}`;
    if (!["", "dw", "sports", "casino", "thirdParty"].includes(accountType)) return SendResponse(res, "error", "Account Type is not valid");
    const dateText = /^\d{4}-\d{2}-\d{2}$/;
    if ((bodyData.fromDate && !dateText.test(`${bodyData.fromDate}`)) || (bodyData.toDate && !dateText.test(`${bodyData.toDate}`))) {
      return SendResponse(res, "error", "Date must be YYYY-MM-DD");
    }
    if (bodyData.fromDate && bodyData.toDate && bodyData.fromDate > bodyData.toDate) return SendResponse(res, "error", "From date cannot be after To date");
    const gameType = bodyData.gameType ? `${bodyData.gameType}`.slice(0, 40) : "";
    const search = bodyData.search ? `${bodyData.search}`.trim().slice(0, 60) : "";
    const pageNo = Math.max(1, parseInt(bodyData.pageNo, 10) || 1);
    const size = Math.min(1000, Math.max(1, parseInt(bodyData.size, 10) || 25));

    // ── which entries belong to this user, per account type ──
    const depositWithdraw = { transactionType: "depositWithdrawal", userId: userId };
    const betResults = { transactionType: "profitLoss", [`${type}Id`]: userId };
    const ledger = { transactionType: "ledger", $or: [{ userId: userId }, { creatorId: userId }] };
    let match;
    if (accountType === "dw") match = depositWithdraw;
    else if (accountType === "sports") match = { ...betResults, gameName: "sports" };
    else if (accountType === "casino") match = { ...betResults, marketType: "diamondCasino" };
    else if (accountType === "thirdParty") match = { ...betResults, marketType: "internationalCasino" };
    else match = { $or: [depositWithdraw, betResults, ledger] };
    if (gameType) match = { $and: [match, { gameType: gameType }] };
    if (search) match = { $and: [match, { remarks: { $regex: escapeRegex(search), $options: "i" } }] };

    // this user's amount of one entry
    const userAmount = {
      $switch: {
        branches: [
          { case: { $eq: ["$transactionType", "depositWithdrawal"] }, then: { $ifNull: ["$amount", 0] } },
          { case: { $eq: ["$transactionType", "profitLoss"] }, then: { $ifNull: [`$${type}ProfitLoss`, 0] } },
          { case: { $eq: ["$transactionType", "ledger"] }, then: { $ifNull: [`$${type}LedgerAmount`, 0] } },
        ],
        default: 0,
      },
    };

    // India day bounds on createdAt (the exact time of the entry)
    const fromTime = bodyData.fromDate ? moment.tz(`${bodyData.fromDate}`, "YYYY-MM-DD", "Asia/Kolkata").startOf("day").toDate() : null;
    const toTime = bodyData.toDate ? moment.tz(`${bodyData.toDate}`, "YYYY-MM-DD", "Asia/Kolkata").endOf("day").toDate() : null;
    const inRange = {};
    if (fromTime) inRange.$gte = fromTime;
    if (toTime) inRange.$lte = toTime;
    const withAmount = [{ $addFields: { userAmount: userAmount } }, { $match: { userAmount: { $ne: 0 } } }];

    // opening balance: everything of this kind before fromDate (search / game filters do not change the opening)
    const openingMatch = accountType === "dw" ? depositWithdraw : accountType === "" ? { $or: [depositWithdraw, betResults, ledger] } : match;
    const [opening] = fromTime
      ? await crickTransaction.aggregate([{ $match: { ...openingMatch, createdAt: { $lt: fromTime } } }, ...withAmount, { $group: { _id: null, sum: { $sum: "$userAmount" } } }])
      : [];
    const openingBalance = Number((opening && opening.sum) || 0);

    const skip = (pageNo - 1) * size;
    const [result] = await crickTransaction.aggregate([
      { $match: Object.keys(inRange).length ? { $and: [match, { createdAt: inRange }] } : match },
      ...withAmount,
      { $sort: { createdAt: -1, _id: -1 } },
      {
        $facet: {
          totals: [{ $group: { _id: null, count: { $sum: 1 }, sum: { $sum: "$userAmount" }, credit: { $sum: { $cond: [{ $gt: ["$userAmount", 0] }, "$userAmount", 0] } }, debit: { $sum: { $cond: [{ $lt: ["$userAmount", 0] }, "$userAmount", 0] } } } }],
          // the entries newer than this page: needed for the closing balance of the page's first row
          // (page 1 has none; MongoDB does not take $limit 0, so that case matches nothing)
          newer: skip > 0 ? [{ $limit: skip }, { $group: { _id: null, sum: { $sum: "$userAmount" } } }] : [{ $match: { _id: { $exists: false } } }],
          page: [
            { $skip: skip },
            { $limit: size },
            { $project: { userAmount: 1, remarks: 1, createdAt: 1, transactionType: 1, marketType: 1, gameType: 1, gameName: 1, marketId: 1, eventId: 1, selectionId: 1, userId: 1, creatorId: 1, isComm: 1 } },
          ],
          gameTypes: [{ $match: { gameType: { $nin: [null, ""] } } }, { $group: { _id: "$gameType" } }, { $sort: { _id: 1 } }],
        },
      },
    ]).allowDiskUse(true);

    const totals = (result && result.totals[0]) || { count: 0, sum: 0, credit: 0, debit: 0 };
    const newerSum = (result && result.newer[0] && result.newer[0].sum) || 0;
    const rows = (result && result.page) || [];

    // "from → to" of deposit / withdraw entries (who gave, who got)
    const ids = [...new Set(rows.filter((row) => row.transactionType !== "profitLoss").flatMap((row) => [row.userId, row.creatorId]).filter(Boolean).map(String))];
    const names = ids.length ? Object.fromEntries((await UserModel.find({ _id: { $in: ids.map((id) => new ObjectId(id)) } }, { username: 1 }).lean()).map((user) => [`${user._id}`, user.username])) : {};

    // closing of the newest row on this page = opening + everything in range − entries newer than this page
    let closing = openingBalance + totals.sum - newerSum;
    const round = (value) => Math.round(value * 100) / 100;
    const list = rows.map((row) => {
      const item = {
        _id: row._id,
        date: row.createdAt,
        amount: round(row.userAmount),
        credit: row.userAmount > 0 ? round(row.userAmount) : 0,
        debit: row.userAmount < 0 ? round(-row.userAmount) : 0,
        closing: round(closing),
        description: row.remarks || "",
        transactionType: row.transactionType,
        marketType: row.marketType,
        gameType: row.gameType,
        marketId: row.marketId,
        eventId: row.eventId,
        selectionId: row.selectionId,
        isComm: row.isComm,
        // (an entry of the giver's own side has creator = user: no "from → to" for it)
        fromTo: row.transactionType !== "profitLoss" && row.creatorId && row.userId && `${row.creatorId}` !== `${row.userId}` ?`${names[`${row.creatorId}`] || "-"} → ${names[`${row.userId}`] || "-"}` : "",
      };
      closing -= row.userAmount;
      return item;
    });

    return SendResponse(res, "success", "Account statement", {
      username: target.username,
      userType: type,
      openingBalance: round(openingBalance),
      totalCredit: round(totals.credit),
      totalDebit: round(-totals.debit),
      total: totals.count,
      pageNo,
      size,
      list,
      gameTypes: ((result && result.gameTypes) || []).map((item) => item._id),
    });
  } catch (error) {
    console.log("accountStatementReport error", error && error.message);
    return SendResponse(res, "error", "Something went wrong");
  }
};

// ───────────────────────── Current Bets (diamondAdmin /app/reports/currentbets) ─────────────────────────
// POST /v1/diamond/currentBets
// body: { tab: "sports" | "casino", status?: "matched" | "deleted" (sports only), betType?: "all" | "back" | "lay",
//         search?: user name / event / selection text, pageNo (1…), size (1-500, default 25) }
// Open (not yet settled) bets of my whole downline, from the 5 bet lists:
//   sports : OddsBetsList (match odds, bookmaker …; back = type L, lay = type K), FancyBetsList (back = Y, lay = N)
//   casino : CasinoBetList (diamond casino; back = betType L, lay = K), InternationalCasinoBetList (third party casino)
//            and MatkaBetList — these two have no lay side, so "lay" leaves them out
// "deleted" = sports bets that were deleted and not settled. A bet is in my downline when its <my type>Id is me.
// Answer: { totalSoda (number of bets), totalAmount (their stakes), total, pageNo, size, list: newest first }
//   row: { eventType, eventName, userName, marketName, nation, rate, amount, side "back" | "lay", date, kind }
const SPORT_NAMES = { 1: "Football", 2: "Tennis", 4: "Cricket", 9999: "Politics" };
const ODDS_MARKET_NAMES = { matchOdds: "Match Odds", bookmaker: "Bookmaker", toss: "Toss", tiedMatch: "Tied Match", completeMatch: "Completed Match" };
// typed search text is matched as plain text, never as a pattern
const plainText = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const currentBets = async (req, res) => {
  try {
    const bodyData = req.body || {};
    const loginData = req.loggedInUser;
    if (!loginData || loginData.userType === "client") return SendResponse(res, "error", "Not allowed");
    const tab = bodyData.tab === "casino" ? "casino" : "sports";
    const status = bodyData.status === "deleted" ? "deleted" : "matched";
    const betType = ["back", "lay"].includes(bodyData.betType) ? bodyData.betType : "all";
    const search = bodyData.search ? String(bodyData.search).trim().slice(0, 60) : "";
    const pageNo = Math.max(1, parseInt(bodyData.pageNo, 10) || 1);
    const size = Math.min(500, Math.max(1, parseInt(bodyData.size, 10) || 25));
    const keep = pageNo * size; // newest bets needed from each list to build this page
    const scope = { [loginData.userType + "Id"]: new ObjectId(loginData.userId) };

    // search: users of my downline whose username or name matches, or the text of the bet itself
    const pattern = search ? { $regex: plainText(search), $options: "i" } : null;
    const searchUsers = pattern ? (await UserModel.find({ ...scope, $or: [{ username: pattern }, { name: pattern }] }, { _id: 1 }).limit(500).lean()).map((user) => user._id) : [];
    const withSearch = (where, textFields, userField = "userId") => (pattern ? { ...where, $or: [{ [userField]: { $in: searchUsers } }, ...textFields.map((field) => ({ [field]: pattern }))] } : where);

    // one list: its newest bets for this page, how many there are, and the sum of their stakes
    const readList = async (kind, Model, where, amountField = "amount") => {
      const [rows, totals] = await Promise.all([
        Model.find(where).sort({ createdAt: -1, _id: -1 }).limit(keep).lean(),
        Model.aggregate([{ $match: where }, { $group: { _id: null, count: { $sum: 1 }, amount: { $sum: "$" + amountField } } }]),
      ]);
      return { kind, rows, count: (totals[0] && totals[0].count) || 0, amount: (totals[0] && totals[0].amount) || 0 };
    };

    let lists = [];
    if (tab === "sports") {
      const FancyBetsList = require("../../Models/BetsList/FancyBetsList.model");
      const base = { ...scope, isDeclare: 0, isDeleted: status === "deleted" ? 1 : 0 };
      const odds = withSearch({ ...base, ...(betType === "back" ? { type: "L" } : betType === "lay" ? { type: "K" } : {}) }, ["matchName", "teamName"]);
      const fancy = withSearch({ ...base, ...(betType === "back" ? { type: "Y" } : betType === "lay" ? { type: "N" } : {}) }, ["sessionName"]);
      lists = await Promise.all([readList("odds", oddsBetsList, odds), readList("fancy", FancyBetsList, fancy)]);
    } else {
      const CasinoBetsList = require("../../Models/BetsList/CasinoBetsList.model");
      const InternationalCasinoBetsList = require("../../Models/BetsList/InternationalCasinoBetsList.model");
      const MatkaBets = require("../../Models/Matka/MatkaBets.model");
      const casino = withSearch({ ...scope, isDeclare: 0, isDeleted: false, ...(betType === "back" ? { betType: "L" } : betType === "lay" ? { betType: "K" } : {}) }, ["casinoType", "playerName"]);
      const reads = [readList("casino", CasinoBetsList, casino)];
      if (betType !== "lay") {
        reads.push(readList("intCasino", InternationalCasinoBetsList, withSearch({ ...scope, isDeclare: false, isDeleted: false, isRollback: { $ne: true } }, ["gameName", "providerName"], "clientId"), "actualBetAmount"));
        reads.push(readList("matka", MatkaBets, withSearch({ ...scope, isDeclare: 0, isDeleted: false }, ["matkaName", "gameType"])));
      }
      lists = await Promise.all(reads);
    }

    // merge the lists newest first and cut this page
    const timeOf = (row) => new Date(row.createdAt).getTime() || 0;
    const merged = lists.flatMap((list) => list.rows.map((row) => ({ row, kind: list.kind }))).sort((x, y) => timeOf(y.row) - timeOf(x.row));
    const page = merged.slice((pageNo - 1) * size, pageNo * size);

    // names for the page: users, casino names, and the match of a fancy bet (taken from an odds bet of that event)
    const userOf = (item) => String(item.kind === "intCasino" ? item.row.clientId : item.row.userId);
    const userIds = [...new Set(page.map(userOf))].filter((id) => ObjectId.isValid(id));
    const users = Object.fromEntries((await UserModel.find({ _id: { $in: userIds.map((id) => new ObjectId(id)) } }, { username: 1 }).lean()).map((user) => [String(user._id), user.username]));
    const fancyEvents = [...new Set(page.filter((item) => item.kind === "fancy").map((item) => String(item.row.eventId)))];
    const matchNames = {};
    if (fancyEvents.length) {
      const known = await oddsBetsList.aggregate([{ $match: { eventId: { $in: fancyEvents } } }, { $group: { _id: "$eventId", matchName: { $first: "$matchName" }, sportsId: { $first: "$sportsId" } } }]);
      known.forEach((item) => { matchNames[String(item._id)] = item; });
    }
    const casinoTypes = [...new Set(page.filter((item) => item.kind === "casino").map((item) => item.row.casinoType))];
    const casinoNames = {};
    if (casinoTypes.length) {
      const DiamondCasinoList = require("../../Models/Casino/DiamondCasinoList.model");
      (await DiamondCasinoList.collection.find({ shortName: { $in: casinoTypes } }, { projection: { shortName: 1, name: 1 } }).toArray()).forEach((item) => { casinoNames[item.shortName] = item.name; });
    }

    const list = page.map((item) => {
      const { row, kind } = item;
      const common = { _id: row._id, kind, userName: users[userOf(item)] || (row.userInfo && row.userInfo.username) || "-", amount: Number(row.amount) || 0, date: new Date(row.createdAt) };
      if (kind === "odds") {
        return { ...common, eventType: SPORT_NAMES[row.sportsId] || "Sports", eventName: row.matchName || "-", marketName: ODDS_MARKET_NAMES[row.oddsType] || row.oddsType || "-", nation: row.teamName || "-", rate: row.odds, side: row.type === "K" ? "lay" : "back", isDeleted: row.isDeleted == 1 };
      }
      if (kind === "fancy") {
        const match = matchNames[String(row.eventId)] || {};
        return { ...common, eventType: SPORT_NAMES[match.sportsId] || "Cricket", eventName: match.matchName || "-", marketName: row.sessionName || "-", nation: row.run, rate: row.odds, side: row.type === "N" ? "lay" : "back", isDeleted: row.isDeleted == 1 };
      }
      if (kind === "intCasino") {
        return { ...common, amount: Number(row.actualBetAmount) || 0, eventType: "Third Party Casino", eventName: row.gameName || row.gameCode || "-", marketName: row.gameName || "-", nation: row.subProviderName || row.providerName || "-", rate: "", side: "back", roundId: row.roundId };
      }
      if (kind === "matka") {
        return { ...common, eventType: "Matka", eventName: row.matkaName || "-", marketName: row.gameType || row.betType || "-", nation: row.betNumber, rate: row.rate, side: "back" };
      }
      return { ...common, eventType: "Casino", eventName: casinoNames[row.casinoType] || row.casinoType || "-", marketName: row.casinoType, nation: row.playerName || row.betFor || "-", rate: row.odds, side: row.betType === "K" ? "lay" : "back", roundId: row.roundId };
    });

    const totalSoda = lists.reduce((sum, list) => sum + list.count, 0);
    const totalAmount = Math.round(lists.reduce((sum, list) => sum + list.amount, 0) * 100) / 100;
    return SendResponse(res, "success", "Current bets", { totalSoda, totalAmount, total: totalSoda, pageNo, size, list });
  } catch (error) {
    console.log("currentBets error", error && error.message);
    return SendResponse(res, "error", "Something went wrong");
  }
};

// ───────────────────────── Secure Auth (diamondAdmin /app/secureAuthVerification) ─────────────────────────
// POST /v1/diamond/secureAuthSetup { password }
// The admin's "Enable Using Google Auth" asks for the login password first (like the reference site), then shows the QR.
// After the password matches, this hands over to the same setup the client site uses (SecureAuth.service appSetup:
// QR kept aside 10 minutes; nothing is switched on until secureAuth/app/verify gets a valid code).
// Status, verify and switching off stay on the existing secureAuth/status, secureAuth/app/verify, secureAuth/disable.
// Wrong passwords: 5 per 15 minutes per account, then refused. A multi login can not call this (Helpers/MultiLoginGuard.js).
const secureAuthSetup = async (req, res) => {
  try {
    const loginData = req.loggedInUser;
    const password = req.body && req.body.password ? String(req.body.password) : "";
    if (!loginData || !loginData.userId) return SendResponse(res, "Unauthorized", "Unauthorized");
    if (loginData.isDemoClient) return SendResponse(res, "error", "Not available for demo ID");
    if (!password) return SendResponse(res, "error", "Please enter your login password");

    const wrongKey = `diamond:secureAuthSetup:wrong:${loginData.userId}`;
    const tries = Number(await client.get(wrongKey).catch(() => 0)) || 0;
    if (tries >= 5) return SendResponse(res, "error", "Too many wrong passwords. Try again after 15 minutes.");
    const user = await UserModel.findOne({ _id: new ObjectId(loginData.userId) }, { password: 1 }).lean();
    const matched = user && user.password ? await require("bcrypt").compare(password, user.password) : false;
    if (!matched) {
      const count = await client.incr(wrongKey).catch(() => 0);
      if (count === 1) await client.expire(wrongKey, 900).catch(() => {});
      return SendResponse(res, "error", "Invalid password");
    }
    await client.del(wrongKey).catch(() => {});

    const result = await require("../../Services/User/SecureAuth.service").appSetup(loginData);
    return SendResponse(res, result.status, result.message, result.data);
  } catch (error) {
    console.log("secureAuthSetup error", error && error.message);
    return SendResponse(res, "error", "Something went wrong");
  }
};

// ───────────────────────── Game Report (diamondAdmin /app/reports/gamereport) ─────────────────────────
// Settled sports results of my downline, from crickTransaction (transactionType profitLoss, gameName sports).
//   type: "" all | "match" (match odds, bookmaker, toss … = every market that is not fancy) | "fancy"
//   dates: fromDate / toDate "YYYY-MM-DD", India days on createdAt
// POST /v1/diamond/gameReportList { fromDate, toDate, type }          → the "Game List" box: [{ eventId, eventName, entries }]
// POST /v1/diamond/gameReport { fromDate, toDate, type, eventId?, report: "client" | "master" }
//   client : one row per client of my downline  — amount = that client's profit / loss in the chosen game(s)
//   master : one row per user directly under me — amount = the profit / loss of all clients under that user
//   (amount is the client side: + the clients won, − they lost; commission entries are included)
//   → { list: [{ name, username, userType, amount }], total }
const gameReportWhere = async (loginData, bodyData) => {
  if (!loginData || loginData.userType === "client") return { error: "Not allowed" };
  const type = `${bodyData.type || ""}`;
  if (!["", "match", "fancy"].includes(type)) return { error: "Type is not valid" };
  const dateText = /^\d{4}-\d{2}-\d{2}$/;
  if (!dateText.test(`${bodyData.fromDate || ""}`) || !dateText.test(`${bodyData.toDate || ""}`)) return { error: "From and To dates are required (YYYY-MM-DD)" };
  if (bodyData.fromDate > bodyData.toDate) return { error: "From date cannot be after To date" };
  const where = {
    transactionType: "profitLoss",
    gameName: "sports",
    [`${loginData.userType}Id`]: new ObjectId(loginData.userId),
    createdAt: {
      $gte: moment.tz(`${bodyData.fromDate}`, "YYYY-MM-DD", "Asia/Kolkata").startOf("day").toDate(),
      $lte: moment.tz(`${bodyData.toDate}`, "YYYY-MM-DD", "Asia/Kolkata").endOf("day").toDate(),
    },
  };
  if (type === "match") where.marketType = { $ne: "fancy" };
  if (type === "fancy") where.marketType = "fancy";
  return { where };
};

const gameReportList = async (req, res) => {
  try {
    const { error, where } = await gameReportWhere(req.loggedInUser, req.body || {});
    if (error) return SendResponse(res, "error", error);
    const games = await crickTransaction.aggregate([
      { $match: where },
      { $group: { _id: "$eventId", eventName: { $max: "$eventName" }, entries: { $sum: 1 }, last: { $max: "$createdAt" } } },
      { $sort: { last: -1 } },
      { $limit: 1000 },
    ]);
    const list = games.filter((game) => game._id).map((game) => ({ eventId: game._id, eventName: game.eventName || `Event ${game._id}`, entries: game.entries }));
    return SendResponse(res, "success", "Game list", { list });
  } catch (error) {
    console.log("gameReportList error", error && error.message);
    return SendResponse(res, "error", "Something went wrong");
  }
};

const gameReport = async (req, res) => {
  try {
    const bodyData = req.body || {};
    const loginData = req.loggedInUser;
    const { error, where } = await gameReportWhere(loginData, bodyData);
    if (error) return SendResponse(res, "error", error);
    if (bodyData.eventId) where.eventId = `${bodyData.eventId}`.slice(0, 40);
    const report = bodyData.report === "master" ? "master" : "client";
    const round = (value) => Math.round((Number(value) || 0) * 100) / 100;

    let rows = [];
    if (report === "client") {
      const grouped = await crickTransaction.aggregate([
        { $match: where },
        { $group: { _id: "$clientId", amount: { $sum: { $ifNull: ["$clientProfitLoss", 0] } } } },
      ]);
      const users = await UserModel.find({ _id: { $in: grouped.map((row) => row._id).filter(Boolean) } }, { username: 1, name: 1, userType: 1 }).lean();
      const byId = Object.fromEntries(users.map((user) => [`${user._id}`, user]));
      rows = grouped.map((row) => ({ user: byId[`${row._id}`], amount: row.amount }));
    } else {
      // the users directly under me, grouped by their type (a level can be skipped, e.g. owner → master)
      const children = await UserModel.find({ creatorId: new ObjectId(loginData.userId), isDeleted: { $ne: true } }, { username: 1, name: 1, userType: 1 }).lean();
      const types = [...new Set(children.map((child) => child.userType))];
      for (const childType of types) {
        const ids = children.filter((child) => child.userType === childType).map((child) => child._id);
        const grouped = await crickTransaction.aggregate([
          { $match: { ...where, [`${childType}Id`]: { $in: ids } } },
          { $group: { _id: `$${childType}Id`, amount: { $sum: { $ifNull: ["$clientProfitLoss", 0] } } } },
        ]);
        grouped.forEach((row) => rows.push({ user: children.find((child) => `${child._id}` === `${row._id}`), amount: row.amount }));
      }
    }

    const list = rows
      .filter((row) => row.user && round(row.amount) !== 0)
      .map((row) => ({ username: row.user.username, name: row.user.name ? `${row.user.name} (${row.user.username})` : row.user.username, userType: row.user.userType, amount: round(row.amount) }))
      .sort((first, second) => first.username.localeCompare(second.username));
    const total = round(list.reduce((sum, row) => sum + row.amount, 0));
    return SendResponse(res, "success", "Game report", { report, list, total });
  } catch (error) {
    console.log("gameReport error", error && error.message);
    return SendResponse(res, "error", "Something went wrong");
  }
};

// ───────────────────────── Total Profit Loss (diamondAdmin /app/reports/totalprofitloss) ─────────────────────────
// POST /v1/diamond/totalProfitLoss
// body: { userId?  a client / user of my downline ("Search By Client Name"); empty = my own,
//         fromDate, toDate "YYYY-MM-DD" (India days), type?: "all" | "sports" | "casino" | "thirdParty" }
// Settled results from crickTransaction (transactionType profitLoss) for the user U (type T); the amount is U's own:
// <T>ProfitLoss (a client: its profit / loss, an agent: its share). Three blocks, one row per:
//   sports     : match (eventId)               — name = match, gameType = sport (Cricket …)
//   casino     : diamond casino (gameType)     — name = the casino's name
//   thirdParty : game of the international casino bets (InternationalCasinoBetList) — name = game, gameType = provider
// Opening / Closing run through each block: the block starts at U's profit / loss of that block before fromDate,
// each row adds its own (rows oldest first, by their first entry). Rows whose amount is 0 are left out.
// Answer: { username, sports: [...], casino: [...], thirdParty: [...] }  row: { name, gameType, opening, closing, profitLoss }
const totalProfitLoss = async (req, res) => {
  try {
    const bodyData = req.body || {};
    const loginData = req.loggedInUser;
    if (!loginData || loginData.userType === "client") return SendResponse(res, "error", "Not allowed");

    // whose report: mine, or a user of my downline (never someone else's)
    let target = await UserModel.findOne({ _id: new ObjectId(loginData.userId) }, { username: 1, userType: 1 }).lean();
    if (bodyData.userId && `${bodyData.userId}` !== `${loginData.userId}`) {
      if (!ObjectId.isValid(`${bodyData.userId}`)) return SendResponse(res, "error", "User is not valid");
      const asked = await UserModel.findOne({ _id: new ObjectId(`${bodyData.userId}`) }).lean();
      if (!asked || !asked[`${loginData.userType}Id`] || `${asked[`${loginData.userType}Id`]}` !== `${loginData.userId}`) {
        return SendResponse(res, "error", "This user is not in your downline");
      }
      target = asked;
    }
    if (!target) return SendResponse(res, "error", "User not found");

    const type = ["sports", "casino", "thirdParty"].includes(bodyData.type) ? bodyData.type : "all";
    const dateText = /^\d{4}-\d{2}-\d{2}$/;
    if (!dateText.test(`${bodyData.fromDate || ""}`) || !dateText.test(`${bodyData.toDate || ""}`)) return SendResponse(res, "error", "Select the date range");
    if (bodyData.fromDate > bodyData.toDate) return SendResponse(res, "error", "From date cannot be after To date");
    const fromTime = moment.tz(`${bodyData.fromDate}`, "YYYY-MM-DD", "Asia/Kolkata").startOf("day").toDate();
    const toTime = moment.tz(`${bodyData.toDate}`, "YYYY-MM-DD", "Asia/Kolkata").endOf("day").toDate();

    const amountField = `$${target.userType}ProfitLoss`;
    const mine = { transactionType: "profitLoss", [`${target.userType}Id`]: target._id };
    // sports and casino come from crickTransaction; third party from the InternationalCasinoBetList (below)
    const BLOCKS = {
      sports: { match: { gameName: "sports" }, key: "$eventId" },
      casino: { match: { marketType: "diamondCasino" }, key: "$gameType" },
    };
    const round = (value) => Math.round((Number(value) || 0) * 100) / 100;

    // casino short names -> their names, for the casino block
    const casinoNames = {};
    const result = { username: target.username, sports: [], casino: [], thirdParty: [] };
    for (const [block, config] of Object.entries(BLOCKS)) {
      if (type !== "all" && type !== block) continue;
      const where = { ...mine, ...config.match };
      const [before, rows] = await Promise.all([
        crickTransaction.aggregate([{ $match: { ...where, createdAt: { $lt: fromTime } } }, { $group: { _id: null, sum: { $sum: { $ifNull: [amountField, 0] } } } }]),
        crickTransaction.aggregate([
          { $match: { ...where, createdAt: { $gte: fromTime, $lte: toTime } } },
          { $group: { _id: config.key, amount: { $sum: { $ifNull: [amountField, 0] } }, eventName: { $max: "$eventName" }, gameType: { $max: "$gameType" }, first: { $min: "$createdAt" } } },
          { $sort: { first: 1 } },
        ]),
      ]);
      if (block === "casino") {
        const DiamondCasinoList = require("../../Models/Casino/DiamondCasinoList.model");
        const shorts = rows.map((row) => row._id).filter(Boolean);
        if (shorts.length) (await DiamondCasinoList.collection.find({ shortName: { $in: shorts } }, { projection: { shortName: 1, name: 1 } }).toArray()).forEach((item) => { casinoNames[item.shortName] = item.name; });
      }
      let running = round(before[0] && before[0].sum);
      for (const row of rows) {
        const profitLoss = round(row.amount);
        if (profitLoss === 0) continue;
        const name = block === "sports" ? row.eventName || `Event ${row._id}` : block === "casino" ? casinoNames[row._id] || row._id || "-" : row._id || "-";
        result[block].push({ name, gameType: block === "sports" ? row.gameType || "-" : row._id || "-", opening: running, closing: round(running + profitLoss), profitLoss });
        running = round(running + profitLoss);
      }
    }

    // Third party: straight from the international casino bets (crickTransaction does not have every provider's results).
    // A settled bet (isDeclare true, not rolled back) won / lost creditAmount − debitAmount. That is the client's side,
    // also when an agent looks at its own report (the bet list has no share of the upline). One row per game.
    if (type === "all" || type === "thirdParty") {
      const InternationalCasinoBetsList = require("../../Models/BetsList/InternationalCasinoBetsList.model");
      const where = { [target.userType === "client" ? "clientId" : `${target.userType}Id`]: target._id, isDeclare: true, isRollback: { $ne: true }, isDeleted: { $ne: true } };
      const betResult = { $subtract: [{ $ifNull: ["$creditAmount", 0] }, { $ifNull: ["$debitAmount", 0] }] };
      const [before, rows] = await Promise.all([
        InternationalCasinoBetsList.aggregate([{ $match: { ...where, createdAt: { $lt: fromTime } } }, { $group: { _id: null, sum: { $sum: betResult } } }]),
        InternationalCasinoBetsList.aggregate([
          { $match: { ...where, createdAt: { $gte: fromTime, $lte: toTime } } },
          { $group: { _id: { game: { $ifNull: ["$gameName", "$gameCode"] }, provider: "$providerName" }, amount: { $sum: betResult }, first: { $min: "$createdAt" } } },
          { $sort: { first: 1 } },
        ]),
      ]);
      let running = round(before[0] && before[0].sum);
      for (const row of rows) {
        const profitLoss = round(row.amount);
        if (profitLoss === 0) continue;
        result.thirdParty.push({ name: row._id.game || "-", gameType: row._id.provider || "-", opening: running, closing: round(running + profitLoss), profitLoss });
        running = round(running + profitLoss);
      }
    }
    return SendResponse(res, "success", "Total profit loss", result);
  } catch (error) {
    console.log("totalProfitLoss error", error && error.message);
    return SendResponse(res, "error", "Something went wrong");
  }
};

// ───────────────────────── User Register Detail (diamondAdmin /app/reports/userregisterdetail) ─────────────────────────
// POST /v1/diamond/userRegisterDetail
// body: { userId?  one client of my downline ("Search By Client Name"); empty = every client of my downline,
//         type: "1" all | "2" made between the dates | "3" last login between the dates,
//         fromDate / toDate "YYYY-MM-DD" (India days, for type 2 / 3), search? (username / name / mobile),
//         pageNo (1…), size (1-500, default 25) }
// One row per client (newest first):
//   agentName      : the user who made the client
//   first / last deposit date, deposit : the client's deposits (crickTransaction depositWithdrawal, amount > 0)
//   sportsBalance  : profit / loss in sports except bookmaker   (crickTransaction profitLoss, gameName sports)
//   sportBookBalance : profit / loss in bookmaker markets
//   casinoBalance  : profit / loss in diamond casino           (marketType diamondCasino)
//   thirdPartyBalance : profit / loss in third party casino    (InternationalCasinoBetList: credit − debit of settled bets)
// Answer: { total, pageNo, size, list }
const userRegisterDetail = async (req, res) => {
  try {
    const bodyData = req.body || {};
    const loginData = req.loggedInUser;
    if (!loginData || loginData.userType === "client") return SendResponse(res, "error", "Not allowed");
    const type = ["1", "2", "3"].includes(`${bodyData.type}`) ? `${bodyData.type}` : "1";
    const pageNo = Math.max(1, parseInt(bodyData.pageNo, 10) || 1);
    const size = Math.min(500, Math.max(1, parseInt(bodyData.size, 10) || 25));
    const search = bodyData.search ? `${bodyData.search}`.trim().slice(0, 40) : "";

    const where = { userType: "client", isDeleted: { $ne: true }, [`${loginData.userType}Id`]: new ObjectId(loginData.userId) };
    if (bodyData.userId) {
      if (!ObjectId.isValid(`${bodyData.userId}`)) return SendResponse(res, "error", "User is not valid");
      where._id = new ObjectId(`${bodyData.userId}`);
    }
    if (type !== "1") {
      const dateText = /^\d{4}-\d{2}-\d{2}$/;
      if (!dateText.test(`${bodyData.fromDate || ""}`) || !dateText.test(`${bodyData.toDate || ""}`)) return SendResponse(res, "error", "Select the date range");
      if (bodyData.fromDate > bodyData.toDate) return SendResponse(res, "error", "From date cannot be after To date");
      const range = {
        $gte: moment.tz(`${bodyData.fromDate}`, "YYYY-MM-DD", "Asia/Kolkata").startOf("day").toDate(),
        $lte: moment.tz(`${bodyData.toDate}`, "YYYY-MM-DD", "Asia/Kolkata").endOf("day").toDate(),
      };
      where[type === "2" ? "createdAt" : "lastLoginTime"] = range;
    }
    if (search) {
      const pattern = { $regex: search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" };
      where.$or = [{ username: pattern }, { name: pattern }, { mobile: pattern }];
    }

    const [total, clients] = await Promise.all([
      UserModel.countDocuments(where),
      UserModel.find(where, { username: 1, name: 1, mobile: 1, createdAt: 1, lastLoginTime: 1, creatorId: 1 }).sort({ createdAt: -1, _id: -1 }).skip((pageNo - 1) * size).limit(size).lean(),
    ]);
    const ids = clients.map((client) => client._id);
    const round = (value) => Math.round((Number(value) || 0) * 100) / 100;

    // everything for the clients of this page in three queries
    const InternationalCasinoBetsList = require("../../Models/BetsList/InternationalCasinoBetsList.model");
    const [creators, deposits, results, thirdParty] = ids.length ? await Promise.all([
      UserModel.find({ _id: { $in: [...new Set(clients.map((client) => `${client.creatorId}`))].filter((id) => ObjectId.isValid(id)).map((id) => new ObjectId(id)) } }, { username: 1 }).lean(),
      crickTransaction.aggregate([
        { $match: { transactionType: "depositWithdrawal", userId: { $in: ids }, amount: { $gt: 0 } } },
        { $group: { _id: "$userId", first: { $min: "$createdAt" }, last: { $max: "$createdAt" }, deposit: { $sum: "$amount" } } },
      ]),
      crickTransaction.aggregate([
        { $match: { transactionType: "profitLoss", clientId: { $in: ids } } },
        {
          $group: {
            _id: "$clientId",
            sports: { $sum: { $cond: [{ $and: [{ $eq: ["$gameName", "sports"] }, { $ne: ["$marketType", "bookmaker"] }] }, { $ifNull: ["$clientProfitLoss", 0] }, 0] } },
            sportBook: { $sum: { $cond: [{ $eq: ["$marketType", "bookmaker"] }, { $ifNull: ["$clientProfitLoss", 0] }, 0] } },
            casino: { $sum: { $cond: [{ $eq: ["$marketType", "diamondCasino"] }, { $ifNull: ["$clientProfitLoss", 0] }, 0] } },
          },
        },
      ]),
      InternationalCasinoBetsList.aggregate([
        { $match: { clientId: { $in: ids }, isDeclare: true, isRollback: { $ne: true }, isDeleted: { $ne: true } } },
        { $group: { _id: "$clientId", amount: { $sum: { $subtract: [{ $ifNull: ["$creditAmount", 0] }, { $ifNull: ["$debitAmount", 0] }] } } } },
      ]),
    ]) : [[], [], [], []];
    const byId = (list) => Object.fromEntries(list.map((item) => [`${item._id}`, item]));
    const creatorOf = byId(creators), depositOf = byId(deposits), resultOf = byId(results), thirdPartyOf = byId(thirdParty);

    const list = clients.map((client) => {
      const id = `${client._id}`;
      const deposit = depositOf[id] || {};
      const result = resultOf[id] || {};
      return {
        _id: client._id,
        username: client.username,
        name: client.name,
        agentName: (creatorOf[`${client.creatorId}`] || {}).username || "-",
        mobile: client.mobile || "-",
        createdAt: client.createdAt || null,
        lastLogin: client.lastLoginTime || null,
        firstDepositDate: deposit.first || null,
        lastDepositDate: deposit.last || null,
        deposit: round(deposit.deposit),
        sportsBalance: round(result.sports),
        sportBookBalance: round(result.sportBook),
        casinoBalance: round(result.casino),
        thirdPartyBalance: round((thirdPartyOf[id] || {}).amount),
      };
    });
    return SendResponse(res, "success", "User register detail", { total, pageNo, size, list });
  } catch (error) {
    console.log("userRegisterDetail error", error && error.message);
    return SendResponse(res, "error", "Something went wrong");
  }
};

// ───────────────────────── Casino Score (diamondAdmin super over / cricket casinos) ─────────────────────────
// POST /v1/diamond/casinoScore   body: { mid }  (the current round id of the table)
// Score of the round from the vendor API. The vendor is called at most once per 2 seconds per round:
//   - the answer is kept in Redis for 2 seconds (diamondScore:<mid>) and every other caller gets it from there
//   - a 3 second lock (diamondScore:lock:<mid>) lets only one request call the vendor when the cache runs out;
//     the others wait a little and read the cache
//   - the last good answer is kept 60 seconds (diamondScore:last:<mid>) and given when the vendor fails
// Answer: { eventid, data: { spnnation1/2, score1/2, spnrunrate1/2, spnreqrate1/2, spnmessage, activenation1/2, balls[] … } }
const CASINO_SCORE_URL = "https://vendorapi.tresting.com/v1/apiCalls?objectType=raviThapaApi&apiType=diamondScore&mid=";
const casinoScore = async (req, res) => {
  try {
    const mid = `${(req.body && req.body.mid) || ""}`.trim();
    if (!/^\d{5,20}$/.test(mid)) return SendResponse(res, "error", "Round id is not valid");
    const key = `diamondScore:${mid}`;
    const lastKey = `diamondScore:last:${mid}`;
    const lockKey = `diamondScore:lock:${mid}`;
    const readCache = async (name) => {
      const value = await client.get(name).catch(() => null);
      try { return value ? JSON.parse(value) : null; } catch (error) { return null; }
    };

    const cached = await readCache(key);
    if (cached) return SendResponse(res, "success", "Casino score", cached);

    const gotLock = await client.set(lockKey, "1", "NX", "EX", 3).catch(() => null);
    if (!gotLock) {
      // another request is calling the vendor: wait for its answer (up to about 1.5 seconds)
      for (let attempt = 0; attempt < 5; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 300));
        const fresh = await readCache(key);
        if (fresh) return SendResponse(res, "success", "Casino score", fresh);
      }
      const last = await readCache(lastKey);
      return last ? SendResponse(res, "success", "Casino score", last) : SendResponse(res, "error", "Score not available");
    }

    try {
      const axios = require("axios");
      const response = await axios.get(`${CASINO_SCORE_URL}${mid}`, { timeout: 3000 });
      const score = response && response.data;
      if (!score || !score.data) {
        const last = await readCache(lastKey);
        return last ? SendResponse(res, "success", "Casino score", last) : SendResponse(res, "error", "Score not available");
      }
      const text = JSON.stringify(score);
      await client.set(key, text, "EX", 2).catch(() => null);
      await client.set(lastKey, text, "EX", 60).catch(() => null);
      return SendResponse(res, "success", "Casino score", score);
    } catch (error) {
      console.log("casinoScore vendor error", error && error.message);
      const last = await readCache(lastKey);
      return last ? SendResponse(res, "success", "Casino score", last) : SendResponse(res, "error", "Score not available");
    } finally {
      await client.del(lockKey).catch(() => null);
    }
  } catch (error) {
    console.log("casinoScore error", error && error.message);
    return SendResponse(res, "error", "Something went wrong");
  }
};

// ───────────────────────── Casino video, all casinos at once (operating panel /app/diamondCasino) ─────────────────────────
// POST /v1/diamond/casinoVideoBulkUpdate      owner only
// body (either part or both):
//   { baseUrl: "https://stream.example.com/?id=", append: "eventId" | "casinoType", target: "1" | "2" | "3" }
//        -> every casino gets videoUrl<target> = baseUrl + its eventId (or its casino type = shortName)
//   { videoUrlType: "1" | "2" | "3" }
//        -> every casino plays that video (admin and client pick videoUrl<videoUrlType>)
// The casino cache in Redis (diamondCasinoList, diamondCasinoList_<eventId>) is cleared so the sites see it at once.
// Answer: { updated, sample: [{ eventId, shortName, url }] }
const casinoVideoBulkUpdate = async (req, res) => {
  try {
    const loginData = req.loggedInUser;
    if (!loginData || loginData.userType !== "owner") return SendResponse(res, "error", "Unauthorized Access");
    const bodyData = req.body || {};
    const baseUrl = `${bodyData.baseUrl || ""}`.trim();
    const wantsUrl = baseUrl !== "";
    const wantsType = bodyData.videoUrlType !== undefined && `${bodyData.videoUrlType}` !== "";
    if (!wantsUrl && !wantsType) return SendResponse(res, "error", "Give a video URL or a video type");

    const target = `${bodyData.target || ""}`;
    const append = `${bodyData.append || ""}`;
    const videoUrlType = `${bodyData.videoUrlType || ""}`;
    if (wantsUrl) {
      if (!/^https?:\/\/\S+$/i.test(baseUrl) || baseUrl.length > 300) return SendResponse(res, "error", "Video URL is not valid");
      if (!["1", "2", "3"].includes(target)) return SendResponse(res, "error", "Select Video 1, 2 or 3");
      if (!["eventId", "casinoType"].includes(append)) return SendResponse(res, "error", "Select what to add after the URL");
    }
    if (wantsType && !["1", "2", "3"].includes(videoUrlType)) return SendResponse(res, "error", "Video type must be 1, 2 or 3");

    const DiamondCasinoList = require("../../Models/Casino/DiamondCasinoList.model");
    const casinos = await DiamondCasinoList.collection.find({}, { projection: { eventId: 1, shortName: 1 } }).toArray();
    const operations = casinos.map((casino) => {
      const set = {};
      if (wantsUrl) set[`videoUrl${target}`] = `${baseUrl}${append === "eventId" ? casino.eventId : casino.shortName || ""}`;
      if (wantsType) set.videoUrlType = videoUrlType;
      return { updateOne: { filter: { _id: casino._id }, update: { $set: set } } };
    });
    if (operations.length) await DiamondCasinoList.collection.bulkWrite(operations, { ordered: false });

    await Promise.all(casinos.map((casino) => client.del(`diamondCasinoList_${casino.eventId}`).catch(() => null)));
    await client.del("diamondCasinoList").catch(() => null);

    const sample = wantsUrl
      ? casinos.slice(0, 3).map((casino) => ({ eventId: casino.eventId, shortName: casino.shortName, url: `${baseUrl}${append === "eventId" ? casino.eventId : casino.shortName || ""}` }))
      : [];
    return SendResponse(res, "success", `${operations.length} casinos updated`, { updated: operations.length, sample });
  } catch (error) {
    console.log("casinoVideoBulkUpdate error", error && error.message);
    return SendResponse(res, "error", "Something went wrong");
  }
};

// ───────────────────────── Casino list export / import (operating panel /app/diamondCasino) ─────────────────────────
// POST /v1/diamond/casinoListExport   owner only -> every diamond casino document (for a .json file)
// POST /v1/diamond/casinoListImport   owner only, body { casinos: [ ...documents from an export ] }
//   1. every casino is checked first (eventId, shortName, name, no eventId twice, the model's own rules);
//      one bad casino = nothing is changed
//   2. the current list is kept in Redis (diamondCasinoList:importBackup) and deleted
//   3. the imported casinos are saved; if that fails, the old list is put back from the backup
//   4. Redis: the old per-casino keys are removed, then diamondCasinoList and diamondCasinoList_<eventId> are written
// Answer: { imported, removed }
const casinoListExport = async (req, res) => {
  try {
    const loginData = req.loggedInUser;
    if (!loginData || loginData.userType !== "owner") return SendResponse(res, "error", "Unauthorized Access");
    const DiamondCasinoList = require("../../Models/Casino/DiamondCasinoList.model");
    const casinos = await DiamondCasinoList.find({}).sort({ eventId: 1 }).lean();
    return SendResponse(res, "success", `${casinos.length} casinos`, casinos);
  } catch (error) {
    console.log("casinoListExport error", error && error.message);
    return SendResponse(res, "error", "Something went wrong");
  }
};

const casinoListImport = async (req, res) => {
  try {
    const loginData = req.loggedInUser;
    if (!loginData || loginData.userType !== "owner") return SendResponse(res, "error", "Unauthorized Access");
    const list = req.body && req.body.casinos;
    if (!Array.isArray(list) || list.length === 0) return SendResponse(res, "error", "The file has no casinos");
    if (list.length > 1000) return SendResponse(res, "error", "Too many casinos in the file");

    const DiamondCasinoList = require("../../Models/Casino/DiamondCasinoList.model");
    const seen = new Set();
    const documents = [];
    for (let index = 0; index < list.length; index += 1) {
      const item = list[index];
      const where = `Casino ${index + 1}`;
      if (!item || typeof item !== "object" || Array.isArray(item)) return SendResponse(res, "error", `${where}: not a casino`);
      const eventId = Number(item.eventId);
      if (!Number.isFinite(eventId) || eventId <= 0) return SendResponse(res, "error", `${where}: eventId is missing`);
      if (!`${item.shortName || ""}`.trim() || !`${item.name || ""}`.trim()) return SendResponse(res, "error", `${where} (${eventId}): name and shortName are needed`);
      if (seen.has(eventId)) return SendResponse(res, "error", `eventId ${eventId} is in the file twice`);
      seen.add(eventId);
      const { __v, ...fields } = item;
      // keep the casino's own _id when it is a real id, so nothing that points to it changes
      if (fields._id !== undefined && !ObjectId.isValid(`${fields._id}`)) delete fields._id;
      const document = new DiamondCasinoList({ ...fields, eventId });
      // the model says priority "required: 0" (meant as not required), and casinos saved without it exist: that one
      // complaint is not a reason to refuse the file
      const invalid = document.validateSync();
      const problems = invalid ? Object.values(invalid.errors).filter((problem) => !(problem.path === "priority" && problem.kind === "required")) : [];
      if (problems.length) return SendResponse(res, "error", `${where} (${eventId}): ${problems.map((problem) => problem.message).join(", ")}`);
      documents.push(document.toObject());
    }

    // the current list, kept until the new one is in
    const oldList = await DiamondCasinoList.collection.find({}).toArray();
    await client.set("diamondCasinoList:importBackup", JSON.stringify(oldList)).catch(() => null);
    await DiamondCasinoList.collection.deleteMany({});
    try {
      await DiamondCasinoList.collection.insertMany(documents, { ordered: true });
    } catch (error) {
      console.log("casinoListImport insert error, old list put back", error && error.message);
      await DiamondCasinoList.collection.deleteMany({});
      if (oldList.length) await DiamondCasinoList.collection.insertMany(oldList, { ordered: false });
      return SendResponse(res, "error", `Import failed, the old casino list is back: ${error && error.message}`);
    }

    // Redis: drop the old casinos' keys, then save the new list and each casino
    await Promise.all(oldList.map((casino) => client.del(`diamondCasinoList_${casino.eventId}`).catch(() => null)));
    const saved = await DiamondCasinoList.find({});
    await client.set("diamondCasinoList", JSON.stringify(saved)).catch(() => null);
    await Promise.all(saved.map((casino) => client.set(`diamondCasinoList_${casino.eventId}`, JSON.stringify(casino)).catch(() => null)));
    return SendResponse(res, "success", `${saved.length} casinos imported, ${oldList.length} old removed`, { imported: saved.length, removed: oldList.length });
  } catch (error) {
    console.log("casinoListImport error", error && error.message);
    return SendResponse(res, "error", "Something went wrong");
  }
};

// ───────────────────────── Multi Login (diamondAdmin /app/multiLogin) ─────────────────────────
// Each route below only passes the request to Services/Reports/multiLogin.service.js and sends its answer.
// The service holds the rules; Helpers/MultiLoginGuard.js holds the privileges and what each one may open.
const MultiLoginService = require("../../Services/Reports/multiLogin.service");
const requestIpOf = (req) => require("request-ip").getClientIp(req) || "";

// (service function) -> express handler; service answers { status, message, data }
const multiLoginHandler = (serviceFunction) => async (req, res) => {
  try {
    const result = await serviceFunction(req.loggedInUser, req.body || {}, requestIpOf(req));
    return SendResponse(res, result.status, result.message, result.data);
  } catch (error) {
    console.log("multiLogin error", error && error.message);
    return SendResponse(res, "error", "Something went wrong");
  }
};

const multiLoginCreate = multiLoginHandler(MultiLoginService.create);
const multiLoginList = multiLoginHandler(MultiLoginService.list);
const multiLoginUpdate = multiLoginHandler(MultiLoginService.update);
const multiLoginChangeStatus = multiLoginHandler(MultiLoginService.changeStatus);
const multiLoginChangePassword = multiLoginHandler(MultiLoginService.changePassword);
const multiLoginAuthReset = multiLoginHandler(MultiLoginService.authReset);
const multiLoginMe = multiLoginHandler(MultiLoginService.me);
const multiLoginAuthSetup = multiLoginHandler(MultiLoginService.authSetup);
const multiLoginAuthVerify = multiLoginHandler(MultiLoginService.authVerify);

// login has no token yet; the token goes in the answer's "token" field, the same place as the usual login puts it
const multiLoginLogin = async (req, res) => {
  try {
    const result = await MultiLoginService.login(req.body || {}, requestIpOf(req));
    if (result.status !== "success" || !result.data || !result.data.token) {
      return SendResponse(res, result.status, result.message, result.data);
    }
    const { token, ...data } = result.data;
    return SendResponse(res, "success", result.message, data, token);
  } catch (error) {
    console.log("multiLogin login error", error && error.message);
    return SendResponse(res, "error", "Something went wrong");
  }
};
  
  module.exports = {
    casinoListExport,
    casinoListImport,
    casinoVideoBulkUpdate,
    casinoScore,
    depositWithdrawTotal,
    userListNew,
    blockInternationalCasinoProviders,
    getInternationalCasinoBlockMarket,
    getUndeclareBetsListGroupwise,
    diamondDepositWithdraw,
    diamondSettlement,
    diamondBalanceSheet,
    diamondDashboard,
    diamondAccountStatement,
    accountStatementReport,
    currentBets,
    secureAuthSetup,
    gameReportList,
    gameReport,
    totalProfitLoss,
    userRegisterDetail,
    multiLoginCreate,
    multiLoginList,
    multiLoginUpdate,
    multiLoginChangeStatus,
    multiLoginChangePassword,
    multiLoginAuthReset,
    multiLoginMe,
    multiLoginAuthSetup,
    multiLoginAuthVerify,
    multiLoginLogin,
  };
  
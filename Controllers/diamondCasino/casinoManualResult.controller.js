// Manual casino result — request validation and responses. The work is in Services/DiamondCasino/CasinoManualResult.service.js
const Joi = require("joi");
var requestIp = require("request-ip");
const { SendResponse } = require("../../Helpers/ResponseMapper");
const ManualResultService = require("../../Services/DiamondCasino/CasinoManualResult.service");

const roundIdRule = Joi.string().trim().pattern(/^[0-9A-Za-z._-]{1,40}$/).required();

const validate = (schema, bodyData, res) => {
  const { error } = Joi.object(schema).options({ abortEarly: false, allowUnknown: true }).validate(bodyData);
  if (!error) return true;
  SendResponse(res, "error", "Failed In validation", error.details.map((detail) => detail.message.replace(/\"/g, "")));
  return false;
};

// every handler: validate -> service -> response; an unexpected error never leaks details
const handler = (name, schema, work) => async (req, res) => {
  try {
    const bodyData = req.body || {};
    if (!validate(schema, bodyData, res)) return;
    const response = await work(bodyData, req.loggedInUser || {}, requestIp.getClientIp(req));
    return SendResponse(res, response.status, response.message, response.data);
  } catch (error) {
    console.log(`Something Went Wrong in casino manual result ${name}`, error);
    return SendResponse(res, "error", `Something Went Wrong in ${name}`);
  }
};

const listSchema = {
  fromDate: Joi.string().allow("", null),
  toDate: Joi.string().allow("", null),
  eventId: Joi.alternatives(Joi.number(), Joi.string().allow("")).allow(null),
  roundId: Joi.string().trim().allow("", null),
};
const resultSchema = {
  roundId: roundIdRule,
  void: Joi.boolean(),
  // one of: void (cancel the round) | cards (cards-only form) | result (full form: the provider's fields)
  cards: Joi.object({
    slots: Joi.array().items(Joi.string().allow("").max(5)).max(160),
    win: Joi.string().allow("").max(5),
    number: Joi.alternatives(Joi.number(), Joi.string().allow("").max(3)),
  }),
  result: Joi.object().pattern(Joi.string().max(30), Joi.alternatives(Joi.string().allow(""), Joi.number())),
};
const hasOneMode = (bodyData) => [bodyData.void === true, !!bodyData.cards, !!bodyData.result].filter((given) => given).length == 1;

const manualPendingRounds = handler("manualPendingRounds", listSchema, (bodyData) => ManualResultService.pendingRounds(bodyData));
const manualRoundDetail = handler("manualRoundDetail", { roundId: roundIdRule }, (bodyData) => ManualResultService.roundDetail(bodyData));
const manualProviderRetry = handler("manualProviderRetry", { roundId: roundIdRule }, (bodyData, user, ip) => ManualResultService.providerRetry(bodyData, user, ip));
const oneModeError = { status: "error", message: "Send exactly one of: void, cards, result" };
const manualPreview = handler("manualPreview", resultSchema, (bodyData, user) => (hasOneMode(bodyData) ? ManualResultService.preview(bodyData, user) : oneModeError));
const manualDeclare = handler(
  "manualDeclare",
  { ...resultSchema, previewHash: Joi.string().hex().length(64).required(), password: Joi.string().required(), remark: Joi.string().allow("").max(300), acceptWarnings: Joi.boolean() },
  (bodyData, user, ip) => (hasOneMode(bodyData) ? ManualResultService.declare(bodyData, user, ip) : oneModeError)
);
const manualHistory = handler("manualHistory", listSchema, (bodyData) => ManualResultService.history(bodyData));

module.exports = { manualPendingRounds, manualRoundDetail, manualProviderRetry, manualPreview, manualDeclare, manualHistory };

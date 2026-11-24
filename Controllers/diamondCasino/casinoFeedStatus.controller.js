// Operating panel, Diamond Casino list: is the provider sending data for this casino right now?
// Reads the casino's own cacheURL from the database (never a URL from the request) and summarises the feed.
const axios = require("axios");
const Joi = require("joi");
const { SendResponse } = require("../../Helpers/ResponseMapper");
const diamondCasinoList = require("../../Models/Casino/DiamondCasinoList.model");

const OPEN_VALUES = ["OPEN", "ACTIVE", "1", "TRUE"];
const isOpenMarket = (market) => {
  if (!market || typeof market !== "object") return false;
  if (market.gstatus !== undefined) return OPEN_VALUES.includes(`${market.gstatus}`.toUpperCase());
  if (market.s !== undefined) return `${market.s}` === "1"; // roulette style feed
  if (market.status !== undefined) return OPEN_VALUES.includes(`${market.status}`.toUpperCase());
  return false;
};

const casinoFeedStatus = async (req, res) => {
  const JoiSchema = Joi.object({ eventId: Joi.number().required() }).options({ abortEarly: false, allowUnknown: true });
  const { error } = JoiSchema.validate(req.body);
  if (error) {
    return SendResponse(res, "error", "Failed In validation", error.details.map((detail) => detail.message.replace(/\"/g, "")));
  }
  try {
    const casino = await diamondCasinoList.findOne({ eventId: Number(req.body.eventId) }, { eventId: 1, shortName: 1, cacheURL: 1 }).lean();
    if (!casino) return SendResponse(res, "error", "casino Not Found");
    const base = { eventId: casino.eventId, shortName: casino.shortName, checkedAt: Date.now() };
    if (!casino.cacheURL) return SendResponse(res, "success", "feed status", { ...base, status: "nourl", note: "No data URL saved for this casino" });

    const started = Date.now();
    let body = null;
    try {
      const response = await axios.get(casino.cacheURL, { timeout: 7000 });
      body = response.data;
    } catch (requestError) {
      const reason = requestError.response ? `HTTP ${requestError.response.status}` : requestError.code === "ECONNABORTED" ? "timeout" : "no answer";
      return SendResponse(res, "success", "feed status", { ...base, status: "error", note: reason, ms: Date.now() - started });
    }
    // body: { data: { data: <feed>, result: [...] | { res: [...] } } }
    const outer = body && body.data ? body.data : null;
    const feed = outer && outer.data ? outer.data : null;
    const resultList = outer && outer.result ? (Array.isArray(outer.result) ? outer.result : Array.isArray(outer.result.res) ? outer.result.res : []) : [];
    // the crash game (avaitor) has no feed object: { loopData, dataEmitter: { roundId, isBetting, gameStatus } }
    if (outer && outer.dataEmitter && outer.dataEmitter.roundId) {
      const state = outer.dataEmitter;
      return SendResponse(res, "success", "feed status", { ...base, status: "live", roundId: `${state.roundId}`, markets: 1, openMarkets: state.isBetting ? 1 : 0, lastResults: 0, ms: Date.now() - started,
        note: `Crash game, round ${state.gameStatus || ""}`.trim() });
    }
    if (!feed || typeof feed !== "object" || Object.keys(feed).length === 0) {
      return SendResponse(res, "success", "feed status", { ...base, status: "nodata", note: "Provider sends nothing", lastResults: resultList.length, ms: Date.now() - started });
    }
    // three shapes: { t1: [round], t2: [...] } | { mid, sub: [...] } | { t1: { mid, sub: [...] } } (ballbyball)
    const nested = feed.t1 && !Array.isArray(feed.t1) && typeof feed.t1 === "object" ? feed.t1 : null;
    const round = nested ? nested : Array.isArray(feed.t1) && feed.t1[0] ? feed.t1[0] : feed;
    const markets = nested && Array.isArray(nested.sub) ? nested.sub : Array.isArray(feed.sub) ? feed.sub : Array.isArray(feed.t2) ? feed.t2 : [];
    const roundId = round && round.mid !== undefined && round.mid !== null ? `${round.mid}` : "";
    const openMarkets = markets.filter(isOpenMarket).length;
    const status = roundId && roundId !== "0" ? "live" : markets.length > 0 ? "live" : "nodata";
    return SendResponse(res, "success", "feed status", {
      ...base, status, roundId, markets: markets.length, openMarkets, lastResults: resultList.length, ms: Date.now() - started,
      note: status === "live" ? (openMarkets > 0 ? "Betting open" : "Round running / betting closed") : "No round in the feed",
    });
  } catch (error) {
    console.log("Something Went Wrong in casinoFeedStatus", error.message);
    return SendResponse(res, "error", "Something Went Wrong in casinoFeedStatus");
  }
};

module.exports = { casinoFeedStatus };

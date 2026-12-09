// Open bets placed by the server (cron.js, every second), so an open bet is placed even when the client has logged out.
// Until now only the client's frontend compared the live odds with its open bets and called oddBetPlaced.
//
// Each run:
//   1. all open bets (OpenBetsList, isDeclare 0), grouped by betfair market: the odds of a market are fetched once
//      (same odds url as checkLiveMatchOdds uses for match odds)
//   2. an open bet is due when the live odds are the same or better for the client:
//        L (back / lagai) : live back price >= open bet odds
//        K (lay / khai)   : live lay price  <= open bet odds
//   3. a due open bet is placed by calling the existing oddBetPlaced (Bet.controller) exactly like the frontend does
//      (isOpenBet, openBetId), so balance, exposure, limits, bet delay, position and the open bet removal stay as they are.
//      The live price is sent as odds; oddBetPlaced places the bet on the open bet's own odds.
//
// Placed twice? oddBetPlaced has no lock of its own (old code not changed), so:
//   - one run at a time over all servers (redis lock), and one placement at a time per open bet: the same redis lock
//     as the /oddBetPlaced route takes for the frontend (Middlewares/OpenBetLock.js); the open bet is checked after it
//   - a client who is online: its frontend still places the bet; the server places it only when the odds have been
//     good for ONLINE_GRACE_MS and the open bet is still there (frontend closed / stale online list)
//   - a failed try waits RETRY_AFTER_MS before the next one (reason is logged)

const axios = require("axios");
const { ObjectId } = require("mongodb");
const OpenBetsModel = require("../../Models/BetsList/OpenBetsList.model");
const UserModel = require("../../Models/User/User.model");
const { client } = require("../../Helpers/RedisHelper");
const { getSettingData } = require("../../Helpers/CommonHelper");
const { getAllOnlineUsers } = require("../../socket.js");
const BetController = require("../../Controllers/Bets/Bet.controller");
// same lock as the /oddBetPlaced route (frontend), so an open bet is placed by only one of them
const { takeOpenBetLock, releaseOpenBetLock } = require("../../Middlewares/OpenBetLock");

const RUN_LOCK_KEY = "openBetMatcher:running";
const RUN_LOCK_SECONDS = 120; // a run waits for bet delays; the in-process guard in cron.js stops overlap anyway
const ONLINE_GRACE_MS = 10000;
const RETRY_AFTER_MS = 5000;
const USERS_AT_ONCE = 10;

// open bets list kept in redis, so the run every second does not read the database:
//   - redis empty / expired -> read from the database once and saved in redis
//   - any insert / update / delete of an open bet (old code or this service) -> redis key removed by a change stream
//     (needs a replica set / Atlas); then the cache lives CACHE_SECONDS_WATCHED as a safety net
//   - no change stream (standalone mongo) -> the cache lives CACHE_SECONDS_UNWATCHED, a new open bet is seen in that time
//   - an open bet placed by this service removes the key itself; just before placing, the bet is checked in the database
const OPEN_BETS_CACHE_KEY = "openBetMatcher:openBets";
const CACHE_SECONDS_WATCHED = 300;
const CACHE_SECONDS_UNWATCHED = 5;
const OPEN_BET_FIELDS = "_id userId marketId betfairMarketId eventId selectionId amount odds type oddsType";

// change stream state: idle (not started) -> starting -> on | retry (error, starts again after a minute)
// | off (standalone mongo, never tried again). Only "on" gives the long cache.
let streamState = "idle";
let changeStream = null;
let changeCount = 0; // +1 on every change, so a list read before a change is not cached for long

const clearOpenBetsCache = () => client.del(OPEN_BETS_CACHE_KEY).catch(() => {});

const startWatching = () => {
  if (streamState !== "idle") return;
  streamState = "starting";
  let stream;
  try {
    stream = OpenBetsModel.watch([], { fullDocument: "default" });
  } catch (err) {
    log("change stream not available:", err?.message || err);
    streamState = "off";
    return;
  }
  changeStream = stream;
  // no error in the first 2s = the stream works (a standalone mongo fails at once)
  const startedTimer = setTimeout(() => {
    if (changeStream === stream && streamState === "starting") streamState = "on";
  }, 2000);

  stream.on("change", () => {
    if (changeStream !== stream) return;
    streamState = "on";
    changeCount++;
    clearOpenBetsCache();
  });

  stream.on("error", (err) => {
    if (changeStream !== stream) return;
    clearTimeout(startedTimer);
    changeStream = null;
    stream.close().catch(() => {});
    clearOpenBetsCache(); // changes may have been missed while it was failing
    const message = err?.message || String(err);
    if (/replica set/i.test(message)) {
      streamState = "off"; // standalone mongo: short cache only, never try again
      return;
    }
    log("change stream stopped, trying again in a minute:", message);
    streamState = "retry";
    setTimeout(() => { streamState = "idle"; }, 60000);
  });
};

const loadOpenBets = async () => {
  const cached = await client.get(OPEN_BETS_CACHE_KEY);
  if (cached) {
    try { return JSON.parse(cached); } catch (err) { /* read again below */ }
  }
  const changesBefore = changeCount;
  const openBets = await OpenBetsModel.find({ isDeclare: 0 }).select(OPEN_BET_FIELDS).lean();
  // a change while reading may not be in this list: then keep it only for the short time
  const longCache = streamState === "on" && changeCount === changesBefore;
  await client.set(OPEN_BETS_CACHE_KEY, JSON.stringify(openBets), "EX", longCache ? CACHE_SECONDS_WATCHED : CACHE_SECONDS_UNWATCHED);
  return openBets;
};

const goodSinceKey = (openBetId) => `openBetMatcher:goodSince:${openBetId}`;
const retryKey = (openBetId) => `openBetMatcher:retry:${openBetId}`;

const log = (...args) => console.log("[openBetMatcher]", ...args);

// odds of one betfair market, same url as checkLiveMatchOdds for match odds; null when not available / not open
const fetchMarketOdds = async (betfairMarketId, settingData) => {
  let oddsUrl = `${settingData.betfairCacheUrlByMarketId ?? ""}${betfairMarketId}`;
  if (settingData.betfairSocketUrl && settingData.betfairSocketUrl != "") {
    oddsUrl = `${settingData.betfairSocketUrl}v2/api/fetchMarketOdds?marketId=${betfairMarketId}`;
  }
  try {
    const response = await axios.get(oddsUrl, { timeout: 3000 });
    let oddsData = response?.data;
    if (!oddsData || oddsData.error) return null;
    oddsData = oddsData.data ? oddsData.data : oddsData;
    const market = Array.isArray(oddsData) ? oddsData[0] : oddsData;
    if (!market || market.status != "OPEN" || !Array.isArray(market.runners)) return null;
    if (market.marketId && market.marketId != betfairMarketId) return null;
    return market;
  } catch (err) {
    log(`odds fetch failed for ${betfairMarketId}:`, err?.message || err);
    return null;
  }
};

// live price the open bet would be matched with, when it is the same or better for the client
const duePrice = (openBet, market) => {
  const runner = market.runners.find((item) => String(item.selectionId) === String(openBet.selectionId));
  if (!runner || !runner.ex) return null;
  const odds = Number(openBet.odds);
  if (!Number.isFinite(odds) || odds <= 0) return null;
  const type = String(openBet.type).toUpperCase();
  const best = type === "K" ? runner.ex.availableToLay?.[0] : runner.ex.availableToBack?.[0];
  const price = Number(best?.price);
  if (!Number.isFinite(price) || price <= 0) return null;
  if (type === "L" && price >= odds) return price;
  if (type === "K" && price <= odds) return price;
  return null;
};

// calls the existing oddBetPlaced with the body the frontend sends for an open bet; returns its response body
const placeOpenBet = async (openBet, user, price) => {
  const req = {
    body: {
      marketId: openBet.marketId,
      betfairMarketId: openBet.betfairMarketId,
      eventId: Number(openBet.eventId),
      selectionId: Number(openBet.selectionId),
      amount: Number(openBet.amount),
      odds: price,
      run: 0,
      type: String(openBet.type).toUpperCase(),
      betFor: openBet.oddsType || "matchOdds",
      oddsType: openBet.oddsType || "matchOdds",
      isOpenBet: true,
      openBetId: String(openBet._id),
    },
    loggedInUser: {
      userId: String(user.userId),
      userType: user.userType,
      username: user.username,
      name: user.name,
      ownerId: user.ownerId,
    },
    headers: { "x-open-bet-matcher": "1" },
    connection: {},
    socket: {},
  };
  const res = {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
    send(body) { this.body = body; return this; },
  };
  await BetController.oddBetPlaced(req, res);
  return res.body || { error: true, message: "no response from oddBetPlaced" };
};

const tryOpenBet = async (openBet, user, price, online) => {
  const id = String(openBet._id);

  if (await client.get(retryKey(id))) return;

  // online client: its frontend places the bet; step in only when the odds stay good and nothing happened
  if (online) {
    await client.set(goodSinceKey(id), Date.now(), "NX", "EX", 120);
    const goodSince = Number(await client.get(goodSinceKey(id)));
    if (Date.now() - goodSince < ONLINE_GRACE_MS) return;
  }

  // the frontend may be placing it right now: then skip; when the lock is ours, the frontend waits for us
  const lockToken = await takeOpenBetLock(id);
  if (!lockToken) return;
  try {
    // checked only now that the lock is held: a placement that finished before removed the open bet
    const stillOpen = await OpenBetsModel.exists({ _id: new ObjectId(id), userId: new ObjectId(String(openBet.userId)) });
    if (!stillOpen) {
      await clearOpenBetsCache(); // the cached list is old
      return;
    }

    const result = await placeOpenBet(openBet, user, price);
    if (result.error) {
      log(`not placed ${id} (${user.username}, ${openBet.type} ${openBet.odds} @ ${price}): ${result.message}`);
      await client.set(retryKey(id), "1", "PX", RETRY_AFTER_MS);
    } else {
      log(`placed ${id} (${user.username}, ${openBet.type} ${openBet.odds}, live ${price}, amount ${openBet.amount})`);
      await Promise.all([client.del(goodSinceKey(id)), clearOpenBetsCache()]);
    }
  } catch (err) {
    log(`error placing ${id}:`, err?.message || err);
    await client.set(retryKey(id), "1", "PX", RETRY_AFTER_MS);
  } finally {
    await releaseOpenBetLock(id, lockToken).catch(() => {});
  }
};

// one user's due open bets one after another (oddBetPlaced works on the user's position / balance)
const runUser = async (items, user, online) => {
  for (const { openBet, price } of items) {
    await tryOpenBet(openBet, user, price, online);
  }
};

const matchOpenBets = async () => {
  const runToken = `${process.pid}-${Date.now()}`;
  const runLock = await client.set(RUN_LOCK_KEY, runToken, "NX", "EX", RUN_LOCK_SECONDS);
  if (runLock !== "OK") return;

  try {
    startWatching();
    const openBets = await loadOpenBets();
    if (!openBets.length) return;

    // isOpenBets of the setting only stops new open bets; ones already open are placed, as the frontend does
    const settingData = (await getSettingData()) || {};

    const byMarket = new Map();
    openBets.forEach((openBet) => {
      const key = openBet.betfairMarketId || openBet.marketId;
      if (!byMarket.has(key)) byMarket.set(key, []);
      byMarket.get(key).push(openBet);
    });

    // due open bets, with the live price they are matched at
    const due = [];
    await Promise.all(
      [...byMarket.entries()].map(async ([betfairMarketId, marketBets]) => {
        const market = await fetchMarketOdds(betfairMarketId, settingData);
        marketBets.forEach((openBet) => {
          const price = market ? duePrice(openBet, market) : null;
          if (price) due.push({ openBet, price });
          // the odds went away again: an online client gets the full grace time next time
          else client.del(goodSinceKey(openBet._id)).catch(() => {});
        });
      })
    );
    if (!due.length) return;

    const userIds = [...new Set(due.map(({ openBet }) => String(openBet.userId)))];
    const [users, onlineIds] = await Promise.all([
      // _id is the same as userId for every user, and only _id is indexed (userId is not)
      UserModel.find({ _id: { $in: userIds.map((id) => new ObjectId(id)) } })
        .select("userId userType username name ownerId")
        .lean(),
      getAllOnlineUsers(),
    ]);
    const userById = new Map(users.map((user) => [String(user.userId), user]));
    const online = new Set((onlineIds || []).map(String));

    const byUser = new Map();
    due.forEach((item) => {
      const userId = String(item.openBet.userId);
      if (!userById.has(userId)) return;
      if (!byUser.has(userId)) byUser.set(userId, []);
      byUser.get(userId).push(item);
    });

    const jobs = [...byUser.entries()];
    for (let index = 0; index < jobs.length; index += USERS_AT_ONCE) {
      await Promise.allSettled(
        jobs.slice(index, index + USERS_AT_ONCE).map(([userId, items]) =>
          runUser(items, userById.get(userId), online.has(userId))
        )
      );
    }
  } catch (err) {
    log("run error:", err?.message || err);
  } finally {
    // only our own run lock (it may have expired and been taken by another cron process)
    if ((await client.get(RUN_LOCK_KEY).catch(() => null)) === runToken) await client.del(RUN_LOCK_KEY).catch(() => {});
  }
};

module.exports = {
  matchOpenBets,
  // exported for tests
  duePrice,
};

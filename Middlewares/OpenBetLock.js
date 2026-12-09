// One placement at a time per open bet, so an open bet is never placed twice.
// The frontend (POST /sports/oddBetPlaced with isOpenBet + openBetId) and the open bet cron
// (Services/Sports/OpenBetMatcher.service.js) can try the same open bet at the same moment, and oddBetPlaced
// removes the open bet only after the bet is saved. Both take this lock first; the one that comes second either
// finds the lock busy or, after the first finished, finds the open bet gone (oddBetPlaced: "open bet not found").
// oddBetPlaced itself is not changed.

const { client } = require("../Helpers/RedisHelper");
const { SendResponse } = require("../Helpers/ResponseMapper");

// longer than one oddBetPlaced call can take (bet delay + odds call + saving); a crash frees it after this
const LOCK_SECONDS = 120;
const lockKey = (openBetId) => `openBetPlacing:${openBetId}`;

// token when the lock is taken, null when another placement of this open bet is going on
const takeOpenBetLock = async (openBetId) => {
  const token = `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const locked = await client.set(lockKey(openBetId), token, "NX", "EX", LOCK_SECONDS);
  return locked === "OK" ? token : null;
};

// only the holder removes it (it may have expired and been taken by someone else)
const releaseOpenBetLock = async (openBetId, token) => {
  if (!token) return;
  if ((await client.get(lockKey(openBetId))) === token) await client.del(lockKey(openBetId));
};

// route middleware before oddBetPlaced: only open bet requests are locked, every other bet goes on as before
const openBetOnce = async (req, res, next) => {
  const body = req.body || {};
  const isOpenBet = body.isOpenBet === true || body.isOpenBet === "true";
  if (!isOpenBet || !body.openBetId) return next();

  let token;
  try {
    token = await takeOpenBetLock(String(body.openBetId));
  } catch (err) {
    console.error("openBetOnce lock error:", err?.message || err);
    return SendResponse(res, "error", "Please try again");
  }
  if (!token) return SendResponse(res, "error", "This open bet is already being placed");

  // freed when the response is sent; if the client goes away first, oddBetPlaced is still running,
  // so the lock is kept until it expires
  res.on("finish", () => {
    releaseOpenBetLock(String(body.openBetId), token).catch(() => {});
  });
  next();
};

module.exports = { openBetOnce, takeOpenBetLock, releaseOpenBetLock };

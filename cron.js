var cron = require("node-cron");
const db = require("./Models/Connection");
const {
  saveResultRedis,
  saveAvaitorResults,
  generateDiamondLedger,
  saveResultRedisVirtual,
  saveBetfairCasinoResults
} = require("./Controllers/diamondCasino/diamondResult.Controller");
const { saveSportsList } = require("./Services/Sports/Bet.service");
const {
  automaticBetfairDecision,
  fancyAutomaticDecision
} = require("./Controllers/Bets/Decision.controller");
const {
  distributeBonusToUpperline,
} = require("./Controllers/Bets/Website.controller");
const {
  throughFancyBookmakerBySocket,
} = require("./Controllers/cron.controller");
const { matchOpenBets } = require("./Services/Sports/OpenBetMatcher.service");


db.initialize();

// ============================================================
// ON / OFF of every job: change true / false here.
// On the server it can also be set in .env without changing this file:
//   CRON_<NAME>=true / false, NAME in capitals with _ (e.g. CRON_DIAMOND_LEDGER=true, CRON_OPEN_BET_MATCHER=false)
// ============================================================
const CRON_FLAGS = {
  openBetMatcher: true,            // every second : open bets placed when the odds come
  saveSportsList: true,            // every 5 min  : sports / match list
  saveResultRedis: true,           // every 5 sec  : diamond casino results
  saveResultRedisVirtual: true,    // every 60 sec : virtual casino results
  diamondLedgerYesterday: true,    // 12:05 AM IST : diamond ledger of yesterday once more
  diamondLedger: false,            // every minute : diamond ledger of today
  saveBetfairCasinoResults: false, // every 5 sec  : betfair casino results
  automaticBetfairDecision: false, // every 2 min  : betfair odds decision
  fancyAutomaticDecision: false,   // every 2 min  : fancy decision
  distributeBonusToUpperline: false, // 11:58 PM   : bonus to upperline
  saveAvaitorResults: false,       // every 30 sec : aviator results
  fancyBookmakerSocket: false,     // every 500 ms : bookmaker and fancy (keno) through socket
};

const envName = (name) => `CRON_${name.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toUpperCase()}`;
const isOn = (name) => {
  const env = process.env[envName(name)];
  if (env === "true") return true;
  if (env === "false") return false;
  return CRON_FLAGS[name] === true;
};

// ------------------------------------------------------------
// helpers used by the jobs
// ------------------------------------------------------------

// saveSportsList: one at a time over every cron process / server (redis lock).
// It used to be a "cron.lock" file: the file was committed in git, so on a server it was always there and the
// job never ran; a crash in the middle also left the file behind for ever. The redis lock expires by itself.
const { client: redisClient } = require("./Helpers/RedisHelper");
const SPORTS_LIST_LOCK_KEY = "cron:saveSportsList:lock";
const SPORTS_LIST_LOCK_SECONDS = 15 * 60;
async function runSaveSportsList() {
  const token = `${process.pid}-${Date.now()}`;
  const locked = await redisClient.set(SPORTS_LIST_LOCK_KEY, token, "NX", "EX", SPORTS_LIST_LOCK_SECONDS);
  if (locked !== "OK") {
    console.log("[cron:saveSportsList] another instance is already running, skipping");
    return;
  }
  try {
    await saveSportsList();
  } finally {
    // only our own lock is removed (it may have expired and been taken by another run)
    if ((await redisClient.get(SPORTS_LIST_LOCK_KEY)) === token) await redisClient.del(SPORTS_LIST_LOCK_KEY);
  }
}

// diamond ledger: today's run (every minute) and yesterday's run never run together
let isRunning = false;
let pending = false;

async function runGenerateDiamondLedger(trigger = "cron") {
  if (isRunning) {
    pending = true;
    console.log(`[diamond-ledger] SKIP (${trigger}): already running. Will run once after finish.`);
    return;
  }

  isRunning = true;
  const runId = `diamond-ledger-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const startedAt = Date.now();

  console.log(`[diamond-ledger] START runId=${runId} trigger=${trigger}`);

  try {
    await generateDiamondLedger({ body: {}, cronMeta: { runId } }, null);
    console.log(`[diamond-ledger] DONE runId=${runId} tookMs=${Date.now() - startedAt}`);
  } catch (err) {
    console.error(
      `[diamond-ledger] ERROR runId=${runId} tookMs=${Date.now() - startedAt}\n` +
      `message=${err?.message}\nstack=${err?.stack}`
    );
  } finally {
    isRunning = false;
    if (pending) {
      pending = false;
      setImmediate(() => runGenerateDiamondLedger("pending"));
    }
  }
}

// once a day at 12:05 AM (IST) for yesterday's date: bets of 11:59 PM - 12:00 AM are settled after midnight,
// the every-minute run already works on the new day, so yesterday's ledger is made once more
async function runYesterdayDiamondLedger() {
  const moment = require("moment-timezone");
  const date = moment.tz("Asia/Kolkata").subtract(1, "day").format("YYYY-MM-DD");

  // not together with the every-minute run: wait for it (max 10 minutes)
  for (let waited = 0; isRunning && waited < 600; waited += 5) {
    await new Promise((resolve) => setTimeout(resolve, 5000));
  }
  if (isRunning) {
    console.error(`[diamond-ledger] SKIP yesterday (${date}): every-minute run still busy after 10 minutes`);
    return;
  }

  isRunning = true;
  const runId = `diamond-ledger-yesterday-${Date.now()}`;
  const startedAt = Date.now();
  console.log(`[diamond-ledger] START runId=${runId} date=${date}`);
  try {
    await generateDiamondLedger({ body: { date }, cronMeta: { runId } }, null);
    console.log(`[diamond-ledger] DONE runId=${runId} date=${date} tookMs=${Date.now() - startedAt}`);
  } catch (err) {
    console.error(`[diamond-ledger] ERROR runId=${runId} date=${date}\nmessage=${err?.message}\nstack=${err?.stack}`);
  } finally {
    isRunning = false;
    if (pending) {
      pending = false;
      setImmediate(() => runGenerateDiamondLedger("pending"));
    }
  }
}

// ------------------------------------------------------------
// jobs
//   schedule : node-cron expression (6 parts = with seconds)   or   every : milliseconds (setInterval)
//   timezone : optional, for daily jobs
// A job never runs twice at the same time: a tick that comes while its previous run is still going is skipped,
// and the job runs once more right after that run finishes (however many ticks were skipped). Errors are logged.
// ------------------------------------------------------------
const JOBS = [
  { name: "openBetMatcher", schedule: "* * * * * *", run: matchOpenBets },
  { name: "saveSportsList", schedule: "*/5 * * * *", run: runSaveSportsList },
  { name: "saveResultRedis", schedule: "*/5 * * * * *", run: saveResultRedis },
  { name: "saveResultRedisVirtual", schedule: "*/60 * * * * *", run: saveResultRedisVirtual },
  { name: "diamondLedgerYesterday", schedule: "5 0 * * *", timezone: "Asia/Kolkata", run: runYesterdayDiamondLedger },
  { name: "diamondLedger", schedule: "*/1 * * * *", run: () => runGenerateDiamondLedger("cron") },
  { name: "saveBetfairCasinoResults", schedule: "*/5 * * * * *", run: saveBetfairCasinoResults },
  { name: "automaticBetfairDecision", schedule: "*/2 * * * *", run: automaticBetfairDecision },
  { name: "fancyAutomaticDecision", schedule: "*/2 * * * *", run: fancyAutomaticDecision },
  { name: "distributeBonusToUpperline", schedule: "58 23 * * *", run: distributeBonusToUpperline },
  { name: "saveAvaitorResults", schedule: "*/30 * * * * *", run: saveAvaitorResults },
  { name: "fancyBookmakerSocket", every: 500, run: () => throughFancyBookmakerBySocket("", "", "keno") },
];

const startJob = (job) => {
  let running = false;
  let pending = false;
  const tick = async () => {
    if (running) {
      pending = true; // run once more when the current run finishes
      return;
    }
    running = true;
    try {
      await job.run();
    } catch (err) {
      console.error(`[cron:${job.name}] error:`, err?.message || err);
    } finally {
      running = false;
      if (pending) {
        pending = false;
        setImmediate(tick);
      }
    }
  };

  if (job.every) {
    setInterval(tick, job.every);
  } else {
    cron.schedule(job.schedule, tick, job.timezone ? { timezone: job.timezone } : undefined);
  }
};

const startedJobs = [];
const stoppedJobs = [];
JOBS.forEach((job) => {
  if (!isOn(job.name)) {
    stoppedJobs.push(job.name);
    return;
  }
  if (typeof job.run !== "function") {
    console.error(`[cron:${job.name}] not started: its function is not found`);
    return;
  }
  startJob(job);
  startedJobs.push(job.name);
});
console.log(`[cron] ON : ${startedJobs.join(", ") || "-"}`);
console.log(`[cron] OFF: ${stoppedJobs.join(", ") || "-"}`);

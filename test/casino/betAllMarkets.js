// Places one real bet (local database only) on every market of every open diamond casino, as one client,
// through the same bet function the app uses (casinoBetPlace). The settlement is checked afterwards with verifyBets.js.
//   node test/casino/betAllMarkets.js [minutes=40] [username=C1000] [casinoType ...]
// Rule-file casinos: the markets come from the rule (parseFeed / betForOf), one open selection per market. A rule that
// makes a market of every single selection (lottcard numbers, sicbo totals) is grouped the same way as the older code,
// so "Single 0 … Single 9" is one kind of bet, not ten.
// Older-code casinos: the feed's selections are grouped by name (digits and side letters taken out), and for each
// group the usual payload forms are tried with the odds check first; the first form the odds check takes is placed.
// Output: $BET_LOG, default <tmp>/betAllMarkets.out.json (every attempt, placed or refused, with the round id), kept between runs so
// a second run only bets the markets still missing.
process.chdir(require("path").join(__dirname, "../.."));
require("dotenv").config();
const fs = require("fs");
const axios = require("axios");
const mongoose = require("mongoose");
const rules = require("../../Services/DiamondCasino/casinoRules");
const { feedSelections, applyCustomOdds } = require("../../Helpers/CasinoCustomOdds");
const DiamondCasinoService = require("../../Services/DiamondCasino/DiamondCasino.service");
const DiamondCasinoList = require("../../Models/Casino/DiamondCasinoList.model");
const UserModel = require("../../Models/User/User.model");

const [minutesArg, usernameArg, ...onlyTypes] = process.argv.slice(2);
const MINUTES = Number(minutesArg) || 40;
const USERNAME = usernameArg || "C1000";
// kept outside the api folder: nodemon restarts the server on every change inside it
const OUT = process.env.BET_LOG || require("path").join(require("os").tmpdir(), "betAllMarkets.out.json");
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
// bets per casino at most (all runs together); MAX_PER_CASINO=40 to finish the casinos with many markets
const MAX_PER_CASINO = Number(process.env.MAX_PER_CASINO) || 12;

// "Card 7" -> "card", "Player A" -> "player", "Sum Total 12" -> "sum total"
const groupOf = (name) => `${name}`.toLowerCase().replace(/[0-9]+/g, " ").replace(/\b([a-dj-kq])\b/g, " ").replace(/\s+/g, " ").trim() || "number";

const log = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, "utf8")) : { bets: [] };
// attempts refused only because of the old copy bug of this script are not findings
log.bets = log.bets.filter((bet) => bet.placed || !/Failed In validation/i.test(`${bet.message}`));
const save = () => fs.writeFileSync(OUT, JSON.stringify(log, null, 1));
const doneKey = (type, market) => `${type}::${market}`;
const done = new Set(log.bets.filter((bet) => bet.placed).flatMap((bet) => [doneKey(bet.casinoType, bet.market), doneKey(bet.casinoType, groupOf(bet.market))]));

(async () => {
  await mongoose.connect(process.env.DATABASE_URL, { serverSelectionTimeoutMS: 8000 });
  if (!/localhost|127\.0\.0\.1/.test(String(process.env.DATABASE_URL))) { console.log("not the local database, stop"); process.exit(1); }
  const controller = require("../../Controllers/diamondCasino/diamondCasino.controller");
  const user = await UserModel.findOne({ username: USERNAME }).lean();
  if (!user) { console.log("no user", USERNAME); process.exit(1); }
  const loggedInUser = { userId: String(user.userId), username: user.username, userType: "client", name: user.name, creatorId: user.creatorId, isDemoClient: false };
  const placeBet = (body) => new Promise((resolve) => {
    const res = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(b) { resolve(b); return this; }, send(b) { resolve(typeof b === "string" ? JSON.parse(b) : b); return this; }, setHeader() {}, set() { return this; } };
    controller.casinoBetPlace({ body, loggedInUser, headers: { "user-agent": "Mozilla/5.0 betAllMarkets", origin: "http://localhost:3001" }, ip: "127.0.0.1", connection: { remoteAddress: "127.0.0.1" }, socket: { remoteAddress: "127.0.0.1" } }, res)
      .catch((error) => resolve({ error: true, message: "threw " + error.message }));
  });

  let casinos = (await DiamondCasinoList.find({ cashinoStatus: true, betStatus: true }).sort({ eventId: 1 }).lean()).filter((casino) => casino.cacheURL);
  if (onlyTypes.length) casinos = casinos.filter((casino) => onlyTypes.includes(casino.shortName));
  const marketsSeen = {};
  const stopAt = Date.now() + MINUTES * 60000;
  let pass = 0;

  while (Date.now() < stopAt) {
    pass++;
    let placedThisPass = 0;
    for (const casino of casinos) {
      if (Date.now() >= stopAt) break;
      const type = casino.shortName;
      const rule = rules.get(type);
      let live = null;
      try { live = (await axios.get(casino.cacheURL, { timeout: 8000 })).data; } catch (error) { /* no feed this time */ }
      await sleep(600);
      const providerFeed = live && live.data && live.data.data ? live.data.data : null;
      if (!providerFeed) continue;
      // the rate a player sees and sends, as the page works it out: custom odds (fixed-odds casinos only) replace the
      // provider's rate, then the casino's Odds Difference is taken off (not for rules that ignore it)
      const difference = rule && rule.ignoreOddsDifference ? 0 : Number(casino.setting && casino.setting.oddsDifference) || 0;
      const feed = casino.customOddsAllowed === true && casino.selectionIdArray ? applyCustomOdds(JSON.parse(JSON.stringify(providerFeed)), casino.selectionIdArray, type, Number(casino.setting && casino.setting.oddsDifference) || 0) : providerFeed;
      const shownRate = (rate) => Math.round((Number(rate) - difference) * 100) / 100;
      const amount = Math.max(Number(casino.minStake) || 100, 100);

      if (rule) {
        const parsed = rule.parseFeed(feed);
        if (!parsed) continue;
        const byMarket = {};
        const ruleMarkets = new Set(parsed.selections.map((selection) => selection.market));
        const coarse = ruleMarkets.size > 8;
        parsed.selections.forEach((selection) => { const market = coarse ? groupOf(selection.market) : selection.market; (byMarket[market] = byMarket[market] || []).push(selection); });
        marketsSeen[type] = Object.keys(byMarket);
        for (const [market, selections] of Object.entries(byMarket)) {
          if (done.has(doneKey(type, market))) continue;
          if (log.bets.filter((bet) => bet.placed && bet.casinoType === type).length >= MAX_PER_CASINO) break;
          const pick = selections.find((selection) => selection.open && Number(selection.back) > 0);
          if (!pick) continue;
          const roundId = String(pick.roundId ? pick.roundId : parsed.roundId);
          const body = { roundId, sid: String(pick.sid), rate: String(shownRate(pick.back)), amount, casinoType: type, eventId: String(casino.eventId), betFor: rule.betForOf(pick), isLay: false, isLayBack: !rule.backOnly, layBackType: "back", nat: pick.nat };
          const answer = await placeBet(body);
          const placed = !!answer && !answer.error && /success/i.test(`${answer.message}`);
          log.bets.push({ at: new Date().toISOString(), casinoType: type, eventId: casino.eventId, kind: "rule", market, sid: body.sid, nat: pick.nat, roundId, rate: body.rate, betFor: body.betFor, placed, message: answer ? answer.message : "no answer" });
          if (placed) { done.add(doneKey(type, market)); placedThisPass++; }
          console.log(`${placed ? "PLACED " : "REFUSED"} ${type} / ${market} / ${pick.nat} @${body.rate} round ${roundId} -> ${answer ? answer.message : ""}`);
          save();
        }
      } else {
        const round = Array.isArray(feed.t1) && feed.t1[0] ? feed.t1[0] : (feed.t1 && typeof feed.t1 === "object" ? feed.t1 : feed);
        const rawItems = [...["t2", "t3", "t4", "sub"].flatMap((name) => (Array.isArray(feed[name]) ? feed[name] : [])), ...(feed.t1 && Array.isArray(feed.t1.sub) ? feed.t1.sub : [])];
        const picks = feedSelections(feed).filter((item) => Number(item.rate) > 0);
        const byGroup = {};
        picks.forEach((item) => { const raw = rawItems.find((entry) => `${entry.sid !== undefined ? entry.sid : entry.i}` === item.key.split("-")[0]) || {}; const group = raw.subtype ? `${raw.subtype}` : groupOf(item.name); (byGroup[group] = byGroup[group] || []).push({ item, raw }); });
        marketsSeen[type] = Object.keys(byGroup);
        for (const [market, entries] of Object.entries(byGroup)) {
          if (done.has(doneKey(type, market))) continue;
          if (log.bets.filter((bet) => bet.placed && bet.casinoType === type).length >= MAX_PER_CASINO) break;
          let chosen = null, lastAnswer = null;
          for (const { item, raw } of entries.slice(0, 4)) {
            // the forms the pages send: subtype, the feed's name (nat / nation / n for roulette), the shown name, "odds", the id
            for (const betFor of [...new Set([raw.subtype, raw.nat, raw.nation, raw.n, item.name, "odds", item.key]), undefined]) {
              for (const roundId of [round.mid, raw.mid].filter((value) => value !== undefined)) {
                const body = { roundId: `${roundId}`, sid: item.key, rate: `${shownRate(item.rate)}`, amount, casinoType: type, eventId: `${casino.eventId}`, ...(betFor !== undefined ? { betFor: `${betFor}` } : {}), nat: raw.nat || raw.nation || item.name, isLay: false };
                let check = null;
                // the odds check changes the body it is given (sid / rate become numbers), so it gets a copy
                try { check = await DiamondCasinoService.checkCasinoOdds(JSON.parse(JSON.stringify(live)), { ...body }, casino); } catch (error) { check = { status: "error", message: error.message }; }
                lastAnswer = check;
                if (check && check.status === "success") { chosen = { body, item }; break; }
              }
              if (chosen) break;
            }
            if (chosen) break;
          }
          if (!chosen) { if (lastAnswer && !/expired|suspend|closed|not open|round/i.test(`${lastAnswer.message}`)) log.bets.push({ at: new Date().toISOString(), casinoType: type, eventId: casino.eventId, kind: "older", market, placed: false, message: `no payload form taken: ${lastAnswer.message}` }); continue; }
          const answer = await placeBet(chosen.body);
          const placed = !!answer && !answer.error && /success/i.test(`${answer.message}`);
          log.bets.push({ at: new Date().toISOString(), casinoType: type, eventId: casino.eventId, kind: "older", market, sid: chosen.body.sid, nat: chosen.item.name, roundId: chosen.body.roundId, rate: chosen.body.rate, betFor: chosen.body.betFor, placed, message: answer ? answer.message : "no answer" });
          if (placed) { done.add(doneKey(type, market)); placedThisPass++; }
          console.log(`${placed ? "PLACED " : "REFUSED"} ${type} / ${market} / ${chosen.item.name} @${chosen.body.rate} betFor ${chosen.body.betFor} round ${chosen.body.roundId} -> ${answer ? answer.message : ""}`);
          save();
        }
      }
    }
    const missing = Object.entries(marketsSeen).flatMap(([type, markets]) => markets.filter((market) => !done.has(doneKey(type, market))).map((market) => `${type}/${market}`));
    console.log(`--- pass ${pass}: placed ${placedThisPass}, markets done ${done.size}, still missing ${missing.length}`);
    log.marketsSeen = marketsSeen; log.missing = missing; save();
    if (missing.length === 0 && Object.keys(marketsSeen).length >= casinos.length) break;
  }
  console.log("DONE. placed bets:", log.bets.filter((bet) => bet.placed).length, "| still missing:", (log.missing || []).length);
  process.exit(0);
})().catch((error) => { console.error("THREW", error); process.exit(1); });

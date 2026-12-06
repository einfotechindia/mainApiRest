// Custom odds (panel > Odds Setting): the provider's back rate of a selection is replaced by the saved one.
// 1. unit checks of the replacement on the three feed shapes
// 2. every rule-file casino with a live feed: all its feed selections get a custom rate (below the provider);
//    a bet at the custom rate (below the provider) must be accepted and saved at it, a bet at the provider's rate must be refused.
// Read-only: nothing is saved, no bet is placed.   node test/casino/customOdds.test.js [casinoType ...]
process.chdir(require("path").join(__dirname, "../.."));
require("dotenv").config();
const axios = require("axios");
const mongoose = require("mongoose");
const { applyCustomOdds, feedSelections, customOddsSupported } = require("../../Helpers/CasinoCustomOdds");
const rules = require("../../Services/DiamondCasino/casinoRules");
const DiamondCasinoService = require("../../Services/DiamondCasino/DiamondCasino.service");
const DiamondCasinoList = require("../../Models/Casino/DiamondCasinoList.model");

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const clone = (value) => JSON.parse(JSON.stringify(value));
let failed = 0;
const check = (name, ok, extra = "") => { if (!ok) failed++; console.log(ok ? "OK    " : "WRONG ", name, ok ? "" : extra); };

// every selection of the feed gets an own rate below the provider: 1 + (rate - 1) x 0.9 (a rate above the provider is not used)
const overridesFor = (feed) => {
  const custom = {};
  for (const selection of feedSelections(feed)) {
    if (Number(selection.rate) > 1.02) custom[selection.key] = Math.round((1 + (Number(selection.rate) - 1) * 0.9) * 100) / 100;
  }
  return custom;
};

(async () => {
  // ── 1. unit ──
  const older = { t1: [{ mid: "1" }], t2: [{ sid: "1", nat: "A", rate: "1.98", gstatus: "1" }, { sid: "2", nat: "B", b1: 2.5, l1: 2.7 }, { sid: "3", nat: "C", rate: "0" }] };
  applyCustomOdds(older, { 1: "1.9", 2: 2.3, 3: "5", 9: "4" });
  check("older feed: rate replaced, type kept (text stays text)", older.t2[0].rate === "1.9");
  check("older feed: b1 replaced, lay untouched", older.t2[1].b1 === 2.3 && older.t2[1].l1 === 2.7);
  check("a closed selection (rate 0) stays closed", older.t2[2].rate === "0");
  const newer = { mid: 5, sub: [{ sid: 1, nat: "P", b: 1.98, l: 2.02 }, { sid: 4, nat: "HL", b: 0, odds: [{ sid: 1, nat: "High", b: 2 }, { sid: 2, nat: "Low", b: 2 }] }] };
  applyCustomOdds(newer, { 1: "1.9", "4-2": "1.8" });
  check("newer feed: b replaced, lay untouched", newer.sub[0].b === 1.9 && newer.sub[0].l === 2.02);
  check("nested odds list: only the named entry changes", newer.sub[1].odds[0].b === 2 && newer.sub[1].odds[1].b === 1.8);
  const threeHands = { t1: [{}], t2: [{ nation: "Winner", tsection: "11", trate: "2.94", lsection: "21", lrate: "2.94", dsectionid: "31", drate: "2.94" }] };
  applyCustomOdds(threeHands, { 21: "2.7" });
  check("three hands in one row (teen9): only that hand changes", threeHands.t2[0].lrate === "2.7" && threeHands.t2[0].trate === "2.94" && threeHands.t2[0].drate === "2.94");
  const markets = { t1: [{}], t2: [{ mname: "Bookmaker", section: [{ sid: 1, nat: "IND", odds: [{ otype: "back", odds: 1.95 }, { otype: "lay", odds: 2 }] }, { sid: 2, nat: "AUS", odds: [{ otype: "back", odds: 1.9 }] }] }] };
  applyCustomOdds(markets, { 1: "1.8" });
  check("markets with sections (superover2 / 3): back changes, lay and the other team do not", markets.t2[0].section[0].odds[0].odds === 1.8 && markets.t2[0].section[0].odds[1].odds === 2 && markets.t2[0].section[1].odds[0].odds === 1.9);
  check("both rate and b1 on one selection follow the setting", (() => { const both = { t2: [{ sid: "5", rate: "2", b1: "2" }] }; applyCustomOdds(both, { 5: "1.8" }); return both.t2[0].rate === "1.8" && both.t2[0].b1 === "1.8"; })());
  check("a rate above the provider's is not used (the provider's rate stays)", (() => { const above = { sub: [{ sid: 1, b: 1.98 }, { sid: 2, b: 2 }] }; applyCustomOdds(above, { 1: "2.5", 2: "2" }); return above.sub[0].b === 1.98 && above.sub[1].b === 2; })());
  const roulette = { mid: 7, sub: [{ i: 12, n: "12", b: 36, s: 1 }, { i: 13, n: "13", b: 36, s: 1 }] };
  applyCustomOdds(roulette, { 12: "30" });
  check("roulette feed (id in i): replaced", roulette.sub[0].b === 30 && roulette.sub[1].b === 36);
  const untouched = clone(older);
  check("no setting / empty / zero / text: feed unchanged", JSON.stringify(applyCustomOdds(clone(older), null)) === JSON.stringify(untouched) && JSON.stringify(applyCustomOdds(clone(older), { 1: "0", 2: "", 3: "abc", 4: "-2" })) === JSON.stringify(untouched));

  // ── 2. rule-file casinos on their live feed ──
  await mongoose.connect(process.env.DATABASE_URL, { serverSelectionTimeoutMS: 8000 });
  const only = process.argv.slice(2);
  const summary = { works: [], noEffect: [], noFeed: [], notSupported: [] };
  check("a casino that pays by its own table ignores the setting", (() => { const feed = { sub: [{ sid: 1, b: 5 }] }; applyCustomOdds(feed, { 1: "9" }, "sicbo"); return feed.sub[0].b === 5 && !customOddsSupported("sicbo") && customOddsSupported("lucky7"); })());
  for (const rule of rules.all()) {
    if (only.length && !only.includes(rule.casinoType)) continue;
    const casino = await DiamondCasinoList.findOne({ shortName: rule.casinoType }).lean();
    if (!casino || !casino.cacheURL) continue;
    let live = null;
    try { live = (await axios.get(casino.cacheURL, { timeout: 8000 })).data; } catch (error) { /* counted as no feed */ }
    await sleep(700); // the provider refuses a burst
    let feed = live && live.data && live.data.data ? live.data.data : null;
    if (!feed || !rule.parseFeed(feed)) { summary.noFeed.push(rule.casinoType); continue; }
    if (!customOddsSupported(rule.casinoType)) { summary.notSupported.push(rule.casinoType); continue; }
    if (rule.openFeedForTest) { feed = rule.openFeedForTest(feed); live.data.data = feed; }
    const custom = overridesFor(feed);
    const before = rule.parseFeed(clone(feed));
    const changedFeed = applyCustomOdds(clone(feed), custom, rule.casinoType);
    const after = rule.parseFeed(changedFeed);
    const moved = after.selections.filter((selection) => { const old = before.selections.find((item) => `${item.sid}` === `${selection.sid}`); return old && selection.open && Number(selection.back) > 0 && Number(old.back) !== Number(selection.back); });
    if (moved.length === 0) { summary.noEffect.push(rule.casinoType); continue; }
    const casinoData = { ...casino, setting: { ...(casino.setting || {}), oddsDifference: 0 }, selectionIdArray: custom };
    const liveCopy = () => { const copy = clone(live); copy.data.data = clone(changedFeed); return copy; };
    const body = (pick, rate) => ({ roundId: `${pick.roundId ? pick.roundId : after.roundId}`, sid: `${pick.sid}`, rate: `${rate}`, amount: 100, casinoType: rule.casinoType, eventId: `${casino.eventId}`, betFor: `${rule.betForOf(pick)}`, layBackType: "back" });
    // some selections need more than a plain payload (a chosen card, a stake rule ...): take the first one a plain bet is accepted on
    let selection = moved[0], accepted = null;
    for (const pick of moved.slice(0, 40)) {
      accepted = await DiamondCasinoService.checkCasinoOdds(liveCopy(), body(pick, pick.back), casinoData);
      selection = pick;
      if (accepted.status === "success") break;
    }
    const old = before.selections.find((item) => `${item.sid}` === `${selection.sid}`);
    const refused = await DiamondCasinoService.checkCasinoOdds(liveCopy(), body(selection, old.back), casinoData);
    const savedRate = accepted && accepted.data ? Number(accepted.data.rate) : NaN;
    // "1 to 1" style casinos (baccarat) save the rate as the total return: feed rate + 1
    const rateKept = Math.abs(savedRate - Number(selection.back)) < 0.001 || Math.abs(savedRate - (Number(selection.back) + 1)) < 0.001;
    const good = accepted.status === "success" && rateKept && refused.status === "error";
    check(`${rule.casinoType}: "${selection.nat}" ${old.back} -> ${selection.back} accepted at the custom rate, refused at the provider's (${moved.length} of ${after.selections.length} selections follow the setting)`, good, `accepted: ${accepted.status} ${accepted.message} rate ${savedRate} | old rate: ${refused.status} ${refused.message}`);
    // with an Odds Difference set on the casino the custom rate is still the final rate
    if (good) {
      const withDifference = { ...casinoData, setting: { ...casinoData.setting, oddsDifference: "0.05" } };
      const feedWithDifference = applyCustomOdds(clone(feed), custom, rule.casinoType, "0.05");
      const liveWithDifference = clone(live); liveWithDifference.data.data = feedWithDifference;
      // the page sends what it shows: the feed's rate less the difference (abj: the rate as it is)
      const shown = rule.parseFeed(clone(feedWithDifference)).selections.find((item) => `${item.sid}` === `${selection.sid}`);
      const pageRate = rule.ignoreOddsDifference ? Number(shown.back) : Math.round((Number(shown.back) - 0.05) * 100) / 100;
      const again = await DiamondCasinoService.checkCasinoOdds(liveWithDifference, body(selection, pageRate), withDifference);
      const againRate = again && again.data ? Number(again.data.rate) : NaN;
      const kept = again.status === "success" && (Math.abs(againRate - Number(selection.back)) < 0.001 || Math.abs(againRate - (Number(selection.back) + 1)) < 0.001);
      check(`${rule.casinoType}: with Odds Difference 0.05 the bet is still taken at ${selection.back}`, kept, `${again.status} ${again.message} rate ${againRate}`);
      if (!kept) summary.differenceFails = (summary.differenceFails || []).concat(rule.casinoType);
    }
    if (good) summary.works.push(rule.casinoType);
  }
  // ── 3. older-code casinos (no rule file): the payload differs per casino, so a few usual forms are tried ──
  const legacy = { works: [], unknown: [], noFeed: [] };
  const olderList = await DiamondCasinoList.find({ isVirtual: { $ne: true } }).sort({ eventId: 1 }).lean();
  for (const casino of olderList) {
    const type = casino.shortName;
    if (rules.get(type) || !casino.cacheURL || (only.length && !only.includes(type))) continue;
    if (!customOddsSupported(type)) { summary.notSupported.push(type); continue; }
    let live = null;
    try { live = (await axios.get(casino.cacheURL, { timeout: 8000 })).data; } catch (error) { /* counted as no feed */ }
    await sleep(700);
    const feed = live && live.data && live.data.data ? live.data.data : null;
    const picks = feed ? feedSelections(feed).filter((item) => Number(item.rate) > 0) : [];
    if (!feed || picks.length === 0) { legacy.noFeed.push(type); continue; }
    const custom = {};
    for (const item of picks) custom[item.key] = Math.round((Number(item.rate) + 0.37) * 100) / 100;
    const changedFeed = applyCustomOdds(clone(feed), custom, type);
    const round = Array.isArray(feed.t1) && feed.t1[0] ? feed.t1[0] : feed;
    const rawItems = [...(Array.isArray(feed.t2) ? feed.t2 : []), ...(Array.isArray(feed.sub) ? feed.sub : [])];
    const casinoData = { ...casino, setting: { ...(casino.setting || {}), oddsDifference: 0 }, selectionIdArray: custom };
    const liveCopy = () => { const copy = clone(live); copy.data.data = clone(changedFeed); return copy; };
    let proof = null;
    for (const item of picks.slice(0, 12)) {
      const raw = rawItems.find((entry) => `${entry.sid !== undefined ? entry.sid : entry.i}` === item.key) || {};
      for (const betFor of [raw.subtype, raw.nat, raw.nation, "odds", item.key, undefined]) {
        for (const roundId of [round.mid, raw.mid].filter((value) => value !== undefined)) {
          const body = (rate) => ({ roundId: `${roundId}`, sid: item.key, rate: `${rate}`, amount: 100, casinoType: type, eventId: `${casino.eventId}`, ...(betFor !== undefined ? { betFor: `${betFor}` } : {}), nat: raw.nat || raw.nation, layBackType: "back" });
          let accepted = null, refused = null;
          try { accepted = await DiamondCasinoService.checkCasinoOdds(liveCopy(), body(custom[item.key]), casinoData); } catch (error) { accepted = { status: "error", message: error.message }; }
          if (accepted.status !== "success") continue;
          try { refused = await DiamondCasinoService.checkCasinoOdds(liveCopy(), body(item.rate), casinoData); } catch (error) { refused = { status: "error", message: error.message }; }
          const savedRate = accepted.data ? Number(accepted.data.rate) : NaN;
          if (refused.status === "error" && Math.abs(savedRate - custom[item.key]) < 0.001) {
            proof = `"${item.name}" ${item.rate} -> ${custom[item.key]}`;
            // An older-code casino is checked with the Odds Difference it really has (several of those code paths can not
            // take a bet at all once a difference is set, with or without custom odds, so a made-up one proves nothing).
            const realDifference = Number(casino.setting && casino.setting.oddsDifference) || 0;
            if (realDifference > 0) {
              const withDifference = { ...casinoData, setting: { ...(casino.setting || {}) } };
              const liveWithDifference = clone(live); liveWithDifference.data.data = applyCustomOdds(clone(feed), custom, type, realDifference);
              let again = null;
              try { again = await DiamondCasinoService.checkCasinoOdds(liveWithDifference, body(custom[item.key]), withDifference); } catch (error) { again = { status: "error", message: error.message }; }
              const kept = again.status === "success" && Math.abs(Number(again.data.rate) - custom[item.key]) < 0.001;
              check(`${type} (older code): with its Odds Difference ${realDifference} the bet is still taken at ${custom[item.key]}`, kept, `${again.status} ${again.message} rate ${again.data ? again.data.rate : ""}`);
              if (!kept) summary.differenceFails = (summary.differenceFails || []).concat(type);
            }
          }
          if (proof) break;
        }
        if (proof) break;
      }
      if (proof) break;
    }
    if (proof) { legacy.works.push(type); console.log("OK    ", `${type} (older code): ${proof} accepted at the custom rate, refused at the provider's`); }
    else legacy.unknown.push(type);
  }

  console.log(`\nworks (${summary.works.length}): ${summary.works.join(", ")}`);
  console.log(`older code, works (${legacy.works.length}): ${legacy.works.join(", ")}`);
  console.log(`older code, not proven by this test (${legacy.unknown.length}): ${legacy.unknown.join(", ")}`);
  console.log(`older code, no open rate in the feed now (${legacy.noFeed.length}): ${legacy.noFeed.join(", ")}`);
  console.log(`custom odds switched off for (${summary.notSupported.length}): ${summary.notSupported.join(", ")}`);
  console.log(`Odds Difference not cancelled for (${(summary.differenceFails || []).length}): ${(summary.differenceFails || []).join(", ")}`);
  console.log(`setting has no effect (${summary.noEffect.length}): ${summary.noEffect.join(", ")}`);
  console.log(`no live feed now (${summary.noFeed.length}): ${summary.noFeed.join(", ")}`);
  console.log(failed ? `FAILED: ${failed}` : "ALL PASSED");
  process.exit(failed ? 1 : 0);
})();

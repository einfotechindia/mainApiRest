// Custom odds of a diamond casino (operating panel > Edit casino > Odds Setting).
// The casino document keeps selectionIdArray = { "<key>": "<rate>" }. The same replacement runs in the client
// (diamondClient/src/context/customOdds.js - same code, keep the two in step), so the player sees the rate and sends it
// with the bet; bet placing checks the bet against this changed feed, saves it at the custom rate and it settles by it.
const BACK_FIELDS = ["rate", "b1", "b"];
// Casinos where the rate is not ours to change: they pay by their own table / points / a fairness check, and refuse a
// bet whose rate is not the expected one (sicbo pay table, andar bahar 3 / 4 always 2, 1 card meter by points,
// unique roulette by the numbers left, worli fixed rate). Custom odds are ignored for them everywhere.
const CUSTOM_ODDS_NOT_SUPPORTED = ["sicbo", "sicbo2", "ab3", "ab4", "cmeter1", "ourroullete", "worli", "worli2"];
const customOddsSupported = (casinoType) => !CUSTOM_ODDS_NOT_SUPPORTED.includes(`${casinoType}`);
// The casino's "Odds Difference" setting is taken off every back rate afterwards (by the page when it shows the rate, by
// the API when it checks the bet). A custom rate is meant to be the final rate, so the difference is added here first
// and the two cancel out. Not for casinos where the API saves the bet at the feed's own rate anyway:
//   abj (shows and bets the rate as it is), baccarat / baccarat2 (saved as the feed rate + 1),
//   the older-code casinos that take the rate straight from the feed (API: subFormatCasinos in DiamondCasino.service.js).
// test/casino/customOdds.test.js checks every casino that allows custom odds against this list.
const NO_ODDS_DIFFERENCE = [
  "abj", "baccarat", "baccarat2",
  "lucky15", "teen3", "dolidana", "teenunique", "joker20", "joker1", "joker120", "roulette11", "roulette12", "roulette13",
  "poison", "poison20", "teen33", "teen41", "teen42", "aaa2", "teenmuf", "teen20b", "teen20c",
];
const positive = (value) => Number(value) > 0 && Number.isFinite(Number(value));
const keepType = (old, value) => (typeof old === "string" ? `${value}` : value);

// Every selection of a provider feed that carries a back rate, whatever the feed's shape:
//   { key, name, rate, set(value) }   key = what the Odds Setting saves the custom rate under
//   - older feeds: t2[] (also t3[] / t4[]) items with rate / b1                -> key = sid
//   - newer feeds: sub[] items with b; roulette: sub[] items with i / n / b    -> key = sid (or i)
//   - a selection with its own odds list (trap High / Low, Note Number's card): odds[] with sid or ssid
//                                                                              -> key = "<sid>-<odds sid>"
//   - three hands in one row (teen9): tsection / lsection / dsectionid         -> key = that section id
//   - markets holding sections (superover2 / 3): section[].odds[] otype back   -> key = section sid
//   - the round one level down (ballbyball): t1 = { mid, sub: [...] }          -> key = sid
const feedSelections = (feed) => {
  const found = [];
  if (!feed || typeof feed !== "object") return found;
  const add = (key, name, holder, field) => {
    if (key === undefined || key === null || holder[field] === undefined || holder[field] === null || holder[field] === "") return;
    found.push({ key: `${key}`, name: `${name}`, rate: holder[field], set: (value) => { if (positive(holder[field])) holder[field] = keepType(holder[field], value); } });
  };
  const backField = (item) => BACK_FIELDS.find((field) => item[field] !== undefined && item[field] !== null && item[field] !== "");
  // ballbyball keeps the whole round, selections included, one level down: { t1: { mid, sub: [...] } }
  const lists = ["t2", "t3", "t4", "sub"].map((listName) => feed[listName]);
  if (feed.t1 && !Array.isArray(feed.t1) && typeof feed.t1 === "object") lists.push(feed.t1.sub);
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      if (!item || typeof item !== "object") continue;
      const sid = item.sid !== undefined ? item.sid : item.i;
      const name = item.nat || item.nation || item.n || item.mname || (sid !== undefined ? `Selection ${sid}` : "");
      if (sid !== undefined && sid !== null) {
        // every rate field of the selection follows the setting (some feeds send both rate and b1)
        const fields = BACK_FIELDS.filter((field) => item[field] !== undefined && item[field] !== null && item[field] !== "");
        if (fields.length > 0) {
          found.push({ key: `${sid}`, name: `${name}`, rate: item[backField(item)], set: (value) => { for (const field of fields) if (positive(item[field])) item[field] = keepType(item[field], value); } });
        }
        for (const child of Array.isArray(item.odds) ? item.odds : []) {
          // the entry's own id is sid on some feeds and ssid on others (Note Number's exact card)
          const childId = child && typeof child === "object" ? (child.sid !== undefined ? child.sid : child.ssid) : undefined;
          if (childId === undefined) continue;
          const field = backField(child);
          if (field) add(`${sid}-${childId}`, `${name} - ${child.nat || childId}`, child, field);
        }
      }
      // teen9: one row = three hands
      for (const [section, field, hand] of [["tsection", "trate", "Tiger"], ["lsection", "lrate", "Lion"], ["dsectionid", "drate", "Dragon"]]) {
        if (item[section] !== undefined) add(item[section], `${hand} ${`${name}`.trim()}`, item, field);
      }
      // superover2 / superover3: a market with its sections
      for (const section of Array.isArray(item.section) ? item.section : []) {
        if (!section || typeof section !== "object" || section.sid === undefined) continue;
        for (const price of Array.isArray(section.odds) ? section.odds : []) {
          if (price && `${price.otype}`.toLowerCase() === "back" && price.odds !== undefined) add(section.sid, `${item.mname ? `${item.mname} - ` : ""}${section.nat || section.sid}`, price, "odds");
        }
      }
    }
  }
  return found;
};

// feed = the provider's feed object; customOdds = { key: rate }; casinoType = the casino's short name;
// oddsDifference = the casino's Odds Difference setting. The feed is changed in place and returned.
// A rate above 0 and not above the provider's rate replaces the provider's BACK rate; a selection the provider has closed (rate 0) stays closed;
// lay rates are never changed.
const applyCustomOdds = (feed, customOdds, casinoType, oddsDifference) => {
  if (!feed || typeof feed !== "object" || !customOdds || typeof customOdds !== "object") return feed;
  if (!customOddsSupported(casinoType)) return feed;
  if (!Object.keys(customOdds).some((key) => positive(customOdds[key]))) return feed;
  const difference = !NO_ODDS_DIFFERENCE.includes(`${casinoType}`) && positive(oddsDifference) ? Number(oddsDifference) : 0;
  for (const selection of feedSelections(feed)) {
    // a custom rate may only lower the provider's rate: one above the rate the provider sends now is not used
    // (the provider's own rate stays), so a player can never get more than the original odds
    const custom = customOdds[selection.key];
    if (positive(custom) && Number(custom) <= Number(selection.rate)) selection.set(Math.round((Number(custom) + difference) * 100) / 100);
  }
  return feed;
};

module.exports = { applyCustomOdds, feedSelections, customOddsSupported };

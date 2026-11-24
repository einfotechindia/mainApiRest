// Poker 6 Players under the casino's own short name ("poker6"): bets are placed and saved with this name, while the
// provider's feed and results call the game "poker9". Same rules, see poker9.js.
// feedType: the name to ask the provider for (used by the tests; the live URL is the casino's cacheURL in the database)
const poker9 = require("./poker9");
module.exports = { ...poker9, casinoType: "poker6", feedType: "poker9", payload: { ...poker9.payload, casinoType: "poker6" } };

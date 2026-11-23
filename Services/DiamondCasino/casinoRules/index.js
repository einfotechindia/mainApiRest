// Rule files for diamond casinos: one file per casinoType in this folder (see _example.teen41.js for the contract).
// checkCasinoOdds (bet placing), selectionResult and showResultConvert (result) look a casino up here first;
// casinos that are not in this folder keep using the older code paths.
// Files starting with "_" are helpers / examples and are not registered.
const fs = require("fs");
const path = require("path");

const rules = {};
for (const file of fs.readdirSync(__dirname)) {
  if (!file.endsWith(".js") || file == "index.js" || file.startsWith("_")) continue;
  // ek kharab rule file poori API ko na giraye: use chhod do aur log kar do (us casino pe bet tab purane raaste se / reject hogi)
  try {
    const rule = require(path.join(__dirname, file));
    if (rule && rule.casinoType) rules[rule.casinoType] = rule;
  } catch (error) {
    console.error(`casinoRules: ${file} load nahi hui:`, error.message);
  }
}

const get = (casinoType) => (casinoType && Object.prototype.hasOwnProperty.call(rules, casinoType) ? rules[casinoType] : null);

// result ke data se rule dhundhna: gtype mile to usse, warna result ke naam (ename) se
const findByResult = (resultData) => {
  if (!resultData) return null;
  if (get(resultData.gtype)) return get(resultData.gtype);
  const ename = String(resultData.ename || "").trim().toUpperCase();
  if (!ename) return null;
  return Object.values(rules).find((rule) => (rule.resultNames || []).map((name) => String(name).toUpperCase()).includes(ename)) || null;
};

const isBackOnly = (casinoType) => !!(get(casinoType) && get(casinoType).backOnly);

module.exports = { get, findByResult, isBackOnly, all: () => Object.values(rules) };

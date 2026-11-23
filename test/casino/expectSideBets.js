// Independent expectation for teen33, teen41, teen42, aaa2, teenmuf, teen20b, teen20c.
// Works from the result's cards (and the provider's winner field), not from the controller's rdesc parsing.
// expectAmount(bet, m) -> signed amount the bet must settle at, or undefined when this file cannot decide
// (provider tie-breaks it does not re-implement).
const RV = { A: 14, K: 13, Q: 12, J: 11 };
const card = (c) => { const x = String(c).trim().toUpperCase(); const r = x.slice(0, -2), s = x.slice(-2); return { r, s, v: RV[r] || Number(r), n: r === "A" ? 1 : RV[r] ? RV[r] - 0 : Number(r) }; };
const num = (c) => (c.r === "A" ? 1 : c.r === "J" ? 11 : c.r === "Q" ? 12 : c.r === "K" ? 13 : Number(c.r));   // A=1 … K=13
const bacc = (h) => h.reduce((t, c) => t + (num(c) >= 10 ? 0 : num(c)), 0) % 10;
const handType = (h) => {
  const v = h.map((c) => c.v).sort((a, b) => b - a), flush = h.every((c) => c.s === h[0].s), trio = v[0] === v[2];
  const seq = !trio && (v.join() === "14,3,2" || (v[0] - v[1] === 1 && v[1] - v[2] === 1)), pair = !trio && (v[0] === v[1] || v[1] === v[2]);
  return seq && flush ? "STRAIGHT FLUSH" : trio ? "TRIO" : seq ? "STRAIGHT" : flush ? "FLUSH" : pair ? "PAIR" : "HIGH";
};
const settle = (bet, came, opts = {}) => {
  const stake = Math.abs(Number(bet.amount));
  if (came === null) return 0;
  // payout-table and half-loss selections have no lay side
  if (bet.betType === "K") return opts.win !== undefined || opts.lose !== undefined ? undefined : came ? Number(bet.loss) : Number(bet.profit);
  if (came) return opts.win !== undefined ? opts.win : Number(bet.profit);
  return opts.lose !== undefined ? opts.lose : Number(bet.loss);
};

function expectAmount(bet, m) {
  const sid = Number(bet.sid), name = String(bet.playerName || ""), stake = Math.abs(Number(bet.amount));
  const cards = String(m.card || "").split(",").map((c) => c.trim()).filter((c) => c && c !== "1").map(card);
  const A = [cards[0], cards[2], cards[4]], B = [cards[1], cards[3], cards[5]];
  const win = String(m.win);
  const mainCame = () => (win === "1" || win === "2" ? name === (win === "1" ? "Player A" : "Player B") : null);

  switch (bet.casinoType) {
    case "teen33": return settle(bet, win === "1" || win === "2" ? String(sid) === win : null);
    case "teen41":
    case "teen42": {
      if (sid <= 2) return settle(bet, mainCame());
      if (cards.length !== 6) return undefined;
      const total = B.reduce((t, c) => t + num(c), 0);
      return settle(bet, sid === 3 ? total < 21 : total > 21);          // exactly 21: both lose
    }
    case "aaa2": {
      const c = cards[0]; if (!c) return undefined; const n = num(c);
      if (sid <= 3) return settle(bet, name === (n <= 6 ? "Amar" : n <= 10 ? "Akbar" : "Anthony"));
      if (sid <= 5) return settle(bet, name === (n % 2 === 0 ? "Even" : "Odd"));
      if (sid <= 7) return settle(bet, name === (c.s === "HH" || c.s === "DD" ? "Red" : "Black"));
      if (sid <= 20) return settle(bet, name === "Card " + c.r);
      if (n === 7) return settle(bet, false, { lose: -stake / 2 });        // 7: half of the stake is lost
      return settle(bet, name === (n < 7 ? "Under 7" : "Over 7"));
    }
    case "teenmuf": {
      if (sid <= 2) return settle(bet, mainCame());
      if (cards.length !== 6) return undefined;
      if (sid <= 4) {
        const h = sid === 3 ? A : B; const top = Math.max(...h.map((c) => c.v));
        const pay = { 9: 3, 8: 4, 7: 5, 6: 8, 5: 30 }[top];
        return settle(bet, handType(h) === "HIGH" && !!pay, { win: stake * (pay || 0) });
      }
      const a = bacc(A), b = bacc(B); if (a === b) return undefined;         // provider tie-break
      return settle(bet, name === "M Baccarat " + (a < b ? "A" : "B"));     // lower baccarat value wins
    }
    case "teen20b":
    case "teen20c": {
      if (sid <= 2) return settle(bet, mainCame());
      if (cards.length !== 6) return undefined;
      const side = /A$/.test(name) ? "A" : "B", h = side === "A" ? A : B;
      if (sid <= 4) { const pay = { "PAIR": 1, "FLUSH": 4, "STRAIGHT": 6, "TRIO": 30, "STRAIGHT FLUSH": 40 }[handType(h)]; return settle(bet, !!pay, { win: stake * (pay || 0) }); }
      if (sid <= 6) {
        // first criteria of the rules is a trio, second three face cards, then the baccarat value
        const special = (x) => handType(x) === "TRIO" || x.every((c) => ["J", "Q", "K"].includes(c.r));
        if (special(A) || special(B)) return undefined;
        const a = bacc(A), b = bacc(B); if (a === b) return undefined;       // provider tie-break
        return settle(bet, side === (a > b ? "A" : "B"));
      }
      if (sid <= 10) { const red = h.filter((c) => c.s === "HH" || c.s === "DD").length; return settle(bet, name.startsWith(red >= 2 ? "Red" : "Black")); }
      const ta = A.reduce((t, c) => t + num(c), 0), tb = B.reduce((t, c) => t + num(c), 0);
      if (ta === tb) return settle(bet, false, { lose: -stake / 2 });        // tie: half of the stake is returned
      return settle(bet, side === (ta > tb ? "A" : "B"));
    }
    case "teen8": {
      // 27 cards dealt round-robin: player n has n, n+9, n+18 ; the dealer 9, 18, 27
      const all = String(m.cards || "").split(",").map((c) => c.trim()).filter((c) => c && c !== "1").map(card);
      if (all.length !== 27) return undefined;
      // the provider's card list sometimes repeats a card; such a round cannot be recomputed from the cards
      if (new Set(all.map((c) => c.r + c.s)).size !== 27) return undefined;
      const hand = (i) => [all[i], all[i + 9], all[i + 18]];
      const rank = (h) => { const v = h.map((c) => c.v).sort((a, b) => b - a), t = handType(h), low = v.join() === "14,3,2", sr = v.join() === "14,13,12" ? 15 : low ? 14 : v[0];
        if (t === "STRAIGHT FLUSH") return [6, sr]; if (t === "TRIO") return [5, v[0]]; if (t === "STRAIGHT") return [4, sr]; if (t === "FLUSH") return [3, ...v];
        if (t === "PAIR") return v[0] === v[1] ? [2, v[0], v[2]] : [2, v[1], v[0]]; return [1, ...v]; };
      const cmp = (a, b) => { for (let i = 0; i < 4; i++) { const x = a[i] || 0, y = b[i] || 0; if (x !== y) return x > y ? 1 : -1; } return 0; };
      if (sid <= 8) { const c = cmp(rank(hand(sid - 1)), rank(hand(8))); return c === 0 ? undefined : settle(bet, c > 0); }   // equal hands: provider decides
      if (sid <= 16) { const pay = { "PAIR": 1, "FLUSH": 4, "STRAIGHT": 6, "TRIO": 30, "STRAIGHT FLUSH": 40 }[handType(hand(sid - 9))]; return settle(bet, !!pay, { win: stake * (pay || 0) }); }
      return undefined;
    }
    default: return undefined;
  }
}

module.exports = { expectAmount, SIDE_BET_CASINOS: ["teen33", "teen41", "teen42", "aaa2", "teenmuf", "teen20b", "teen20c", "teen8"] };

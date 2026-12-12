/* Synthetic mobile-wallet transactions with five planted laundering schemes.
   Fully made up: no real people, accounts or numbers. Seeded, so every load is identical. */
(function (root) {
  'use strict';
  function rng(seed) {
    return function () {
      seed |= 0; seed = seed + 0x6D2B79F5 | 0;
      let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  const pad = n => String(n).padStart(2, '0');
  const BASE = Date.UTC(2026, 10, 28);           // 28 Nov 2026
  const iso = ms => { const d = new Date(ms); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`; };
  const at = (day, hour, min) => BASE + ((day * 24 + hour) * 60 + (min || 0)) * 60000;

  function generate(seed) {
    const r = rng(seed || 42); const rows = []; let n = 0;
    const add = (from, to, amount, ms, label) => rows.push({ id: 'TX' + String(++n).padStart(5, '0'), from, to, amount: Math.round(amount / 10) * 10, time: iso(ms), label });
    const acct = i => 'W-' + (1000 + i);
    const gauss = () => { let s = 0; for (let i = 0; i < 6; i++) s += r(); return s - 3; };

    for (let i = 0; i < 540; i++) {                 // everyday payments
      const a = 1 + Math.floor(r() * 120); let b = 1 + Math.floor(r() * 120); if (b === a) b = b % 120 + 1;
      const amt = Math.min(15000, Math.max(50, Math.exp(6.6 + 0.9 * gauss())));
      add(acct(a), acct(b), amt, BASE + Math.floor(r() * 14 * 86400000), 'normal');
    }
    // 1. Round trip (cycle)
    [['W-2001', 'W-2002', 180000, 0], ['W-2002', 'W-2003', 171000, 5], ['W-2003', 'W-2004', 163500, 11], ['W-2004', 'W-2001', 155200, 20]]
      .forEach(([f, t, a, h]) => add(f, t, a, at(2, 10 + h, 15), 'scheme-1-cycle'));
    // 2. Collection account (fan-in), then one big transfer out
    for (let i = 0; i < 10; i++) add('W-' + (2011 + i), 'W-2010', 18000 + r() * 6000, at(5, 8 + i * 3, Math.floor(r() * 50)), 'scheme-2-fanin');
    add('W-2010', 'W-2021', 190000, at(6, 20), 'scheme-2-fanin');
    // 3. Distribution account (fan-out)
    add('W-1005', 'W-2030', 110000, at(7, 9), 'scheme-3-fanout');
    for (let i = 0; i < 10; i++) add('W-2030', 'W-' + (2031 + i), 9000 + r() * 3000, at(7, 12 + i * 2, Math.floor(r() * 50)), 'scheme-3-fanout');
    // 4. Splitting under the threshold (structuring)
    [46500, 48200, 49500, 47800, 49100].forEach((a, i) => add('W-2050', acct(10 + i * 17), a, at(9, 9 + i * 4, 10), 'scheme-4-structuring'));
    // 5. Fast pass-through chain
    add('W-1050', 'W-2060', 95000, at(11, 14, 0), 'scheme-5-passthrough');
    add('W-2060', 'W-2061', 92000, at(11, 14, 40), 'scheme-5-passthrough');
    add('W-2061', 'W-2062', 89000, at(11, 15, 25), 'scheme-5-passthrough');

    rows.sort((a, b) => a.time.localeCompare(b.time) || a.id.localeCompare(b.id));
    return rows;
  }

  function toCSV(rows) {
    return 'id,from,to,amount,time,label\n' + rows.map(t => [t.id, t.from, t.to, t.amount, t.time, t.label].join(',')).join('\n') + '\n';
  }

  const api = { generate, toCSV };
  if (typeof module !== 'undefined') module.exports = api; else root.DemoData = api;
})(this);

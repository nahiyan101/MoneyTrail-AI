const test = require('node:test');
const assert = require('node:assert');
const E = require('../js/engine.js');
const D = require('../js/demo-data.js');

const load = csv => E.parseCSV(csv).txs;
const types = res => res.alerts.map(a => a.type).sort();

test('demo data: all five planted schemes are detected and no alert is made only of normal payments', () => {
  const txs = load(D.toCSV(D.generate(42)));
  const res = E.analyze(txs);
  const ev = E.evaluate(txs, res.alerts);
  assert.strictEqual(ev.schemes.length, 5);
  assert.deepStrictEqual(ev.schemes.filter(s => !s.detected), []);
  assert.strictEqual(ev.falseAlerts, 0);
});

test('other seeds also find every scheme', () => {
  for (const seed of [1, 7, 99, 2026]) {
    const txs = load(D.toCSV(D.generate(seed)));
    const ev = E.evaluate(txs, E.analyze(txs).alerts);
    assert.strictEqual(ev.detected, 5, 'seed ' + seed);
  }
});

test('CSV parser: quotes, aliases, bad rows reported, missing columns refused', () => {
  const ok = E.parseCSV('Sender,Receiver,Amount,Timestamp\n"A, Ltd",B,"1,500",2026-12-01 10:00\nC,C,5,2026-12-01\nD,E,-3,2026-12-01\nF,G,9,yesterday\n');
  assert.strictEqual(ok.txs.length, 1);
  assert.strictEqual(ok.txs[0].from, 'A, Ltd');
  assert.strictEqual(ok.txs[0].amount, 1500);
  assert.strictEqual(ok.errors.length, 3);
  assert.match(E.parseCSV('a,b\n1,2').errors[0], /Missing column/);
  assert.match(E.parseCSV('').errors[0], /empty/);
});

test('cycle needs time order and similar amounts', () => {
  const base = 'from,to,amount,time\n';
  assert.deepStrictEqual(types(E.analyze(load(base + 'A,B,1000,2026-12-01T01:00\nB,C,950,2026-12-01T02:00\nC,A,900,2026-12-01T03:00'))), ['cycle']);
  assert.deepStrictEqual(types(E.analyze(load(base + 'A,B,1000,2026-12-01T03:00\nB,C,950,2026-12-01T02:00\nC,A,900,2026-12-01T01:00'))), []);
  assert.deepStrictEqual(types(E.analyze(load(base + 'A,B,1000,2026-12-01T01:00\nB,C,100,2026-12-01T02:00\nC,A,90,2026-12-01T03:00'))), []);
});

test('structuring and pass-through rules', () => {
  const s = 'from,to,amount,time\n' + [46000, 47000, 48000, 49000].map((a, i) => `S,R${i},${a},2026-12-01T0${i}:00`).join('\n');
  assert.deepStrictEqual(types(E.analyze(load(s))), ['structuring']);
  const p = 'from,to,amount,time\nX,M,50000,2026-12-01T10:00\nM,Y,45000,2026-12-01T10:30';
  assert.deepStrictEqual(types(E.analyze(load(p))), ['passthrough']);
  const slow = 'from,to,amount,time\nX,M,50000,2026-12-01T10:00\nM,Y,45000,2026-12-01T15:30';
  assert.deepStrictEqual(types(E.analyze(load(slow))), []);
});

test('every alert has an explanation in both languages and cites real transactions', () => {
  const txs = load(D.toCSV(D.generate(42)));
  const ids = new Set(txs.map(t => t.id));
  for (const a of E.analyze(txs).alerts) {
    assert.ok(E.explain(a, 'en').length > 20 && E.explain(a, 'bn').length > 20);
    assert.ok(a.txIds.every(id => ids.has(id)));
    assert.ok(a.score > 0 && a.score <= 100);
  }
});

test('thresholds are configurable', () => {
  const s = 'from,to,amount,time\n' + [46000, 47000, 48000, 49000].map((a, i) => `S,R${i},${a},2026-12-01T0${i}:00`).join('\n');
  assert.deepStrictEqual(types(E.analyze(load(s), { structMin: 5 })), []);
});

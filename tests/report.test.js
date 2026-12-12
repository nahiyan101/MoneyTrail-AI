const test = require('node:test');
const assert = require('node:assert');
const R = require('../api/report.js');

const txs = [{ id: 'TX1' }, { id: 'TX2' }];
test('AI citations to transactions outside the case are removed and marked unverified', () => {
  const r = R.verify(JSON.stringify({ summary: 's', findings: [{ text: 'a', tx_ids: ['TX1'] }, { text: 'b', tx_ids: ['TX9', 'TX2'] }, { text: 'c', tx_ids: [] }] }), txs);
  assert.deepStrictEqual(r.findings.map(f => f.verified), [true, false, false]);
  assert.deepStrictEqual(r.findings[1].removed, ['TX9']);
  assert.deepStrictEqual(r.findings[1].tx_ids, ['TX2']);
});
test('invalid AI JSON is rejected', () => assert.strictEqual(R.verify('not json', txs), null));
test('request validation', () => {
  assert.strictEqual(R.cleanCase({}), null);
  assert.strictEqual(R.cleanCase({ case: { type: 'cycle' }, transactions: [] }), null);
  assert.strictEqual(R.cleanCase({ case: { type: 'cycle' }, transactions: [{ id: 'a' }], lang: 'xx' }).lang, 'en');
});
test('handler refuses without a key and rejects GET', async () => {
  const mk = () => { const o = {}; o.status = c => { o.code = c; return o; }; o.json = b => { o.body = b; return o; }; return o; };
  delete process.env.GEMINI_API_KEY;
  const a = mk(); await R({ method: 'GET', headers: {} }, a); assert.strictEqual(a.code, 405);
  const b = mk(); await R({ method: 'POST', headers: {}, body: {} }, b); assert.strictEqual(b.code, 503);
});

/* MoneyTrail UI. All CSV values are inserted as text, never as HTML. */
(function () {
  'use strict';
  const $ = s => document.querySelector(s);
  const tk = n => '৳' + Math.round(n).toLocaleString('en-IN');
  const NAMES = { cycle: 'Round trip', fanin: 'Collection (fan-in)', fanout: 'Distribution (fan-out)', structuring: 'Split under threshold', passthrough: 'Fast pass-through' };
  const NAMES_BN = { cycle: 'ঘুরে ফেরা টাকা', fanin: 'অনেকের থেকে জমা', fanout: 'অনেকের কাছে ছড়ানো', structuring: 'সীমার নিচে ভাগ করা', passthrough: 'দ্রুত পার হওয়া' };
  const S = { txs: [], byId: new Map(), res: null, cfg: Object.assign({}, Engine.DEFAULTS), reviews: {}, sel: null, lang: 'en', ai: {}, key: '' };

  function h(tag, attrs, ...kids) {
    const n = document.createElement(tag);
    for (const k in attrs || {}) {
      if (k === 'class') n.className = attrs[k];
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), attrs[k]);
      else if (attrs[k] !== false && attrs[k] != null) n.setAttribute(k, attrs[k] === true ? '' : attrs[k]);
    }
    for (const c of kids.flat()) if (c != null && c !== false) n.append(c.nodeType ? c : String(c));
    return n;
  }
  const status = (msg, err) => { const s = $('#status'); s.textContent = msg; s.className = 'status' + (err ? ' err' : ''); };
  const store = {
    get(k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage may be blocked; reviews then last for this visit only */ } }
  };

  /* ---------- loading ---------- */
  function load(txs, errors, source) {
    if (!txs.length) { status('No usable transactions found. ' + (errors[0] || ''), true); return; }
    S.txs = txs; S.byId = new Map(txs.map(t => [t.id, t])); S.ai = {};
    S.key = 'mt-review:' + txs.length + ':' + txs[0].id + ':' + txs[txs.length - 1].id;
    S.reviews = store.get(S.key) || {};
    run();
    $('#intro').hidden = true; $('#app').hidden = false;
    const skipped = errors.length ? ` ${errors.length} row(s) skipped (first: ${errors[0]})` : '';
    status(`Loaded ${txs.length} transactions from ${source}. Found ${S.res.alerts.length} case(s).${skipped}`, errors.length > 0);
  }

  function run() {
    S.res = Engine.analyze(S.txs, S.cfg);
    S.sel = S.res.alerts.length ? S.res.alerts[0].id : null;
    renderStats(); renderEval(); renderFilters(); renderList(); renderCase(); renderAccounts(); renderRules();
  }

  $('#btnDemo').addEventListener('click', () => {
    const csv = DemoData.toCSV(DemoData.generate(42));
    const p = Engine.parseCSV(csv); load(p.txs, p.errors, 'the synthetic demo set');
  });
  $('#file').addEventListener('change', e => {
    const f = e.target.files[0]; if (!f) return;
    if (f.size > 5 * 1024 * 1024) { status('File is larger than 5 MB. Please upload a smaller CSV.', true); return; }
    const r = new FileReader();
    r.onload = () => { const p = Engine.parseCSV(r.result); load(p.txs, p.errors, f.name); e.target.value = ''; };
    r.onerror = () => status('Could not read that file.', true);
    r.readAsText(f);
  });
  $('#btnSample').addEventListener('click', () => download('moneytrail-sample.csv', DemoData.toCSV(DemoData.generate(42))));

  function download(name, text) {
    const a = h('a', { href: URL.createObjectURL(new Blob([text], { type: 'text/csv' })), download: name });
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  /* ---------- summary ---------- */
  function renderStats() {
    const s = S.res.stats; const pct = s.totalAmount ? Math.round(s.flaggedAmount / s.totalAmount * 100) : 0;
    const counts = Object.values(S.reviews).reduce((o, r) => (o[r.status] = (o[r.status] || 0) + 1, o), {});
    $('#stats').replaceChildren(
      stat(s.txs.toLocaleString('en-IN'), 'transactions'), stat(s.accounts, 'accounts'),
      stat(s.alerts, 'cases opened', true), stat(tk(s.flaggedAmount), `in flagged transactions (${pct}% of volume)`),
      stat(`${counts.confirmed || 0} / ${counts.dismissed || 0}`, 'confirmed / dismissed'));
  }
  const stat = (b, span, hot) => h('div', { class: 'stat' + (hot ? ' hot' : '') }, h('b', {}, b), h('span', {}, span));

  function renderEval() {
    const ev = Engine.evaluate(S.txs, S.res.alerts); const box = $('#evalBox');
    if (!ev) return box.replaceChildren();
    box.replaceChildren(h('div', { class: 'eval' },
      h('b', {}, `Self-check on labelled demo data: ${ev.detected} of ${ev.schemes.length} planted schemes found, ${ev.falseAlerts} case(s) made only of normal payments, ${ev.normalFlagged} normal transaction(s) flagged.`),
      h('ul', {}, ev.schemes.map(s => h('li', {}, `${s.detected ? '✔' : '✘'} ${s.name}: ${s.hit}/${s.size} transactions flagged`))),
      h('p', { class: 'small' }, 'The demo data is synthetic and its schemes were planted by us, so this shows the rules work as designed, not real-world accuracy.')));
  }

  /* ---------- case list ---------- */
  function renderFilters() {
    const types = [...new Set(S.res.alerts.map(a => a.type))];
    $('#fType').replaceChildren(h('option', { value: '' }, 'All'), ...types.map(t => h('option', { value: t }, NAMES[t])));
  }
  $('#fType').addEventListener('change', renderList); $('#fStatus').addEventListener('change', renderList);
  const stOf = id => (S.reviews[id] && S.reviews[id].status) || 'open';

  function renderList() {
    const ft = $('#fType').value; const fs = $('#fStatus').value;
    const items = S.res.alerts.filter(a => (!ft || a.type === ft) && (!fs || stOf(a.id) === fs));
    $('#caseList').replaceChildren(...(items.length ? items.map(a => h('li', {},
      h('button', { type: 'button', 'aria-current': a.id === S.sel ? 'true' : 'false', onclick: () => { S.sel = a.id; renderList(); renderCase(); $('#caseView').focus(); } },
        h('div', { class: 'row1' }, h('span', {}, a.id, ' · ', a.primary), h('span', { class: 'score' }, a.score)),
        h('div', { class: 'row2' }, h('span', { class: 'chip t-' + a.type }, NAMES[a.type]), ' ', h('span', { class: 'chip st-' + stOf(a.id) }, stOf(a.id)), ' ', tk(a.total))))) :
      [h('li', { class: 'small' }, S.res.alerts.length ? 'No cases match this filter.' : 'No suspicious patterns found with the current rules.')]));
  }

  /* ---------- case detail ---------- */
  function renderCase() {
    const v = $('#caseView'); const a = S.res.alerts.find(x => x.id === S.sel);
    if (!a) { v.replaceChildren(h('p', {}, 'Select a case.')); return; }
    const txs = a.txIds.map(id => S.byId.get(id));
    const graph = h('div', { class: 'graph' });
    const rev = S.reviews[a.id] || {};
    v.replaceChildren(
      h('div', { class: 'casehead' },
        h('div', {}, h('span', { class: 'chip t-' + a.type }, NAMES[a.type]), h('h2', {}, `Case ${a.id}: ${a.primary}`),
          h('div', { class: 'small', lang: 'bn' }, NAMES_BN[a.type])),
        h('div', { class: 'meter' }, h('div', { class: 'small' }, `Risk score ${a.score}/100`),
          h('div', { class: 'bar', role: 'meter', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': a.score, 'aria-label': 'Risk score' }, h('i', { style: `width:${a.score}%` })))),
      h('div', {}, h('div', { class: 'langs', role: 'group', 'aria-label': 'Language' },
        h('button', { type: 'button', 'aria-pressed': S.lang === 'en', onclick: () => { S.lang = 'en'; renderCase(); } }, 'English'),
        h('button', { type: 'button', 'aria-pressed': S.lang === 'bn', onclick: () => { S.lang = 'bn'; renderCase(); } }, 'বাংলা'))),
      h('p', { class: 'reason', lang: S.lang }, Engine.explain(a, S.lang)),
      h('p', { class: 'small' }, `${txs.length} transactions · ${a.accounts.length} accounts · ${tk(a.total)} moved. Rule-based reason (no AI). Numbers on the arrows give the time order.`),
      graph,
      h('h3', {}, 'Transactions in this case'),
      h('div', { class: 'scroll' }, h('table', {},
        h('thead', {}, h('tr', {}, h('th', {}, '#'), h('th', {}, 'ID'), h('th', {}, 'Time'), h('th', {}, 'From'), h('th', {}, 'To'), h('th', { class: 'num' }, 'Amount'))),
        h('tbody', {}, txs.map((t, i) => h('tr', {}, h('td', {}, i + 1), h('td', { class: 'mono' }, t.id), h('td', { class: 'mono' }, t.time), h('td', {}, t.from), h('td', {}, t.to), h('td', { class: 'num' }, tk(t.amount))))))),
      aiBlock(a, txs),
      h('div', { class: 'review' },
        h('div', {}, 'Decision: ', h('span', { class: 'verdict st-' + stOf(a.id) }, stOf(a.id).toUpperCase())),
        h('label', { for: 'note' }, 'Analyst note'),
        h('textarea', { id: 'note', rows: 2, maxlength: 500, placeholder: 'Why you confirmed or dismissed this case' }, rev.note || ''),
        h('div', { class: 'btns' },
          h('button', { class: 'btn red', type: 'button', onclick: () => decide(a.id, 'confirmed') }, 'Confirm suspicious'),
          h('button', { class: 'btn', type: 'button', onclick: () => decide(a.id, 'dismissed') }, 'Dismiss'),
          h('button', { class: 'btn ghost', type: 'button', onclick: () => decide(a.id, 'open') }, 'Reopen'))));
    Graph.draw(graph, a, txs);
  }

  function decide(id, st) {
    const note = ($('#note') && $('#note').value.trim()) || '';
    if (st === 'open') delete S.reviews[id]; else S.reviews[id] = { status: st, note, at: new Date().toISOString() };
    store.set(S.key, S.reviews);
    const next = st !== 'open' && S.res.alerts.find(a => a.id !== id && stOf(a.id) === 'open');
    status(`Case ${id} marked ${st}.` + (next ? ` Next open case: ${next.id}.` : ''));
    renderStats(); renderList(); renderCase();
  }

  /* ---------- AI note ---------- */
  function aiBlock(a, txs) {
    const box = h('div', { class: 'ai', 'aria-live': 'polite' });
    const cached = S.ai[a.id + S.lang];
    const btn = h('button', { class: 'btn', type: 'button', onclick: () => askAI(a, txs, box, btn) }, cached ? 'Redraft AI note' : `Draft AI note (${S.lang === 'bn' ? 'বাংলা' : 'English'})`);
    box.append(h('h3', { style: 'margin-top:0' }, 'AI investigation note (Gemini)'),
      h('p', { class: 'small' }, 'Sends only this case\'s transactions to Google Gemini. Every transaction the AI cites is checked against this case.'), btn);
    if (cached) box.append(showAI(cached));
    return box;
  }

  async function askAI(a, txs, box, btn) {
    btn.disabled = true; btn.textContent = 'Drafting…';
    const old = box.querySelector('.airesult'); if (old) old.remove();
    try {
      const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), 40000);
      const r = await fetch('api/report', { method: 'POST', signal: ctl.signal, headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ lang: S.lang, case: { id: a.id, type: a.type, primary: a.primary, score: a.score, total: a.total, rule: Engine.explain(a, 'en') },
          transactions: txs.slice(0, 80).map(t => ({ id: t.id, from: t.from, to: t.to, amount: t.amount, time: t.time })) }) });
      const data = await r.json().catch(() => ({ error: r.status === 404 ? 'The AI service is only available on the deployed site.' : 'Unexpected server reply.' }));
      if (!r.ok) throw new Error(data.error || 'Request failed');
      S.ai[a.id + S.lang] = data; box.append(showAI(data));
      clearTimeout(timer);
    } catch (e) {
      if (e.name === 'AbortError') e.message = 'No answer within 40 seconds.';
      box.append(h('p', { class: 'warn airesult' }, 'AI note failed: ' + e.message + ' The rule-based reason above still applies.'));
    } finally { btn.disabled = false; btn.textContent = 'Redraft AI note'; }
  }

  function showAI(d) {
    const r = d.report; const ok = r.findings.filter(f => f.verified).length;
    return h('div', { class: 'airesult', lang: S.lang },
      h('p', {}, h('b', {}, r.summary)),
      h('p', { class: ok === r.findings.length ? 'ok' : 'warn' }, `Citation check: ${ok} of ${r.findings.length} findings cite only transactions in this case.`),
      r.findings.map(f => h('div', { class: 'find' + (f.verified ? '' : ' bad') }, f.text, ' ',
        h('span', { class: 'mono small' }, f.tx_ids.length ? '[' + f.tx_ids.join(', ') + ']' : ''),
        f.verified ? '' : h('span', { class: 'warn small' }, f.removed.length ? ` Unverified: cited ${f.removed.join(', ')}, not in this case.` : ' Unverified: no transaction cited.'))),
      r.innocent.length ? h('div', {}, h('h3', {}, 'Could be harmless if'), h('ul', {}, r.innocent.map(x => h('li', {}, x)))) : '',
      r.next.length ? h('div', {}, h('h3', {}, 'Suggested next checks'), h('ul', {}, r.next.map(x => h('li', {}, x)))) : '',
      h('p', { class: 'small' }, `Model: ${d.model}. AI drafts can be wrong; the analyst decides.`));
  }

  /* ---------- accounts and rules ---------- */
  function renderAccounts() {
    const rows = S.res.accounts;
    $('#acctTable').replaceChildren(
      h('thead', {}, h('tr', {}, h('th', {}, 'Account'), h('th', { class: 'num' }, 'Risk'), h('th', {}, 'Cases'))),
      h('tbody', {}, rows.length ? rows.map(r => h('tr', {}, h('td', { class: 'mono' }, r.account), h('td', { class: 'num' }, r.score),
        h('td', {}, r.cases.map(id => h('button', { class: 'btn small ghost', type: 'button', onclick: () => { S.sel = id; selectTab('cases'); renderList(); renderCase(); } }, id))))) :
        h('tr', {}, h('td', { colspan: 3 }, 'No flagged accounts.'))));
  }

  const RULES = [
    ['fanMin', 'Fan-in / fan-out: distinct accounts', 2, 100, 1], ['fanHours', 'Fan window (hours)', 1, 720, 1],
    ['cycleMaxLen', 'Round trip: max accounts in loop', 3, 6, 1], ['cycleHours', 'Round trip window (hours)', 1, 720, 1],
    ['cycleKeepMin', 'Round trip: min share kept per hop (0-1)', 0.1, 1, 0.05], ['threshold', 'Reporting threshold (৳, demo value)', 1000, 10000000, 1000],
    ['structBand', 'Just-below band (0-1 of threshold)', 0.5, 0.99, 0.01], ['structMin', 'Structuring: min payments', 2, 50, 1],
    ['structHours', 'Structuring window (hours)', 1, 168, 1], ['passHours', 'Pass-through: max hours to leave', 0.25, 48, 0.25],
    ['passShare', 'Pass-through: min share sent on (0-1)', 0.1, 1, 0.05], ['passMin', 'Pass-through: min incoming (৳)', 100, 10000000, 100]
  ];
  function renderRules() {
    $('#rulesForm').replaceChildren(...RULES.map(([k, label, min, max, step]) => h('div', {},
      h('label', { for: 'r-' + k }, label), h('input', { id: 'r-' + k, type: 'number', min, max, step, value: S.cfg[k], required: true }))),
      h('div', { class: 'full' }, h('button', { class: 'btn red', type: 'submit' }, 'Re-run detection'), ' ',
        h('button', { class: 'btn ghost', type: 'button', onclick: () => { S.cfg = Object.assign({}, Engine.DEFAULTS); run(); status('Rules reset to defaults.'); } }, 'Reset defaults')));
  }
  $('#rulesForm').addEventListener('submit', e => {
    e.preventDefault();
    const cfg = {};
    for (const [k, label, min, max] of RULES) {
      const v = Number($('#r-' + k).value);
      if (!Number.isFinite(v) || v < min || v > max) { status(`${label} must be between ${min} and ${max}.`, true); return; }
      cfg[k] = v;
    }
    S.cfg = cfg; run(); status(`Re-ran detection: ${S.res.alerts.length} case(s).`);
  });

  /* ---------- export ---------- */
  const cell = v => { let s = String(v == null ? '' : v); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
  $('#btnExport').addEventListener('click', () => {
    const rows = [['case', 'pattern', 'primary_account', 'score', 'amount_bdt', 'transactions', 'status', 'analyst_note', 'reason']];
    for (const a of S.res.alerts) rows.push([a.id, NAMES[a.type], a.primary, a.score, a.total, a.txIds.join(' '), stOf(a.id), (S.reviews[a.id] || {}).note || '', Engine.explain(a, 'en')]);
    download('moneytrail-review.csv', rows.map(r => r.map(cell).join(',')).join('\n') + '\n');
  });
  $('#btnPrint').addEventListener('click', () => window.print());

  /* ---------- tabs ---------- */
  const TABS = ['cases', 'accounts', 'rules'];
  function selectTab(name) {
    for (const t of TABS) {
      const on = t === name; const b = $('#tab-' + t);
      b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1; $('#view-' + t).hidden = !on;
      if (on) b.focus();
    }
  }
  TABS.forEach((t, i) => {
    $('#tab-' + t).addEventListener('click', () => selectTab(t));
    $('#tab-' + t).addEventListener('keydown', e => {
      if (e.key === 'ArrowRight') selectTab(TABS[(i + 1) % TABS.length]);
      if (e.key === 'ArrowLeft') selectTab(TABS[(i + TABS.length - 1) % TABS.length]);
    });
  });
})();

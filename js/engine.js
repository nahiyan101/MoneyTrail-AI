/* MoneyTrail detection engine. Pure functions, no DOM, so it runs in the browser and in Node tests.
   Every alert lists the exact transactions behind it and the numbers that triggered it. */
(function (root) {
  'use strict';

  const DEFAULTS = {
    fanMin: 8,            // distinct counterparties ...
    fanHours: 48,         // ... inside this window
    cycleMaxLen: 5,       // longest loop searched (accounts)
    cycleHours: 72,       // whole loop must finish inside this time
    cycleKeepMin: 0.7,    // each hop keeps at least 70% of the first hop's amount
    threshold: 50000,     // reporting threshold used by the structuring rule (demo value, configurable)
    structBand: 0.9,      // "just below" = 90% to 100% of the threshold
    structMin: 4,         // this many just-below payments ...
    structHours: 24,      // ... inside this window
    passHours: 2,         // money leaves within this time ...
    passShare: 0.8,       // ... and at least this share of what arrived
    passMin: 20000        // only incoming amounts at least this big
  };

  const WEIGHT = { cycle: 40, structuring: 35, fanin: 30, fanout: 30, passthrough: 20 };
  const HOUR = 3600000;
  const MAX_ROWS = 20000;

  /* ---------- CSV input ---------- */

  function splitCSV(text) {
    const rows = []; let row = []; let cell = ''; let q = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) {
        if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
        else if (ch === '"') q = false;
        else cell += ch;
      } else if (ch === '"') q = true;
      else if (ch === ',') { row.push(cell); cell = ''; }
      else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text[i + 1] === '\n') i++;
        row.push(cell); rows.push(row); row = []; cell = '';
      } else cell += ch;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    return rows.filter(r => r.some(c => c.trim() !== ''));
  }

  const ALIASES = {
    id: ['id', 'tx_id', 'txid', 'transaction_id'],
    from: ['from', 'sender', 'from_account', 'source'],
    to: ['to', 'receiver', 'to_account', 'target', 'destination'],
    amount: ['amount', 'amount_bdt', 'value'],
    time: ['time', 'timestamp', 'datetime', 'date'],
    label: ['label', 'ground_truth']
  };

  function parseTime(s) {
    let v = String(s).trim().replace(' ', 'T');
    if (/^\d{4}-\d{2}-\d{2}$/.test(v)) v += 'T00:00';
    if (!/(Z|[+-]\d{2}:?\d{2})$/.test(v)) v += 'Z';     // no zone given: treat consistently as UTC
    const ms = Date.parse(v);
    return Number.isNaN(ms) ? null : ms;
  }

  function parseCSV(text) {
    const rows = splitCSV(String(text).replace(/^﻿/, ''));
    if (!rows.length) return { txs: [], errors: ['The file is empty.'] };
    const head = rows[0].map(h => h.trim().toLowerCase());
    const col = {};
    for (const k in ALIASES) col[k] = head.findIndex(h => ALIASES[k].includes(h));
    const missing = ['from', 'to', 'amount', 'time'].filter(k => col[k] < 0);
    if (missing.length) return { txs: [], errors: ['Missing column(s): ' + missing.join(', ') + '. Needed: from, to, amount, time.'] };

    const txs = []; const errors = []; const seen = new Set();
    const body = rows.slice(1, MAX_ROWS + 1);
    if (rows.length - 1 > MAX_ROWS) errors.push('Only the first ' + MAX_ROWS + ' rows were loaded.');
    body.forEach((r, i) => {
      const line = i + 2;
      const get = k => (col[k] >= 0 ? (r[col[k]] || '').trim() : '');
      const from = get('from'); const to = get('to');
      const amount = Number(get('amount').replace(/,/g, ''));
      const t = parseTime(get('time'));
      let id = get('id') || 'T' + line;
      if (!from || !to) return errors.push('Row ' + line + ': missing account.');
      if (from === to) return errors.push('Row ' + line + ': sender and receiver are the same.');
      if (!(amount > 0) || !Number.isFinite(amount)) return errors.push('Row ' + line + ': amount must be a positive number.');
      if (t === null) return errors.push('Row ' + line + ': time not understood.');
      if (seen.has(id)) id = id + '-' + line;
      seen.add(id);
      txs.push({ id, from, to, amount: Math.round(amount * 100) / 100, time: get('time'), t, label: get('label') });
    });
    txs.sort((a, b) => a.t - b.t || a.id.localeCompare(b.id));
    return { txs, errors };
  }

  /* ---------- detectors ---------- */

  function index(txs) {
    const out = new Map(); const inc = new Map();
    for (const tx of txs) {
      if (!out.has(tx.from)) out.set(tx.from, []);
      if (!inc.has(tx.to)) inc.set(tx.to, []);
      out.get(tx.from).push(tx); inc.get(tx.to).push(tx);
    }
    return { out, inc };
  }

  /* Many different senders into one account (fan-in) or one account to many receivers (fan-out). */
  function detectFan(ix, cfg, dir) {
    const map = dir === 'fanin' ? ix.inc : ix.out;
    const other = dir === 'fanin' ? 'from' : 'to';
    const alerts = [];
    for (const [acct, list] of map) {
      if (list.length < cfg.fanMin) continue;
      const counts = new Map(); let lo = 0; let best = null;
      for (let hi = 0; hi < list.length; hi++) {
        counts.set(list[hi][other], (counts.get(list[hi][other]) || 0) + 1);
        while (list[hi].t - list[lo].t > cfg.fanHours * HOUR) {
          const k = list[lo][other]; const n = counts.get(k) - 1;
          n ? counts.set(k, n) : counts.delete(k); lo++;
        }
        if (counts.size >= cfg.fanMin && (!best || counts.size > best.distinct)) {
          best = { distinct: counts.size, txs: list.slice(lo, hi + 1) };
        }
      }
      if (best) {
        const hours = (best.txs[best.txs.length - 1].t - best.txs[0].t) / HOUR;
        alerts.push(make(dir, acct, best.txs, { distinct: best.distinct, hours: round1(hours) }));
      }
    }
    return alerts;
  }

  /* Money that travels through several accounts and comes back to where it started. */
  function detectCycles(ix, cfg) {
    const found = new Map();
    const limit = 200;
    for (const [start, edges] of ix.out) {
      for (const first of edges) {
        const path = [first]; const visited = new Set([start, first.to]);
        (function dfs(node) {
          if (found.size >= limit) return;
          const last = path[path.length - 1];
          for (const e of ix.out.get(node) || []) {
            if (e.t <= last.t || e.t - first.t > cfg.cycleHours * HOUR) continue;
            if (e.amount < first.amount * cfg.cycleKeepMin || e.amount > first.amount * 1.05) continue;
            if (e.to === start && path.length + 1 >= 3) {
              const loop = path.concat(e);
              const key = loop.map(x => x.id).sort().join('|');
              if (!found.has(key)) found.set(key, loop);
            } else if (!visited.has(e.to) && path.length + 1 < cfg.cycleMaxLen) {
              visited.add(e.to); path.push(e); dfs(e.to); path.pop(); visited.delete(e.to);
            }
          }
        })(first.to);
      }
    }
    return [...found.values()].map(loop => {
      const kept = loop[loop.length - 1].amount / loop[0].amount;
      const hours = (loop[loop.length - 1].t - loop[0].t) / HOUR;
      return make('cycle', loop[0].from, loop, { hops: loop.length, hours: round1(hours), keptPct: Math.round(kept * 100) });
    });
  }

  /* Repeated payments kept just under the reporting threshold. */
  function detectStructuring(ix, cfg) {
    const alerts = []; const lowEdge = cfg.threshold * cfg.structBand;
    for (const [acct, list] of ix.out) {
      const near = list.filter(tx => tx.amount >= lowEdge && tx.amount < cfg.threshold);
      let lo = 0; let best = null;
      for (let hi = 0; hi < near.length; hi++) {
        while (near[hi].t - near[lo].t > cfg.structHours * HOUR) lo++;
        if (hi - lo + 1 >= cfg.structMin && (!best || hi - lo + 1 > best.length)) best = near.slice(lo, hi + 1);
      }
      if (best) alerts.push(make('structuring', acct, best, { count: best.length, threshold: cfg.threshold }));
    }
    return alerts;
  }

  /* An account that receives a large amount and sends most of it on almost at once. */
  function detectPassThrough(ix, cfg) {
    const alerts = [];
    for (const [acct, incoming] of ix.inc) {
      const outgoing = ix.out.get(acct) || [];
      const used = new Set(); const txs = []; let events = 0; let fastest = Infinity;
      for (const inTx of incoming) {
        if (inTx.amount < cfg.passMin) continue;
        let sum = 0; const outs = [];
        for (const o of outgoing) {
          if (used.has(o.id) || o.t < inTx.t || o.t - inTx.t > cfg.passHours * HOUR) continue;
          outs.push(o); sum += o.amount;
          if (sum >= inTx.amount * cfg.passShare) break;
        }
        if (sum >= inTx.amount * cfg.passShare) {
          events++; txs.push(inTx, ...outs); outs.forEach(o => used.add(o.id));
          fastest = Math.min(fastest, (outs[outs.length - 1].t - inTx.t) / 60000);
        }
      }
      if (events) alerts.push(make('passthrough', acct, txs, { events, minutes: Math.round(fastest) }));
    }
    return alerts;
  }

  /* ---------- alerts, scores ---------- */

  const round1 = n => Math.round(n * 10) / 10;

  function make(type, primary, txs, metrics) {
    const uniq = [...new Map(txs.map(t => [t.id, t])).values()].sort((a, b) => a.t - b.t);
    const accounts = [...new Set(uniq.flatMap(t => [t.from, t.to]))];
    const total = uniq.reduce((s, t) => s + t.amount, 0);
    const score = Math.min(100, WEIGHT[type] + Math.round(Math.log10(1 + total / 10000) * 15));
    return { id: '', type, primary, accounts, txIds: uniq.map(t => t.id), total, metrics, score };
  }

  function analyze(txs, options) {
    const cfg = Object.assign({}, DEFAULTS, options || {});
    const ix = index(txs);
    const alerts = [
      ...detectCycles(ix, cfg), ...detectStructuring(ix, cfg),
      ...detectFan(ix, cfg, 'fanin'), ...detectFan(ix, cfg, 'fanout'), ...detectPassThrough(ix, cfg)
    ].sort((a, b) => b.score - a.score || b.total - a.total);
    alerts.forEach((a, i) => { a.id = 'C-' + String(i + 1).padStart(3, '0'); });

    const risk = new Map();
    for (const a of alerts) {
      for (const acct of a.accounts) {
        const r = risk.get(acct) || { account: acct, score: 0, cases: [] };
        r.score = Math.min(100, r.score + (acct === a.primary ? WEIGHT[a.type] : Math.round(WEIGHT[a.type] / 2)));
        r.cases.push(a.id); risk.set(acct, r);
      }
    }
    const accounts = [...risk.values()].sort((a, b) => b.score - a.score || a.account.localeCompare(b.account));
    const flagged = new Set(alerts.flatMap(a => a.txIds));
    const allAccounts = new Set(txs.flatMap(t => [t.from, t.to]));
    return {
      cfg, alerts, accounts,
      stats: {
        txs: txs.length, accounts: allAccounts.size, alerts: alerts.length,
        flaggedTx: flagged.size,
        flaggedAmount: txs.filter(t => flagged.has(t.id)).reduce((s, t) => s + t.amount, 0),
        totalAmount: txs.reduce((s, t) => s + t.amount, 0)
      }
    };
  }

  /* Plain-language reason, written by rules (no AI), in English and Bangla. */
  function explain(a, lang) {
    const m = a.metrics; const bn = lang === 'bn';
    const tk = n => '৳' + Math.round(n).toLocaleString('en-IN');
    switch (a.type) {
      case 'cycle': return bn
        ? `টাকা ${m.hops}টি ধাপে ${a.accounts.length}টি অ্যাকাউন্ট ঘুরে ${m.hours} ঘণ্টার মধ্যে ${a.primary}-এর কাছে ফিরে এসেছে। শুরুর টাকার ${m.keptPct}% ফিরেছে।`
        : `Money went through ${a.accounts.length} accounts in ${m.hops} hops and came back to ${a.primary} within ${m.hours} hours, with ${m.keptPct}% of the first amount returning.`;
      case 'fanin': return bn
        ? `${m.hours} ঘণ্টার মধ্যে ${m.distinct}টি আলাদা অ্যাকাউন্ট থেকে ${a.primary}-এ টাকা জমা হয়েছে।`
        : `${a.primary} received money from ${m.distinct} different accounts within ${m.hours} hours.`;
      case 'fanout': return bn
        ? `${a.primary} ${m.hours} ঘণ্টার মধ্যে ${m.distinct}টি আলাদা অ্যাকাউন্টে টাকা পাঠিয়েছে।`
        : `${a.primary} sent money to ${m.distinct} different accounts within ${m.hours} hours.`;
      case 'structuring': return bn
        ? `${a.primary} একদিনের মধ্যে ${m.count}টি লেনদেন করেছে, প্রতিটি সীমা ${tk(m.threshold)}-এর ঠিক নিচে।`
        : `${a.primary} made ${m.count} payments within a day, each just under the ${tk(m.threshold)} threshold.`;
      case 'passthrough': return bn
        ? `${a.primary}-এ বড় অঙ্কের টাকা আসার পর বেশিরভাগই দ্রুত অন্যত্র চলে গেছে (${m.events} বার, সবচেয়ে দ্রুত ${m.minutes} মিনিটে)।`
        : `Large amounts reached ${a.primary} and most of each left again quickly (${m.events} time(s), fastest in ${m.minutes} minutes).`;
    }
    return '';
  }

  /* Ground-truth check, only when the data carries a label column (the synthetic demo does). */
  function evaluate(txs, alerts) {
    if (!txs.some(t => t.label)) return null;
    const schemes = new Map();
    for (const t of txs) if (t.label && t.label !== 'normal') {
      if (!schemes.has(t.label)) schemes.set(t.label, []);
      schemes.get(t.label).push(t.id);
    }
    const flagged = new Set(alerts.flatMap(a => a.txIds));
    const labelOf = new Map(txs.map(t => [t.id, t.label || 'normal']));
    const result = [...schemes].map(([name, ids]) => {
      const hit = ids.filter(id => flagged.has(id)).length;
      return { name, size: ids.length, hit, detected: hit / ids.length >= 0.5 };
    });
    const falseAlerts = alerts.filter(a => a.txIds.every(id => labelOf.get(id) === 'normal')).length;
    const normalFlagged = [...flagged].filter(id => labelOf.get(id) === 'normal').length;
    return { schemes: result, detected: result.filter(s => s.detected).length, falseAlerts, normalFlagged, alerts: alerts.length };
  }

  const api = { DEFAULTS, WEIGHT, parseCSV, parseTime, analyze, explain, evaluate };
  if (typeof module !== 'undefined') module.exports = api; else root.Engine = api;
})(this);

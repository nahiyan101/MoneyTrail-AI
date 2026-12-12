/* Vercel serverless function: drafts an investigation note for one case with Google Gemini.
   The API key stays on the server (GEMINI_API_KEY). The browser never sees it. */
'use strict';

const MODELS = [process.env.GEMINI_MODEL, 'gemini-3-flash-preview', 'gemini-flash-latest', 'gemini-2.5-flash'].filter(Boolean);
const MAX_TX = 80;
const hits = new Map();          // best-effort rate limit per IP (resets when the function restarts)

function limited(ip) {
  const now = Date.now(); const list = (hits.get(ip) || []).filter(t => now - t < 60000);
  list.push(now); hits.set(ip, list);
  return list.length > 8;
}

function cleanCase(body) {
  const c = body && body.case; const txs = body && body.transactions;
  if (!c || typeof c.type !== 'string' || !Array.isArray(txs) || !txs.length || txs.length > MAX_TX) return null;
  const s = (v, n) => String(v == null ? '' : v).slice(0, n);
  return {
    lang: body.lang === 'bn' ? 'bn' : 'en',
    kase: { id: s(c.id, 12), type: s(c.type, 20), primary: s(c.primary, 40), rule: s(c.rule, 400), score: Number(c.score) || 0, total: Number(c.total) || 0 },
    txs: txs.map(t => ({ id: s(t.id, 40), from: s(t.from, 40), to: s(t.to, 40), amount: Number(t.amount) || 0, time: s(t.time, 25) }))
  };
}

function prompt({ lang, kase, txs }) {
  return [
    'You are helping an anti-money-laundering analyst at a Bangladeshi mobile financial service review one alert.',
    'Use ONLY the transactions given. Do not invent accounts, amounts, times or facts. Do not accuse anyone: this is a lead for a human to check, not proof.',
    `Write in ${lang === 'bn' ? 'Bangla (বাংলা), plain and simple' : 'plain English'}.`,
    'Return JSON with exactly these keys:',
    '{"summary": string (2-3 sentences),',
    ' "findings": [{"text": string, "tx_ids": [ids of the transactions this finding is based on]}] (2 to 4 items),',
    ' "innocent_explanations": [string] (1 or 2 ordinary reasons this pattern could be harmless),',
    ' "next_steps": [string] (2 or 3 checks the analyst should do)}',
    '',
    'Alert raised by the rule engine:', JSON.stringify(kase),
    'Transactions in this case:', JSON.stringify(txs)
  ].join('\n');
}

async function callGemini(text, key) {
  let lastErr = 'no model available';
  for (const model of MODELS) {
    const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), 18000);
    const gen = { temperature: 0.2, responseMimeType: 'application/json' };
    if (/2\.5-flash/.test(model)) gen.thinkingConfig = { thinkingBudget: 0 };   // faster answers
    let r;
    try {
      r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST', signal: ctl.signal,
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text }] }], generationConfig: gen })
      });
    } catch (e) {
      lastErr = e.name === 'AbortError' ? model + ' did not answer within 18 seconds' : 'could not reach Gemini';
      continue;
    } finally { clearTimeout(timer); }
    if (r.status === 404 || r.status === 429 || r.status === 503) { lastErr = model + ' unavailable (' + r.status + ')'; continue; }   // try the next model
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error((data.error && data.error.message) || 'Gemini error ' + r.status);
    const out = data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts;
    if (!out) throw new Error('Gemini returned no text');
    return { model, text: out.map(p => p.text || '').join('') };
  }
  throw new Error(lastErr);
}

/* Keeps only what can be checked: every cited transaction id must belong to this case. */
function verify(raw, txs) {
  let j; try { j = JSON.parse(raw.replace(/^```(json)?|```$/g, '').trim()); } catch (e) { return null; }
  const ids = new Set(txs.map(t => t.id));
  const arr = v => (Array.isArray(v) ? v : []).map(x => String(x)).slice(0, 6);
  const findings = (Array.isArray(j.findings) ? j.findings : []).slice(0, 6).map(f => {
    const cited = arr(f && f.tx_ids);
    const bad = cited.filter(id => !ids.has(id));
    return { text: String((f && f.text) || ''), tx_ids: cited.filter(id => ids.has(id)), verified: cited.length > 0 && bad.length === 0, removed: bad };
  });
  return { summary: String(j.summary || ''), findings, innocent: arr(j.innocent_explanations), next: arr(j.next_steps) };
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Use POST' });
  const key = process.env.GEMINI_API_KEY;
  if (!key) return res.status(503).json({ error: 'AI is not configured on this server (GEMINI_API_KEY missing).' });
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0] || 'local';
  if (limited(ip)) return res.status(429).json({ error: 'Too many requests. Wait a minute.' });
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = null; } }
  const input = cleanCase(body);
  if (!input) return res.status(400).json({ error: 'Send one case with 1 to ' + MAX_TX + ' transactions.' });
  try {
    const { model, text } = await callGemini(prompt(input), key);
    const report = verify(text, input.txs);
    if (!report) return res.status(502).json({ error: 'The AI answer was not valid JSON. Try again.' });
    return res.status(200).json({ model, report });
  } catch (e) {
    return res.status(502).json({ error: String(e.message || e).slice(0, 300) });
  }
};
module.exports.verify = verify;
module.exports.cleanCase = cleanCase;

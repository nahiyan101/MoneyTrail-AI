# MoneyTrail AI

**Follow the money. Explain every alert.** · টাকার পথ ধরে খুঁজুন।

MoneyTrail AI is a case desk for analysts at mobile financial services. It reads wallet-to-wallet transactions, finds five common money-laundering patterns with graph rules, explains every alert in English and Bangla, and lets Gemini draft an investigation note whose citations are checked.

**Team:** Double Trouble (TAX-080) · **Competition:** TechArenaX Vibe Coding Challenge Season 01
**Theme:** 03 Power Everyday Business · **Category:** Personal Finance & Smart Commerce

## The problem
Mobile wallets make money move in minutes, and launderers use that speed: they split money, pass it through hired "mule" accounts and move it on before anyone looks. Analysts have to find these few patterns among thousands of ordinary payments, usually from spreadsheets, and then write up why each one is suspicious.

**Target users:** transaction-monitoring and compliance analysts at mobile financial services, small banks and microfinance institutions, and students learning anti-money-laundering (AML) work.

## What it does
1. **Load** the synthetic demo set (574 transactions, 151 accounts) or upload a CSV with `from, to, amount, time` (optional `id`, `label`).
2. **Detect** five patterns, each opening a case with the exact transactions behind it:

| Pattern | Rule (defaults, all editable) |
|---|---|
| Round trip (cycle) | Money passes through 3 to 5 accounts and returns to the start within 72 h, each hop keeping at least 70% of the first amount |
| Split under threshold (structuring) | 4 or more payments within 24 h, each between 90% and 100% of a reporting threshold (demo value ৳50,000) |
| Collection (fan-in) | 8 or more different senders into one account within 48 h |
| Distribution (fan-out) | One account to 8 or more different receivers within 48 h |
| Fast pass-through | At least 80% of a ৳20,000+ deposit leaves within 2 h |

3. **Score** each case and each account (0 to 100).
4. **Explain** every case with a rule-based sentence in English or Bangla, a money map (SVG graph with time order and amounts) and the transaction table.
5. **AI note:** Gemini drafts a summary, findings, possible innocent explanations and next checks, in English or Bangla. The server checks that every transaction the AI cites belongs to the case, and marks any finding that fails as unverified.
6. **Review:** confirm or dismiss each case with a note, then export a CSV or print the report.
7. **Self-check:** on labelled data, it reports how many planted schemes were found and how many normal payments were flagged.

## What works and what doesn't
**Working:** CSV upload with validation, all five detectors, scores, Bangla/English explanations, money maps, Accounts view, editable rules, review with saved decisions (browser storage), CSV export, print, self-check, AI note with citation check.

**Limits (honest list):**
- The demo data is **synthetic** and the schemes were planted by us. The self-check shows the rules work as designed, not real-world accuracy.
- Detection is **rule-based**, not a trained model. AI is used only to draft notes.
- Thresholds are demo values, not official regulatory limits.
- The AI note needs the deployed server with a Gemini key. Without it, everything else still works.
- Reviews are saved only in the browser in use. No accounts or shared database.
- Alerts are leads for a person to check, not proof of a crime.

**Planned:** more patterns (layering chains, dormant accounts waking up), a shared case database, and testing with an MFS partner on real anonymised data.

## Data and privacy
Detection runs entirely in the browser. Only when the analyst presses "Draft AI note" is that one case (account IDs, amounts, times) sent through our server to Google Gemini. Do not upload real customer data to the public demo.

## Run it
- Static: open with any web server, e.g. `python -m http.server`, then visit `http://localhost:8000`.
- With AI: deploy on Vercel and set the environment variable `GEMINI_API_KEY` (optional `GEMINI_MODEL`). The key stays on the server and is never in this repository.
- Tests: `npm test` (Node 18+). 11 tests cover the detectors, CSV parsing, the demo self-check, and the AI citation check.

## Structure
```
index.html            page
css/style.css         styles
js/engine.js          detection engine (pure functions, tested in Node)
js/demo-data.js       seeded synthetic data with 5 planted schemes
js/graph.js           money map (SVG)
js/app.js             interface
api/report.js         Vercel function: Gemini note + citation check
tests/                Node tests
data/sample-transactions.csv
```

## AI tools used
- **Claude (Anthropic)**, Claude Code / Claude app: planning, writing the code, tests and documentation.
- **Google Gemini API** (gemini-2.5-flash, falling back to gemini-flash-latest): drafts the investigation notes inside the app.

No third-party JavaScript libraries. Fonts: Archivo, IBM Plex Mono and Hind Siliguri from Google Fonts (SIL Open Font License).

## Security checks
- No API key in the repository: Gemini is called only from `api/report.js`, which reads `GEMINI_API_KEY` from the server environment.
- Uploaded CSV values are always inserted as text, never as HTML (tested with a script-injection CSV).
- Exported CSV cells that start with `= + - @` are escaped so spreadsheet apps don't run them as formulas.
- The AI endpoint accepts only POST, at most 80 transactions per case, trims every field, and limits each visitor to 8 requests a minute.
- AI output is parsed as JSON and every cited transaction is checked against the case; nothing from the AI is trusted as HTML.
- `vercel.json` sets a strict Content Security Policy (scripts only from this site), plus `nosniff`, referrer and permissions headers.
- Uploads are capped at 5 MB and 20,000 rows.

# Project notes

- 12 Dec 22:30: picked MoneyTrail AI (fintech, Theme 3) for its complexity; detection must work without AI so the demo never depends on the API.
- Hosting: Vercel (static files + `api/report.js`). Key only in Vercel env `GEMINI_API_KEY`.
- Engine verified: 5/5 planted schemes found on seeds 42, 1, 7, 99, 2026; 0 false cases on seed 42.
- Browser-tested (desktop and 390 px phone) with a mocked AI reply; no console errors; CSV values never rendered as HTML.
- Security pass done (secrets scan, no innerHTML, CSP via vercel.json). Not yet tested: the live Gemini call (only on the deployed site).

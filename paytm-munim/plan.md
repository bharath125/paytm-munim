# Paytm Munim — Build Plan (Team Neorange)

Source: pitch doc https://claude.ai/artifact/4YiBYHSHQkBd8wXugERXTX

## Goal
Build a working prototype of Munim that proves the pilot thesis: **a merchant who gets visible value (ledger, reconciliation,
forecast, credit) routes more of their payments through Paytm.** Pilot metric: Paytm share of the merchant's digital collections
(+15 pp vs control by day 45; kill if < 5 pp or weekly use < 20%).

## HACKATHON MODE (demo today 1 PM) — decisions locked
- Stack: **Node only**, zero dependencies (built-in http + fetch), one vanilla HTML page. No Python, no DB, no install.
- Voice: browser Web Speech API (Chrome) for Hindi, Telugu, Kannada, Tamil, English. Free; no key needed.
- Parsing: OpenRouter LLM (cheap model, ~$0.0002 per call) with regex fallback. Key stays server-side in `.env`.
- Built: voice ledger + read-back confirm, dues, MDR value meter, Paytm-share metric, reconciliation flag, 14-day forecast, credit illustration.
- Cut: real ASR service, real lender/AA integrations, auth, DB, Phases 8-9 beyond the pitch slide.
- Run: `node --experimental-default-type=module server.js` then open http://localhost:3000

## Scope decision (original, pre-hackathon)
We have no access to real Paytm data, Soundbox firmware or lenders. So the build is a **prototype on simulated data**:
- Soundbox simulator (web) instead of real device
- Synthetic merchant transactions instead of Paytm data
- Rule/model-based credit *illustration*, not a real lending flow

## Proposed stack (change if you prefer)
| Layer | Choice | Why |
|---|---|---|
| Backend API | Node 20 + Express (or FastAPI if ML-heavy) | team already knows Node |
| DB | MongoDB (or SQLite for the demo) | matches existing skills |
| Speech-to-text | Bhashini / AI4Bharat IndicWhisper; Whisper as fallback | Indic languages |
| Intent parsing | LLM with a strict JSON schema | "Ramesh ko 500 udhaar" → ledger entry |
| Forecast | Python (Prophet / statsmodels) service | simple, explainable |
| Merchant UI | React + MUI (Soundbox simulator + merchant app) | demo-able |

## Folder layout
```
paytm-munim/
├── docs/        pitch, assumptions, compliance notes
├── services/    api, voice, forecast, credit (one folder each)
├── apps/        merchant-app, soundbox-sim
├── data/        synthetic data generators + fixtures
└── plan.md
```

## Steps

### Phase 0 — Foundations (days 1–2)
1. Confirm scope, stack and demo date with the team.
2. `git init`, README, `.env.example`, lint/format config, CI placeholder.
3. Write `docs/assumptions.md`: the 50 lakh segment, ₹3,500/yr revenue split, MDR math (0.4% above ₹2,000, cap ₹300). Mark each as "to verify".
4. Define the data model: Merchant, Customer (debtor), LedgerEntry, Payment (UPI/card/cash), Settlement, CreditOffer, ConsentRecord.

### Phase 1 — Synthetic data (days 2–3)
5. Generator for ~1,000 merchants (kirana, pharmacy, hardware, electronics, wholesale) with 12 months of daily transactions, seasonality, cash/UPI mix, a few missing settlements.
6. Seed script + fixtures used by every later phase and by tests.

### Phase 2 — Core API + ledger (days 3–6)
7. Express API: merchants, ledger entries, payments, settlements (CRUD + paginate).
8. Ledger rules: udhaar given/received, cash in, running balance per customer.
9. Unit tests for ledger math (balance, reversals).

### Phase 3 — Voice ledger (days 5–9)  ← headline feature
10. Voice service: audio in → transcript (Hindi/Hinglish first, then one more language).
11. Intent parser: transcript → structured entry `{type, party, amount, mode}` with confidence score.
12. Confirmation loop: Soundbox reads back "Ramesh, ₹500 udhaar — sahi hai?" before saving; low confidence asks again.
13. Eval set of ~100 recorded/typed utterances; track parse accuracy.

### Phase 4 — Auto-reconciliation + daily summary (days 8–11)
14. Match UPI/card/cash entries to settlements; flag mismatches and missing settlements.
15. Daily spoken summary text (sales, dues, flagged items) → TTS.

### Phase 5 — Cash-flow forecast (days 10–13)
16. Forecast service: 7–14 day shortfall prediction from history + seasonality.
17. Alert rule: warn when projected balance < threshold; backtest on synthetic data.

### Phase 6 — MDR value meter + credit illustration (days 12–15)
18. Monthly MDR calculation per merchant and a "value delivered" figure (time saved, recovered dues, avoided shortfalls).
19. Flow-based credit: simple score from Paytm-routed volume + ledger health → illustrative limit that grows with Paytm share. Clearly labelled illustrative; no real lending.

### Phase 7 — Apps (days 8–16, parallel)
20. Soundbox simulator: mic button, voice replies, daily summary playback.
21. Merchant app: ledger, dues, reconciliation, forecast chart, MDR meter, credit card. Translations (en/hi) from day one.

### Phase 8 — Consent, compliance, pilot instrumentation (days 15–18)
22. Consent screens and `ConsentRecord` (DPDP) for voice + ledger data; delete-my-data endpoint.
23. Never advise splitting payments to dodge MDR thresholds — add a guardrail test.
24. Pilot analytics: event tracking, treatment/control assignment, share-of-collections calculation (mock Account Aggregator feed), kill-rule dashboard.

### Phase 9 — Demo and pitch pack (days 18–20)
25. End-to-end demo script (voice entry → reconciliation → shortfall alert → credit offer → MDR meter).
26. Seed-data demo mode, short screen recording, update the pitch doc with real prototype numbers (voice accuracy, forecast error).

## Open questions to resolve early
1. Is this for a hackathon demo date? (sets how much of Phases 5–8 we cut)
2. Which languages for the demo: Hindi only, or Hindi + one more?
3. Do we have Bhashini / LLM API access, or use open models?
4. Backend preference: Node only, or Node + Python ML services?

## Suggested first build session
Phase 0 + Phase 1 (repo, data model, synthetic data), then start the voice-ledger parser, since it carries the pitch.

# Paytm Munim — Team Neorange

An AI business assistant for the Paytm Soundbox. Hackathon prototype built on **synthetic data**.

- Voice ledger in Hindi, Telugu, Kannada, Tamil and English ("Ramesh ko 500 udhaar diya")
- MDR value meter, Paytm share of collections, auto-reconciliation, 14-day cash-flow forecast
- Illustrative flow-based credit limit

Pitch and build plan: see [plan.md](plan.md).

## Run

Requires Node 20+. No dependencies to install.

```bash
cp .env.example .env   # then add your keys
npm start
```

Open http://localhost:3000 in Chrome and allow the microphone.

Without keys the app still runs: parsing falls back to a basic regex parser and voice to the browser's built-in speech.

| Variable | Purpose |
|---|---|
| `OPENROUTER_API_KEY` | LLM that turns a spoken sentence into a ledger entry |
| `ELEVENLABS_API_KEY` | Speech-to-text (Scribe) and multilingual text-to-speech |

## Notes
- All merchant numbers are synthetic. Credit limits and "value delivered" use stated illustrative assumptions.
- Keys live only in `.env` (git-ignored) and are used server-side.

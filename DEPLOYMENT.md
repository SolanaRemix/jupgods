# DEPLOYMENT.md

## Build & Start
```bash
npm install
npm test
npm run lint
npm run build
NODE_ENV=production npm start
```

## Required Production Secrets
- `GEMINI_API_KEY` — Gemini API access for market intelligence.
- `SOLANA_RPC_URL` / `SOLANA_RPC_FALLBACK_URL` — Helius / QuickNode / Triton mainnet endpoints.
- `POSTGRES_*` — PostgreSQL 15+ connection settings after running `migrations/001_initial_schema.sql`.
- `REDIS_URL` — Optional distributed lock/queue backing store for multi-replica worker fleets.
- `AUTOMATION_KMS_KEY` — 32+ byte secret (or external KMS/HSM adapter) required before unlocking live mainnet autonomous signing.

## Container Deployment (Cloud Run)
Use the included `Dockerfile` on port `3000` with minimum instances `>= 1` and CPU always allocated so the background worker loop remains continuously active independent of open browsers.

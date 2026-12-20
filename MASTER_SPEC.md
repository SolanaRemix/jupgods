# JUPITER GODS — MASTER_SPEC.md

**Product:** JUPITER GODS  
**Release:** V1.0.0  
**Status:** Production Engineering Build (Paper/Live-Feed Execution Verified; Live Mainnet Broadcast Blocked on KMS Signer Provisioning)

## 1. Architecture Summary
- **Frontend:** React 19 + Vite + Tailwind CSS v4 + Recharts (mobile-first Night Desk terminal).
- **Backend:** Express (`server.ts`) with Server-Sent Events (`/api/stream`), Zod validation, rate limiting, and persistent background worker loop (`server/engine.ts`).
- **Perpetuals Integration:** Jupiter Perpetuals V2 (`PERPHjGBqRHArX4DySjwM6UJHiR3sWAatqfdBS2qQJu`) JLP pool core markets (`SOL-PERP`, `BTC-PERP`, `ETH-PERP`).
- **Market Data:** Live Binance Spot/Klines with CoinGecko and Pyth Hermes oracle failovers.
- **AI Intelligence:** Server-side `@google/genai` (`interactions.create` with `gemini-helium`), strictly post-validated by deterministic risk bounds.
- **Storage:** Durable atomic local state (`data/jupiter-gods-state.json`) with SHA-256 hash-chained audit logs; complete 22-table PostgreSQL migration provided in `migrations/001_initial_schema.sql` for Cloud Run / Postgres deployment.

## 2. Autonomous Signing Architecture
- Browser wallets (`Phantom`, `Solflare`, `Backpack`) cannot sign unattended in the background.
- **Option B (Implemented):** Isolated, user-created automation vault using `@solana/web3.js` `Keypair.generate()` with AES-256-GCM envelope encryption keyed by `AUTOMATION_KMS_KEY`. When `AUTOMATION_KMS_KEY` is unset, plaintext private keys are **never** stored, and live mainnet background broadcast stays explicitly `BLOCKED`.
- Seed phrases are never collected.

## 3. Core Trading Lifecycle
`MARKET_DISCOVERY -> SIGNAL_GENERATION -> SIGNAL_VALIDATION -> RISK_APPROVAL -> POSITION_SIZING -> AUTHORIZED_TRANSACTION -> SIGNATURE -> BROADCAST -> CONFIRMATION -> POSITION_RECONCILIATION -> CONTINUOUS_MONITORING -> CLOSE_DECISION -> VERIFIED_CLOSURE -> REOPEN_EVALUATION`

## 4. Risk Gates (Enforced Server-Side)
1. Emergency Shutdown
2. Authorization Expiry
3. Stale Data / Oracle Freshness
4. Max Daily Loss
5. Max Weekly Loss
6. Max Drawdown
7. Max Open Positions
8. Max Collateral Allocation %
9. Max Market Exposure
10. Max Leverage (250x requires explicit acknowledgment)
11. Consecutive Loss Circuit Breaker
12. Daily Trade Count & Slippage / Liquidity Caps

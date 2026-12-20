# API.md

All endpoints return JSON and run behind Zod schema validation and per-IP rate limiting.

- `GET /api/health` — Server, RPC slot/latency, market count, and audit chain integrity.
- `GET /api/state` — Full `TerminalState` snapshot.
- `GET /api/stream` — Server-Sent Events stream pushing live `TerminalState` updates.
- `POST /api/scan` — Trigger an immediate market discovery & strategy evaluation cycle.
- `POST /api/quote` — Compute Jupiter Perps quote, liquidation distance, fees, borrow cost, and proposal payload.
- `POST /api/positions/open` — Open a risk-checked paper position with `idempotencyKey`.
- `POST /api/positions/:id/close` — Close an open position (allowed even during emergency stop).
- `PATCH /api/positions/:id/tpsl` — Update Take-Profit / Stop-Loss levels.
- `PATCH /api/policy` — Update Autopilot mode, status, markets, sizing, leverage, and reopen settings.
- `PATCH /api/risk` — Update 12-limit server-side Risk Engine parameters (enforces 250x high-risk ack).
- `PATCH /api/strategies/:id` — Toggle strategy or tune SL/TP/markets.
- `POST /api/emergency-stop` / `POST /api/emergency-stop/clear` — Halt or clear emergency shutdown.
- `POST /api/wallet/verify` — Server-side Ed25519 Solana signature verification.
- `GET /api/wallet/balance/:pubkey` — Live Solana Mainnet SOL balance lookup.
- `POST /api/wallet/automation/create|revoke|refresh` — Option B isolated automation wallet lifecycle.
- `POST /api/tx/verify` — Check real Solana Mainnet transaction confirmation status.
- `POST /api/ai/analyze` — Run server-side Gemini market intelligence analysis.
- `POST /api/backtest` — Run deterministic historical candle backtest.
- `POST /api/account/reset-paper` — Reset paper ledger and strategy counters.

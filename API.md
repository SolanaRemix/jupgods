# JUPITER GODS — Backend API Reference (V1.0.0)

## Health, State & Streaming
- `GET /api/health` — Live server, RPC slot/latency, audit chain validity, and market feed count.
- `GET /api/state` — Full typed `TerminalState` including capital controls, provider plugins, billing state, jobs, and audit logs.
- `GET /api/stream` — Server-Sent Events live stream.

## Jupiter Perpetuals V2 Adapter
- `GET /api/jupiter/program` — Verifies `PERPHjGBqRHArX4DySjwM6UJHiR3sWAatqfdBS2qQJu` executable status on Solana Mainnet.
- `GET /api/jupiter/markets` — Discovered markets distinguished from currently tradeable markets.
- `GET /api/jupiter/health` — Program verification + REST API reachability + circuit breaker state.
- `GET /api/jupiter/market-stats?mint=<pubkey>` — Proxies documented `GET /v1/market-stats` with validation, caching, and tracing.
- `GET /api/jupiter/pool-info?mint=<pubkey>` — Proxies documented `GET /v1/pool-info`.
- `GET /api/jupiter/positions?walletAddress=<pubkey>` — Proxies documented `GET /v1/positions`.
- `GET /api/jupiter/trades?walletAddress=<pubkey>` — Proxies documented `GET /v1/trades`.
- `POST /api/quote` — Computes deterministic fees, borrow costs, price impact, and liquidation buffer (proposal only).
- `POST /api/oracle/crosscheck` — Compares spot price against Jupiter Price API v3.

## Trading, Risk & Worker Control
- `POST /api/scan` — Triggers live market scan and strategy evaluation.
- `POST /api/positions/open` — Opens a position subject to all risk gates, hard capital limits, and idempotency keys.
- `POST /api/positions/:id/close` — Closes an open position (remains unlocked during emergency stop).
- `PATCH /api/positions/:id/tpsl` — Updates TP/SL protection levels.
- `PATCH /api/policy` — Updates automation policy, reopen cooldown, and mode.
- `PATCH /api/risk` — Updates risk limits including `maxTradingCapitalUsd`, `maxCollateralPerPositionUsd`, and `maxTotalExposureUsd`.
- `PATCH /api/strategies/:id` — Enables/disables or configures any of the 9 strategy modules.
- `POST /api/jobs/:id/retry` — Requeues a `DEAD_LETTER` background worker job.
- `POST /api/emergency-stop` / `POST /api/emergency-stop/clear` — Immediate halt/recovery.

## Wallet & Automated Vault Security
- `POST /api/wallet/verify` — Verifies Ed25519 wallet signature server-side.
- `GET /api/wallet/balance/:pubkey` — Reads live SOL balance.
- `POST /api/wallet/automation/create` — Generates isolated capped automation wallet (encrypted via AES-256-GCM when `AUTOMATION_KMS_KEY` is set).
- `POST /api/wallet/automation/revoke` — Revokes authority and purges encrypted key envelope.
- `POST /api/wallet/automation/refresh` — Refreshes automation vault SOL balance.
- `POST /api/wallet/automation/allowlist` — Updates verified Solana withdrawal allowlist (max 10 addresses).
- `POST /api/tx/verify` — Checks Solana transaction signature status on chain.

## User-Enabled Provider Plugins & Vault
- `POST /api/providers/:id/toggle` — Enables or disables a modular provider plugin.
- `POST /api/providers/:id/credential` — Encrypts and saves a user-supplied API credential (never returned in plaintext).
- `POST /api/providers/:id/test` — Runs a real live probe before marking a provider connected.

## SOL Platform Billing
- `POST /api/billing/quote` — Generates timestamped SOL fee quote using live SOL/USD spot rate and unique payment reference.
- `POST /api/billing/verify-payment` — Verifies submitted Solana tx signature on chain before confirming payment.

## Protected Admin Control Center (RBAC)
Requires `Authorization: Bearer <ADMIN_SECRET_TOKEN>` or `x-admin-token` matching server `ADMIN_SECRET_TOKEN` (>=16 chars). Mutating routes return HTTP `403` when unauthorized.
- `GET /api/admin/overview` — RBAC status, audit chain health, dead-letter count, payment counts.
- `POST /api/admin/providers/:id/availability` — Enables/disables a provider platform-wide.
- `PATCH /api/admin/billing/plans/:id` — Updates plan pricing without altering active user agreements retroactively.
- `POST /api/admin/billing/refund` — Records an audited refund entry.

# JUPITER GODS — Acceptance Evidence (V1.0.0)

## Automated Build & Test Verification
- `npm test` (`vitest run`): **2 test files passed, 18/18 tests passed** (`tests/core.test.ts`: 7/7, `tests/lifecycle.test.ts`: 11/11).
- `compile_applet` (Vite production build): **Build succeeded**.
- `lint_applet` (`tsc --noEmit`): **0 errors**.

## Live Infrastructure & Protocol Verification
- **Jupiter Perpetuals V2 On-Chain Program**: `PERPHjGBqRHArX4DySjwM6UJHiR3sWAatqfdBS2qQJu` verified executable on Solana Mainnet via live RPC `getAccountInfo`.
- **Market Feeds**: US-accessible live pricing via Coinbase Exchange (`api.exchange.coinbase.com`), Binance.US fallback, and Jupiter Lite Price API v3 (`lite-api.jup.ag/price/v3`).
- **Audit Chain**: SHA-256 hash-chained audit logs verified intact across boot reconciliation, wallet, risk, provider, billing, and admin actions.

## Security & Custody Evidence
- **Hard User Capital Limits**: Verified that account equity above `maxTradingCapitalUsd` is never treated as authorized trading capital.
- **No Plaintext Secrets**: Provider API credentials and automation signing keys use AES-256-GCM envelope encryption (`PROVIDER_VAULT_KEY` / `AUTOMATION_KMS_KEY`); decrypted key buffers are zeroized in `finally` blocks.
- **Admin RBAC**: Mutating `/api/admin/*` routes enforce timing-safe bearer/`x-admin-token` verification against `ADMIN_SECRET_TOKEN` (>=16 chars) and reject unauthorized requests with HTTP `403`. Admins cannot override user capital limits or access signing keys.
- **4-Way Fee Separation**: Jupiter protocol fees, Solana network fees, third-party provider fees, and JUPITER GODS platform fees are tracked separately.

## Genuine External Blockers (Honest Disclosure)
1. **Live Mainnet Autonomous Broadcast — BLOCKED**: Requires `AUTOMATION_KMS_KEY` (or external KMS/HSM), dedicated Solana RPC (`SOLANA_RPC_URL`), and a funded isolated automation vault wallet. No fake mainnet execution success is ever emitted.
2. **GitHub Repository / PR Sync — BLOCKED**: `.git` is not initialized inside the AI Studio container. Connect a GitHub repository via the AI Studio GitHub panel to commit and open pull requests.
3. **Production Treasury & Admin Secrets — CONFIGURATION REQUIRED**: Set `PLATFORM_TREASURY_ADDRESS` and `ADMIN_SECRET_TOKEN` in production environment variables before accepting real SOL subscription payments or enabling admin mutations.
4. **PostgreSQL Hosting — CONFIGURATION REQUIRED**: Local atomic JSON store (`data/jupiter-gods-state.json`) runs cleanly for single-instance operation; apply `migrations/001_initial_schema.sql` to a hosted PostgreSQL instance for multi-worker deployment.

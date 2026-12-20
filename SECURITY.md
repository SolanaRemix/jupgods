# JUPITER GODS — Security & Custody Architecture (V1.0.0)

## Custody & Signing Disclosure
- Browser wallet connection verifies ownership via Ed25519 signature (`tweetnacl`). The app **never** requests seed phrases or existing wallet private keys.
- Unattended background trading uses an **isolated, capped automation wallet** (Option B). When `AUTOMATION_KMS_KEY` (>=32 chars) is configured, secrets are encrypted with **AES-256-GCM envelope encryption**. Without `AUTOMATION_KMS_KEY`, no private key is persisted and live mainnet broadcast remains strictly `BLOCKED`.
- Decrypted signing buffers are zeroized inside `finally` blocks (`secretBytes.fill(0)`, `decrypted.fill(0)`).
- Revoking the automation wallet immediately sets `revoked = true`, disables autonomous mode, and purges the encrypted key envelope.

## Hard User Capital Controls
- `maxTradingCapitalUsd`, `maxCollateralPerPositionUsd`, and `maxTotalExposureUsd` are enforced server-side inside `server/riskEngine.ts`.
- Account equity above `maxTradingCapitalUsd` is **never** treated as authorized trading capital.
- Neither AI recommendations nor platform admins can override user capital limits, withdraw trading collateral, or access signing keys.

## Provider Credential Vault
- Optional user-supplied API keys (e.g. CoinGecko, Gemini) are encrypted server-side with AES-256-GCM using `PROVIDER_VAULT_KEY` (falling back to `AUTOMATION_KMS_KEY`).
- Only masked indicators (`CG-••••9876` or `env:*`) are ever serialized to frontend responses; ciphertext and plaintext are never exposed.

## Admin RBAC & Audit Trail
- Mutating `/api/admin/*` routes verify `ADMIN_SECRET_TOKEN` (>=16 chars) using `crypto.timingSafeEqual` and fail closed with HTTP `403`.
- All sensitive actions (auth, risk updates, execution, wallet, providers, billing, admin) append to a **SHA-256 hash-chained audit log** verified continuously on boot and state reads.

## HTTP & Runtime Hardening
- `x-powered-by` disabled, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`.
- Strict Zod input validation and per-IP rate limiting on mutating routes.
- Safe-read retry policy: only idempotent `GET` requests retry on transient upstream failures; mutating `POST` trade requests never auto-retry.

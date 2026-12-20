# SECURITY.md

## Core Security Controls
1. **No Seed Phrases:** JUPITER GODS never prompts for, transmits, or stores user wallet seed phrases.
2. **Envelope Encryption:** Isolated Option B automation wallet keys are encrypted with AES-256-GCM using `AUTOMATION_KMS_KEY`. When unset, plaintext private keys are discarded and live broadcast stays `BLOCKED`.
3. **Server-Side Secrets:** `GEMINI_API_KEY`, `SOLANA_RPC_URL`, `JUPITER_API_KEY`, and `AUTOMATION_KMS_KEY` live exclusively on the server and are never exposed to client bundles.
4. **Input Validation & Rate Limiting:** Every API route validates payloads via Zod; mutating routes apply per-IP rate limiting; baseline `X-Content-Type-Options: nosniff` and `Referrer-Policy: no-referrer` headers are set.
5. **Ed25519 Signature Verification:** Wallet authentication verifies detached signatures server-side with `tweetnacl`.
6. **AI Prompt Boundary:** External market feeds are treated strictly as untrusted data; Gemini proposals cannot directly invoke executions and are deterministically clamped and risk-gated.
7. **Immutable Hash-Chained Audit Log:** Every trade, risk change, wallet action, and emergency stop appends a SHA-256 hash referencing `prevHash`.
8. **Idempotency:** Duplicate execution attempts sharing an `idempotencyKey` are rejected server-side.

# RUNBOOK.md

## Incident Response

### Emergency Shutdown
1. Click **Stop** in the header (or `POST /api/emergency-stop`).
2. All autonomous openings and reopens halt immediately; existing open positions remain closable manually and remain protected by TP/SL & liquidation guards.
3. Verify audit entry `EMERGENCY_STOP_ACTIVATED` in **Settings → Audit Log**.
4. Clear shutdown only after diagnosing root cause (`POST /api/emergency-stop/clear` sets engine to `PAUSED`).

### Stale Data / Provider Outage
- If Binance, CoinGecko, and Pyth fail simultaneously, the Risk Engine automatically switches status to `STALE_DATA_HALT`.
- Verify upstream reachability in **Settings → Provider Health Diagnostics**.

### Audit Chain Integrity Failure
- If `auditChainValid` reports `false` on `/api/health`, halt all trading immediately and restore from the latest verified backup snapshot.

### Automation Wallet Compromise / Revocation
- Open **Wallet → Revoke & Purge** (`POST /api/wallet/automation/revoke`) to immediately invalidate authority and erase the encrypted key envelope.

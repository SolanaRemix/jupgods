# DATABASE.md

## Production PostgreSQL Schema
`migrations/001_initial_schema.sql` defines all 22 tables for PostgreSQL 15+:
`users`, `wallets`, `automation_wallets`, `signer_authorizations`, `strategies`, `strategy_versions`, `market_snapshots`, `signals`, `signal_evaluations`, `risk_profiles`, `automation_policies`, `positions`, `orders`, `executions`, `trade_history`, `automation_jobs`, `automation_events`, `provider_health`, `notifications`, `audit_logs`, `system_metrics`, `backtest_runs`.

## Runtime Persistence in Preview Container
In single-container preview environments without an attached Postgres service, `server/store.ts` persists state atomically to `data/jupiter-gods-state.json` via temporary file write + `fs.renameSync`. Every sensitive action is appended to a SHA-256 hash-chained `auditLogs` array verified on read.

## Backup & Restore
- **PostgreSQL:** `pg_dump -Fc "$POSTGRES_DB" > backup.dump` and `pg_restore -d "$POSTGRES_DB" backup.dump`.
- **Local Store:** Snapshot `data/jupiter-gods-state.json` and validate `auditChainValid` via `/api/health`.

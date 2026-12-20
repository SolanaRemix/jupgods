-- JUPITER GODS V1.0.0 — Production PostgreSQL Schema Migration
-- Compatible with PostgreSQL 15+ (Cloud SQL / RDS / Supabase / Self-hosted)
-- Run with: psql -h $POSTGRES_HOST -U $POSTGRES_USER -d $POSTGRES_DB -f migrations/001_initial_schema.sql

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. users
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT UNIQUE,
  role TEXT NOT NULL DEFAULT 'TRADER' CHECK (role IN ('ADMIN', 'OPERATOR', 'TRADER', 'AUDITOR')),
  display_name TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. wallets (connected non-custodial user wallets)
CREATE TABLE IF NOT EXISTS wallets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  public_key TEXT NOT NULL UNIQUE,
  provider TEXT NOT NULL CHECK (provider IN ('PHANTOM', 'SOLFLARE', 'BACKPACK', 'VERIFIED_KEYPAIR')),
  verified_signature TEXT,
  verified_at TIMESTAMPTZ,
  is_primary BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_wallets_user_id ON wallets(user_id);

-- 3. automation_wallets (isolated Option B wallets — NEVER store plaintext secret keys)
CREATE TABLE IF NOT EXISTS automation_wallets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  public_key TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL,
  authority_mode TEXT NOT NULL CHECK (authority_mode IN ('ISOLATED_KMS_WALLET', 'DELEGATED_ONCHAIN_UNAVAILABLE', 'BROWSER_MANUAL')),
  kms_key_ref TEXT,
  encrypted_key_envelope BYTEA,
  max_collateral_usd NUMERIC(18, 4) NOT NULL CHECK (max_collateral_usd >= 0),
  max_leverage NUMERIC(8, 2) NOT NULL CHECK (max_leverage >= 1 AND max_leverage <= 250),
  permitted_markets TEXT[] NOT NULL DEFAULT ARRAY['SOL-PERP', 'BTC-PERP', 'ETH-PERP'],
  withdrawal_allowlist TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  is_revoked BOOLEAN NOT NULL DEFAULT FALSE,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. signer_authorizations
CREATE TABLE IF NOT EXISTS signer_authorizations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  automation_wallet_id UUID NOT NULL REFERENCES automation_wallets(id) ON DELETE CASCADE,
  scope TEXT[] NOT NULL,
  max_notional_usd NUMERIC(18, 4) NOT NULL,
  high_risk_250x_ack BOOLEAN NOT NULL DEFAULT FALSE,
  high_risk_250x_ack_at TIMESTAMPTZ,
  user_wallet_signature TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. strategies
CREATE TABLE IF NOT EXISTS strategies (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  short_code TEXT NOT NULL,
  description TEXT NOT NULL,
  is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. strategy_versions
CREATE TABLE IF NOT EXISTS strategy_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  strategy_id TEXT NOT NULL REFERENCES strategies(id) ON DELETE CASCADE,
  version TEXT NOT NULL,
  entry_rule TEXT NOT NULL,
  exit_rule TEXT NOT NULL,
  stop_loss_pct NUMERIC(8, 4) NOT NULL,
  take_profit_pct NUMERIC(8, 4) NOT NULL,
  max_holding_minutes INTEGER NOT NULL,
  min_liquidity_usd NUMERIC(18, 2) NOT NULL,
  max_slippage_bps INTEGER NOT NULL,
  min_risk_reward NUMERIC(8, 2) NOT NULL,
  regime_filter TEXT NOT NULL,
  parameters JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (strategy_id, version)
);

-- 7. market_snapshots
CREATE TABLE IF NOT EXISTS market_snapshots (
  id BIGSERIAL PRIMARY KEY,
  symbol TEXT NOT NULL CHECK (symbol IN ('SOL-PERP', 'BTC-PERP', 'ETH-PERP')),
  price NUMERIC(24, 8) NOT NULL,
  change_24h_pct NUMERIC(10, 4),
  volume_24h_usd NUMERIC(24, 2),
  liquidity_usd NUMERIC(24, 2),
  open_interest_usd NUMERIC(24, 2),
  funding_rate_hourly_bps NUMERIC(12, 6),
  volatility_pct NUMERIC(10, 4),
  source TEXT NOT NULL,
  source_reliability NUMERIC(5, 4) NOT NULL,
  is_stale BOOLEAN NOT NULL DEFAULT FALSE,
  captured_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_market_snapshots_symbol_time ON market_snapshots(symbol, captured_at DESC);

-- 8. signals
CREATE TABLE IF NOT EXISTS signals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  strategy_id TEXT NOT NULL REFERENCES strategies(id),
  symbol TEXT NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('LONG', 'SHORT', 'FLAT')),
  confidence NUMERIC(5, 4) NOT NULL CHECK (confidence >= 0 AND confidence <= 1),
  entry_price NUMERIC(24, 8) NOT NULL,
  target_price NUMERIC(24, 8),
  stop_price NUMERIC(24, 8),
  risk_reward NUMERIC(10, 4),
  regime TEXT NOT NULL,
  source TEXT NOT NULL,
  indicators JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 9. signal_evaluations
CREATE TABLE IF NOT EXISTS signal_evaluations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  signal_id UUID NOT NULL REFERENCES signals(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('APPROVED', 'REJECTED', 'EXECUTED', 'DUPLICATE_SKIPPED', 'EXPIRED')),
  rationale TEXT NOT NULL,
  rejection_reason TEXT,
  evaluated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 10. risk_profiles
CREATE TABLE IF NOT EXISTS risk_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  max_daily_loss_usd NUMERIC(18, 4) NOT NULL,
  max_weekly_loss_usd NUMERIC(18, 4) NOT NULL,
  max_collateral_allocation_pct NUMERIC(6, 2) NOT NULL,
  max_open_positions INTEGER NOT NULL,
  max_market_exposure_usd NUMERIC(18, 4) NOT NULL,
  max_leverage NUMERIC(8, 2) NOT NULL,
  high_risk_250x_authorized BOOLEAN NOT NULL DEFAULT FALSE,
  max_drawdown_pct NUMERIC(6, 2) NOT NULL,
  max_consecutive_losses INTEGER NOT NULL,
  max_slippage_bps INTEGER NOT NULL,
  min_liquidity_usd NUMERIC(18, 2) NOT NULL,
  max_execution_retries INTEGER NOT NULL,
  max_daily_trade_count INTEGER NOT NULL,
  max_stale_data_seconds INTEGER NOT NULL,
  circuit_breaker_tripped BOOLEAN NOT NULL DEFAULT FALSE,
  circuit_breaker_reason TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 11. automation_policies
CREATE TABLE IF NOT EXISTS automation_policies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  mode TEXT NOT NULL CHECK (mode IN ('FULL_AUTOPILOT', 'PAPER_AUTOPILOT', 'MANUAL')),
  status TEXT NOT NULL CHECK (status IN ('RUNNING', 'PAUSED', 'EMERGENCY_STOP', 'STALE_DATA_HALT', 'PROVIDER_HALT')),
  authorized_markets TEXT[] NOT NULL DEFAULT ARRAY['SOL-PERP', 'BTC-PERP', 'ETH-PERP'],
  reopen_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  reopen_cooldown_minutes INTEGER NOT NULL DEFAULT 10,
  max_reopens_per_day INTEGER NOT NULL DEFAULT 6,
  base_collateral_per_trade_usd NUMERIC(18, 4) NOT NULL,
  default_leverage NUMERIC(8, 2) NOT NULL,
  auto_tp_sl_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  emergency_stop_active BOOLEAN NOT NULL DEFAULT FALSE,
  emergency_stop_reason TEXT,
  authorization_expires_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 12. positions
CREATE TABLE IF NOT EXISTS positions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  idempotency_key TEXT NOT NULL UNIQUE,
  symbol TEXT NOT NULL,
  side TEXT NOT NULL CHECK (side IN ('LONG', 'SHORT')),
  strategy_id TEXT NOT NULL REFERENCES strategies(id),
  collateral_usd NUMERIC(18, 4) NOT NULL,
  leverage NUMERIC(8, 2) NOT NULL,
  size_usd NUMERIC(18, 4) NOT NULL,
  size_asset NUMERIC(24, 10) NOT NULL,
  entry_price NUMERIC(24, 8) NOT NULL,
  mark_price NUMERIC(24, 8) NOT NULL,
  liquidation_price NUMERIC(24, 8) NOT NULL,
  take_profit_price NUMERIC(24, 8),
  stop_loss_price NUMERIC(24, 8),
  unrealized_pnl_usd NUMERIC(18, 4) NOT NULL DEFAULT 0,
  realized_pnl_usd NUMERIC(18, 4) NOT NULL DEFAULT 0,
  fees_paid_usd NUMERIC(18, 4) NOT NULL DEFAULT 0,
  borrow_accrued_usd NUMERIC(18, 4) NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK (status IN ('OPEN', 'CLOSING', 'CLOSED', 'RECONCILING')),
  execution_mode TEXT NOT NULL CHECK (execution_mode IN ('PAPER', 'LIVE_PROPOSAL', 'LIVE_CONFIRMED')),
  jupiter_position_pda TEXT,
  tx_signature TEXT,
  close_tx_signature TEXT,
  close_reason TEXT,
  opened_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  closed_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_positions_user_status ON positions(user_id, status);

-- 13. orders
CREATE TABLE IF NOT EXISTS orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  position_id UUID REFERENCES positions(id) ON DELETE SET NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  symbol TEXT NOT NULL,
  side TEXT NOT NULL CHECK (side IN ('LONG', 'SHORT')),
  order_type TEXT NOT NULL CHECK (order_type IN ('MARKET', 'LIMIT', 'TAKE_PROFIT', 'STOP_LOSS')),
  trigger_price NUMERIC(24, 8),
  size_usd NUMERIC(18, 4) NOT NULL,
  collateral_usd NUMERIC(18, 4) NOT NULL,
  leverage NUMERIC(8, 2) NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('PENDING', 'PROPOSED', 'SUBMITTED', 'FILLED', 'CANCELLED', 'REJECTED', 'EXPIRED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 14. executions
CREATE TABLE IF NOT EXISTS executions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  position_id UUID REFERENCES positions(id) ON DELETE SET NULL,
  order_id UUID REFERENCES orders(id) ON DELETE SET NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  action TEXT NOT NULL,
  execution_mode TEXT NOT NULL,
  price NUMERIC(24, 8) NOT NULL,
  size_usd NUMERIC(18, 4) NOT NULL,
  fees_usd NUMERIC(18, 4) NOT NULL,
  slippage_bps INTEGER NOT NULL,
  status TEXT NOT NULL,
  tx_signature TEXT,
  attempts INTEGER NOT NULL DEFAULT 1,
  error_message TEXT,
  executed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 15. trade_history
CREATE TABLE IF NOT EXISTS trade_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  position_id UUID NOT NULL REFERENCES positions(id),
  symbol TEXT NOT NULL,
  side TEXT NOT NULL,
  strategy_id TEXT NOT NULL REFERENCES strategies(id),
  collateral_usd NUMERIC(18, 4) NOT NULL,
  leverage NUMERIC(8, 2) NOT NULL,
  size_usd NUMERIC(18, 4) NOT NULL,
  entry_price NUMERIC(24, 8) NOT NULL,
  exit_price NUMERIC(24, 8) NOT NULL,
  gross_pnl_usd NUMERIC(18, 4) NOT NULL,
  fees_usd NUMERIC(18, 4) NOT NULL,
  net_pnl_usd NUMERIC(18, 4) NOT NULL,
  return_pct NUMERIC(10, 4) NOT NULL,
  hold_minutes INTEGER NOT NULL,
  close_reason TEXT NOT NULL,
  execution_mode TEXT NOT NULL,
  closed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_trade_history_user_closed ON trade_history(user_id, closed_at DESC);

-- 16. automation_jobs (durable worker queue)
CREATE TABLE IF NOT EXISTS automation_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_type TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('PENDING', 'RUNNING', 'COMPLETED', 'RETRYING', 'DEAD_LETTER')),
  idempotency_key TEXT NOT NULL UNIQUE,
  payload JSONB NOT NULL DEFAULT '{}'::JSONB,
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 3,
  locked_by TEXT,
  locked_until TIMESTAMPTZ,
  last_error TEXT,
  run_after TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_automation_jobs_queue ON automation_jobs(status, run_after);

-- 17. automation_events
CREATE TABLE IF NOT EXISTS automation_events (
  id BIGSERIAL PRIMARY KEY,
  job_id UUID REFERENCES automation_jobs(id) ON DELETE SET NULL,
  stage TEXT NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('INFO', 'WARN', 'CRITICAL')),
  message TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 18. provider_health
CREATE TABLE IF NOT EXISTS provider_health (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('HEALTHY', 'DEGRADED', 'DOWN', 'BLOCKED')),
  latency_ms INTEGER,
  reliability_score NUMERIC(5, 4) NOT NULL,
  endpoint TEXT NOT NULL,
  message TEXT,
  checked_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 19. notifications
CREATE TABLE IF NOT EXISTS notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id) ON DELETE CASCADE,
  level TEXT NOT NULL CHECK (level IN ('INFO', 'SUCCESS', 'WARN', 'CRITICAL')),
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 20. audit_logs (immutable SHA-256 hash chain)
CREATE TABLE IF NOT EXISTS audit_logs (
  seq BIGSERIAL PRIMARY KEY,
  id UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  category TEXT NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('INFO', 'WARN', 'CRITICAL')),
  summary TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::JSONB,
  prev_hash TEXT NOT NULL,
  hash TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 21. system_metrics
CREATE TABLE IF NOT EXISTS system_metrics (
  id BIGSERIAL PRIMARY KEY,
  metric_name TEXT NOT NULL,
  metric_value NUMERIC(24, 6) NOT NULL,
  labels JSONB NOT NULL DEFAULT '{}'::JSONB,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 22. backtest_runs
CREATE TABLE IF NOT EXISTS backtest_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  symbol TEXT NOT NULL,
  strategy_id TEXT NOT NULL REFERENCES strategies(id),
  timeframe TEXT NOT NULL,
  candle_count INTEGER NOT NULL,
  trades INTEGER NOT NULL,
  wins INTEGER NOT NULL,
  losses INTEGER NOT NULL,
  win_rate_pct NUMERIC(8, 4) NOT NULL,
  net_return_pct NUMERIC(10, 4) NOT NULL,
  max_drawdown_pct NUMERIC(8, 4) NOT NULL,
  profit_factor NUMERIC(10, 4) NOT NULL,
  sharpe_estimate NUMERIC(10, 4) NOT NULL,
  equity_curve JSONB NOT NULL,
  data_source TEXT NOT NULL,
  ran_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Row-Level Security examples (enable in multi-tenant production deployments)
ALTER TABLE positions ENABLE ROW LEVEL SECURITY;
ALTER TABLE orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE trade_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE risk_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE automation_policies ENABLE ROW LEVEL SECURITY;

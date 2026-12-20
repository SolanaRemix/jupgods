import 'dotenv/config';
import express from 'express';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { z } from 'zod';
import type { MarketSymbol, PositionSide, StrategyId } from './shared/types.ts';
import { TradingEngine } from './server/engine.ts';

const PORT = Number(process.env.PORT || 3000);
const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '512kb' }));

// Baseline security headers
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
});

// Simple per-IP rate limiter for mutating endpoints
const rateBuckets = new Map<string, { count: number; resetAt: number }>();
function rateLimit(req: express.Request, res: express.Response, next: express.NextFunction) {
  const key = req.ip || 'local';
  const now = Date.now();
  const bucket = rateBuckets.get(key);
  if (!bucket || now > bucket.resetAt) {
    rateBuckets.set(key, { count: 1, resetAt: now + 60_000 });
    return next();
  }
  bucket.count++;
  if (bucket.count > 90) {
    return res.status(429).json({ error: 'Too many requests. Please wait a moment.' });
  }
  return next();
}

const engine = new TradingEngine();
engine.start();

// Schemas
const SymbolSchema = z.enum(['SOL-PERP', 'BTC-PERP', 'ETH-PERP']);
const SideSchema = z.enum(['LONG', 'SHORT']);
const StrategyIdSchema = z.enum([
  'trend_following',
  'ema_crossover',
  'rsi_confirmation',
  'vwap_reversion',
  'momentum_breakout',
  'volume_expansion',
  'volatility_breakout',
  'multi_timeframe',
  'ai_intelligence',
]);

// --- Public Read & Streaming Endpoints ---

app.get('/api/health', (_req, res) => {
  const state = engine.getTerminalState();
  res.json({
    ok: true,
    version: state.version,
    status: state.policy.status,
    auditChainValid: state.auditChainValid,
    rpcSlot: state.rpcSlot,
    rpcLatencyMs: state.rpcLatencyMs,
    marketsLoaded: state.markets.length,
    serverTime: Date.now(),
  });
});

app.get('/api/state', (_req, res) => {
  res.json(engine.getTerminalState());
});

app.get('/api/stream', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const send = (payload: unknown) => {
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
  };

  send(engine.getTerminalState());
  const unsubscribe = engine.subscribe((state) => send(state));
  const keepAlive = setInterval(() => {
    res.write(': ping\n\n');
  }, 20000);

  req.on('close', () => {
    clearInterval(keepAlive);
    unsubscribe();
  });
});

// --- Market & Quote / Proposal ---

app.post('/api/scan', rateLimit, async (_req, res) => {
  try {
    const state = await engine.runCycle('MANUAL');
    res.json(state);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Scan failed.' });
  }
});

app.post('/api/quote', rateLimit, async (req, res) => {
  const parsed = z
    .object({
      symbol: SymbolSchema,
      side: SideSchema,
      collateralUsd: z.number().positive().max(1_000_000),
      leverage: z.number().min(1).max(250),
      slippageBps: z.number().min(1).max(500).default(35),
      ownerPublicKey: z.string().min(32).max(64).optional(),
      takeProfitPrice: z.number().positive().nullable().optional(),
      stopLossPrice: z.number().positive().nullable().optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid quote parameters', details: parsed.error.flatten() });
  }
  const markets = await engine.marketFeed.refresh(false, engine.store.get().riskProfile.maxStaleDataSeconds);
  const market = markets.find((m) => m.symbol === parsed.data.symbol);
  if (!market) {
    return res.status(503).json({ error: `Live market data unavailable for ${parsed.data.symbol}.` });
  }
  const quote = engine.jupiter.quotePosition({
    symbol: parsed.data.symbol as MarketSymbol,
    side: parsed.data.side as PositionSide,
    collateralUsd: parsed.data.collateralUsd,
    leverage: parsed.data.leverage,
    slippageBps: parsed.data.slippageBps,
    market,
    riskProfile: engine.store.get().riskProfile,
  });
  const proposal = parsed.data.ownerPublicKey
    ? engine.jupiter.buildProposalPayload({
        ownerPublicKey: parsed.data.ownerPublicKey,
        quote,
        takeProfitPrice: parsed.data.takeProfitPrice,
        stopLossPrice: parsed.data.stopLossPrice,
      })
    : null;
  res.json({ quote, proposal });
});

// --- Trading Actions ---

app.post('/api/positions/open', rateLimit, (req, res) => {
  const parsed = z
    .object({
      symbol: SymbolSchema,
      side: SideSchema,
      collateralUsd: z.number().positive().max(1_000_000),
      leverage: z.number().min(1).max(250),
      slippageBps: z.number().min(1).max(500).default(35),
      strategyId: StrategyIdSchema.default('trend_following'),
      takeProfitPrice: z.number().positive().nullable().optional(),
      stopLossPrice: z.number().positive().nullable().optional(),
      idempotencyKey: z.string().min(6).max(128),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid order payload', details: parsed.error.flatten() });
  }
  try {
    const pos = engine.openPositionInternal({
      symbol: parsed.data.symbol as MarketSymbol,
      side: parsed.data.side as PositionSide,
      collateralUsd: parsed.data.collateralUsd,
      leverage: parsed.data.leverage,
      slippageBps: parsed.data.slippageBps,
      strategyId: parsed.data.strategyId as StrategyId,
      takeProfitPrice: parsed.data.takeProfitPrice ?? null,
      stopLossPrice: parsed.data.stopLossPrice ?? null,
      idempotencyKey: parsed.data.idempotencyKey,
      isAutopilot: false,
      actor: 'user-manual',
    });
    res.json({ position: pos, state: engine.getTerminalState() });
  } catch (err) {
    res.status(409).json({ error: err instanceof Error ? err.message : 'Order rejected by risk engine.' });
  }
});

app.post('/api/positions/:id/close', rateLimit, (req, res) => {
  try {
    const pos = engine.closePosition(req.params.id, 'MANUAL_CLOSE', 'user');
    res.json({ position: pos, state: engine.getTerminalState() });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Could not close position.' });
  }
});

app.patch('/api/positions/:id/tpsl', rateLimit, (req, res) => {
  const parsed = z
    .object({
      takeProfitPrice: z.number().positive().nullable(),
      stopLossPrice: z.number().positive().nullable(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid TP/SL values.' });
  }
  try {
    const pos = engine.updatePositionTpSl(
      req.params.id,
      parsed.data.takeProfitPrice,
      parsed.data.stopLossPrice,
    );
    res.json({ position: pos, state: engine.getTerminalState() });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Update failed.' });
  }
});

// --- Autopilot, Strategies & Risk Policy ---

app.patch('/api/policy', rateLimit, (req, res) => {
  const parsed = z
    .object({
      mode: z.enum(['FULL_AUTOPILOT', 'PAPER_AUTOPILOT', 'MANUAL']).optional(),
      status: z.enum(['RUNNING', 'PAUSED']).optional(),
      authorizedMarkets: z.array(SymbolSchema).min(1).max(3).optional(),
      reopenEnabled: z.boolean().optional(),
      reopenCooldownMinutes: z.number().int().min(1).max(1440).optional(),
      maxReopensPerDay: z.number().int().min(0).max(50).optional(),
      baseCollateralPerTradeUsd: z.number().min(10).max(50000).optional(),
      defaultLeverage: z.number().min(1).max(250).optional(),
      autoTpSlEnabled: z.boolean().optional(),
      renewAuthorizationDays: z.number().int().min(1).max(30).optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid policy update', details: parsed.error.flatten() });
  }
  const state = engine.store.get();
  if (parsed.data.status === 'RUNNING' && state.policy.emergencyStopActive) {
    return res.status(409).json({ error: 'Cannot start engine while Emergency Shutdown is active.' });
  }
  if (parsed.data.defaultLeverage && parsed.data.defaultLeverage > state.riskProfile.maxLeverage) {
    return res.status(409).json({
      error: `Default leverage ${parsed.data.defaultLeverage}x exceeds risk limit (${state.riskProfile.maxLeverage}x).`,
    });
  }
  const { renewAuthorizationDays, ...rest } = parsed.data;
  Object.assign(state.policy, rest);
  if (renewAuthorizationDays) {
    state.policy.authorizationExpiresAt = Date.now() + renewAuthorizationDays * 86400 * 1000;
  }
  engine.store.audit({
    actor: 'user',
    action: 'AUTOPILOT_POLICY_UPDATED',
    category: 'AUTOPILOT',
    severity: 'INFO',
    summary: `Updated autopilot policy (mode=${state.policy.mode}, status=${state.policy.status}, leverage=${state.policy.defaultLeverage}x)`,
    metadata: { mode: state.policy.mode, status: state.policy.status },
  });
  engine.store.markDirty();
  res.json(engine.getTerminalState());
});

app.patch('/api/risk', rateLimit, (req, res) => {
  const parsed = z
    .object({
      maxDailyLossUsd: z.number().min(10).max(500000).optional(),
      maxWeeklyLossUsd: z.number().min(20).max(1_000_000).optional(),
      maxCollateralAllocationPct: z.number().min(5).max(100).optional(),
      maxOpenPositions: z.number().int().min(1).max(10).optional(),
      maxMarketExposureUsd: z.number().min(100).max(5_000_000).optional(),
      maxLeverage: z.number().min(1).max(250).optional(),
      highRisk250xAuthorized: z.boolean().optional(),
      maxDrawdownPct: z.number().min(1).max(90).optional(),
      maxConsecutiveLosses: z.number().int().min(1).max(20).optional(),
      maxSlippageBps: z.number().int().min(5).max(300).optional(),
      minLiquidityUsd: z.number().min(100000).max(500_000_000).optional(),
      maxDailyTradeCount: z.number().int().min(1).max(200).optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid risk profile settings', details: parsed.error.flatten() });
  }
  const state = engine.store.get();
  if (
    parsed.data.maxLeverage &&
    parsed.data.maxLeverage > 20 &&
    !(parsed.data.highRisk250xAuthorized ?? state.riskProfile.highRisk250xAuthorized)
  ) {
    return res.status(409).json({
      error: 'Explicit high-risk 250x authorization is required to raise leverage above 20x.',
    });
  }
  Object.assign(state.riskProfile, parsed.data);
  if (parsed.data.highRisk250xAuthorized) {
    state.riskProfile.highRisk250xAuthorizedAt = Date.now();
  } else if (parsed.data.highRisk250xAuthorized === false) {
    state.riskProfile.highRisk250xAuthorizedAt = null;
    if (state.riskProfile.maxLeverage > 20) state.riskProfile.maxLeverage = 20;
    if (state.policy.defaultLeverage > 20) state.policy.defaultLeverage = 20;
  }
  engine.store.audit({
    actor: 'user',
    action: 'RISK_PROFILE_UPDATED',
    category: 'RISK',
    severity: state.riskProfile.maxLeverage > 20 ? 'WARN' : 'INFO',
    summary: `Updated risk profile (maxLev=${state.riskProfile.maxLeverage}x, maxDailyLoss=$${state.riskProfile.maxDailyLossUsd}, 250xAck=${state.riskProfile.highRisk250xAuthorized})`,
  });
  engine.store.markDirty();
  res.json(engine.getTerminalState());
});

app.patch('/api/strategies/:id', rateLimit, (req, res) => {
  const parsed = z
    .object({
      enabled: z.boolean().optional(),
      stopLossPct: z.number().min(0.2).max(20).optional(),
      takeProfitPct: z.number().min(0.3).max(50).optional(),
      markets: z.array(SymbolSchema).min(1).max(3).optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid strategy configuration.' });
  }
  const state = engine.store.get();
  const strat = state.strategies.find((s) => s.id === req.params.id);
  if (!strat) return res.status(404).json({ error: 'Strategy not found.' });
  Object.assign(strat, parsed.data);
  engine.store.audit({
    actor: 'user',
    action: 'STRATEGY_UPDATED',
    category: 'AUTOPILOT',
    severity: 'INFO',
    summary: `Strategy ${strat.name}: enabled=${strat.enabled}`,
    metadata: { strategyId: strat.id, enabled: strat.enabled },
  });
  engine.store.markDirty();
  res.json(engine.getTerminalState());
});

app.post('/api/emergency-stop', rateLimit, (req, res) => {
  const reason =
    typeof req.body?.reason === 'string' && req.body.reason.trim()
      ? req.body.reason.trim().slice(0, 140)
      : 'Manual emergency shutdown triggered by operator';
  engine.triggerEmergencyStop(reason, 'user');
  res.json(engine.getTerminalState());
});

app.post('/api/emergency-stop/clear', rateLimit, (_req, res) => {
  engine.clearEmergencyStop('user');
  res.json(engine.getTerminalState());
});

// --- Wallet & Autonomous Signer ---

app.post('/api/wallet/verify', rateLimit, (req, res) => {
  const parsed = z
    .object({
      publicKey: z.string().min(32).max(64),
      message: z.string().min(10).max(500),
      signatureBase58: z.string().min(60).max(120),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid signature verification payload.' });
  }
  const valid = engine.verifyExternalWallet(parsed.data);
  if (!valid) {
    return res.status(401).json({ verified: false, error: 'Ed25519 signature verification failed.' });
  }
  res.json({ verified: true, publicKey: parsed.data.publicKey });
});

app.get('/api/wallet/balance/:pubkey', rateLimit, async (req, res) => {
  const pubkey = String(req.params.pubkey || '').trim();
  if (pubkey.length < 32 || pubkey.length > 64) {
    return res.status(400).json({ error: 'Invalid Solana public key.' });
  }
  const solBalance = await engine.jupiter.getWalletBalanceSol(pubkey);
  res.json({ publicKey: pubkey, solBalance, checkedAt: Date.now() });
});

app.post('/api/wallet/automation/create', rateLimit, async (req, res) => {
  const parsed = z
    .object({
      label: z.string().min(2).max(48).default('Isolated Automation Vault'),
      maxCollateralUsd: z.number().min(10).max(250000).default(1000),
      maxLeverage: z.number().min(1).max(20).default(10),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid automation wallet parameters.' });
  }
  const wallet = await engine.createAutomationWallet(
    parsed.data.label,
    parsed.data.maxCollateralUsd,
    parsed.data.maxLeverage,
  );
  res.json({ automationWallet: wallet, state: engine.getTerminalState() });
});

app.post('/api/wallet/automation/revoke', rateLimit, (_req, res) => {
  engine.revokeAutomationWallet();
  res.json(engine.getTerminalState());
});

app.post('/api/wallet/automation/refresh', rateLimit, async (_req, res) => {
  const sol = await engine.refreshAutomationWalletBalance();
  res.json({ solBalance: sol, state: engine.getTerminalState() });
});

app.post('/api/tx/verify', rateLimit, async (req, res) => {
  const signature = String(req.body?.signature || '').trim();
  if (signature.length < 64 || signature.length > 100) {
    return res.status(400).json({ error: 'Invalid Solana transaction signature.' });
  }
  const result = await engine.jupiter.verifySignatureOnChain(signature);
  res.json(result);
});

// --- Gemini AI Market Intelligence ---

app.post('/api/ai/analyze', rateLimit, async (_req, res) => {
  try {
    const report = await engine.runAiBrief();
    res.json({ report, state: engine.getTerminalState() });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Gemini analysis failed.';
    res.status(502).json({ error: msg });
  }
});

// --- Backtesting & Notifications ---

app.post('/api/backtest', rateLimit, (req, res) => {
  const parsed = z
    .object({
      symbol: SymbolSchema,
      strategyId: StrategyIdSchema,
      leverage: z.number().min(1).max(10).default(3),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid backtest parameters.' });
  }
  try {
    const result = engine.runBacktest(
      parsed.data.symbol as MarketSymbol,
      parsed.data.strategyId as StrategyId,
      parsed.data.leverage,
    );
    res.json({ result, state: engine.getTerminalState() });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Backtest failed.' });
  }
});

app.post('/api/notifications/read-all', (_req, res) => {
  const state = engine.store.get();
  for (const n of state.notifications) n.read = true;
  engine.store.markDirty();
  res.json(engine.getTerminalState());
});

app.post('/api/account/reset-paper', rateLimit, (_req, res) => {
  engine.resetPaperAccount();
  res.json(engine.getTerminalState());
});

// --- Vite Middleware / Production Static Serve ---
async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get(/^(?!\/api).*/, (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`JUPITER GODS V1.0.0 server listening on http://localhost:${PORT}`);
  });
}

process.on('SIGINT', () => {
  engine.stop();
  process.exit(0);
});
process.on('SIGTERM', () => {
  engine.stop();
  process.exit(0);
});

void startServer();

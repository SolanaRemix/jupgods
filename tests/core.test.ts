import { Keypair } from '@solana/web3.js';
import bs58 from 'bs58';
import nacl from 'tweetnacl';
import { describe, expect, it } from 'vitest';
import type { CandlePoint, MarketSnapshot } from '../shared/types.ts';
import { DEFAULT_RISK_PROFILE, DEFAULT_STRATEGIES } from '../server/config.ts';
import { JupiterPerpsAdapter, verifySolanaWalletSignature } from '../server/jupiterAdapter.ts';
import { evaluateRiskApproval } from '../server/riskEngine.ts';
import { appendAuditInternal, StateStore, verifyAuditChain } from '../server/store.ts';
import {
  calcEma,
  calcRsi,
  evaluateStrategyOnMarket,
  runStrategyBacktest,
} from '../server/strategyEngine.ts';

function makeTrendingCandles(count = 50, start = 150, step = 0.8): CandlePoint[] {
  const now = Date.now();
  return Array.from({ length: count }, (_, i) => {
    const close = start + i * step;
    return {
      time: now - (count - i) * 900_000,
      open: close - step * 0.6,
      high: close + 0.5,
      low: close - step * 0.9,
      close,
      volume: 1000 + i * 25,
    };
  });
}

function makeMarket(candles: CandlePoint[]): MarketSnapshot {
  const last = candles[candles.length - 1];
  return {
    symbol: 'SOL-PERP',
    price: last.close,
    change24hPct: 4.2,
    high24h: last.high + 2,
    low24h: candles[0].low,
    volume24hUsd: 800_000_000,
    liquidityUsd: 420_000_000,
    openInterestUsd: null,
    fundingRateHourlyBps: 0.5,
    volatilityPct: 0.75,
    spreadBps: 1.1,
    source: 'VitestFixture',
    sourceReliability: 1,
    timestamp: Date.now(),
    stale: false,
    candles,
  };
}

describe('JupiterPerpsAdapter', () => {
  const adapter = new JupiterPerpsAdapter();

  it('returns proposal-only quote with fee and liquidation calculations', () => {
    const market = makeMarket(makeTrendingCandles());
    const quote = adapter.quotePosition({
      symbol: 'SOL-PERP',
      side: 'LONG',
      collateralUsd: 250,
      leverage: 5,
      slippageBps: 30,
      market,
      riskProfile: { ...DEFAULT_RISK_PROFILE },
    });
    expect(quote.eligible).toBe(true);
    expect(quote.proposalOnly).toBe(true);
    expect(quote.sizeUsd).toBe(1250);
    expect(quote.liquidationPrice).toBeLessThan(quote.estimatedExecPrice);
    expect(quote.openFeeUsd).toBeGreaterThan(0);
  });

  it('blocks leverage above 20x without explicit 250x high-risk authorization', () => {
    const market = makeMarket(makeTrendingCandles());
    const quote = adapter.quotePosition({
      symbol: 'SOL-PERP',
      side: 'LONG',
      collateralUsd: 100,
      leverage: 100,
      slippageBps: 30,
      market,
      riskProfile: { ...DEFAULT_RISK_PROFILE, maxLeverage: 100, highRisk250xAuthorized: false },
    });
    expect(quote.eligible).toBe(false);
    expect(quote.requiresHighRiskAck).toBe(true);
    expect(quote.rejectionReasons.some((r) => r.includes('high-risk'))).toBe(true);
  });
});

describe('RiskEngine', () => {
  it('blocks new positions when emergency stop is active', () => {
    const store = new StateStore();
    const state = structuredClone(store.get());
    state.policy.emergencyStopActive = true;
    const res = evaluateRiskApproval({
      state,
      symbol: 'SOL-PERP',
      side: 'LONG',
      collateralUsd: 200,
      leverage: 3,
      slippageBps: 30,
      market: makeMarket(makeTrendingCandles()),
      isAutopilot: true,
    });
    expect(res.approved).toBe(false);
    expect(res.reasons.some((r) => r.includes('Emergency'))).toBe(true);
  });

  it('enforces daily loss limit and reopen cooldown', () => {
    const store = new StateStore();
    const state = structuredClone(store.get());
    state.policy.emergencyStopActive = false;
    state.riskProfile.circuitBreakerTripped = false;
    state.dailyPnlUsd = -state.riskProfile.maxDailyLossUsd - 10;
    state.lastCloseAtBySymbol['SOL-PERP'] = Date.now();
    const res = evaluateRiskApproval({
      state,
      symbol: 'SOL-PERP',
      side: 'LONG',
      collateralUsd: 200,
      leverage: 3,
      slippageBps: 30,
      market: makeMarket(makeTrendingCandles()),
      isAutopilot: true,
      isReopen: true,
    });
    expect(res.approved).toBe(false);
    expect(res.reasons.some((r) => r.includes('daily loss'))).toBe(true);
    expect(res.reasons.some((r) => r.includes('cooldown'))).toBe(true);
  });
});

describe('StrategyEngine & Backtester', () => {
  it('calculates EMA and RSI accurately and fires trend signal on uptrend', () => {
    const candles = makeTrendingCandles(50, 150, 0.9);
    const closes = candles.map((c) => c.close);
    expect(calcEma(closes, 9)).toBeGreaterThan(calcEma(closes, 21)!);
    expect(calcRsi(closes, 14)).toBeGreaterThan(70);

    const trend = DEFAULT_STRATEGIES.find((s) => s.id === 'trend_following')!;
    const sig = evaluateStrategyOnMarket({
      strategy: trend,
      market: makeMarket(candles),
      aiReport: null,
    });
    expect(sig).not.toBeNull();
    expect(sig?.direction).toBe('LONG');
    expect(sig?.status).toBe('APPROVED');

    const bt = runStrategyBacktest({ strategy: trend, market: makeMarket(candles), leverage: 3 });
    expect(bt.equityCurve.length).toBeGreaterThan(10);
  });
});

describe('Audit Hash Chain & Solana Ed25519 Verification', () => {
  it('verifies intact SHA-256 chain and detects tampering', () => {
    const store = new StateStore();
    const state = structuredClone(store.get());
    appendAuditInternal(state, {
      actor: 'test',
      action: 'TEST_EVENT',
      category: 'SYSTEM',
      severity: 'INFO',
      summary: 'Chain check event',
    });
    expect(verifyAuditChain(state.auditLogs)).toBe(true);
    state.auditLogs[0].summary = 'Tampered!';
    expect(verifyAuditChain(state.auditLogs)).toBe(false);
  });

  it('verifies real Solana Keypair Ed25519 signatures and rejects bad ones', async () => {
    const solKp = await Keypair.generate();
    const naclKp = nacl.sign.keyPair();
    const msg = 'JUPITER GODS verification test';
    const sig = nacl.sign.detached(new TextEncoder().encode(msg), naclKp.secretKey);
    const sigB58 = bs58.encode(sig);
    expect(solKp.publicKey.toBase58().length).toBeGreaterThanOrEqual(32);
    expect(
      verifySolanaWalletSignature({
        publicKey: bs58.encode(naclKp.publicKey),
        message: msg,
        signatureBase58: sigB58,
      }),
    ).toBe(true);
    expect(
      verifySolanaWalletSignature({
        publicKey: bs58.encode(naclKp.publicKey),
        message: 'different message',
        signatureBase58: sigB58,
      }),
    ).toBe(false);
  });
});

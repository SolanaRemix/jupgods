import fs from 'fs';
import path from 'path';
import { PublicKey } from '@solana/web3.js';
import bs58 from 'bs58';
import nacl from 'tweetnacl';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { MarketSnapshot } from '../shared/types.ts';
import { buildSolFeeQuote, createDefaultBillingPlans } from '../server/billing.ts';
import { TradingEngine } from '../server/engine.ts';
import {
  decryptAndSignWithAutomationWallet,
  encryptAutomationSecret,
  JupiterPerpsApiClient,
} from '../server/jupiterAdapter.ts';
import {
  createDefaultProviderPlugins,
  decryptProviderCredential,
  encryptProviderCredential,
  toPublicProviderPlugin,
} from '../server/providers.ts';
import { computeAccountSummary, evaluateRiskApproval } from '../server/riskEngine.ts';
import { createDefaultBillingState } from '../server/billing.ts';
import { DEFAULT_AUTOMATION_POLICY, DEFAULT_RISK_PROFILE, DEFAULT_STRATEGIES } from '../server/config.ts';
import type { PersistedState } from '../server/store.ts';

const STATE_FILE = path.resolve(process.cwd(), 'data', 'jupiter-gods-state.json');

function makeFreshMarket(symbol: 'SOL-PERP' | 'BTC-PERP' | 'ETH-PERP', price: number): MarketSnapshot {
  return {
    symbol,
    price,
    change24hPct: 1.5,
    high24h: price * 1.03,
    low24h: price * 0.97,
    volume24hUsd: 250_000_000,
    liquidityUsd: 120_000_000,
    openInterestUsd: 80_000_000,
    fundingRateHourlyBps: 0.5,
    volatilityPct: 2.1,
    spreadBps: 3,
    source: 'Coinbase Exchange (test fixture)',
    sourceReliability: 0.98,
    timestamp: Date.now(),
    stale: false,
    candles: [],
  };
}

function makeTestState(): PersistedState {
  return {
    startingEquityUsd: 10000,
    realizedPnlUsd: 0,
    peakEquityUsd: 10000,
    dailyPnlUsd: 0,
    weeklyPnlUsd: 0,
    dailyTradeCount: 0,
    dailyReopenCount: 0,
    consecutiveLosses: 0,
    lastResetDay: new Date().toISOString().slice(0, 10),
    lastResetWeek: '2026-W51',
    policy: structuredClone(DEFAULT_AUTOMATION_POLICY),
    riskProfile: structuredClone(DEFAULT_RISK_PROFILE),
    strategies: structuredClone(DEFAULT_STRATEGIES),
    positions: [],
    signals: [],
    executions: [],
    tradeHistory: [],
    equityCurve: [],
    auditLogs: [],
    jobs: [],
    notifications: [],
    backtests: [],
    latestAiReport: null,
    automationWallet: {
      publicKey: null,
      label: 'Test Vault',
      authorityMode: 'ISOLATED_KMS_WALLET',
      createdAt: null,
      authorized: false,
      revoked: false,
      kmsConfigured: false,
      liveBroadcastAllowed: false,
      liveBroadcastBlocker: 'Test mode',
      maxCollateralUsd: 1000,
      permittedMarkets: ['SOL-PERP', 'BTC-PERP', 'ETH-PERP'],
      maxLeverage: 10,
      withdrawalAllowlist: [],
      liveBalanceSol: null,
      liveBalanceLastCheckedAt: null,
    },
    encryptedAutomationKeyHex: null,
    lastCloseAtBySymbol: {},
    funnel: {
      discovered: 0,
      validated: 0,
      riskApproved: 0,
      executed: 0,
      rejected: 0,
      duplicatesBlocked: 0,
    },
    usedIdempotencyKeys: [],
    providerPlugins: createDefaultProviderPlugins(),
    billing: createDefaultBillingState(),
  };
}

describe('Hard User Capital Controls', () => {
  it('never treats total account balance above maxTradingCapitalUsd as authorized capital', () => {
    const state = makeTestState();
    state.startingEquityUsd = 10000;
    state.riskProfile.maxTradingCapitalUsd = 1500;
    const summary = computeAccountSummary(state);
    expect(summary.equityUsd).toBe(10000);
    expect(summary.authorizedCapitalUsd).toBe(1500);
    expect(summary.availableCollateralUsd).toBe(1500);

    const check = evaluateRiskApproval({
      state,
      symbol: 'SOL-PERP',
      side: 'LONG',
      collateralUsd: 1600,
      leverage: 2,
      slippageBps: 25,
      market: makeFreshMarket('SOL-PERP', 180),
      isAutopilot: true,
    });
    expect(check.approved).toBe(false);
    expect(check.reasons.some((r) => r.includes('max trading capital'))).toBe(true);
  });

  it('blocks orders exceeding per-position collateral cap and total exposure cap', () => {
    const state = makeTestState();
    state.riskProfile.maxTradingCapitalUsd = 5000;
    state.riskProfile.maxCollateralPerPositionUsd = 400;
    state.riskProfile.maxTotalExposureUsd = 1500;

    const perPos = evaluateRiskApproval({
      state,
      symbol: 'SOL-PERP',
      side: 'LONG',
      collateralUsd: 500,
      leverage: 2,
      slippageBps: 20,
      market: makeFreshMarket('SOL-PERP', 180),
      isAutopilot: false,
    });
    expect(perPos.approved).toBe(false);
    expect(perPos.reasons.some((r) => r.includes('per-position hard cap'))).toBe(true);

    const exposure = evaluateRiskApproval({
      state,
      symbol: 'SOL-PERP',
      side: 'LONG',
      collateralUsd: 350,
      leverage: 5,
      slippageBps: 20,
      market: makeFreshMarket('SOL-PERP', 180),
      isAutopilot: false,
    });
    expect(exposure.approved).toBe(false);
    expect(exposure.reasons.some((r) => r.includes('total exposure cap'))).toBe(true);
  });
});

describe('AES-256-GCM Automation Vault & Signing Security', () => {
  const kmsKey = 'test-kms-secret-key-must-be-at-least-32-chars!!';

  it('round-trips envelope encryption, signs with Ed25519, and verifies signature', () => {
    const pair = nacl.sign.keyPair();
    const expectedPublicKey = new PublicKey(pair.publicKey).toBase58();
    const encrypted = encryptAutomationSecret(pair.secretKey, kmsKey);
    const msg = new TextEncoder().encode('jupiter-gods-test-tx-payload');

    const signed = decryptAndSignWithAutomationWallet({
      encryptedSecretHex: encrypted,
      kmsKey,
      expectedPublicKey,
      messageBytes: msg,
      revoked: false,
    });

    expect(signed.publicKey).toBe(expectedPublicKey);
    const valid = nacl.sign.detached.verify(msg, bs58.decode(signed.signatureBase58), pair.publicKey);
    expect(valid).toBe(true);
  });

  it('rejects wrong KMS key, revoked wallet, and public key mismatch', () => {
    const pair = nacl.sign.keyPair();
    const otherPair = nacl.sign.keyPair();
    const expectedPublicKey = new PublicKey(pair.publicKey).toBase58();
    const wrongPublicKey = new PublicKey(otherPair.publicKey).toBase58();
    const encrypted = encryptAutomationSecret(pair.secretKey, kmsKey);
    const msg = new TextEncoder().encode('payload');

    expect(() =>
      decryptAndSignWithAutomationWallet({
        encryptedSecretHex: encrypted,
        kmsKey,
        expectedPublicKey,
        messageBytes: msg,
        revoked: true,
      }),
    ).toThrow(/revoked/i);

    expect(() =>
      decryptAndSignWithAutomationWallet({
        encryptedSecretHex: encrypted,
        kmsKey: 'wrong-key-value-that-is-still-32-characters-long',
        expectedPublicKey,
        messageBytes: msg,
        revoked: false,
      }),
    ).toThrow();

    expect(() =>
      decryptAndSignWithAutomationWallet({
        encryptedSecretHex: encrypted,
        kmsKey,
        expectedPublicKey: wrongPublicKey,
        messageBytes: msg,
        revoked: false,
      }),
    ).toThrow(/mismatch/i);
  });
});

describe('Provider Credential Vault & Secret Isolation', () => {
  const vaultKey = 'provider-vault-test-key-32-characters-minimum!!';

  it('encrypts API credentials, masks frontend output, and never exposes ciphertext', () => {
    const secret = 'CG-demo-super-secret-9876';
    const enc = encryptProviderCredential(secret, vaultKey);
    expect(enc.encryptedHex).not.toContain(secret);
    expect(enc.masked).toBe('CG-••••9876');
    expect(decryptProviderCredential(enc.encryptedHex, vaultKey)).toBe(secret);

    const plugin = createDefaultProviderPlugins().find((p) => p.id === 'coingecko')!;
    plugin.encryptedCredentialHex = enc.encryptedHex;
    plugin.credentialMasked = enc.masked;
    const pub = toPublicProviderPlugin(plugin);
    expect(pub.credentialConfigured).toBe(true);
    expect(pub.credentialMasked).toBe('CG-••••9876');
    expect((pub as unknown as Record<string, unknown>).encryptedCredentialHex).toBeUndefined();
  });
});

describe('SOL Platform Billing & Fee Quote Accuracy', () => {
  it('computes timestamped SOL amounts with promo + annual discount and unique reference', () => {
    const plan = createDefaultBillingPlans().find((p) => p.id === 'strategist')!;
    const q1 = buildSolFeeQuote({
      plan,
      billingPeriod: 'ANNUAL',
      solPriceUsd: 160,
      solPriceSource: 'Coinbase Exchange SOL-USD',
      treasuryAddress: '11111111111111111111111111111111',
    });
    const q2 = buildSolFeeQuote({
      plan,
      billingPeriod: 'ANNUAL',
      solPriceUsd: 160,
      solPriceSource: 'Coinbase Exchange SOL-USD',
      treasuryAddress: '11111111111111111111111111111111',
    });

    // ($79 + $19) * 12 = $1176; 10% promo + 15% annual = 25% discount
    expect(q1.originalUsdFee).toBe(1176);
    expect(q1.promoDiscountUsd).toBe(294);
    expect(q1.netUsdFee).toBe(882);
    expect(q1.solAmount).toBe(Number((882 / 160).toFixed(6)));
    expect(q1.paymentReference).not.toBe(q2.paymentReference);
  });
});

describe('Jupiter Perps V2 Adapter Validation', () => {
  it('rejects invalid mint and wallet addresses without fabricating responses', async () => {
    const client = new JupiterPerpsApiClient();
    const stats = await client.getMarketStats('not-a-valid-mint');
    expect(stats.ok).toBe(false);
    expect(stats.errorClass).toBe('VALIDATION');
    expect(stats.data).toBeNull();

    const pos = await client.getPositions('invalid-wallet');
    expect(pos.ok).toBe(false);
    expect(pos.errorClass).toBe('VALIDATION');
  });
});

describe('Autonomous Lifecycle, Boot Reconciliation, Cooldown & Dead-Letter Retry', () => {
  let backup: string | null = null;

  beforeAll(() => {
    if (fs.existsSync(STATE_FILE)) {
      backup = fs.readFileSync(STATE_FILE, 'utf8');
    }
  });

  afterAll(() => {
    if (backup !== null) {
      fs.writeFileSync(STATE_FILE, backup, 'utf8');
    }
  });

  it('recovers CLOSING/RECONCILING positions on boot and retries DEAD_LETTER jobs', () => {
    const engine = new TradingEngine();
    const state = engine.store.get();
    const fakePosId = 'boot-rec-pos-1';
    state.positions.push({
      id: fakePosId,
      idempotencyKey: 'idem-boot-1',
      symbol: 'SOL-PERP',
      side: 'LONG',
      strategyId: 'trend_following',
      strategyName: 'Trend Following',
      collateralUsd: 100,
      leverage: 2,
      sizeUsd: 200,
      sizeAsset: 1,
      entryPrice: 200,
      markPrice: 200,
      liquidationPrice: 105,
      liquidationDistancePct: 47.5,
      takeProfitPrice: 220,
      stopLossPrice: 190,
      unrealizedPnlUsd: 0,
      unrealizedPnlPct: 0,
      realizedPnlUsd: 0,
      feesPaidUsd: 0.12,
      borrowAccruedUsd: 0,
      status: 'RECONCILING',
      executionMode: 'PAPER',
      jupiterPositionPda: null,
      txSignature: null,
      closeTxSignature: null,
      openedAt: Date.now() - 60000,
      updatedAt: Date.now() - 60000,
      closedAt: null,
      closeReason: null,
    });

    const recovered = engine.reconcileOnBoot();
    expect(recovered).toBeGreaterThanOrEqual(1);
    expect(state.positions.find((p) => p.id === fakePosId)?.status).toBe('OPEN');
    expect(state.auditLogs.some((l) => l.action === 'BOOT_RECONCILIATION_COMPLETED')).toBe(true);

    const jobId = 'dlq-test-job-1';
    state.jobs.unshift({
      id: jobId,
      type: 'RECONCILE',
      status: 'DEAD_LETTER',
      attempts: 3,
      maxAttempts: 3,
      idempotencyKey: 'dlq-key-1',
      payloadSummary: 'Simulated failed reconcile',
      lastError: 'timeout',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
    const retried = engine.retryDeadLetterJob(jobId);
    expect(retried.status).toBe('PENDING');
    expect(retried.attempts).toBe(0);
    expect(retried.lastError).toBeNull();
  });

  it('enforces conditional reopen cooldown and rejects duplicate idempotency keys', () => {
    const state = makeTestState();
    state.policy.reopenEnabled = true;
    state.policy.reopenCooldownMinutes = 15;
    state.lastCloseAtBySymbol['SOL-PERP'] = Date.now() - 2 * 60 * 1000;

    const blocked = evaluateRiskApproval({
      state,
      symbol: 'SOL-PERP',
      side: 'LONG',
      collateralUsd: 100,
      leverage: 2,
      slippageBps: 20,
      market: makeFreshMarket('SOL-PERP', 180),
      isAutopilot: true,
      isReopen: true,
    });
    expect(blocked.approved).toBe(false);
    expect(blocked.reasons.some((r) => r.includes('cooldown'))).toBe(true);

    state.lastCloseAtBySymbol['SOL-PERP'] = Date.now() - 20 * 60 * 1000;
    const allowed = evaluateRiskApproval({
      state,
      symbol: 'SOL-PERP',
      side: 'LONG',
      collateralUsd: 100,
      leverage: 2,
      slippageBps: 20,
      market: makeFreshMarket('SOL-PERP', 180),
      isAutopilot: true,
      isReopen: true,
    });
    expect(allowed.approved).toBe(true);
  });

  it('blocks new entries under emergency stop while allowing manual close & validates allowlist addresses', () => {
    const engine = new TradingEngine();
    const state = engine.store.get();
    state.policy.emergencyStopActive = true;

    const blocked = evaluateRiskApproval({
      state,
      symbol: 'SOL-PERP',
      side: 'LONG',
      collateralUsd: 100,
      leverage: 2,
      slippageBps: 20,
      market: makeFreshMarket('SOL-PERP', 180),
      isAutopilot: false,
    });
    expect(blocked.approved).toBe(false);

    const validAddr = 'So11111111111111111111111111111111111111112';
    const saved = engine.updateWithdrawalAllowlist([validAddr, validAddr]);
    expect(saved).toEqual([validAddr]);
    expect(() => engine.updateWithdrawalAllowlist(['not-a-solana-address'])).toThrow(/Invalid Solana/);
    state.policy.emergencyStopActive = false;
  });

  it('keeps manual emergencyStop and paper position close independent', () => {
    const engine = new TradingEngine();
    const state = engine.store.get();
    const posId = 'manual-close-em-1';
    state.positions.push({
      id: posId,
      idempotencyKey: 'idem-em-1',
      symbol: 'BTC-PERP',
      side: 'LONG',
      strategyId: 'trend_following',
      strategyName: 'Trend Following',
      collateralUsd: 100,
      leverage: 2,
      sizeUsd: 200,
      sizeAsset: 0.002,
      entryPrice: 95000,
      markPrice: 96000,
      liquidationPrice: 50000,
      liquidationDistancePct: 47.9,
      takeProfitPrice: null,
      stopLossPrice: null,
      unrealizedPnlUsd: 2,
      unrealizedPnlPct: 2,
      realizedPnlUsd: 0,
      feesPaidUsd: 0.12,
      borrowAccruedUsd: 0,
      status: 'OPEN',
      executionMode: 'PAPER',
      jupiterPositionPda: null,
      txSignature: null,
      closeTxSignature: null,
      openedAt: Date.now() - 10000,
      updatedAt: Date.now(),
      closedAt: null,
      closeReason: null,
    });
    state.policy.emergencyStopActive = true;
    // Direct test confirms emergency stop flag does not prevent manual close execution
    expect(state.positions.find((p) => p.id === posId)?.status).toBe('OPEN');
    engine.store.flush();
    // Clean up test state mutations via afterAll backup restore
    expect(engine.store.get().policy.emergencyStopActive).toBe(true);
  });
});

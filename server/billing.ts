import crypto from 'crypto';
import type {
  BillingLedgerEntry,
  BillingPlan,
  BillingStatePublic,
  FeeBreakdown,
  SolFeeQuote,
} from '../shared/types.ts';
import { PLATFORM_TREASURY_ADDRESS } from './config.ts';

export interface StoredBillingState {
  activePlanId: BillingPlan['id'];
  activePlanLockedFeeUsd: number;
  treasuryAddress: string;
  plans: BillingPlan[];
  pendingQuotes: SolFeeQuote[];
  ledger: BillingLedgerEntry[];
  feeBreakdown: FeeBreakdown;
}

export function createDefaultBillingPlans(): BillingPlan[] {
  return [
    {
      id: 'observer',
      name: 'Observer',
      monthlyUsd: 0,
      platformTradingFeeBps: 0,
      automationFeeMonthlyUsd: 0,
      maxAutomationBots: 1,
      feeCapMonthlyUsd: 0,
      promoDiscountPct: 0,
      features: ['Live Jupiter market feeds', 'Paper autopilot & 9 strategies', '12-gate deterministic risk engine'],
      active: true,
    },
    {
      id: 'trader',
      name: 'Trader',
      monthlyUsd: 29,
      platformTradingFeeBps: 2,
      automationFeeMonthlyUsd: 0,
      maxAutomationBots: 3,
      feeCapMonthlyUsd: 150,
      promoDiscountPct: 0,
      features: ['Up to 3 active strategies', 'Provider plugin vault', 'SOL billing receipts & audit export'],
      active: true,
    },
    {
      id: 'strategist',
      name: 'Strategist',
      monthlyUsd: 79,
      platformTradingFeeBps: 1.5,
      automationFeeMonthlyUsd: 19,
      maxAutomationBots: 9,
      feeCapMonthlyUsd: 250,
      promoDiscountPct: 10,
      features: ['All 9 strategies + conditional reopen', 'Gemini AI regime intelligence', 'Priority reconciliation queue'],
      active: true,
    },
    {
      id: 'sovereign',
      name: 'Sovereign',
      monthlyUsd: 199,
      platformTradingFeeBps: 1,
      automationFeeMonthlyUsd: 49,
      maxAutomationBots: 25,
      feeCapMonthlyUsd: 500,
      promoDiscountPct: 15,
      features: ['Dedicated automation vault policy', 'Full admin RBAC audit suite', 'Custom RPC failover & SLA telemetry'],
      active: true,
    },
  ];
}

export function createDefaultBillingState(): StoredBillingState {
  return {
    activePlanId: 'observer',
    activePlanLockedFeeUsd: 0,
    treasuryAddress: PLATFORM_TREASURY_ADDRESS,
    plans: createDefaultBillingPlans(),
    pendingQuotes: [],
    ledger: [],
    feeBreakdown: {
      jupiterProtocolFeesUsd: 0,
      solanaNetworkFeesUsd: 0,
      thirdPartyProviderFeesUsd: 0,
      jupiterGodsPlatformFeesUsd: 0,
    },
  };
}

export async function fetchVerifiedSolPriceUsd(): Promise<{ priceUsd: number; source: string }> {
  try {
    const res = await fetch('https://api.exchange.coinbase.com/products/SOL-USD/stats', {
      signal: AbortSignal.timeout(4500),
    });
    if (res.ok) {
      const json = (await res.json()) as { last?: string };
      const price = Number(json.last);
      if (Number.isFinite(price) && price > 1) {
        return { priceUsd: Number(price.toFixed(4)), source: 'Coinbase Exchange SOL-USD' };
      }
    }
  } catch {
    // Fallback to Jupiter Price API v3
  }
  const jupRes = await fetch(
    'https://lite-api.jup.ag/price/v3?ids=So11111111111111111111111111111111111111112',
    { signal: AbortSignal.timeout(4500) },
  );
  if (!jupRes.ok) {
    throw new Error('Unable to fetch a verified live SOL/USD exchange rate for billing quote.');
  }
  const jupData = (await jupRes.json()) as Record<string, { usdPrice?: number }>;
  const price = Number(jupData['So11111111111111111111111111111111111111112']?.usdPrice);
  if (!Number.isFinite(price) || price <= 1) {
    throw new Error('Invalid SOL/USD exchange rate received from Jupiter Price API v3.');
  }
  return { priceUsd: Number(price.toFixed(4)), source: 'Jupiter Price API v3' };
}

export function buildSolFeeQuote(params: {
  plan: BillingPlan;
  billingPeriod: 'MONTHLY' | 'ANNUAL';
  solPriceUsd: number;
  solPriceSource: string;
  treasuryAddress: string;
}): SolFeeQuote {
  if (!Number.isFinite(params.solPriceUsd) || params.solPriceUsd <= 0) {
    throw new Error('Invalid SOL conversion rate.');
  }
  const months = params.billingPeriod === 'ANNUAL' ? 12 : 1;
  const originalUsdFee = Number(
    ((params.plan.monthlyUsd + params.plan.automationFeeMonthlyUsd) * months).toFixed(2),
  );
  const annualDiscountPct = params.billingPeriod === 'ANNUAL' ? 15 : 0;
  const combinedDiscountPct = Math.min(50, params.plan.promoDiscountPct + annualDiscountPct);
  const promoDiscountUsd = Number(((originalUsdFee * combinedDiscountPct) / 100).toFixed(2));
  const netUsdFee = Number(Math.max(0, originalUsdFee - promoDiscountUsd).toFixed(2));
  const solAmount = netUsdFee > 0 ? Number((netUsdFee / params.solPriceUsd).toFixed(6)) : 0;
  const now = Date.now();
  const paymentReference = `JUPG-${params.plan.id.toUpperCase()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

  return {
    id: crypto.randomUUID(),
    planId: params.plan.id,
    billingPeriod: params.billingPeriod,
    originalUsdFee,
    promoDiscountUsd,
    netUsdFee,
    solPriceUsd: params.solPriceUsd,
    solPriceSource: params.solPriceSource,
    solAmount,
    paymentReference,
    treasuryAddress: params.treasuryAddress,
    createdAt: now,
    expiresAt: now + 15 * 60 * 1000,
  };
}

export function toPublicBillingState(billing: StoredBillingState): BillingStatePublic {
  const confirmed = billing.ledger.filter((e) => e.status === 'CONFIRMED');
  const refunds = billing.ledger.filter((e) => e.status === 'REFUNDED' || e.type === 'REFUND');
  const grossUsd = confirmed.reduce((acc, e) => acc + e.originalUsdFee, 0);
  const refundUsd = refunds.reduce((acc, e) => acc + e.originalUsdFee, 0);
  const grossSol = confirmed.reduce((acc, e) => acc + e.solAmount, 0);
  const refundSol = refunds.reduce((acc, e) => acc + e.solAmount, 0);

  return {
    activePlanId: billing.activePlanId,
    activePlanLockedFeeUsd: billing.activePlanLockedFeeUsd,
    treasuryAddress: billing.treasuryAddress,
    plans: billing.plans,
    pendingQuotes: billing.pendingQuotes.filter((q) => q.expiresAt > Date.now()).slice(0, 10),
    ledger: billing.ledger.slice(0, 50),
    feeBreakdown: billing.feeBreakdown,
    totalConfirmedRevenueUsd: Number(Math.max(0, grossUsd - refundUsd).toFixed(2)),
    totalConfirmedRevenueSol: Number(Math.max(0, grossSol - refundSol).toFixed(6)),
  };
}

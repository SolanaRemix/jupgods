import type {
  AdminOverview,
  AiIntelligenceReport,
  BacktestRunResult,
  BillingPlan,
  MarketSymbol,
  Position,
  PositionQuote,
  PositionSide,
  ProviderPluginId,
  ProviderPluginPublic,
  SolFeeQuote,
  StrategyId,
  TerminalState,
} from '../../shared/types.ts';

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    ...init,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(typeof data?.error === 'string' ? data.error : `Request failed (${res.status})`);
  }
  return data as T;
}

export const api = {
  getState: () => requestJson<TerminalState>('/api/state'),
  scanNow: () => requestJson<TerminalState>('/api/scan', { method: 'POST' }),
  quote: (payload: {
    symbol: MarketSymbol;
    side: PositionSide;
    collateralUsd: number;
    leverage: number;
    slippageBps: number;
    ownerPublicKey?: string;
    takeProfitPrice?: number | null;
    stopLossPrice?: number | null;
  }) =>
    requestJson<{ quote: PositionQuote; proposal: Record<string, unknown> | null }>('/api/quote', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  openPosition: (payload: {
    symbol: MarketSymbol;
    side: PositionSide;
    collateralUsd: number;
    leverage: number;
    slippageBps: number;
    strategyId: StrategyId;
    takeProfitPrice?: number | null;
    stopLossPrice?: number | null;
    idempotencyKey: string;
  }) =>
    requestJson<{ position: Position; state: TerminalState }>('/api/positions/open', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  closePosition: (id: string) =>
    requestJson<{ position: Position; state: TerminalState }>(`/api/positions/${id}/close`, {
      method: 'POST',
    }),
  updateTpSl: (id: string, takeProfitPrice: number | null, stopLossPrice: number | null) =>
    requestJson<{ position: Position; state: TerminalState }>(`/api/positions/${id}/tpsl`, {
      method: 'PATCH',
      body: JSON.stringify({ takeProfitPrice, stopLossPrice }),
    }),
  updatePolicy: (payload: Record<string, unknown>) =>
    requestJson<TerminalState>('/api/policy', { method: 'PATCH', body: JSON.stringify(payload) }),
  updateRisk: (payload: Record<string, unknown>) =>
    requestJson<TerminalState>('/api/risk', { method: 'PATCH', body: JSON.stringify(payload) }),
  updateStrategy: (id: StrategyId, payload: Record<string, unknown>) =>
    requestJson<TerminalState>(`/api/strategies/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  emergencyStop: (reason: string) =>
    requestJson<TerminalState>('/api/emergency-stop', {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),
  clearEmergencyStop: () =>
    requestJson<TerminalState>('/api/emergency-stop/clear', { method: 'POST' }),
  verifyWallet: (payload: { publicKey: string; message: string; signatureBase58: string }) =>
    requestJson<{ verified: boolean; publicKey: string }>('/api/wallet/verify', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getWalletBalance: (pubkey: string) =>
    requestJson<{ publicKey: string; solBalance: number | null; checkedAt: number }>(
      `/api/wallet/balance/${encodeURIComponent(pubkey)}`,
    ),
  createAutomationWallet: (payload: {
    label: string;
    maxCollateralUsd: number;
    maxLeverage: number;
  }) =>
    requestJson<{ automationWallet: TerminalState['automationWallet']; state: TerminalState }>(
      '/api/wallet/automation/create',
      { method: 'POST', body: JSON.stringify(payload) },
    ),
  revokeAutomationWallet: () =>
    requestJson<TerminalState>('/api/wallet/automation/revoke', { method: 'POST' }),
  refreshAutomationWallet: () =>
    requestJson<{ solBalance: number | null; state: TerminalState }>(
      '/api/wallet/automation/refresh',
      { method: 'POST' },
    ),
  updateWithdrawalAllowlist: (addresses: string[]) =>
    requestJson<{ withdrawalAllowlist: string[]; state: TerminalState }>(
      '/api/wallet/automation/allowlist',
      { method: 'POST', body: JSON.stringify({ addresses }) },
    ),
  retryJob: (id: string) =>
    requestJson<{ job: TerminalState['jobs'][number]; state: TerminalState }>(
      `/api/jobs/${encodeURIComponent(id)}/retry`,
      { method: 'POST' },
    ),
  verifyTx: (signature: string) =>
    requestJson<{
      confirmed: boolean;
      slot: number | null;
      confirmationStatus: string | null;
      err: string | null;
    }>('/api/tx/verify', { method: 'POST', body: JSON.stringify({ signature }) }),
  analyzeAi: () =>
    requestJson<{ report: AiIntelligenceReport; state: TerminalState }>('/api/ai/analyze', {
      method: 'POST',
    }),
  runBacktest: (payload: { symbol: MarketSymbol; strategyId: StrategyId; leverage: number }) =>
    requestJson<{ result: BacktestRunResult; state: TerminalState }>('/api/backtest', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  markAllNotificationsRead: () =>
    requestJson<TerminalState>('/api/notifications/read-all', { method: 'POST' }),
  resetPaperAccount: () =>
    requestJson<TerminalState>('/api/account/reset-paper', { method: 'POST' }),
  toggleProviderPlugin: (id: ProviderPluginId, enabled: boolean) =>
    requestJson<{ plugin: ProviderPluginPublic; state: TerminalState }>(
      `/api/providers/${encodeURIComponent(id)}/toggle`,
      { method: 'POST', body: JSON.stringify({ enabled }) },
    ),
  saveProviderCredential: (id: ProviderPluginId, apiKey: string) =>
    requestJson<{ plugin: ProviderPluginPublic; state: TerminalState }>(
      `/api/providers/${encodeURIComponent(id)}/credential`,
      { method: 'POST', body: JSON.stringify({ apiKey }) },
    ),
  testProviderPlugin: (id: ProviderPluginId) =>
    requestJson<{ connected: boolean; latencyMs: number; message: string; plugin: ProviderPluginPublic; state: TerminalState }>(
      `/api/providers/${encodeURIComponent(id)}/test`,
      { method: 'POST' },
    ),
  createBillingQuote: (planId: BillingPlan['id'], billingPeriod: 'MONTHLY' | 'ANNUAL') =>
    requestJson<{ quote: SolFeeQuote; state: TerminalState }>('/api/billing/quote', {
      method: 'POST',
      body: JSON.stringify({ planId, billingPeriod }),
    }),
  verifyBillingPayment: (quoteId: string, txSignature: string) =>
    requestJson<{ entry: TerminalState['billing']['ledger'][number]; state: TerminalState }>(
      '/api/billing/verify-payment',
      { method: 'POST', body: JSON.stringify({ quoteId, txSignature }) },
    ),
  getAdminOverview: (adminToken?: string) =>
    requestJson<AdminOverview>('/api/admin/overview', {
      headers: adminToken ? { 'x-admin-token': adminToken } : {},
    }),
  adminSetProviderAvailability: (id: ProviderPluginId, available: boolean, adminToken: string) =>
    requestJson<{ plugin: ProviderPluginPublic; state: TerminalState }>(
      `/api/admin/providers/${encodeURIComponent(id)}/availability`,
      {
        method: 'POST',
        headers: { 'x-admin-token': adminToken },
        body: JSON.stringify({ available }),
      },
    ),
  adminUpdatePlan: (
    id: BillingPlan['id'],
    patch: Partial<Pick<BillingPlan, 'monthlyUsd' | 'platformTradingFeeBps' | 'promoDiscountPct' | 'active'>>,
    adminToken: string,
  ) =>
    requestJson<{ plan: BillingPlan; state: TerminalState }>(
      `/api/admin/billing/plans/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        headers: { 'x-admin-token': adminToken },
        body: JSON.stringify(patch),
      },
    ),
};

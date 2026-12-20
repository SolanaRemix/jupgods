export type MarketSymbol = 'SOL-PERP' | 'BTC-PERP' | 'ETH-PERP';
export type PositionSide = 'LONG' | 'SHORT';
export type OperatingMode = 'FULL_AUTOPILOT' | 'PAPER_AUTOPILOT' | 'MANUAL';
export type EngineStatus = 'RUNNING' | 'PAUSED' | 'EMERGENCY_STOP' | 'STALE_DATA_HALT' | 'PROVIDER_HALT';

export type LifecycleStage =
  | 'MARKET_DISCOVERY'
  | 'SIGNAL_GENERATION'
  | 'SIGNAL_VALIDATION'
  | 'RISK_APPROVAL'
  | 'POSITION_SIZING'
  | 'AUTHORIZED_TRANSACTION'
  | 'SIGNATURE'
  | 'BROADCAST'
  | 'CONFIRMATION'
  | 'POSITION_RECONCILIATION'
  | 'CONTINUOUS_MONITORING'
  | 'CLOSE_DECISION'
  | 'VERIFIED_CLOSURE'
  | 'REOPEN_EVALUATION';

export type StrategyId =
  | 'trend_following'
  | 'ema_crossover'
  | 'rsi_confirmation'
  | 'vwap_reversion'
  | 'momentum_breakout'
  | 'volume_expansion'
  | 'volatility_breakout'
  | 'multi_timeframe'
  | 'ai_intelligence';

export type ReleaseGateStatus =
  | 'PLANNED'
  | 'IMPLEMENTED'
  | 'INTEGRATED'
  | 'TESTED'
  | 'VERIFIED'
  | 'BLOCKED';

export type SignerAuthorityMode = 'ISOLATED_KMS_WALLET' | 'DELEGATED_ONCHAIN_UNAVAILABLE' | 'BROWSER_MANUAL';

export interface MarketSpec {
  symbol: MarketSymbol;
  baseAsset: 'SOL' | 'BTC' | 'ETH';
  jupiterProgramId: string;
  poolName: string;
  longCollateralAsset: string;
  shortCollateralAsset: string;
  baseMint: string;
  collateralMintLong: string;
  collateralMintShort: string;
  pythFeedId: string;
  maxLeverage: number;
  minCollateralUsd: number;
  maxPositionSizeUsd: number;
  openFeeBps: number;
  closeFeeBps: number;
  borrowRateHourlyBps: number;
  priceImpactBaseBps: number;
  supportsTpSl: boolean;
  supportsLimitOrders: boolean;
  architecture: 'JLP_POOL_V2';
}

export interface CandlePoint {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface MarketSnapshot {
  symbol: MarketSymbol;
  price: number;
  change24hPct: number;
  high24h: number;
  low24h: number;
  volume24hUsd: number;
  liquidityUsd: number;
  openInterestUsd: number | null;
  fundingRateHourlyBps: number;
  volatilityPct: number;
  spreadBps: number;
  source: string;
  sourceReliability: number;
  timestamp: number;
  stale: boolean;
  candles: CandlePoint[];
}

export interface PositionQuote {
  symbol: MarketSymbol;
  side: PositionSide;
  collateralUsd: number;
  leverage: number;
  sizeUsd: number;
  sizeAsset: number;
  entryPrice: number;
  estimatedExecPrice: number;
  liquidationPrice: number;
  liquidationDistancePct: number;
  openFeeUsd: number;
  estimatedCloseFeeUsd: number;
  estimatedPriceImpactUsd: number;
  borrowCost24hUsd: number;
  slippageBps: number;
  marginRatioPct: number;
  requiresHighRiskAck: boolean;
  eligible: boolean;
  rejectionReasons: string[];
  jupiterProgramId: string;
  proposalOnly: true;
  timestamp: number;
}

export interface Position {
  id: string;
  idempotencyKey: string;
  symbol: MarketSymbol;
  side: PositionSide;
  strategyId: StrategyId;
  strategyName: string;
  collateralUsd: number;
  leverage: number;
  sizeUsd: number;
  sizeAsset: number;
  entryPrice: number;
  markPrice: number;
  liquidationPrice: number;
  liquidationDistancePct: number;
  takeProfitPrice: number | null;
  stopLossPrice: number | null;
  unrealizedPnlUsd: number;
  unrealizedPnlPct: number;
  realizedPnlUsd: number;
  feesPaidUsd: number;
  borrowAccruedUsd: number;
  status: 'OPEN' | 'CLOSING' | 'CLOSED' | 'RECONCILING';
  executionMode: 'PAPER' | 'LIVE_PROPOSAL' | 'LIVE_CONFIRMED';
  jupiterPositionPda: string | null;
  txSignature: string | null;
  closeTxSignature: string | null;
  openedAt: number;
  updatedAt: number;
  closedAt: number | null;
  closeReason: string | null;
}

export interface StrategyConfig {
  id: StrategyId;
  name: string;
  shortCode: string;
  version: string;
  enabled: boolean;
  markets: MarketSymbol[];
  description: string;
  entryRule: string;
  exitRule: string;
  stopLossPct: number;
  takeProfitPct: number;
  maxHoldingMinutes: number;
  minLiquidityUsd: number;
  maxSlippageBps: number;
  minRiskReward: number;
  regimeFilter: 'ALL' | 'TRENDING' | 'RANGING' | 'HIGH_VOL';
  signalsGenerated: number;
  tradesExecuted: number;
  wins: number;
  losses: number;
  realizedPnlUsd: number;
  winRatePct: number;
}

export interface SignalEvaluation {
  id: string;
  symbol: MarketSymbol;
  strategyId: StrategyId;
  strategyName: string;
  direction: PositionSide | 'FLAT';
  confidence: number;
  entryPrice: number;
  targetPrice: number | null;
  stopPrice: number | null;
  riskReward: number;
  regime: 'TRENDING_UP' | 'TRENDING_DOWN' | 'RANGING' | 'HIGH_VOL' | 'UNCLEAR';
  status: 'APPROVED' | 'REJECTED' | 'EXECUTED' | 'DUPLICATE_SKIPPED' | 'EXPIRED';
  rationale: string;
  rejectionReason: string | null;
  indicators: {
    emaFast: number | null;
    emaSlow: number | null;
    rsi14: number | null;
    vwap: number | null;
    atrPct: number | null;
    volumeRatio: number | null;
  };
  source: string;
  timestamp: number;
}

export interface RiskProfile {
  maxTradingCapitalUsd: number;
  maxCollateralPerPositionUsd: number;
  maxTotalExposureUsd: number;
  maxDailyLossUsd: number;
  maxWeeklyLossUsd: number;
  maxCollateralAllocationPct: number;
  maxOpenPositions: number;
  maxMarketExposureUsd: number;
  maxLeverage: number;
  highRisk250xAuthorized: boolean;
  highRisk250xAuthorizedAt: number | null;
  maxDrawdownPct: number;
  maxConsecutiveLosses: number;
  maxSlippageBps: number;
  minLiquidityUsd: number;
  maxExecutionRetries: number;
  maxDailyTradeCount: number;
  maxStaleDataSeconds: number;
  circuitBreakerTripped: boolean;
  circuitBreakerReason: string | null;
}

export interface AutomationPolicy {
  mode: OperatingMode;
  status: EngineStatus;
  authorizedMarkets: MarketSymbol[];
  reopenEnabled: boolean;
  reopenCooldownMinutes: number;
  maxReopensPerDay: number;
  baseCollateralPerTradeUsd: number;
  defaultLeverage: number;
  autoTpSlEnabled: boolean;
  emergencyStopActive: boolean;
  emergencyStopReason: string | null;
  emergencyStopAt: number | null;
  authorizationExpiresAt: number;
  lastCycleAt: number | null;
  lastCycleStage: LifecycleStage;
  totalCycles: number;
}

export interface ExecutionRecord {
  id: string;
  idempotencyKey: string;
  positionId: string | null;
  symbol: MarketSymbol;
  side: PositionSide;
  action: 'OPEN' | 'CLOSE' | 'MODIFY_TPSL' | 'LIQUIDATION_GUARD' | 'PROPOSAL';
  executionMode: 'PAPER' | 'LIVE_PROPOSAL' | 'LIVE_CONFIRMED';
  sizeUsd: number;
  price: number;
  leverage: number;
  feesUsd: number;
  slippageBps: number;
  status: 'PENDING' | 'PROPOSED' | 'SIMULATED' | 'CONFIRMED' | 'FAILED' | 'DEAD_LETTER';
  txSignature: string | null;
  error: string | null;
  attempts: number;
  timestamp: number;
}

export interface TradeHistoryItem {
  id: string;
  positionId: string;
  symbol: MarketSymbol;
  side: PositionSide;
  strategyId: StrategyId;
  strategyName: string;
  collateralUsd: number;
  leverage: number;
  sizeUsd: number;
  entryPrice: number;
  exitPrice: number;
  grossPnlUsd: number;
  feesUsd: number;
  netPnlUsd: number;
  returnPct: number;
  holdMinutes: number;
  closeReason: string;
  executionMode: 'PAPER' | 'LIVE_CONFIRMED';
  closedAt: number;
}

export interface AuditLogEntry {
  seq: number;
  id: string;
  timestamp: number;
  actor: string;
  action: string;
  category: 'AUTH' | 'RISK' | 'EXECUTION' | 'AUTOPILOT' | 'WALLET' | 'AI' | 'BILLING' | 'PROVIDER' | 'ADMIN' | 'SYSTEM';
  severity: 'INFO' | 'WARN' | 'CRITICAL';
  summary: string;
  metadata: Record<string, string | number | boolean | null>;
  prevHash: string;
  hash: string;
}

export interface ProviderHealth {
  id: string;
  name: string;
  category: 'RPC' | 'MARKET_DATA' | 'PERPS' | 'AI' | 'SIGNER' | 'STORAGE';
  status: 'HEALTHY' | 'DEGRADED' | 'DOWN' | 'BLOCKED';
  latencyMs: number | null;
  lastCheckedAt: number;
  reliabilityScore: number;
  endpoint: string;
  message: string;
}

export interface AiIntelligenceReport {
  id: string;
  model: string;
  generatedAt: number;
  marketRegime: 'RISK_ON' | 'RISK_OFF' | 'CHOPPY' | 'VOLATILE' | 'NEUTRAL';
  summary: string;
  solanaNetworkAssessment: string;
  recommendations: Array<{
    symbol: MarketSymbol;
    bias: 'LONG' | 'SHORT' | 'FLAT';
    confidence: number;
    suggestedLeverage: number;
    entryZone: string;
    invalidation: string;
    catalyst: string;
    validatedByDeterministicGate: boolean;
    validationNote: string;
  }>;
  riskWarnings: string[];
  dataSources: Array<{ name: string; timestamp: number; reliability: number }>;
  rawValidated: boolean;
}

export interface AutomationWalletState {
  publicKey: string | null;
  label: string;
  authorityMode: SignerAuthorityMode;
  createdAt: number | null;
  authorized: boolean;
  revoked: boolean;
  kmsConfigured: boolean;
  liveBroadcastAllowed: boolean;
  liveBroadcastBlocker: string | null;
  maxCollateralUsd: number;
  permittedMarkets: MarketSymbol[];
  maxLeverage: number;
  withdrawalAllowlist: string[];
  liveBalanceSol: number | null;
  liveBalanceLastCheckedAt: number | null;
}

export interface ConnectedUserWallet {
  publicKey: string;
  provider: 'PHANTOM' | 'SOLFLARE' | 'BACKPACK' | 'VERIFIED_KEYPAIR';
  verified: boolean;
  verifiedAt: number;
  solBalance: number | null;
}

export interface RiskCheckRow {
  id: string;
  label: string;
  limitText: string;
  currentText: string;
  passed: boolean;
  severity: 'OK' | 'WARN' | 'BLOCK';
}

export interface BacktestRunResult {
  id: string;
  symbol: MarketSymbol;
  strategyId: StrategyId;
  strategyName: string;
  candleCount: number;
  timeframe: string;
  trades: number;
  wins: number;
  losses: number;
  winRatePct: number;
  netReturnPct: number;
  maxDrawdownPct: number;
  profitFactor: number;
  sharpeEstimate: number;
  equityCurve: Array<{ index: number; equity: number; price: number }>;
  ranAt: number;
  dataSource: string;
}

export interface EquityPoint {
  time: number;
  equity: number;
  realizedPnl: number;
  unrealizedPnl: number;
}

export interface WorkerJob {
  id: string;
  type: 'MARKET_SCAN' | 'POSITION_MONITOR' | 'RECONCILE' | 'AI_BRIEF' | 'EXECUTE_SIGNAL';
  status: 'PENDING' | 'RUNNING' | 'COMPLETED' | 'RETRYING' | 'DEAD_LETTER';
  attempts: number;
  maxAttempts: number;
  idempotencyKey: string;
  payloadSummary: string;
  lastError: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface TerminalNotification {
  id: string;
  timestamp: number;
  level: 'INFO' | 'SUCCESS' | 'WARN' | 'CRITICAL';
  title: string;
  message: string;
  read: boolean;
}

export interface AccountSummary {
  startingEquityUsd: number;
  equityUsd: number;
  authorizedCapitalUsd: number;
  availableCollateralUsd: number;
  allocatedCollateralUsd: number;
  reservedCollateralUsd: number;
  capitalAtRiskUsd: number;
  availableTradingCapacityUsd: number;
  unrealizedPnlUsd: number;
  realizedPnlUsd: number;
  dailyPnlUsd: number;
  weeklyPnlUsd: number;
  drawdownPct: number;
  peakEquityUsd: number;
  consecutiveLosses: number;
  dailyTradeCount: number;
  dailyReopenCount: number;
  winRatePct: number;
  totalTrades: number;
  activeExposureUsd: number;
  averageLeverage: number;
  minLiquidationDistancePct: number | null;
}

export type ProviderPluginId = 'jupiter_perps' | 'solana_rpc' | 'gemini_ai' | 'coingecko' | 'dexscreener' | 'coinbase_feed';

export interface ProviderPluginPublic {
  id: ProviderPluginId;
  name: string;
  category: 'EXECUTION' | 'BLOCKCHAIN' | 'AI' | 'MARKET_DATA' | 'ANALYTICS';
  description: string;
  signupUrl: string;
  docsUrl: string;
  requiresUserApiKey: boolean;
  primaryInfrastructure: boolean;
  enabled: boolean;
  adminAvailable: boolean;
  connected: boolean;
  credentialConfigured: boolean;
  credentialMasked: string | null;
  reliabilityScore: number;
  lastTestedAt: number | null;
  lastSuccessfulSyncAt: number | null;
  statusMessage: string;
  usageCount: number;
}

export interface BillingPlan {
  id: 'observer' | 'trader' | 'strategist' | 'sovereign';
  name: string;
  monthlyUsd: number;
  platformTradingFeeBps: number;
  automationFeeMonthlyUsd: number;
  maxAutomationBots: number;
  feeCapMonthlyUsd: number;
  promoDiscountPct: number;
  features: string[];
  active: boolean;
}

export interface SolFeeQuote {
  id: string;
  planId: BillingPlan['id'];
  billingPeriod: 'MONTHLY' | 'ANNUAL';
  originalUsdFee: number;
  promoDiscountUsd: number;
  netUsdFee: number;
  solPriceUsd: number;
  solPriceSource: string;
  solAmount: number;
  paymentReference: string;
  treasuryAddress: string;
  createdAt: number;
  expiresAt: number;
}

export interface BillingLedgerEntry {
  id: string;
  reference: string;
  planId: BillingPlan['id'];
  type: 'SUBSCRIPTION' | 'AUTOMATION_FEE' | 'REFUND';
  status: 'PENDING_PAYMENT' | 'VERIFYING' | 'CONFIRMED' | 'FAILED' | 'EXPIRED' | 'REFUNDED';
  originalUsdFee: number;
  solConversionRate: number;
  solAmount: number;
  treasuryAddress: string;
  txSignature: string | null;
  confirmationStatus: string | null;
  createdAt: number;
  verifiedAt: number | null;
  note: string;
}

export interface FeeBreakdown {
  jupiterProtocolFeesUsd: number;
  solanaNetworkFeesUsd: number;
  thirdPartyProviderFeesUsd: number;
  jupiterGodsPlatformFeesUsd: number;
}

export interface BillingStatePublic {
  activePlanId: BillingPlan['id'];
  activePlanLockedFeeUsd: number;
  treasuryAddress: string;
  plans: BillingPlan[];
  pendingQuotes: SolFeeQuote[];
  ledger: BillingLedgerEntry[];
  feeBreakdown: FeeBreakdown;
  totalConfirmedRevenueUsd: number;
  totalConfirmedRevenueSol: number;
}

export interface AdminOverview {
  rbacEnabled: boolean;
  adminRole: 'SUPER_ADMIN' | 'OPERATIONS' | 'AUDITOR' | 'READ_ONLY';
  activePlanCount: number;
  enabledPluginCount: number;
  totalJobs: number;
  deadLetterJobs: number;
  confirmedPayments: number;
  pendingPayments: number;
  emergencyStopActive: boolean;
  auditChainValid: boolean;
  auditLogCount: number;
  capitalOverridePermitted: false;
  custodyNote: string;
}

export interface TerminalState {
  version: string;
  serverTime: number;
  rpcSlot: number | null;
  rpcLatencyMs: number | null;
  rpcEndpointLabel: string;
  account: AccountSummary;
  policy: AutomationPolicy;
  riskProfile: RiskProfile;
  riskChecks: RiskCheckRow[];
  markets: MarketSnapshot[];
  marketSpecs: MarketSpec[];
  strategies: StrategyConfig[];
  positions: Position[];
  signals: SignalEvaluation[];
  executions: ExecutionRecord[];
  tradeHistory: TradeHistoryItem[];
  equityCurve: EquityPoint[];
  providerHealth: ProviderHealth[];
  providerPlugins: ProviderPluginPublic[];
  billing: BillingStatePublic;
  automationWallet: AutomationWalletState;
  latestAiReport: AiIntelligenceReport | null;
  auditLogs: AuditLogEntry[];
  auditChainValid: boolean;
  jobs: WorkerJob[];
  notifications: TerminalNotification[];
  backtests: BacktestRunResult[];
  funnel: {
    discovered: number;
    validated: number;
    riskApproved: number;
    executed: number;
    rejected: number;
    duplicatesBlocked: number;
  };
  readinessChecklist: Array<{
    id: number;
    criterion: string;
    status: ReleaseGateStatus;
    evidence: string;
  }>;
}

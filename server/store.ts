import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type {
  AiIntelligenceReport,
  AuditLogEntry,
  AutomationPolicy,
  AutomationWalletState,
  BacktestRunResult,
  EquityPoint,
  ExecutionRecord,
  MarketSymbol,
  Position,
  RiskProfile,
  SignalEvaluation,
  StrategyConfig,
  TerminalNotification,
  TradeHistoryItem,
  WorkerJob,
} from '../shared/types.ts';
import {
  DEFAULT_AUTOMATION_POLICY,
  DEFAULT_RISK_PROFILE,
  DEFAULT_STRATEGIES,
  STARTING_PAPER_EQUITY_USD,
} from './config.ts';
import { createDefaultBillingState, type StoredBillingState } from './billing.ts';
import { createDefaultProviderPlugins, type StoredProviderPlugin } from './providers.ts';

export interface PersistedState {
  startingEquityUsd: number;
  realizedPnlUsd: number;
  peakEquityUsd: number;
  dailyPnlUsd: number;
  weeklyPnlUsd: number;
  dailyTradeCount: number;
  dailyReopenCount: number;
  consecutiveLosses: number;
  lastResetDay: string;
  lastResetWeek: string;
  policy: AutomationPolicy;
  riskProfile: RiskProfile;
  strategies: StrategyConfig[];
  positions: Position[];
  signals: SignalEvaluation[];
  executions: ExecutionRecord[];
  tradeHistory: TradeHistoryItem[];
  equityCurve: EquityPoint[];
  auditLogs: AuditLogEntry[];
  jobs: WorkerJob[];
  notifications: TerminalNotification[];
  backtests: BacktestRunResult[];
  latestAiReport: AiIntelligenceReport | null;
  automationWallet: AutomationWalletState;
  encryptedAutomationKeyHex: string | null;
  lastCloseAtBySymbol: Record<string, number>;
  funnel: {
    discovered: number;
    validated: number;
    riskApproved: number;
    executed: number;
    rejected: number;
    duplicatesBlocked: number;
  };
  usedIdempotencyKeys: string[];
  providerPlugins: StoredProviderPlugin[];
  billing: StoredBillingState;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STATE_FILE = path.join(DATA_DIR, 'jupiter-gods-state.json');

export const GENESIS_HASH = '0'.repeat(64);

export function computeAuditHash(entry: Omit<AuditLogEntry, 'hash'>): string {
  const payload = JSON.stringify({
    seq: entry.seq,
    id: entry.id,
    timestamp: entry.timestamp,
    actor: entry.actor,
    action: entry.action,
    category: entry.category,
    severity: entry.severity,
    summary: entry.summary,
    metadata: entry.metadata,
    prevHash: entry.prevHash,
  });
  return crypto.createHash('sha256').update(payload).digest('hex');
}

export function verifyAuditChain(logs: AuditLogEntry[]): boolean {
  if (logs.length === 0) return true;
  const ascending = [...logs].sort((a, b) => a.seq - b.seq);
  let expectedPrev = GENESIS_HASH;
  for (const log of ascending) {
    if (log.prevHash !== expectedPrev) return false;
    const { hash, ...rest } = log;
    if (computeAuditHash(rest) !== hash) return false;
    expectedPrev = hash;
  }
  return true;
}

function getDayKey(now = Date.now()): string {
  return new Date(now).toISOString().slice(0, 10);
}

function getWeekKey(now = Date.now()): string {
  const d = new Date(now);
  const start = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const days = Math.floor((d.getTime() - start.getTime()) / 86400000);
  const week = Math.ceil((days + start.getUTCDay() + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

function createInitialState(): PersistedState {
  const now = Date.now();
  const hasKmsKey = Boolean(process.env.AUTOMATION_KMS_KEY && process.env.AUTOMATION_KMS_KEY.length >= 32);
  const state: PersistedState = {
    startingEquityUsd: STARTING_PAPER_EQUITY_USD,
    realizedPnlUsd: 0,
    peakEquityUsd: STARTING_PAPER_EQUITY_USD,
    dailyPnlUsd: 0,
    weeklyPnlUsd: 0,
    dailyTradeCount: 0,
    dailyReopenCount: 0,
    consecutiveLosses: 0,
    lastResetDay: getDayKey(now),
    lastResetWeek: getWeekKey(now),
    policy: structuredClone(DEFAULT_AUTOMATION_POLICY),
    riskProfile: structuredClone(DEFAULT_RISK_PROFILE),
    strategies: structuredClone(DEFAULT_STRATEGIES),
    positions: [],
    signals: [],
    executions: [],
    tradeHistory: [],
    equityCurve: [
      {
        time: now,
        equity: STARTING_PAPER_EQUITY_USD,
        realizedPnl: 0,
        unrealizedPnl: 0,
      },
    ],
    auditLogs: [],
    jobs: [],
    notifications: [],
    backtests: [],
    latestAiReport: null,
    automationWallet: {
      publicKey: null,
      label: 'Isolated Automation Vault',
      authorityMode: 'ISOLATED_KMS_WALLET',
      createdAt: null,
      authorized: false,
      revoked: false,
      kmsConfigured: hasKmsKey,
      liveBroadcastAllowed: false,
      liveBroadcastBlocker: hasKmsKey
        ? 'Automation wallet not yet created or funded on Solana Mainnet.'
        : 'AUTOMATION_KMS_KEY environment secret is not configured. Live mainnet background broadcast is blocked; paper execution runs on live market feeds.',
      maxCollateralUsd: 1000,
      permittedMarkets: ['SOL-PERP', 'BTC-PERP', 'ETH-PERP'] as MarketSymbol[],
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
  appendAuditInternal(state, {
    actor: 'system',
    action: 'TERMINAL_BOOT',
    category: 'SYSTEM',
    severity: 'INFO',
    summary: 'JUPITER GODS V1.0.0 initialized with deterministic risk gates and SHA-256 audit chain.',
    metadata: {
      mode: state.policy.mode,
      maxLeverage: state.riskProfile.maxLeverage,
      kmsConfigured: hasKmsKey,
    },
  });
  return state;
}

export function appendAuditInternal(
  state: PersistedState,
  input: {
    actor: string;
    action: string;
    category: AuditLogEntry['category'];
    severity: AuditLogEntry['severity'];
    summary: string;
    metadata?: Record<string, string | number | boolean | null>;
  },
): AuditLogEntry {
  const prev = state.auditLogs[0];
  const seq = prev ? prev.seq + 1 : 1;
  const prevHash = prev ? prev.hash : GENESIS_HASH;
  const base: Omit<AuditLogEntry, 'hash'> = {
    seq,
    id: crypto.randomUUID(),
    timestamp: Date.now(),
    actor: input.actor,
    action: input.action,
    category: input.category,
    severity: input.severity,
    summary: input.summary,
    metadata: input.metadata ?? {},
    prevHash,
  };
  const entry: AuditLogEntry = { ...base, hash: computeAuditHash(base) };
  state.auditLogs.unshift(entry);
  if (state.auditLogs.length > 500) {
    state.auditLogs = state.auditLogs.slice(0, 500);
  }
  return entry;
}

export function pushNotification(
  state: PersistedState,
  input: Omit<TerminalNotification, 'id' | 'timestamp' | 'read'>,
): TerminalNotification {
  const note: TerminalNotification = {
    id: crypto.randomUUID(),
    timestamp: Date.now(),
    read: false,
    ...input,
  };
  state.notifications.unshift(note);
  if (state.notifications.length > 80) {
    state.notifications = state.notifications.slice(0, 80);
  }
  return note;
}

export class StateStore {
  private state: PersistedState;
  private saveTimer: NodeJS.Timeout | null = null;
  private dirty = false;

  constructor() {
    this.state = this.load();
  }

  private load(): PersistedState {
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      if (fs.existsSync(STATE_FILE)) {
        const raw = fs.readFileSync(STATE_FILE, 'utf8');
        const parsed = JSON.parse(raw) as PersistedState;
        const hasKmsKey = Boolean(process.env.AUTOMATION_KMS_KEY && process.env.AUTOMATION_KMS_KEY.length >= 32);
        parsed.automationWallet.kmsConfigured = hasKmsKey;
        // Backwards-compatible hydration for newly added hard capital limits, plugins, and billing
        if (!Number.isFinite(parsed.riskProfile?.maxTradingCapitalUsd)) {
          parsed.riskProfile.maxTradingCapitalUsd = DEFAULT_RISK_PROFILE.maxTradingCapitalUsd;
        }
        if (!Number.isFinite(parsed.riskProfile?.maxCollateralPerPositionUsd)) {
          parsed.riskProfile.maxCollateralPerPositionUsd = DEFAULT_RISK_PROFILE.maxCollateralPerPositionUsd;
        }
        if (!Number.isFinite(parsed.riskProfile?.maxTotalExposureUsd)) {
          parsed.riskProfile.maxTotalExposureUsd = DEFAULT_RISK_PROFILE.maxTotalExposureUsd;
        }
        if (!Array.isArray(parsed.providerPlugins) || parsed.providerPlugins.length === 0) {
          parsed.providerPlugins = createDefaultProviderPlugins();
        }
        if (!parsed.billing || !Array.isArray(parsed.billing.plans)) {
          parsed.billing = createDefaultBillingState();
        }
        return parsed;
      }
    } catch (err) {
      console.error('Failed to load persisted state, initializing fresh store:', err);
    }
    const fresh = createInitialState();
    this.writeSync(fresh);
    return fresh;
  }

  get(): PersistedState {
    const day = getDayKey();
    if (this.state.lastResetDay !== day) {
      this.state.lastResetDay = day;
      this.state.dailyPnlUsd = 0;
      this.state.dailyTradeCount = 0;
      this.state.dailyReopenCount = 0;
      this.markDirty();
    }
    const week = getWeekKey();
    if (this.state.lastResetWeek !== week) {
      this.state.lastResetWeek = week;
      this.state.weeklyPnlUsd = 0;
      this.markDirty();
    }
    return this.state;
  }

  audit(input: {
    actor: string;
    action: string;
    category: AuditLogEntry['category'];
    severity: AuditLogEntry['severity'];
    summary: string;
    metadata?: Record<string, string | number | boolean | null>;
  }): AuditLogEntry {
    const entry = appendAuditInternal(this.state, input);
    this.saveSoon();
    return entry;
  }

  notify(input: Omit<TerminalNotification, 'id' | 'timestamp' | 'read'>): TerminalNotification {
    const note = pushNotification(this.state, input);
    this.saveSoon();
    return note;
  }

  markDirty(): void {
    this.dirty = true;
    this.saveSoon();
  }

  saveSoon(): void {
    this.dirty = true;
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      if (this.dirty) {
        this.dirty = false;
        this.writeSync(this.state);
      }
    }, 350);
  }

  flush(): void {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    if (this.dirty) {
      this.dirty = false;
      this.writeSync(this.state);
    }
  }

  private writeSync(state: PersistedState): void {
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      const tmp = `${STATE_FILE}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8');
      fs.renameSync(tmp, STATE_FILE);
    } catch (err) {
      console.error('Atomic state persistence failed:', err);
    }
  }
}

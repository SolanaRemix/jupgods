import type {
  AccountSummary,
  MarketSnapshot,
  MarketSymbol,
  PositionSide,
  RiskCheckRow,
} from '../shared/types.ts';
import type { PersistedState } from './store.ts';

export function computeAccountSummary(state: PersistedState): AccountSummary {
  const openPositions = state.positions.filter((p) => p.status === 'OPEN' || p.status === 'CLOSING');
  const unrealizedPnlUsd = openPositions.reduce((acc, p) => acc + p.unrealizedPnlUsd, 0);
  const allocatedCollateralUsd = openPositions.reduce((acc, p) => acc + p.collateralUsd, 0);
  const reservedCollateralUsd = openPositions
    .filter((p) => p.status === 'CLOSING')
    .reduce((acc, p) => acc + p.collateralUsd, 0);
  const activeExposureUsd = openPositions.reduce((acc, p) => acc + p.sizeUsd, 0);
  const equityUsd = state.startingEquityUsd + state.realizedPnlUsd + unrealizedPnlUsd;

  // Hard limit: user-selected maximum trading capital is never overridden by account balance or AI.
  const configuredMaxCap = Number.isFinite(state.riskProfile.maxTradingCapitalUsd)
    ? Math.max(0, state.riskProfile.maxTradingCapitalUsd)
    : equityUsd;
  const authorizedCapitalUsd = Math.min(Math.max(0, equityUsd), configuredMaxCap);
  const availableCollateralUsd = Math.max(0, authorizedCapitalUsd - allocatedCollateralUsd);
  const capitalAtRiskUsd = openPositions.reduce((acc, p) => {
    const slRisk =
      p.stopLossPrice && p.entryPrice > 0
        ? Math.abs(p.entryPrice - p.stopLossPrice) / p.entryPrice * p.sizeUsd
        : p.collateralUsd;
    return acc + Math.min(p.collateralUsd, slRisk);
  }, 0);
  const configuredMaxTotalExp = Number.isFinite(state.riskProfile.maxTotalExposureUsd)
    ? Math.max(0, state.riskProfile.maxTotalExposureUsd)
    : 10000;
  const availableTradingCapacityUsd = Math.max(0, configuredMaxTotalExp - activeExposureUsd);

  if (equityUsd > state.peakEquityUsd) {
    state.peakEquityUsd = equityUsd;
  }
  const drawdownPct =
    state.peakEquityUsd > 0 ? ((state.peakEquityUsd - equityUsd) / state.peakEquityUsd) * 100 : 0;

  const totalTrades = state.tradeHistory.length;
  const wins = state.tradeHistory.filter((t) => t.netPnlUsd > 0).length;
  const avgLeverage =
    openPositions.length > 0
      ? openPositions.reduce((acc, p) => acc + p.leverage, 0) / openPositions.length
      : 0;
  const minLiqDist =
    openPositions.length > 0
      ? Math.min(...openPositions.map((p) => p.liquidationDistancePct))
      : null;

  return {
    startingEquityUsd: Number(state.startingEquityUsd.toFixed(2)),
    equityUsd: Number(equityUsd.toFixed(2)),
    authorizedCapitalUsd: Number(authorizedCapitalUsd.toFixed(2)),
    availableCollateralUsd: Number(availableCollateralUsd.toFixed(2)),
    allocatedCollateralUsd: Number(allocatedCollateralUsd.toFixed(2)),
    reservedCollateralUsd: Number(reservedCollateralUsd.toFixed(2)),
    capitalAtRiskUsd: Number(capitalAtRiskUsd.toFixed(2)),
    availableTradingCapacityUsd: Number(availableTradingCapacityUsd.toFixed(2)),
    unrealizedPnlUsd: Number(unrealizedPnlUsd.toFixed(2)),
    realizedPnlUsd: Number(state.realizedPnlUsd.toFixed(2)),
    dailyPnlUsd: Number(state.dailyPnlUsd.toFixed(2)),
    weeklyPnlUsd: Number(state.weeklyPnlUsd.toFixed(2)),
    drawdownPct: Number(drawdownPct.toFixed(2)),
    peakEquityUsd: Number(state.peakEquityUsd.toFixed(2)),
    consecutiveLosses: state.consecutiveLosses,
    dailyTradeCount: state.dailyTradeCount,
    dailyReopenCount: state.dailyReopenCount,
    winRatePct: totalTrades > 0 ? Number(((wins / totalTrades) * 100).toFixed(1)) : 0,
    totalTrades,
    activeExposureUsd: Number(activeExposureUsd.toFixed(2)),
    averageLeverage: Number(avgLeverage.toFixed(2)),
    minLiquidationDistancePct: minLiqDist !== null ? Number(minLiqDist.toFixed(2)) : null,
  };
}

export function buildRiskChecks(
  state: PersistedState,
  markets: MarketSnapshot[],
): RiskCheckRow[] {
  const acct = computeAccountSummary(state);
  const rp = state.riskProfile;
  const openCount = state.positions.filter((p) => p.status === 'OPEN').length;
  const allocPct = acct.equityUsd > 0 ? (acct.allocatedCollateralUsd / acct.equityUsd) * 100 : 0;
  const anyStale = markets.length === 0 || markets.some((m) => m.stale);
  const authExpired = Date.now() > state.policy.authorizationExpiresAt;

  return [
    {
      id: 'emergency_stop',
      label: 'Emergency Shutdown',
      limitText: 'Disarmed',
      currentText: state.policy.emergencyStopActive ? 'TRIPPED' : 'ARMED',
      passed: !state.policy.emergencyStopActive,
      severity: state.policy.emergencyStopActive ? 'BLOCK' : 'OK',
    },
    {
      id: 'auth_expiry',
      label: 'Authorization Window',
      limitText: 'Valid',
      currentText: authExpired ? 'EXPIRED' : 'ACTIVE',
      passed: !authExpired,
      severity: authExpired ? 'BLOCK' : 'OK',
    },
    {
      id: 'stale_data',
      label: 'Oracle / Feed Freshness',
      limitText: `< ${rp.maxStaleDataSeconds}s`,
      currentText: markets.length === 0 ? 'NO DATA' : anyStale ? 'STALE' : 'FRESH',
      passed: !anyStale,
      severity: anyStale ? 'BLOCK' : 'OK',
    },
    {
      id: 'daily_loss',
      label: 'Daily Loss Limit',
      limitText: `-$${rp.maxDailyLossUsd.toFixed(0)}`,
      currentText: `${acct.dailyPnlUsd >= 0 ? '+' : ''}$${acct.dailyPnlUsd.toFixed(2)}`,
      passed: acct.dailyPnlUsd > -rp.maxDailyLossUsd,
      severity:
        acct.dailyPnlUsd <= -rp.maxDailyLossUsd
          ? 'BLOCK'
          : acct.dailyPnlUsd <= -rp.maxDailyLossUsd * 0.7
            ? 'WARN'
            : 'OK',
    },
    {
      id: 'weekly_loss',
      label: 'Weekly Loss Limit',
      limitText: `-$${rp.maxWeeklyLossUsd.toFixed(0)}`,
      currentText: `${acct.weeklyPnlUsd >= 0 ? '+' : ''}$${acct.weeklyPnlUsd.toFixed(2)}`,
      passed: acct.weeklyPnlUsd > -rp.maxWeeklyLossUsd,
      severity: acct.weeklyPnlUsd <= -rp.maxWeeklyLossUsd ? 'BLOCK' : 'OK',
    },
    {
      id: 'drawdown',
      label: 'Max Drawdown',
      limitText: `${rp.maxDrawdownPct}%`,
      currentText: `${acct.drawdownPct.toFixed(2)}%`,
      passed: acct.drawdownPct < rp.maxDrawdownPct,
      severity:
        acct.drawdownPct >= rp.maxDrawdownPct
          ? 'BLOCK'
          : acct.drawdownPct >= rp.maxDrawdownPct * 0.75
            ? 'WARN'
            : 'OK',
    },
    {
      id: 'open_positions',
      label: 'Open Positions Cap',
      limitText: `${rp.maxOpenPositions} max`,
      currentText: `${openCount} open`,
      passed: openCount < rp.maxOpenPositions,
      severity: openCount >= rp.maxOpenPositions ? 'WARN' : 'OK',
    },
    {
      id: 'max_trading_capital',
      label: 'Authorized Trading Capital',
      limitText: `$${rp.maxTradingCapitalUsd.toFixed(0)} hard cap`,
      currentText: `$${acct.allocatedCollateralUsd.toFixed(0)} / $${acct.authorizedCapitalUsd.toFixed(0)}`,
      passed: acct.allocatedCollateralUsd <= acct.authorizedCapitalUsd,
      severity: acct.allocatedCollateralUsd > acct.authorizedCapitalUsd ? 'BLOCK' : 'OK',
    },
    {
      id: 'collateral_alloc',
      label: 'Collateral Allocation',
      limitText: `${rp.maxCollateralAllocationPct}%`,
      currentText: `${allocPct.toFixed(1)}%`,
      passed: allocPct <= rp.maxCollateralAllocationPct,
      severity: allocPct > rp.maxCollateralAllocationPct ? 'BLOCK' : 'OK',
    },
    {
      id: 'consec_losses',
      label: 'Consecutive Losses',
      limitText: `${rp.maxConsecutiveLosses} max`,
      currentText: `${acct.consecutiveLosses} streak`,
      passed: acct.consecutiveLosses < rp.maxConsecutiveLosses,
      severity: acct.consecutiveLosses >= rp.maxConsecutiveLosses ? 'BLOCK' : 'OK',
    },
    {
      id: 'daily_trades',
      label: 'Daily Trade Count',
      limitText: `${rp.maxDailyTradeCount} max`,
      currentText: `${acct.dailyTradeCount} trades`,
      passed: acct.dailyTradeCount < rp.maxDailyTradeCount,
      severity: acct.dailyTradeCount >= rp.maxDailyTradeCount ? 'BLOCK' : 'OK',
    },
  ];
}

export function evaluateRiskApproval(params: {
  state: PersistedState;
  symbol: MarketSymbol;
  side: PositionSide;
  collateralUsd: number;
  leverage: number;
  slippageBps: number;
  market: MarketSnapshot | undefined;
  isAutopilot: boolean;
  isReopen?: boolean;
}): { approved: boolean; reasons: string[] } {
  const { state, symbol, collateralUsd, leverage, slippageBps, market, isAutopilot, isReopen } = params;
  const rp = state.riskProfile;
  const acct = computeAccountSummary(state);
  const reasons: string[] = [];

  if (state.policy.emergencyStopActive) {
    reasons.push('Emergency shutdown is active. New openings are blocked.');
  }
  if (rp.circuitBreakerTripped) {
    reasons.push(`Circuit breaker tripped: ${rp.circuitBreakerReason || 'manual review required'}.`);
  }
  if (isAutopilot && !state.policy.authorizedMarkets.includes(symbol)) {
    reasons.push(`${symbol} is not in authorized autopilot markets.`);
  }
  if (isAutopilot && Date.now() > state.policy.authorizationExpiresAt) {
    reasons.push('Autonomous trading authorization has expired.');
  }
  if (!market || market.stale) {
    reasons.push(`Live market feed for ${symbol} is unavailable or stale.`);
  } else if (market.liquidityUsd < rp.minLiquidityUsd) {
    reasons.push(`Liquidity below minimum ($${(rp.minLiquidityUsd / 1e6).toFixed(1)}M).`);
  }

  const openPositions = state.positions.filter((p) => p.status === 'OPEN');
  if (openPositions.length >= rp.maxOpenPositions) {
    reasons.push(`Max open positions limit (${rp.maxOpenPositions}) reached.`);
  }

  const existingSameMarket = openPositions.find((p) => p.symbol === symbol);
  if (existingSameMarket && isAutopilot) {
    reasons.push(`Conflicting or duplicate position already open on ${symbol}.`);
  }

  if (leverage > rp.maxLeverage) {
    reasons.push(`Leverage ${leverage}x exceeds risk profile cap (${rp.maxLeverage}x).`);
  }
  if (leverage > 20 && !rp.highRisk250xAuthorized) {
    reasons.push('Leverage >20x requires explicit high-risk 250x authorization.');
  }
  if (slippageBps > rp.maxSlippageBps) {
    reasons.push(`Slippage ${slippageBps} bps exceeds cap (${rp.maxSlippageBps} bps).`);
  }

  if (Number.isFinite(rp.maxCollateralPerPositionUsd) && collateralUsd > rp.maxCollateralPerPositionUsd) {
    reasons.push(
      `Collateral $${collateralUsd.toFixed(2)} exceeds per-position hard cap ($${rp.maxCollateralPerPositionUsd.toFixed(2)}).`,
    );
  }

  if (acct.allocatedCollateralUsd + collateralUsd > rp.maxTradingCapitalUsd) {
    reasons.push(
      `Projected allocated collateral ($${(acct.allocatedCollateralUsd + collateralUsd).toFixed(2)}) exceeds hard max trading capital ($${rp.maxTradingCapitalUsd.toFixed(2)}).`,
    );
  }

  if (collateralUsd > acct.availableCollateralUsd) {
    reasons.push(`Insufficient authorized available collateral ($${acct.availableCollateralUsd.toFixed(2)}).`);
  }

  const projectedAllocPct =
    acct.equityUsd > 0
      ? ((acct.allocatedCollateralUsd + collateralUsd) / acct.equityUsd) * 100
      : 100;
  if (projectedAllocPct > rp.maxCollateralAllocationPct) {
    reasons.push(
      `Projected collateral allocation (${projectedAllocPct.toFixed(1)}%) exceeds ${rp.maxCollateralAllocationPct}% limit.`,
    );
  }

  const marketExposure = openPositions
    .filter((p) => p.symbol === symbol)
    .reduce((acc, p) => acc + p.sizeUsd, 0);
  const sizeUsd = collateralUsd * leverage;
  if (marketExposure + sizeUsd > rp.maxMarketExposureUsd) {
    reasons.push(
      `Market exposure ($${(marketExposure + sizeUsd).toFixed(0)}) exceeds cap ($${rp.maxMarketExposureUsd.toFixed(0)}).`,
    );
  }

  if (Number.isFinite(rp.maxTotalExposureUsd) && acct.activeExposureUsd + sizeUsd > rp.maxTotalExposureUsd) {
    reasons.push(
      `Total exposure ($${(acct.activeExposureUsd + sizeUsd).toFixed(0)}) exceeds hard total exposure cap ($${rp.maxTotalExposureUsd.toFixed(0)}).`,
    );
  }

  if (acct.dailyPnlUsd <= -rp.maxDailyLossUsd) {
    reasons.push(`Max daily loss limit (-$${rp.maxDailyLossUsd}) breached.`);
  }
  if (acct.weeklyPnlUsd <= -rp.maxWeeklyLossUsd) {
    reasons.push(`Max weekly loss limit (-$${rp.maxWeeklyLossUsd}) breached.`);
  }
  if (acct.drawdownPct >= rp.maxDrawdownPct) {
    reasons.push(`Max drawdown limit (${rp.maxDrawdownPct}%) breached.`);
  }
  if (acct.consecutiveLosses >= rp.maxConsecutiveLosses) {
    reasons.push(`Consecutive loss breaker (${rp.maxConsecutiveLosses}) triggered.`);
  }
  if (acct.dailyTradeCount >= rp.maxDailyTradeCount) {
    reasons.push(`Daily trade count cap (${rp.maxDailyTradeCount}) reached.`);
  }

  if (isReopen) {
    if (!state.policy.reopenEnabled) {
      reasons.push('Conditional reopening is disabled.');
    } else if (state.dailyReopenCount >= state.policy.maxReopensPerDay) {
      reasons.push(`Daily reopen cap (${state.policy.maxReopensPerDay}) reached.`);
    } else {
      const lastClose = state.lastCloseAtBySymbol[symbol] ?? 0;
      const cooldownMs = state.policy.reopenCooldownMinutes * 60 * 1000;
      if (Date.now() - lastClose < cooldownMs) {
        reasons.push(`Reopen cooldown active on ${symbol}.`);
      }
    }
  }

  return { approved: reasons.length === 0, reasons };
}

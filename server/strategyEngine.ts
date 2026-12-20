import crypto from 'crypto';
import type {
  AiIntelligenceReport,
  BacktestRunResult,
  CandlePoint,
  MarketSnapshot,
  PositionSide,
  SignalEvaluation,
  StrategyConfig,
  StrategyId,
} from '../shared/types.ts';

export interface IndicatorBundle {
  emaFast: number | null;
  emaSlow: number | null;
  emaFastPrev: number | null;
  emaSlowPrev: number | null;
  rsi14: number | null;
  rsi14Prev: number | null;
  vwap: number | null;
  atrPct: number | null;
  atrMedianPct: number | null;
  volumeRatio: number | null;
  rangeHigh12: number | null;
  rangeLow12: number | null;
  htfDriftPct: number | null;
  regime: SignalEvaluation['regime'];
}

export function calcEma(values: number[], period: number): number | null {
  if (values.length < period) return null;
  const k = 2 / (period + 1);
  let ema = values.slice(0, period).reduce((a, b) => a + b, 0) / period;
  for (let i = period; i < values.length; i++) {
    ema = values[i] * k + ema * (1 - k);
  }
  return ema;
}

export function calcRsi(closes: number[], period = 14): number | null {
  if (closes.length <= period) return null;
  let gains = 0;
  let losses = 0;
  for (let i = closes.length - period; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) gains += diff;
    else losses += Math.abs(diff);
  }
  const avgGain = gains / period;
  const avgLoss = losses / period;
  if (avgLoss === 0) return 100;
  const rs = avgGain / avgLoss;
  return 100 - 100 / (1 + rs);
}

export function calcVwap(candles: CandlePoint[]): number | null {
  if (candles.length === 0) return null;
  const slice = candles.slice(-24);
  let pv = 0;
  let vol = 0;
  for (const c of slice) {
    const typical = (c.high + c.low + c.close) / 3;
    pv += typical * Math.max(0, c.volume);
    vol += Math.max(0, c.volume);
  }
  if (vol === 0) return slice[slice.length - 1].close;
  return pv / vol;
}

export function computeIndicators(candles: CandlePoint[]): IndicatorBundle {
  const closes = candles.map((c) => c.close);
  const emaFast = calcEma(closes, 9);
  const emaSlow = calcEma(closes, 21);
  const emaFastPrev = closes.length > 1 ? calcEma(closes.slice(0, -1), 9) : null;
  const emaSlowPrev = closes.length > 1 ? calcEma(closes.slice(0, -1), 21) : null;
  const rsi14 = calcRsi(closes, 14);
  const rsi14Prev = closes.length > 15 ? calcRsi(closes.slice(0, -1), 14) : null;
  const vwap = calcVwap(candles);

  const rangePctSeries = candles.slice(-24).map((c) => ((c.high - c.low) / Math.max(1e-9, c.close)) * 100);
  const atrPct =
    rangePctSeries.length >= 6
      ? rangePctSeries.slice(-6).reduce((a, b) => a + b, 0) / 6
      : rangePctSeries.length > 0
        ? rangePctSeries.reduce((a, b) => a + b, 0) / rangePctSeries.length
        : null;
  const sortedRanges = [...rangePctSeries].sort((a, b) => a - b);
  const atrMedianPct =
    sortedRanges.length > 0 ? sortedRanges[Math.floor(sortedRanges.length / 2)] : null;

  const vols = candles.slice(-21).map((c) => c.volume);
  const lastVol = vols[vols.length - 1] ?? 0;
  const avgVol =
    vols.length > 1 ? vols.slice(0, -1).reduce((a, b) => a + b, 0) / (vols.length - 1) : 0;
  const volumeRatio = avgVol > 0 ? lastVol / avgVol : 1;

  const prior12 = candles.slice(-13, -1);
  const rangeHigh12 = prior12.length > 0 ? Math.max(...prior12.map((c) => c.high)) : null;
  const rangeLow12 = prior12.length > 0 ? Math.min(...prior12.map((c) => c.low)) : null;

  const htfDriftPct =
    closes.length >= 30
      ? ((closes[closes.length - 1] - closes[closes.length - 30]) /
          Math.max(1e-9, closes[closes.length - 30])) *
        100
      : null;

  let regime: SignalEvaluation['regime'] = 'UNCLEAR';
  if (atrPct !== null && atrMedianPct !== null && atrPct > atrMedianPct * 1.35) {
    regime = 'HIGH_VOL';
  } else if (emaFast !== null && emaSlow !== null) {
    const spreadPct = ((emaFast - emaSlow) / Math.max(1e-9, emaSlow)) * 100;
    if (spreadPct > 0.25) regime = 'TRENDING_UP';
    else if (spreadPct < -0.25) regime = 'TRENDING_DOWN';
    else regime = 'RANGING';
  }

  return {
    emaFast,
    emaSlow,
    emaFastPrev,
    emaSlowPrev,
    rsi14,
    rsi14Prev,
    vwap,
    atrPct,
    atrMedianPct,
    volumeRatio,
    rangeHigh12,
    rangeLow12,
    htfDriftPct,
    regime,
  };
}

export function evaluateStrategyOnMarket(params: {
  strategy: StrategyConfig;
  market: MarketSnapshot;
  aiReport: AiIntelligenceReport | null;
}): SignalEvaluation | null {
  const { strategy, market, aiReport } = params;
  if (!strategy.enabled || !strategy.markets.includes(market.symbol)) return null;
  if (market.candles.length < 15 && strategy.id !== 'ai_intelligence') return null;

  const ind = computeIndicators(market.candles);
  const price = market.price;
  let direction: PositionSide | 'FLAT' = 'FLAT';
  let confidence = 0;
  let rationale = '';

  switch (strategy.id) {
    case 'trend_following': {
      if (ind.emaFast !== null && ind.emaSlow !== null && ind.emaSlowPrev !== null) {
        if (price > ind.emaFast && ind.emaFast > ind.emaSlow && ind.emaSlow >= ind.emaSlowPrev) {
          direction = 'LONG';
          confidence = 0.72;
          rationale = `Price (${price.toFixed(2)}) above aligned rising EMA-9 (${ind.emaFast.toFixed(2)}) > EMA-21 (${ind.emaSlow.toFixed(2)}).`;
        } else if (price < ind.emaFast && ind.emaFast < ind.emaSlow && ind.emaSlow <= ind.emaSlowPrev) {
          direction = 'SHORT';
          confidence = 0.71;
          rationale = `Price (${price.toFixed(2)}) below falling EMA-9 (${ind.emaFast.toFixed(2)}) < EMA-21 (${ind.emaSlow.toFixed(2)}).`;
        }
      }
      break;
    }
    case 'ema_crossover': {
      if (
        ind.emaFast !== null &&
        ind.emaSlow !== null &&
        ind.emaFastPrev !== null &&
        ind.emaSlowPrev !== null
      ) {
        if (ind.emaFastPrev <= ind.emaSlowPrev && ind.emaFast > ind.emaSlow) {
          direction = 'LONG';
          confidence = 0.74;
          rationale = 'Fresh bullish EMA-9 / EMA-21 crossover detected.';
        } else if (ind.emaFastPrev >= ind.emaSlowPrev && ind.emaFast < ind.emaSlow) {
          direction = 'SHORT';
          confidence = 0.74;
          rationale = 'Fresh bearish EMA-9 / EMA-21 crossover detected.';
        }
      }
      break;
    }
    case 'rsi_confirmation': {
      if (ind.rsi14 !== null && ind.rsi14Prev !== null) {
        if (ind.rsi14 <= 36 && ind.rsi14 > ind.rsi14Prev) {
          direction = 'LONG';
          confidence = 0.69;
          rationale = `RSI-14 rebounding from oversold (${ind.rsi14.toFixed(1)} > ${ind.rsi14Prev.toFixed(1)}).`;
        } else if (ind.rsi14 >= 64 && ind.rsi14 < ind.rsi14Prev) {
          direction = 'SHORT';
          confidence = 0.69;
          rationale = `RSI-14 rolling over from overbought (${ind.rsi14.toFixed(1)} < ${ind.rsi14Prev.toFixed(1)}).`;
        }
      }
      break;
    }
    case 'vwap_reversion': {
      if (ind.vwap !== null) {
        const devPct = ((price - ind.vwap) / ind.vwap) * 100;
        if (devPct <= -0.95) {
          direction = 'LONG';
          confidence = 0.67;
          rationale = `Price stretched ${devPct.toFixed(2)}% below rolling VWAP (${ind.vwap.toFixed(2)}).`;
        } else if (devPct >= 0.95) {
          direction = 'SHORT';
          confidence = 0.67;
          rationale = `Price stretched +${devPct.toFixed(2)}% above rolling VWAP (${ind.vwap.toFixed(2)}).`;
        }
      }
      break;
    }
    case 'momentum_breakout': {
      if (ind.rangeHigh12 !== null && ind.rangeLow12 !== null && ind.volumeRatio !== null) {
        if (price > ind.rangeHigh12 && ind.volumeRatio >= 1.15) {
          direction = 'LONG';
          confidence = 0.73;
          rationale = `Breakout above 12-bar high (${ind.rangeHigh12.toFixed(2)}) on ${ind.volumeRatio.toFixed(2)}x volume.`;
        } else if (price < ind.rangeLow12 && ind.volumeRatio >= 1.15) {
          direction = 'SHORT';
          confidence = 0.73;
          rationale = `Breakdown below 12-bar low (${ind.rangeLow12.toFixed(2)}) on ${ind.volumeRatio.toFixed(2)}x volume.`;
        }
      }
      break;
    }
    case 'volume_expansion': {
      const lastCandle = market.candles[market.candles.length - 1];
      if (lastCandle && ind.volumeRatio !== null && ind.volumeRatio >= 1.35) {
        if (lastCandle.close > lastCandle.open) {
          direction = 'LONG';
          confidence = 0.68;
          rationale = `Bullish volume expansion candle (${ind.volumeRatio.toFixed(2)}x trailing mean).`;
        } else if (lastCandle.close < lastCandle.open) {
          direction = 'SHORT';
          confidence = 0.68;
          rationale = `Bearish volume expansion candle (${ind.volumeRatio.toFixed(2)}x trailing mean).`;
        }
      }
      break;
    }
    case 'volatility_breakout': {
      if (ind.atrPct !== null && ind.atrMedianPct !== null && ind.emaFast !== null) {
        if (ind.atrPct > ind.atrMedianPct * 1.15) {
          direction = price >= ind.emaFast ? 'LONG' : 'SHORT';
          confidence = 0.66;
          rationale = `ATR expansion (${ind.atrPct.toFixed(2)}% vs median ${ind.atrMedianPct.toFixed(2)}%) confirms breakout impulse.`;
        }
      }
      break;
    }
    case 'multi_timeframe': {
      if (ind.htfDriftPct !== null && ind.emaFast !== null && ind.emaSlow !== null && ind.rsi14 !== null) {
        if (ind.htfDriftPct > 0.6 && ind.emaFast > ind.emaSlow && ind.rsi14 > 45 && ind.rsi14 < 72) {
          direction = 'LONG';
          confidence = 0.76;
          rationale = `HTF drift (+${ind.htfDriftPct.toFixed(2)}%) aligned with bullish EMA stack & healthy RSI (${ind.rsi14.toFixed(1)}).`;
        } else if (ind.htfDriftPct < -0.6 && ind.emaFast < ind.emaSlow && ind.rsi14 < 55 && ind.rsi14 > 28) {
          direction = 'SHORT';
          confidence = 0.76;
          rationale = `HTF drift (${ind.htfDriftPct.toFixed(2)}%) aligned with bearish EMA stack & RSI (${ind.rsi14.toFixed(1)}).`;
        }
      }
      break;
    }
    case 'ai_intelligence': {
      if (aiReport && Date.now() - aiReport.generatedAt < 30 * 60 * 1000) {
        const rec = aiReport.recommendations.find((r) => r.symbol === market.symbol);
        if (rec && rec.validatedByDeterministicGate && rec.bias !== 'FLAT' && rec.confidence >= 0.65) {
          direction = rec.bias;
          confidence = rec.confidence;
          rationale = `Gemini intelligence (${aiReport.marketRegime}): ${rec.catalyst}`;
        }
      }
      break;
    }
  }

  if (direction === 'FLAT') return null;

  const stopPrice =
    direction === 'LONG'
      ? price * (1 - strategy.stopLossPct / 100)
      : price * (1 + strategy.stopLossPct / 100);
  const targetPrice =
    direction === 'LONG'
      ? price * (1 + strategy.takeProfitPct / 100)
      : price * (1 - strategy.takeProfitPct / 100);
  const riskReward = strategy.takeProfitPct / Math.max(0.01, strategy.stopLossPct);

  let rejectionReason: string | null = null;
  if (market.stale) {
    rejectionReason = 'Market feed marked stale.';
  } else if (market.liquidityUsd < strategy.minLiquidityUsd) {
    rejectionReason = 'Liquidity below strategy minimum.';
  } else if (riskReward < strategy.minRiskReward) {
    rejectionReason = `R:R (${riskReward.toFixed(2)}) below minimum (${strategy.minRiskReward}).`;
  }

  return {
    id: crypto.randomUUID(),
    symbol: market.symbol,
    strategyId: strategy.id,
    strategyName: strategy.name,
    direction,
    confidence: Number(confidence.toFixed(2)),
    entryPrice: Number(price.toFixed(4)),
    targetPrice: Number(targetPrice.toFixed(4)),
    stopPrice: Number(stopPrice.toFixed(4)),
    riskReward: Number(riskReward.toFixed(2)),
    regime: ind.regime,
    status: rejectionReason ? 'REJECTED' : 'APPROVED',
    rationale,
    rejectionReason,
    indicators: {
      emaFast: ind.emaFast ? Number(ind.emaFast.toFixed(4)) : null,
      emaSlow: ind.emaSlow ? Number(ind.emaSlow.toFixed(4)) : null,
      rsi14: ind.rsi14 ? Number(ind.rsi14.toFixed(2)) : null,
      vwap: ind.vwap ? Number(ind.vwap.toFixed(4)) : null,
      atrPct: ind.atrPct ? Number(ind.atrPct.toFixed(3)) : null,
      volumeRatio: ind.volumeRatio ? Number(ind.volumeRatio.toFixed(2)) : null,
    },
    source: strategy.id === 'ai_intelligence' ? 'Gemini + Deterministic Gate' : market.source,
    timestamp: Date.now(),
  };
}

export function runStrategyBacktest(params: {
  strategy: StrategyConfig;
  market: MarketSnapshot;
  leverage?: number;
}): BacktestRunResult {
  const { strategy, market } = params;
  const leverage = Math.min(10, Math.max(1, params.leverage ?? 3));
  const candles = market.candles;
  let equity = 5000;
  let peak = equity;
  let maxDd = 0;
  let wins = 0;
  let losses = 0;
  let grossProfit = 0;
  let grossLoss = 0;
  const returns: number[] = [];
  const curve: Array<{ index: number; equity: number; price: number }> = [];

  let open: {
    side: PositionSide;
    entry: number;
    stop: number;
    target: number;
    sizeUsd: number;
  } | null = null;

  for (let i = 22; i < candles.length; i++) {
    const window = candles.slice(0, i + 1);
    const current = candles[i];

    if (open) {
      let exitPrice: number | null = null;
      if (open.side === 'LONG') {
        if (current.low <= open.stop) exitPrice = open.stop;
        else if (current.high >= open.target) exitPrice = open.target;
      } else {
        if (current.high >= open.stop) exitPrice = open.stop;
        else if (current.low <= open.target) exitPrice = open.target;
      }

      if (exitPrice !== null || i === candles.length - 1) {
        const px = exitPrice ?? current.close;
        const pctMove =
          open.side === 'LONG' ? (px - open.entry) / open.entry : (open.entry - px) / open.entry;
        const fees = open.sizeUsd * 0.0012;
        const pnl = open.sizeUsd * pctMove - fees;
        equity += pnl;
        returns.push(pnl / Math.max(1, equity));
        if (pnl >= 0) {
          wins++;
          grossProfit += pnl;
        } else {
          losses++;
          grossLoss += Math.abs(pnl);
        }
        open = null;
      }
    } else {
      const pseudoSnap: MarketSnapshot = {
        ...market,
        price: current.close,
        candles: window,
        stale: false,
      };
      const evalSig = evaluateStrategyOnMarket({
        strategy: { ...strategy, enabled: true },
        market: pseudoSnap,
        aiReport: null,
      });
      if (evalSig && evalSig.status === 'APPROVED' && evalSig.direction !== 'FLAT') {
        const collateral = equity * 0.1;
        open = {
          side: evalSig.direction,
          entry: current.close,
          stop: evalSig.stopPrice ?? current.close * (evalSig.direction === 'LONG' ? 0.985 : 1.015),
          target: evalSig.targetPrice ?? current.close * (evalSig.direction === 'LONG' ? 1.03 : 0.97),
          sizeUsd: collateral * leverage,
        };
      }
    }

    if (equity > peak) peak = equity;
    const dd = peak > 0 ? ((peak - equity) / peak) * 100 : 0;
    if (dd > maxDd) maxDd = dd;
    curve.push({ index: i, equity: Number(equity.toFixed(2)), price: current.close });
  }

  const trades = wins + losses;
  const mean = returns.length > 0 ? returns.reduce((a, b) => a + b, 0) / returns.length : 0;
  const variance =
    returns.length > 1
      ? returns.reduce((a, b) => a + (b - mean) ** 2, 0) / (returns.length - 1)
      : 0;
  const sharpe = variance > 0 ? (mean / Math.sqrt(variance)) * Math.sqrt(trades) : 0;

  return {
    id: crypto.randomUUID(),
    symbol: market.symbol,
    strategyId: strategy.id as StrategyId,
    strategyName: strategy.name,
    candleCount: candles.length,
    timeframe: '15m',
    trades,
    wins,
    losses,
    winRatePct: trades > 0 ? Number(((wins / trades) * 100).toFixed(1)) : 0,
    netReturnPct: Number((((equity - 5000) / 5000) * 100).toFixed(2)),
    maxDrawdownPct: Number(maxDd.toFixed(2)),
    profitFactor: grossLoss > 0 ? Number((grossProfit / grossLoss).toFixed(2)) : grossProfit > 0 ? 9.99 : 0,
    sharpeEstimate: Number(sharpe.toFixed(2)),
    equityCurve: curve,
    ranAt: Date.now(),
    dataSource: market.source,
  };
}

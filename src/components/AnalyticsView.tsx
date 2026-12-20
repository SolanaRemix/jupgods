import { useState } from 'react';
import { Play } from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { MarketSymbol, StrategyId, TerminalState } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { fmtPct, fmtPrice, fmtSignedUsd, fmtTime, fmtUsd } from '../lib/format.ts';

interface AnalyticsViewProps {
  state: TerminalState;
  onStateUpdate: (s: TerminalState) => void;
  onNotify: (msg: string, tone: 'ok' | 'err') => void;
}

export function AnalyticsView({ state, onStateUpdate, onNotify }: AnalyticsViewProps) {
  const [symbol, setSymbol] = useState<MarketSymbol>('SOL-PERP');
  const [strategyId, setStrategyId] = useState<StrategyId>('trend_following');
  const [leverage, setLeverage] = useState(3);
  const [running, setRunning] = useState(false);

  const latestBt = state.backtests[0] ?? null;

  const handleBacktest = async () => {
    setRunning(true);
    try {
      const res = await api.runBacktest({ symbol, strategyId, leverage });
      onStateUpdate(res.state);
      onNotify(
        `Backtest finished: ${res.result.trades} trades · ${fmtPct(res.result.netReturnPct)}`,
        'ok',
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Backtest failed', 'err');
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="space-y-3">
      {/* Live Strategy Backtester */}
      <div className="desk-panel-elevated rounded-lg p-4 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-3 border-b desk-hairline">
          <div>
            <h2 className="text-sm font-semibold text-white">Historical Candle Backtest Runner</h2>
            <p className="text-[11px] text-slate-400">
              Runs deterministic strategy rules against the real fetched 15m candle series (fees & slippage included).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={symbol}
              onChange={(e) => setSymbol(e.target.value as MarketSymbol)}
              className="h-10 px-2.5 rounded bg-slate-950 border border-slate-800 text-xs font-mono text-white"
            >
              <option value="SOL-PERP">SOL-PERP</option>
              <option value="BTC-PERP">BTC-PERP</option>
              <option value="ETH-PERP">ETH-PERP</option>
            </select>
            <select
              value={strategyId}
              onChange={(e) => setStrategyId(e.target.value as StrategyId)}
              className="h-10 px-2.5 rounded bg-slate-950 border border-slate-800 text-xs text-white"
            >
              {state.strategies.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <select
              value={leverage}
              onChange={(e) => setLeverage(Number(e.target.value))}
              className="h-10 px-2.5 rounded bg-slate-950 border border-slate-800 text-xs font-mono text-white"
            >
              {[1, 2, 3, 5, 10].map((l) => (
                <option key={l} value={l}>
                  {l}x
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={running}
              onClick={handleBacktest}
              className="h-10 px-4 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Play className="h-3.5 w-3.5" />
              {running ? 'Running…' : 'Run Backtest'}
            </button>
          </div>
        </div>

        {latestBt ? (
          <div className="space-y-3">
            <div className="grid grid-cols-2 sm:grid-cols-6 gap-3 text-xs font-mono tabular-nums">
              <div>
                <div className="text-[10px] font-sans text-slate-500">Net Return</div>
                <div className={latestBt.netReturnPct >= 0 ? 'text-emerald-400' : 'text-red-400'}>
                  {fmtPct(latestBt.netReturnPct)}
                </div>
              </div>
              <div>
                <div className="text-[10px] font-sans text-slate-500">Trades / Win Rate</div>
                <div className="text-white">
                  {latestBt.trades} · {latestBt.winRatePct}%
                </div>
              </div>
              <div>
                <div className="text-[10px] font-sans text-slate-500">Max Drawdown</div>
                <div className="text-amber-300">{latestBt.maxDrawdownPct}%</div>
              </div>
              <div>
                <div className="text-[10px] font-sans text-slate-500">Profit Factor</div>
                <div className="text-white">{latestBt.profitFactor}</div>
              </div>
              <div>
                <div className="text-[10px] font-sans text-slate-500">Sharpe Est.</div>
                <div className="text-sky-300">{latestBt.sharpeEstimate}</div>
              </div>
              <div>
                <div className="text-[10px] font-sans text-slate-500">Source</div>
                <div className="text-slate-300 truncate">{latestBt.dataSource}</div>
              </div>
            </div>

            <div className="h-52 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={latestBt.equityCurve}>
                  <defs>
                    <linearGradient id="btGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#38bdf8" stopOpacity={0.3} />
                      <stop offset="100%" stopColor="#38bdf8" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="2 4" stroke="rgba(51,65,85,0.28)" vertical={false} />
                  <XAxis dataKey="index" hide />
                  <YAxis
                    orientation="right"
                    domain={['dataMin - 40', 'dataMax + 40']}
                    tick={{ fill: '#94a3b8', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                    width={64}
                    tickFormatter={(v: number) => `$${v.toFixed(0)}`}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0b0f16',
                      border: '1px solid #29364d',
                      fontSize: '11px',
                      fontFamily: 'JetBrains Mono',
                    }}
                    formatter={(v: unknown) => [fmtUsd(Number(v)), 'Backtest Equity']}
                  />
                  <Area
                    type="monotone"
                    dataKey="equity"
                    stroke="#38bdf8"
                    fill="url(#btGrad)"
                    strokeWidth={1.75}
                    isAnimationActive={false}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>
        ) : (
          <p className="text-xs text-slate-400 py-4">
            Select a market and strategy above to run a deterministic backtest on the latest live historical candles.
          </p>
        )}
      </div>

      {/* Closed Trade History */}
      <div className="desk-panel rounded-lg p-3.5">
        <div className="flex items-center justify-between border-b desk-hairline pb-2 mb-2">
          <h3 className="text-xs font-semibold text-slate-200">
            Trade History ({state.tradeHistory.length})
          </h3>
          <span className="text-[11px] font-mono text-slate-400 tabular-nums">
            Total Realized: {fmtSignedUsd(state.account.realizedPnlUsd)}
          </span>
        </div>
        {state.tradeHistory.length === 0 ? (
          <p className="text-xs text-slate-500 py-6 text-center">
            No closed trades yet. Completed positions appear here with full fee and P&L attribution.
          </p>
        ) : (
          <div className="overflow-x-auto scroll-thin">
            <table className="w-full text-[11px] font-mono tabular-nums min-w-[680px]">
              <thead>
                <tr className="text-[10px] font-sans text-slate-500 border-b desk-hairline text-left">
                  <th className="py-1.5 font-medium">Closed</th>
                  <th className="py-1.5 font-medium">Market</th>
                  <th className="py-1.5 font-medium">Strategy</th>
                  <th className="py-1.5 font-medium text-right">Entry → Exit</th>
                  <th className="py-1.5 font-medium text-right">Fees</th>
                  <th className="py-1.5 font-medium text-right">Net P&L</th>
                  <th className="py-1.5 font-medium text-right">Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/50">
                {state.tradeHistory.map((t) => (
                  <tr key={t.id}>
                    <td className="py-1.5 pr-2 text-slate-500">{fmtTime(t.closedAt)}</td>
                    <td className="py-1.5 pr-2 text-slate-200">
                      {t.symbol} <span className={t.side === 'LONG' ? 'text-emerald-400' : 'text-red-400'}>{t.side} {t.leverage}x</span>
                    </td>
                    <td className="py-1.5 pr-2 font-sans text-slate-300">{t.strategyName}</td>
                    <td className="py-1.5 pr-2 text-right text-slate-300">
                      {fmtPrice(t.entryPrice)} → {fmtPrice(t.exitPrice)}
                    </td>
                    <td className="py-1.5 pr-2 text-right text-slate-400">{fmtUsd(t.feesUsd)}</td>
                    <td
                      className={`py-1.5 pr-2 text-right font-semibold ${
                        t.netPnlUsd >= 0 ? 'text-emerald-400' : 'text-red-400'
                      }`}
                    >
                      {fmtSignedUsd(t.netPnlUsd)} ({fmtPct(t.returnPct)})
                    </td>
                    <td className="py-1.5 text-right text-slate-400">{t.closeReason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

import { useState } from 'react';
import { RefreshCw, ShieldAlert, X } from 'lucide-react';
import type { MarketSymbol, StrategyId, TerminalState } from '../../shared/types.ts';
import {
  fmtCompactUsd,
  fmtPct,
  fmtPrice,
  fmtRelative,
  fmtSignedUsd,
  fmtTime,
  fmtUsd,
} from '../lib/format.ts';
import { EquitySparkChart } from './EquitySparkChart.tsx';
import { MarketChart } from './MarketChart.tsx';

interface HomeDeskProps {
  state: TerminalState;
  selectedMarket: MarketSymbol;
  onSelectMarket: (m: MarketSymbol) => void;
  onToggleStrategy: (id: StrategyId, enabled: boolean) => Promise<void>;
  onClosePosition: (id: string) => Promise<void>;
  onScanNow: () => Promise<void>;
  onNavigate: (tab: string) => void;
  scanning: boolean;
}

export function HomeDesk({
  state,
  selectedMarket,
  onSelectMarket,
  onToggleStrategy,
  onClosePosition,
  onScanNow,
  onNavigate,
  scanning,
}: HomeDeskProps) {
  const [closingId, setClosingId] = useState<string | null>(null);
  const market = state.markets.find((m) => m.symbol === selectedMarket) ?? state.markets[0];
  const openPositions = state.positions.filter((p) => p.status === 'OPEN');
  const { account, funnel, policy } = state;

  const handleClose = async (id: string) => {
    setClosingId(id);
    try {
      await onClosePosition(id);
    } finally {
      setClosingId(null);
    }
  };

  return (
    <div className="space-y-3">
      {policy.emergencyStopActive && (
        <div className="desk-panel rounded-lg border-red-500/50 bg-red-950/25 px-4 py-3 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 text-sm text-red-200">
            <ShieldAlert className="h-4 w-4 text-red-400 shrink-0" />
            <span>
              Emergency shutdown is active ({policy.emergencyStopReason}). Autonomous openings are halted; open positions can still be closed manually.
            </span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('AUTOPILOT')}
            className="text-xs font-medium text-red-100 underline underline-offset-4 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Review Controls
          </button>
        </div>
      )}

      {/* Flagship 3-Column Night Desk Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-3 items-stretch">
        {/* LEFT RAIL: Autonomous Strategy Desk + Execution Funnel */}
        <section className="xl:col-span-3 flex flex-col gap-3">
          <div className="desk-panel rounded-lg p-3 flex-1 flex flex-col">
            <div className="flex items-center justify-between gap-2 pb-2.5 border-b desk-hairline">
              <h2 className="text-xs font-semibold text-slate-200">Autonomous Strategies</h2>
              <span className="text-[11px] font-mono tabular-nums text-slate-400">
                {state.strategies.filter((s) => s.enabled).length}/9 active
              </span>
            </div>
            <div className="divide-y divide-slate-800/60 mt-1 flex-1">
              {state.strategies.map((strat) => (
                <div
                  key={strat.id}
                  className="flex items-center justify-between gap-2 py-2 min-h-[42px]"
                >
                  <button
                    type="button"
                    onClick={() => onToggleStrategy(strat.id, !strat.enabled)}
                    className="flex items-center gap-2.5 text-left min-w-0 flex-1 cursor-pointer group"
                    title={strat.enabled ? 'Pause strategy' : 'Enable strategy'}
                  >
                    <span
                      className={`font-mono text-[10px] font-semibold w-10 text-center py-0.5 rounded border shrink-0 transition-colors ${
                        strat.enabled
                          ? 'text-cyan-300 border-cyan-500/40 bg-cyan-500/10'
                          : 'text-slate-500 border-slate-700/60 bg-slate-900/60'
                      }`}
                    >
                      {strat.shortCode}
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-slate-200 truncate group-hover:text-white">
                        {strat.name}
                      </div>
                      <div className="text-[10px] font-mono tabular-nums text-slate-500">
                        {strat.signalsGenerated} sig · {strat.tradesExecuted} trd · {strat.winRatePct}%
                      </div>
                    </div>
                  </button>
                  <span
                    className={`font-mono text-[11px] tabular-nums shrink-0 ${
                      strat.realizedPnlUsd > 0
                        ? 'text-emerald-400'
                        : strat.realizedPnlUsd < 0
                          ? 'text-red-400'
                          : 'text-slate-500'
                    }`}
                  >
                    {fmtSignedUsd(strat.realizedPnlUsd, 0)}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="desk-panel rounded-lg p-3">
            <div className="flex items-center justify-between pb-2 border-b desk-hairline">
              <h2 className="text-xs font-semibold text-slate-200">Execution Funnel</h2>
              <span className="text-[10px] font-mono text-slate-500 tabular-nums">
                {policy.totalCycles} cycles
              </span>
            </div>
            <div className="grid grid-cols-2 gap-x-4 gap-y-2 mt-2.5 text-xs font-mono tabular-nums">
              <div className="flex justify-between">
                <span className="text-slate-400 font-sans">Discovered</span>
                <span className="text-slate-200">{funnel.discovered}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400 font-sans">Validated</span>
                <span className="text-sky-300">{funnel.validated}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400 font-sans">Risk Approved</span>
                <span className="text-emerald-300">{funnel.riskApproved}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400 font-sans">Executed</span>
                <span className="text-emerald-400">{funnel.executed}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400 font-sans">Rejected</span>
                <span className="text-amber-300">{funnel.rejected}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400 font-sans">Duplicates</span>
                <span className="text-slate-400">{funnel.duplicatesBlocked}</span>
              </div>
            </div>
          </div>
        </section>

        {/* CENTER STAGE: Primary Perpetual Market Chart & Open Positions */}
        <section className="xl:col-span-6 flex flex-col gap-3">
          <div className="desk-panel rounded-lg p-3">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b desk-hairline">
              <div className="flex items-center gap-1 bg-slate-950/70 p-0.5 rounded-md border border-slate-800/80">
                {(['SOL-PERP', 'BTC-PERP', 'ETH-PERP'] as MarketSymbol[]).map((sym) => {
                  const snap = state.markets.find((m) => m.symbol === sym);
                  const active = sym === selectedMarket;
                  return (
                    <button
                      key={sym}
                      type="button"
                      onClick={() => onSelectMarket(sym)}
                      className={`px-2.5 py-1.5 rounded text-xs font-mono whitespace-nowrap transition-colors cursor-pointer ${
                        active
                          ? 'bg-slate-800 text-cyan-200'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {sym.replace('-PERP', '')}
                      {snap ? (
                        <span
                          className={`ml-1.5 text-[10px] tabular-nums ${
                            snap.change24hPct >= 0 ? 'text-emerald-400' : 'text-red-400'
                          }`}
                        >
                          {fmtPct(snap.change24hPct, true, 1)}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-3">
                <div className="text-right">
                  <div className="text-lg font-mono font-semibold tabular-nums text-white leading-tight">
                    {fmtPrice(market?.price)}
                  </div>
                  <div className="text-[10px] font-mono text-slate-400">
                    {market?.source ?? 'Offline'} · {market ? fmtRelative(market.timestamp) : '—'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onScanNow}
                  disabled={scanning}
                  className="h-9 px-3 rounded-md border border-slate-700/80 bg-slate-900/90 hover:bg-slate-800 text-xs font-medium text-slate-200 flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${scanning ? 'animate-spin' : ''}`} />
                  Scan
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 py-2.5 text-[11px] font-mono tabular-nums border-b desk-hairline">
              <div>
                <div className="text-slate-500 font-sans text-[10px]">24h Range</div>
                <div className="text-slate-200">
                  {fmtPrice(market?.low24h)} – {fmtPrice(market?.high24h)}
                </div>
              </div>
              <div>
                <div className="text-slate-500 font-sans text-[10px]">24h Volume</div>
                <div className="text-slate-200">{fmtCompactUsd(market?.volume24hUsd)}</div>
              </div>
              <div>
                <div className="text-slate-500 font-sans text-[10px]">JLP Pool Liquidity</div>
                <div className="text-cyan-300">{fmtCompactUsd(market?.liquidityUsd)}</div>
              </div>
              <div>
                <div className="text-slate-500 font-sans text-[10px]">Funding / Volatility</div>
                <div className="text-slate-200">
                  {market ? `${market.fundingRateHourlyBps.toFixed(2)}bps/h · ${market.volatilityPct}%` : '—'}
                </div>
              </div>
            </div>

            <div className="pt-2">
              <MarketChart market={market} positions={openPositions} height={268} />
            </div>
          </div>

          {/* Open Positions Strip */}
          <div className="desk-panel rounded-lg p-3 flex-1 flex flex-col">
            <div className="flex items-center justify-between pb-2.5 border-b desk-hairline">
              <h2 className="text-xs font-semibold text-slate-200">
                Open Positions ({openPositions.length})
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('TRADE')}
                className="text-[11px] text-cyan-300 hover:text-cyan-200 font-medium cursor-pointer"
              >
                New Manual Trade
              </button>
            </div>
            {openPositions.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center py-6 text-center">
                <p className="text-xs text-slate-400">
                  No open positions right now.
                </p>
                <p className="text-[11px] text-slate-500 mt-1">
                  Autopilot scans live candles every 12s ({policy.status}) or open a position in Trade.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto scroll-thin mt-1">
                <table className="w-full text-xs font-mono tabular-nums min-w-[540px]">
                  <thead>
                    <tr className="text-[10px] font-sans text-slate-500 border-b desk-hairline text-left">
                      <th className="py-1.5 font-medium">Market</th>
                      <th className="py-1.5 font-medium">Strategy</th>
                      <th className="py-1.5 font-medium text-right">Size</th>
                      <th className="py-1.5 font-medium text-right">Entry</th>
                      <th className="py-1.5 font-medium text-right">Liq Dist</th>
                      <th className="py-1.5 font-medium text-right">Unrealized</th>
                      <th className="py-1.5 font-medium text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {openPositions.map((pos) => (
                      <tr key={pos.id} className="hover:bg-slate-800/25">
                        <td className="py-2 pr-2">
                          <span className="text-slate-100 font-medium">{pos.symbol}</span>
                          <span
                            className={`ml-1.5 text-[10px] ${
                              pos.side === 'LONG' ? 'text-emerald-400' : 'text-red-400'
                            }`}
                          >
                            {pos.side} {pos.leverage}x
                          </span>
                        </td>
                        <td className="py-2 pr-2 font-sans text-slate-400 truncate max-w-[120px]">
                          {pos.strategyName}
                        </td>
                        <td className="py-2 pr-2 text-right text-slate-200">
                          {fmtUsd(pos.sizeUsd, 0)}
                        </td>
                        <td className="py-2 pr-2 text-right text-slate-300">
                          {fmtPrice(pos.entryPrice)}
                        </td>
                        <td
                          className={`py-2 pr-2 text-right ${
                            pos.liquidationDistancePct < 5 ? 'text-red-400' : 'text-amber-300'
                          }`}
                        >
                          {pos.liquidationDistancePct.toFixed(1)}%
                        </td>
                        <td
                          className={`py-2 pr-2 text-right font-medium ${
                            pos.unrealizedPnlUsd >= 0 ? 'text-emerald-400' : 'text-red-400'
                          }`}
                        >
                          {fmtSignedUsd(pos.unrealizedPnlUsd)}
                        </td>
                        <td className="py-2 text-right">
                          <button
                            type="button"
                            onClick={() => handleClose(pos.id)}
                            disabled={closingId === pos.id}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-red-500/40 bg-red-500/10 hover:bg-red-500/20 text-[10px] font-sans text-red-200 cursor-pointer disabled:opacity-50"
                          >
                            <X className="h-3 w-3" />
                            Close
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>

        {/* RIGHT RAIL: Hero Equity Readout + Deterministic Risk Gate Checks */}
        <section className="xl:col-span-3 flex flex-col gap-3">
          <div className="desk-panel-elevated rounded-lg p-3.5">
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span>Account Equity</span>
              <span className="font-mono text-[10px] text-sky-300">
                {policy.mode === 'FULL_AUTOPILOT' ? 'LIVE GATE' : 'PAPER · LIVE FEEDS'}
              </span>
            </div>
            <div className="text-3xl font-mono font-semibold tabular-nums text-white mt-1 tracking-tight">
              {fmtUsd(account.equityUsd)}
            </div>
            <div className="flex items-center gap-2 text-xs font-mono tabular-nums mt-1">
              <span
                className={account.realizedPnlUsd + account.unrealizedPnlUsd >= 0 ? 'text-emerald-400' : 'text-red-400'}
              >
                {fmtSignedUsd(account.realizedPnlUsd + account.unrealizedPnlUsd)}
              </span>
              <span className="text-slate-600">·</span>
              <span className="text-slate-400">DD {account.drawdownPct.toFixed(2)}%</span>
              <span className="text-slate-600">·</span>
              <span className="text-slate-400">WR {account.winRatePct}%</span>
            </div>

            <div className="mt-2.5">
              <EquitySparkChart
                points={state.equityCurve}
                startingEquity={account.startingEquityUsd}
                height={84}
              />
            </div>

            <div className="grid grid-cols-2 gap-2 pt-2.5 mt-2 border-t desk-hairline text-[11px] font-mono tabular-nums">
              <div>
                <div className="text-[10px] font-sans text-slate-500">Available Collateral</div>
                <div className="text-slate-100">{fmtUsd(account.availableCollateralUsd)}</div>
              </div>
              <div>
                <div className="text-[10px] font-sans text-slate-500">Active Exposure</div>
                <div className="text-slate-100">{fmtUsd(account.activeExposureUsd, 0)}</div>
              </div>
              <div>
                <div className="text-[10px] font-sans text-slate-500">Realized P&L</div>
                <div className={account.realizedPnlUsd >= 0 ? 'text-emerald-400' : 'text-red-400'}>
                  {fmtSignedUsd(account.realizedPnlUsd)}
                </div>
              </div>
              <div>
                <div className="text-[10px] font-sans text-slate-500">Active Leverage</div>
                <div className="text-slate-100">
                  {account.averageLeverage > 0 ? `${account.averageLeverage}x` : '0x'}
                  {account.minLiquidationDistancePct !== null ? (
                    <span className="text-slate-500 ml-1">({account.minLiquidationDistancePct}%)</span>
                  ) : null}
                </div>
              </div>
            </div>
          </div>

          {/* Risk Gate Checklist */}
          <div className="desk-panel rounded-lg p-3 flex-1">
            <div className="flex items-center justify-between pb-2 border-b desk-hairline">
              <h2 className="text-xs font-semibold text-slate-200">Risk Gate Checks</h2>
              <span className="text-[10px] font-mono text-slate-500">
                {state.riskChecks.filter((r) => r.passed).length}/{state.riskChecks.length} pass
              </span>
            </div>
            <div className="divide-y divide-slate-800/50 mt-1">
              {state.riskChecks.map((check) => (
                <div
                  key={check.id}
                  className="flex items-center justify-between gap-2 py-1.5 text-[11px]"
                >
                  <span className="text-slate-300 truncate">{check.label}</span>
                  <div className="flex items-center gap-2 font-mono tabular-nums shrink-0">
                    <span className="text-slate-500 text-[10px]">{check.currentText}</span>
                    <span
                      className={`text-[10px] font-semibold w-10 text-right ${
                        check.severity === 'OK'
                          ? 'text-emerald-400'
                          : check.severity === 'WARN'
                            ? 'text-amber-400'
                            : 'text-red-400'
                      }`}
                    >
                      {check.passed ? 'PASS' : 'BLOCK'}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>

      {/* Bottom Row: Signal Scanner & Recent Executions */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
        <div className="desk-panel rounded-lg p-3 lg:col-span-7">
          <div className="flex items-center justify-between pb-2 border-b desk-hairline">
            <h2 className="text-xs font-semibold text-slate-200">Live Signal Evaluations</h2>
            <button
              type="button"
              onClick={() => onNavigate('SIGNALS')}
              className="text-[11px] text-violet-300 hover:text-violet-200 cursor-pointer"
            >
              AI Intelligence & Full Log
            </button>
          </div>
          {state.signals.length === 0 ? (
            <p className="text-xs text-slate-500 py-5 text-center">
              Scanning live candles across SOL-PERP, BTC-PERP, and ETH-PERP…
            </p>
          ) : (
            <div className="overflow-x-auto scroll-thin mt-1">
              <table className="w-full text-[11px] font-mono tabular-nums min-w-[520px]">
                <thead>
                  <tr className="text-[10px] font-sans text-slate-500 border-b desk-hairline text-left">
                    <th className="py-1.5 font-medium">Time</th>
                    <th className="py-1.5 font-medium">Market</th>
                    <th className="py-1.5 font-medium">Strategy</th>
                    <th className="py-1.5 font-medium">Bias</th>
                    <th className="py-1.5 font-medium text-right">Conf</th>
                    <th className="py-1.5 font-medium text-right">Gate</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/50">
                  {state.signals.slice(0, 7).map((sig) => (
                    <tr key={sig.id} className="hover:bg-slate-800/20">
                      <td className="py-1.5 pr-2 text-slate-500">{fmtTime(sig.timestamp)}</td>
                      <td className="py-1.5 pr-2 text-slate-200">{sig.symbol}</td>
                      <td className="py-1.5 pr-2 font-sans text-slate-300 truncate max-w-[140px]">
                        {sig.strategyName}
                      </td>
                      <td
                        className={`py-1.5 pr-2 ${
                          sig.direction === 'LONG' ? 'text-emerald-400' : 'text-red-400'
                        }`}
                      >
                        {sig.direction}
                      </td>
                      <td className="py-1.5 pr-2 text-right text-slate-300">
                        {Math.round(sig.confidence * 100)}%
                      </td>
                      <td
                        className={`py-1.5 text-right ${
                          sig.status === 'EXECUTED'
                            ? 'text-emerald-400'
                            : sig.status === 'APPROVED'
                              ? 'text-sky-300'
                              : sig.status === 'REJECTED'
                                ? 'text-amber-400'
                                : 'text-slate-500'
                        }`}
                      >
                        {sig.status}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="desk-panel rounded-lg p-3 lg:col-span-5">
          <div className="flex items-center justify-between pb-2 border-b desk-hairline">
            <h2 className="text-xs font-semibold text-slate-200">Recent Executions</h2>
            <span className="text-[10px] font-mono text-slate-500">
              {state.auditChainValid ? 'Audit chain intact' : 'Chain error'}
            </span>
          </div>
          {state.executions.length === 0 ? (
            <p className="text-xs text-slate-500 py-5 text-center">
              No executions recorded yet.
            </p>
          ) : (
            <div className="divide-y divide-slate-800/50 mt-1">
              {state.executions.slice(0, 6).map((ex) => (
                <div key={ex.id} className="py-1.5 flex items-center justify-between gap-2 text-[11px]">
                  <div className="min-w-0">
                    <div className="font-mono text-slate-200">
                      {ex.action} {ex.side} {ex.symbol}{' '}
                      <span className="text-slate-500">{ex.leverage}x</span>
                    </div>
                    <div className="text-[10px] font-mono text-slate-500 truncate">
                      {fmtTime(ex.timestamp)} · {fmtUsd(ex.sizeUsd, 0)} @ {fmtPrice(ex.price)}
                    </div>
                  </div>
                  <span className="text-[10px] font-mono text-cyan-300 shrink-0">
                    {ex.status}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

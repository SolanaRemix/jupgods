import { useState } from 'react';
import { RotateCcw, ShieldAlert } from 'lucide-react';
import type { TerminalState } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { fmtTime } from '../lib/format.ts';

interface SettingsViewProps {
  state: TerminalState;
  onStateUpdate: (s: TerminalState) => void;
  onNotify: (msg: string, tone: 'ok' | 'err') => void;
}

export function SettingsView({ state, onStateUpdate, onNotify }: SettingsViewProps) {
  const rp = state.riskProfile;
  const [confirm250x, setConfirm250x] = useState(false);

  const patchRisk = async (payload: Record<string, unknown>, msg: string) => {
    try {
      const next = await api.updateRisk(payload);
      onStateUpdate(next);
      onNotify(msg, 'ok');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Risk update denied', 'err');
    }
  };

  const handleReset = async () => {
    try {
      const next = await api.resetPaperAccount();
      onStateUpdate(next);
      onNotify('Paper ledger reset to $5,000.00.', 'ok');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Reset failed', 'err');
    }
  };

  return (
    <div className="space-y-3">
      {/* Hard User Capital Control Summary */}
      <div className="desk-panel rounded-lg p-4 space-y-2">
        <div className="flex items-center justify-between border-b desk-hairline pb-2">
          <h2 className="text-sm font-semibold text-white">Capital Control Ledger (Hard User Limits)</h2>
          <span className="text-[10px] font-mono text-cyan-300">AI & Admin cannot override</span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3 text-xs font-mono tabular-nums">
          <div>
            <div className="text-[10px] font-sans text-slate-500">Available Capital</div>
            <div className="text-white">${state.account.availableCollateralUsd.toFixed(2)}</div>
          </div>
          <div>
            <div className="text-[10px] font-sans text-slate-500">Allocated Capital</div>
            <div className="text-slate-200">${state.account.allocatedCollateralUsd.toFixed(2)}</div>
          </div>
          <div>
            <div className="text-[10px] font-sans text-slate-500">Capital at Risk</div>
            <div className="text-amber-300">${state.account.capitalAtRiskUsd.toFixed(2)}</div>
          </div>
          <div>
            <div className="text-[10px] font-sans text-slate-500">Unrealized P&amp;L</div>
            <div className={state.account.unrealizedPnlUsd >= 0 ? 'text-emerald-400' : 'text-red-400'}>
              {state.account.unrealizedPnlUsd >= 0 ? '+' : ''}${state.account.unrealizedPnlUsd.toFixed(2)}
            </div>
          </div>
          <div>
            <div className="text-[10px] font-sans text-slate-500">Realized P&amp;L</div>
            <div className={state.account.realizedPnlUsd >= 0 ? 'text-emerald-400' : 'text-red-400'}>
              {state.account.realizedPnlUsd >= 0 ? '+' : ''}${state.account.realizedPnlUsd.toFixed(2)}
            </div>
          </div>
          <div>
            <div className="text-[10px] font-sans text-slate-500">Reserved Collat.</div>
            <div className="text-slate-300">${state.account.reservedCollateralUsd.toFixed(2)}</div>
          </div>
          <div>
            <div className="text-[10px] font-sans text-slate-500">Trading Capacity</div>
            <div className="text-cyan-300">${state.account.availableTradingCapacityUsd.toFixed(0)}</div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
        {/* 12-Limit Server-Side Risk Engine */}
        <div className="desk-panel rounded-lg p-4 lg:col-span-6 space-y-3">
          <div className="flex items-center justify-between border-b desk-hairline pb-2">
            <h2 className="text-sm font-semibold text-white">Capital &amp; Risk Engine Parameters</h2>
            <span className="text-[10px] font-mono text-emerald-400">Enforced server-side</span>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            {[
              { key: 'maxTradingCapitalUsd', label: 'Max Trading Capital ($)', val: rp.maxTradingCapitalUsd },
              { key: 'maxCollateralPerPositionUsd', label: 'Max Collat. / Position ($)', val: rp.maxCollateralPerPositionUsd },
              { key: 'maxTotalExposureUsd', label: 'Max Total Exposure ($)', val: rp.maxTotalExposureUsd },
              { key: 'maxDailyLossUsd', label: 'Max Daily Loss ($)', val: rp.maxDailyLossUsd },
              { key: 'maxWeeklyLossUsd', label: 'Max Weekly Loss ($)', val: rp.maxWeeklyLossUsd },
              { key: 'maxCollateralAllocationPct', label: 'Max Collateral Alloc (%)', val: rp.maxCollateralAllocationPct },
              { key: 'maxOpenPositions', label: 'Max Open Positions', val: rp.maxOpenPositions },
              { key: 'maxMarketExposureUsd', label: 'Max Market Exposure ($)', val: rp.maxMarketExposureUsd },
              { key: 'maxLeverage', label: 'Max Leverage (x)', val: rp.maxLeverage },
              { key: 'maxDrawdownPct', label: 'Max Drawdown (%)', val: rp.maxDrawdownPct },
              { key: 'maxConsecutiveLosses', label: 'Max Consecutive Losses', val: rp.maxConsecutiveLosses },
              { key: 'maxSlippageBps', label: 'Max Slippage (bps)', val: rp.maxSlippageBps },
              { key: 'maxDailyTradeCount', label: 'Max Daily Trades', val: rp.maxDailyTradeCount },
            ].map((f) => (
              <div key={f.key}>
                <label className="text-[10px] text-slate-400 block mb-1">{f.label}</label>
                <input
                  type="number"
                  defaultValue={f.val}
                  onBlur={(e) => {
                    const num = Number(e.target.value);
                    if (Number.isFinite(num) && num !== f.val) {
                      void patchRisk({ [f.key]: num }, `Updated ${f.label}`);
                    }
                  }}
                  className="w-full h-10 px-2.5 rounded bg-slate-950 border border-slate-800 font-mono text-white"
                />
              </div>
            ))}
          </div>

          {/* Explicit 250x High-Risk Authorization */}
          <div className="rounded-md border border-amber-500/35 bg-amber-950/20 p-3 space-y-2">
            <div className="flex items-start gap-2 text-xs text-amber-200">
              <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5 text-amber-400" />
              <div>
                <div className="font-semibold">250x High-Risk Leverage Authorization</div>
                <p className="text-[11px] text-amber-200/80 mt-0.5">
                  Jupiter JLP core markets (SOL, BTC, ETH) support up to 250x. Enabling leverage above 20x carries rapid liquidation risk and requires explicit acknowledgment.
                </p>
              </div>
            </div>
            {rp.highRisk250xAuthorized ? (
              <button
                type="button"
                onClick={() => patchRisk({ highRisk250xAuthorized: false }, 'Revoked 250x authorization (clamped to 20x)')}
                className="h-9 px-3 rounded border border-amber-400/50 text-xs text-amber-100 cursor-pointer"
              >
                Revoke 250x Authorization (Currently Active)
              </button>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <label className="flex items-center gap-2 text-[11px] text-amber-100 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={confirm250x}
                    onChange={(e) => setConfirm250x(e.target.checked)}
                    className="accent-amber-400"
                  />
                  I understand 250x leverage can liquidate collateral on &lt;0.4% adverse moves.
                </label>
                <button
                  type="button"
                  disabled={!confirm250x}
                  onClick={() =>
                    patchRisk(
                      { highRisk250xAuthorized: true },
                      'Explicit 250x authorization recorded in audit chain',
                    )
                  }
                  className="h-9 px-3 rounded bg-amber-500 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 text-xs font-semibold cursor-pointer"
                >
                  Authorize &gt;20x
                </button>
              </div>
            )}
          </div>

          <div className="pt-2 border-t desk-hairline flex items-center justify-between">
            <span className="text-xs text-slate-400">Reset paper ledger & counters</span>
            <button
              type="button"
              onClick={handleReset}
              className="h-9 px-3 rounded border border-slate-700 hover:bg-slate-800 text-xs text-slate-200 flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset Paper Ledger
            </button>
          </div>
        </div>

        {/* Provider Health & Release Readiness */}
        <div className="space-y-3 lg:col-span-6">
          <div className="desk-panel rounded-lg p-4">
            <h2 className="text-sm font-semibold text-white border-b desk-hairline pb-2 mb-2">
              Provider Health Diagnostics
            </h2>
            <div className="divide-y divide-slate-800/50">
              {state.providerHealth.map((ph) => (
                <div key={ph.id} className="py-2 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <div className="text-slate-200 font-medium">{ph.name}</div>
                    <div className="text-[10px] font-mono text-slate-500 truncate">{ph.message}</div>
                  </div>
                  <div className="text-right font-mono shrink-0">
                    <div
                      className={`text-[10px] font-semibold ${
                        ph.status === 'HEALTHY'
                          ? 'text-emerald-400'
                          : ph.status === 'DEGRADED'
                            ? 'text-amber-300'
                            : 'text-red-400'
                      }`}
                    >
                      {ph.status}
                    </div>
                    <div className="text-[10px] text-slate-500">
                      {ph.latencyMs !== null ? `${ph.latencyMs}ms` : '—'}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="desk-panel rounded-lg p-4">
            <div className="flex items-center justify-between border-b desk-hairline pb-2 mb-2">
              <h2 className="text-sm font-semibold text-white">V1.0.0 Release Gate Checklist</h2>
              <span className="text-[10px] font-mono text-slate-400">20 criteria</span>
            </div>
            <div className="max-h-60 overflow-y-auto scroll-thin divide-y divide-slate-800/50">
              {state.readinessChecklist.map((item) => (
                <div key={item.id} className="py-1.5 flex items-center justify-between gap-2 text-[11px]">
                  <span className="text-slate-300 truncate">
                    {item.id}. {item.criterion}
                  </span>
                  <span
                    className={`font-mono text-[10px] shrink-0 ${
                      item.status === 'VERIFIED'
                        ? 'text-emerald-400'
                        : item.status === 'BLOCKED'
                          ? 'text-red-400'
                          : 'text-sky-300'
                    }`}
                  >
                    {item.status}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Immutable SHA-256 Hash-Chained Audit Log */}
      <div className="desk-panel rounded-lg p-3.5">
        <div className="flex items-center justify-between border-b desk-hairline pb-2 mb-2">
          <h3 className="text-xs font-semibold text-slate-200">
            Hash-Chained Audit Log ({state.auditLogs.length})
          </h3>
          <span
            className={`text-[10px] font-mono font-semibold ${
              state.auditChainValid ? 'text-emerald-400' : 'text-red-400'
            }`}
          >
            {state.auditChainValid ? 'SHA-256 CHAIN VERIFIED' : 'INTEGRITY ERROR'}
          </span>
        </div>
        <div className="overflow-x-auto scroll-thin max-h-72 overflow-y-auto">
          <table className="w-full text-[11px] font-mono tabular-nums min-w-[680px]">
            <thead>
              <tr className="text-[10px] font-sans text-slate-500 border-b desk-hairline text-left">
                <th className="py-1.5 font-medium">Seq</th>
                <th className="py-1.5 font-medium">Time</th>
                <th className="py-1.5 font-medium">Actor</th>
                <th className="py-1.5 font-medium">Action</th>
                <th className="py-1.5 font-medium">Summary</th>
                <th className="py-1.5 font-medium text-right">Hash</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/50">
              {state.auditLogs.slice(0, 40).map((log) => (
                <tr key={log.id}>
                  <td className="py-1.5 pr-2 text-slate-500">#{log.seq}</td>
                  <td className="py-1.5 pr-2 text-slate-500">{fmtTime(log.timestamp)}</td>
                  <td className="py-1.5 pr-2 text-cyan-300">{log.actor}</td>
                  <td className="py-1.5 pr-2 text-slate-200">{log.action}</td>
                  <td className="py-1.5 pr-2 font-sans text-slate-400 max-w-[300px] truncate">
                    {log.summary}
                  </td>
                  <td className="py-1.5 text-right text-slate-500">{log.hash.slice(0, 10)}…</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

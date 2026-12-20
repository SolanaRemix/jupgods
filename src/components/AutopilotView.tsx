import { useState } from 'react';
import { OctagonX, Pause, Play, RefreshCw } from 'lucide-react';
import type { MarketSymbol, OperatingMode, StrategyId, TerminalState } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { fmtRelative, fmtSignedUsd, fmtTime } from '../lib/format.ts';

interface AutopilotViewProps {
  state: TerminalState;
  onStateUpdate: (s: TerminalState) => void;
  onTriggerEmergency: () => void;
  onNotify: (msg: string, tone: 'ok' | 'err') => void;
}

export function AutopilotView({
  state,
  onStateUpdate,
  onTriggerEmergency,
  onNotify,
}: AutopilotViewProps) {
  const { policy } = state;
  const [saving, setSaving] = useState(false);

  const patchPolicy = async (payload: Record<string, unknown>, label: string) => {
    setSaving(true);
    try {
      const next = await api.updatePolicy(payload);
      onStateUpdate(next);
      onNotify(label, 'ok');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Policy update failed', 'err');
    } finally {
      setSaving(false);
    }
  };

  const toggleMarket = (sym: MarketSymbol) => {
    const exists = policy.authorizedMarkets.includes(sym);
    const next = exists
      ? policy.authorizedMarkets.filter((m) => m !== sym)
      : [...policy.authorizedMarkets, sym];
    if (next.length === 0) {
      onNotify('Keep at least one market authorized.', 'err');
      return;
    }
    void patchPolicy({ authorizedMarkets: next }, `Updated authorized markets`);
  };

  const toggleStrategy = async (id: StrategyId, enabled: boolean) => {
    try {
      const next = await api.updateStrategy(id, { enabled });
      onStateUpdate(next);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to toggle strategy', 'err');
    }
  };

  const handleClearEmergency = async () => {
    try {
      const next = await api.clearEmergencyStop();
      onStateUpdate(next);
      onNotify('Emergency shutdown cleared. Engine is PAUSED pending explicit start.', 'ok');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not clear emergency stop', 'err');
    }
  };

  return (
    <div className="space-y-3">
      {/* Engine Control Bar */}
      <div className="desk-panel-elevated rounded-lg p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5 text-xs text-slate-400">
            <span>Autopilot Engine</span>
            <span>·</span>
            <span
              className={`font-mono font-semibold ${
                policy.status === 'RUNNING'
                  ? 'text-emerald-400'
                  : policy.status === 'EMERGENCY_STOP'
                    ? 'text-red-400'
                    : 'text-amber-300'
              }`}
            >
              {policy.status}
            </span>
            <span>·</span>
            <span className="font-mono">{policy.lastCycleStage.replace(/_/g, ' ')}</span>
          </div>
          <h2 className="text-lg font-semibold text-white mt-0.5">
            {policy.mode === 'PAPER_AUTOPILOT'
              ? 'Paper Autopilot on Live Feeds'
              : policy.mode === 'FULL_AUTOPILOT'
                ? 'Full Autopilot (Live Signer Gate)'
                : 'Manual Execution Only'}
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Last worker cycle: {fmtRelative(policy.lastCycleAt)} · Total cycles: {policy.totalCycles} · Auth expires:{' '}
            {new Date(policy.authorizationExpiresAt).toLocaleDateString()}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {policy.status === 'RUNNING' ? (
            <button
              type="button"
              disabled={saving}
              onClick={() => patchPolicy({ status: 'PAUSED' }, 'Autopilot paused')}
              className="h-11 px-4 rounded-lg bg-amber-500/20 border border-amber-500/40 text-amber-200 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <Pause className="h-4 w-4" />
              Pause Engine
            </button>
          ) : policy.emergencyStopActive ? (
            <button
              type="button"
              onClick={handleClearEmergency}
              className="h-11 px-4 rounded-lg bg-slate-800 border border-slate-600 text-slate-100 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="h-4 w-4" />
              Clear Shutdown
            </button>
          ) : (
            <button
              type="button"
              disabled={saving}
              onClick={() => patchPolicy({ status: 'RUNNING' }, 'Autopilot running')}
              className="h-11 px-4 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <Play className="h-4 w-4" />
              Start Engine
            </button>
          )}
          <button
            type="button"
            onClick={onTriggerEmergency}
            className="h-11 px-4 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <OctagonX className="h-4 w-4" />
            Emergency Stop
          </button>
        </div>
      </div>

      {/* Mode & Policy Settings */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
        <div className="desk-panel rounded-lg p-4 lg:col-span-5 space-y-4">
          <h3 className="text-xs font-semibold text-slate-200 border-b desk-hairline pb-2">
            Operating Mode & Limits
          </h3>

          <div className="grid grid-cols-3 gap-1.5 p-1 rounded-lg bg-slate-950 border border-slate-800">
            {([
              { id: 'PAPER_AUTOPILOT', label: 'Paper Auto' },
              { id: 'FULL_AUTOPILOT', label: 'Full Auto' },
              { id: 'MANUAL', label: 'Manual' },
            ] as Array<{ id: OperatingMode; label: string }>).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => patchPolicy({ mode: m.id }, `Mode switched to ${m.label}`)}
                className={`h-10 rounded text-[11px] font-medium cursor-pointer ${
                  policy.mode === m.id
                    ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/40'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          {policy.mode === 'FULL_AUTOPILOT' && !state.automationWallet.liveBroadcastAllowed && (
            <div className="rounded border border-amber-500/40 bg-amber-950/30 p-2.5 text-[11px] text-amber-200">
              Live mainnet broadcast is currently blocked: {state.automationWallet.liveBroadcastBlocker}
            </div>
          )}

          <div>
            <div className="text-[11px] text-slate-400 mb-1.5">Authorized Markets</div>
            <div className="flex gap-2">
              {(['SOL-PERP', 'BTC-PERP', 'ETH-PERP'] as MarketSymbol[]).map((sym) => {
                const active = policy.authorizedMarkets.includes(sym);
                return (
                  <button
                    key={sym}
                    type="button"
                    onClick={() => toggleMarket(sym)}
                    className={`flex-1 h-10 rounded-md border text-xs font-mono cursor-pointer ${
                      active
                        ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200'
                        : 'border-slate-800 text-slate-500'
                    }`}
                  >
                    {sym.replace('-PERP', '')}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <div>
              <label className="text-[11px] text-slate-400 block mb-1">Collateral / Trade ($)</label>
              <input
                type="number"
                defaultValue={policy.baseCollateralPerTradeUsd}
                onBlur={(e) =>
                  patchPolicy(
                    { baseCollateralPerTradeUsd: Math.max(10, Number(e.target.value)) },
                    'Updated collateral sizing',
                  )
                }
                className="w-full h-10 px-2.5 rounded bg-slate-950 border border-slate-800 font-mono text-white"
              />
            </div>
            <div>
              <label className="text-[11px] text-slate-400 block mb-1">Default Leverage (x)</label>
              <input
                type="number"
                min={1}
                max={state.riskProfile.maxLeverage}
                defaultValue={policy.defaultLeverage}
                onBlur={(e) =>
                  patchPolicy(
                    { defaultLeverage: Math.max(1, Number(e.target.value)) },
                    'Updated default leverage',
                  )
                }
                className="w-full h-10 px-2.5 rounded bg-slate-950 border border-slate-800 font-mono text-white"
              />
            </div>
            <div>
              <label className="text-[11px] text-slate-400 block mb-1">Reopen Cooldown (m)</label>
              <input
                type="number"
                defaultValue={policy.reopenCooldownMinutes}
                onBlur={(e) =>
                  patchPolicy(
                    { reopenCooldownMinutes: Math.max(1, Number(e.target.value)) },
                    'Updated reopen cooldown',
                  )
                }
                className="w-full h-10 px-2.5 rounded bg-slate-950 border border-slate-800 font-mono text-white"
              />
            </div>
            <div>
              <label className="text-[11px] text-slate-400 block mb-1">Max Reopens / Day</label>
              <input
                type="number"
                defaultValue={policy.maxReopensPerDay}
                onBlur={(e) =>
                  patchPolicy(
                    { maxReopensPerDay: Math.max(0, Number(e.target.value)) },
                    'Updated max reopens per day',
                  )
                }
                className="w-full h-10 px-2.5 rounded bg-slate-950 border border-slate-800 font-mono text-white"
              />
            </div>
          </div>

          <div className="flex items-center justify-between pt-2 border-t desk-hairline text-xs">
            <span className="text-slate-300">Conditional Reopening</span>
            <button
              type="button"
              onClick={() =>
                patchPolicy(
                  { reopenEnabled: !policy.reopenEnabled },
                  `Conditional reopening ${!policy.reopenEnabled ? 'enabled' : 'disabled'}`,
                )
              }
              className={`px-3 py-1.5 rounded border font-mono text-[11px] cursor-pointer ${
                policy.reopenEnabled
                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                  : 'border-slate-700 text-slate-400'
              }`}
            >
              {policy.reopenEnabled ? 'ENABLED' : 'OFF'}
            </button>
          </div>
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-300">Auto TP / SL Protection</span>
            <button
              type="button"
              onClick={() =>
                patchPolicy(
                  { autoTpSlEnabled: !policy.autoTpSlEnabled },
                  `Auto TP/SL ${!policy.autoTpSlEnabled ? 'enabled' : 'disabled'}`,
                )
              }
              className={`px-3 py-1.5 rounded border font-mono text-[11px] cursor-pointer ${
                policy.autoTpSlEnabled
                  ? 'border-cyan-500/40 bg-cyan-500/15 text-cyan-300'
                  : 'border-slate-700 text-slate-400'
              }`}
            >
              {policy.autoTpSlEnabled ? 'ENABLED' : 'OFF'}
            </button>
          </div>
        </div>

        {/* 9 Strategies Matrix */}
        <div className="desk-panel rounded-lg p-4 lg:col-span-7">
          <div className="flex items-center justify-between border-b desk-hairline pb-2 mb-2">
            <h3 className="text-xs font-semibold text-slate-200">
              Independent Strategy Matrix (9 Modules)
            </h3>
            <span className="text-[10px] font-mono text-slate-500">Conflict-free deduplication</span>
          </div>
          <div className="divide-y divide-slate-800/60">
            {state.strategies.map((s) => (
              <div
                key={s.id}
                className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[10px] text-cyan-300">{s.shortCode}</span>
                    <span className="text-xs font-semibold text-slate-100">{s.name}</span>
                    <span className="text-[10px] font-mono text-slate-500">v{s.version}</span>
                  </div>
                  <p className="text-[11px] text-slate-400 mt-0.5">{s.entryRule}</p>
                  <div className="text-[10px] font-mono text-slate-500 mt-0.5">
                    SL {s.stopLossPct}% · TP {s.takeProfitPct}% · Min R:R {s.minRiskReward} · Regime {s.regimeFilter}
                  </div>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <span
                    className={`font-mono text-xs tabular-nums ${
                      s.realizedPnlUsd >= 0 ? 'text-emerald-400' : 'text-red-400'
                    }`}
                  >
                    {fmtSignedUsd(s.realizedPnlUsd, 0)}
                  </span>
                  <button
                    type="button"
                    onClick={() => toggleStrategy(s.id, !s.enabled)}
                    className={`h-9 px-3 rounded border text-[11px] font-mono cursor-pointer ${
                      s.enabled
                        ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                        : 'border-slate-700 bg-slate-900 text-slate-500'
                    }`}
                  >
                    {s.enabled ? 'ACTIVE' : 'PAUSED'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Persistent Background Worker Queue */}
      <div className="desk-panel rounded-lg p-3.5">
        <div className="flex items-center justify-between border-b desk-hairline pb-2 mb-2">
          <h3 className="text-xs font-semibold text-slate-200">Background Worker Jobs & Dead-Letter Queue</h3>
          <span className="text-[10px] font-mono text-slate-500">{state.jobs.length} recent jobs</span>
        </div>
        <div className="overflow-x-auto scroll-thin">
          <table className="w-full text-[11px] font-mono tabular-nums min-w-[540px]">
            <thead>
              <tr className="text-[10px] font-sans text-slate-500 border-b desk-hairline text-left">
                <th className="py-1.5 font-medium">Time</th>
                <th className="py-1.5 font-medium">Job</th>
                <th className="py-1.5 font-medium">Summary</th>
                <th className="py-1.5 font-medium text-right">Attempts</th>
                <th className="py-1.5 font-medium text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/50">
              {state.jobs.slice(0, 10).map((job) => (
                <tr key={job.id}>
                  <td className="py-1.5 pr-2 text-slate-500">{fmtTime(job.updatedAt)}</td>
                  <td className="py-1.5 pr-2 text-cyan-300">{job.type}</td>
                  <td className="py-1.5 pr-2 font-sans text-slate-300 truncate max-w-[260px]">
                    {job.payloadSummary}
                  </td>
                  <td className="py-1.5 pr-2 text-right text-slate-400">
                    {job.attempts}/{job.maxAttempts}
                  </td>
                  <td className="py-1.5 text-right">
                    {job.status === 'DEAD_LETTER' ? (
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            const res = await api.retryJob(job.id);
                            onStateUpdate(res.state);
                            onNotify(`Requeued ${job.type} job`, 'ok');
                          } catch (err) {
                            onNotify(err instanceof Error ? err.message : 'Retry failed', 'err');
                          }
                        }}
                        className="px-2 py-0.5 rounded border border-amber-500/40 bg-amber-500/10 text-amber-300 text-[10px] hover:bg-amber-500/20 cursor-pointer"
                      >
                        RETRY
                      </button>
                    ) : (
                      <span
                        className={
                          job.status === 'COMPLETED'
                            ? 'text-emerald-400'
                            : 'text-amber-300'
                        }
                      >
                        {job.status}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

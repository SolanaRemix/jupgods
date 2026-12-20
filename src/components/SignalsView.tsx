import { useState } from 'react';
import { BrainCircuit, RefreshCw } from 'lucide-react';
import type { TerminalState } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { fmtPrice, fmtRelative, fmtTime } from '../lib/format.ts';

interface SignalsViewProps {
  state: TerminalState;
  onStateUpdate: (s: TerminalState) => void;
  onNotify: (msg: string, tone: 'ok' | 'err') => void;
}

export function SignalsView({ state, onStateUpdate, onNotify }: SignalsViewProps) {
  const [filter, setFilter] = useState<'ALL' | 'EXECUTED' | 'APPROVED' | 'REJECTED'>('ALL');
  const [analyzing, setAnalyzing] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  const report = state.latestAiReport;
  const filteredSignals = state.signals.filter((s) =>
    filter === 'ALL' ? true : s.status === filter,
  );

  const runGemini = async () => {
    setAnalyzing(true);
    setAiError(null);
    try {
      const res = await api.analyzeAi();
      onStateUpdate(res.state);
      onNotify(`Gemini brief updated (${res.report.marketRegime})`, 'ok');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gemini market analysis failed.';
      setAiError(msg);
      onNotify(msg, 'err');
    } finally {
      setAnalyzing(false);
    }
  };

  return (
    <div className="space-y-3">
      {/* Gemini AI Market Intelligence Panel */}
      <div className="desk-panel-elevated rounded-lg p-4 border-violet-500/30">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b desk-hairline">
          <div className="flex items-center gap-2.5">
            <BrainCircuit className="h-5 w-5 text-violet-400 shrink-0" />
            <div>
              <h2 className="text-sm font-semibold text-white">Gemini Market Intelligence</h2>
              <p className="text-[11px] text-slate-400">
                Server-side structured analysis · Deterministically validated before entering risk gates
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={analyzing}
            onClick={runGemini}
            className="h-10 px-4 rounded-lg bg-violet-500/20 hover:bg-violet-500/30 border border-violet-400/40 text-violet-100 text-xs font-semibold flex items-center gap-2 whitespace-nowrap cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${analyzing ? 'animate-spin' : ''}`} />
            {analyzing ? 'Analyzing Live Feeds…' : 'Run AI Brief'}
          </button>
        </div>

        {aiError && (
          <div className="mt-3 rounded border border-red-500/40 bg-red-950/30 px-3 py-2 text-xs text-red-200">
            {aiError}
          </div>
        )}

        {report ? (
          <div className="mt-3 space-y-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-mono font-semibold text-violet-300">{report.marketRegime}</span>
              <span className="text-slate-600">·</span>
              <span className="font-mono text-slate-400">{report.model}</span>
              <span className="text-slate-600">·</span>
              <span className="text-slate-400">{fmtRelative(report.generatedAt)}</span>
            </div>
            <p className="text-xs text-slate-200 leading-relaxed max-w-4xl">{report.summary}</p>
            <p className="text-[11px] text-slate-400">
              Solana network: {report.solanaNetworkAssessment}
            </p>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 pt-1">
              {report.recommendations.map((rec) => (
                <div
                  key={rec.symbol}
                  className="rounded-md bg-slate-950/75 border border-slate-800/90 p-3 space-y-1.5"
                >
                  <div className="flex items-center justify-between text-xs font-mono">
                    <span className="text-white font-semibold">{rec.symbol}</span>
                    <span
                      className={
                        rec.bias === 'LONG'
                          ? 'text-emerald-400'
                          : rec.bias === 'SHORT'
                            ? 'text-red-400'
                            : 'text-slate-400'
                      }
                    >
                      {rec.bias} {Math.round(rec.confidence * 100)}%
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-300">{rec.catalyst}</div>
                  <div className="text-[10px] font-mono text-slate-500">
                    Entry: {rec.entryZone} · Inv: {rec.invalidation} · Max {rec.suggestedLeverage}x
                  </div>
                  <div
                    className={`text-[10px] font-mono ${
                      rec.validatedByDeterministicGate ? 'text-emerald-400' : 'text-amber-300'
                    }`}
                  >
                    {rec.validationNote}
                  </div>
                </div>
              ))}
            </div>

            {report.riskWarnings.length > 0 && (
              <div className="text-[11px] text-amber-200/90 space-y-0.5 pt-1 border-t desk-hairline">
                {report.riskWarnings.map((w, i) => (
                  <div key={i}>• {w}</div>
                ))}
              </div>
            )}
          </div>
        ) : (
          <p className="text-xs text-slate-400 py-5">
            No Gemini brief generated yet. Click <span className="text-slate-200 font-medium">Run AI Brief</span> to analyze live SOL-PERP, BTC-PERP, and ETH-PERP snapshots. AI outputs are strictly advisory until approved by the deterministic risk gate.
          </p>
        )}
      </div>

      {/* Deterministic Signal Evaluations Log */}
      <div className="desk-panel rounded-lg p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b desk-hairline">
          <h3 className="text-xs font-semibold text-slate-200">
            Signal Evaluations ({filteredSignals.length})
          </h3>
          <div className="flex items-center gap-1 bg-slate-950 p-0.5 rounded border border-slate-800">
            {(['ALL', 'EXECUTED', 'APPROVED', 'REJECTED'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setFilter(tab)}
                className={`px-2.5 py-1 rounded text-[10px] font-mono cursor-pointer ${
                  filter === tab ? 'bg-slate-800 text-cyan-200' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>
        </div>

        {filteredSignals.length === 0 ? (
          <p className="text-xs text-slate-500 py-8 text-center">
            No signals match this filter yet.
          </p>
        ) : (
          <div className="overflow-x-auto scroll-thin mt-1">
            <table className="w-full text-[11px] font-mono tabular-nums min-w-[720px]">
              <thead>
                <tr className="text-[10px] font-sans text-slate-500 border-b desk-hairline text-left">
                  <th className="py-2 font-medium">Time</th>
                  <th className="py-2 font-medium">Market</th>
                  <th className="py-2 font-medium">Strategy</th>
                  <th className="py-2 font-medium">Bias</th>
                  <th className="py-2 font-medium text-right">Entry</th>
                  <th className="py-2 font-medium text-right">Target / Stop</th>
                  <th className="py-2 font-medium text-right">R:R</th>
                  <th className="py-2 font-medium text-right">Status</th>
                  <th className="py-2 font-medium pl-3">Rationale / Gate Note</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/50">
                {filteredSignals.map((sig) => (
                  <tr key={sig.id} className="hover:bg-slate-800/20">
                    <td className="py-2 pr-2 text-slate-500">{fmtTime(sig.timestamp)}</td>
                    <td className="py-2 pr-2 text-slate-100">{sig.symbol}</td>
                    <td className="py-2 pr-2 font-sans text-slate-300">{sig.strategyName}</td>
                    <td
                      className={`py-2 pr-2 font-semibold ${
                        sig.direction === 'LONG' ? 'text-emerald-400' : 'text-red-400'
                      }`}
                    >
                      {sig.direction}
                    </td>
                    <td className="py-2 pr-2 text-right text-slate-200">{fmtPrice(sig.entryPrice)}</td>
                    <td className="py-2 pr-2 text-right text-slate-400">
                      {fmtPrice(sig.targetPrice)} / {fmtPrice(sig.stopPrice)}
                    </td>
                    <td className="py-2 pr-2 text-right text-slate-200">{sig.riskReward.toFixed(2)}</td>
                    <td
                      className={`py-2 text-right ${
                        sig.status === 'EXECUTED'
                          ? 'text-emerald-400'
                          : sig.status === 'APPROVED'
                            ? 'text-sky-300'
                            : 'text-amber-400'
                      }`}
                    >
                      {sig.status}
                    </td>
                    <td className="py-2 pl-3 font-sans text-slate-400 max-w-[260px] truncate">
                      {sig.rejectionReason ?? sig.rationale}
                    </td>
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

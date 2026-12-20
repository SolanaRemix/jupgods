import { useState } from 'react';
import { Check, Receipt, ShieldCheck } from 'lucide-react';
import type { BillingPlan, TerminalState } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { fmtTime, fmtUsd } from '../lib/format.ts';

interface BillingViewProps {
  state: TerminalState;
  onStateUpdate: (s: TerminalState) => void;
  onNotify: (msg: string, tone: 'ok' | 'err') => void;
}

export function BillingView({ state, onStateUpdate, onNotify }: BillingViewProps) {
  const { billing } = state;
  const [period, setPeriod] = useState<'MONTHLY' | 'ANNUAL'>('MONTHLY');
  const [quotingPlan, setQuotingPlan] = useState<BillingPlan['id'] | null>(null);
  const [txSig, setTxSig] = useState('');
  const [selectedQuoteId, setSelectedQuoteId] = useState<string>('');
  const [verifying, setVerifying] = useState(false);

  const handleQuote = async (planId: BillingPlan['id']) => {
    setQuotingPlan(planId);
    try {
      const res = await api.createBillingQuote(planId, period);
      onStateUpdate(res.state);
      setSelectedQuoteId(res.quote.id);
      onNotify(`Quoted ${res.quote.solAmount} SOL (${res.quote.paymentReference})`, 'ok');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to generate SOL quote', 'err');
    } finally {
      setQuotingPlan(null);
    }
  };

  const handleVerifyPayment = async () => {
    if (!selectedQuoteId || txSig.trim().length < 64) {
      onNotify('Select an active quote and paste a confirmed Solana transaction signature.', 'err');
      return;
    }
    setVerifying(true);
    try {
      const res = await api.verifyBillingPayment(selectedQuoteId, txSig.trim());
      onStateUpdate(res.state);
      setTxSig('');
      onNotify(
        res.entry.status === 'CONFIRMED'
          ? 'Payment verified on Solana Mainnet!'
          : `Payment rejected: ${res.entry.note}`,
        res.entry.status === 'CONFIRMED' ? 'ok' : 'err',
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Verification failed', 'err');
    } finally {
      setVerifying(false);
    }
  };

  return (
    <div className="space-y-3">
      {/* Header & Strict 4-Way Fee Separation */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
        <div className="desk-panel rounded-lg p-4 lg:col-span-7 space-y-2">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div>
              <h1 className="text-sm font-semibold text-white">SOL Platform Billing</h1>
              <p className="text-xs text-slate-400 mt-0.5">
                Platform fees are billed transparently in SOL using verified live spot rates. Fees are never deducted silently from trading collateral.
              </p>
            </div>
            <div className="flex items-center gap-1 rounded bg-slate-950 border border-slate-800 p-0.5">
              {(['MONTHLY', 'ANNUAL'] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPeriod(p)}
                  className={`h-7 px-2.5 rounded text-[10px] font-mono cursor-pointer ${
                    period === p ? 'bg-cyan-500/20 text-cyan-200' : 'text-slate-400'
                  }`}
                >
                  {p === 'ANNUAL' ? 'ANNUAL (-15%)' : 'MONTHLY'}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t desk-hairline text-xs font-mono tabular-nums">
            <div>
              <div className="text-[10px] font-sans text-slate-500">Active Plan</div>
              <div className="text-cyan-300 uppercase">{billing.activePlanId}</div>
            </div>
            <div>
              <div className="text-[10px] font-sans text-slate-500">Locked Rate</div>
              <div className="text-white">{fmtUsd(billing.activePlanLockedFeeUsd)}</div>
            </div>
            <div>
              <div className="text-[10px] font-sans text-slate-500">Confirmed Rev</div>
              <div className="text-emerald-400">{fmtUsd(billing.totalConfirmedRevenueUsd)}</div>
            </div>
            <div>
              <div className="text-[10px] font-sans text-slate-500">SOL Received</div>
              <div className="text-slate-200">{billing.totalConfirmedRevenueSol.toFixed(4)}</div>
            </div>
          </div>
        </div>

        <div className="desk-panel rounded-lg p-4 lg:col-span-5 space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-white border-b desk-hairline pb-2">
            <ShieldCheck className="h-4 w-4 text-emerald-400" />
            Separated Fee Accounting
          </div>
          <div className="space-y-1.5 text-[11px] font-mono tabular-nums">
            <div className="flex justify-between">
              <span className="font-sans text-slate-400">1. Jupiter Protocol Fees</span>
              <span className="text-slate-200">{fmtUsd(billing.feeBreakdown.jupiterProtocolFeesUsd)}</span>
            </div>
            <div className="flex justify-between">
              <span className="font-sans text-slate-400">2. Solana Network Fees</span>
              <span className="text-slate-200">{fmtUsd(billing.feeBreakdown.solanaNetworkFeesUsd)}</span>
            </div>
            <div className="flex justify-between">
              <span className="font-sans text-slate-400">3. Third-Party Provider Fees</span>
              <span className="text-slate-200">{fmtUsd(billing.feeBreakdown.thirdPartyProviderFeesUsd)}</span>
            </div>
            <div className="flex justify-between border-t desk-hairline pt-1.5">
              <span className="font-sans text-cyan-200 font-medium">4. JUPITER GODS Platform Fees</span>
              <span className="text-cyan-300 font-semibold">{fmtUsd(billing.feeBreakdown.jupiterGodsPlatformFeesUsd)}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Plans */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
        {billing.plans.map((plan) => {
          const isActive = billing.activePlanId === plan.id;
          return (
            <div
              key={plan.id}
              className={`desk-panel rounded-lg p-4 flex flex-col gap-3 ${
                isActive ? 'border-cyan-500/50' : ''
              }`}
            >
              <div className="flex items-start justify-between">
                <div>
                  <h2 className="text-sm font-semibold text-white">{plan.name}</h2>
                  <div className="text-lg font-mono tabular-nums text-white mt-0.5">
                    {fmtUsd(plan.monthlyUsd)}
                    <span className="text-[10px] font-sans text-slate-500"> / mo</span>
                  </div>
                </div>
                {isActive && (
                  <span className="text-[10px] font-mono text-cyan-300">ACTIVE</span>
                )}
              </div>

              <div className="text-[10px] font-mono text-slate-400 space-y-1 border-y desk-hairline py-2">
                <div className="flex justify-between">
                  <span>Platform Fee</span>
                  <span className="text-slate-200">{plan.platformTradingFeeBps} bps</span>
                </div>
                <div className="flex justify-between">
                  <span>Automation Fee</span>
                  <span className="text-slate-200">{fmtUsd(plan.automationFeeMonthlyUsd)}/mo</span>
                </div>
                <div className="flex justify-between">
                  <span>Monthly Fee Cap</span>
                  <span className="text-slate-200">{plan.feeCapMonthlyUsd > 0 ? fmtUsd(plan.feeCapMonthlyUsd) : 'None'}</span>
                </div>
                {plan.promoDiscountPct > 0 && (
                  <div className="flex justify-between text-emerald-400">
                    <span>Promo Discount</span>
                    <span>-{plan.promoDiscountPct}%</span>
                  </div>
                )}
              </div>

              <ul className="space-y-1.5 text-[11px] text-slate-300 flex-1">
                {plan.features.map((f) => (
                  <li key={f} className="flex items-start gap-1.5">
                    <Check className="h-3.5 w-3.5 text-emerald-400 shrink-0 mt-0.5" />
                    <span>{f}</span>
                  </li>
                ))}
              </ul>

              <button
                type="button"
                disabled={quotingPlan === plan.id || plan.monthlyUsd === 0}
                onClick={() => handleQuote(plan.id)}
                className="h-9 rounded bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-xs font-semibold text-cyan-200 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                {plan.monthlyUsd === 0
                  ? 'Free Baseline Plan'
                  : quotingPlan === plan.id
                    ? 'Fetching SOL Rate…'
                    : 'Generate SOL Quote'}
              </button>
            </div>
          );
        })}
      </div>

      {/* Pending Quote On-Chain Verification */}
      <div className="desk-panel rounded-lg p-4 space-y-3">
        <div className="flex items-center justify-between border-b desk-hairline pb-2">
          <h3 className="text-xs font-semibold text-white flex items-center gap-1.5">
            <Receipt className="h-4 w-4 text-cyan-300" />
            Verify On-Chain SOL Payment
          </h3>
          <span className="text-[10px] font-mono text-slate-500 truncate max-w-[260px]">
            Treasury: {billing.treasuryAddress}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-2">
          <select
            value={selectedQuoteId}
            onChange={(e) => setSelectedQuoteId(e.target.value)}
            className="md:col-span-5 h-10 px-2.5 rounded bg-slate-950 border border-slate-800 text-xs font-mono text-white"
          >
            <option value="">Select active SOL quote…</option>
            {billing.pendingQuotes.map((q) => (
              <option key={q.id} value={q.id}>
                {q.paymentReference} · {q.solAmount} SOL ({fmtUsd(q.netUsdFee)} @ ${q.solPriceUsd})
              </option>
            ))}
          </select>
          <input
            type="text"
            value={txSig}
            onChange={(e) => setTxSig(e.target.value)}
            placeholder="Paste confirmed Solana transaction signature…"
            className="md:col-span-5 h-10 px-3 rounded bg-slate-950 border border-slate-800 text-xs font-mono text-white"
          />
          <button
            type="button"
            disabled={verifying}
            onClick={handleVerifyPayment}
            className="md:col-span-2 h-10 px-3 rounded bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-semibold cursor-pointer disabled:opacity-50"
          >
            {verifying ? 'Verifying…' : 'Verify Tx'}
          </button>
        </div>

        {/* Ledger */}
        <div className="overflow-x-auto scroll-thin pt-2">
          <table className="w-full text-[11px] font-mono tabular-nums min-w-[640px]">
            <thead>
              <tr className="text-[10px] font-sans text-slate-500 border-b desk-hairline text-left">
                <th className="py-1.5">Time</th>
                <th className="py-1.5">Reference</th>
                <th className="py-1.5">Plan</th>
                <th className="py-1.5">USD</th>
                <th className="py-1.5">SOL Rate</th>
                <th className="py-1.5">SOL</th>
                <th className="py-1.5 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/50">
              {billing.ledger.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-4 text-center font-sans text-slate-500">
                    No billing transactions recorded yet.
                  </td>
                </tr>
              ) : (
                billing.ledger.map((row) => (
                  <tr key={row.id}>
                    <td className="py-1.5 text-slate-500">{fmtTime(row.createdAt)}</td>
                    <td className="py-1.5 text-slate-200">{row.reference}</td>
                    <td className="py-1.5 uppercase text-cyan-300">{row.planId}</td>
                    <td className="py-1.5 text-white">{fmtUsd(row.originalUsdFee)}</td>
                    <td className="py-1.5 text-slate-400">${row.solConversionRate}</td>
                    <td className="py-1.5 text-slate-200">{row.solAmount}</td>
                    <td
                      className={`py-1.5 text-right font-semibold ${
                        row.status === 'CONFIRMED'
                          ? 'text-emerald-400'
                          : row.status === 'REFUNDED'
                            ? 'text-amber-300'
                            : 'text-red-400'
                      }`}
                    >
                      {row.status}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

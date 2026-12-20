import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Search } from 'lucide-react';
import type {
  ConnectedUserWallet,
  MarketSymbol,
  PositionQuote,
  PositionSide,
  StrategyId,
  TerminalState,
} from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { fmtPrice, fmtUsd } from '../lib/format.ts';
import { MarketChart } from './MarketChart.tsx';

interface TradeViewProps {
  state: TerminalState;
  selectedMarket: MarketSymbol;
  onSelectMarket: (m: MarketSymbol) => void;
  connectedWallet: ConnectedUserWallet | null;
  onStateUpdate: (s: TerminalState) => void;
  onNotify: (msg: string, tone: 'ok' | 'err') => void;
}

export function TradeView({
  state,
  selectedMarket,
  onSelectMarket,
  connectedWallet,
  onStateUpdate,
  onNotify,
}: TradeViewProps) {
  const [side, setSide] = useState<PositionSide>('LONG');
  const [collateralUsd, setCollateralUsd] = useState('250');
  const [leverage, setLeverage] = useState(3);
  const [slippageBps, setSlippageBps] = useState(35);
  const [strategyId, setStrategyId] = useState<StrategyId>('trend_following');
  const [tpPrice, setTpPrice] = useState('');
  const [slPrice, setSlPrice] = useState('');
  const [quote, setQuote] = useState<PositionQuote | null>(null);
  const [proposal, setProposal] = useState<Record<string, unknown> | null>(null);
  const [loadingQuote, setLoadingQuote] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [txSig, setTxSig] = useState('');
  const [txCheck, setTxCheck] = useState<string | null>(null);

  const market = state.markets.find((m) => m.symbol === selectedMarket);
  const spec = state.marketSpecs.find((s) => s.symbol === selectedMarket);
  const openPositions = state.positions.filter((p) => p.status === 'OPEN');

  useEffect(() => {
    const col = Number(collateralUsd);
    if (!Number.isFinite(col) || col <= 0) return;
    const timer = setTimeout(async () => {
      setLoadingQuote(true);
      try {
        const res = await api.quote({
          symbol: selectedMarket,
          side,
          collateralUsd: col,
          leverage,
          slippageBps,
          ownerPublicKey: connectedWallet?.publicKey ?? state.automationWallet.publicKey ?? undefined,
          takeProfitPrice: tpPrice ? Number(tpPrice) : null,
          stopLossPrice: slPrice ? Number(slPrice) : null,
        });
        setQuote(res.quote);
        setProposal(res.proposal);
      } catch {
        setQuote(null);
      } finally {
        setLoadingQuote(false);
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [
    selectedMarket,
    side,
    collateralUsd,
    leverage,
    slippageBps,
    tpPrice,
    slPrice,
    connectedWallet?.publicKey,
    state.automationWallet.publicKey,
  ]);

  const handleOpenPaper = async () => {
    setSubmitting(true);
    try {
      const res = await api.openPosition({
        symbol: selectedMarket,
        side,
        collateralUsd: Number(collateralUsd),
        leverage,
        slippageBps,
        strategyId,
        takeProfitPrice: tpPrice ? Number(tpPrice) : null,
        stopLossPrice: slPrice ? Number(slPrice) : null,
        idempotencyKey: `manual-${selectedMarket}-${side}-${Date.now()}`,
      });
      onStateUpdate(res.state);
      onNotify(`Opened ${side} ${selectedMarket} ${leverage}x paper position`, 'ok');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Order rejected', 'err');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifySignature = async () => {
    if (!txSig.trim()) return;
    setTxCheck('Checking Solana Mainnet RPC…');
    try {
      const res = await api.verifyTx(txSig.trim());
      setTxCheck(
        res.confirmed
          ? `Confirmed at slot ${res.slot} (${res.confirmationStatus})`
          : `Unconfirmed: ${res.err ?? 'Signature not finalized'}`,
      );
    } catch (err) {
      setTxCheck(err instanceof Error ? err.message : 'Verification error');
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
      {/* Left: Chart + Market Specs + Tx Verifier */}
      <div className="lg:col-span-7 space-y-3">
        <div className="desk-panel rounded-lg p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b desk-hairline">
            <div className="flex items-center gap-1">
              {(['SOL-PERP', 'BTC-PERP', 'ETH-PERP'] as MarketSymbol[]).map((sym) => (
                <button
                  key={sym}
                  type="button"
                  onClick={() => onSelectMarket(sym)}
                  className={`px-3 py-1.5 rounded text-xs font-mono cursor-pointer ${
                    sym === selectedMarket
                      ? 'bg-slate-800 text-cyan-200'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {sym}
                </button>
              ))}
            </div>
            <div className="text-right">
              <div className="text-xl font-mono font-semibold text-white tabular-nums">
                {fmtPrice(market?.price)}
              </div>
              <div className="text-[10px] font-mono text-slate-400">
                Max {spec?.maxLeverage ?? 250}x · {spec?.poolName ?? 'JLP Pool'}
              </div>
            </div>
          </div>

          <div className="pt-3">
            <MarketChart market={market} positions={openPositions} height={310} />
          </div>

          {spec && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 mt-2 border-t desk-hairline text-[11px] font-mono tabular-nums">
              <div>
                <div className="text-[10px] font-sans text-slate-500">Long / Short Collateral</div>
                <div className="text-slate-200">
                  {spec.longCollateralAsset} / {spec.shortCollateralAsset}
                </div>
              </div>
              <div>
                <div className="text-[10px] font-sans text-slate-500">Open / Close Fee</div>
                <div className="text-slate-200">
                  {spec.openFeeBps} / {spec.closeFeeBps} bps
                </div>
              </div>
              <div>
                <div className="text-[10px] font-sans text-slate-500">Borrow Rate</div>
                <div className="text-slate-200">{spec.borrowRateHourlyBps} bps/hr</div>
              </div>
              <div>
                <div className="text-[10px] font-sans text-slate-500">TP/SL & Limits</div>
                <div className="text-emerald-400">Supported (JLP V2)</div>
              </div>
            </div>
          )}
        </div>

        {/* Proposal JSON Preview & On-Chain Signature Verification */}
        <div className="desk-panel rounded-lg p-3.5 space-y-3">
          <div className="flex items-center justify-between border-b desk-hairline pb-2">
            <h3 className="text-xs font-semibold text-slate-200">
              Jupiter Perps Transaction Proposal & Verification
            </h3>
            <span className="text-[10px] font-mono text-amber-300">Proposal ≠ Execution</span>
          </div>
          {proposal ? (
            <pre className="bg-slate-950/90 border border-slate-800/80 rounded p-2.5 text-[10px] font-mono text-slate-300 overflow-x-auto max-h-48 scroll-thin">
              {JSON.stringify(proposal, null, 2)}
            </pre>
          ) : (
            <p className="text-xs text-slate-500">
              Connect a wallet or create an isolated automation vault in Wallet to preview the derived Jupiter position PDA and proposal payload.
            </p>
          )}

          <div className="pt-2 border-t desk-hairline">
            <label className="text-[11px] text-slate-400 block mb-1.5">
              Verify real Solana Mainnet transaction signature
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={txSig}
                onChange={(e) => setTxSig(e.target.value)}
                placeholder="Paste base58 transaction signature…"
                className="flex-1 h-10 px-3 rounded-md bg-slate-950 border border-slate-800 text-xs font-mono text-slate-200 focus:outline-none focus:border-cyan-500/60"
              />
              <button
                type="button"
                onClick={handleVerifySignature}
                className="h-10 px-3 rounded-md bg-slate-800 hover:bg-slate-700 text-xs text-slate-100 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Search className="h-3.5 w-3.5" />
                Verify
              </button>
            </div>
            {txCheck && <p className="text-[11px] font-mono text-cyan-300 mt-1.5">{txCheck}</p>}
          </div>
        </div>
      </div>

      {/* Right: Order Ticket */}
      <div className="lg:col-span-5">
        <div className="desk-panel-elevated rounded-lg p-4 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white">Order Construction</h2>
            <span className="text-[10px] font-mono text-slate-400">
              Avail {fmtUsd(state.account.availableCollateralUsd)}
            </span>
          </div>

          {/* Side Segmented Toggle */}
          <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-slate-950 border border-slate-800">
            <button
              type="button"
              onClick={() => setSide('LONG')}
              className={`h-11 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                side === 'LONG'
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Long {selectedMarket.replace('-PERP', '')}
            </button>
            <button
              type="button"
              onClick={() => setSide('SHORT')}
              className={`h-11 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                side === 'SHORT'
                  ? 'bg-red-500/20 text-red-300 border border-red-500/40'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Short {selectedMarket.replace('-PERP', '')}
            </button>
          </div>

          {/* Collateral */}
          <div>
            <div className="flex justify-between text-[11px] text-slate-400 mb-1">
              <label htmlFor="collateral">Collateral (USD)</label>
              <button
                type="button"
                onClick={() => setCollateralUsd(String(Math.max(10, Math.floor(state.account.availableCollateralUsd * 0.25))))}
                className="text-cyan-400 hover:text-cyan-300 cursor-pointer font-mono"
              >
                25%
              </button>
            </div>
            <input
              id="collateral"
              type="number"
              min="10"
              value={collateralUsd}
              onChange={(e) => setCollateralUsd(e.target.value)}
              className="w-full h-11 px-3 rounded-md bg-slate-950 border border-slate-800 font-mono text-sm text-white focus:outline-none focus:border-cyan-500/60"
            />
          </div>

          {/* Leverage */}
          <div>
            <div className="flex justify-between text-[11px] text-slate-400 mb-1">
              <label htmlFor="leverage">Leverage (Max allowed: {state.riskProfile.maxLeverage}x)</label>
              <span className="font-mono text-white font-semibold">{leverage}x</span>
            </div>
            <input
              id="leverage"
              type="range"
              min={1}
              max={state.riskProfile.highRisk250xAuthorized ? 250 : Math.max(20, state.riskProfile.maxLeverage)}
              step={1}
              value={leverage}
              onChange={(e) => setLeverage(Number(e.target.value))}
              className="w-full accent-cyan-400 cursor-pointer"
            />
            <div className="flex justify-between gap-1 mt-1.5">
              {[2, 3, 5, 10, 20, 50, 100, 250].map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => setLeverage(lvl)}
                  className={`flex-1 py-1 text-[10px] font-mono rounded border cursor-pointer ${
                    leverage === lvl
                      ? 'border-cyan-400 text-cyan-200 bg-cyan-500/15'
                      : 'border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {lvl}x
                </button>
              ))}
            </div>
            {leverage > 20 && (
              <p className="text-[11px] text-amber-300 flex items-start gap-1.5 mt-2">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                <span>
                  Extreme leverage warning: liquidation distance narrows rapidly. Requires explicit 250x authorization in Settings.
                </span>
              </p>
            )}
          </div>

          {/* Strategy & Slippage */}
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="text-[11px] text-slate-400 block mb-1">Strategy Attribution</label>
              <select
                value={strategyId}
                onChange={(e) => setStrategyId(e.target.value as StrategyId)}
                className="w-full h-10 px-2.5 rounded-md bg-slate-950 border border-slate-800 text-xs text-slate-200"
              >
                {state.strategies.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-[11px] text-slate-400 block mb-1">Max Slippage (bps)</label>
              <input
                type="number"
                value={slippageBps}
                onChange={(e) => setSlippageBps(Number(e.target.value))}
                className="w-full h-10 px-2.5 rounded-md bg-slate-950 border border-slate-800 text-xs font-mono text-slate-200"
              />
            </div>
          </div>

          {/* TP / SL */}
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="text-[11px] text-slate-400 block mb-1">Take Profit ($)</label>
              <input
                type="number"
                placeholder="Optional"
                value={tpPrice}
                onChange={(e) => setTpPrice(e.target.value)}
                className="w-full h-10 px-2.5 rounded-md bg-slate-950 border border-slate-800 text-xs font-mono text-slate-200"
              />
            </div>
            <div>
              <label className="text-[11px] text-slate-400 block mb-1">Stop Loss ($)</label>
              <input
                type="number"
                placeholder="Optional"
                value={slPrice}
                onChange={(e) => setSlPrice(e.target.value)}
                className="w-full h-10 px-2.5 rounded-md bg-slate-950 border border-slate-800 text-xs font-mono text-slate-200"
              />
            </div>
          </div>

          {/* Quote Summary */}
          <div className="border-t desk-hairline pt-3 space-y-1.5 text-xs font-mono tabular-nums">
            <div className="flex justify-between">
              <span className="font-sans text-slate-400">Notional Size</span>
              <span className="text-white">{quote ? fmtUsd(quote.sizeUsd) : '—'}</span>
            </div>
            <div className="flex justify-between">
              <span className="font-sans text-slate-400">Est. Execution Price</span>
              <span className="text-slate-200">{quote ? fmtPrice(quote.estimatedExecPrice) : '—'}</span>
            </div>
            <div className="flex justify-between">
              <span className="font-sans text-slate-400">Est. Liquidation Price</span>
              <span className="text-red-400">
                {quote ? `${fmtPrice(quote.liquidationPrice)} (${quote.liquidationDistancePct}%)` : '—'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="font-sans text-slate-400">Open Fee / 24h Borrow</span>
              <span className="text-slate-300">
                {quote ? `${fmtUsd(quote.openFeeUsd)} / ${fmtUsd(quote.borrowCost24hUsd)}` : '—'}
              </span>
            </div>
          </div>

          {quote && !quote.eligible && (
            <div className="rounded border border-amber-500/40 bg-amber-950/30 p-2.5 text-[11px] text-amber-200 space-y-1">
              {quote.rejectionReasons.map((r, i) => (
                <div key={i}>• {r}</div>
              ))}
            </div>
          )}

          <button
            type="button"
            disabled={submitting || loadingQuote || !quote?.eligible}
            onClick={handleOpenPaper}
            className="w-full h-12 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-semibold text-sm transition-colors cursor-pointer"
          >
            {submitting
              ? 'Evaluating Risk Gate…'
              : `Open Paper ${side} ${selectedMarket.replace('-PERP', '')}`}
          </button>

          <p className="text-[10px] text-slate-500 flex items-center gap-1.5">
            <CheckCircle2 className="h-3 w-3 text-emerald-500 shrink-0" />
            Enforced server-side by the 12-gate Risk Engine. Live mainnet broadcast requires KMS signer provisioning.
          </p>
        </div>
      </div>
    </div>
  );
}

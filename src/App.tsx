import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  BarChart3,
  CandlestickChart,
  Cpu,
  Home,
  Menu,
  OctagonX,
  Plug,
  Receipt,
  Settings,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import type {
  ConnectedUserWallet,
  MarketSymbol,
  StrategyId,
  TerminalState,
} from '../shared/types.ts';
import { AdminView } from './components/AdminView.tsx';
import { AnalyticsView } from './components/AnalyticsView.tsx';
import { AutopilotView } from './components/AutopilotView.tsx';
import { BillingView } from './components/BillingView.tsx';
import { HomeDesk } from './components/HomeDesk.tsx';
import { ProvidersView } from './components/ProvidersView.tsx';
import { SettingsView } from './components/SettingsView.tsx';
import { SignalsView } from './components/SignalsView.tsx';
import { TradeView } from './components/TradeView.tsx';
import { WalletView } from './components/WalletView.tsx';
import { api } from './lib/api.ts';
import { fmtPct, fmtPrice, shortAddr } from './lib/format.ts';

type NavTab = 'HOME' | 'TRADE' | 'AUTOPILOT' | 'SIGNALS' | 'ANALYTICS' | 'PROVIDERS' | 'BILLING' | 'WALLET' | 'ADMIN' | 'SETTINGS';

const NAV_ITEMS: Array<{ id: NavTab; label: string; icon: typeof Home; mobile?: boolean }> = [
  { id: 'HOME', label: 'Home', icon: Home, mobile: true },
  { id: 'TRADE', label: 'Trade', icon: CandlestickChart, mobile: true },
  { id: 'AUTOPILOT', label: 'Auto', icon: Cpu, mobile: true },
  { id: 'SIGNALS', label: 'Signals', icon: Activity, mobile: true },
  { id: 'ANALYTICS', label: 'Analytics', icon: BarChart3 },
  { id: 'PROVIDERS', label: 'Providers', icon: Plug },
  { id: 'BILLING', label: 'Billing', icon: Receipt },
  { id: 'WALLET', label: 'Wallet', icon: Wallet, mobile: true },
  { id: 'ADMIN', label: 'Admin', icon: ShieldCheck },
  { id: 'SETTINGS', label: 'Settings', icon: Settings, mobile: true },
];

export default function App() {
  const [state, setState] = useState<TerminalState | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<NavTab>('HOME');
  const [selectedMarket, setSelectedMarket] = useState<MarketSymbol>('SOL-PERP');
  const [connectedWallet, setConnectedWallet] = useState<ConnectedUserWallet | null>(null);
  const [scanning, setScanning] = useState(false);
  const [toast, setToast] = useState<{ msg: string; tone: 'ok' | 'err' } | null>(null);
  const [emergencyModal, setEmergencyModal] = useState(false);
  const [emergencyReason, setEmergencyReason] = useState('Operator initiated manual shutdown');
  const [sseConnected, setSseConnected] = useState(false);
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);

  const notify = useCallback((msg: string, tone: 'ok' | 'err') => {
    setToast({ msg, tone });
    setTimeout(() => {
      setToast((prev) => (prev?.msg === msg ? null : prev));
    }, 4000);
  }, []);

  useEffect(() => {
    let active = true;
    api
      .getState()
      .then((data) => {
        if (active) setState(data);
      })
      .catch((err) => {
        if (active) setLoadError(err instanceof Error ? err.message : 'Unable to reach server.');
      });

    const es = new EventSource('/api/stream');
    es.onopen = () => setSseConnected(true);
    es.onmessage = (event) => {
      try {
        const parsed = JSON.parse(event.data) as TerminalState;
        if (active) setState(parsed);
      } catch {
        // ignore malformed chunk
      }
    };
    es.onerror = () => setSseConnected(false);

    return () => {
      active = false;
      es.close();
    };
  }, []);

  const handleToggleStrategy = async (id: StrategyId, enabled: boolean) => {
    try {
      const next = await api.updateStrategy(id, { enabled });
      setState(next);
      notify(`Strategy ${enabled ? 'enabled' : 'paused'}`, 'ok');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Toggle failed', 'err');
    }
  };

  const handleClosePosition = async (id: string) => {
    try {
      const res = await api.closePosition(id);
      setState(res.state);
      notify(`Closed ${res.position.symbol} position`, 'ok');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Close failed', 'err');
    }
  };

  const handleScanNow = async () => {
    setScanning(true);
    try {
      const next = await api.scanNow();
      setState(next);
      notify('Live market scan completed', 'ok');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Scan failed', 'err');
    } finally {
      setScanning(false);
    }
  };

  const confirmEmergencyStop = async () => {
    try {
      const next = await api.emergencyStop(emergencyReason);
      setState(next);
      setEmergencyModal(false);
      notify('Emergency shutdown activated. All new entries blocked.', 'err');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Shutdown failed', 'err');
    }
  };

  if (loadError) {
    return (
      <div className="min-h-screen bg-[#06080c] text-slate-100 flex items-center justify-center p-6">
        <div className="desk-panel rounded-lg p-6 max-w-md w-full space-y-3 text-center">
          <h1 className="text-lg font-semibold text-white">JUPITER GODS</h1>
          <p className="text-xs text-red-300">{loadError}</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="h-10 px-4 rounded bg-cyan-500 text-slate-950 text-xs font-semibold cursor-pointer"
          >
            Retry Connection
          </button>
        </div>
      </div>
    );
  }

  if (!state) {
    return (
      <div className="min-h-screen bg-[#06080c] text-slate-100 flex items-center justify-center p-6">
        <div className="space-y-3 text-center">
          <div className="text-base font-semibold tracking-wider text-white">JUPITER GODS</div>
          <p className="text-xs font-mono text-slate-400">Connecting to live market & RPC engine…</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#06080c] text-slate-100 flex flex-col">
      {/* Compact Sticky Header (<= 56px) */}
      <header className="sticky top-0 z-30 h-14 bg-[#080b11]/95 backdrop-blur-md border-b desk-hairline px-3 md:px-4 flex items-center justify-between gap-4">
        {/* Zone 1: Single-line Brand Wordmark */}
        <button
          type="button"
          onClick={() => setActiveTab('HOME')}
          className="text-sm md:text-base font-bold tracking-[0.12em] text-white whitespace-nowrap shrink-0 cursor-pointer"
        >
          JUPITER GODS
        </button>

        {/* Zone 2: Live Compact Market Ticker (desktop) */}
        <nav className="hidden lg:flex items-center gap-6 text-xs font-mono tabular-nums">
          {state.markets.map((m) => (
            <button
              key={m.symbol}
              type="button"
              onClick={() => {
                setSelectedMarket(m.symbol);
                setActiveTab('TRADE');
              }}
              className="flex items-center gap-1.5 text-slate-300 hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span className="text-slate-500">{m.symbol.replace('-PERP', '')}</span>
              <span>{fmtPrice(m.price)}</span>
              <span className={m.change24hPct >= 0 ? 'text-emerald-400' : 'text-red-400'}>
                {fmtPct(m.change24hPct, true, 1)}
              </span>
            </button>
          ))}
        </nav>

        {/* Zone 3: Single Primary Action Cluster */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('WALLET')}
            className="h-9 px-3 rounded-md border border-slate-700/80 bg-slate-900/90 hover:bg-slate-800 text-[11px] font-mono text-slate-200 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {connectedWallet ? shortAddr(connectedWallet.publicKey) : 'Wallet'}
          </button>
          <button
            type="button"
            onClick={() => setEmergencyModal(true)}
            className={`h-9 px-2.5 md:px-3 rounded-md text-[11px] font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
              state.policy.emergencyStopActive
                ? 'bg-red-600 text-white'
                : 'border border-red-500/40 bg-red-500/10 hover:bg-red-500/20 text-red-200'
            }`}
          >
            <OctagonX className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Stop</span>
          </button>
        </div>
      </header>

      {/* Main Body: Desktop Sidebar Rail + Content */}
      <div className="flex-1 flex min-h-0">
        <aside className="hidden md:flex flex-col w-48 shrink-0 border-r desk-hairline bg-[#080b11]/70 p-2.5 gap-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`h-10 px-3 rounded-md flex items-center gap-2.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  active
                    ? 'bg-cyan-500/12 text-cyan-200 border border-cyan-500/30'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/40 border border-transparent'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                {item.label}
              </button>
            );
          })}

          <div className="mt-auto pt-3 border-t desk-hairline px-2 space-y-1 text-[10px] font-mono text-slate-500">
            <div className="flex justify-between">
              <span>Stream</span>
              <span className={sseConnected ? 'text-emerald-400' : 'text-amber-400'}>
                {sseConnected ? 'LIVE' : 'POLL'}
              </span>
            </div>
            <div className="flex justify-between">
              <span>RPC</span>
              <span className="text-slate-300">
                {state.rpcLatencyMs !== null ? `${state.rpcLatencyMs}ms` : '—'}
              </span>
            </div>
            <div className="flex justify-between">
              <span>Engine</span>
              <span
                className={
                  state.policy.status === 'RUNNING'
                    ? 'text-emerald-400'
                    : state.policy.status === 'EMERGENCY_STOP'
                      ? 'text-red-400'
                      : 'text-amber-300'
                }
              >
                {state.policy.status === 'EMERGENCY_STOP' ? 'HALT' : state.policy.status}
              </span>
            </div>
          </div>
        </aside>

        <main className="flex-1 min-w-0 p-3 md:p-4 pb-20 md:pb-6 max-w-[1600px] mx-auto w-full">
          {activeTab === 'HOME' && (
            <HomeDesk
              state={state}
              selectedMarket={selectedMarket}
              onSelectMarket={setSelectedMarket}
              onToggleStrategy={handleToggleStrategy}
              onClosePosition={handleClosePosition}
              onScanNow={handleScanNow}
              onNavigate={(tab) => setActiveTab(tab as NavTab)}
              scanning={scanning}
            />
          )}
          {activeTab === 'TRADE' && (
            <TradeView
              state={state}
              selectedMarket={selectedMarket}
              onSelectMarket={setSelectedMarket}
              connectedWallet={connectedWallet}
              onStateUpdate={setState}
              onNotify={notify}
            />
          )}
          {activeTab === 'AUTOPILOT' && (
            <AutopilotView
              state={state}
              onStateUpdate={setState}
              onTriggerEmergency={() => setEmergencyModal(true)}
              onNotify={notify}
            />
          )}
          {activeTab === 'SIGNALS' && (
            <SignalsView state={state} onStateUpdate={setState} onNotify={notify} />
          )}
          {activeTab === 'ANALYTICS' && (
            <AnalyticsView state={state} onStateUpdate={setState} onNotify={notify} />
          )}
          {activeTab === 'PROVIDERS' && (
            <ProvidersView state={state} onStateUpdate={setState} onNotify={notify} />
          )}
          {activeTab === 'BILLING' && (
            <BillingView state={state} onStateUpdate={setState} onNotify={notify} />
          )}
          {activeTab === 'WALLET' && (
            <WalletView
              state={state}
              connectedWallet={connectedWallet}
              onWalletChange={setConnectedWallet}
              onStateUpdate={setState}
              onNotify={notify}
            />
          )}
          {activeTab === 'ADMIN' && (
            <AdminView
              state={state}
              onStateUpdate={setState}
              onTriggerEmergency={() => setEmergencyModal(true)}
              onNotify={notify}
            />
          )}
          {activeTab === 'SETTINGS' && (
            <SettingsView state={state} onStateUpdate={setState} onNotify={notify} />
          )}
        </main>
      </div>

      {/* Mobile Bottom Thumb Navigation (<= 60px, >= 44px touch targets) */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#080b11]/95 backdrop-blur-md border-t desk-hairline grid grid-cols-6 pb-safe"
      >
        {NAV_ITEMS.filter((i) => i.mobile && i.id !== 'SETTINGS').map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setActiveTab(item.id);
                setMobileMoreOpen(false);
              }}
              className={`min-h-[52px] flex flex-col items-center justify-center gap-0.5 text-[9px] font-medium cursor-pointer ${
                active ? 'text-cyan-300' : 'text-slate-500'
              }`}
            >
              <Icon className="h-4 w-4" />
              <span className="truncate max-w-full px-0.5">{item.label}</span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setMobileMoreOpen((v) => !v)}
          className={`min-h-[52px] flex flex-col items-center justify-center gap-0.5 text-[9px] font-medium cursor-pointer ${
            mobileMoreOpen || !NAV_ITEMS.find((i) => i.id === activeTab)?.mobile || activeTab === 'SETTINGS'
              ? 'text-cyan-300'
              : 'text-slate-500'
          }`}
        >
          <Menu className="h-4 w-4" />
          <span>More</span>
        </button>
      </nav>

      {/* Mobile Overflow Sheet */}
      {mobileMoreOpen && (
        <div
          className="md:hidden fixed inset-0 z-40 bg-black/70 backdrop-blur-sm flex items-end"
          onClick={() => setMobileMoreOpen(false)}
        >
          <div
            className="w-full bg-[#0a0e16] border-t desk-hairline rounded-t-xl p-4 pb-20 grid grid-cols-2 gap-2"
            onClick={(e) => e.stopPropagation()}
          >
            {NAV_ITEMS.filter((i) => !i.mobile || i.id === 'SETTINGS').map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(item.id);
                    setMobileMoreOpen(false);
                  }}
                  className={`h-11 px-3 rounded-lg border flex items-center gap-2 text-xs font-medium cursor-pointer ${
                    active
                      ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-200'
                      : 'bg-slate-900/80 border-slate-800 text-slate-200'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Emergency Stop Confirmation Modal */}
      {emergencyModal && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="em-title"
        >
          <div className="desk-panel rounded-lg border-red-500/40 max-w-md w-full p-5 space-y-4">
            <h2 id="em-title" className="text-base font-semibold text-white">
              Trigger Emergency Shutdown
            </h2>
            <p className="text-xs text-slate-300 leading-relaxed">
              This immediately halts all autonomous strategy openings and conditional reopens. Existing open positions can still be closed manually or by risk guards.
            </p>
            <div>
              <label className="text-[11px] text-slate-400 block mb-1">Audit Reason</label>
              <input
                type="text"
                value={emergencyReason}
                onChange={(e) => setEmergencyReason(e.target.value)}
                className="w-full h-10 px-3 rounded bg-slate-950 border border-slate-800 text-xs text-white"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEmergencyModal(false)}
                className="h-10 px-4 rounded border border-slate-700 text-xs text-slate-200 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmEmergencyStop}
                className="h-10 px-4 rounded bg-red-600 hover:bg-red-500 text-xs font-semibold text-white cursor-pointer"
              >
                Confirm Shutdown
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          className={`fixed bottom-20 md:bottom-5 right-4 z-50 px-4 py-2.5 rounded-lg border text-xs font-medium shadow-xl max-w-sm ${
            toast.tone === 'ok'
              ? 'bg-[#0b131e] border-emerald-500/50 text-emerald-200'
              : 'bg-[#1a0d10] border-red-500/50 text-red-200'
          }`}
        >
          {toast.msg}
        </div>
      )}
    </div>
  );
}

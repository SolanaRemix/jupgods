import { useState } from 'react';
import { RefreshCw, ShieldCheck, ShieldOff, Wallet } from 'lucide-react';
import type { ConnectedUserWallet, TerminalState } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { fmtRelative, shortAddr } from '../lib/format.ts';
import { connectAndVerifyWallet, detectInstalledProviders } from '../lib/wallet.ts';

interface WalletViewProps {
  state: TerminalState;
  connectedWallet: ConnectedUserWallet | null;
  onWalletChange: (w: ConnectedUserWallet | null) => void;
  onStateUpdate: (s: TerminalState) => void;
  onNotify: (msg: string, tone: 'ok' | 'err') => void;
}

export function WalletView({
  state,
  connectedWallet,
  onWalletChange,
  onStateUpdate,
  onNotify,
}: WalletViewProps) {
  const [label, setLabel] = useState('Isolated Automation Vault');
  const [maxCol, setMaxCol] = useState(1000);
  const [maxLev, setMaxLev] = useState(10);
  const [connecting, setConnecting] = useState(false);
  const [lookupAddr, setLookupAddr] = useState('');
  const [lookupBal, setLookupBal] = useState<string | null>(null);
  const providers = detectInstalledProviders();
  const vault = state.automationWallet;

  const handleConnect = async (id: 'PHANTOM' | 'SOLFLARE' | 'BACKPACK') => {
    setConnecting(true);
    try {
      const w = await connectAndVerifyWallet(id);
      onWalletChange(w);
      onNotify(`Connected ${id}: ${shortAddr(w.publicKey)}`, 'ok');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Wallet connection failed', 'err');
    } finally {
      setConnecting(false);
    }
  };

  const handleCreateVault = async () => {
    try {
      const res = await api.createAutomationWallet({
        label,
        maxCollateralUsd: maxCol,
        maxLeverage: maxLev,
      });
      onStateUpdate(res.state);
      onNotify(`Created isolated automation vault ${shortAddr(res.automationWallet.publicKey)}`, 'ok');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to create vault', 'err');
    }
  };

  const handleRevokeVault = async () => {
    try {
      const next = await api.revokeAutomationWallet();
      onStateUpdate(next);
      onNotify('Automation wallet authorization revoked and key envelope purged.', 'ok');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Revocation failed', 'err');
    }
  };

  const handleRefreshVault = async () => {
    try {
      const res = await api.refreshAutomationWallet();
      onStateUpdate(res.state);
      onNotify(
        res.solBalance !== null
          ? `Mainnet balance: ${res.solBalance} SOL`
          : 'Could not fetch balance from RPC.',
        res.solBalance !== null ? 'ok' : 'err',
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Refresh failed', 'err');
    }
  };

  const handleLookupBalance = async () => {
    if (!lookupAddr.trim()) return;
    setLookupBal('Querying Solana Mainnet RPC…');
    try {
      const res = await api.getWalletBalance(lookupAddr.trim());
      setLookupBal(
        res.solBalance !== null
          ? `${res.solBalance.toFixed(6)} SOL (checked ${fmtRelative(res.checkedAt)})`
          : 'Unable to retrieve balance from RPC right now.',
      );
    } catch (err) {
      setLookupBal(err instanceof Error ? err.message : 'Lookup error');
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
      {/* User Non-Custodial Browser Wallet */}
      <div className="desk-panel rounded-lg p-4 lg:col-span-6 space-y-4">
        <div className="flex items-center justify-between border-b desk-hairline pb-2.5">
          <div className="flex items-center gap-2">
            <Wallet className="h-4 w-4 text-cyan-400" />
            <h2 className="text-sm font-semibold text-white">Connected User Wallet</h2>
          </div>
          {connectedWallet && (
            <button
              type="button"
              onClick={() => onWalletChange(null)}
              className="text-xs text-slate-400 hover:text-white cursor-pointer"
            >
              Disconnect
            </button>
          )}
        </div>

        {connectedWallet ? (
          <div className="space-y-2 text-xs font-mono">
            <div className="flex justify-between">
              <span className="font-sans text-slate-400">Public Key</span>
              <span className="text-white">{shortAddr(connectedWallet.publicKey, 8)}</span>
            </div>
            <div className="flex justify-between">
              <span className="font-sans text-slate-400">Provider</span>
              <span className="text-cyan-300">{connectedWallet.provider}</span>
            </div>
            <div className="flex justify-between">
              <span className="font-sans text-slate-400">Ed25519 Verification</span>
              <span className={connectedWallet.verified ? 'text-emerald-400' : 'text-amber-300'}>
                {connectedWallet.verified ? 'VERIFIED' : 'CONNECTED ONLY'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="font-sans text-slate-400">Mainnet SOL Balance</span>
              <span className="text-white">
                {connectedWallet.solBalance !== null ? `${connectedWallet.solBalance} SOL` : '—'}
              </span>
            </div>
          </div>
        ) : (
          <div className="space-y-2.5">
            <p className="text-xs text-slate-400">
              Connect a non-custodial Solana wallet to verify identity with Ed25519 message signing and inspect live Mainnet balances. Seed phrases are never requested.
            </p>
            <div className="grid grid-cols-3 gap-2">
              {providers.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  disabled={connecting}
                  onClick={() => handleConnect(p.id)}
                  className="h-11 rounded-md border border-slate-700 bg-slate-900 hover:bg-slate-800 text-xs font-medium text-slate-100 cursor-pointer disabled:opacity-50"
                >
                  {p.label}
                  {p.available ? '' : ' *'}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="pt-3 border-t desk-hairline space-y-2">
          <label className="text-[11px] text-slate-400 block">
            Inspect any Solana Mainnet address balance (read-only)
          </label>
          <div className="flex gap-2">
            <input
              type="text"
              value={lookupAddr}
              onChange={(e) => setLookupAddr(e.target.value)}
              placeholder="Base58 Solana public key…"
              className="flex-1 h-10 px-3 rounded bg-slate-950 border border-slate-800 font-mono text-xs text-white"
            />
            <button
              type="button"
              onClick={handleLookupBalance}
              className="h-10 px-3 rounded bg-slate-800 hover:bg-slate-700 text-xs text-slate-100 cursor-pointer"
            >
              Check
            </button>
          </div>
          {lookupBal && <p className="text-[11px] font-mono text-cyan-300">{lookupBal}</p>}
        </div>
      </div>

      {/* Option B: Isolated Autonomous Signing Vault */}
      <div className="desk-panel-elevated rounded-lg p-4 lg:col-span-6 space-y-4">
        <div className="flex items-center justify-between border-b desk-hairline pb-2.5">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-emerald-400" />
            <h2 className="text-sm font-semibold text-white">Autonomous Signing Architecture (Option B)</h2>
          </div>
          <span
            className={`text-[10px] font-mono font-semibold ${
              vault.kmsConfigured ? 'text-emerald-400' : 'text-amber-300'
            }`}
          >
            {vault.kmsConfigured ? 'KMS READY' : 'KMS UNSET'}
          </span>
        </div>

        <p className="text-xs text-slate-400 leading-relaxed">
          Browser wallets cannot sign unattended in the background. JUPITER GODS isolates background authority inside a separate, capped automation vault whose signing key is protected by server-side AES-256-GCM envelope encryption via <span className="font-mono text-slate-200">AUTOMATION_KMS_KEY</span> (or an external KMS/HSM in production). Plaintext private keys are never stored or sent to the browser.
        </p>

        {vault.publicKey && !vault.revoked ? (
          <div className="space-y-3 rounded-md bg-slate-950/80 border border-slate-800 p-3">
            <div className="text-[11px] font-mono space-y-1.5">
              <div className="flex justify-between gap-2">
                <span className="font-sans text-slate-400">Vault Address</span>
                <span className="text-cyan-300 break-all text-right">{vault.publicKey}</span>
              </div>
              <div className="flex justify-between">
                <span className="font-sans text-slate-400">Max Collateral / Leverage</span>
                <span className="text-white">
                  ${vault.maxCollateralUsd} · {vault.maxLeverage}x
                </span>
              </div>
              <div className="flex justify-between">
                <span className="font-sans text-slate-400">Live SOL Balance</span>
                <span className="text-white">
                  {vault.liveBalanceSol !== null ? `${vault.liveBalanceSol} SOL` : 'Not queried'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="font-sans text-slate-400">Live Broadcast Gate</span>
                <span className={vault.liveBroadcastAllowed ? 'text-emerald-400' : 'text-amber-300'}>
                  {vault.liveBroadcastAllowed ? 'ENABLED' : 'BLOCKED'}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="font-sans text-slate-400">Withdrawal Allowlist</span>
                <span className="text-slate-300 text-right">
                  {vault.withdrawalAllowlist.length > 0
                    ? `${vault.withdrawalAllowlist.length} verified address${vault.withdrawalAllowlist.length === 1 ? '' : 'es'}`
                    : 'None configured'}
                </span>
              </div>
            </div>
            {vault.liveBroadcastBlocker && (
              <p className="text-[11px] text-amber-200/90">{vault.liveBroadcastBlocker}</p>
            )}
            <div className="space-y-1.5">
              <label className="text-[10px] text-slate-400 block">
                Withdrawal Allowlist (comma-separated Solana public keys)
              </label>
              <input
                type="text"
                defaultValue={vault.withdrawalAllowlist.join(', ')}
                onBlur={async (e) => {
                  const list = e.target.value
                    .split(',')
                    .map((s) => s.trim())
                    .filter(Boolean);
                  try {
                    const res = await api.updateWithdrawalAllowlist(list);
                    onStateUpdate(res.state);
                    onNotify(`Saved ${res.withdrawalAllowlist.length} allowlisted address(es)`, 'ok');
                  } catch (err) {
                    onNotify(err instanceof Error ? err.message : 'Invalid address', 'err');
                  }
                }}
                placeholder="Paste verified Solana address(es), save on blur"
                className="w-full h-9 px-2.5 rounded bg-slate-950 border border-slate-800 text-[11px] font-mono text-white"
              />
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={handleRefreshVault}
                className="flex-1 h-10 rounded bg-slate-800 hover:bg-slate-700 text-xs text-slate-100 flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Refresh SOL
              </button>
              <button
                type="button"
                onClick={handleRevokeVault}
                className="flex-1 h-10 rounded border border-red-500/40 bg-red-500/10 hover:bg-red-500/20 text-xs text-red-200 flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <ShieldOff className="h-3.5 w-3.5" />
                Revoke & Purge
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
              <div>
                <label className="text-[10px] text-slate-400 block mb-1">Vault Label</label>
                <input
                  type="text"
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  className="w-full h-10 px-2.5 rounded bg-slate-950 border border-slate-800 text-white"
                />
              </div>
              <div>
                <label className="text-[10px] text-slate-400 block mb-1">Max Collateral ($)</label>
                <input
                  type="number"
                  value={maxCol}
                  onChange={(e) => setMaxCol(Number(e.target.value))}
                  className="w-full h-10 px-2.5 rounded bg-slate-950 border border-slate-800 font-mono text-white"
                />
              </div>
              <div>
                <label className="text-[10px] text-slate-400 block mb-1">Max Leverage (x)</label>
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={maxLev}
                  onChange={(e) => setMaxLev(Number(e.target.value))}
                  className="w-full h-10 px-2.5 rounded bg-slate-950 border border-slate-800 font-mono text-white"
                />
              </div>
            </div>
            <button
              type="button"
              onClick={handleCreateVault}
              className="w-full h-11 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-semibold cursor-pointer"
            >
              Generate Isolated Automation Wallet
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

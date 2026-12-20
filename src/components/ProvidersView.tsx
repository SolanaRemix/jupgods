import { useState } from 'react';
import { CheckCircle2, ExternalLink, KeyRound, PlugZap, RefreshCw, ShieldAlert } from 'lucide-react';
import type { ProviderPluginId, TerminalState } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { fmtTime } from '../lib/format.ts';

interface ProvidersViewProps {
  state: TerminalState;
  onStateUpdate: (s: TerminalState) => void;
  onNotify: (msg: string, tone: 'ok' | 'err') => void;
}

export function ProvidersView({ state, onStateUpdate, onNotify }: ProvidersViewProps) {
  const [testingId, setTestingId] = useState<ProviderPluginId | null>(null);
  const [keyDrafts, setKeyDrafts] = useState<Record<string, string>>({});
  const [savingId, setSavingId] = useState<ProviderPluginId | null>(null);

  const handleToggle = async (id: ProviderPluginId, enabled: boolean) => {
    try {
      const res = await api.toggleProviderPlugin(id, enabled);
      onStateUpdate(res.state);
      onNotify(`${res.plugin.name} ${enabled ? 'enabled' : 'disabled'}`, 'ok');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to toggle provider', 'err');
    }
  };

  const handleSaveKey = async (id: ProviderPluginId) => {
    const val = (keyDrafts[id] || '').trim();
    if (val.length < 6) {
      onNotify('Enter a valid API credential (min 6 characters).', 'err');
      return;
    }
    setSavingId(id);
    try {
      const res = await api.saveProviderCredential(id, val);
      onStateUpdate(res.state);
      setKeyDrafts((prev) => ({ ...prev, [id]: '' }));
      onNotify(`Encrypted credential stored for ${res.plugin.name}.`, 'ok');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Vault encryption failed', 'err');
    } finally {
      setSavingId(null);
    }
  };

  const handleTest = async (id: ProviderPluginId) => {
    setTestingId(id);
    try {
      const res = await api.testProviderPlugin(id);
      onStateUpdate(res.state);
      onNotify(
        `${res.plugin.name}: ${res.connected ? 'Connected' : 'Failed'} (${res.latencyMs}ms)`,
        res.connected ? 'ok' : 'err',
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Connection test failed', 'err');
    } finally {
      setTestingId(null);
    }
  };

  return (
    <div className="space-y-3">
      <div className="desk-panel rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h1 className="text-sm font-semibold text-white">Provider Marketplace & Credential Vault</h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Jupiter Perpetuals works as primary infrastructure without requiring unrelated third-party keys. Optional keys are AES-256-GCM encrypted server-side and never returned to the browser.
          </p>
        </div>
        <span className="text-[10px] font-mono text-emerald-400 whitespace-nowrap shrink-0">
          {state.providerPlugins.filter((p) => p.connected).length} / {state.providerPlugins.length} LIVE
        </span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        {state.providerPlugins.map((plugin) => (
          <div key={plugin.id} className="desk-panel rounded-lg p-4 flex flex-col gap-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-sm font-semibold text-white">{plugin.name}</h2>
                  <span className="text-[10px] font-mono text-slate-400">{plugin.category}</span>
                  {plugin.primaryInfrastructure && (
                    <span className="text-[10px] font-mono text-cyan-300">PRIMARY</span>
                  )}
                </div>
                <p className="text-xs text-slate-400 mt-1">{plugin.description}</p>
              </div>

              <button
                type="button"
                disabled={!plugin.adminAvailable}
                onClick={() => handleToggle(plugin.id, !plugin.enabled)}
                className={`h-8 px-3 rounded text-[11px] font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                  !plugin.adminAvailable
                    ? 'bg-slate-900 text-slate-600 border border-slate-800 cursor-not-allowed'
                    : plugin.enabled
                      ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/40'
                      : 'bg-slate-900 text-slate-300 border border-slate-700'
                }`}
              >
                {!plugin.adminAvailable ? 'Admin Off' : plugin.enabled ? 'Enabled' : 'Disabled'}
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2 text-[11px] font-mono tabular-nums border-y desk-hairline py-2">
              <div>
                <div className="text-[10px] font-sans text-slate-500">Status</div>
                <div
                  className={
                    plugin.connected
                      ? 'text-emerald-400 flex items-center gap-1'
                      : plugin.enabled
                        ? 'text-amber-300 flex items-center gap-1'
                        : 'text-slate-500'
                  }
                >
                  {plugin.connected ? (
                    <CheckCircle2 className="h-3 w-3" />
                  ) : plugin.enabled ? (
                    <ShieldAlert className="h-3 w-3" />
                  ) : null}
                  {plugin.connected ? 'CONNECTED' : plugin.enabled ? 'UNTESTED' : 'OFF'}
                </div>
              </div>
              <div>
                <div className="text-[10px] font-sans text-slate-500">Reliability</div>
                <div className="text-slate-200">{plugin.reliabilityScore}%</div>
              </div>
              <div>
                <div className="text-[10px] font-sans text-slate-500">Last Sync</div>
                <div className="text-slate-300">
                  {plugin.lastSuccessfulSyncAt ? fmtTime(plugin.lastSuccessfulSyncAt) : '—'}
                </div>
              </div>
            </div>

            <p className="text-[11px] font-mono text-slate-400 break-words">{plugin.statusMessage}</p>

            {plugin.requiresUserApiKey && (
              <div className="flex flex-col sm:flex-row gap-2">
                <div className="relative flex-1">
                  <KeyRound className="h-3.5 w-3.5 text-slate-500 absolute left-2.5 top-3" />
                  <input
                    type="password"
                    value={keyDrafts[plugin.id] || ''}
                    onChange={(e) =>
                      setKeyDrafts((prev) => ({ ...prev, [plugin.id]: e.target.value }))
                    }
                    placeholder={
                      plugin.credentialMasked
                        ? `Stored (${plugin.credentialMasked}) — enter to rotate`
                        : 'Paste your own API key (encrypted server-side)'
                    }
                    className="w-full h-9 pl-8 pr-3 rounded bg-slate-950 border border-slate-800 text-xs font-mono text-white"
                  />
                </div>
                <button
                  type="button"
                  disabled={savingId === plugin.id}
                  onClick={() => handleSaveKey(plugin.id)}
                  className="h-9 px-3 rounded border border-cyan-500/40 bg-cyan-500/10 hover:bg-cyan-500/20 text-xs font-semibold text-cyan-200 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {savingId === plugin.id ? 'Encrypting…' : 'Save Key'}
                </button>
              </div>
            )}

            <div className="flex items-center justify-between gap-2 pt-1 mt-auto">
              <div className="flex items-center gap-3 text-[11px]">
                <a
                  href={plugin.signupUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-slate-400 hover:text-white flex items-center gap-1"
                >
                  Register <ExternalLink className="h-3 w-3" />
                </a>
                <a
                  href={plugin.docsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-cyan-400 hover:text-cyan-200 flex items-center gap-1"
                >
                  API Docs <ExternalLink className="h-3 w-3" />
                </a>
              </div>
              <button
                type="button"
                disabled={testingId === plugin.id || !plugin.adminAvailable}
                onClick={() => handleTest(plugin.id)}
                className="h-8 px-3 rounded bg-slate-800 hover:bg-slate-700 text-xs text-slate-100 flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                {testingId === plugin.id ? (
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <PlugZap className="h-3.5 w-3.5 text-cyan-300" />
                )}
                Test Connection
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

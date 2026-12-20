import { useEffect, useState } from 'react';
import { Lock, OctagonX, ShieldCheck } from 'lucide-react';
import type { AdminOverview, BillingPlan, ProviderPluginId, TerminalState } from '../../shared/types.ts';
import { api } from '../lib/api.ts';

interface AdminViewProps {
  state: TerminalState;
  onStateUpdate: (s: TerminalState) => void;
  onTriggerEmergency: () => void;
  onNotify: (msg: string, tone: 'ok' | 'err') => void;
}

export function AdminView({ state, onStateUpdate, onTriggerEmergency, onNotify }: AdminViewProps) {
  const [adminToken, setAdminToken] = useState('');
  const [overview, setOverview] = useState<AdminOverview | null>(null);

  const loadOverview = async (token?: string) => {
    try {
      const data = await api.getAdminOverview(token);
      setOverview(data);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to load admin overview', 'err');
    }
  };

  useEffect(() => {
    void loadOverview();
  }, []);

  const toggleProviderAdmin = async (id: ProviderPluginId, available: boolean) => {
    try {
      const res = await api.adminSetProviderAvailability(id, available, adminToken);
      onStateUpdate(res.state);
      await loadOverview(adminToken);
      onNotify(`Provider ${res.plugin.name} set to ${available ? 'AVAILABLE' : 'DISABLED'}`, 'ok');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Admin auth required', 'err');
    }
  };

  const togglePlanActive = async (plan: BillingPlan) => {
    try {
      const res = await api.adminUpdatePlan(plan.id, { active: !plan.active }, adminToken);
      onStateUpdate(res.state);
      await loadOverview(adminToken);
      onNotify(`Plan ${res.plan.name} ${res.plan.active ? 'activated' : 'archived'}`, 'ok');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Admin auth required', 'err');
    }
  };

  return (
    <div className="space-y-3">
      <div className="desk-panel rounded-lg p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <h1 className="text-sm font-semibold text-white flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-cyan-300" />
            Protected Admin Control Center
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            {overview?.custodyNote ||
              'Admins cannot override individual user maximum trading capital, withdraw collateral, or access signing keys.'}
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <div className="relative">
            <Lock className="h-3.5 w-3.5 text-slate-500 absolute left-2.5 top-2.5" />
            <input
              type="password"
              value={adminToken}
              onChange={(e) => setAdminToken(e.target.value)}
              placeholder="Admin RBAC Token"
              className="h-9 pl-8 pr-3 rounded bg-slate-950 border border-slate-800 text-xs font-mono text-white w-48"
            />
          </div>
          <button
            type="button"
            onClick={() => loadOverview(adminToken)}
            className="h-9 px-3 rounded border border-cyan-500/40 bg-cyan-500/10 text-xs font-semibold text-cyan-200 cursor-pointer"
          >
            Authenticate
          </button>
          <button
            type="button"
            onClick={onTriggerEmergency}
            className="h-9 px-3 rounded bg-red-600/90 hover:bg-red-500 text-xs font-semibold text-white flex items-center gap-1 cursor-pointer"
          >
            <OctagonX className="h-3.5 w-3.5" />
            Kill Switch
          </button>
        </div>
      </div>

      {/* RBAC & Health Summary */}
      <div className="grid grid-cols-2 lg:grid-cols-6 gap-2 text-xs font-mono tabular-nums">
        <div className="desk-panel rounded-lg p-3">
          <div className="text-[10px] font-sans text-slate-500">RBAC Role</div>
          <div className={overview?.adminRole === 'SUPER_ADMIN' ? 'text-emerald-400' : 'text-amber-300'}>
            {overview?.adminRole || 'READ_ONLY'}
          </div>
        </div>
        <div className="desk-panel rounded-lg p-3">
          <div className="text-[10px] font-sans text-slate-500">RBAC Secret</div>
          <div className={overview?.rbacEnabled ? 'text-emerald-400' : 'text-red-400'}>
            {overview?.rbacEnabled ? 'CONFIGURED' : 'UNSET'}
          </div>
        </div>
        <div className="desk-panel rounded-lg p-3">
          <div className="text-[10px] font-sans text-slate-500">Audit Chain</div>
          <div className={overview?.auditChainValid ? 'text-emerald-400' : 'text-red-400'}>
            {overview?.auditChainValid ? 'VERIFIED' : 'INVALID'}
          </div>
        </div>
        <div className="desk-panel rounded-lg p-3">
          <div className="text-[10px] font-sans text-slate-500">Dead-Letter Jobs</div>
          <div className={overview && overview.deadLetterJobs > 0 ? 'text-amber-300' : 'text-white'}>
            {overview?.deadLetterJobs ?? 0}
          </div>
        </div>
        <div className="desk-panel rounded-lg p-3">
          <div className="text-[10px] font-sans text-slate-500">Confirmed Pay</div>
          <div className="text-emerald-400">{overview?.confirmedPayments ?? 0}</div>
        </div>
        <div className="desk-panel rounded-lg p-3">
          <div className="text-[10px] font-sans text-slate-500">Cap Override</div>
          <div className="text-slate-300">FORBIDDEN</div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        {/* Provider Registry Control */}
        <div className="desk-panel rounded-lg p-4 space-y-2">
          <h2 className="text-xs font-semibold text-white border-b desk-hairline pb-2">
            Provider Availability Registry
          </h2>
          <div className="divide-y divide-slate-800/50">
            {state.providerPlugins.map((p) => (
              <div key={p.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <div className="text-slate-200 font-medium truncate">{p.name}</div>
                  <div className="text-[10px] font-mono text-slate-500">
                    User enabled: {String(p.enabled)} · Connected: {String(p.connected)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => toggleProviderAdmin(p.id, !p.adminAvailable)}
                  className={`h-8 px-2.5 rounded text-[10px] font-mono cursor-pointer ${
                    p.adminAvailable
                      ? 'border border-emerald-500/40 text-emerald-300'
                      : 'border border-red-500/40 text-red-300'
                  }`}
                >
                  {p.adminAvailable ? 'AVAILABLE' : 'BLOCKED'}
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* Billing Plan Registry Control */}
        <div className="desk-panel rounded-lg p-4 space-y-2">
          <h2 className="text-xs font-semibold text-white border-b desk-hairline pb-2">
            Billing Plans & Fee Registry
          </h2>
          <div className="divide-y divide-slate-800/50">
            {state.billing.plans.map((plan) => (
              <div key={plan.id} className="py-2 flex items-center justify-between gap-2 text-xs font-mono tabular-nums">
                <div>
                  <div className="font-sans text-slate-200 font-medium">{plan.name}</div>
                  <div className="text-[10px] text-slate-500">
                    ${plan.monthlyUsd}/mo · {plan.platformTradingFeeBps} bps · -{plan.promoDiscountPct}% promo
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => togglePlanActive(plan)}
                  className={`h-8 px-2.5 rounded text-[10px] cursor-pointer ${
                    plan.active
                      ? 'border border-cyan-500/40 text-cyan-300'
                      : 'border border-slate-700 text-slate-500'
                  }`}
                >
                  {plan.active ? 'ACTIVE' : 'ARCHIVED'}
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

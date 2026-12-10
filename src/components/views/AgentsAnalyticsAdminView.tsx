import { useEffect, useState, type FormEvent } from 'react';
import { BarChart3, Cpu, Database, RefreshCw, ShieldCheck } from 'lucide-react';
import { api } from '../../lib/api';
import type {
  AgentExecutionRecord,
  AuditLogRecord,
  PublicUser,
  UserRole,
  WeatherThresholds,
} from '../../types/resqnet';

interface AgentsAnalyticsAdminViewProps {
  mode: 'agents' | 'analytics' | 'admin';
  currentUser: PublicUser;
  executions: AgentExecutionRecord[];
  onRefresh: () => Promise<void>;
}

export function AgentsAnalyticsAdminView({
  mode,
  currentUser,
  executions,
  onRefresh,
}: AgentsAnalyticsAdminViewProps) {
  const [agentFilter, setAgentFilter] = useState('ALL');
  const [selectedExecution, setSelectedExecution] = useState<AgentExecutionRecord | null>(null);

  const [analytics, setAnalytics] = useState<Awaited<ReturnType<typeof api.analytics>> | null>(null);
  const [adminData, setAdminData] = useState<Awaited<ReturnType<typeof api.adminOverview>> | null>(null);

  const [thresholdsForm, setThresholdsForm] = useState<WeatherThresholds>({
    rainfallHighMm: 10,
    rainfallCriticalMm: 25,
    windHighKmh: 45,
    windCriticalKmh: 75,
    tempHighC: 38,
    tempCriticalC: 43,
  });

  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (mode === 'analytics') {
      void api.analytics().then(setAnalytics).catch(() => undefined);
    } else if (mode === 'admin') {
      void api
        .adminOverview()
        .then((res) => {
          setAdminData(res);
          setThresholdsForm(res.thresholds);
        })
        .catch(() => undefined);
    }
  }, [mode]);

  if (mode === 'agents') {
    const agentNames = Array.from(new Set(executions.map((e) => e.agentName)));
    const filtered = executions.filter((e) => agentFilter === 'ALL' || e.agentName === agentFilter);

    return (
      <div className="space-y-6">
        <div className="rounded-xl border border-slate-200 bg-white p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <Cpu className="h-4 w-4 text-sky-700" />
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                AI Agent Execution Monitor ({filtered.length})
              </h2>
              <p className="text-xs text-slate-500">
                Database-backed execution history across all five specialised agents—no fabricated runs.
              </p>
            </div>
          </div>

          <select
            value={agentFilter}
            onChange={(e) => setAgentFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
          >
            <option value="ALL">All Agents</option>
            {agentNames.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500">
                <tr>
                  <th className="px-5 py-3 font-medium">Agent</th>
                  <th className="px-4 py-3 font-medium">Action</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium text-right">Duration</th>
                  <th className="px-4 py-3 font-medium text-right">Timestamp</th>
                  <th className="px-5 py-3 font-medium text-right">Inspect</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-5 py-8 text-center text-slate-500">
                      No agent executions recorded yet. Run the Weather Agent or 5-Agent Orchestrator to log activity.
                    </td>
                  </tr>
                ) : (
                  filtered.map((ex) => (
                    <tr key={ex.id} className="hover:bg-slate-50/60">
                      <td className="px-5 py-3 font-medium text-slate-900">{ex.agentName}</td>
                      <td className="px-4 py-3 font-mono text-slate-700">{ex.action}</td>
                      <td
                        className={`px-4 py-3 font-semibold ${
                          ex.status === 'COMPLETED'
                            ? 'text-emerald-700'
                            : ex.status === 'FAILED'
                              ? 'text-red-700'
                              : 'text-sky-700'
                        }`}
                      >
                        {ex.status}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-slate-600">{ex.executionTime} ms</td>
                      <td className="px-4 py-3 text-right font-mono text-slate-500">
                        {new Date(ex.createdAt).toLocaleString()}
                      </td>
                      <td className="px-5 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => setSelectedExecution(ex)}
                          className="rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                        >
                          Details
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {selectedExecution && (
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-semibold text-slate-900">
                {selectedExecution.agentName} · {selectedExecution.action}
              </h3>
              <button
                type="button"
                onClick={() => setSelectedExecution(null)}
                className="text-xs font-medium text-slate-500 hover:text-slate-900"
              >
                Close
              </button>
            </div>
            {selectedExecution.errorMessage && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                Error: {selectedExecution.errorMessage}
              </div>
            )}
            <div className="grid gap-4 md:grid-cols-2">
              <div>
                <p className="text-xs font-semibold text-slate-700">Input Summary</p>
                <pre className="mt-1 max-h-60 overflow-auto rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-[11px] text-slate-800">
                  {selectedExecution.inputSummary}
                </pre>
              </div>
              <div>
                <p className="text-xs font-semibold text-slate-700">Output Summary</p>
                <pre className="mt-1 max-h-60 overflow-auto rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-[11px] text-slate-800">
                  {selectedExecution.outputSummary}
                </pre>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  if (mode === 'analytics') {
    const maxInv = Math.max(
      1,
      ...(analytics?.inventoryByCategory.map((c) => c.available + c.reserved) || [1]),
    );
    const maxReq = Math.max(1, ...(analytics?.requestsByPriority.map((r) => r.count) || [1]));

    return (
      <div className="space-y-6">
        <div className="flex items-center gap-2">
          <BarChart3 className="h-5 w-5 text-sky-700" />
          <h2 className="font-display text-base font-semibold text-slate-900">
            Real-Time Logistics &amp; Agent Analytics
          </h2>
        </div>

        {!analytics ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-500">
            Loading live database metrics...
          </div>
        ) : (
          <div className="grid gap-6 lg:grid-cols-2">
            {/* Inventory by Category */}
            <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
              <h3 className="font-display text-sm font-semibold text-slate-900">
                Warehouse Stock vs Reserved by Category
              </h3>
              <div className="space-y-3">
                {analytics.inventoryByCategory.map((row) => {
                  const pctAvail = Math.round((row.available / maxInv) * 100);
                  const pctRes = Math.round((row.reserved / maxInv) * 100);
                  return (
                    <div key={row.category} className="space-y-1 text-xs">
                      <div className="flex justify-between">
                        <span className="font-medium text-slate-800">{row.category}</span>
                        <span className="font-mono text-slate-600">
                          {row.available.toLocaleString()} avail · {row.reserved.toLocaleString()} reserved
                        </span>
                      </div>
                      <div className="flex h-2.5 overflow-hidden rounded-full bg-slate-100">
                        <div className="bg-sky-600" style={{ width: `${pctAvail}%` }} />
                        <div className="bg-amber-500" style={{ width: `${pctRes}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Emergency Requests by Priority */}
            <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
              <h3 className="font-display text-sm font-semibold text-slate-900">
                Emergency Requests by Priority
              </h3>
              <div className="space-y-3">
                {analytics.requestsByPriority.map((row) => {
                  const pct = Math.round((row.count / maxReq) * 100);
                  const barColor =
                    row.priority === 'CRITICAL'
                      ? 'bg-red-600'
                      : row.priority === 'HIGH'
                        ? 'bg-orange-500'
                        : row.priority === 'MEDIUM'
                          ? 'bg-amber-500'
                          : 'bg-slate-400';
                  return (
                    <div key={row.priority} className="space-y-1 text-xs">
                      <div className="flex justify-between">
                        <span className="font-medium text-slate-800">{row.priority}</span>
                        <span className="font-mono text-slate-600">{row.count}</span>
                      </div>
                      <div className="h-2.5 overflow-hidden rounded-full bg-slate-100">
                        <div className={barColor} style={{ width: `${pct}%`, height: '100%' }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Agent Performance */}
            <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3 lg:col-span-2">
              <h3 className="font-display text-sm font-semibold text-slate-900">
                AI Agent Execution Throughput &amp; Latency
              </h3>
              {analytics.agentPerformance.length === 0 ? (
                <p className="text-xs text-slate-500">No agent execution metrics recorded yet.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-slate-500">
                      <tr>
                        <th className="px-4 py-2.5 font-medium">Agent</th>
                        <th className="px-4 py-2.5 font-medium text-right">Total Runs</th>
                        <th className="px-4 py-2.5 font-medium text-right">Failures</th>
                        <th className="px-4 py-2.5 font-medium text-right">Avg Latency</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-mono">
                      {analytics.agentPerformance.map((ap) => (
                        <tr key={ap.agentName}>
                          <td className="px-4 py-2.5 font-sans font-medium text-slate-900">{ap.agentName}</td>
                          <td className="px-4 py-2.5 text-right text-slate-800">{ap.runs}</td>
                          <td className={`px-4 py-2.5 text-right ${ap.failures > 0 ? 'text-red-700' : 'text-emerald-700'}`}>
                            {ap.failures}
                          </td>
                          <td className="px-4 py-2.5 text-right text-slate-600">{ap.avgMs} ms</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    );
  }

  // ---------------- ADMIN PANEL ----------------
  async function handleSaveThresholds(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const updated = await api.updateWeatherThresholds(thresholdsForm);
      setThresholdsForm(updated.thresholds);
      setFeedback('Weather risk classification thresholds updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update thresholds.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSeedDemo(reset: boolean) {
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await api.seedDemo(reset);
      setFeedback(res.message);
      await onRefresh();
      const freshAdmin = await api.adminOverview();
      setAdminData(freshAdmin);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Demo seed operation failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      {feedback && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-900">
          {feedback}
        </div>
      )}
      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-800">
          {error}
        </div>
      )}

      {/* Database & Integration Diagnostics */}
      <div className="grid gap-4 md:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <Database className="h-4 w-4 text-sky-700" />
            <span>Database Engine</span>
          </div>
          <p className="mt-2 font-mono text-sm font-bold text-slate-900">
            {adminData?.tidbConfigured ? 'TiDB Cloud Starter (Prisma MySQL)' : 'Local Atomic Store (Preview Fallback)'}
          </p>
          {!adminData?.tidbConfigured && (
            <p className="mt-1 text-[11px] text-amber-800">
              Set <code className="font-mono">DATABASE_URL</code> to your TiDB <code className="font-mono">mysql://</code>{' '}
              connection string in environment secrets to persist directly in TiDB Cloud.
            </p>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <Cpu className="h-4 w-4 text-sky-700" />
            <span>Gemini AI Backend</span>
          </div>
          <p className="mt-2 font-mono text-sm font-bold text-slate-900">
            {adminData?.geminiConfigured ? 'Configured (Server-side @google/genai)' : 'Not Configured'}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">Structured JSON mode enabled for all 5 agents.</p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 flex flex-col justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <ShieldCheck className="h-4 w-4 text-emerald-700" />
            <span>Flood Demo Scenario Controls</span>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => handleSeedDemo(false)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50"
            >
              Seed If Empty
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => handleSeedDemo(true)}
              className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
            >
              <RefreshCw className="h-3 w-3" />
              Reset Flood Demo
            </button>
          </div>
        </div>
      </div>

      {/* Configurable Weather Risk Thresholds */}
      <form onSubmit={handleSaveThresholds} className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <h3 className="font-display text-sm font-semibold text-slate-900">
          Configurable Weather Risk Classification Thresholds
        </h3>
        <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <div>
            <label className="block text-xs text-slate-600">Rain High (mm)</label>
            <input
              type="number"
              value={thresholdsForm.rainfallHighMm}
              onChange={(e) => setThresholdsForm({ ...thresholdsForm, rainfallHighMm: Number(e.target.value) })}
              className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-sm"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-600">Rain Critical (mm)</label>
            <input
              type="number"
              value={thresholdsForm.rainfallCriticalMm}
              onChange={(e) => setThresholdsForm({ ...thresholdsForm, rainfallCriticalMm: Number(e.target.value) })}
              className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-sm"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-600">Wind High (km/h)</label>
            <input
              type="number"
              value={thresholdsForm.windHighKmh}
              onChange={(e) => setThresholdsForm({ ...thresholdsForm, windHighKmh: Number(e.target.value) })}
              className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-sm"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-600">Wind Critical (km/h)</label>
            <input
              type="number"
              value={thresholdsForm.windCriticalKmh}
              onChange={(e) => setThresholdsForm({ ...thresholdsForm, windCriticalKmh: Number(e.target.value) })}
              className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-sm"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-600">Temp High (°C)</label>
            <input
              type="number"
              value={thresholdsForm.tempHighC}
              onChange={(e) => setThresholdsForm({ ...thresholdsForm, tempHighC: Number(e.target.value) })}
              className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-sm"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-600">Temp Critical (°C)</label>
            <input
              type="number"
              value={thresholdsForm.tempCriticalC}
              onChange={(e) => setThresholdsForm({ ...thresholdsForm, tempCriticalC: Number(e.target.value) })}
              className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-sm"
            />
          </div>
        </div>
        <button
          type="submit"
          disabled={busy}
          className="rounded-lg bg-sky-700 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-800 disabled:opacity-60"
        >
          Save Thresholds
        </button>
      </form>

      {/* Users & Audit Logs */}
      {adminData && (
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="border-b border-slate-200 px-5 py-3">
              <h3 className="font-display text-sm font-semibold text-slate-900">
                Registered Personnel ({adminData.users.length})
              </h3>
            </div>
            <div className="divide-y divide-slate-100">
              {adminData.users.map((u) => (
                <div key={u.id} className="flex items-center justify-between gap-3 px-5 py-3 text-xs">
                  <div>
                    <p className="font-medium text-slate-900">{u.name}</p>
                    <p className="text-slate-500">{u.email}</p>
                  </div>
                  {currentUser.role === 'ADMIN' ? (
                    <select
                      value={u.role}
                      onChange={async (e) => {
                        await api.updateUserRole(u.id, e.target.value as UserRole);
                        const fresh = await api.adminOverview();
                        setAdminData(fresh);
                      }}
                      className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                    >
                      <option value="ADMIN">ADMIN</option>
                      <option value="DISASTER_COORDINATOR">DISASTER_COORDINATOR</option>
                      <option value="WAREHOUSE_MANAGER">WAREHOUSE_MANAGER</option>
                      <option value="FLEET_MANAGER">FLEET_MANAGER</option>
                      <option value="FIELD_OPERATOR">FIELD_OPERATOR</option>
                    </select>
                  ) : (
                    <span className="font-mono text-slate-700">{u.role}</span>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="border-b border-slate-200 px-5 py-3">
              <h3 className="font-display text-sm font-semibold text-slate-900">
                Security &amp; Operations Audit Log ({adminData.auditLogs.length})
              </h3>
            </div>
            <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
              {adminData.auditLogs.map((log: AuditLogRecord) => (
                <div key={log.id} className="px-5 py-2.5 text-xs">
                  <div className="flex justify-between font-mono text-[11px] text-slate-500">
                    <span className="font-semibold text-slate-800">{log.action}</span>
                    <span>{new Date(log.createdAt).toLocaleString()}</span>
                  </div>
                  <p className="text-slate-600">
                    {log.entityType} ({log.entityId}) {log.details ? `· ${log.details}` : ''}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

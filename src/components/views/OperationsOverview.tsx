import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, ArrowRight, CheckCircle2, Package, Pause, Play, ShieldAlert, Truck } from 'lucide-react';
import { api } from '../../lib/api';
import { DisasterMap } from '../DisasterMap';
import type {
  AffectedAreaRecord,
  AgentExecutionRecord,
  DashboardSummary,
  DisasterEventRecord,
  ReliefOrderRecord,
  ReliefRequestRecord,
  VehicleRecord,
  WarehouseRecord,
} from '../../types/resqnet';

interface OperationsOverviewProps {
  summary: DashboardSummary | null;
  disasters: DisasterEventRecord[];
  affectedAreas: AffectedAreaRecord[];
  warehouses: WarehouseRecord[];
  vehicles: VehicleRecord[];
  orders: ReliefOrderRecord[];
  requests: ReliefRequestRecord[];
  executions: AgentExecutionRecord[];
  tileUrl: string;
  onNavigate: (tab: string) => void;
  onRefresh: () => Promise<void>;
}

export function OperationsOverview({
  summary,
  disasters,
  affectedAreas,
  warehouses,
  vehicles,
  orders,
  requests,
  executions,
  tileUrl,
  onNavigate,
  onRefresh,
}: OperationsOverviewProps) {
  const [replayOrderId, setReplayOrderId] = useState<string | null>(null);
  const [stepProgress, setStepProgress] = useState<Record<string, { progressPct: number; reachedDestination: boolean }>>({});
  const [stepBusyId, setStepBusyId] = useState<string | null>(null);

  const kpis = [
    { label: 'Active Disasters', value: summary?.activeDisasters ?? 0, tone: 'text-red-700' },
    { label: 'Affected Villages', value: summary?.affectedVillages ?? 0, tone: 'text-orange-700' },
    { label: 'Open Requests', value: summary?.emergencyRequests ?? 0, tone: 'text-slate-900' },
    { label: 'Pending Orders', value: summary?.pendingOrders ?? 0, tone: 'text-sky-700' },
    { label: 'Available Vehicles', value: summary?.availableVehicles ?? 0, tone: 'text-emerald-700' },
    { label: 'Vehicles In Transit', value: summary?.vehiclesInTransit ?? 0, tone: 'text-sky-700' },
    { label: 'Warehouse Stock Units', value: summary?.totalWarehouseStock ?? 0, tone: 'text-slate-900' },
    { label: 'Critical Shortages', value: summary?.criticalShortages ?? 0, tone: 'text-red-700' },
  ];

  const pendingApprovals = orders.filter((o) => o.status === 'AWAITING_APPROVAL');
  const openRequests = requests.filter((r) => r.status === 'PENDING' || r.status === 'ANALYSING');
  const inTransitOrders = orders.filter((o) => o.status === 'IN_TRANSIT' && o.vehicle);

  const handleStepConvoy = useCallback(
    async (orderId: string) => {
      try {
        const res = await api.stepOrderTransit(orderId);
        setStepProgress((prev) => ({
          ...prev,
          [orderId]: { progressPct: res.progressPct, reachedDestination: res.reachedDestination },
        }));
        if (res.reachedDestination) {
          setReplayOrderId((curr) => (curr === orderId ? null : curr));
        }
        await onRefresh();
      } catch {
        setReplayOrderId(null);
      }
    },
    [onRefresh],
  );

  useEffect(() => {
    if (!replayOrderId) return;
    const found = inTransitOrders.find((o) => o.id === replayOrderId);
    if (!found) {
      setReplayOrderId(null);
      return;
    }
    const timer = window.setInterval(() => {
      void handleStepConvoy(replayOrderId);
    }, 1500);
    return () => window.clearInterval(timer);
  }, [handleStepConvoy, inTransitOrders, replayOrderId]);

  return (
    <div className="space-y-6">
      {/* Real DB KPI Strip */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {kpis.map((item) => (
          <div key={item.label} className="rounded-xl border border-slate-200 bg-white px-5 py-4">
            <p className="text-xs font-medium text-slate-500">{item.label}</p>
            <p className={`mt-1.5 font-mono text-2xl font-bold tabular-nums ${item.tone}`}>
              {item.value.toLocaleString()}
            </p>
          </div>
        ))}
      </div>

      {/* Live OpenStreetMap Command Map */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-semibold text-slate-900">
              Live Operational Situation Map
            </h2>
            <p className="text-xs text-slate-500">
              Disaster hazard radii, affected villages, warehouses, fleet telemetry, and proposed OSRM delivery corridors.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('routes')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            Route Optimiser
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        <DisasterMap
          disasters={disasters}
          affectedAreas={affectedAreas}
          warehouses={warehouses}
          vehicles={vehicles}
          orders={orders}
          tileUrl={tileUrl}
          heightClass="h-[460px]"
        />

        {inTransitOrders.length > 0 && (
          <div className="rounded-xl border border-slate-200 bg-white px-5 py-3.5 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-900">
                Active Convoy Route Replay ({inTransitOrders.length} in transit)
              </span>
              <span className="font-mono text-[11px] text-amber-700">DEMO SIMULATION · OSRM Waypoints</span>
            </div>
            <div className="divide-y divide-slate-100">
              {inTransitOrders.map((o) => {
                const prog = stepProgress[o.id];
                const isPlaying = replayOrderId === o.id;
                return (
                  <div key={o.id} className="flex flex-wrap items-center justify-between gap-3 py-2 text-xs">
                    <div className="min-w-0">
                      <span className="font-mono font-semibold text-slate-900">{o.vehicle?.registrationNumber}</span>
                      <span className="mx-2 text-slate-300">·</span>
                      <span className="text-slate-700">
                        {o.warehouse?.name} → {o.destinationArea?.areaName}
                      </span>
                      {prog && (
                        <>
                          <span className="mx-2 text-slate-300">·</span>
                          <span className="font-mono text-sky-700 tabular-nums">
                            {prog.progressPct}%{prog.reachedDestination ? ' (Arrived)' : ''}
                          </span>
                        </>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={stepBusyId === o.id}
                        onClick={async () => {
                          setStepBusyId(o.id);
                          await handleStepConvoy(o.id);
                          setStepBusyId(null);
                        }}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap"
                      >
                        <Play className="h-3 w-3" />
                        Step Convoy
                      </button>
                      <button
                        type="button"
                        onClick={() => setReplayOrderId((curr) => (curr === o.id ? null : o.id))}
                        className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium whitespace-nowrap ${
                          isPlaying
                            ? 'border-amber-400 bg-amber-50 text-amber-900'
                            : 'border-sky-700 bg-sky-700 text-white hover:bg-sky-800'
                        }`}
                      >
                        {isPlaying ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                        {isPlaying ? 'Pause Replay' : 'Play Replay'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Action Queues */}
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-amber-600" />
              <h3 className="font-display text-sm font-semibold text-slate-900">
                Orders Awaiting Human Approval ({pendingApprovals.length})
              </h3>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('orders')}
              className="text-xs font-medium text-sky-700 hover:text-sky-800"
            >
              Manage orders
            </button>
          </div>

          {pendingApprovals.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-500">
              No relief orders are currently awaiting coordinator approval.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {pendingApprovals.slice(0, 4).map((o) => (
                <div key={o.id} className="flex items-center justify-between gap-4 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-slate-900">
                      {o.warehouse?.name} → {o.destinationArea?.areaName}
                    </p>
                    <p className="text-xs text-slate-500">
                      Priority {o.priority} · {o.items.length} supply items ·{' '}
                      {o.routes[0] ? `${o.routes[0].distance} km` : 'No route'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate('orders')}
                    className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
                  >
                    Review
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-red-600" />
              <h3 className="font-display text-sm font-semibold text-slate-900">
                Unassigned Emergency Requests ({openRequests.length})
              </h3>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('requests')}
              className="text-xs font-medium text-sky-700 hover:text-sky-800"
            >
              Open queue
            </button>
          </div>

          {openRequests.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-500">
              All pending field requests have been orchestrated into proposed orders.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {openRequests.slice(0, 4).map((r) => (
                <div key={r.id} className="flex items-center justify-between gap-4 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-slate-900">
                      {r.area?.areaName || 'Affected Area'}
                    </p>
                    <p className="text-xs text-slate-500">
                      {r.priority} · {r.affectedPopulation.toLocaleString()} residents ·{' '}
                      {r.requestedSupplies.length} supply lines
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate('requests')}
                    className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
                  >
                    Orchestrate
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Bottom Summary Row */}
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-4">
          <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" />
          <div>
            <p className="text-xs text-slate-500">Completed Deliveries</p>
            <p className="font-mono text-base font-bold text-slate-900 tabular-nums">
              {summary?.completedDeliveries ?? 0}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-4">
          <Package className="h-5 w-5 text-sky-700 shrink-0" />
          <div>
            <p className="text-xs text-slate-500">Agent Executions Recorded</p>
            <p className="font-mono text-base font-bold text-slate-900 tabular-nums">
              {executions.length} ({summary?.agentFailureCount ?? 0} failed)
            </p>
          </div>
        </div>
        <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-4">
          <Truck className="h-5 w-5 text-slate-700 shrink-0" />
          <div>
            <p className="text-xs text-slate-500">Storage Backend</p>
            <p className="font-mono text-sm font-semibold text-slate-900">
              {summary?.databaseMode === 'tidb-prisma' ? 'TiDB Cloud (Prisma)' : 'Local Transactional Store'}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

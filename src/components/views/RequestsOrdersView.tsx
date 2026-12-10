import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Check, Cpu, Map as MapIcon, Pause, Play, Plus, Truck, X } from 'lucide-react';
import { api } from '../../lib/api';
import { DisasterMap } from '../DisasterMap';
import type {
  AffectedAreaRecord,
  DisasterEventRecord,
  OrderStatus,
  PriorityLevel,
  ReliefOrderRecord,
  ReliefRequestRecord,
  RequestedSupplyItem,
  VehicleRecord,
  WarehouseRecord,
} from '../../types/resqnet';

interface RequestsOrdersViewProps {
  mode: 'requests' | 'orders';
  disasters: DisasterEventRecord[];
  affectedAreas: AffectedAreaRecord[];
  warehouses: WarehouseRecord[];
  requests: ReliefRequestRecord[];
  orders: ReliefOrderRecord[];
  vehicles: VehicleRecord[];
  tileUrl: string;
  onRefresh: () => Promise<void>;
}

const PRIORITY_STYLE: Record<PriorityLevel, string> = {
  CRITICAL: 'text-red-700 font-semibold',
  HIGH: 'text-orange-700 font-semibold',
  MEDIUM: 'text-amber-700 font-semibold',
  LOW: 'text-slate-600 font-medium',
};

export function RequestsOrdersView({
  mode,
  disasters,
  affectedAreas,
  warehouses,
  requests,
  orders,
  vehicles,
  tileUrl,
  onRefresh,
}: RequestsOrdersViewProps) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [priorityFilter, setPriorityFilter] = useState<'ALL' | PriorityLevel>('ALL');

  // Live route replay state
  const [replayOrderId, setReplayOrderId] = useState<string | null>(null);
  const [showReplayMap, setShowReplayMap] = useState(true);
  const [transitProgress, setTransitProgress] = useState<
    Record<string, { progressPct: number; reachedDestination: boolean; waypointIndex: number; totalWaypoints: number }>
  >({});

  // New Request form
  const [disasterId, setDisasterId] = useState(disasters[0]?.id || '');
  const [areaId, setAreaId] = useState(affectedAreas[0]?.id || '');
  const effectiveDisasterId = disasters.some((d) => d.id === disasterId)
    ? disasterId
    : disasters[0]?.id || '';
  const effectiveAreaId = affectedAreas.some((a) => a.id === areaId)
    ? areaId
    : affectedAreas[0]?.id || '';
  const [population, setPopulation] = useState('500');
  const [priority, setPriority] = useState<PriorityLevel>('HIGH');
  const [notes, setNotes] = useState('');
  const [foodQty, setFoodQty] = useState('600');
  const [waterQty, setWaterQty] = useState('1200');
  const [medQty, setMedQty] = useState('30');
  const [blanketQty, setBlanketQty] = useState('200');

  // Selected vehicle per order
  const [selectedVehicles, setSelectedVehicles] = useState<Record<string, string>>({});

  const stepTransitOrder = useCallback(
    async (orderId: string) => {
      setError(null);
      try {
        const res = await api.stepOrderTransit(orderId);
        setTransitProgress((prev) => ({
          ...prev,
          [orderId]: {
            progressPct: res.progressPct,
            reachedDestination: res.reachedDestination,
            waypointIndex: res.waypointIndex,
            totalWaypoints: res.totalWaypoints,
          },
        }));
        setFeedback(
          `${res.label}: ${res.vehicle.registrationNumber} stepped to waypoint ${res.waypointIndex + 1}/${res.totalWaypoints} (${res.progressPct}%)${
            res.reachedDestination ? ' — Arrived at destination!' : ''
          }`,
        );
        if (res.reachedDestination) {
          setReplayOrderId((curr) => (curr === orderId ? null : curr));
        }
        await onRefresh();
      } catch (err) {
        setReplayOrderId(null);
        setError(err instanceof Error ? err.message : 'Transit step failed.');
      }
    },
    [onRefresh],
  );

  useEffect(() => {
    if (mode !== 'orders' || !replayOrderId) return;
    const activeOrder = orders.find((o) => o.id === replayOrderId);
    if (!activeOrder || activeOrder.status !== 'IN_TRANSIT') {
      setReplayOrderId(null);
      return;
    }
    const timer = window.setInterval(() => {
      void stepTransitOrder(replayOrderId);
    }, 1500);
    return () => window.clearInterval(timer);
  }, [mode, orders, replayOrderId, stepTransitOrder]);

  async function handleCreateRequest(e: FormEvent) {
    e.preventDefault();
    setBusyId('create');
    setError(null);
    setFeedback(null);

    const supplies: RequestedSupplyItem[] = [];
    if (Number(foodQty) > 0) supplies.push({ supplyName: 'Food Packets', category: 'Food', quantity: Number(foodQty), unit: 'packets' });
    if (Number(waterQty) > 0) supplies.push({ supplyName: 'Drinking Water', category: 'Water', quantity: Number(waterQty), unit: 'liters' });
    if (Number(medQty) > 0) supplies.push({ supplyName: 'Medicines', category: 'Medical', quantity: Number(medQty), unit: 'kits' });
    if (Number(blanketQty) > 0) supplies.push({ supplyName: 'Blankets', category: 'Shelter', quantity: Number(blanketQty), unit: 'units' });

    if (supplies.length === 0) {
      setError('Specify at least one supply quantity greater than 0.');
      setBusyId(null);
      return;
    }

    try {
      await api.createRequest({
        disasterId: effectiveDisasterId,
        areaId: effectiveAreaId,
        affectedPopulation: Number(population),
        priority,
        notes: notes || undefined,
        requestedSupplies: supplies,
      });
      setNotes('');
      setFeedback('Emergency relief request submitted to prioritised queue.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit request.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleOrchestrate(requestId: string) {
    setBusyId(requestId);
    setError(null);
    setFeedback(null);
    try {
      const res = await api.orchestrateRequest(requestId);
      setFeedback(`5-Agent Orchestrator proposed order ${res.proposedOrder.id}: ${res.executiveSummary}`);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Orchestration failed.');
    } finally {
      setBusyId(null);
    }
  }

  if (mode === 'requests') {
    const priorityRank: Record<PriorityLevel, number> = { CRITICAL: 1, HIGH: 2, MEDIUM: 3, LOW: 4 };
    const filteredRequests = [...requests]
      .filter((r) => priorityFilter === 'ALL' || r.priority === priorityFilter)
      .sort((a, b) => priorityRank[a.priority] - priorityRank[b.priority]);

    return (
      <div className="space-y-6">
        {feedback && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-900">
            {feedback}
          </div>
        )}
        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-800">
            {error}
          </div>
        )}

        {/* Submit Emergency Request */}
        <form onSubmit={handleCreateRequest} className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <h2 className="font-display text-base font-semibold text-slate-900">Submit Emergency Relief Request</h2>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="block text-xs font-medium text-slate-700">Disaster Event</label>
              <select
                required
                value={effectiveDisasterId}
                onChange={(e) => setDisasterId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                {disasters.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Affected Destination</label>
              <select
                required
                value={effectiveAreaId}
                onChange={(e) => setAreaId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                {affectedAreas.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.areaName} ({a.population.toLocaleString()})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Affected Population</label>
              <input
                type="number"
                min="1"
                required
                value={population}
                onChange={(e) => setPopulation(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Priority Level</label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as PriorityLevel)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="CRITICAL">CRITICAL</option>
                <option value="HIGH">HIGH</option>
                <option value="MEDIUM">MEDIUM</option>
                <option value="LOW">LOW</option>
              </select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-4">
            <div>
              <label className="block text-xs font-medium text-slate-700">Food Packets</label>
              <input
                type="number"
                min="0"
                value={foodQty}
                onChange={(e) => setFoodQty(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Drinking Water (L)</label>
              <input
                type="number"
                min="0"
                value={waterQty}
                onChange={(e) => setWaterQty(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Medicines (kits)</label>
              <input
                type="number"
                min="0"
                value={medQty}
                onChange={(e) => setMedQty(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Blankets (units)</label>
              <input
                type="number"
                min="0"
                value={blanketQty}
                onChange={(e) => setBlanketQty(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Field situation notes (access road condition, shelter capacity...)"
              className="flex-1 min-w-[240px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <button
              type="submit"
              disabled={busyId === 'create' || disasters.length === 0 || affectedAreas.length === 0}
              className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
            >
              <Plus className="h-3.5 w-3.5" />
              Submit Emergency Request
            </button>
          </div>
        </form>

        {/* Prioritised Request Queue */}
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
            <h3 className="font-display text-sm font-semibold text-slate-900">
              Prioritised Request Queue ({filteredRequests.length})
            </h3>
            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
              {(['ALL', 'CRITICAL', 'HIGH', 'MEDIUM', 'LOW'] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPriorityFilter(p)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                    priorityFilter === p ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {p}
                </button>
              ))}
            </div>
          </div>

          <div className="divide-y divide-slate-100">
            {filteredRequests.length === 0 ? (
              <p className="px-5 py-8 text-center text-xs text-slate-500">No emergency requests match the filter.</p>
            ) : (
              filteredRequests.map((req) => (
                <div key={req.id} className="flex flex-wrap items-start justify-between gap-4 p-5">
                  <div className="space-y-1 max-w-2xl">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className={PRIORITY_STYLE[req.priority]}>{req.priority}</span>
                      <span className="text-slate-400">·</span>
                      <span className="font-medium text-slate-700">{req.status}</span>
                      <span className="text-slate-400">·</span>
                      <span className="font-mono text-slate-500">
                        Pop: {req.affectedPopulation.toLocaleString()}
                      </span>
                      <span className="text-slate-400">·</span>
                      <span className="font-mono text-slate-500">
                        {new Date(req.createdAt).toLocaleString()}
                      </span>
                    </div>
                    <p className="font-display text-sm font-semibold text-slate-900">
                      {req.area?.areaName || req.areaId} — {req.disaster?.name || req.disasterId}
                    </p>
                    <p className="text-xs text-slate-600">
                      Supplies:{' '}
                      {req.requestedSupplies.map((s) => `${s.supplyName} (${s.quantity} ${s.unit})`).join(', ')}
                    </p>
                    {req.notes && <p className="text-xs text-slate-500">{req.notes}</p>}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {req.status === 'PENDING' && (
                      <>
                        <button
                          type="button"
                          disabled={busyId === req.id}
                          onClick={() => handleOrchestrate(req.id)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-sky-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sky-800 disabled:opacity-60"
                        >
                          <Cpu className="h-3.5 w-3.5" />
                          {busyId === req.id ? 'Running 5 Agents...' : 'Run 5-Agent Orchestrator'}
                        </button>
                        <button
                          type="button"
                          disabled={busyId === req.id}
                          onClick={async () => {
                            setBusyId(req.id);
                            setError(null);
                            try {
                              await api.updateRequestStatus(req.id, 'REJECTED');
                              setFeedback(`Request ${req.id} marked REJECTED.`);
                              await onRefresh();
                            } catch (err) {
                              setError(err instanceof Error ? err.message : 'Failed to reject request.');
                            } finally {
                              setBusyId(null);
                            }
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          <X className="h-3.5 w-3.5" />
                          Reject
                        </button>
                      </>
                    )}
                    {req.status === 'PROPOSED' && (
                      <span className="text-xs font-medium text-sky-700">Order Proposed</span>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    );
  }

  // ---------------- RELIEF ORDERS WORKFLOW ----------------
  const availableVehicles = vehicles.filter((v) => v.status === 'AVAILABLE');

  async function runOrderAction(orderId: string, fn: () => Promise<unknown>, successMsg: string) {
    setBusyId(orderId);
    setError(null);
    setFeedback(null);
    try {
      await fn();
      setFeedback(successMsg);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Order action failed.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      {feedback && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-900">
          {feedback}
        </div>
      )}
      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-800">
          {error}
        </div>
      )}

      <div className="rounded-xl border border-slate-200 bg-white p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-base font-semibold text-slate-900">
            Human-in-the-Loop Relief Order Workflow ({orders.length})
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            Enforced progression: Awaiting Approval → Approved → Inventory Reserved (Atomic TX) → Vehicle Assigned → In
            Transit → Delivered.
          </p>
        </div>
        {orders.length > 0 && (
          <button
            type="button"
            onClick={() => setShowReplayMap((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <MapIcon className="h-3.5 w-3.5 text-sky-700" />
            {showReplayMap ? 'Hide Route Map' : 'Show Live Route Map'}
          </button>
        )}
      </div>

      {showReplayMap && orders.length > 0 && (
        <DisasterMap
          disasters={disasters}
          affectedAreas={affectedAreas}
          warehouses={warehouses}
          vehicles={vehicles}
          orders={orders}
          tileUrl={tileUrl}
          heightClass="h-[340px]"
        />
      )}

      <div className="space-y-4">
        {orders.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-500">
            No relief orders yet. Run the 5-Agent Orchestrator from the Emergency Requests queue to propose an order.
          </div>
        ) : (
          orders.map((order) => {
            const route = order.routes[0];
            const savedVeh = selectedVehicles[order.id];
            const chosenVehicle = availableVehicles.some((v) => v.id === savedVeh)
              ? savedVeh
              : availableVehicles[0]?.id || '';
            const isTerminal = ['DELIVERED', 'CANCELLED', 'FAILED'].includes(order.status);

            return (
              <div key={order.id} className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-mono font-semibold text-slate-900">{order.status}</span>
                      <span className="text-slate-400">·</span>
                      <span className={PRIORITY_STYLE[order.priority]}>{order.priority}</span>
                      <span className="text-slate-400">·</span>
                      <span className="font-mono text-slate-500">{order.id}</span>
                    </div>
                    <h3 className="font-display text-base font-semibold text-slate-900">
                      {order.warehouse?.name || order.warehouseId} →{' '}
                      {order.destinationArea?.areaName || order.destinationAreaId}
                    </h3>
                    {order.aiRecommendation && (
                      <p className="max-w-3xl text-xs leading-relaxed text-slate-600">{order.aiRecommendation}</p>
                    )}
                  </div>

                  {/* Action Controls based on strict state machine */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {order.status === 'AWAITING_APPROVAL' && (
                      <button
                        type="button"
                        disabled={busyId === order.id}
                        onClick={() =>
                          runOrderAction(
                            order.id,
                            () => api.approveOrder(order.id),
                            `Order ${order.id} approved by coordinator.`,
                          )
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
                      >
                        <Check className="h-3.5 w-3.5" />
                        Approve Order
                      </button>
                    )}

                    {order.status === 'APPROVED' && (
                      <button
                        type="button"
                        disabled={busyId === order.id}
                        onClick={() =>
                          runOrderAction(
                            order.id,
                            () => api.reserveOrder(order.id),
                            `Inventory reserved atomically for order ${order.id}.`,
                          )
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg bg-sky-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sky-800 disabled:opacity-60"
                      >
                        Reserve Inventory
                      </button>
                    )}

                    {order.status === 'INVENTORY_RESERVED' && (
                      <div className="flex items-center gap-2">
                        <select
                          value={chosenVehicle}
                          onChange={(e) =>
                            setSelectedVehicles((prev) => ({ ...prev, [order.id]: e.target.value }))
                          }
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                        >
                          {availableVehicles.length === 0 ? (
                            <option value="">No AVAILABLE vehicles</option>
                          ) : (
                            availableVehicles.map((v) => (
                              <option key={v.id} value={v.id}>
                                {v.registrationNumber} ({v.vehicleType}, cap {v.capacity})
                              </option>
                            ))
                          )}
                        </select>
                        <button
                          type="button"
                          disabled={busyId === order.id || !chosenVehicle}
                          onClick={() =>
                            runOrderAction(
                              order.id,
                              () => api.assignOrderVehicle(order.id, chosenVehicle),
                              `Vehicle assigned to order ${order.id}.`,
                            )
                          }
                          className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
                        >
                          <Truck className="h-3.5 w-3.5" />
                          Assign Vehicle
                        </button>
                      </div>
                    )}

                    {order.status === 'VEHICLE_ASSIGNED' && (
                      <button
                        type="button"
                        disabled={busyId === order.id}
                        onClick={() =>
                          runOrderAction(
                            order.id,
                            () => api.transitionOrder(order.id, 'IN_TRANSIT' as OrderStatus),
                            `Order ${order.id} dispatched IN_TRANSIT.`,
                          )
                        }
                        className="rounded-lg bg-sky-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sky-800 disabled:opacity-60"
                      >
                        Dispatch In Transit
                      </button>
                    )}

                    {order.status === 'IN_TRANSIT' && (
                      <>
                        {order.vehicle && (
                          <>
                            <button
                              type="button"
                              disabled={busyId === order.id}
                              onClick={async () => {
                                setBusyId(order.id);
                                await stepTransitOrder(order.id);
                                setBusyId(null);
                              }}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-sky-300 bg-sky-50 px-3 py-2 text-xs font-semibold text-sky-900 hover:bg-sky-100 disabled:opacity-60 whitespace-nowrap"
                            >
                              <Play className="h-3 w-3" />
                              Step Convoy (DEMO)
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setReplayOrderId((curr) => (curr === order.id ? null : order.id))
                              }
                              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold whitespace-nowrap ${
                                replayOrderId === order.id
                                  ? 'border-amber-400 bg-amber-50 text-amber-900 hover:bg-amber-100'
                                  : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
                              }`}
                            >
                              {replayOrderId === order.id ? (
                                <>
                                  <Pause className="h-3 w-3" />
                                  Pause Replay
                                </>
                              ) : (
                                <>
                                  <Play className="h-3 w-3" />
                                  Auto-Replay Route
                                </>
                              )}
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          disabled={busyId === order.id}
                          onClick={() =>
                            runOrderAction(
                              order.id,
                              () => api.transitionOrder(order.id, 'DELIVERED' as OrderStatus),
                              `Order ${order.id} marked DELIVERED.`,
                            )
                          }
                          className="rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
                        >
                          Mark Delivered
                        </button>
                      </>
                    )}

                    {!isTerminal && (
                      <button
                        type="button"
                        disabled={busyId === order.id}
                        onClick={() =>
                          runOrderAction(
                            order.id,
                            () => api.transitionOrder(order.id, 'CANCELLED' as OrderStatus),
                            `Order ${order.id} cancelled and reserved stock released.`,
                          )
                        }
                        className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        Cancel
                      </button>
                    )}
                  </div>
                </div>

                {/* Items & Route Metrics */}
                <div className="grid gap-4 border-t border-slate-100 pt-3 text-xs md:grid-cols-2">
                  <div>
                    <p className="font-semibold text-slate-700">Supply Line Items</p>
                    <ul className="mt-1 space-y-0.5 text-slate-600">
                      {order.items.map((item) => (
                        <li key={item.id} className="font-mono">
                          {item.supplyName || item.inventoryId}: {item.quantity.toLocaleString()} {item.unit || 'units'}
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div>
                    <p className="font-semibold text-slate-700">Route &amp; Assigned Vehicle</p>
                    {route ? (
                      <p className="mt-1 text-slate-600">
                        <span className="font-mono">
                          {route.distance} km · {route.estimatedDuration} min · Risk {route.riskScore}/100
                        </span>{' '}
                        · {route.isEstimated ? 'Estimated Fallback' : route.routingProvider}
                      </p>
                    ) : (
                      <p className="mt-1 text-slate-500">No route attached.</p>
                    )}
                    {order.vehicle && (
                      <p className="mt-0.5 font-mono text-slate-600 tabular-nums">
                        Vehicle: {order.vehicle.registrationNumber} ({order.vehicle.driverName}) ·{' '}
                        {order.vehicle.currentLatitude.toFixed(4)}, {order.vehicle.currentLongitude.toFixed(4)}
                        {transitProgress[order.id]
                          ? ` · DEMO SIMULATION ${transitProgress[order.id].progressPct}% along route`
                          : ''}
                      </p>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

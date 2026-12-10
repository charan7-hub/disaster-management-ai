import { useState, type FormEvent } from 'react';
import { Calculator, Compass, Cpu, PackageCheck, Truck } from 'lucide-react';
import { api } from '../../lib/api';
import { DisasterMap, type PreviewRouteOverlay } from '../DisasterMap';
import type {
  AffectedAreaRecord,
  DisasterEventRecord,
  PriorityLevel,
  ReliefOrderRecord,
  VehicleRecord,
  WarehouseRecord,
} from '../../types/resqnet';

interface AiLogisticsSuiteViewProps {
  disasters: DisasterEventRecord[];
  affectedAreas: AffectedAreaRecord[];
  warehouses: WarehouseRecord[];
  vehicles: VehicleRecord[];
  orders: ReliefOrderRecord[];
  tileUrl: string;
  onRefresh: () => Promise<void>;
}

type ToolTab = 'shortest-distance' | 'stock-calculator' | 'vehicle-distance';

export function AiLogisticsSuiteView({
  disasters,
  affectedAreas,
  warehouses,
  vehicles,
  orders,
  tileUrl,
  onRefresh,
}: AiLogisticsSuiteViewProps) {
  const [activeTool, setActiveTool] = useState<ToolTab>('shortest-distance');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Tool 1: Shortest Distance Matrix state
  const [sdAreaId, setSdAreaId] = useState(affectedAreas[0]?.id || '');
  const effectiveSdAreaId = affectedAreas.some((a) => a.id === sdAreaId)
    ? sdAreaId
    : affectedAreas[0]?.id || '';
  const [sdResult, setSdResult] = useState<Awaited<ReturnType<typeof api.aiShortestDistance>> | null>(null);
  const [selectedLegMode, setSelectedLegMode] = useState<'delivery' | 'pickup'>('delivery');

  // Tool 2: AI Stock Calculator state
  const [scAreaId, setScAreaId] = useState(affectedAreas[0]?.id || '');
  const effectiveScAreaId =
    scAreaId === '' || affectedAreas.some((a) => a.id === scAreaId) ? scAreaId : '';
  const [scCustomPop, setScCustomPop] = useState('1200');
  const [scDays, setScDays] = useState('3');
  const [scPriority, setScPriority] = useState<PriorityLevel>('CRITICAL');
  const [scDisasterType, setScDisasterType] = useState('Flood');
  const [scResult, setScResult] = useState<Awaited<ReturnType<typeof api.aiStockCalculator>> | null>(null);

  // Tool 3: AI Vehicle-to-Warehouse Distance state
  const [vdWarehouseId, setVdWarehouseId] = useState<string>('');
  const effectiveVdWarehouseId =
    vdWarehouseId === '' || warehouses.some((w) => w.id === vdWarehouseId) ? vdWarehouseId : '';
  const [vdResult, setVdResult] = useState<Awaited<ReturnType<typeof api.aiVehicleDistance>> | null>(null);

  async function handleRunShortestDistance(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const targetId = effectiveSdAreaId;
      if (!targetId) throw new Error('Please register an affected village first.');
      const res = await api.aiShortestDistance({ areaId: targetId });
      setSdResult(res);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to compute shortest-distance matrix.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRunStockCalculator(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api.aiStockCalculator({
        areaId: effectiveScAreaId || undefined,
        population: effectiveScAreaId ? undefined : Number(scCustomPop),
        durationDays: Number(scDays),
        priority: scPriority,
        disasterType: scDisasterType,
      });
      setScResult(res);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Stock calculation failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRunVehicleDistance(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api.aiVehicleDistance({ warehouseId: effectiveVdWarehouseId || undefined });
      setVdResult(res);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Vehicle distance analysis failed.');
    } finally {
      setBusy(false);
    }
  }

  const mapPreview: PreviewRouteOverlay | null = sdResult
    ? {
        geometry:
          selectedLegMode === 'pickup'
            ? sdResult.bestCandidate.pickupGeometry
            : sdResult.bestCandidate.deliveryGeometry,
        isEstimated:
          selectedLegMode === 'pickup'
            ? sdResult.bestCandidate.pickupIsEstimated
            : sdResult.bestCandidate.deliveryIsEstimated,
        label:
          selectedLegMode === 'pickup'
            ? `Pickup: ${sdResult.bestCandidate.vehicleReg} → ${sdResult.bestCandidate.warehouseName} (${sdResult.bestCandidate.pickupDistanceKm} km)`
            : `Delivery: ${sdResult.bestCandidate.warehouseName} → ${sdResult.destinationName} (${sdResult.bestCandidate.deliveryDistanceKm} km)`,
      }
    : null;

  return (
    <div className="space-y-6">
      {/* Header & Tool Switcher */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <Cpu className="h-5 w-5 text-sky-700" />
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              AI Logistics &amp; Distance Calculators
            </h2>
            <p className="text-xs text-slate-500">
              Gemini-assisted multi-leg shortest distance, multi-warehouse stock planning, and fleet proximity analysis.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
          {[
            { id: 'shortest-distance' as const, label: '01. Shortest Distance', icon: Compass },
            { id: 'stock-calculator' as const, label: '02. Stock Calculator', icon: PackageCheck },
            { id: 'vehicle-distance' as const, label: '03. Vehicle Distance', icon: Truck },
          ].map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setActiveTool(tab.id);
                  setError(null);
                }}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                  activeTool === tab.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-800">
          {error}
        </div>
      )}

      {/* TOOL 1: SHORTEST DISTANCE MATRIX */}
      {activeTool === 'shortest-distance' && (
        <div className="space-y-6">
          <form onSubmit={handleRunShortestDistance} className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700">Target Affected Village / Zone</label>
                <select
                  required
                  value={effectiveSdAreaId}
                  onChange={(e) => setSdAreaId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  {affectedAreas.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.areaName} ({a.priority} · Pop {a.population.toLocaleString()})
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex items-end">
                <button
                  type="submit"
                  disabled={busy || affectedAreas.length === 0}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
                >
                  <Compass className="h-3.5 w-3.5" />
                  {busy ? 'Computing Shortest Path...' : 'Calculate AI Shortest Route'}
                </button>
              </div>
            </div>
          </form>

          {sdResult && (
            <div className="space-y-4">
              <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                  <span className="font-semibold text-sky-900">
                    AI Dispatch Recommendation ({sdResult.aiUsed ? 'Gemini Structured Decision' : 'Deterministic Matrix'})
                  </span>
                  <span>Weather Risk: {sdResult.weatherRisk}</span>
                </div>
                <p className="text-sm font-medium text-slate-900">{sdResult.aiSummary}</p>
                <p className="text-xs text-slate-700">{sdResult.aiTradeoffNote}</p>
              </div>

              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <p className="text-xs text-slate-500">Optimal Vehicle &amp; Depot</p>
                  <p className="mt-1 font-mono text-sm font-bold text-slate-900">
                    {sdResult.bestCandidate.vehicleReg}
                  </p>
                  <p className="text-xs text-slate-600">{sdResult.bestCandidate.warehouseName}</p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <p className="text-xs text-slate-500">Pickup Leg (Vehicle → Depot)</p>
                  <p className="mt-1 font-mono text-xl font-bold text-slate-900">
                    {sdResult.bestCandidate.pickupDistanceKm} km
                  </p>
                  <p className="text-xs text-slate-500">
                    {sdResult.bestCandidate.pickupDurationMin} min ·{' '}
                    {sdResult.bestCandidate.pickupIsEstimated ? 'Estimated' : 'OSRM Road'}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <p className="text-xs text-slate-500">Delivery Leg (Depot → Village)</p>
                  <p className="mt-1 font-mono text-xl font-bold text-sky-700">
                    {sdResult.bestCandidate.deliveryDistanceKm} km
                  </p>
                  <p className="text-xs text-slate-500">
                    {sdResult.bestCandidate.deliveryDurationMin} min · Risk {sdResult.bestCandidate.deliveryRiskScore}/100
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <p className="text-xs text-slate-500">Combined Mission Distance</p>
                  <p className="mt-1 font-mono text-xl font-bold text-emerald-700">
                    {sdResult.bestCandidate.totalDistanceKm} km
                  </p>
                  <p className="text-xs text-slate-500">Total ETA ~{sdResult.bestCandidate.totalDurationMin} min</p>
                </div>
              </div>

              {/* Ranked Matrix Table */}
              <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3">
                  <h3 className="font-display text-sm font-semibold text-slate-900">
                    Ranked Vehicle × Warehouse Matrix ({sdResult.candidates.length} combinations)
                  </h3>
                  <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
                    <button
                      type="button"
                      onClick={() => setSelectedLegMode('delivery')}
                      className={`rounded px-2.5 py-1 text-xs font-medium ${
                        selectedLegMode === 'delivery' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                      }`}
                    >
                      Show Delivery Leg on Map
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedLegMode('pickup')}
                      className={`rounded px-2.5 py-1 text-xs font-medium ${
                        selectedLegMode === 'pickup' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                      }`}
                    >
                      Show Pickup Leg on Map
                    </button>
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-slate-500">
                      <tr>
                        <th className="px-5 py-2.5 font-medium">Vehicle</th>
                        <th className="px-4 py-2.5 font-medium">Warehouse</th>
                        <th className="px-4 py-2.5 font-medium text-right">Pickup</th>
                        <th className="px-4 py-2.5 font-medium text-right">Delivery</th>
                        <th className="px-4 py-2.5 font-medium text-right">Total</th>
                        <th className="px-5 py-2.5 font-medium text-right">Risk</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-mono">
                      {sdResult.candidates.map((c) => {
                        const isBest =
                          c.vehicleId === sdResult.bestCandidate.vehicleId &&
                          c.warehouseId === sdResult.bestCandidate.warehouseId;
                        return (
                          <tr key={`${c.vehicleId}_${c.warehouseId}`} className={isBest ? 'bg-sky-50/60' : ''}>
                            <td className="px-5 py-2.5 font-sans font-medium text-slate-900">
                              {c.vehicleReg} {c.vehicleIsSimulated ? '· DEMO' : ''}
                            </td>
                            <td className="px-4 py-2.5 font-sans text-slate-700">{c.warehouseName}</td>
                            <td className="px-4 py-2.5 text-right text-slate-700">
                              {c.pickupDistanceKm} km ({c.pickupDurationMin}m)
                            </td>
                            <td className="px-4 py-2.5 text-right text-slate-700">
                              {c.deliveryDistanceKm} km ({c.deliveryDurationMin}m)
                            </td>
                            <td className="px-4 py-2.5 text-right font-semibold text-slate-900">
                              {c.totalDistanceKm} km ({c.totalDurationMin}m)
                            </td>
                            <td className="px-5 py-2.5 text-right text-orange-700">{c.deliveryRiskScore}/100</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          <DisasterMap
            disasters={disasters}
            affectedAreas={affectedAreas}
            warehouses={warehouses}
            vehicles={vehicles}
            orders={orders}
            tileUrl={tileUrl}
            heightClass="h-[380px]"
            previewRoute={mapPreview}
          />
        </div>
      )}

      {/* TOOL 2: AI STOCK & REPLENISHMENT CALCULATOR */}
      {activeTool === 'stock-calculator' && (
        <div className="space-y-6">
          <form onSubmit={handleRunStockCalculator} className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <div className="lg:col-span-2">
                <label className="block text-xs font-medium text-slate-700">Target Area (or Custom Population)</label>
                <select
                  value={effectiveScAreaId}
                  onChange={(e) => setScAreaId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="">Custom Population Entry</option>
                  {affectedAreas.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.areaName} (Pop {a.population.toLocaleString()})
                    </option>
                  ))}
                </select>
              </div>
              {!effectiveScAreaId && (
                <div>
                  <label className="block text-xs font-medium text-slate-700">Population</label>
                  <input
                    type="number"
                    min="10"
                    required
                    value={scCustomPop}
                    onChange={(e) => setScCustomPop(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                  />
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-slate-700">Relief Window (Days)</label>
                <input
                  type="number"
                  min="1"
                  max="30"
                  required
                  value={scDays}
                  onChange={(e) => setScDays(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Priority</label>
                <select
                  value={scPriority}
                  onChange={(e) => setScPriority(e.target.value as PriorityLevel)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="CRITICAL">CRITICAL (1.2x)</option>
                  <option value="HIGH">HIGH (1.0x)</option>
                  <option value="MEDIUM">MEDIUM (0.85x)</option>
                  <option value="LOW">LOW (0.85x)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Disaster Context</label>
                <input
                  value={scDisasterType}
                  onChange={(e) => setScDisasterType(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
            >
              <Calculator className="h-3.5 w-3.5" />
              {busy ? 'Calculating Stock & Deficits...' : 'Calculate AI Stock Plan'}
            </button>
          </form>

          {scResult && (
            <div className="space-y-4">
              <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                  <span className="font-semibold text-sky-900">
                    AI Stock &amp; Replenishment Briefing ({scResult.targetLabel})
                  </span>
                  <span>
                    Primary Warehouse: <strong>{scResult.recommendedPrimaryWarehouse || 'Split fulfillment'}</strong>
                  </span>
                </div>
                <p className="text-sm text-slate-900">{scResult.aiPlanSummary}</p>
                <ul className="space-y-1 pt-1 text-xs text-slate-700">
                  {scResult.aiReplenishmentActions.map((act, idx) => (
                    <li key={idx}>• {act}</li>
                  ))}
                </ul>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                <div className="border-b border-slate-200 px-5 py-3">
                  <h3 className="font-display text-sm font-semibold text-slate-900">
                    Required Stock vs Warehouse Balances ({scResult.durationDays}-Day Plan ·{' '}
                    {scResult.population.toLocaleString()} people)
                  </h3>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-slate-500">
                      <tr>
                        <th className="px-5 py-3 font-medium">Supply Item</th>
                        <th className="px-4 py-3 font-medium text-right">Required</th>
                        <th className="px-4 py-3 font-medium text-right">Network Available</th>
                        <th className="px-4 py-3 font-medium text-right">Deficit</th>
                        <th className="px-5 py-3 font-medium">Per-Warehouse Availability</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {scResult.lines.map((line) => (
                        <tr key={line.supplyName}>
                          <td className="px-5 py-3 font-medium text-slate-900">
                            {line.supplyName} ({line.category})
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-slate-900">
                            {line.requiredQty.toLocaleString()} {line.unit}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-slate-700">
                            {line.totalNetworkAvailable.toLocaleString()}
                          </td>
                          <td
                            className={`px-4 py-3 text-right font-mono font-semibold ${
                              line.networkDeficit > 0 ? 'text-red-700' : 'text-emerald-700'
                            }`}
                          >
                            {line.networkDeficit > 0 ? `-${line.networkDeficit.toLocaleString()}` : '0'}
                          </td>
                          <td className="px-5 py-3 text-slate-600">
                            {line.warehouseBreakdown
                              .map(
                                (w) =>
                                  `${w.warehouseName.replace('DEMO DATA: ', '')}: ${w.availableQty.toLocaleString()}${
                                    w.distanceKm !== null ? ` (${w.distanceKm}km)` : ''
                                  }`,
                              )
                              .join(' · ')}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TOOL 3: AI VEHICLE-TO-WAREHOUSE DISTANCE ADVISOR */}
      {activeTool === 'vehicle-distance' && (
        <div className="space-y-6">
          <form onSubmit={handleRunVehicleDistance} className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700">Target Supply Depot</label>
                <select
                  value={effectiveVdWarehouseId}
                  onChange={(e) => setVdWarehouseId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="">Nearest Operational Depot per Vehicle</option>
                  {warehouses.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex items-end">
                <button
                  type="submit"
                  disabled={busy || warehouses.length === 0 || vehicles.length === 0}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
                >
                  <Truck className="h-3.5 w-3.5" />
                  {busy ? 'Measuring Fleet Distances...' : 'Analyze Vehicle Distances'}
                </button>
              </div>
            </div>
          </form>

          {vdResult && (
            <div className="space-y-4">
              <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-5 space-y-1.5">
                <p className="text-xs font-semibold text-sky-900">
                  AI Fleet Staging Recommendation ({vdResult.focusWarehouseName})
                </p>
                <p className="text-sm text-slate-900">{vdResult.aiRecommendation}</p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-slate-500">
                      <tr>
                        <th className="px-5 py-3 font-medium">Vehicle</th>
                        <th className="px-4 py-3 font-medium">Status</th>
                        <th className="px-4 py-3 font-medium text-right">Capacity</th>
                        <th className="px-4 py-3 font-medium">Target Depot</th>
                        <th className="px-4 py-3 font-medium text-right">Straight-Line</th>
                        <th className="px-4 py-3 font-medium text-right">Road Distance</th>
                        <th className="px-5 py-3 font-medium text-right">Pickup ETA</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-mono">
                      {vdResult.rows.map((row) => (
                        <tr key={row.vehicleId} className="hover:bg-slate-50/60">
                          <td className="px-5 py-3 font-sans font-medium text-slate-900">
                            {row.registrationNumber}{' '}
                            {row.isSimulated && (
                              <span className="font-mono text-[10px] text-amber-700">· DEMO SIMULATION</span>
                            )}
                          </td>
                          <td
                            className={`px-4 py-3 font-sans font-semibold ${
                              row.status === 'AVAILABLE' ? 'text-emerald-700' : 'text-slate-600'
                            }`}
                          >
                            {row.status}
                          </td>
                          <td className="px-4 py-3 text-right text-slate-800">{row.capacity.toLocaleString()}</td>
                          <td className="px-4 py-3 font-sans text-slate-700">{row.nearestWarehouseName}</td>
                          <td className="px-4 py-3 text-right text-slate-600">{row.straightLineKm} km</td>
                          <td className="px-4 py-3 text-right font-semibold text-slate-900">
                            {row.roadDistanceKm} km {row.roadIsEstimated ? '(Est.)' : ''}
                          </td>
                          <td className="px-5 py-3 text-right text-slate-700">{row.estimatedPickupMin} min</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

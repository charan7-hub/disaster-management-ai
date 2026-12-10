import { useState, type FormEvent } from 'react';
import { Compass, LocateFixed, Play, Plus, Truck } from 'lucide-react';
import { api } from '../../lib/api';
import { CoordinatePickerControl } from '../CoordinatePickerControl';
import { DisasterMap, type PreviewRouteOverlay } from '../DisasterMap';
import type {
  AffectedAreaRecord,
  DisasterEventRecord,
  ReliefOrderRecord,
  VehicleRecord,
  VehicleStatus,
  WarehouseRecord,
} from '../../types/resqnet';

interface FleetRoutesViewProps {
  mode: 'fleet' | 'routes';
  disasters: DisasterEventRecord[];
  affectedAreas: AffectedAreaRecord[];
  warehouses: WarehouseRecord[];
  vehicles: VehicleRecord[];
  orders: ReliefOrderRecord[];
  tileUrl: string;
  onRefresh: () => Promise<void>;
}

export function FleetRoutesView({
  mode,
  disasters,
  affectedAreas,
  warehouses,
  vehicles,
  orders,
  tileUrl,
  onRefresh,
}: FleetRoutesViewProps) {
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Register vehicle form
  const [regNo, setRegNo] = useState('');
  const [vType, setVType] = useState('Heavy Relief Truck');
  const [capacity, setCapacity] = useState('4500');
  const [driverName, setDriverName] = useState('');
  const [lat, setLat] = useState('17.0020');
  const [lon, setLon] = useState('81.7950');

  // Route optimiser state
  const [routeWarehouseId, setRouteWarehouseId] = useState(warehouses[0]?.id || '');
  const [routeAreaId, setRouteAreaId] = useState(affectedAreas[0]?.id || '');
  const effectiveRouteWarehouseId = warehouses.some((w) => w.id === routeWarehouseId)
    ? routeWarehouseId
    : warehouses[0]?.id || '';
  const effectiveRouteAreaId = affectedAreas.some((a) => a.id === routeAreaId)
    ? routeAreaId
    : affectedAreas[0]?.id || '';
  const [routeResult, setRouteResult] = useState<Awaited<ReturnType<typeof api.optimiseRoute>> | null>(null);

  async function handleCreateVehicle(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      await api.createVehicle({
        registrationNumber: regNo,
        vehicleType: vType,
        capacity: Number(capacity),
        driverName,
        currentLatitude: Number(lat),
        currentLongitude: Number(lon),
        isSimulated: false,
      });
      setRegNo('');
      setDriverName('');
      setFeedback('Vehicle registered in fleet.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to register vehicle.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSimulateStep(vehicleId: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await api.simulateVehicleStep(vehicleId);
      setFeedback(`${res.label}: Updated GPS for ${res.vehicle.registrationNumber} to ${res.vehicle.currentLatitude}, ${res.vehicle.currentLongitude}.`);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Simulation step failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleBrowserGeolocation(vehicleId: string) {
    if (!navigator.geolocation) {
      setError('Browser geolocation is not supported in this browser.');
      return;
    }
    setBusy(true);
    setError(null);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          await api.updateVehicle(vehicleId, {
            currentLatitude: Number(pos.coords.latitude.toFixed(5)),
            currentLongitude: Number(pos.coords.longitude.toFixed(5)),
            isSimulated: false,
          });
          setFeedback('Vehicle coordinates updated from authorised browser geolocation.');
          await onRefresh();
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Failed to update coordinates.');
        } finally {
          setBusy(false);
        }
      },
      (geoErr) => {
        setBusy(false);
        setError(`Geolocation denied or unavailable: ${geoErr.message}`);
      },
      { enableHighAccuracy: true, timeout: 8000 },
    );
  }

  async function handleOptimiseRoute(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await api.optimiseRoute({
        warehouseId: effectiveRouteWarehouseId,
        areaId: effectiveRouteAreaId,
      });
      setRouteResult(res);
      setFeedback(
        res.osrmUnavailable
          ? 'OSRM unavailable — generated estimated fallback corridor (clearly flagged).'
          : 'OSRM road route calculation & risk scoring completed.',
      );
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Route calculation failed.');
    } finally {
      setBusy(false);
    }
  }

  if (mode === 'fleet') {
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

        <form onSubmit={handleCreateVehicle} className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Truck className="h-4 w-4 text-sky-700" />
            <h2 className="font-display text-base font-semibold text-slate-900">Register Relief Vehicle</h2>
          </div>
          <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <input
              required
              value={regNo}
              onChange={(e) => setRegNo(e.target.value)}
              placeholder="AP-05-TR-900"
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              required
              value={vType}
              onChange={(e) => setVType(e.target.value)}
              placeholder="Vehicle Type"
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              type="number"
              min="50"
              required
              value={capacity}
              onChange={(e) => setCapacity(e.target.value)}
              placeholder="Capacity"
              className="rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
            />
            <input
              required
              value={driverName}
              onChange={(e) => setDriverName(e.target.value)}
              placeholder="Driver Name"
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              type="number"
              step="any"
              required
              value={lat}
              onChange={(e) => setLat(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
            />
            <input
              type="number"
              step="any"
              required
              value={lon}
              onChange={(e) => setLon(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
            />
          </div>

          <CoordinatePickerControl
            entityLabel="Vehicle Position"
            lat={lat}
            lon={lon}
            onPick={(la, lo) => {
              setLat(la);
              setLon(lo);
            }}
            disasters={disasters}
            affectedAreas={affectedAreas}
            warehouses={warehouses}
            vehicles={vehicles}
            orders={orders}
            tileUrl={tileUrl}
          />

          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Vehicle
          </button>
        </form>

        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="border-b border-slate-200 px-5 py-3.5 flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-sm font-semibold text-slate-900">
              Fleet Telemetry ({vehicles.length} vehicles)
            </h3>
            <span className="text-xs text-slate-500">
              Simulated units are explicitly labeled DEMO SIMULATION
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500">
                <tr>
                  <th className="px-5 py-3 font-medium">Vehicle ID</th>
                  <th className="px-4 py-3 font-medium">Type &amp; Driver</th>
                  <th className="px-4 py-3 font-medium text-right">Capacity</th>
                  <th className="px-4 py-3 font-medium">Coordinates</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-5 py-3 font-medium text-right">GPS &amp; Simulation</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {vehicles.map((v) => {
                  const assignedOrder = orders.find(
                    (o) => o.vehicleId === v.id && !['DELIVERED', 'CANCELLED', 'FAILED'].includes(o.status),
                  );
                  return (
                    <tr key={v.id} className="hover:bg-slate-50/60">
                      <td className="px-5 py-3">
                        <p className="font-mono font-semibold text-slate-900">{v.registrationNumber}</p>
                        {v.isSimulated && (
                          <span className="font-mono text-[10px] font-semibold text-amber-700">DEMO SIMULATION</span>
                        )}
                        {assignedOrder && (
                          <p className="text-[11px] text-sky-700">Order {assignedOrder.id}</p>
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-700">
                        <p>{v.vehicleType}</p>
                        <p className="text-slate-500">{v.driverName}</p>
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-slate-800">{v.capacity.toLocaleString()}</td>
                      <td className="px-4 py-3 font-mono text-slate-600">
                        <p>
                          {v.currentLatitude.toFixed(4)}, {v.currentLongitude.toFixed(4)}
                        </p>
                        <p className="text-[11px] text-slate-400">
                          {new Date(v.lastLocationUpdate).toLocaleTimeString()}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <select
                          value={v.status}
                          disabled={busy}
                          onChange={async (e) => {
                            setBusy(true);
                            setError(null);
                            try {
                              await api.updateVehicle(v.id, { status: e.target.value as VehicleStatus });
                              await onRefresh();
                            } catch (err) {
                              setError(err instanceof Error ? err.message : 'Failed to update vehicle status.');
                            } finally {
                              setBusy(false);
                            }
                          }}
                          className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                        >
                          <option value="AVAILABLE">AVAILABLE</option>
                          <option value="ASSIGNED">ASSIGNED</option>
                          <option value="IN_TRANSIT">IN_TRANSIT</option>
                          <option value="DELIVERED">DELIVERED</option>
                          <option value="MAINTENANCE">MAINTENANCE</option>
                        </select>
                      </td>
                      <td className="px-5 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleSimulateStep(v.id)}
                            className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                          >
                            <Play className="h-3 w-3" />
                            Simulate GPS
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleBrowserGeolocation(v.id)}
                            className="inline-flex items-center gap-1 rounded border border-sky-300 bg-sky-50 px-2.5 py-1 text-[11px] font-medium text-sky-800 hover:bg-sky-100"
                          >
                            <LocateFixed className="h-3 w-3" />
                            Use My GPS
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        <DisasterMap
          disasters={disasters}
          affectedAreas={affectedAreas}
          warehouses={warehouses}
          vehicles={vehicles}
          orders={orders}
          tileUrl={tileUrl}
          heightClass="h-[360px]"
        />
      </div>
    );
  }

  // ---------------- ROUTE OPTIMISATION MODE ----------------
  const previewOverlay: PreviewRouteOverlay | null = routeResult
    ? {
        geometry: routeResult.selectedRoute.routeGeometry,
        isEstimated: routeResult.selectedRoute.isEstimated,
        label: `${routeResult.selectedRoute.distanceKm} km · ${routeResult.selectedRoute.estimatedDurationMin} min`,
      }
    : null;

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

      <form onSubmit={handleOptimiseRoute} className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Compass className="h-4 w-4 text-sky-700" />
          <h2 className="font-display text-base font-semibold text-slate-900">
            OSRM Route Optimisation &amp; Risk Evaluation
          </h2>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <label className="block text-xs font-medium text-slate-700">Origin Warehouse</label>
            <select
              required
              value={effectiveRouteWarehouseId}
              onChange={(e) => setRouteWarehouseId(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              {warehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Destination Village</label>
            <select
              required
              value={effectiveRouteAreaId}
              onChange={(e) => setRouteAreaId(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              {affectedAreas.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.areaName} ({a.priority})
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-end">
            <button
              type="submit"
              disabled={busy || warehouses.length === 0 || affectedAreas.length === 0}
              className="w-full rounded-lg bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
            >
              {busy ? 'Calculating OSRM & Weather Risk...' : 'Calculate Optimal Route'}
            </button>
          </div>
        </div>
      </form>

      {routeResult && (
        <div className="space-y-4">
          {routeResult.osrmUnavailable && routeResult.osrmError && (
            <div className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-900">
              {routeResult.osrmError}
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs text-slate-500">Distance</p>
              <p className="mt-1 font-mono text-xl font-bold text-slate-900">
                {routeResult.selectedRoute.distanceKm} km
              </p>
              <p className="text-[11px] text-slate-500">
                {routeResult.selectedRoute.isEstimated ? 'Estimated Haversine' : routeResult.selectedRoute.routingProvider}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs text-slate-500">Estimated Duration</p>
              <p className="mt-1 font-mono text-xl font-bold text-slate-900">
                {routeResult.selectedRoute.estimatedDurationMin} min
              </p>
              <p className="text-[11px] text-slate-500">
                {routeResult.routeAlternatives.length} route option(s) evaluated
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs text-slate-500">Deterministic Risk Score</p>
              <p className="mt-1 font-mono text-xl font-bold text-orange-700">
                {routeResult.selectedRoute.riskScore} / 100
              </p>
              <p className="text-[11px] text-slate-500">
                Weather: {routeResult.weatherObserved.riskLevel} ({routeResult.weatherObserved.weatherCondition})
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs text-slate-500">Recommended Vehicle</p>
              <p className="mt-1 font-mono text-sm font-bold text-slate-900">
                {routeResult.recommendedVehicle?.registrationNumber || 'None AVAILABLE'}
              </p>
              <p className="text-[11px] text-slate-500">
                {routeResult.recommendedVehicle
                  ? `${routeResult.recommendedVehicle.vehicleType} (Cap ${routeResult.recommendedVehicle.capacity})`
                  : 'Dispatch blocked until vehicle available'}
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-2">
            <h3 className="font-display text-sm font-semibold text-slate-900">Agent 4 Route &amp; Risk Explanation</h3>
            <p className="text-sm text-slate-700">{routeResult.explanation}</p>
            <ul className="space-y-1 pt-1 text-xs text-amber-800">
              {routeResult.selectedRoute.warnings.map((w, idx) => (
                <li key={idx}>• {w}</li>
              ))}
            </ul>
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
        heightClass="h-[420px]"
        previewRoute={previewOverlay}
      />
    </div>
  );
}

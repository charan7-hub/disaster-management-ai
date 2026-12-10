import { useState, type FormEvent } from 'react';
import { CloudRain, MapPin, Plus, RefreshCw, ShieldAlert, Thermometer, Wind } from 'lucide-react';
import { api } from '../../lib/api';
import { CoordinatePickerControl } from '../CoordinatePickerControl';
import type {
  AffectedAreaRecord,
  DisasterEventRecord,
  PriorityLevel,
  ReliefOrderRecord,
  SeverityLevel,
  VehicleRecord,
  WarehouseRecord,
  WeatherRecordItem,
  WeatherThresholds,
} from '../../types/resqnet';

interface DisastersWeatherViewProps {
  mode: 'disasters' | 'weather';
  disasters: DisasterEventRecord[];
  affectedAreas: AffectedAreaRecord[];
  warehouses: WarehouseRecord[];
  vehicles: VehicleRecord[];
  orders: ReliefOrderRecord[];
  tileUrl: string;
  weatherRecords: WeatherRecordItem[];
  thresholds: WeatherThresholds | null;
  onRefresh: () => Promise<void>;
}

const RISK_TEXT_STYLE: Record<SeverityLevel, string> = {
  CRITICAL: 'text-red-700 font-semibold',
  HIGH: 'text-orange-700 font-semibold',
  MODERATE: 'text-amber-700 font-semibold',
  LOW: 'text-emerald-700 font-semibold',
};

export function DisastersWeatherView({
  mode,
  disasters,
  affectedAreas,
  warehouses,
  vehicles,
  orders,
  tileUrl,
  weatherRecords,
  thresholds,
  onRefresh,
}: DisastersWeatherViewProps) {
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Disaster form state
  const [dName, setDName] = useState('');
  const [dType, setDType] = useState('Flood');
  const [dDesc, setDDesc] = useState('');
  const [dSeverity, setDSeverity] = useState<SeverityLevel>('HIGH');
  const [dLat, setDLat] = useState('17.0005');
  const [dLon, setDLon] = useState('81.8040');
  const [dRadius, setDRadius] = useState('15');

  // Affected Area form state
  const [aDisasterId, setADisasterId] = useState(disasters[0]?.id || '');
  const effectiveADisasterId = disasters.some((d) => d.id === aDisasterId)
    ? aDisasterId
    : disasters[0]?.id || '';
  const [aName, setAName] = useState('');
  const [aPop, setAPop] = useState('500');
  const [aPriority, setAPriority] = useState<PriorityLevel>('HIGH');
  const [aLat, setALat] = useState('17.0250');
  const [aLon, setALon] = useState('81.7500');

  // Weather Agent Report
  const [agentReport, setAgentReport] = useState<Record<string, unknown> | null>(null);

  // Weather Intelligence state
  const [wxLocName, setWxLocName] = useState(affectedAreas[0]?.areaName || 'Rajahmundry');
  const [wxLat, setWxLat] = useState(String(affectedAreas[0]?.latitude ?? 17.0005));
  const [wxLon, setWxLon] = useState(String(affectedAreas[0]?.longitude ?? 81.804));
  const [liveWx, setLiveWx] = useState<Awaited<ReturnType<typeof api.fetchLiveWeather>> | null>(null);

  async function handleCreateDisaster(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      await api.createDisaster({
        name: dName,
        disasterType: dType,
        description: dDesc,
        severity: dSeverity,
        latitude: Number(dLat),
        longitude: Number(dLon),
        affectedRadius: Number(dRadius),
      });
      setDName('');
      setDDesc('');
      setFeedback('Disaster event registered in database.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create disaster.');
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateArea(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      await api.createArea({
        disasterId: effectiveADisasterId,
        areaName: aName,
        population: Number(aPop),
        priority: aPriority,
        latitude: Number(aLat),
        longitude: Number(aLon),
      });
      setAName('');
      setFeedback('Affected village/area registered.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to register affected area.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRunWeatherAgent(disasterId: string, areaId: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await api.runWeatherAgent(disasterId, areaId);
      setAgentReport(res.report);
      setFeedback('Weather & Disaster Intelligence Agent completed assessment.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Weather agent execution failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleFetchWeather(name: string, lat: number, lon: number) {
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const result = await api.fetchLiveWeather({ locationName: name, latitude: lat, longitude: lon });
      setLiveWx(result);
      setFeedback(`Open-Meteo data retrieved for ${name} (${result.source}).`);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch weather.');
    } finally {
      setBusy(false);
    }
  }

  if (mode === 'disasters') {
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

        <div className="grid gap-6 lg:grid-cols-2">
          {/* Register Disaster */}
          <form onSubmit={handleCreateDisaster} className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-red-600" />
              <h2 className="font-display text-base font-semibold text-slate-900">Register Disaster Event</h2>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700">Event Name</label>
                <input
                  required
                  value={dName}
                  onChange={(e) => setDName(e.target.value)}
                  placeholder="Krishna Basin Flash Flood"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-sky-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Type</label>
                <select
                  value={dType}
                  onChange={(e) => setDType(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-sky-600 focus:outline-none"
                >
                  <option value="Flood">Flood</option>
                  <option value="Cyclone">Cyclone</option>
                  <option value="Heavy Rainfall">Heavy Rainfall</option>
                  <option value="Extreme Heat">Extreme Heat</option>
                  <option value="Landslide">Landslide</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Severity</label>
                <select
                  value={dSeverity}
                  onChange={(e) => setDSeverity(e.target.value as SeverityLevel)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-sky-600 focus:outline-none"
                >
                  <option value="CRITICAL">CRITICAL</option>
                  <option value="HIGH">HIGH</option>
                  <option value="MODERATE">MODERATE</option>
                  <option value="LOW">LOW</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Latitude</label>
                <input
                  type="number"
                  step="any"
                  required
                  value={dLat}
                  onChange={(e) => setDLat(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Longitude</label>
                <input
                  type="number"
                  step="any"
                  required
                  value={dLon}
                  onChange={(e) => setDLon(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Hazard Radius (km)</label>
                <input
                  type="number"
                  step="0.5"
                  min="1"
                  required
                  value={dRadius}
                  onChange={(e) => setDRadius(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700">Situation Summary</label>
                <textarea
                  rows={2}
                  required
                  value={dDesc}
                  onChange={(e) => setDDesc(e.target.value)}
                  placeholder="Describe river levels, access disruption, and immediate impact."
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-sky-600 focus:outline-none"
                />
              </div>
            </div>

            <CoordinatePickerControl
              entityLabel="Disaster Epicenter"
              lat={dLat}
              lon={dLon}
              onPick={(la, lo) => {
                setDLat(la);
                setDLon(lo);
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
              Create Disaster Event
            </button>
          </form>

          {/* Register Affected Village */}
          <form onSubmit={handleCreateArea} className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex items-center gap-2">
              <MapPin className="h-4 w-4 text-orange-600" />
              <h2 className="font-display text-base font-semibold text-slate-900">Register Affected Village / Zone</h2>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700">Linked Disaster</label>
                <select
                  required
                  value={effectiveADisasterId}
                  onChange={(e) => setADisasterId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  {disasters.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} ({d.severity})
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700">Village / Area Name</label>
                <input
                  required
                  value={aName}
                  onChange={(e) => setAName(e.target.value)}
                  placeholder="Rampur North Settlement"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Affected Population</label>
                <input
                  type="number"
                  min="1"
                  required
                  value={aPop}
                  onChange={(e) => setAPop(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Priority</label>
                <select
                  value={aPriority}
                  onChange={(e) => setAPriority(e.target.value as PriorityLevel)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="CRITICAL">CRITICAL</option>
                  <option value="HIGH">HIGH</option>
                  <option value="MEDIUM">MEDIUM</option>
                  <option value="LOW">LOW</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Latitude</label>
                <input
                  type="number"
                  step="any"
                  required
                  value={aLat}
                  onChange={(e) => setALat(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Longitude</label>
                <input
                  type="number"
                  step="any"
                  required
                  value={aLon}
                  onChange={(e) => setALon(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                />
              </div>
            </div>

            <CoordinatePickerControl
              entityLabel="Affected Village"
              lat={aLat}
              lon={aLon}
              onPick={(la, lo) => {
                setALat(la);
                setALon(lo);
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
              disabled={busy || disasters.length === 0}
              className="inline-flex items-center gap-2 rounded-lg bg-sky-700 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-800 disabled:opacity-60"
            >
              <Plus className="h-3.5 w-3.5" />
              Register Affected Village
            </button>
          </form>
        </div>

        {/* Agent 1 Output Preview */}
        {agentReport && (
          <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-5 space-y-2">
            <h3 className="font-display text-sm font-semibold text-slate-900">
              Agent 1 Output · Weather &amp; Disaster Intelligence ({String(agentReport.locationName || '')})
            </h3>
            <p className="text-sm text-slate-800">{String(agentReport.riskAssessment || '')}</p>
            <p className="text-xs text-slate-600">
              Recommended Priority: <strong>{String(agentReport.recommendedPriority || '')}</strong> ·{' '}
              Distance from epicenter: <span className="font-mono">{String(agentReport.distanceFromDisasterEpicenterKm || 0)} km</span>
            </p>
          </div>
        )}

        {/* Active Disasters & Affected Areas Tables */}
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="border-b border-slate-200 px-5 py-3.5">
            <h3 className="font-display text-sm font-semibold text-slate-900">
              Registered Disaster Events ({disasters.length})
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500">
                <tr>
                  <th className="px-5 py-3 font-medium">Event</th>
                  <th className="px-4 py-3 font-medium">Type</th>
                  <th className="px-4 py-3 font-medium">Severity</th>
                  <th className="px-4 py-3 font-medium">Coordinates &amp; Radius</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-5 py-3 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {disasters.map((d) => (
                  <tr key={d.id} className="hover:bg-slate-50/60">
                    <td className="px-5 py-3">
                      <p className="font-medium text-slate-900">{d.name}</p>
                      <p className="max-w-md truncate text-slate-500">{d.description}</p>
                    </td>
                    <td className="px-4 py-3 text-slate-700">{d.disasterType}</td>
                    <td className={`px-4 py-3 ${RISK_TEXT_STYLE[d.severity]}`}>{d.severity}</td>
                    <td className="px-4 py-3 font-mono text-slate-600">
                      {d.latitude.toFixed(4)}, {d.longitude.toFixed(4)} · {d.affectedRadius} km
                    </td>
                    <td className="px-4 py-3 font-medium text-slate-800">{d.status}</td>
                    <td className="px-5 py-3 text-right">
                      <select
                        value={d.status}
                        disabled={busy}
                        onChange={async (e) => {
                          setBusy(true);
                          setError(null);
                          try {
                            await api.updateDisasterStatus(d.id, e.target.value as 'ACTIVE' | 'CONTAINED' | 'RESOLVED');
                            await onRefresh();
                          } catch (err) {
                            setError(err instanceof Error ? err.message : 'Failed to update disaster status.');
                          } finally {
                            setBusy(false);
                          }
                        }}
                        className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                      >
                        <option value="ACTIVE">ACTIVE</option>
                        <option value="CONTAINED">CONTAINED</option>
                        <option value="RESOLVED">RESOLVED</option>
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="border-b border-slate-200 px-5 py-3.5">
            <h3 className="font-display text-sm font-semibold text-slate-900">
              Affected Villages &amp; Settlements ({affectedAreas.length})
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500">
                <tr>
                  <th className="px-5 py-3 font-medium">Village / Zone</th>
                  <th className="px-4 py-3 font-medium text-right">Population</th>
                  <th className="px-4 py-3 font-medium">Priority</th>
                  <th className="px-4 py-3 font-medium">Coordinates</th>
                  <th className="px-5 py-3 font-medium text-right">AI Weather &amp; Risk Assessment</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {affectedAreas.map((a) => (
                  <tr key={a.id} className="hover:bg-slate-50/60">
                    <td className="px-5 py-3 font-medium text-slate-900">{a.areaName}</td>
                    <td className="px-4 py-3 text-right font-mono text-slate-700">{a.population.toLocaleString()}</td>
                    <td className="px-4 py-3 font-medium text-slate-800">{a.priority}</td>
                    <td className="px-4 py-3 font-mono text-slate-600">
                      {a.latitude.toFixed(4)}, {a.longitude.toFixed(4)}
                    </td>
                    <td className="px-5 py-3 text-right">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleRunWeatherAgent(a.disasterId, a.id)}
                        className="rounded-md border border-sky-300 bg-sky-50 px-3 py-1.5 text-xs font-medium text-sky-800 hover:bg-sky-100 disabled:opacity-60"
                      >
                        Run Weather Agent
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  // ---------------- WEATHER INTELLIGENCE MODE ----------------
  const quickLocations = [
    ...affectedAreas.map((a) => ({ label: a.areaName, lat: a.latitude, lon: a.longitude })),
    ...warehouses.map((w) => ({ label: w.name, lat: w.latitude, lon: w.longitude })),
  ];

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

      {/* Fetch Live Open-Meteo Telemetry */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Live Open-Meteo Weather Intelligence
            </h2>
            <p className="text-xs text-slate-500">
              Retrieves current observations and 12-hour hourly forecasts, then classifies risk and persists records.
            </p>
          </div>
          {thresholds && (
            <span className="font-mono text-[11px] text-slate-500">
              Thresholds · High ≥ {thresholds.rainfallHighMm}mm / {thresholds.windHighKmh}km/h · Critical ≥{' '}
              {thresholds.rainfallCriticalMm}mm / {thresholds.windCriticalKmh}km/h
            </span>
          )}
        </div>

        {/* Quick-select monitored points */}
        {quickLocations.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {quickLocations.map((loc) => (
              <button
                key={loc.label}
                type="button"
                disabled={busy}
                onClick={() => {
                  setWxLocName(loc.label);
                  setWxLat(String(loc.lat));
                  setWxLon(String(loc.lon));
                  void handleFetchWeather(loc.label, loc.lat, loc.lon);
                }}
                className="rounded-md border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
              >
                {loc.label}
              </button>
            ))}
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleFetchWeather(wxLocName, Number(wxLat), Number(wxLon));
          }}
          className="grid gap-3 sm:grid-cols-4"
        >
          <input
            required
            value={wxLocName}
            onChange={(e) => setWxLocName(e.target.value)}
            placeholder="Location name"
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <input
            type="number"
            step="any"
            required
            value={wxLat}
            onChange={(e) => setWxLat(e.target.value)}
            placeholder="Latitude"
            className="rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
          />
          <input
            type="number"
            step="any"
            required
            value={wxLon}
            onChange={(e) => setWxLon(e.target.value)}
            placeholder="Longitude"
            className="rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
          />
          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-sky-700 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-800 disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} />
            Fetch Live Weather
          </button>
        </form>
      </div>

      {/* Live Observation + Forecast Separation */}
      {liveWx && (
        <div className="space-y-4">
          {liveWx.isStale && liveWx.error && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs font-medium text-amber-900">
              {liveWx.error}
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>Observed Temperature</span>
                <Thermometer className="h-4 w-4 text-orange-600" />
              </div>
              <p className="mt-2 font-mono text-2xl font-bold text-slate-900">{liveWx.observed.temperature} °C</p>
              <p className="mt-1 text-xs text-slate-500">{liveWx.observed.weatherCondition}</p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>Observed Rainfall</span>
                <CloudRain className="h-4 w-4 text-sky-700" />
              </div>
              <p className="mt-2 font-mono text-2xl font-bold text-slate-900">{liveWx.observed.rainfall} mm</p>
              <p className="mt-1 text-xs text-slate-500">Humidity {liveWx.observed.humidity}%</p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>Observed Wind Speed</span>
                <Wind className="h-4 w-4 text-slate-700" />
              </div>
              <p className="mt-2 font-mono text-2xl font-bold text-slate-900">{liveWx.observed.windSpeed} km/h</p>
              <p className="mt-1 text-xs text-slate-500">Source: {liveWx.source}</p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs text-slate-500">Classified Weather Risk</p>
              <p className={`mt-2 font-display text-2xl font-bold ${RISK_TEXT_STYLE[liveWx.observed.riskLevel]}`}>
                {liveWx.observed.riskLevel}
              </p>
              <p className="mt-1 font-mono text-[11px] text-slate-500">
                {new Date(liveWx.observed.observedAt).toLocaleString()}
              </p>
            </div>
          </div>

          {liveWx.hourlyForecast.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
              <div className="border-b border-slate-200 px-5 py-3 flex items-center justify-between">
                <h3 className="font-display text-sm font-semibold text-slate-900">
                  12-Hour Hourly Forecast (Model Projection — Distinct from Current Observation)
                </h3>
                <span className="text-xs text-slate-500">Open-Meteo Hourly</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5 font-medium">Hour</th>
                      <th className="px-4 py-2.5 font-medium text-right">Temp (°C)</th>
                      <th className="px-4 py-2.5 font-medium text-right">Rain (mm)</th>
                      <th className="px-4 py-2.5 font-medium text-right">Wind (km/h)</th>
                      <th className="px-4 py-2.5 font-medium text-right">Humidity</th>
                      <th className="px-4 py-2.5 font-medium">Forecast Risk</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono">
                    {liveWx.hourlyForecast.map((h) => (
                      <tr key={h.time}>
                        <td className="px-4 py-2 text-slate-700">{new Date(h.time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</td>
                        <td className="px-4 py-2 text-right text-slate-800">{h.temperature}</td>
                        <td className="px-4 py-2 text-right text-slate-800">{h.rainfall}</td>
                        <td className="px-4 py-2 text-right text-slate-800">{h.windSpeed}</td>
                        <td className="px-4 py-2 text-right text-slate-800">{h.humidity}%</td>
                        <td className={`px-4 py-2 font-sans ${RISK_TEXT_STYLE[h.riskLevel]}`}>{h.riskLevel}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Stored Weather History */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="border-b border-slate-200 px-5 py-3.5">
          <h3 className="font-display text-sm font-semibold text-slate-900">
            Stored Weather Observations ({weatherRecords.length})
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-500">
              <tr>
                <th className="px-5 py-3 font-medium">Location</th>
                <th className="px-4 py-3 font-medium">Condition</th>
                <th className="px-4 py-3 font-medium text-right">Temp / Rain / Wind</th>
                <th className="px-4 py-3 font-medium">Risk</th>
                <th className="px-4 py-3 font-medium">Source</th>
                <th className="px-5 py-3 font-medium text-right">Observed At</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {weatherRecords.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-8 text-center text-slate-500">
                    No weather records stored yet. Select a location above to fetch live Open-Meteo data.
                  </td>
                </tr>
              ) : (
                weatherRecords.map((w) => (
                  <tr key={w.id} className="hover:bg-slate-50/60">
                    <td className="px-5 py-3 font-medium text-slate-900">{w.locationName}</td>
                    <td className="px-4 py-3 text-slate-700">{w.weatherCondition}</td>
                    <td className="px-4 py-3 text-right font-mono text-slate-700">
                      {w.temperature}°C · {w.rainfall}mm · {w.windSpeed}km/h
                    </td>
                    <td className={`px-4 py-3 ${RISK_TEXT_STYLE[w.riskLevel]}`}>{w.riskLevel}</td>
                    <td className="px-4 py-3 text-slate-600">{w.source}</td>
                    <td className="px-5 py-3 text-right font-mono text-slate-500">
                      {new Date(w.observedAt).toLocaleString()}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

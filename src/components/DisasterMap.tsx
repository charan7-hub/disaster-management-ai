import { Fragment, useMemo, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Circle, MapContainer, Marker, Polyline, Popup, TileLayer, useMapEvents } from 'react-leaflet';
import type {
  AffectedAreaRecord,
  DisasterEventRecord,
  ReliefOrderRecord,
  RouteGeometry,
  VehicleRecord,
  WarehouseRecord,
} from '../types/resqnet';

function makeMarkerIcon(color: string, label: string, shape: 'circle' | 'square' | 'triangle'): L.DivIcon {
  const inner =
    shape === 'square'
      ? `<rect x="4" y="4" width="20" height="20" rx="5" fill="${color}" stroke="#ffffff" stroke-width="2.5"/>`
      : shape === 'triangle'
        ? `<polygon points="14,3 25,24 3,24" fill="${color}" stroke="#ffffff" stroke-width="2.2"/>`
        : `<circle cx="14" cy="14" r="10" fill="${color}" stroke="#ffffff" stroke-width="2.5"/>`;

  return L.divIcon({
    className: 'resqnet-map-marker',
    html: `<div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-50%);">
      <svg width="28" height="28" viewBox="0 0 28 28" style="filter:drop-shadow(0 2px 4px rgba(15,23,42,0.28))">${inner}</svg>
      <span style="margin-top:2px;background:#ffffff;color:#0f172a;border:1px solid #cbd5e1;border-radius:4px;padding:1px 5px;font-size:10px;font-weight:600;white-space:nowrap;box-shadow:0 1px 2px rgba(15,23,42,0.08);">${label}</span>
    </div>`,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
  });
}

export interface PreviewRouteOverlay {
  geometry: RouteGeometry;
  isEstimated: boolean;
  label: string;
}

export interface PickedCoordinates {
  lat: number;
  lon: number;
  label?: string;
}

function MapClickCatcher({ onPick }: { onPick: (lat: number, lon: number) => void }) {
  useMapEvents({
    click(e) {
      onPick(Number(e.latlng.lat.toFixed(5)), Number(e.latlng.lng.toFixed(5)));
    },
  });
  return null;
}

interface DisasterMapProps {
  disasters: DisasterEventRecord[];
  affectedAreas: AffectedAreaRecord[];
  warehouses: WarehouseRecord[];
  vehicles: VehicleRecord[];
  orders: ReliefOrderRecord[];
  tileUrl?: string;
  heightClass?: string;
  previewRoute?: PreviewRouteOverlay | null;
  onPickCoordinates?: (lat: number, lon: number) => void;
  pickedCoordinates?: PickedCoordinates | null;
}

export function DisasterMap({
  disasters,
  affectedAreas,
  warehouses,
  vehicles,
  orders,
  tileUrl = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  heightClass = 'h-[460px]',
  previewRoute = null,
  onPickCoordinates,
  pickedCoordinates = null,
}: DisasterMapProps) {
  const [showDisasters, setShowDisasters] = useState(true);
  const [showAreas, setShowAreas] = useState(true);
  const [showWarehouses, setShowWarehouses] = useState(true);
  const [showVehicles, setShowVehicles] = useState(true);
  const [showRoutes, setShowRoutes] = useState(true);

  const center = useMemo<[number, number]>(() => {
    if (disasters.length > 0) return [disasters[0].latitude, disasters[0].longitude];
    if (affectedAreas.length > 0) return [affectedAreas[0].latitude, affectedAreas[0].longitude];
    if (warehouses.length > 0) return [warehouses[0].latitude, warehouses[0].longitude];
    return [17.0005, 81.804];
  }, [disasters, affectedAreas, warehouses]);

  const icons = useMemo(
    () => ({
      disaster: makeMarkerIcon('#dc2626', 'Hazard', 'triangle'),
      areaCritical: makeMarkerIcon('#ea580c', 'Village', 'circle'),
      areaNormal: makeMarkerIcon('#d97706', 'Village', 'circle'),
      warehouse: makeMarkerIcon('#0284c7', 'Depot', 'square'),
      vehicleAvailable: makeMarkerIcon('#16a34a', 'Unit', 'circle'),
      vehicleBusy: makeMarkerIcon('#0f172a', 'Active', 'circle'),
      pickedPin: makeMarkerIcon('#0f172a', 'Selected', 'triangle'),
    }),
    [],
  );

  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50/70 px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { label: 'Disasters', active: showDisasters, toggle: () => setShowDisasters((v) => !v), dot: 'bg-red-600' },
            { label: 'Villages', active: showAreas, toggle: () => setShowAreas((v) => !v), dot: 'bg-orange-600' },
            { label: 'Warehouses', active: showWarehouses, toggle: () => setShowWarehouses((v) => !v), dot: 'bg-sky-600' },
            { label: 'Vehicles', active: showVehicles, toggle: () => setShowVehicles((v) => !v), dot: 'bg-emerald-600' },
            { label: 'Routes', active: showRoutes, toggle: () => setShowRoutes((v) => !v), dot: 'bg-slate-800' },
          ].map((layer) => (
            <button
              key={layer.label}
              type="button"
              onClick={layer.toggle}
              className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                layer.active
                  ? 'border-slate-300 bg-white text-slate-900 shadow-xs'
                  : 'border-transparent bg-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <span className={`h-2 w-2 rounded-full ${layer.dot}`} />
              {layer.label}
            </button>
          ))}
        </div>
        <span className="text-xs text-slate-500">
          OpenStreetMap · Live Operational Layer
        </span>
      </div>

      <div className={`relative w-full ${heightClass} ${onPickCoordinates ? 'cursor-crosshair' : ''}`}>
        <MapContainer center={center} zoom={9} scrollWheelZoom className="h-full w-full">
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
            url={tileUrl}
            maxZoom={19}
          />
          {onPickCoordinates && <MapClickCatcher onPick={onPickCoordinates} />}

          {showDisasters &&
            disasters.map((d) => (
              <Fragment key={d.id}>
                <Circle
                  center={[d.latitude, d.longitude]}
                  radius={d.affectedRadius * 1000}
                  pathOptions={{
                    color: d.severity === 'CRITICAL' ? '#dc2626' : '#ea580c',
                    fillColor: d.severity === 'CRITICAL' ? '#dc2626' : '#ea580c',
                    fillOpacity: 0.12,
                    weight: 1.5,
                  }}
                />
                <Marker position={[d.latitude, d.longitude]} icon={icons.disaster}>
                  <Popup>
                    <div className="min-w-[200px] space-y-1 text-xs">
                      <p className="font-semibold text-slate-900">{d.name}</p>
                      <p className="text-slate-600">
                        {d.disasterType} · {d.severity} · {d.status}
                      </p>
                      <p className="font-mono text-[11px] text-slate-500">
                        {d.latitude.toFixed(4)}, {d.longitude.toFixed(4)} · Radius {d.affectedRadius} km
                      </p>
                    </div>
                  </Popup>
                </Marker>
              </Fragment>
            ))}

          {showAreas &&
            affectedAreas.map((a) => (
              <Marker
                key={a.id}
                position={[a.latitude, a.longitude]}
                icon={a.priority === 'CRITICAL' ? icons.areaCritical : icons.areaNormal}
              >
                <Popup>
                  <div className="min-w-[190px] space-y-1 text-xs">
                    <p className="font-semibold text-slate-900">{a.areaName}</p>
                    <p className="text-slate-600">
                      Priority: {a.priority} · Population: {a.population.toLocaleString()}
                    </p>
                    <p className="font-mono text-[11px] text-slate-500">
                      {a.latitude.toFixed(4)}, {a.longitude.toFixed(4)}
                    </p>
                  </div>
                </Popup>
              </Marker>
            ))}

          {showWarehouses &&
            warehouses.map((w) => (
              <Marker key={w.id} position={[w.latitude, w.longitude]} icon={icons.warehouse}>
                <Popup>
                  <div className="min-w-[190px] space-y-1 text-xs">
                    <p className="font-semibold text-slate-900">{w.name}</p>
                    <p className="text-slate-600">{w.address}</p>
                    <p className="font-mono text-[11px] text-slate-500">
                      Status: {w.status} · {w.latitude.toFixed(4)}, {w.longitude.toFixed(4)}
                    </p>
                  </div>
                </Popup>
              </Marker>
            ))}

          {showVehicles &&
            vehicles.map((v) => (
              <Marker
                key={v.id}
                position={[v.currentLatitude, v.currentLongitude]}
                icon={v.status === 'AVAILABLE' ? icons.vehicleAvailable : icons.vehicleBusy}
              >
                <Popup>
                  <div className="min-w-[200px] space-y-1 text-xs">
                    <p className="font-semibold text-slate-900">
                      {v.registrationNumber} {v.isSimulated ? '(DEMO SIMULATION)' : ''}
                    </p>
                    <p className="text-slate-600">
                      {v.vehicleType} · Driver: {v.driverName}
                    </p>
                    <p className="font-mono text-[11px] text-slate-500">
                      {v.status} · Cap {v.capacity} · {v.currentLatitude.toFixed(4)},{' '}
                      {v.currentLongitude.toFixed(4)}
                    </p>
                  </div>
                </Popup>
              </Marker>
            ))}

          {showRoutes &&
            orders.flatMap((o) =>
              o.routes
                .filter((r) => r.routeGeometry.coordinates.length >= 2)
                .map((r) => (
                  <Polyline
                    key={r.id}
                    positions={r.routeGeometry.coordinates.map(([lon, lat]) => [lat, lon] as [number, number])}
                    pathOptions={{
                      color: r.isEstimated ? '#d97706' : '#0284c7',
                      weight: 4,
                      opacity: 0.85,
                      dashArray: r.isEstimated ? '8 6' : undefined,
                    }}
                  >
                    <Popup>
                      <div className="min-w-[210px] space-y-1 text-xs">
                        <p className="font-semibold text-slate-900">
                          {o.warehouse?.name} → {o.destinationArea?.areaName}
                        </p>
                        <p className="text-slate-600">
                          {r.distance} km · {r.estimatedDuration} min · Risk {r.riskScore}/100
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {r.isEstimated ? 'Estimated fallback corridor' : `Calculated via ${r.routingProvider}`}
                        </p>
                      </div>
                    </Popup>
                  </Polyline>
                )),
            )}

          {showRoutes && previewRoute && previewRoute.geometry.coordinates.length >= 2 && (
            <Polyline
              positions={previewRoute.geometry.coordinates.map(([lon, lat]) => [lat, lon] as [number, number])}
              pathOptions={{
                color: previewRoute.isEstimated ? '#ea580c' : '#0f172a',
                weight: 5,
                opacity: 0.9,
                dashArray: previewRoute.isEstimated ? '8 6' : undefined,
              }}
            >
              <Popup>
                <div className="text-xs font-medium text-slate-900">{previewRoute.label}</div>
              </Popup>
            </Polyline>
          )}

          {pickedCoordinates && (
            <Marker position={[pickedCoordinates.lat, pickedCoordinates.lon]} icon={icons.pickedPin}>
              <Popup>
                <div className="text-xs space-y-1">
                  <p className="font-semibold text-slate-900">{pickedCoordinates.label || 'Picked Coordinates'}</p>
                  <p className="font-mono text-slate-600 tabular-nums">
                    {pickedCoordinates.lat.toFixed(5)}, {pickedCoordinates.lon.toFixed(5)}
                  </p>
                </div>
              </Popup>
            </Marker>
          )}
        </MapContainer>
      </div>
    </div>
  );
}

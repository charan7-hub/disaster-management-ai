import { useState } from 'react';
import { Crosshair, X } from 'lucide-react';
import { DisasterMap } from './DisasterMap';
import type {
  AffectedAreaRecord,
  DisasterEventRecord,
  ReliefOrderRecord,
  VehicleRecord,
  WarehouseRecord,
} from '../types/resqnet';

interface CoordinatePickerControlProps {
  entityLabel: string;
  lat: string;
  lon: string;
  onPick: (lat: string, lon: string) => void;
  disasters: DisasterEventRecord[];
  affectedAreas: AffectedAreaRecord[];
  warehouses: WarehouseRecord[];
  vehicles: VehicleRecord[];
  orders: ReliefOrderRecord[];
  tileUrl: string;
}

export function CoordinatePickerControl({
  entityLabel,
  lat,
  lon,
  onPick,
  disasters,
  affectedAreas,
  warehouses,
  vehicles,
  orders,
  tileUrl,
}: CoordinatePickerControlProps) {
  const [open, setOpen] = useState(false);

  const parsedLat = Number(lat);
  const parsedLon = Number(lon);
  const hasValid = Number.isFinite(parsedLat) && Number.isFinite(parsedLon);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
            open
              ? 'border-sky-700 bg-sky-50 text-sky-900'
              : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
          }`}
        >
          {open ? <X className="h-3.5 w-3.5" /> : <Crosshair className="h-3.5 w-3.5 text-sky-700" />}
          {open ? 'Hide Map Picker' : 'Pick on Map'}
        </button>

        {open && (
          <span className="font-mono text-[11px] text-slate-600 tabular-nums">
            Click map to set {entityLabel} coordinates{hasValid ? ` · ${parsedLat.toFixed(5)}, ${parsedLon.toFixed(5)}` : ''}
          </span>
        )}
      </div>

      {open && (
        <DisasterMap
          disasters={disasters}
          affectedAreas={affectedAreas}
          warehouses={warehouses}
          vehicles={vehicles}
          orders={orders}
          tileUrl={tileUrl}
          heightClass="h-[260px]"
          pickedCoordinates={hasValid ? { lat: parsedLat, lon: parsedLon, label: entityLabel } : null}
          onPickCoordinates={(pickedLat, pickedLon) => {
            onPick(String(pickedLat), String(pickedLon));
          }}
        />
      )}
    </div>
  );
}

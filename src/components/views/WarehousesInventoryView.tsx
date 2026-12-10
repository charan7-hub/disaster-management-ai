import { useState, type FormEvent } from 'react';
import { AlertTriangle, Minus, Package, Plus, Warehouse } from 'lucide-react';
import { api } from '../../lib/api';
import { CoordinatePickerControl } from '../CoordinatePickerControl';
import type {
  AffectedAreaRecord,
  DisasterEventRecord,
  InventoryRecord,
  ReliefOrderRecord,
  VehicleRecord,
  WarehouseRecord,
} from '../../types/resqnet';

interface WarehousesInventoryViewProps {
  mode: 'warehouses' | 'inventory';
  disasters: DisasterEventRecord[];
  affectedAreas: AffectedAreaRecord[];
  warehouses: WarehouseRecord[];
  inventory: InventoryRecord[];
  vehicles: VehicleRecord[];
  orders: ReliefOrderRecord[];
  tileUrl: string;
  onRefresh: () => Promise<void>;
}

export function WarehousesInventoryView({
  mode,
  disasters,
  affectedAreas,
  warehouses,
  inventory,
  vehicles,
  orders,
  tileUrl,
  onRefresh,
}: WarehousesInventoryViewProps) {
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [imgFailed, setImgFailed] = useState(false);

  // Warehouse form
  const [whName, setWhName] = useState('');
  const [whAddress, setWhAddress] = useState('');
  const [whLat, setWhLat] = useState('16.5062');
  const [whLon, setWhLon] = useState('80.6480');

  // Inventory form & filter
  const [whFilter, setWhFilter] = useState<string>('ALL');
  const [shortageOnly, setShortageOnly] = useState(false);
  const [invWarehouseId, setInvWarehouseId] = useState(warehouses[0]?.id || '');
  const effectiveWhFilter =
    whFilter === 'ALL' || warehouses.some((w) => w.id === whFilter) ? whFilter : 'ALL';
  const effectiveInvWarehouseId = warehouses.some((w) => w.id === invWarehouseId)
    ? invWarehouseId
    : warehouses[0]?.id || '';
  const [supplyName, setSupplyName] = useState('Food Packets');
  const [category, setCategory] = useState('Food');
  const [qtyAvail, setQtyAvail] = useState('500');
  const [unit, setUnit] = useState('packets');
  const [minStock, setMinStock] = useState('150');

  async function handleCreateWarehouse(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      await api.createWarehouse({
        name: whName,
        address: whAddress,
        latitude: Number(whLat),
        longitude: Number(whLon),
      });
      setWhName('');
      setWhAddress('');
      setFeedback('Warehouse added to logistics network.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create warehouse.');
    } finally {
      setBusy(false);
    }
  }

  async function handleUpsertInventory(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      await api.upsertInventory({
        warehouseId: effectiveInvWarehouseId,
        supplyName,
        category,
        quantityAvailable: Number(qtyAvail),
        unit,
        minimumStock: Number(minStock),
      });
      setFeedback(`Updated stock record for ${supplyName}.`);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Inventory update failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleAdjust(id: string, delta: number) {
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      await api.adjustInventory(id, delta);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Inventory adjustment failed.');
    } finally {
      setBusy(false);
    }
  }

  if (mode === 'warehouses') {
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

        <div className="grid gap-6 lg:grid-cols-12 items-stretch">
          <div className="lg:col-span-5 overflow-hidden rounded-xl border border-slate-200 bg-white">
            {!imgFailed ? (
              <img
                src="/src/assets/images/warehouse_supply_depot_1796891732774.jpg"
                alt="Emergency relief warehouse supply depot"
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className="h-full min-h-[220px] w-full object-cover"
              />
            ) : (
              <div className="flex h-full min-h-[220px] flex-col items-center justify-center bg-slate-100 p-6 text-center">
                <Warehouse className="h-8 w-8 text-sky-700" />
                <p className="mt-2 text-sm font-semibold text-slate-900">Regional Supply Depots</p>
              </div>
            )}
          </div>

          <form
            onSubmit={handleCreateWarehouse}
            className="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-5 space-y-4"
          >
            <div className="flex items-center gap-2">
              <Warehouse className="h-4 w-4 text-sky-700" />
              <h2 className="font-display text-base font-semibold text-slate-900">Register Relief Warehouse</h2>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700">Warehouse Name</label>
                <input
                  required
                  value={whName}
                  onChange={(e) => setWhName(e.target.value)}
                  placeholder="Vijayawada Central Depot"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700">Address</label>
                <input
                  required
                  value={whAddress}
                  onChange={(e) => setWhAddress(e.target.value)}
                  placeholder="Autonagar Logistics Park, Vijayawada"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Latitude</label>
                <input
                  type="number"
                  step="any"
                  required
                  value={whLat}
                  onChange={(e) => setWhLat(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Longitude</label>
                <input
                  type="number"
                  step="any"
                  required
                  value={whLon}
                  onChange={(e) => setWhLon(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                />
              </div>
            </div>

            <CoordinatePickerControl
              entityLabel="Warehouse Depot"
              lat={whLat}
              lon={whLon}
              onPick={(la, lo) => {
                setWhLat(la);
                setWhLon(lo);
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
              Add Warehouse
            </button>
          </form>
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          {warehouses.map((w) => {
            const whItems = inventory.filter((i) => i.warehouseId === w.id);
            const totalAvail = whItems.reduce((sum, i) => sum + i.quantityAvailable, 0);
            const lowItems = whItems.filter((i) => i.quantityAvailable < i.minimumStock).length;
            return (
              <div key={w.id} className="rounded-xl border border-slate-200 bg-white p-5 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-emerald-700">{w.status}</span>
                  <span className="font-mono text-slate-500">
                    {w.latitude.toFixed(3)}, {w.longitude.toFixed(3)}
                  </span>
                </div>
                <h3 className="font-display text-base font-semibold text-slate-900">{w.name}</h3>
                <p className="text-xs text-slate-600">{w.address}</p>
                <div className="flex items-center justify-between border-t border-slate-100 pt-3 text-xs">
                  <span className="font-mono text-slate-700">{totalAvail.toLocaleString()} units available</span>
                  <span className={lowItems > 0 ? 'font-semibold text-red-700' : 'text-slate-500'}>
                    {lowItems} low-stock
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  // ---------------- INVENTORY MANAGEMENT ----------------
  const filteredInventory = inventory.filter((item) => {
    if (effectiveWhFilter !== 'ALL' && item.warehouseId !== effectiveWhFilter) return false;
    if (shortageOnly && item.quantityAvailable >= item.minimumStock) return false;
    return true;
  });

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

      {/* Add / Update Supply Item */}
      <form onSubmit={handleUpsertInventory} className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Package className="h-4 w-4 text-sky-700" />
          <h2 className="font-display text-base font-semibold text-slate-900">Add or Update Warehouse Inventory</h2>
        </div>

        <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-700">Warehouse</label>
            <select
              required
              value={effectiveInvWarehouseId}
              onChange={(e) => setInvWarehouseId(e.target.value)}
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
            <label className="block text-xs font-medium text-slate-700">Supply Name</label>
            <input
              required
              value={supplyName}
              onChange={(e) => setSupplyName(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Category</label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="Food">Food</option>
              <option value="Water">Water</option>
              <option value="Medical">Medical</option>
              <option value="Shelter">Shelter</option>
              <option value="Emergency">Emergency</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Available Qty</label>
            <input
              type="number"
              min="0"
              required
              value={qtyAvail}
              onChange={(e) => setQtyAvail(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Min Threshold / Unit</label>
            <div className="mt-1 flex gap-1.5">
              <input
                type="number"
                min="0"
                required
                value={minStock}
                onChange={(e) => setMinStock(e.target.value)}
                className="w-20 rounded-lg border border-slate-300 px-2 py-2 font-mono text-sm"
              />
              <input
                required
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-2 py-2 text-sm"
              />
            </div>
          </div>
        </div>

        <button
          type="submit"
          disabled={busy || warehouses.length === 0}
          className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
        >
          <Plus className="h-3.5 w-3.5" />
          Save Inventory Record
        </button>
      </form>

      {/* Inventory Table */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
          <h3 className="font-display text-sm font-semibold text-slate-900">
            Inventory Ledger ({filteredInventory.length} items)
          </h3>

          <div className="flex flex-wrap items-center gap-3">
            <select
              value={effectiveWhFilter}
              onChange={(e) => setWhFilter(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
            >
              <option value="ALL">All Warehouses</option>
              {warehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setShortageOnly((s) => !s)}
              className={`rounded-lg border px-3 py-1.5 text-xs font-medium ${
                shortageOnly
                  ? 'border-red-300 bg-red-50 text-red-800'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              Shortages Only
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-500">
              <tr>
                <th className="px-5 py-3 font-medium">Supply</th>
                <th className="px-4 py-3 font-medium">Warehouse</th>
                <th className="px-4 py-3 font-medium">Category</th>
                <th className="px-4 py-3 font-medium text-right">Available</th>
                <th className="px-4 py-3 font-medium text-right">Reserved</th>
                <th className="px-4 py-3 font-medium text-right">Min Stock</th>
                <th className="px-5 py-3 font-medium text-right">Adjust</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredInventory.map((item) => {
                const isLow = item.quantityAvailable < item.minimumStock;
                return (
                  <tr key={item.id} className="hover:bg-slate-50/60">
                    <td className="px-5 py-3 font-medium text-slate-900">
                      <span className="inline-flex items-center gap-1.5">
                        {isLow && <AlertTriangle className="h-3.5 w-3.5 text-red-600" />}
                        {item.supplyName}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-600">{item.warehouseName}</td>
                    <td className="px-4 py-3 text-slate-600">{item.category}</td>
                    <td className={`px-4 py-3 text-right font-mono font-semibold ${isLow ? 'text-red-700' : 'text-slate-900'}`}>
                      {item.quantityAvailable.toLocaleString()} {item.unit}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-sky-700">
                      {item.quantityReserved.toLocaleString()}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-slate-500">
                      {item.minimumStock.toLocaleString()}
                    </td>
                    <td className="px-5 py-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          disabled={busy || item.quantityAvailable < 50}
                          onClick={() => handleAdjust(item.id, -50)}
                          className="rounded border border-slate-300 bg-white px-2 py-1 font-mono text-[11px] text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                        >
                          <Minus className="inline h-3 w-3" />50
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleAdjust(item.id, 100)}
                          className="rounded border border-slate-300 bg-white px-2 py-1 font-mono text-[11px] text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                        >
                          <Plus className="inline h-3 w-3" />100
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
    </div>
  );
}

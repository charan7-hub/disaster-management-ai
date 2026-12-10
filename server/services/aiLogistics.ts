import { db } from '../store.js';
import { calculateOsrmRoutes, haversineDistanceKm } from './routing.js';
import { fetchOpenMeteoWeather } from './weather.js';
import { generateStructuredAgentJson, isGeminiConfigured, Type } from './gemini.js';
import type { PriorityLevel, RouteGeometry, SeverityLevel } from '../../src/types/resqnet.js';

export interface DistanceMatrixCandidate {
  warehouseId: string;
  warehouseName: string;
  vehicleId: string;
  vehicleReg: string;
  vehicleType: string;
  vehicleCapacity: number;
  vehicleIsSimulated: boolean;
  pickupDistanceKm: number;
  pickupDurationMin: number;
  pickupIsEstimated: boolean;
  deliveryDistanceKm: number;
  deliveryDurationMin: number;
  deliveryIsEstimated: boolean;
  totalDistanceKm: number;
  totalDurationMin: number;
  deliveryRiskScore: number;
  pickupGeometry: RouteGeometry;
  deliveryGeometry: RouteGeometry;
}

export interface ShortestDistanceResult {
  destinationName: string;
  weatherRisk: SeverityLevel;
  candidates: DistanceMatrixCandidate[];
  bestCandidate: DistanceMatrixCandidate;
  aiSummary: string;
  aiTradeoffNote: string;
  aiUsed: boolean;
}

export async function runAiShortestRouteMatrix(params: {
  areaId: string;
  disasterId?: string;
}): Promise<ShortestDistanceResult> {
  const started = Date.now();
  const [areas, disasters, warehouses, vehicles] = await Promise.all([
    db.listAffectedAreas(),
    db.listDisasters(),
    db.listWarehouses(),
    db.listVehicles(),
  ]);

  const area = areas.find((a) => a.id === params.areaId);
  if (!area) throw new Error('Affected destination area not found.');

  const disaster = params.disasterId
    ? disasters.find((d) => d.id === params.disasterId)
    : disasters.find((d) => d.id === area.disasterId) || null;

  const opWarehouses = warehouses.filter((w) => w.status === 'OPERATIONAL');
  if (opWarehouses.length === 0) throw new Error('No operational warehouses available.');

  const availableVehicles = vehicles.filter((v) => v.status === 'AVAILABLE');
  if (availableVehicles.length === 0) throw new Error('No AVAILABLE vehicles ready for distance matrix.');

  const inputSummary = JSON.stringify({
    areaId: area.id,
    areaName: area.areaName,
    warehousesCount: opWarehouses.length,
    vehiclesCount: availableVehicles.length,
  });

  try {
    const wx = await fetchOpenMeteoWeather(area.areaName, area.latitude, area.longitude, false);
    const weatherRisk = wx.observed.riskLevel;

    // Step 1: Calculate Warehouse -> Destination OSRM routes for each operational warehouse
    const warehouseRoutes = await Promise.all(
      opWarehouses.map(async (wh) => {
        const res = await calculateOsrmRoutes({
          origin: { lat: wh.latitude, lon: wh.longitude },
          destination: { lat: area.latitude, lon: area.longitude },
          weatherRisk,
          disaster,
        });
        return { warehouse: wh, route: res.selectedRoute };
      }),
    );

    // Step 2: For each (Warehouse, Vehicle), evaluate Vehicle -> Warehouse pickup distance (top pairs via OSRM)
    const rawPairs: Array<{
      warehouse: (typeof opWarehouses)[number];
      whRoute: (typeof warehouseRoutes)[number]['route'];
      vehicle: (typeof availableVehicles)[number];
      straightPickupKm: number;
    }> = [];

    for (const wr of warehouseRoutes) {
      for (const veh of availableVehicles) {
        const straightPickupKm = haversineDistanceKm(
          veh.currentLatitude,
          veh.currentLongitude,
          wr.warehouse.latitude,
          wr.warehouse.longitude,
        );
        rawPairs.push({
          warehouse: wr.warehouse,
          whRoute: wr.route,
          vehicle: veh,
          straightPickupKm,
        });
      }
    }

    // Sort by combined straight-line + delivery distance and run OSRM pickup route on top 4 combinations
    rawPairs.sort((a, b) => a.straightPickupKm + a.whRoute.distanceKm - (b.straightPickupKm + b.whRoute.distanceKm));
    const topPairs = rawPairs.slice(0, 4);

    const candidates: DistanceMatrixCandidate[] = await Promise.all(
      topPairs.map(async (pair) => {
        const pickup = await calculateOsrmRoutes({
          origin: { lat: pair.vehicle.currentLatitude, lon: pair.vehicle.currentLongitude },
          destination: { lat: pair.warehouse.latitude, lon: pair.warehouse.longitude },
          weatherRisk,
          disaster: null,
        });
        const totalDistanceKm = Number(
          (pickup.selectedRoute.distanceKm + pair.whRoute.distanceKm).toFixed(2),
        );
        const totalDurationMin = pickup.selectedRoute.estimatedDurationMin + pair.whRoute.estimatedDurationMin;

        return {
          warehouseId: pair.warehouse.id,
          warehouseName: pair.warehouse.name,
          vehicleId: pair.vehicle.id,
          vehicleReg: pair.vehicle.registrationNumber,
          vehicleType: pair.vehicle.vehicleType,
          vehicleCapacity: pair.vehicle.capacity,
          vehicleIsSimulated: pair.vehicle.isSimulated,
          pickupDistanceKm: pickup.selectedRoute.distanceKm,
          pickupDurationMin: pickup.selectedRoute.estimatedDurationMin,
          pickupIsEstimated: pickup.selectedRoute.isEstimated,
          deliveryDistanceKm: pair.whRoute.distanceKm,
          deliveryDurationMin: pair.whRoute.estimatedDurationMin,
          deliveryIsEstimated: pair.whRoute.isEstimated,
          totalDistanceKm,
          totalDurationMin,
          deliveryRiskScore: pair.whRoute.riskScore,
          pickupGeometry: pickup.selectedRoute.routeGeometry,
          deliveryGeometry: pair.whRoute.routeGeometry,
        };
      }),
    );

    candidates.sort((a, b) => a.totalDistanceKm - b.totalDistanceKm || a.deliveryRiskScore - b.deliveryRiskScore);
    let bestCandidate = candidates[0];
    let aiSummary =
      `Shortest combined dispatch path to ${area.areaName}: ${bestCandidate.vehicleReg} → ` +
      `${bestCandidate.warehouseName} (${bestCandidate.pickupDistanceKm} km) → ${area.areaName} ` +
      `(${bestCandidate.deliveryDistanceKm} km), total ${bestCandidate.totalDistanceKm} km (~${bestCandidate.totalDurationMin} min).`;
    let aiTradeoffNote =
      'Ranked deterministically by total pickup + delivery road distance and route risk score. Verify road passability locally before dispatch.';
    let aiUsed = false;

    if (isGeminiConfigured()) {
      const aiChoice = await generateStructuredAgentJson<{
        recommendedIndex: number;
        summary: string;
        tradeoffNote: string;
      }>({
        systemInstruction:
          'You are the RESQNET AI Shortest-Distance Dispatch Optimizer. Given pre-calculated vehicle-to-warehouse-to-destination distance candidates, pick the best candidate index (0-based) balancing shortest total distance, duration, capacity, and risk score. Never fabricate distances or road-closure guarantees.',
        prompt: JSON.stringify({
          destination: { areaName: area.areaName, population: area.population, priority: area.priority },
          weatherRisk,
          candidates: candidates.map((c, idx) => ({
            index: idx,
            vehicleReg: c.vehicleReg,
            vehicleType: c.vehicleType,
            capacity: c.vehicleCapacity,
            warehouseName: c.warehouseName,
            pickupKm: c.pickupDistanceKm,
            deliveryKm: c.deliveryDistanceKm,
            totalKm: c.totalDistanceKm,
            totalMin: c.totalDurationMin,
            riskScore: c.deliveryRiskScore,
          })),
        }),
        schema: {
          type: Type.OBJECT,
          properties: {
            recommendedIndex: { type: Type.INTEGER },
            summary: { type: Type.STRING },
            tradeoffNote: { type: Type.STRING },
          },
          required: ['recommendedIndex', 'summary', 'tradeoffNote'],
        },
      });

      if (aiChoice.recommendedIndex >= 0 && aiChoice.recommendedIndex < candidates.length) {
        bestCandidate = candidates[aiChoice.recommendedIndex];
      }
      aiSummary = aiChoice.summary;
      aiTradeoffNote = aiChoice.tradeoffNote;
      aiUsed = true;
    }

    const result: ShortestDistanceResult = {
      destinationName: area.areaName,
      weatherRisk,
      candidates,
      bestCandidate,
      aiSummary,
      aiTradeoffNote,
      aiUsed,
    };

    await db.recordAgentExecution({
      agentName: 'AI Shortest-Distance Matrix Optimizer',
      action: 'COMPUTE_MULTI_LEG_SHORTEST_DISTANCE',
      inputSummary,
      outputSummary: JSON.stringify({
        bestVehicle: bestCandidate.vehicleReg,
        bestWarehouse: bestCandidate.warehouseName,
        totalDistanceKm: bestCandidate.totalDistanceKm,
        totalDurationMin: bestCandidate.totalDurationMin,
        candidatesCount: candidates.length,
        aiUsed,
      }),
      status: 'COMPLETED',
      executionTime: Date.now() - started,
    });

    return result;
  } catch (err) {
    await db.recordAgentExecution({
      agentName: 'AI Shortest-Distance Matrix Optimizer',
      action: 'COMPUTE_MULTI_LEG_SHORTEST_DISTANCE',
      inputSummary,
      outputSummary: '{}',
      status: 'FAILED',
      executionTime: Date.now() - started,
      errorMessage: err instanceof Error ? err.message : 'Distance matrix calculation failed',
    });
    throw err;
  }
}

export interface StockLineCalculation {
  supplyName: string;
  category: string;
  unit: string;
  requiredQty: number;
  totalNetworkAvailable: number;
  totalNetworkReserved: number;
  networkDeficit: number;
  warehouseBreakdown: Array<{
    warehouseId: string;
    warehouseName: string;
    availableQty: number;
    distanceKm: number | null;
  }>;
}

export interface StockCalculatorResult {
  targetLabel: string;
  population: number;
  durationDays: number;
  priority: PriorityLevel;
  lines: StockLineCalculation[];
  recommendedPrimaryWarehouse: string | null;
  aiPlanSummary: string;
  aiReplenishmentActions: string[];
  aiUsed: boolean;
}

export async function runAiStockCalculator(params: {
  areaId?: string;
  population?: number;
  durationDays: number;
  priority: PriorityLevel;
  disasterType?: string;
}): Promise<StockCalculatorResult> {
  const started = Date.now();
  const [areas, warehouses, inventory] = await Promise.all([
    db.listAffectedAreas(),
    db.listWarehouses(),
    db.listInventory(),
  ]);

  const area = params.areaId ? areas.find((a) => a.id === params.areaId) || null : null;
  const population = params.population || area?.population || 500;
  const targetLabel = area ? area.areaName : `Custom Sector (${population.toLocaleString()} residents)`;
  const days = Math.max(1, Math.min(30, params.durationDays));
  const multiplier = params.priority === 'CRITICAL' ? 1.2 : params.priority === 'HIGH' ? 1.0 : 0.85;

  const inputSummary = JSON.stringify({
    targetLabel,
    population,
    durationDays: days,
    priority: params.priority,
    disasterType: params.disasterType || 'Flood',
  });

  try {
    // Deterministic per-person daily emergency rations scaled by durationDays and priority
    const requirements = [
      { supplyName: 'Food Packets', category: 'Food', unit: 'packets', requiredQty: Math.ceil(population * 2 * days * multiplier) },
      { supplyName: 'Drinking Water', category: 'Water', unit: 'liters', requiredQty: Math.ceil(population * 3 * days * multiplier) },
      { supplyName: 'Blankets', category: 'Shelter', unit: 'units', requiredQty: Math.ceil(population * 0.5 * multiplier) },
      { supplyName: 'Medicines', category: 'Medical', unit: 'kits', requiredQty: Math.max(5, Math.ceil((population / 20) * (1 + (days - 1) * 0.25) * multiplier)) },
      { supplyName: 'First-Aid Kits', category: 'Medical', unit: 'kits', requiredQty: Math.max(5, Math.ceil((population / 25) * multiplier)) },
    ];

    const lines: StockLineCalculation[] = requirements.map((req) => {
      const matching = inventory.filter(
        (i) => i.supplyName.toLowerCase() === req.supplyName.toLowerCase(),
      );
      const totalNetworkAvailable = matching.reduce((sum, i) => sum + i.quantityAvailable, 0);
      const totalNetworkReserved = matching.reduce((sum, i) => sum + i.quantityReserved, 0);
      const networkDeficit = Math.max(0, req.requiredQty - totalNetworkAvailable);

      const warehouseBreakdown = warehouses.map((wh) => {
        const inv = matching.find((m) => m.warehouseId === wh.id);
        return {
          warehouseId: wh.id,
          warehouseName: wh.name,
          availableQty: inv ? inv.quantityAvailable : 0,
          distanceKm: area
            ? haversineDistanceKm(wh.latitude, wh.longitude, area.latitude, area.longitude)
            : null,
        };
      });

      return {
        ...req,
        totalNetworkAvailable,
        totalNetworkReserved,
        networkDeficit,
        warehouseBreakdown,
      };
    });

    // Determine primary warehouse covering the largest share of items
    const whScores = warehouses.map((wh) => {
      let coveredCount = 0;
      for (const line of lines) {
        const entry = line.warehouseBreakdown.find((b) => b.warehouseId === wh.id);
        if (entry && entry.availableQty >= line.requiredQty) coveredCount += 1;
      }
      const dist = area ? haversineDistanceKm(wh.latitude, wh.longitude, area.latitude, area.longitude) : 0;
      return { name: wh.name, coveredCount, dist };
    });
    whScores.sort((a, b) => b.coveredCount - a.coveredCount || a.dist - b.dist);
    const recommendedPrimaryWarehouse = whScores[0]?.name || null;

    const deficitItems = lines.filter((l) => l.networkDeficit > 0);
    let aiPlanSummary =
      `Computed ${days}-day stock plan for ${targetLabel} (${population.toLocaleString()} people, ${params.priority}). ` +
      (deficitItems.length === 0
        ? `Network inventory covers 100% of required quantities; ${recommendedPrimaryWarehouse || 'regional depots'} can fulfill.`
        : `Network shortfalls detected on ${deficitItems.map((d) => `${d.supplyName} (-${d.networkDeficit} ${d.unit})`).join(', ')}.`);
    let aiReplenishmentActions: string[] = deficitItems.map(
      (d) => `Procure or transfer ${d.networkDeficit.toLocaleString()} ${d.unit} of ${d.supplyName} to cover ${days}-day requirement.`,
    );
    if (aiReplenishmentActions.length === 0) {
      aiReplenishmentActions = ['Proceed to relief order allocation using existing warehouse stock.'];
    }
    let aiUsed = false;

    if (isGeminiConfigured()) {
      const aiRes = await generateStructuredAgentJson<{
        planSummary: string;
        replenishmentActions: string[];
      }>({
        systemInstruction:
          'You are the RESQNET AI Stock & Replenishment Calculator. Analyze deterministic supply requirements vs actual warehouse balances and provide actionable allocation, split-shipment, and restocking recommendations without inventing stock numbers.',
        prompt: JSON.stringify({
          targetLabel,
          population,
          durationDays: days,
          priority: params.priority,
          disasterType: params.disasterType || 'Flood',
          recommendedPrimaryWarehouse,
          supplyLines: lines.map((l) => ({
            supply: l.supplyName,
            required: l.requiredQty,
            networkAvailable: l.totalNetworkAvailable,
            deficit: l.networkDeficit,
            warehouses: l.warehouseBreakdown,
          })),
        }),
        schema: {
          type: Type.OBJECT,
          properties: {
            planSummary: { type: Type.STRING },
            replenishmentActions: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
          },
          required: ['planSummary', 'replenishmentActions'],
        },
      });
      aiPlanSummary = aiRes.planSummary;
      if (Array.isArray(aiRes.replenishmentActions) && aiRes.replenishmentActions.length > 0) {
        aiReplenishmentActions = aiRes.replenishmentActions;
      }
      aiUsed = true;
    }

    await db.recordAgentExecution({
      agentName: 'AI Stock & Replenishment Calculator',
      action: 'CALCULATE_MULTI_WAREHOUSE_STOCK_PLAN',
      inputSummary,
      outputSummary: JSON.stringify({
        recommendedPrimaryWarehouse,
        deficitsCount: deficitItems.length,
        aiUsed,
      }),
      status: 'COMPLETED',
      executionTime: Date.now() - started,
    });

    return {
      targetLabel,
      population,
      durationDays: days,
      priority: params.priority,
      lines,
      recommendedPrimaryWarehouse,
      aiPlanSummary,
      aiReplenishmentActions,
      aiUsed,
    };
  } catch (err) {
    await db.recordAgentExecution({
      agentName: 'AI Stock & Replenishment Calculator',
      action: 'CALCULATE_MULTI_WAREHOUSE_STOCK_PLAN',
      inputSummary,
      outputSummary: '{}',
      status: 'FAILED',
      executionTime: Date.now() - started,
      errorMessage: err instanceof Error ? err.message : 'Stock calculator failed',
    });
    throw err;
  }
}

export interface VehicleWarehouseDistanceRow {
  vehicleId: string;
  registrationNumber: string;
  vehicleType: string;
  status: string;
  capacity: number;
  isSimulated: boolean;
  nearestWarehouseName: string;
  straightLineKm: number;
  roadDistanceKm: number;
  estimatedPickupMin: number;
  roadIsEstimated: boolean;
}

export interface VehicleDistanceAdvisorResult {
  focusWarehouseName: string;
  rows: VehicleWarehouseDistanceRow[];
  aiRecommendation: string;
  aiUsed: boolean;
}

export async function runAiVehicleDistanceAdvisor(params: {
  warehouseId?: string;
}): Promise<VehicleDistanceAdvisorResult> {
  const started = Date.now();
  const [warehouses, vehicles] = await Promise.all([db.listWarehouses(), db.listVehicles()]);
  if (warehouses.length === 0) throw new Error('No warehouses registered.');
  if (vehicles.length === 0) throw new Error('No vehicles registered.');

  const focusWarehouse = params.warehouseId
    ? warehouses.find((w) => w.id === params.warehouseId) || warehouses[0]
    : warehouses[0];

  const inputSummary = JSON.stringify({
    focusWarehouseId: focusWarehouse.id,
    focusWarehouseName: focusWarehouse.name,
    vehiclesCount: vehicles.length,
  });

  try {
    const rows: VehicleWarehouseDistanceRow[] = await Promise.all(
      vehicles.map(async (v) => {
        // Find nearest warehouse overall, or compute distance to selected focus warehouse
        const targetWh = params.warehouseId
          ? focusWarehouse
          : [...warehouses].sort(
              (a, b) =>
                haversineDistanceKm(v.currentLatitude, v.currentLongitude, a.latitude, a.longitude) -
                haversineDistanceKm(v.currentLatitude, v.currentLongitude, b.latitude, b.longitude),
            )[0];

        const straightLineKm = haversineDistanceKm(
          v.currentLatitude,
          v.currentLongitude,
          targetWh.latitude,
          targetWh.longitude,
        );

        const osrm = await calculateOsrmRoutes({
          origin: { lat: v.currentLatitude, lon: v.currentLongitude },
          destination: { lat: targetWh.latitude, lon: targetWh.longitude },
          weatherRisk: 'LOW',
        });

        return {
          vehicleId: v.id,
          registrationNumber: v.registrationNumber,
          vehicleType: v.vehicleType,
          status: v.status,
          capacity: v.capacity,
          isSimulated: v.isSimulated,
          nearestWarehouseName: targetWh.name,
          straightLineKm,
          roadDistanceKm: osrm.selectedRoute.distanceKm,
          estimatedPickupMin: osrm.selectedRoute.estimatedDurationMin,
          roadIsEstimated: osrm.selectedRoute.isEstimated,
        };
      }),
    );

    rows.sort((a, b) => a.roadDistanceKm - b.roadDistanceKm);
    const closestAvail = rows.find((r) => r.status === 'AVAILABLE');

    let aiRecommendation = closestAvail
      ? `Closest ready vehicle is ${closestAvail.registrationNumber} (${closestAvail.vehicleType}, cap ${closestAvail.capacity}) at ${closestAvail.roadDistanceKm} km (~${closestAvail.estimatedPickupMin} min) from ${closestAvail.nearestWarehouseName}.`
      : 'No AVAILABLE vehicles currently ready; review IN_TRANSIT or MAINTENANCE units.';
    let aiUsed = false;

    if (isGeminiConfigured()) {
      const aiRes = await generateStructuredAgentJson<{ recommendation: string }>({
        systemInstruction:
          'You are the RESQNET AI Fleet Distance Advisor. Analyze vehicle distances to supply depots, capacities, and availability statuses to recommend optimal staging and dispatch readiness. Note DEMO SIMULATION units clearly if applicable.',
        prompt: JSON.stringify({
          focusWarehouse: params.warehouseId ? focusWarehouse.name : 'Nearest Operational Depot per Vehicle',
          fleetDistances: rows,
        }),
        schema: {
          type: Type.OBJECT,
          properties: {
            recommendation: { type: Type.STRING },
          },
          required: ['recommendation'],
        },
      });
      aiRecommendation = aiRes.recommendation;
      aiUsed = true;
    }

    await db.recordAgentExecution({
      agentName: 'AI Fleet Distance & Staging Advisor',
      action: 'CALCULATE_VEHICLE_DEPOT_DISTANCES',
      inputSummary,
      outputSummary: JSON.stringify({
        closestAvailable: closestAvail?.registrationNumber || null,
        vehiclesEvaluated: rows.length,
        aiUsed,
      }),
      status: 'COMPLETED',
      executionTime: Date.now() - started,
    });

    return {
      focusWarehouseName: params.warehouseId ? focusWarehouse.name : 'Nearest Depot per Vehicle',
      rows,
      aiRecommendation,
      aiUsed,
    };
  } catch (err) {
    await db.recordAgentExecution({
      agentName: 'AI Fleet Distance & Staging Advisor',
      action: 'CALCULATE_VEHICLE_DEPOT_DISTANCES',
      inputSummary,
      outputSummary: '{}',
      status: 'FAILED',
      executionTime: Date.now() - started,
      errorMessage: err instanceof Error ? err.message : 'Vehicle distance calculation failed',
    });
    throw err;
  }
}

import { db } from '../store.js';
import { calculateOsrmRoutes, haversineDistanceKm, type RouteCandidate } from '../services/routing.js';
import { generateStructuredAgentJson, isGeminiConfigured, Type } from '../services/gemini.js';
import type {
  AffectedAreaRecord,
  DisasterEventRecord,
  SeverityLevel,
  VehicleRecord,
  WarehouseRecord,
} from '../../src/types/resqnet.js';

export interface VehicleCandidate {
  vehicle: VehicleRecord;
  distanceToWarehouseKm: number;
  capacitySufficient: boolean;
}

export interface FleetRouteAgentOutput {
  recommendedVehicle: VehicleRecord | null;
  vehicleCandidates: VehicleCandidate[];
  selectedRoute: RouteCandidate;
  routeAlternatives: RouteCandidate[];
  osrmUnavailable: boolean;
  osrmError?: string;
  explanation: string;
  aiAnalysisUsed: boolean;
}

export async function runFleetAndRouteAgent(params: {
  warehouse: WarehouseRecord;
  area: AffectedAreaRecord;
  disaster?: DisasterEventRecord | null;
  weatherRisk: SeverityLevel;
  requiredPayloadUnits: number;
}): Promise<FleetRouteAgentOutput> {
  const started = Date.now();
  const inputSummary = JSON.stringify({
    warehouseId: params.warehouse.id,
    warehouseName: params.warehouse.name,
    areaId: params.area.id,
    areaName: params.area.areaName,
    weatherRisk: params.weatherRisk,
    requiredPayloadUnits: params.requiredPayloadUnits,
  });

  try {
    const vehicles = await db.listVehicles();
    const available = vehicles.filter((v) => v.status === 'AVAILABLE');

    const vehicleCandidates: VehicleCandidate[] = available
      .map((v) => ({
        vehicle: v,
        distanceToWarehouseKm: haversineDistanceKm(
          v.currentLatitude,
          v.currentLongitude,
          params.warehouse.latitude,
          params.warehouse.longitude,
        ),
        capacitySufficient: v.capacity >= Math.min(params.requiredPayloadUnits, 500),
      }))
      .sort((a, b) => {
        if (a.capacitySufficient !== b.capacitySufficient) {
          return a.capacitySufficient ? -1 : 1;
        }
        // Prefer closest vehicle with higher capacity if tied
        return a.distanceToWarehouseKm - b.distanceToWarehouseKm || b.vehicle.capacity - a.vehicle.capacity;
      });

    const routeResult = await calculateOsrmRoutes({
      origin: { lat: params.warehouse.latitude, lon: params.warehouse.longitude },
      destination: { lat: params.area.latitude, lon: params.area.longitude },
      weatherRisk: params.weatherRisk,
      disaster: params.disaster,
    });

    const bestVehicle = vehicleCandidates[0]?.vehicle || null;

    let explanation =
      `Route from ${params.warehouse.name} to ${params.area.areaName}: ${routeResult.selectedRoute.distanceKm} km, ` +
      `est. ${routeResult.selectedRoute.estimatedDurationMin} min (Risk Score: ${routeResult.selectedRoute.riskScore}/100, ` +
      `Provider: ${routeResult.selectedRoute.routingProvider}). ` +
      (bestVehicle
        ? `Recommended vehicle: ${bestVehicle.registrationNumber} (${bestVehicle.vehicleType}, capacity ${bestVehicle.capacity}). `
        : 'No AVAILABLE vehicle currently ready; fleet assignment required before dispatch. ') +
      'Note: Live traffic and municipal road-closure feeds are not connected; field verification is required.';
    let aiAnalysisUsed = false;

    if (isGeminiConfigured()) {
      const aiResult = await generateStructuredAgentJson<{
        explanation: string;
        safetyCaveat: string;
      }>({
        systemInstruction:
          'You are the RESQNET Fleet and Route Optimisation Agent. Evaluate vehicle suitability and OSRM route risk scores. NEVER claim a road is guaranteed safe or passable without live closure evidence; explicitly note missing live traffic/road-closure telemetry.',
        prompt: JSON.stringify({
          warehouse: params.warehouse.name,
          destination: params.area.areaName,
          weatherRisk: params.weatherRisk,
          osrmUnavailable: routeResult.osrmUnavailable,
          selectedRoute: {
            distanceKm: routeResult.selectedRoute.distanceKm,
            durationMin: routeResult.selectedRoute.estimatedDurationMin,
            riskScore: routeResult.selectedRoute.riskScore,
            isEstimated: routeResult.selectedRoute.isEstimated,
            warnings: routeResult.selectedRoute.warnings,
          },
          alternativesCount: routeResult.alternatives.length,
          recommendedVehicle: bestVehicle
            ? {
                reg: bestVehicle.registrationNumber,
                type: bestVehicle.vehicleType,
                capacity: bestVehicle.capacity,
                isSimulatedGps: bestVehicle.isSimulated,
              }
            : null,
        }),
        schema: {
          type: Type.OBJECT,
          properties: {
            explanation: {
              type: Type.STRING,
              description: 'Clear explanation of vehicle choice, distance, duration, and deterministic route risk.',
            },
            safetyCaveat: {
              type: Type.STRING,
              description: 'Explicit disclaimer regarding missing live traffic or road-closure data.',
            },
          },
          required: ['explanation', 'safetyCaveat'],
        },
      });
      explanation = `${aiResult.explanation} ${aiResult.safetyCaveat}`;
      aiAnalysisUsed = true;
    }

    const output: FleetRouteAgentOutput = {
      recommendedVehicle: bestVehicle,
      vehicleCandidates,
      selectedRoute: routeResult.selectedRoute,
      routeAlternatives: routeResult.alternatives,
      osrmUnavailable: routeResult.osrmUnavailable,
      osrmError: routeResult.osrmError,
      explanation,
      aiAnalysisUsed,
    };

    await db.recordAgentExecution({
      agentName: 'Fleet & Route Optimisation Agent',
      action: 'OPTIMISE_VEHICLE_AND_OSRM_ROUTE',
      inputSummary,
      outputSummary: JSON.stringify({
        ...output,
        // Avoid bloating agent log with thousands of GeoJSON points
        selectedRoute: { ...output.selectedRoute, routeGeometry: '[GeoJSON LineString]' },
        routeAlternativesCount: output.routeAlternatives.length,
      }),
      status: 'COMPLETED',
      executionTime: Date.now() - started,
    });

    return output;
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'Fleet & Route agent execution error';
    await db.recordAgentExecution({
      agentName: 'Fleet & Route Optimisation Agent',
      action: 'OPTIMISE_VEHICLE_AND_OSRM_ROUTE',
      inputSummary,
      outputSummary: '{}',
      status: 'FAILED',
      executionTime: Date.now() - started,
      errorMessage: errMsg,
    });
    throw err;
  }
}

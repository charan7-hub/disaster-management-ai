import { db } from '../store.js';
import { runWeatherAndDisasterAgent } from './weatherAgent.js';
import { calculateDeterministicDemand, runDemandAssessmentAgent } from './demandAgent.js';
import { runInventoryAndWarehouseAgent } from './inventoryAgent.js';
import { runFleetAndRouteAgent } from './fleetRouteAgent.js';
import { generateStructuredAgentJson, isGeminiConfigured, Type } from '../services/gemini.js';
import type { ReliefOrderRecord, RequestedSupplyItem } from '../../src/types/resqnet.js';

export interface OrchestrationResult {
  proposedOrder: ReliefOrderRecord;
  weatherReport: Awaited<ReturnType<typeof runWeatherAndDisasterAgent>>;
  demandReport: Awaited<ReturnType<typeof runDemandAssessmentAgent>>;
  inventoryReport: Awaited<ReturnType<typeof runInventoryAndWarehouseAgent>>;
  fleetRouteReport: Awaited<ReturnType<typeof runFleetAndRouteAgent>>;
  executiveSummary: string;
}

export async function runLogisticsOrchestrator(params: {
  requestId: string;
  actorUserId: string;
}): Promise<OrchestrationResult> {
  const started = Date.now();
  const request = await db.getReliefRequestById(params.requestId);
  if (!request) {
    throw new Error('Relief request not found.');
  }

  const [disasters, areas] = await Promise.all([db.listDisasters(), db.listAffectedAreas()]);
  const disaster = disasters.find((d) => d.id === request.disasterId);
  const area = areas.find((a) => a.id === request.areaId);

  if (!disaster || !area) {
    throw new Error('Associated disaster event or affected area could not be found.');
  }

  const inputSummary = JSON.stringify({
    requestId: request.id,
    disaster: disaster.name,
    area: area.areaName,
    priority: request.priority,
  });

  await db.updateReliefRequestStatus(request.id, 'ANALYSING');

  try {
    // Compute deterministic supply quantities upfront so Agents 1, 2, and 3 execute concurrently
    const effectivePop = request.affectedPopulation || area.population;
    const baseline = calculateDeterministicDemand(effectivePop, request.priority);
    const mergedMap = new Map<string, RequestedSupplyItem>();
    for (const item of baseline) mergedMap.set(item.supplyName.toLowerCase(), { ...item });
    for (const reqItem of request.requestedSupplies) {
      if (reqItem.quantity > 0) mergedMap.set(reqItem.supplyName.toLowerCase(), { ...reqItem });
    }
    const requiredSupplies = Array.from(mergedMap.values());

    // Step 1-3 in parallel: Weather & Disaster, Demand & Needs, Inventory & Warehouse
    const [weatherReport, demandReport, inventoryReport] = await Promise.all([
      runWeatherAndDisasterAgent({ disaster, area }),
      runDemandAssessmentAgent({ request, area }),
      runInventoryAndWarehouseAgent({ area, requiredSupplies }),
    ]);

    const totalAllocatedUnits = inventoryReport.selectedEvaluation.matchedItems.reduce(
      (sum, m) => sum + m.allocatedQty,
      0,
    );

    // Step 4: Fleet & Route Optimisation Agent
    const fleetRouteReport = await runFleetAndRouteAgent({
      warehouse: inventoryReport.selectedWarehouse,
      area,
      disaster,
      weatherRisk: weatherReport.observedWeather.riskLevel,
      requiredPayloadUnits: totalAllocatedUnits,
    });

    let executiveSummary =
      `Proposed relief order from ${inventoryReport.selectedWarehouse.name} to ${area.areaName} ` +
      `(${fleetRouteReport.selectedRoute.distanceKm} km, ${fleetRouteReport.selectedRoute.estimatedDurationMin} min, ` +
      `Route Risk ${fleetRouteReport.selectedRoute.riskScore}/100). ` +
      (fleetRouteReport.recommendedVehicle
        ? `Suggested vehicle: ${fleetRouteReport.recommendedVehicle.registrationNumber}. `
        : 'Pending manual vehicle selection. ') +
      'Awaiting human coordinator approval before inventory reservation and vehicle dispatch.';

    if (isGeminiConfigured()) {
      const synth = await generateStructuredAgentJson<{ executiveSummary: string }>({
        systemInstruction:
          'You are the RESQNET Central Logistics Orchestrator. Synthesize the 4 agent outputs into a crisp 2-sentence operational briefing for a human disaster coordinator. Emphasize that human approval is required before inventory reservation or vehicle dispatch.',
        prompt: JSON.stringify({
          area: area.areaName,
          weatherRisk: weatherReport.observedWeather.riskLevel,
          weatherAssessment: weatherReport.riskAssessment,
          demandExplanation: demandReport.explanation,
          warehouse: inventoryReport.selectedWarehouse.name,
          shortages: inventoryReport.shortagesSummary,
          route: {
            distanceKm: fleetRouteReport.selectedRoute.distanceKm,
            durationMin: fleetRouteReport.selectedRoute.estimatedDurationMin,
            riskScore: fleetRouteReport.selectedRoute.riskScore,
            isEstimated: fleetRouteReport.selectedRoute.isEstimated,
          },
          suggestedVehicle: fleetRouteReport.recommendedVehicle?.registrationNumber || 'None available',
        }),
        schema: {
          type: Type.OBJECT,
          properties: {
            executiveSummary: {
              type: Type.STRING,
              description: 'Concise operational briefing summarizing the proposed relief order.',
            },
          },
          required: ['executiveSummary'],
        },
      });
      executiveSummary = synth.executiveSummary.slice(0, 8000);
    }

    const etaDate = new Date(
      Date.now() + fleetRouteReport.selectedRoute.estimatedDurationMin * 60 * 1000,
    ).toISOString();

    // Create proposed relief order in AWAITING_APPROVAL (no automatic dispatch or reservation without human approval!)
    const proposedOrder = await db.createReliefOrderWithRoute({
      requestId: request.id,
      disasterId: disaster.id,
      warehouseId: inventoryReport.selectedWarehouse.id,
      destinationAreaId: area.id,
      vehicleId: null, // Assigned only after human approval + inventory reservation
      priority: weatherReport.recommendedPriority,
      status: 'AWAITING_APPROVAL',
      aiRecommendation: executiveSummary.slice(0, 8000),
      estimatedArrival: etaDate,
      items: inventoryReport.selectedEvaluation.matchedItems.map((m) => ({
        inventoryId: m.inventoryId,
        quantity: m.allocatedQty,
      })),
      route: {
        distance: fleetRouteReport.selectedRoute.distanceKm,
        estimatedDuration: fleetRouteReport.selectedRoute.estimatedDurationMin,
        riskScore: fleetRouteReport.selectedRoute.riskScore,
        routeGeometry: fleetRouteReport.selectedRoute.routeGeometry,
        weatherSummary: `${weatherReport.observedWeather.condition}, ${weatherReport.observedWeather.temperatureC}°C, Rain ${weatherReport.observedWeather.rainfallMm}mm, Wind ${weatherReport.observedWeather.windSpeedKmh}km/h (Risk: ${weatherReport.observedWeather.riskLevel})`,
        routingProvider: fleetRouteReport.selectedRoute.routingProvider,
        isEstimated: fleetRouteReport.selectedRoute.isEstimated,
        warnings: fleetRouteReport.selectedRoute.warnings.join(' | '),
      },
    });

    await db.updateReliefRequestStatus(request.id, 'PROPOSED');

    await db.createNotification({
      title: `Proposed Relief Order Ready: ${area.areaName}`,
      message: `${inventoryReport.selectedWarehouse.name} -> ${area.areaName} (${fleetRouteReport.selectedRoute.distanceKm} km). Awaiting coordinator approval.`,
      severity: weatherReport.observedWeather.riskLevel,
    });

    await db.recordAuditLog({
      userId: params.actorUserId,
      action: 'ORCHESTRATOR_PROPOSED_ORDER',
      entityType: 'ReliefOrder',
      entityId: proposedOrder.id,
      details: `Generated from request ${request.id}`,
    });

    await db.recordAgentExecution({
      agentName: 'Logistics Orchestrator Agent',
      action: 'PROPOSE_RELIEF_ORDER_WORKFLOW',
      inputSummary,
      outputSummary: JSON.stringify({
        orderId: proposedOrder.id,
        status: proposedOrder.status,
        warehouse: inventoryReport.selectedWarehouse.name,
        distanceKm: fleetRouteReport.selectedRoute.distanceKm,
        riskScore: fleetRouteReport.selectedRoute.riskScore,
        shortagesCount: inventoryReport.shortagesSummary.length,
        executiveSummary,
      }),
      status: 'COMPLETED',
      executionTime: Date.now() - started,
    });

    return {
      proposedOrder,
      weatherReport,
      demandReport,
      inventoryReport,
      fleetRouteReport,
      executiveSummary,
    };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'Orchestrator workflow failed';
    await db.updateReliefRequestStatus(request.id, 'PENDING');
    await db.recordAgentExecution({
      agentName: 'Logistics Orchestrator Agent',
      action: 'PROPOSE_RELIEF_ORDER_WORKFLOW',
      inputSummary,
      outputSummary: '{}',
      status: 'FAILED',
      executionTime: Date.now() - started,
      errorMessage: errMsg,
    });
    throw err;
  }
}

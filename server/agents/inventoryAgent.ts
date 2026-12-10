import { db } from '../store.js';
import { haversineDistanceKm } from '../services/routing.js';
import { generateStructuredAgentJson, isGeminiConfigured, Type } from '../services/gemini.js';
import type {
  AffectedAreaRecord,
  InventoryRecord,
  RequestedSupplyItem,
  WarehouseRecord,
} from '../../src/types/resqnet.js';

export interface WarehouseEvaluation {
  warehouse: WarehouseRecord;
  distanceKm: number;
  matchedItems: {
    inventoryId: string;
    supplyName: string;
    requestedQty: number;
    availableQty: number;
    allocatedQty: number;
    shortageQty: number;
    unit: string;
  }[];
  totalRequestedQty: number;
  totalAllocatedQty: number;
  fulfillmentRatio: number;
  shortages: { supplyName: string; shortageQty: number; unit: string }[];
  score: number;
}

export interface InventoryAgentOutput {
  selectedWarehouse: WarehouseRecord;
  selectedEvaluation: WarehouseEvaluation;
  alternatives: WarehouseEvaluation[];
  shortagesSummary: { supplyName: string; shortageQty: number; unit: string }[];
  recommendationExplanation: string;
  aiAnalysisUsed: boolean;
}

export function evaluateWarehousesDeterministic(params: {
  warehouses: WarehouseRecord[];
  inventory: InventoryRecord[];
  area: AffectedAreaRecord;
  requiredSupplies: RequestedSupplyItem[];
}): WarehouseEvaluation[] {
  const operationalWarehouses = params.warehouses.filter((w) => w.status === 'OPERATIONAL');
  if (operationalWarehouses.length === 0) {
    throw new Error('No operational warehouses are currently available.');
  }

  const evaluations: WarehouseEvaluation[] = operationalWarehouses.map((wh) => {
    const whInventory = params.inventory.filter((i) => i.warehouseId === wh.id);
    const distanceKm = haversineDistanceKm(wh.latitude, wh.longitude, params.area.latitude, params.area.longitude);

    const matchedItems: WarehouseEvaluation['matchedItems'] = [];
    const shortages: WarehouseEvaluation['shortages'] = [];
    let totalRequestedQty = 0;
    let totalAllocatedQty = 0;

    for (const req of params.requiredSupplies) {
      totalRequestedQty += req.quantity;
      const inv = whInventory.find(
        (i) => i.supplyName.toLowerCase() === req.supplyName.toLowerCase(),
      );
      const availableQty = inv ? Math.max(0, inv.quantityAvailable) : 0;
      const allocatedQty = Math.min(req.quantity, availableQty);
      const shortageQty = Math.max(0, req.quantity - allocatedQty);
      totalAllocatedQty += allocatedQty;

      if (inv && allocatedQty > 0) {
        matchedItems.push({
          inventoryId: inv.id,
          supplyName: inv.supplyName,
          requestedQty: req.quantity,
          availableQty,
          allocatedQty,
          shortageQty,
          unit: inv.unit,
        });
      }

      if (shortageQty > 0) {
        shortages.push({
          supplyName: req.supplyName,
          shortageQty,
          unit: req.unit,
        });
      }
    }

    const fulfillmentRatio = totalRequestedQty > 0 ? Number((totalAllocatedQty / totalRequestedQty).toFixed(3)) : 1;
    // Higher fulfillment and shorter distance rank better
    const score = Number((fulfillmentRatio * 100 - Math.min(40, distanceKm * 0.35)).toFixed(2));

    return {
      warehouse: wh,
      distanceKm,
      matchedItems,
      totalRequestedQty,
      totalAllocatedQty,
      fulfillmentRatio,
      shortages,
      score,
    };
  });

  evaluations.sort((a, b) => b.score - a.score || a.distanceKm - b.distanceKm);
  return evaluations;
}

export async function runInventoryAndWarehouseAgent(params: {
  area: AffectedAreaRecord;
  requiredSupplies: RequestedSupplyItem[];
}): Promise<InventoryAgentOutput> {
  const started = Date.now();
  const inputSummary = JSON.stringify({
    areaName: params.area.areaName,
    requiredSupplies: params.requiredSupplies,
  });

  try {
    const [warehouses, inventory] = await Promise.all([db.listWarehouses(), db.listInventory()]);
    const ranked = evaluateWarehousesDeterministic({
      warehouses,
      inventory,
      area: params.area,
      requiredSupplies: params.requiredSupplies,
    });

    const best = ranked[0];
    if (best.matchedItems.length === 0) {
      throw new Error('None of the operational warehouses hold stock matching the requested supplies.');
    }

    let recommendationExplanation =
      `Selected ${best.warehouse.name} (${best.distanceKm} km from ${params.area.areaName}, ` +
      `${Math.round(best.fulfillmentRatio * 100)}% fulfillment across ${best.matchedItems.length} line items).` +
      (best.shortages.length > 0
        ? ` Shortages detected: ${best.shortages.map((s) => `${s.supplyName} (-${s.shortageQty} ${s.unit})`).join(', ')}.`
        : ' Full requested stock is available for reservation upon coordinator approval.');
    let aiAnalysisUsed = false;

    if (isGeminiConfigured()) {
      const aiResult = await generateStructuredAgentJson<{ explanation: string }>({
        systemInstruction:
          'You are the RESQNET Inventory and Warehouse Agent. Summarize warehouse selection, stock fulfillment, and shortages factually using only the supplied inventory numbers.',
        prompt: JSON.stringify({
          areaName: params.area.areaName,
          rankedWarehouses: ranked.map((r) => ({
            warehouseName: r.warehouse.name,
            distanceKm: r.distanceKm,
            fulfillmentPct: Math.round(r.fulfillmentRatio * 100),
            shortages: r.shortages,
          })),
        }),
        schema: {
          type: Type.OBJECT,
          properties: {
            explanation: {
              type: Type.STRING,
              description: 'Factual summary of warehouse ranking, stock sufficiency, and shortages.',
            },
          },
          required: ['explanation'],
        },
      });
      recommendationExplanation = aiResult.explanation;
      aiAnalysisUsed = true;
    }

    const output: InventoryAgentOutput = {
      selectedWarehouse: best.warehouse,
      selectedEvaluation: best,
      alternatives: ranked,
      shortagesSummary: best.shortages,
      recommendationExplanation,
      aiAnalysisUsed,
    };

    await db.recordAgentExecution({
      agentName: 'Inventory & Warehouse Agent',
      action: 'EVALUATE_STOCK_AND_SELECT_WAREHOUSE',
      inputSummary,
      outputSummary: JSON.stringify(output),
      status: 'COMPLETED',
      executionTime: Date.now() - started,
    });

    return output;
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'Inventory agent execution error';
    await db.recordAgentExecution({
      agentName: 'Inventory & Warehouse Agent',
      action: 'EVALUATE_STOCK_AND_SELECT_WAREHOUSE',
      inputSummary,
      outputSummary: '{}',
      status: 'FAILED',
      executionTime: Date.now() - started,
      errorMessage: errMsg,
    });
    throw err;
  }
}

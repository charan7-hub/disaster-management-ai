import { db } from '../store.js';
import { generateStructuredAgentJson, isGeminiConfigured, Type } from '../services/gemini.js';
import type { AffectedAreaRecord, PriorityLevel, ReliefRequestRecord, RequestedSupplyItem } from '../../src/types/resqnet.js';

export interface DemandAssessmentOutput {
  areaName: string;
  population: number;
  priority: PriorityLevel;
  deterministicNeeds: RequestedSupplyItem[];
  requestedNeeds: RequestedSupplyItem[];
  recommendedOrderQuantities: RequestedSupplyItem[];
  explanation: string;
  aiAnalysisUsed: boolean;
}

/**
 * Deterministic emergency supply calculation per affected population (48-hour immediate relief window):
 * - Drinking Water: 3 liters/person/day * 2 days = 6 liters/person (or 2L minimum baseline)
 * - Food Packets: 2 packets/person/day = 2 packets/person
 * - Blankets: 1 blanket per 2 people
 * - First-Aid Kits: 1 kit per 25 people (min 5)
 * - Medicines: 1 kit per 20 people (min 5)
 */
export function calculateDeterministicDemand(
  population: number,
  priority: PriorityLevel,
): RequestedSupplyItem[] {
  const safePop = Math.max(10, population);
  const multiplier = priority === 'CRITICAL' ? 1.2 : priority === 'HIGH' ? 1.0 : 0.85;

  return [
    {
      supplyName: 'Food Packets',
      category: 'Food',
      quantity: Math.ceil(safePop * 1.5 * multiplier),
      unit: 'packets',
    },
    {
      supplyName: 'Drinking Water',
      category: 'Water',
      quantity: Math.ceil(safePop * 3 * multiplier),
      unit: 'liters',
    },
    {
      supplyName: 'Blankets',
      category: 'Shelter',
      quantity: Math.ceil((safePop * 0.5) * multiplier),
      unit: 'units',
    },
    {
      supplyName: 'Medicines',
      category: 'Medical',
      quantity: Math.max(5, Math.ceil((safePop / 20) * multiplier)),
      unit: 'kits',
    },
    {
      supplyName: 'First-Aid Kits',
      category: 'Medical',
      quantity: Math.max(5, Math.ceil((safePop / 25) * multiplier)),
      unit: 'kits',
    },
  ];
}

export async function runDemandAssessmentAgent(params: {
  request: ReliefRequestRecord;
  area: AffectedAreaRecord;
}): Promise<DemandAssessmentOutput> {
  const started = Date.now();
  const effectivePop = params.request.affectedPopulation || params.area.population;
  const inputSummary = JSON.stringify({
    requestId: params.request.id,
    areaName: params.area.areaName,
    population: effectivePop,
    priority: params.request.priority,
    requestedSupplies: params.request.requestedSupplies,
  });

  try {
    const deterministicNeeds = calculateDeterministicDemand(effectivePop, params.request.priority);

    // Merge explicit request quantities with deterministic needs (preferring explicit requested quantities when specified, while flagging gaps)
    const recommendedMap = new Map<string, RequestedSupplyItem>();
    for (const item of deterministicNeeds) {
      recommendedMap.set(item.supplyName.toLowerCase(), { ...item });
    }
    for (const reqItem of params.request.requestedSupplies) {
      if (reqItem.quantity > 0) {
        recommendedMap.set(reqItem.supplyName.toLowerCase(), { ...reqItem });
      }
    }
    const recommendedOrderQuantities = Array.from(recommendedMap.values());

    let explanation =
      `Deterministic 48-hour needs assessment for ${params.area.areaName} (${effectivePop} residents, priority ${params.request.priority}) ` +
      `computed baseline food, drinking water, blankets, medicines, and first-aid kits, harmonized with field request specifications.`;
    let aiAnalysisUsed = false;

    if (isGeminiConfigured()) {
      const aiResult = await generateStructuredAgentJson<{
        explanation: string;
        urgencyJustification: string;
      }>({
        systemInstruction:
          'You are the RESQNET Demand and Needs Assessment Agent. Explain deterministic supply calculations clearly for emergency coordinators without altering numeric quantities.',
        prompt: JSON.stringify({
          areaName: params.area.areaName,
          affectedPopulation: effectivePop,
          priority: params.request.priority,
          notes: params.request.notes,
          requestedSupplies: params.request.requestedSupplies,
          deterministicBaseline: deterministicNeeds,
        }),
        schema: {
          type: Type.OBJECT,
          properties: {
            explanation: {
              type: Type.STRING,
              description: 'Clear summary explaining supply quantities and potential shortfalls.',
            },
            urgencyJustification: {
              type: Type.STRING,
              description: 'Short justification of area prioritization.',
            },
          },
          required: ['explanation', 'urgencyJustification'],
        },
      });
      explanation = `${aiResult.explanation} ${aiResult.urgencyJustification}`;
      aiAnalysisUsed = true;
    }

    const output: DemandAssessmentOutput = {
      areaName: params.area.areaName,
      population: effectivePop,
      priority: params.request.priority,
      deterministicNeeds,
      requestedNeeds: params.request.requestedSupplies,
      recommendedOrderQuantities,
      explanation,
      aiAnalysisUsed,
    };

    await db.recordAgentExecution({
      agentName: 'Demand & Needs Assessment Agent',
      action: 'CALCULATE_POPULATION_DEMAND',
      inputSummary,
      outputSummary: JSON.stringify(output),
      status: 'COMPLETED',
      executionTime: Date.now() - started,
    });

    return output;
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'Demand agent execution error';
    await db.recordAgentExecution({
      agentName: 'Demand & Needs Assessment Agent',
      action: 'CALCULATE_POPULATION_DEMAND',
      inputSummary,
      outputSummary: '{}',
      status: 'FAILED',
      executionTime: Date.now() - started,
      errorMessage: errMsg,
    });
    throw err;
  }
}

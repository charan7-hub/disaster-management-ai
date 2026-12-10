import { db } from '../store.js';
import { fetchOpenMeteoWeather } from '../services/weather.js';
import { generateStructuredAgentJson, isGeminiConfigured, Type } from '../services/gemini.js';
import { haversineDistanceKm } from '../services/routing.js';
import type { AffectedAreaRecord, DisasterEventRecord, PriorityLevel, SeverityLevel } from '../../src/types/resqnet.js';

export interface WeatherAgentOutput {
  locationName: string;
  observedWeather: {
    temperatureC: number;
    rainfallMm: number;
    windSpeedKmh: number;
    humidityPct: number;
    condition: string;
    riskLevel: SeverityLevel;
    source: string;
    observedAt: string;
    isStale: boolean;
  };
  forecastSummary: {
    peakRainfallMmNext12h: number;
    peakWindKmhNext12h: number;
    forecastRiskLevel: SeverityLevel;
    note: string;
  };
  distanceFromDisasterEpicenterKm: number;
  withinHazardZone: boolean;
  recommendedPriority: PriorityLevel;
  riskAssessment: string;
  aiAnalysisUsed: boolean;
}

export async function runWeatherAndDisasterAgent(params: {
  disaster: DisasterEventRecord;
  area: AffectedAreaRecord;
}): Promise<WeatherAgentOutput> {
  const started = Date.now();
  const inputSummary = JSON.stringify({
    disasterId: params.disaster.id,
    disasterType: params.disaster.disasterType,
    areaId: params.area.id,
    areaName: params.area.areaName,
    coordinates: [params.area.latitude, params.area.longitude],
  });

  try {
    const wx = await fetchOpenMeteoWeather(
      params.area.areaName,
      params.area.latitude,
      params.area.longitude,
      true,
    );

    const distKm = haversineDistanceKm(
      params.area.latitude,
      params.area.longitude,
      params.disaster.latitude,
      params.disaster.longitude,
    );
    const withinHazardZone = distKm <= Math.max(1, params.disaster.affectedRadius);

    const peakRain = wx.hourlyForecast.length
      ? Math.max(...wx.hourlyForecast.map((h) => h.rainfall))
      : wx.observed.rainfall;
    const peakWind = wx.hourlyForecast.length
      ? Math.max(...wx.hourlyForecast.map((h) => h.windSpeed))
      : wx.observed.windSpeed;

    const riskOrder: Record<SeverityLevel, number> = { LOW: 1, MODERATE: 2, HIGH: 3, CRITICAL: 4 };
    const forecastRiskLevel: SeverityLevel = wx.hourlyForecast.reduce<SeverityLevel>(
      (acc, h) => (riskOrder[h.riskLevel] > riskOrder[acc] ? h.riskLevel : acc),
      wx.observed.riskLevel,
    );

    let recommendedPriority: PriorityLevel = params.area.priority;
    let riskAssessment =
      `Observed conditions at ${params.area.areaName}: ${wx.observed.weatherCondition}, ` +
      `${wx.observed.temperature}°C, rainfall ${wx.observed.rainfall} mm, wind ${wx.observed.windSpeed} km/h ` +
      `(Risk: ${wx.observed.riskLevel}; Source: ${wx.observed.source}). ` +
      `12h forecast peak rainfall: ${peakRain} mm, peak wind: ${peakWind} km/h. ` +
      `Location is ${distKm} km from ${params.disaster.name} epicenter (${withinHazardZone ? 'inside' : 'outside'} ${params.disaster.affectedRadius} km hazard radius).`;
    let aiAnalysisUsed = false;

    if (isGeminiConfigured()) {
      const aiResult = await generateStructuredAgentJson<{
        recommendedPriority: PriorityLevel;
        riskAssessment: string;
        forecastObservationDistinction: string;
      }>({
        systemInstruction:
          'You are the RESQNET Weather and Disaster Intelligence Agent. Evaluate flood, cyclone, heavy rainfall, and extreme heat hazards using only the provided telemetry. Clearly distinguish current observations from hourly forecasts. Never invent official government emergency warnings.',
        prompt: JSON.stringify({
          scenario: {
            disasterName: params.disaster.name,
            disasterType: params.disaster.disasterType,
            disasterSeverity: params.disaster.severity,
            areaName: params.area.areaName,
            population: params.area.population,
            distanceFromEpicenterKm: distKm,
            withinHazardZone,
          },
          currentObservation: wx.observed,
          hourlyForecastPeak: { peakRainMm: peakRain, peakWindKmh: peakWind, forecastRiskLevel },
        }),
        schema: {
          type: Type.OBJECT,
          properties: {
            recommendedPriority: {
              type: Type.STRING,
              description: 'One of CRITICAL, HIGH, MEDIUM, LOW',
            },
            riskAssessment: {
              type: Type.STRING,
              description: 'Concise factual risk evaluation separating observed vs forecast data.',
            },
            forecastObservationDistinction: {
              type: Type.STRING,
              description: 'Explicit statement distinguishing observed weather from forecast estimates.',
            },
          },
          required: ['recommendedPriority', 'riskAssessment', 'forecastObservationDistinction'],
        },
      });

      if (['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'].includes(aiResult.recommendedPriority)) {
        recommendedPriority = aiResult.recommendedPriority;
      }
      riskAssessment = `${aiResult.riskAssessment} ${aiResult.forecastObservationDistinction}`;
      aiAnalysisUsed = true;
    }

    const output: WeatherAgentOutput = {
      locationName: params.area.areaName,
      observedWeather: {
        temperatureC: wx.observed.temperature,
        rainfallMm: wx.observed.rainfall,
        windSpeedKmh: wx.observed.windSpeed,
        humidityPct: wx.observed.humidity,
        condition: wx.observed.weatherCondition,
        riskLevel: wx.observed.riskLevel,
        source: wx.observed.source,
        observedAt: wx.observed.observedAt,
        isStale: wx.isStale,
      },
      forecastSummary: {
        peakRainfallMmNext12h: peakRain,
        peakWindKmhNext12h: peakWind,
        forecastRiskLevel,
        note: 'Hourly forecast values are Open-Meteo model projections and distinct from current observations.',
      },
      distanceFromDisasterEpicenterKm: distKm,
      withinHazardZone,
      recommendedPriority,
      riskAssessment,
      aiAnalysisUsed,
    };

    await db.recordAgentExecution({
      agentName: 'Weather & Disaster Intelligence Agent',
      action: 'ASSESS_WEATHER_AND_HAZARD_RISK',
      inputSummary,
      outputSummary: JSON.stringify(output),
      status: 'COMPLETED',
      executionTime: Date.now() - started,
    });

    return output;
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'Weather agent execution error';
    await db.recordAgentExecution({
      agentName: 'Weather & Disaster Intelligence Agent',
      action: 'ASSESS_WEATHER_AND_HAZARD_RISK',
      inputSummary,
      outputSummary: '{}',
      status: 'FAILED',
      executionTime: Date.now() - started,
      errorMessage: errMsg,
    });
    throw err;
  }
}

import type { DisasterEventRecord, RouteGeometry, SeverityLevel } from '../../src/types/resqnet.js';

export function haversineDistanceKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Number((R * c).toFixed(2));
}

export interface RouteCandidate {
  routeIndex: number;
  distanceKm: number;
  estimatedDurationMin: number;
  riskScore: number;
  routeGeometry: RouteGeometry;
  routingProvider: string;
  isEstimated: boolean;
  warnings: string[];
  riskBreakdown: {
    distancePenalty: number;
    weatherPenalty: number;
    hazardOverlapPenalty: number;
    missingTelemetryWarning: string;
  };
}

export interface RouteCalculationResponse {
  selectedRoute: RouteCandidate;
  alternatives: RouteCandidate[];
  osrmUnavailable: boolean;
  osrmError?: string;
}

export function computeDeterministicRouteRisk(params: {
  distanceKm: number;
  weatherRisk: SeverityLevel;
  origin: { lat: number; lon: number };
  destination: { lat: number; lon: number };
  disaster?: DisasterEventRecord | null;
  isEstimated: boolean;
}): {
  riskScore: number;
  warnings: string[];
  riskBreakdown: RouteCandidate['riskBreakdown'];
} {
  const distancePenalty = Math.min(25, Number((params.distanceKm * 0.25).toFixed(1)));
  const weatherWeight: Record<SeverityLevel, number> = {
    LOW: 5,
    MODERATE: 18,
    HIGH: 34,
    CRITICAL: 48,
  };
  const weatherPenalty = weatherWeight[params.weatherRisk];

  let hazardOverlapPenalty = 0;
  const warnings: string[] = [
    'Live road-closure and traffic congestion telemetry is not available from OSRM public demo routing.',
  ];

  if (params.disaster) {
    const destDist = haversineDistanceKm(
      params.destination.lat,
      params.destination.lon,
      params.disaster.latitude,
      params.disaster.longitude,
    );
    const originDist = haversineDistanceKm(
      params.origin.lat,
      params.origin.lon,
      params.disaster.latitude,
      params.disaster.longitude,
    );
    const radius = Math.max(1, params.disaster.affectedRadius);

    if (destDist <= radius) {
      hazardOverlapPenalty += 18;
      warnings.push(
        `Destination lies ${destDist} km from epicenter (within ${radius} km ${params.disaster.disasterType} hazard zone). Field verification required before dispatch.`,
      );
    }
    if (originDist <= radius) {
      hazardOverlapPenalty += 8;
      warnings.push(`Origin warehouse is within ${radius} km of reported disaster zone.`);
    }
  }

  if (params.isEstimated) {
    warnings.push(
      'ESTIMATED ROUTE ONLY: OSRM road network routing was unavailable; straight-line Haversine distance and 40 km/h emergency road estimate used.',
    );
  }

  const rawScore = distancePenalty + weatherPenalty + hazardOverlapPenalty + (params.isEstimated ? 10 : 0);
  const riskScore = Math.min(100, Math.round(rawScore));

  return {
    riskScore,
    warnings,
    riskBreakdown: {
      distancePenalty,
      weatherPenalty,
      hazardOverlapPenalty,
      missingTelemetryWarning: 'No live traffic or municipal road-closure feed connected.',
    },
  };
}

const osrmCache = new Map<string, { expiresAt: number; result: RouteCalculationResponse }>();
const OSRM_CACHE_TTL_MS = 300_000;

export async function calculateOsrmRoutes(params: {
  origin: { lat: number; lon: number };
  destination: { lat: number; lon: number };
  weatherRisk?: SeverityLevel;
  disaster?: DisasterEventRecord | null;
}): Promise<RouteCalculationResponse> {
  const baseUrl = (process.env.OSRM_BASE_URL || 'https://router.project-osrm.org').replace(/\/$/, '');
  const weatherRisk = params.weatherRisk || 'MODERATE';
  const isTest = process.env.NODE_ENV === 'test' || Boolean(process.env.VITEST);

  const cacheKey = `${params.origin.lat.toFixed(4)},${params.origin.lon.toFixed(4)}->${params.destination.lat.toFixed(4)},${params.destination.lon.toFixed(4)}|${weatherRisk}|${params.disaster?.id || 'none'}`;
  if (!isTest) {
    const cached = osrmCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.result;
    }
  }

  const url =
    `${baseUrl}/route/v1/driving/` +
    `${params.origin.lon},${params.origin.lat};${params.destination.lon},${params.destination.lat}` +
    `?overview=full&geometries=geojson&alternatives=true`;

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3500);
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    clearTimeout(timeout);

    if (!res.ok) {
      throw new Error(`OSRM returned HTTP ${res.status}`);
    }

    const data = (await res.json()) as {
      code?: string;
      message?: string;
      routes?: Array<{
        distance: number;
        duration: number;
        geometry: { type: 'LineString'; coordinates: [number, number][] };
      }>;
    };

    if (data.code !== 'Ok' || !data.routes || data.routes.length === 0) {
      throw new Error(data.message || `OSRM routing returned status ${data.code || 'Unknown'}`);
    }

    const candidates: RouteCandidate[] = data.routes.map((rt, idx) => {
      const distanceKm = Number((rt.distance / 1000).toFixed(2));
      const estimatedDurationMin = Math.max(1, Math.round(rt.duration / 60));
      const { riskScore, warnings, riskBreakdown } = computeDeterministicRouteRisk({
        distanceKm,
        weatherRisk,
        origin: params.origin,
        destination: params.destination,
        disaster: params.disaster,
        isEstimated: false,
      });

      return {
        routeIndex: idx + 1,
        distanceKm,
        estimatedDurationMin,
        riskScore,
        routeGeometry: rt.geometry,
        routingProvider: `OSRM (${baseUrl})`,
        isEstimated: false,
        warnings,
        riskBreakdown,
      };
    });

    candidates.sort((a, b) => a.riskScore - b.riskScore || a.estimatedDurationMin - b.estimatedDurationMin);

    const output: RouteCalculationResponse = {
      selectedRoute: candidates[0],
      alternatives: candidates,
      osrmUnavailable: false,
    };

    if (!isTest) {
      osrmCache.set(cacheKey, {
        expiresAt: Date.now() + OSRM_CACHE_TTL_MS,
        result: output,
      });
    }

    return output;
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'OSRM routing request failed';
    const straightKm = haversineDistanceKm(
      params.origin.lat,
      params.origin.lon,
      params.destination.lat,
      params.destination.lon,
    );
    // Conservative 1.25 road tortuosity factor for fallback estimate, explicitly marked isEstimated: true
    const estDistanceKm = Number(Math.max(0.5, straightKm * 1.25).toFixed(2));
    const estDurationMin = Math.max(5, Math.round((estDistanceKm / 35) * 60));

    const { riskScore, warnings, riskBreakdown } = computeDeterministicRouteRisk({
      distanceKm: estDistanceKm,
      weatherRisk,
      origin: params.origin,
      destination: params.destination,
      disaster: params.disaster,
      isEstimated: true,
    });

    const fallbackRoute: RouteCandidate = {
      routeIndex: 1,
      distanceKm: estDistanceKm,
      estimatedDurationMin: estDurationMin,
      riskScore,
      routeGeometry: {
        type: 'LineString',
        coordinates: [
          [params.origin.lon, params.origin.lat],
          [params.destination.lon, params.destination.lat],
        ],
      },
      routingProvider: 'FALLBACK_HAVERSINE_ESTIMATE',
      isEstimated: true,
      warnings,
      riskBreakdown,
    };

    return {
      selectedRoute: fallbackRoute,
      alternatives: [fallbackRoute],
      osrmUnavailable: true,
      osrmError: `OSRM road calculation unavailable (${errMsg}). Preserved request with an estimated fallback corridor.`,
    };
  }
}

export function advanceAlongLineString(params: {
  coordinates: [number, number][];
  currentLat: number;
  currentLon: number;
  fractionPerStep?: number;
}): {
  nextLatitude: number;
  nextLongitude: number;
  waypointIndex: number;
  totalWaypoints: number;
  progressPct: number;
  reachedDestination: boolean;
} {
  const raw = params.coordinates;
  if (raw.length === 0) {
    return {
      nextLatitude: params.currentLat,
      nextLongitude: params.currentLon,
      waypointIndex: 0,
      totalWaypoints: 0,
      progressPct: 0,
      reachedDestination: false,
    };
  }
  if (raw.length === 1) {
    return {
      nextLatitude: Number(raw[0][1].toFixed(5)),
      nextLongitude: Number(raw[0][0].toFixed(5)),
      waypointIndex: 0,
      totalWaypoints: 1,
      progressPct: 100,
      reachedDestination: true,
    };
  }

  // Ensure smooth progression even when route has few vertices (e.g. demo or fallback corridors)
  let dense: [number, number][] = raw;
  if (raw.length < 12) {
    const expanded: [number, number][] = [];
    const subdivisions = Math.max(2, Math.ceil(12 / (raw.length - 1)));
    for (let i = 0; i < raw.length - 1; i++) {
      const [lonA, latA] = raw[i];
      const [lonB, latB] = raw[i + 1];
      for (let s = 0; s < subdivisions; s++) {
        const t = s / subdivisions;
        expanded.push([lonA + (lonB - lonA) * t, latA + (latB - latA) * t]);
      }
    }
    expanded.push(raw[raw.length - 1]);
    dense = expanded;
  }

  let closestIdx = 0;
  let closestDist = Infinity;
  for (let i = 0; i < dense.length; i++) {
    const [lon, lat] = dense[i];
    const d = haversineDistanceKm(params.currentLat, params.currentLon, lat, lon);
    if (d < closestDist) {
      closestDist = d;
      closestIdx = i;
    }
  }

  const maxIdx = dense.length - 1;
  const fraction = params.fractionPerStep ?? 0.16;
  const step = Math.max(1, Math.ceil(maxIdx * fraction));

  // If the vehicle hasn't joined the route corridor yet and is closest to the start, snap to start first
  let nextIdx: number;
  if (closestIdx === 0 && closestDist > 0.35) {
    nextIdx = 0;
  } else {
    nextIdx = Math.min(maxIdx, closestIdx + step);
  }

  const [nextLon, nextLat] = dense[nextIdx];
  return {
    nextLatitude: Number(nextLat.toFixed(5)),
    nextLongitude: Number(nextLon.toFixed(5)),
    waypointIndex: nextIdx,
    totalWaypoints: dense.length,
    progressPct: Math.round((nextIdx / maxIdx) * 100),
    reachedDestination: nextIdx >= maxIdx,
  };
}


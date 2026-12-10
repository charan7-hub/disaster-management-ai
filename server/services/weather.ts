import { db } from '../store.js';
import type { SeverityLevel, WeatherRecordItem, WeatherThresholds } from '../../src/types/resqnet.js';

export interface HourlyForecastPoint {
  time: string;
  temperature: number;
  rainfall: number;
  windSpeed: number;
  humidity: number;
  riskLevel: SeverityLevel;
}

export interface LiveWeatherResult {
  observed: WeatherRecordItem;
  hourlyForecast: HourlyForecastPoint[];
  source: string;
  fetchedAt: string;
  isStale: boolean;
  error?: string;
}

export function classifyWeatherRisk(
  metrics: { rainfall: number; windSpeed: number; temperature: number },
  thresholds: WeatherThresholds,
): SeverityLevel {
  if (
    metrics.rainfall >= thresholds.rainfallCriticalMm ||
    metrics.windSpeed >= thresholds.windCriticalKmh ||
    metrics.temperature >= thresholds.tempCriticalC
  ) {
    return 'CRITICAL';
  }
  if (
    metrics.rainfall >= thresholds.rainfallHighMm ||
    metrics.windSpeed >= thresholds.windHighKmh ||
    metrics.temperature >= thresholds.tempHighC
  ) {
    return 'HIGH';
  }
  if (
    metrics.rainfall >= thresholds.rainfallHighMm * 0.4 ||
    metrics.windSpeed >= thresholds.windHighKmh * 0.55 ||
    metrics.temperature >= thresholds.tempHighC - 4
  ) {
    return 'MODERATE';
  }
  return 'LOW';
}

export function describeWmoWeatherCode(code: number): string {
  if (code === 0) return 'Clear sky';
  if (code <= 3) return 'Partly cloudy';
  if (code <= 48) return 'Fog or mist';
  if (code <= 57) return 'Drizzle';
  if (code <= 67) return 'Rain';
  if (code <= 77) return 'Snowfall';
  if (code <= 82) return 'Rain showers';
  if (code <= 86) return 'Snow showers';
  if (code >= 95) return 'Thunderstorm';
  return 'Variable conditions';
}

const weatherCache = new Map<string, { expiresAt: number; result: LiveWeatherResult }>();
const WEATHER_CACHE_TTL_MS = 120_000;

export async function fetchOpenMeteoWeather(
  locationName: string,
  latitude: number,
  longitude: number,
  persist = true,
  bypassCache = false,
): Promise<LiveWeatherResult> {
  const isTest = process.env.NODE_ENV === 'test' || Boolean(process.env.VITEST);
  const cacheKey = `${latitude.toFixed(2)},${longitude.toFixed(2)}`;
  if (!isTest && !bypassCache) {
    const cached = weatherCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.result;
    }
  }

  const thresholds = await db.getWeatherThresholds();
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(latitude)}` +
    `&longitude=${encodeURIComponent(longitude)}` +
    `&current=temperature_2m,relative_humidity_2m,precipitation,rain,wind_speed_10m,weather_code` +
    `&hourly=temperature_2m,relative_humidity_2m,precipitation,wind_speed_10m` +
    `&forecast_days=1&timezone=auto`;

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4500);
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    clearTimeout(timeout);

    if (!response.ok) {
      throw new Error(`Open-Meteo responded with HTTP ${response.status}`);
    }

    const data = (await response.json()) as {
      current?: {
        time?: string;
        temperature_2m?: number;
        relative_humidity_2m?: number;
        precipitation?: number;
        rain?: number;
        wind_speed_10m?: number;
        weather_code?: number;
      };
      hourly?: {
        time?: string[];
        temperature_2m?: number[];
        relative_humidity_2m?: number[];
        precipitation?: number[];
        wind_speed_10m?: number[];
      };
    };

    const current = data.current || {};
    const temperature = Number(current.temperature_2m ?? 0);
    const rainfall = Number(current.rain ?? current.precipitation ?? 0);
    const windSpeed = Number(current.wind_speed_10m ?? 0);
    const humidity = Number(current.relative_humidity_2m ?? 0);
    const weatherCondition = describeWmoWeatherCode(Number(current.weather_code ?? 0));
    const riskLevel = classifyWeatherRisk({ rainfall, windSpeed, temperature }, thresholds);
    const observedAt = current.time ? new Date(current.time).toISOString() : new Date().toISOString();

    const recordPayload: Omit<WeatherRecordItem, 'id'> = {
      locationName,
      latitude,
      longitude,
      temperature,
      rainfall,
      windSpeed,
      humidity,
      weatherCondition,
      riskLevel,
      source: 'Open-Meteo API (Observed)',
      isForecast: false,
      observedAt,
    };

    const observed = persist
      ? await db.createWeatherRecord(recordPayload)
      : { id: 'transient', ...recordPayload };

    const hourly = data.hourly || {};
    const times = hourly.time || [];
    const hourlyForecast: HourlyForecastPoint[] = times.slice(0, 12).map((t, idx) => {
      const hTemp = Number(hourly.temperature_2m?.[idx] ?? temperature);
      const hRain = Number(hourly.precipitation?.[idx] ?? 0);
      const hWind = Number(hourly.wind_speed_10m?.[idx] ?? windSpeed);
      const hHum = Number(hourly.relative_humidity_2m?.[idx] ?? humidity);
      return {
        time: t,
        temperature: hTemp,
        rainfall: hRain,
        windSpeed: hWind,
        humidity: hHum,
        riskLevel: classifyWeatherRisk({ rainfall: hRain, windSpeed: hWind, temperature: hTemp }, thresholds),
      };
    });

    const finalResult: LiveWeatherResult = {
      observed,
      hourlyForecast,
      source: 'Open-Meteo API',
      fetchedAt: new Date().toISOString(),
      isStale: false,
    };

    if (!isTest) {
      weatherCache.set(cacheKey, {
        expiresAt: Date.now() + WEATHER_CACHE_TTL_MS,
        result: finalResult,
      });
    }

    return finalResult;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Open-Meteo API unavailable';
    const existing = await db.listWeatherRecords(30);
    const nearest = existing.find(
      (r) => Math.abs(r.latitude - latitude) < 0.25 && Math.abs(r.longitude - longitude) < 0.25,
    );

    if (nearest) {
      return {
        observed: nearest,
        hourlyForecast: [],
        source: `${nearest.source} (Cached / Stale)`,
        fetchedAt: nearest.observedAt,
        isStale: true,
        error: `Live weather refresh failed (${message}). Showing last stored observation.`,
      };
    }

    return {
      observed: {
        id: 'unavailable',
        locationName,
        latitude,
        longitude,
        temperature: 0,
        rainfall: 0,
        windSpeed: 0,
        humidity: 0,
        weatherCondition: 'Weather telemetry unavailable',
        riskLevel: 'MODERATE',
        source: 'Unavailable (Open-Meteo unreachable)',
        isForecast: false,
        observedAt: new Date().toISOString(),
      },
      hourlyForecast: [],
      source: 'Unavailable',
      fetchedAt: new Date().toISOString(),
      isStale: true,
      error: `Open-Meteo API request failed: ${message}`,
    };
  }
}

import fs from 'fs';
import os from 'os';
import path from 'path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../server/app.js';
import { classifyWeatherRisk } from '../server/services/weather.js';
import { calculateDeterministicDemand } from '../server/agents/demandAgent.js';
import { evaluateWarehousesDeterministic } from '../server/agents/inventoryAgent.js';
import { advanceAlongLineString, computeDeterministicRouteRisk } from '../server/services/routing.js';
import { DEFAULT_WEATHER_THRESHOLDS } from '../server/store.js';

const testStoreFile = path.join(os.tmpdir(), `resqnet-test-${Date.now()}.json`);
process.env.RESQNET_STORE_FILE = testStoreFile;
process.env.NODE_ENV = 'test';
// Disable external Gemini key during isolated unit tests so deterministic agents execute predictably without network dependency
const originalGeminiKey = process.env.GEMINI_API_KEY;
delete process.env.GEMINI_API_KEY;

const app = createApp();

describe('RESQNET AI End-to-End Platform & Security Tests', () => {
  let adminToken = '';
  let operatorToken = '';
  let disasterId = '';
  let areaId = '';
  let warehouseId = '';
  let inventoryId = '';
  let vehicleId = '';
  let requestId = '';
  let orderId = '';

  beforeAll(() => {
    if (fs.existsSync(testStoreFile)) {
      fs.unlinkSync(testStoreFile);
    }
  });

  afterAll(() => {
    if (originalGeminiKey) process.env.GEMINI_API_KEY = originalGeminiKey;
    if (fs.existsSync(testStoreFile)) {
      fs.unlinkSync(testStoreFile);
    }
  });

  it('returns health check metadata without exposing secrets', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.service).toBe('RESQNET AI');
    expect(res.body.geminiConfigured).toBe(false);
    expect(JSON.stringify(res.body)).not.toContain('passwordHash');
  });

  it('registers first admin user, hashes password, and enforces login + RBAC permissions', async () => {
    const regAdmin = await request(app).post('/api/auth/register').send({
      name: 'Coordinator Admin',
      email: 'admin@resqnet.test',
      password: 'SecurePassword123',
      role: 'ADMIN',
      seedDemo: true,
    });
    expect(regAdmin.status).toBe(201);
    expect(regAdmin.body.user.role).toBe('ADMIN');
    expect(regAdmin.body.token).toBeTruthy();
    adminToken = regAdmin.body.token;

    const regOperator = await request(app).post('/api/auth/register').send({
      name: 'Field Operator',
      email: 'operator@resqnet.test',
      password: 'SecurePassword123',
      role: 'FIELD_OPERATOR',
    });
    expect(regOperator.status).toBe(201);
    expect(regOperator.body.user.role).toBe('FIELD_OPERATOR');
    operatorToken = regOperator.body.token;

    const badLogin = await request(app).post('/api/auth/login').send({
      email: 'admin@resqnet.test',
      password: 'WrongPassword',
    });
    expect(badLogin.status).toBe(401);

    // Operator cannot access Admin overview
    const forbiddenAdmin = await request(app)
      .get('/api/admin/overview')
      .set('Authorization', `Bearer ${operatorToken}`);
    expect(forbiddenAdmin.status).toBe(403);

    // Admin can access Admin overview
    const okAdmin = await request(app)
      .get('/api/admin/overview')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(okAdmin.status).toBe(200);
    expect(okAdmin.body.users.length).toBe(2);
  });

  it('classifies weather risk thresholds accurately and handles Open-Meteo responses', async () => {
    expect(
      classifyWeatherRisk({ rainfall: 2, windSpeed: 12, temperature: 28 }, DEFAULT_WEATHER_THRESHOLDS),
    ).toBe('LOW');
    expect(
      classifyWeatherRisk({ rainfall: 14, windSpeed: 20, temperature: 30 }, DEFAULT_WEATHER_THRESHOLDS),
    ).toBe('HIGH');
    expect(
      classifyWeatherRisk({ rainfall: 30, windSpeed: 80, temperature: 31 }, DEFAULT_WEATHER_THRESHOLDS),
    ).toBe('CRITICAL');

    // Mock Open-Meteo API fetch
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          current: {
            time: '2026-12-10T08:00',
            temperature_2m: 29.4,
            relative_humidity_2m: 88,
            rain: 18.2,
            wind_speed_10m: 52,
            weather_code: 65,
          },
          hourly: {
            time: ['2026-12-10T09:00', '2026-12-10T10:00'],
            temperature_2m: [29.0, 28.5],
            relative_humidity_2m: [90, 91],
            precipitation: [26.0, 12.0],
            wind_speed_10m: [58, 42],
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const wxRes = await request(app)
      .post('/api/weather/fetch')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ locationName: 'Kovvur', latitude: 17.0156, longitude: 81.7279 });

    expect(wxRes.status).toBe(200);
    expect(wxRes.body.observed.riskLevel).toBe('HIGH');
    expect(wxRes.body.hourlyForecast.length).toBe(2);
    expect(wxRes.body.isStale).toBe(false);
    fetchSpy.mockRestore();
  });

  it('computes deterministic demand and warehouse evaluation with shortage detection', () => {
    const demand = calculateDeterministicDemand(1000, 'CRITICAL');
    expect(demand.find((d) => d.supplyName === 'Food Packets')?.quantity).toBe(1800);
    expect(demand.find((d) => d.supplyName === 'Drinking Water')?.quantity).toBe(3600);

    const stepped = advanceAlongLineString({
      coordinates: [
        [81.8, 17.0],
        [81.78, 17.01],
        [81.75, 17.02],
      ],
      currentLat: 17.0,
      currentLon: 81.8,
    });
    expect(stepped.progressPct).toBeGreaterThan(0);
    expect(stepped.nextLatitude).toBeGreaterThan(17.0);

    const risk = computeDeterministicRouteRisk({
      distanceKm: 15,
      weatherRisk: 'HIGH',
      origin: { lat: 17.0, lon: 81.8 },
      destination: { lat: 17.01, lon: 81.73 },
      disaster: {
        id: 'd1',
        name: 'Flood',
        disasterType: 'Flood',
        description: 'Flood',
        severity: 'CRITICAL',
        status: 'ACTIVE',
        latitude: 17.0,
        longitude: 81.8,
        affectedRadius: 20,
        isDemo: true,
        createdAt: new Date().toISOString(),
      },
      isEstimated: true,
    });
    expect(risk.riskScore).toBeGreaterThan(50);
    expect(risk.warnings.some((w) => w.includes('ESTIMATED ROUTE ONLY'))).toBe(true);

    const ranked = evaluateWarehousesDeterministic({
      warehouses: [
        { id: 'w1', name: 'Depot A', address: 'A', latitude: 17.0, longitude: 81.8, status: 'OPERATIONAL', isDemo: false },
      ],
      inventory: [
        {
          id: 'i1',
          warehouseId: 'w1',
          supplyName: 'Food Packets',
          category: 'Food',
          quantityAvailable: 400,
          quantityReserved: 0,
          unit: 'packets',
          minimumStock: 100,
          updatedAt: new Date().toISOString(),
        },
      ],
      area: {
        id: 'a1',
        disasterId: 'd1',
        areaName: 'Village',
        population: 1000,
        priority: 'CRITICAL',
        latitude: 17.02,
        longitude: 81.75,
        isDemo: false,
        reportedAt: new Date().toISOString(),
      },
      requiredSupplies: [{ supplyName: 'Food Packets', category: 'Food', quantity: 1000, unit: 'packets' }],
    });
    expect(ranked[0].shortages[0].shortageQty).toBe(600);
  });

  it('creates disaster, area, warehouse, inventory, vehicle, prevents negative stock, and executes 5-agent orchestrator + order transitions', async () => {
    const disRes = await request(app)
      .post('/api/disasters')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Test Monsoon Surge',
        disasterType: 'Flood',
        description: 'Automated test flood event',
        severity: 'CRITICAL',
        latitude: 17.05,
        longitude: 81.82,
        affectedRadius: 15,
      });
    expect(disRes.status).toBe(201);
    disasterId = disRes.body.disaster.id;

    const areaRes = await request(app)
      .post('/api/areas')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        disasterId,
        areaName: 'Test Riverside Ward',
        population: 200,
        priority: 'CRITICAL',
        latitude: 17.06,
        longitude: 81.81,
      });
    expect(areaRes.status).toBe(201);
    areaId = areaRes.body.area.id;

    const whRes = await request(app)
      .post('/api/warehouses')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Test Supply Depot',
        address: 'Sector 1',
        latitude: 17.04,
        longitude: 81.83,
      });
    expect(whRes.status).toBe(201);
    warehouseId = whRes.body.warehouse.id;

    const invRes = await request(app)
      .post('/api/inventory')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        warehouseId,
        supplyName: 'Food Packets',
        category: 'Food',
        quantityAvailable: 500,
        unit: 'packets',
        minimumStock: 100,
      });
    expect(invRes.status).toBe(201);
    inventoryId = invRes.body.item.id;

    // Prevent negative inventory adjustment
    const negInvRes = await request(app)
      .patch(`/api/inventory/${inventoryId}/adjust`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ delta: -600 });
    expect(negInvRes.status).toBe(400);

    const vehRes = await request(app)
      .post('/api/vehicles')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        registrationNumber: 'TEST-TR-01',
        vehicleType: 'Relief Truck',
        capacity: 5000,
        currentLatitude: 17.041,
        currentLongitude: 81.829,
        driverName: 'Test Driver',
      });
    expect(vehRes.status).toBe(201);
    vehicleId = vehRes.body.vehicle.id;

    const reqRes = await request(app)
      .post('/api/requests')
      .set('Authorization', `Bearer ${operatorToken}`)
      .send({
        disasterId,
        areaId,
        affectedPopulation: 200,
        priority: 'CRITICAL',
        requestedSupplies: [{ supplyName: 'Food Packets', category: 'Food', quantity: 200, unit: 'packets' }],
      });
    expect(reqRes.status).toBe(201);
    requestId = reqRes.body.request.id;

    // Mock OSRM and Open-Meteo during orchestrator run so test stays deterministic
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      const u = String(url);
      if (u.includes('open-meteo')) {
        return new Response(
          JSON.stringify({
            current: { temperature_2m: 28, relative_humidity_2m: 85, rain: 12, wind_speed_10m: 35, weather_code: 63 },
            hourly: { time: ['2026-12-10T09:00'], temperature_2m: [28], relative_humidity_2m: [85], precipitation: [12], wind_speed_10m: [35] },
          }),
          { status: 200 },
        );
      }
      // Simulate OSRM unavailable to verify fallback route preservation
      return new Response('Service Unavailable', { status: 503 });
    });

    const orchRes = await request(app)
      .post('/api/agents/orchestrate')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ requestId });
    fetchSpy.mockRestore();

    expect(orchRes.status).toBe(201);
    expect(orchRes.body.proposedOrder.status).toBe('AWAITING_APPROVAL');
    expect(orchRes.body.fleetRouteReport.osrmUnavailable).toBe(true);
    expect(orchRes.body.fleetRouteReport.selectedRoute.isEstimated).toBe(true);
    orderId = orchRes.body.proposedOrder.id;

    // Operator cannot approve orders (RBAC check)
    const opApprove = await request(app)
      .post(`/api/orders/${orderId}/approve`)
      .set('Authorization', `Bearer ${operatorToken}`);
    expect(opApprove.status).toBe(403);

    // Invalid state transition: cannot reserve before approval
    const earlyReserve = await request(app)
      .post(`/api/orders/${orderId}/reserve`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(earlyReserve.status).toBe(400);

    // Valid workflow: Approve -> Reserve Inventory -> Assign Vehicle -> In Transit -> Delivered
    const approveRes = await request(app)
      .post(`/api/orders/${orderId}/approve`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.order.status).toBe('APPROVED');

    const reserveRes = await request(app)
      .post(`/api/orders/${orderId}/reserve`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(reserveRes.status).toBe(200);
    expect(reserveRes.body.order.status).toBe('INVENTORY_RESERVED');

    const assignRes = await request(app)
      .post(`/api/orders/${orderId}/assign-vehicle`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ vehicleId });
    expect(assignRes.status).toBe(200);
    expect(assignRes.body.order.status).toBe('VEHICLE_ASSIGNED');

    const transitRes = await request(app)
      .patch(`/api/orders/${orderId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'IN_TRANSIT' });
    expect(transitRes.status).toBe(200);
    expect(transitRes.body.order.status).toBe('IN_TRANSIT');

    const stepRes = await request(app)
      .post(`/api/orders/${orderId}/transit-step`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(stepRes.status).toBe(200);
    expect(stepRes.body.label).toBe('DEMO SIMULATION');
    expect(stepRes.body.vehicle.isSimulated).toBe(true);
    expect(stepRes.body.totalWaypoints).toBeGreaterThan(2);

    const deliveredRes = await request(app)
      .patch(`/api/orders/${orderId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'DELIVERED' });
    expect(deliveredRes.status).toBe(200);
    expect(deliveredRes.body.order.status).toBe('DELIVERED');

    const stepAfterDelivered = await request(app)
      .post(`/api/orders/${orderId}/transit-step`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(stepAfterDelivered.status).toBe(400);

    // Verify agent logs persisted in database
    const logsRes = await request(app)
      .get('/api/agents/executions')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(logsRes.status).toBe(200);
    expect(logsRes.body.executions.length).toBeGreaterThanOrEqual(5);
  });

  it('calculates AI shortest-distance matrix, multi-warehouse stock plan, and vehicle-to-depot distances', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      const u = String(url);
      if (u.includes('open-meteo')) {
        return new Response(
          JSON.stringify({
            current: { temperature_2m: 29, relative_humidity_2m: 82, rain: 4, wind_speed_10m: 20, weather_code: 3 },
            hourly: { time: ['2026-12-10T09:00'], temperature_2m: [29], relative_humidity_2m: [82], precipitation: [4], wind_speed_10m: [20] },
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          code: 'Ok',
          routes: [
            {
              distance: 8400,
              duration: 780,
              geometry: {
                type: 'LineString',
                coordinates: [
                  [81.83, 17.04],
                  [81.81, 17.06],
                ],
              },
            },
          ],
        }),
        { status: 200 },
      );
    });

    const sdRes = await request(app)
      .post('/api/ai/shortest-distance')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ areaId });
    expect(sdRes.status).toBe(200);
    expect(sdRes.body.bestCandidate.totalDistanceKm).toBeGreaterThan(0);
    expect(sdRes.body.candidates.length).toBeGreaterThan(0);

    const scRes = await request(app)
      .post('/api/ai/stock-calculator')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ areaId, durationDays: 3, priority: 'CRITICAL', disasterType: 'Flood' });
    expect(scRes.status).toBe(200);
    expect(scRes.body.lines.length).toBe(5);
    expect(scRes.body.aiReplenishmentActions.length).toBeGreaterThan(0);

    const vdRes = await request(app)
      .post('/api/ai/vehicle-distance')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ warehouseId });
    expect(vdRes.status).toBe(200);
    expect(vdRes.body.rows.length).toBeGreaterThan(0);
    expect(vdRes.body.rows[0].roadDistanceKm).toBeGreaterThan(0);

    const bootRes = await request(app)
      .get('/api/workspace/bootstrap')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(bootRes.status).toBe(200);
    expect(bootRes.body.mapConfig.attribution).toContain('OpenStreetMap');
    expect(bootRes.body.summary.activeDisasters).toBeGreaterThan(0);
    expect(bootRes.body.disasters.length).toBeGreaterThan(0);
    expect(bootRes.body.affectedAreas.length).toBeGreaterThan(0);
    expect(bootRes.body.warehouses.length).toBeGreaterThan(0);
    expect(bootRes.body.inventory.length).toBeGreaterThan(0);
    expect(bootRes.body.vehicles.length).toBeGreaterThan(0);
    expect(bootRes.body.orders.length).toBeGreaterThan(0);
    expect(bootRes.body.executions.length).toBeGreaterThan(0);

    fetchSpy.mockRestore();
  });
});

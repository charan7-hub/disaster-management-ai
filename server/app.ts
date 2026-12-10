import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { db } from './store.js';
import {
  clearSessionCookie,
  extractSessionToken,
  hashPassword,
  requireAuth,
  requireRole,
  setSessionCookie,
  signSessionToken,
  verifyCsrfProtection,
  verifyPassword,
  verifySessionToken,
  type AuthenticatedRequest,
} from './security.js';
import { fetchOpenMeteoWeather } from './services/weather.js';
import { advanceAlongLineString, calculateOsrmRoutes } from './services/routing.js';
import { isGeminiConfigured } from './services/gemini.js';
import { isTiDbConfigured } from './prisma.js';
import { runWeatherAndDisasterAgent } from './agents/weatherAgent.js';
import { runLogisticsOrchestrator } from './agents/orchestrator.js';
import { runFleetAndRouteAgent } from './agents/fleetRouteAgent.js';
import {
  runAiShortestRouteMatrix,
  runAiStockCalculator,
  runAiVehicleDistanceAdvisor,
} from './services/aiLogistics.js';
import type { OrderStatus, PriorityLevel, SeverityLevel, UserRole, VehicleStatus } from '../src/types/resqnet.js';

const USER_ROLES = [
  'ADMIN',
  'DISASTER_COORDINATOR',
  'WAREHOUSE_MANAGER',
  'FLEET_MANAGER',
  'FIELD_OPERATOR',
] as const;

const SEVERITY_LEVELS = ['LOW', 'MODERATE', 'HIGH', 'CRITICAL'] as const;
const PRIORITY_LEVELS = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'] as const;
const VEHICLE_STATUSES = ['AVAILABLE', 'ASSIGNED', 'IN_TRANSIT', 'DELIVERED', 'MAINTENANCE'] as const;
const ORDER_STATUSES = [
  'REQUESTED',
  'ANALYSING',
  'AWAITING_APPROVAL',
  'APPROVED',
  'INVENTORY_RESERVED',
  'VEHICLE_ASSIGNED',
  'IN_TRANSIT',
  'DELIVERED',
  'CANCELLED',
  'FAILED',
] as const;

export function createApp(): Express {
  const app = express();
  app.set('trust proxy', 1);

  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  // Rate limiting for sensitive endpoints (relaxed in test runs)
  const isTest = process.env.NODE_ENV === 'test' || Boolean(process.env.VITEST);
  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: isTest ? 500 : 60,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many authentication attempts. Please try again shortly.' },
  });

  const agentLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: isTest ? 200 : 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'AI agent rate limit reached. Please wait a moment.' },
  });

  // Attach verified session user on every API request
  app.use('/api', verifyCsrfProtection);
  app.use('/api', async (req: AuthenticatedRequest, _res: Response, next: NextFunction) => {
    try {
      const token = extractSessionToken(req);
      if (token) {
        const userId = verifySessionToken(token);
        if (userId) {
          const user = await db.findUserById(userId);
          if (user) req.currentUser = user;
        }
      }
      next();
    } catch (err) {
      next(err);
    }
  });

  // ---------------- HEALTH & PUBLIC CONFIG ----------------
  app.get('/api/health', async (_req: Request, res: Response) => {
    res.json({
      ok: true,
      service: 'RESQNET AI',
      databaseMode: db.getMode(),
      tidbConfigured: isTiDbConfigured(),
      geminiConfigured: isGeminiConfigured(),
      osmTileUrl: process.env.OSM_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
      osrmBaseUrl: process.env.OSRM_BASE_URL || 'https://router.project-osrm.org',
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/config/map', (_req: Request, res: Response) => {
    res.json({
      tileUrl: process.env.OSM_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
      attribution: '© OpenStreetMap contributors',
      osrmBaseUrl: process.env.OSRM_BASE_URL || 'https://router.project-osrm.org',
    });
  });

  // ---------------- AUTHENTICATION ----------------
  app.get('/api/auth/status', async (req: AuthenticatedRequest, res: Response) => {
    const userCount = await db.countUsers();
    res.json({
      hasUsers: userCount > 0,
      authenticated: Boolean(req.currentUser),
      user: req.currentUser || null,
    });
  });

  app.post('/api/auth/register', authLimiter, async (req: AuthenticatedRequest, res: Response) => {
    const schema = z.object({
      name: z.string().trim().min(2).max(120),
      email: z.string().trim().email().max(191),
      password: z.string().min(8).max(128),
      role: z.enum(USER_ROLES).optional(),
      seedDemo: z.boolean().optional(),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid registration data.' });
      return;
    }

    const totalUsers = await db.countUsers();
    let assignedRole: UserRole = parsed.data.role || 'FIELD_OPERATOR';
    // Only the very first account (when zero users exist) or an existing ADMIN can register an ADMIN account
    if (assignedRole === 'ADMIN' && totalUsers > 0 && req.currentUser?.role !== 'ADMIN') {
      assignedRole = 'DISASTER_COORDINATOR';
    }
    if (totalUsers === 0) {
      assignedRole = parsed.data.role || 'ADMIN';
    }

    try {
      const user = await db.createUser({
        name: parsed.data.name,
        email: parsed.data.email,
        passwordHash: hashPassword(parsed.data.password),
        role: assignedRole,
      });

      if (parsed.data.seedDemo) {
        await db.seedDemoScenario(user.id, false);
      }

      await db.recordAuditLog({
        userId: user.id,
        action: 'USER_REGISTERED',
        entityType: 'User',
        entityId: user.id,
        details: `Role: ${user.role}`,
      });

      const token = signSessionToken(user.id);
      setSessionCookie(req, res, token);
      res.status(201).json({ user, token });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Registration failed.';
      res.status(409).json({ error: message });
    }
  });

  app.post('/api/auth/login', authLimiter, async (req: Request, res: Response) => {
    const schema = z.object({
      email: z.string().trim().email(),
      password: z.string().min(1),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Valid email and password are required.' });
      return;
    }

    const found = await db.findUserByEmail(parsed.data.email);
    if (!found || !verifyPassword(parsed.data.password, found.passwordHash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const user = {
      id: found.id,
      name: found.name,
      email: found.email,
      role: found.role,
      createdAt: found.createdAt,
    };
    const token = signSessionToken(user.id);
    setSessionCookie(req, res, token);

    await db.recordAuditLog({
      userId: user.id,
      action: 'USER_LOGIN',
      entityType: 'User',
      entityId: user.id,
    });

    res.json({ user, token });
  });

  app.post('/api/auth/logout', (req: Request, res: Response) => {
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    res.json({ user: req.currentUser });
  });

  // ---------------- DASHBOARD & ANALYTICS ----------------
  app.get('/api/workspace/bootstrap', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const data = await db.getWorkspaceBootstrap(req.currentUser?.id);
    res.json({
      mapConfig: {
        tileUrl: process.env.OSM_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
        attribution: '© OpenStreetMap contributors',
        osrmBaseUrl: process.env.OSRM_BASE_URL || 'https://router.project-osrm.org',
      },
      ...data,
    });
  });

  app.get('/api/dashboard/summary', requireAuth, async (_req: Request, res: Response) => {
    const summary = await db.getDashboardSummary();
    res.json(summary);
  });

  app.get('/api/analytics', requireAuth, async (_req: Request, res: Response) => {
    const boot = await db.getWorkspaceBootstrap();
    const { summary, requests, orders, inventory, executions, weatherRecords } = boot;

    const requestsByPriority = PRIORITY_LEVELS.map((p) => ({
      priority: p,
      count: requests.filter((r) => r.priority === p).length,
    }));

    const ordersByStatus = ORDER_STATUSES.map((s) => ({
      status: s,
      count: orders.filter((o) => o.status === s).length,
    })).filter((item) => item.count > 0);

    const inventoryByCategoryMap = new Map<string, { available: number; reserved: number; minimum: number }>();
    for (const item of inventory) {
      const cur = inventoryByCategoryMap.get(item.category) || { available: 0, reserved: 0, minimum: 0 };
      cur.available += item.quantityAvailable;
      cur.reserved += item.quantityReserved;
      cur.minimum += item.minimumStock;
      inventoryByCategoryMap.set(item.category, cur);
    }

    const agentPerformanceMap = new Map<string, { runs: number; failures: number; totalMs: number }>();
    for (const ex of executions) {
      const cur = agentPerformanceMap.get(ex.agentName) || { runs: 0, failures: 0, totalMs: 0 };
      cur.runs += 1;
      if (ex.status === 'FAILED') cur.failures += 1;
      cur.totalMs += ex.executionTime;
      agentPerformanceMap.set(ex.agentName, cur);
    }

    res.json({
      summary,
      requestsByPriority,
      ordersByStatus,
      inventoryByCategory: Array.from(inventoryByCategoryMap.entries()).map(([category, vals]) => ({
        category,
        ...vals,
      })),
      agentPerformance: Array.from(agentPerformanceMap.entries()).map(([agentName, vals]) => ({
        agentName,
        runs: vals.runs,
        failures: vals.failures,
        avgMs: vals.runs > 0 ? Math.round(vals.totalMs / vals.runs) : 0,
      })),
      recentWeatherCount: weatherRecords.length,
    });
  });

  // ---------------- DISASTERS & AFFECTED AREAS ----------------
  app.get('/api/disasters', requireAuth, async (_req: Request, res: Response) => {
    const [disasters, areas] = await Promise.all([db.listDisasters(), db.listAffectedAreas()]);
    res.json({ disasters, affectedAreas: areas });
  });

  app.post(
    '/api/disasters',
    requireAuth,
    requireRole(['ADMIN', 'DISASTER_COORDINATOR', 'FIELD_OPERATOR']),
    async (req: AuthenticatedRequest, res: Response) => {
      const schema = z.object({
        name: z.string().trim().min(3).max(180),
        disasterType: z.string().trim().min(2).max(80),
        description: z.string().trim().min(5).max(2000),
        severity: z.enum(SEVERITY_LEVELS),
        latitude: z.number().min(-90).max(90),
        longitude: z.number().min(-180).max(180),
        affectedRadius: z.number().min(0.5).max(500),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid disaster data.' });
        return;
      }

      const created = await db.createDisaster(parsed.data);
      await db.recordAuditLog({
        userId: req.currentUser?.id,
        action: 'DISASTER_CREATED',
        entityType: 'DisasterEvent',
        entityId: created.id,
        details: `${created.name} (${created.severity})`,
      });
      await db.createNotification({
        title: `New Disaster Event: ${created.name}`,
        message: `${created.disasterType} (${created.severity}) registered at ${created.latitude.toFixed(4)}, ${created.longitude.toFixed(4)}.`,
        severity: created.severity,
      });
      res.status(201).json({ disaster: created });
    },
  );

  app.patch(
    '/api/disasters/:id',
    requireAuth,
    requireRole(['ADMIN', 'DISASTER_COORDINATOR']),
    async (req: AuthenticatedRequest, res: Response) => {
      const schema = z.object({
        status: z.enum(['ACTIVE', 'CONTAINED', 'RESOLVED']),
        severity: z.enum(SEVERITY_LEVELS).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid status update.' });
        return;
      }
      const updated = await db.updateDisasterStatus(
        String(req.params.id),
        parsed.data.status,
        parsed.data.severity as SeverityLevel | undefined,
      );
      res.json({ disaster: updated });
    },
  );

  app.post(
    '/api/areas',
    requireAuth,
    requireRole(['ADMIN', 'DISASTER_COORDINATOR', 'FIELD_OPERATOR']),
    async (req: AuthenticatedRequest, res: Response) => {
      const schema = z.object({
        disasterId: z.string().min(1),
        areaName: z.string().trim().min(2).max(160),
        population: z.number().int().min(1).max(10000000),
        priority: z.enum(PRIORITY_LEVELS),
        latitude: z.number().min(-90).max(90),
        longitude: z.number().min(-180).max(180),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid area payload.' });
        return;
      }
      try {
        const area = await db.createAffectedArea(parsed.data);
        await db.recordAuditLog({
          userId: req.currentUser?.id,
          action: 'AFFECTED_AREA_REGISTERED',
          entityType: 'AffectedArea',
          entityId: area.id,
          details: `${area.areaName} (pop ${area.population})`,
        });
        res.status(201).json({ area });
      } catch (err) {
        res.status(404).json({ error: err instanceof Error ? err.message : 'Failed to create area.' });
      }
    },
  );

  // ---------------- WEATHER (OPEN-METEO) ----------------
  app.get('/api/weather/records', requireAuth, async (_req: Request, res: Response) => {
    const [records, thresholds] = await Promise.all([
      db.listWeatherRecords(50),
      db.getWeatherThresholds(),
    ]);
    res.json({ records, thresholds });
  });

  app.post('/api/weather/fetch', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const schema = z.object({
      locationName: z.string().trim().min(1).max(140),
      latitude: z.number().min(-90).max(90),
      longitude: z.number().min(-180).max(180),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Valid locationName, latitude, and longitude are required.' });
      return;
    }

    const result = await fetchOpenMeteoWeather(
      parsed.data.locationName,
      parsed.data.latitude,
      parsed.data.longitude,
      true,
      true,
    );
    res.json(result);
  });

  app.patch(
    '/api/weather/thresholds',
    requireAuth,
    requireRole(['ADMIN', 'DISASTER_COORDINATOR']),
    async (req: AuthenticatedRequest, res: Response) => {
      const schema = z.object({
        rainfallHighMm: z.number().min(1).max(500).optional(),
        rainfallCriticalMm: z.number().min(2).max(500).optional(),
        windHighKmh: z.number().min(10).max(300).optional(),
        windCriticalKmh: z.number().min(20).max(350).optional(),
        tempHighC: z.number().min(20).max(60).optional(),
        tempCriticalC: z.number().min(25).max(65).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid weather threshold configuration.' });
        return;
      }
      const updated = await db.updateWeatherThresholds(parsed.data);
      await db.recordAuditLog({
        userId: req.currentUser?.id,
        action: 'WEATHER_THRESHOLDS_UPDATED',
        entityType: 'Config',
        entityId: 'weather_thresholds',
        details: JSON.stringify(updated),
      });
      res.json({ thresholds: updated });
    },
  );

  // ---------------- RELIEF REQUESTS ----------------
  app.get('/api/requests', requireAuth, async (_req: Request, res: Response) => {
    const requests = await db.listReliefRequests();
    res.json({ requests });
  });

  app.post('/api/requests', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const schema = z.object({
      disasterId: z.string().min(1),
      areaId: z.string().min(1),
      affectedPopulation: z.number().int().min(1).max(10000000),
      priority: z.enum(PRIORITY_LEVELS),
      notes: z.string().max(1000).optional(),
      requestedSupplies: z
        .array(
          z.object({
            supplyName: z.string().trim().min(1),
            category: z.string().trim().min(1),
            quantity: z.number().int().min(1).max(1000000),
            unit: z.string().trim().min(1),
          }),
        )
        .min(1),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid relief request.' });
      return;
    }

    try {
      const created = await db.createReliefRequest({
        ...parsed.data,
        requestedBy: req.currentUser!.id,
      });
      await db.recordAuditLog({
        userId: req.currentUser!.id,
        action: 'RELIEF_REQUEST_SUBMITTED',
        entityType: 'ReliefRequest',
        entityId: created.id,
        details: `Priority ${created.priority}, pop ${created.affectedPopulation}`,
      });
      await db.createNotification({
        title: `New ${created.priority} Relief Request`,
        message: `${created.area?.areaName || 'Affected area'} requested ${created.requestedSupplies.length} supply types.`,
        severity: created.priority === 'CRITICAL' ? 'CRITICAL' : 'HIGH',
      });
      res.status(201).json({ request: created });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to create request.' });
    }
  });

  app.patch(
    '/api/requests/:id/status',
    requireAuth,
    requireRole(['ADMIN', 'DISASTER_COORDINATOR']),
    async (req: AuthenticatedRequest, res: Response) => {
      const schema = z.object({
        status: z.enum(['APPROVED', 'REJECTED', 'PENDING']),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid request status.' });
        return;
      }
      const updated = await db.updateReliefRequestStatus(String(req.params.id), parsed.data.status);
      await db.recordAuditLog({
        userId: req.currentUser?.id,
        action: `REQUEST_${parsed.data.status}`,
        entityType: 'ReliefRequest',
        entityId: updated.id,
      });
      res.json({ request: updated });
    },
  );

  // ---------------- WAREHOUSES & INVENTORY ----------------
  app.get('/api/warehouses', requireAuth, async (_req: Request, res: Response) => {
    const [warehouses, inventory] = await Promise.all([db.listWarehouses(), db.listInventory()]);
    res.json({ warehouses, inventory });
  });

  app.post(
    '/api/warehouses',
    requireAuth,
    requireRole(['ADMIN', 'WAREHOUSE_MANAGER', 'DISASTER_COORDINATOR']),
    async (req: AuthenticatedRequest, res: Response) => {
      const schema = z.object({
        name: z.string().trim().min(2).max(160),
        address: z.string().trim().min(3).max(255),
        latitude: z.number().min(-90).max(90),
        longitude: z.number().min(-180).max(180),
        status: z.enum(['OPERATIONAL', 'LIMITED', 'CLOSED']).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid warehouse fields.' });
        return;
      }
      const warehouse = await db.createWarehouse(parsed.data);
      await db.recordAuditLog({
        userId: req.currentUser?.id,
        action: 'WAREHOUSE_CREATED',
        entityType: 'Warehouse',
        entityId: warehouse.id,
        details: warehouse.name,
      });
      res.status(201).json({ warehouse });
    },
  );

  app.get('/api/inventory', requireAuth, async (req: Request, res: Response) => {
    const warehouseId = typeof req.query.warehouseId === 'string' ? req.query.warehouseId : undefined;
    const inventory = await db.listInventory(warehouseId);
    res.json({ inventory });
  });

  app.post(
    '/api/inventory',
    requireAuth,
    requireRole(['ADMIN', 'WAREHOUSE_MANAGER']),
    async (req: AuthenticatedRequest, res: Response) => {
      const schema = z.object({
        warehouseId: z.string().min(1),
        supplyName: z.string().trim().min(2).max(140),
        category: z.string().trim().min(2).max(80),
        quantityAvailable: z.number().int().min(0).max(10000000),
        unit: z.string().trim().min(1).max(40),
        minimumStock: z.number().int().min(0).max(1000000),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid inventory item.' });
        return;
      }
      try {
        const item = await db.upsertInventoryItem(parsed.data);
        await db.recordAuditLog({
          userId: req.currentUser?.id,
          action: 'INVENTORY_UPSERTED',
          entityType: 'Inventory',
          entityId: item.id,
          details: `${item.supplyName}: ${item.quantityAvailable} ${item.unit}`,
        });
        res.status(201).json({ item });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Inventory update failed.' });
      }
    },
  );

  app.patch(
    '/api/inventory/:id/adjust',
    requireAuth,
    requireRole(['ADMIN', 'WAREHOUSE_MANAGER']),
    async (req: AuthenticatedRequest, res: Response) => {
      const schema = z.object({ delta: z.number().int().min(-1000000).max(1000000) });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Valid integer delta required.' });
        return;
      }
      try {
        const item = await db.adjustInventoryQuantity(String(req.params.id), parsed.data.delta);
        await db.recordAuditLog({
          userId: req.currentUser?.id,
          action: 'INVENTORY_ADJUSTED',
          entityType: 'Inventory',
          entityId: item.id,
          details: `Delta ${parsed.data.delta > 0 ? '+' : ''}${parsed.data.delta} -> ${item.quantityAvailable} ${item.unit}`,
        });
        res.json({ item });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Adjustment failed.' });
      }
    },
  );

  // ---------------- VEHICLES & GPS TRACKING ----------------
  app.get('/api/vehicles', requireAuth, async (_req: Request, res: Response) => {
    const vehicles = await db.listVehicles();
    res.json({ vehicles });
  });

  app.post(
    '/api/vehicles',
    requireAuth,
    requireRole(['ADMIN', 'FLEET_MANAGER', 'DISASTER_COORDINATOR']),
    async (req: AuthenticatedRequest, res: Response) => {
      const schema = z.object({
        registrationNumber: z.string().trim().min(3).max(60),
        vehicleType: z.string().trim().min(2).max(80),
        capacity: z.number().int().min(10).max(500000),
        currentLatitude: z.number().min(-90).max(90),
        currentLongitude: z.number().min(-180).max(180),
        driverName: z.string().trim().min(2).max(120),
        status: z.enum(VEHICLE_STATUSES).optional(),
        isSimulated: z.boolean().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid vehicle payload.' });
        return;
      }
      try {
        const vehicle = await db.createVehicle(parsed.data);
        await db.recordAuditLog({
          userId: req.currentUser?.id,
          action: 'VEHICLE_REGISTERED',
          entityType: 'Vehicle',
          entityId: vehicle.id,
          details: vehicle.registrationNumber,
        });
        res.status(201).json({ vehicle });
      } catch (err) {
        res.status(409).json({ error: err instanceof Error ? err.message : 'Vehicle creation failed.' });
      }
    },
  );

  app.patch(
    '/api/vehicles/:id',
    requireAuth,
    requireRole(['ADMIN', 'FLEET_MANAGER', 'DISASTER_COORDINATOR', 'FIELD_OPERATOR']),
    async (req: AuthenticatedRequest, res: Response) => {
      const schema = z.object({
        currentLatitude: z.number().min(-90).max(90).optional(),
        currentLongitude: z.number().min(-180).max(180).optional(),
        status: z.enum(VEHICLE_STATUSES).optional(),
        isSimulated: z.boolean().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid vehicle update.' });
        return;
      }
      try {
        const vehicle = await db.updateVehicle(String(req.params.id), {
          currentLatitude: parsed.data.currentLatitude,
          currentLongitude: parsed.data.currentLongitude,
          status: parsed.data.status as VehicleStatus | undefined,
          isSimulated: parsed.data.isSimulated,
        });
        res.json({ vehicle });
      } catch (err) {
        res.status(404).json({ error: err instanceof Error ? err.message : 'Vehicle update failed.' });
      }
    },
  );

  app.post(
    '/api/vehicles/:id/simulate-step',
    requireAuth,
    requireRole(['ADMIN', 'FLEET_MANAGER', 'DISASTER_COORDINATOR']),
    async (req: AuthenticatedRequest, res: Response) => {
      const vehicles = await db.listVehicles();
      const target = vehicles.find((v) => v.id === String(req.params.id));
      if (!target) {
        res.status(404).json({ error: 'Vehicle not found.' });
        return;
      }

      const orders = await db.listReliefOrders();
      const activeOrder = orders.find(
        (o) => o.vehicleId === target.id && ['VEHICLE_ASSIGNED', 'IN_TRANSIT'].includes(o.status),
      );

      let nextLat = target.currentLatitude + (Math.random() - 0.5) * 0.015;
      let nextLon = target.currentLongitude + (Math.random() - 0.5) * 0.015;
      let progressPct: number | undefined;
      let reachedDestination = false;

      const activeCoords = activeOrder?.routes[0]?.routeGeometry.coordinates;
      if (activeCoords && activeCoords.length >= 2) {
        const stepped = advanceAlongLineString({
          coordinates: activeCoords,
          currentLat: target.currentLatitude,
          currentLon: target.currentLongitude,
        });
        nextLat = stepped.nextLatitude;
        nextLon = stepped.nextLongitude;
        progressPct = stepped.progressPct;
        reachedDestination = stepped.reachedDestination;
      } else if (activeOrder?.destinationArea) {
        nextLat = target.currentLatitude + (activeOrder.destinationArea.latitude - target.currentLatitude) * 0.28;
        nextLon = target.currentLongitude + (activeOrder.destinationArea.longitude - target.currentLongitude) * 0.28;
      }

      const updated = await db.updateVehicle(target.id, {
        currentLatitude: Number(nextLat.toFixed(5)),
        currentLongitude: Number(nextLon.toFixed(5)),
        isSimulated: true,
      });

      res.json({
        vehicle: updated,
        progressPct,
        reachedDestination,
        label: 'DEMO SIMULATION',
      });
    },
  );

  // ---------------- ROUTE OPTIMISATION (OSRM) ----------------
  app.post('/api/routes/optimise', requireAuth, async (req: Request, res: Response) => {
    const schema = z.object({
      warehouseId: z.string().min(1),
      areaId: z.string().min(1),
      disasterId: z.string().optional(),
      weatherRisk: z.enum(SEVERITY_LEVELS).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'warehouseId and areaId are required.' });
      return;
    }

    const [warehouses, areas, disasters] = await Promise.all([
      db.listWarehouses(),
      db.listAffectedAreas(),
      db.listDisasters(),
    ]);
    const warehouse = warehouses.find((w) => w.id === parsed.data.warehouseId);
    const area = areas.find((a) => a.id === parsed.data.areaId);
    const disaster = parsed.data.disasterId
      ? disasters.find((d) => d.id === parsed.data.disasterId)
      : disasters.find((d) => d.id === area?.disasterId);

    if (!warehouse || !area) {
      res.status(404).json({ error: 'Warehouse or affected area not found.' });
      return;
    }

    const wx = await fetchOpenMeteoWeather(area.areaName, area.latitude, area.longitude, false);
    const report = await runFleetAndRouteAgent({
      warehouse,
      area,
      disaster: disaster || null,
      weatherRisk: parsed.data.weatherRisk || wx.observed.riskLevel,
      requiredPayloadUnits: Math.max(200, Math.round(area.population * 0.5)),
    });

    res.json({
      ...report,
      weatherObserved: wx.observed,
    });
  });

  app.post('/api/routes/direct', requireAuth, async (req: Request, res: Response) => {
    const schema = z.object({
      originLat: z.number().min(-90).max(90),
      originLon: z.number().min(-180).max(180),
      destLat: z.number().min(-90).max(90),
      destLon: z.number().min(-180).max(180),
      weatherRisk: z.enum(SEVERITY_LEVELS).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid route coordinates.' });
      return;
    }

    const result = await calculateOsrmRoutes({
      origin: { lat: parsed.data.originLat, lon: parsed.data.originLon },
      destination: { lat: parsed.data.destLat, lon: parsed.data.destLon },
      weatherRisk: parsed.data.weatherRisk || 'MODERATE',
    });
    res.json(result);
  });

  // ---------------- RELIEF ORDERS & HUMAN-IN-THE-LOOP WORKFLOW ----------------
  app.get('/api/orders', requireAuth, async (_req: Request, res: Response) => {
    const orders = await db.listReliefOrders();
    res.json({ orders });
  });

  app.post(
    '/api/orders/:id/approve',
    requireAuth,
    requireRole(['ADMIN', 'DISASTER_COORDINATOR']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const order = await db.transitionOrderStatus(
          String(req.params.id),
          'APPROVED',
          req.currentUser!.id,
        );
        await db.createNotification({
          title: `Relief Order Approved`,
          message: `Order ${order.id} for ${order.destinationArea?.areaName || 'destination'} approved by ${req.currentUser!.name}. Ready for inventory reservation.`,
          severity: 'MODERATE',
        });
        res.json({ order });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Approval failed.' });
      }
    },
  );

  app.post(
    '/api/orders/:id/reserve',
    requireAuth,
    requireRole(['ADMIN', 'DISASTER_COORDINATOR', 'WAREHOUSE_MANAGER']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const order = await db.reserveOrderInventory(String(req.params.id), req.currentUser!.id);
        await db.createNotification({
          title: `Inventory Reserved`,
          message: `Stock reserved at ${order.warehouse?.name || 'warehouse'} for order ${order.id}. Ready for vehicle assignment.`,
          severity: 'LOW',
        });
        res.json({ order });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Inventory reservation failed.' });
      }
    },
  );

  app.post(
    '/api/orders/:id/assign-vehicle',
    requireAuth,
    requireRole(['ADMIN', 'DISASTER_COORDINATOR', 'FLEET_MANAGER']),
    async (req: AuthenticatedRequest, res: Response) => {
      const schema = z.object({ vehicleId: z.string().min(1) });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'vehicleId is required.' });
        return;
      }
      try {
        const order = await db.assignVehicleToOrder(
          String(req.params.id),
          parsed.data.vehicleId,
          req.currentUser!.id,
        );
        await db.createNotification({
          title: `Vehicle Assigned to Relief Order`,
          message: `Vehicle ${order.vehicle?.registrationNumber || parsed.data.vehicleId} assigned to order ${order.id}.`,
          severity: 'LOW',
        });
        res.json({ order });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Vehicle assignment failed.' });
      }
    },
  );

  app.patch(
    '/api/orders/:id/status',
    requireAuth,
    requireRole(['ADMIN', 'DISASTER_COORDINATOR', 'FLEET_MANAGER', 'WAREHOUSE_MANAGER']),
    async (req: AuthenticatedRequest, res: Response) => {
      const schema = z.object({ status: z.enum(ORDER_STATUSES) });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid target order status.' });
        return;
      }
      try {
        const order = await db.transitionOrderStatus(
          String(req.params.id),
          parsed.data.status as OrderStatus,
          req.currentUser!.id,
        );
        await db.createNotification({
          title: `Order Status Updated: ${order.status}`,
          message: `Order ${order.id} is now ${order.status}.`,
          severity: order.status === 'FAILED' || order.status === 'CANCELLED' ? 'HIGH' : 'LOW',
        });
        res.json({ order });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Order transition failed.' });
      }
    },
  );

  app.post(
    '/api/orders/:id/transit-step',
    requireAuth,
    requireRole(['ADMIN', 'DISASTER_COORDINATOR', 'FLEET_MANAGER']),
    async (req: AuthenticatedRequest, res: Response) => {
      const orders = await db.listReliefOrders();
      const order = orders.find((o) => o.id === String(req.params.id));
      if (!order) {
        res.status(404).json({ error: 'Relief order not found.' });
        return;
      }
      if (order.status !== 'IN_TRANSIT') {
        res.status(400).json({ error: 'Order must be IN_TRANSIT to step convoy along route waypoints.' });
        return;
      }
      if (!order.vehicleId || !order.vehicle) {
        res.status(400).json({ error: 'No vehicle is assigned to this order.' });
        return;
      }

      const route = order.routes[0];
      const coords =
        route && route.routeGeometry.coordinates.length >= 2
          ? route.routeGeometry.coordinates
          : order.warehouse && order.destinationArea
            ? ([
                [order.warehouse.longitude, order.warehouse.latitude],
                [order.destinationArea.longitude, order.destinationArea.latitude],
              ] as [number, number][])
            : [];

      if (coords.length < 2) {
        res.status(400).json({ error: 'Order does not have route coordinates to replay.' });
        return;
      }

      const stepped = advanceAlongLineString({
        coordinates: coords,
        currentLat: order.vehicle.currentLatitude,
        currentLon: order.vehicle.currentLongitude,
      });

      const vehicle = await db.updateVehicle(order.vehicleId, {
        currentLatitude: stepped.nextLatitude,
        currentLongitude: stepped.nextLongitude,
        isSimulated: true,
      });

      res.json({
        orderId: order.id,
        vehicle,
        progressPct: stepped.progressPct,
        waypointIndex: stepped.waypointIndex,
        totalWaypoints: stepped.totalWaypoints,
        reachedDestination: stepped.reachedDestination,
        isEstimatedRoute: route?.isEstimated ?? true,
        label: 'DEMO SIMULATION',
      });
    },
  );

  // ---------------- FIVE AI AGENTS & ORCHESTRATOR ----------------
  app.get('/api/agents/executions', requireAuth, async (_req: Request, res: Response) => {
    const executions = await db.listAgentExecutions(100);
    res.json({ executions });
  });

  app.post(
    '/api/agents/weather-assess',
    requireAuth,
    agentLimiter,
    async (req: Request, res: Response) => {
      const schema = z.object({
        disasterId: z.string().min(1),
        areaId: z.string().min(1),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'disasterId and areaId are required.' });
        return;
      }

      const [disasters, areas] = await Promise.all([db.listDisasters(), db.listAffectedAreas()]);
      const disaster = disasters.find((d) => d.id === parsed.data.disasterId);
      const area = areas.find((a) => a.id === parsed.data.areaId);
      if (!disaster || !area) {
        res.status(404).json({ error: 'Disaster or affected area not found.' });
        return;
      }

      try {
        const report = await runWeatherAndDisasterAgent({ disaster, area });
        res.json({ report });
      } catch (err) {
        res.status(502).json({ error: err instanceof Error ? err.message : 'Weather agent failed.' });
      }
    },
  );

  app.post(
    '/api/agents/orchestrate',
    requireAuth,
    agentLimiter,
    requireRole(['ADMIN', 'DISASTER_COORDINATOR', 'FIELD_OPERATOR']),
    async (req: AuthenticatedRequest, res: Response) => {
      const schema = z.object({ requestId: z.string().min(1) });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'requestId is required.' });
        return;
      }

      try {
        const result = await runLogisticsOrchestrator({
          requestId: parsed.data.requestId,
          actorUserId: req.currentUser!.id,
        });
        res.status(201).json(result);
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Orchestrator workflow failed.' });
      }
    },
  );

  // ---------------- AI LOGISTICS OPTIMIZER SUITE ----------------
  app.post(
    '/api/ai/shortest-distance',
    requireAuth,
    agentLimiter,
    async (req: Request, res: Response) => {
      const schema = z.object({
        areaId: z.string().min(1),
        disasterId: z.string().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'areaId is required.' });
        return;
      }
      try {
        const result = await runAiShortestRouteMatrix(parsed.data);
        res.json(result);
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Shortest-distance calculation failed.' });
      }
    },
  );

  app.post(
    '/api/ai/stock-calculator',
    requireAuth,
    agentLimiter,
    async (req: Request, res: Response) => {
      const schema = z.object({
        areaId: z.string().optional(),
        population: z.number().int().min(1).max(10000000).optional(),
        durationDays: z.number().int().min(1).max(30),
        priority: z.enum(PRIORITY_LEVELS),
        disasterType: z.string().max(80).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid stock calculation parameters.' });
        return;
      }
      try {
        const result = await runAiStockCalculator({
          areaId: parsed.data.areaId || undefined,
          population: parsed.data.population,
          durationDays: parsed.data.durationDays,
          priority: parsed.data.priority as PriorityLevel,
          disasterType: parsed.data.disasterType,
        });
        res.json(result);
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Stock calculation failed.' });
      }
    },
  );

  app.post(
    '/api/ai/vehicle-distance',
    requireAuth,
    agentLimiter,
    async (req: Request, res: Response) => {
      const schema = z.object({
        warehouseId: z.string().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid warehouse parameter.' });
        return;
      }
      try {
        const result = await runAiVehicleDistanceAdvisor({
          warehouseId: parsed.data.warehouseId || undefined,
        });
        res.json(result);
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Vehicle distance calculation failed.' });
      }
    },
  );

  // ---------------- NOTIFICATIONS & ADMIN ----------------
  app.get('/api/notifications', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const notifications = await db.listNotifications(req.currentUser?.id);
    res.json({ notifications });
  });

  app.patch('/api/notifications/:id/read', requireAuth, async (req: Request, res: Response) => {
    await db.markNotificationRead(String(req.params.id));
    res.json({ ok: true });
  });

  app.get(
    '/api/admin/overview',
    requireAuth,
    requireRole(['ADMIN', 'DISASTER_COORDINATOR']),
    async (_req: Request, res: Response) => {
      const [users, auditLogs, thresholds] = await Promise.all([
        db.listUsers(),
        db.listAuditLogs(100),
        db.getWeatherThresholds(),
      ]);
      res.json({
        users,
        auditLogs,
        thresholds,
        databaseMode: db.getMode(),
        tidbConfigured: isTiDbConfigured(),
        geminiConfigured: isGeminiConfigured(),
      });
    },
  );

  app.patch(
    '/api/admin/users/:id/role',
    requireAuth,
    requireRole(['ADMIN']),
    async (req: AuthenticatedRequest, res: Response) => {
      const schema = z.object({ role: z.enum(USER_ROLES) });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid role.' });
        return;
      }
      try {
        const updated = await db.updateUserRole(String(req.params.id), parsed.data.role as UserRole);
        await db.recordAuditLog({
          userId: req.currentUser!.id,
          action: 'USER_ROLE_UPDATED',
          entityType: 'User',
          entityId: updated.id,
          details: `New role: ${updated.role}`,
        });
        res.json({ user: updated });
      } catch (err) {
        res.status(404).json({ error: err instanceof Error ? err.message : 'User update failed.' });
      }
    },
  );

  app.post(
    '/api/demo/seed',
    requireAuth,
    requireRole(['ADMIN', 'DISASTER_COORDINATOR']),
    async (req: AuthenticatedRequest, res: Response) => {
      const reset = Boolean(req.body?.reset);
      const result = await db.seedDemoScenario(req.currentUser!.id, reset);
      await db.recordAuditLog({
        userId: req.currentUser!.id,
        action: reset ? 'DEMO_SCENARIO_RESET' : 'DEMO_SCENARIO_SEEDED',
        entityType: 'System',
        entityId: 'demo_flood_scenario',
      });
      res.json(result);
    },
  );

  // Safe JSON error handler
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const message = err instanceof Error ? err.message : 'Unexpected server error.';
    console.error('[RESQNET API Error]', message);
    res.status(500).json({ error: 'An internal server error occurred.' });
  });

  return app;
}

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { getPrisma, isTiDbConfigured } from './prisma.js';
import type {
  AffectedAreaRecord,
  AgentExecutionRecord,
  AgentStatus,
  AuditLogRecord,
  DashboardSummary,
  DisasterEventRecord,
  InventoryRecord,
  NotificationRecord,
  OrderItemRecord,
  OrderStatus,
  PriorityLevel,
  PublicUser,
  ReliefOrderRecord,
  ReliefRequestRecord,
  RequestStatus,
  RequestedSupplyItem,
  RouteGeometry,
  RouteRecord,
  SeverityLevel,
  UserRole,
  VehicleRecord,
  VehicleStatus,
  WarehouseRecord,
  WeatherRecordItem,
  WeatherThresholds,
} from '../src/types/resqnet.js';

export const DEFAULT_WEATHER_THRESHOLDS: WeatherThresholds = {
  rainfallHighMm: 10,
  rainfallCriticalMm: 25,
  windHighKmh: 45,
  windCriticalKmh: 75,
  tempHighC: 38,
  tempCriticalC: 43,
};

export const ALLOWED_ORDER_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  REQUESTED: ['ANALYSING', 'CANCELLED', 'FAILED'],
  ANALYSING: ['AWAITING_APPROVAL', 'CANCELLED', 'FAILED'],
  AWAITING_APPROVAL: ['APPROVED', 'CANCELLED', 'FAILED'],
  APPROVED: ['INVENTORY_RESERVED', 'CANCELLED', 'FAILED'],
  INVENTORY_RESERVED: ['VEHICLE_ASSIGNED', 'CANCELLED', 'FAILED'],
  VEHICLE_ASSIGNED: ['IN_TRANSIT', 'CANCELLED', 'FAILED'],
  IN_TRANSIT: ['DELIVERED', 'FAILED', 'CANCELLED'],
  DELIVERED: [],
  CANCELLED: [],
  FAILED: ['REQUESTED'],
};

interface InternalUser extends PublicUser {
  passwordHash: string;
}

interface LocalDbSchema {
  users: InternalUser[];
  disasters: DisasterEventRecord[];
  affectedAreas: AffectedAreaRecord[];
  reliefRequests: ReliefRequestRecord[];
  warehouses: WarehouseRecord[];
  inventory: Omit<InventoryRecord, 'warehouseName'>[];
  vehicles: VehicleRecord[];
  reliefOrders: Omit<ReliefOrderRecord, 'disaster' | 'warehouse' | 'destinationArea' | 'vehicle' | 'items' | 'routes'>[];
  orderItems: Omit<OrderItemRecord, 'supplyName' | 'category' | 'unit'>[];
  routes: RouteRecord[];
  weatherRecords: WeatherRecordItem[];
  agentExecutions: AgentExecutionRecord[];
  notifications: NotificationRecord[];
  auditLogs: AuditLogRecord[];
  weatherThresholds: WeatherThresholds;
}

function getLocalStorePath(): string {
  return process.env.RESQNET_STORE_FILE || path.join('/tmp', 'resqnet-local-store.json');
}

function emptyLocalDb(): LocalDbSchema {
  return {
    users: [],
    disasters: [],
    affectedAreas: [],
    reliefRequests: [],
    warehouses: [],
    inventory: [],
    vehicles: [],
    reliefOrders: [],
    orderItems: [],
    routes: [],
    weatherRecords: [],
    agentExecutions: [],
    notifications: [],
    auditLogs: [],
    weatherThresholds: { ...DEFAULT_WEATHER_THRESHOLDS },
  };
}

let lockChain: Promise<unknown> = Promise.resolve();

function withLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = lockChain.then(fn, fn);
  lockChain = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

let cachedPath: string | null = null;
let cachedData: LocalDbSchema | null = null;

function readLocalDb(): LocalDbSchema {
  const filePath = getLocalStorePath();
  if (cachedPath === filePath && cachedData) {
    return cachedData;
  }
  if (!fs.existsSync(filePath)) {
    cachedPath = filePath;
    cachedData = emptyLocalDb();
    return cachedData;
  }
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<LocalDbSchema>;
    cachedPath = filePath;
    cachedData = {
      ...emptyLocalDb(),
      ...parsed,
      weatherThresholds: {
        ...DEFAULT_WEATHER_THRESHOLDS,
        ...(parsed.weatherThresholds || {}),
      },
    };
    return cachedData;
  } catch {
    cachedPath = filePath;
    cachedData = emptyLocalDb();
    return cachedData;
  }
}

function writeLocalDb(data: LocalDbSchema): void {
  const filePath = getLocalStorePath();
  cachedPath = filePath;
  cachedData = data;
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.${crypto.randomUUID()}.tmp`;
  fs.writeFileSync(tempPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tempPath, filePath);
}

function toPublicUser(u: InternalUser): PublicUser {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role,
    createdAt: u.createdAt,
  };
}

function parseSupplies(raw: string): RequestedSupplyItem[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function parseGeometry(raw: string): RouteGeometry {
  try {
    const parsed = JSON.parse(raw);
    if (parsed && parsed.type === 'LineString' && Array.isArray(parsed.coordinates)) {
      return parsed;
    }
  } catch {
    // fallback
  }
  return { type: 'LineString', coordinates: [] };
}

function newId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
}

// Runtime settings cache (works for both TiDB and local store)
let runtimeWeatherThresholds: WeatherThresholds = { ...DEFAULT_WEATHER_THRESHOLDS };

export const db = {
  getMode(): 'tidb-prisma' | 'local-demo-store' {
    return isTiDbConfigured() ? 'tidb-prisma' : 'local-demo-store';
  },

  async getWeatherThresholds(): Promise<WeatherThresholds> {
    if (isTiDbConfigured()) {
      return { ...runtimeWeatherThresholds };
    }
    return withLock(async () => ({ ...readLocalDb().weatherThresholds }));
  },

  async updateWeatherThresholds(patch: Partial<WeatherThresholds>): Promise<WeatherThresholds> {
    if (isTiDbConfigured()) {
      runtimeWeatherThresholds = { ...runtimeWeatherThresholds, ...patch };
      return { ...runtimeWeatherThresholds };
    }
    return withLock(async () => {
      const store = readLocalDb();
      store.weatherThresholds = { ...store.weatherThresholds, ...patch };
      writeLocalDb(store);
      return { ...store.weatherThresholds };
    });
  },

  // ---------------- USERS & AUTH ----------------
  async countUsers(): Promise<number> {
    if (isTiDbConfigured()) {
      return getPrisma().user.count();
    }
    return withLock(async () => readLocalDb().users.length);
  },

  async findUserByEmail(email: string): Promise<InternalUser | null> {
    const normalized = email.trim().toLowerCase();
    if (isTiDbConfigured()) {
      const u = await getPrisma().user.findUnique({ where: { email: normalized } });
      if (!u) return null;
      return {
        id: u.id,
        name: u.name,
        email: u.email,
        passwordHash: u.passwordHash,
        role: u.role as UserRole,
        createdAt: u.createdAt.toISOString(),
      };
    }
    return withLock(async () => {
      const found = readLocalDb().users.find((u) => u.email.toLowerCase() === normalized);
      return found ? { ...found } : null;
    });
  },

  async findUserById(id: string): Promise<PublicUser | null> {
    if (isTiDbConfigured()) {
      const u = await getPrisma().user.findUnique({ where: { id } });
      if (!u) return null;
      return {
        id: u.id,
        name: u.name,
        email: u.email,
        role: u.role as UserRole,
        createdAt: u.createdAt.toISOString(),
      };
    }
    return withLock(async () => {
      const found = readLocalDb().users.find((u) => u.id === id);
      return found ? toPublicUser(found) : null;
    });
  },

  async listUsers(): Promise<PublicUser[]> {
    if (isTiDbConfigured()) {
      const users = await getPrisma().user.findMany({ orderBy: { createdAt: 'desc' } });
      return users.map((u) => ({
        id: u.id,
        name: u.name,
        email: u.email,
        role: u.role as UserRole,
        createdAt: u.createdAt.toISOString(),
      }));
    }
    return withLock(async () => readLocalDb().users.map(toPublicUser));
  },

  async createUser(input: {
    name: string;
    email: string;
    passwordHash: string;
    role: UserRole;
  }): Promise<PublicUser> {
    const normalizedEmail = input.email.trim().toLowerCase();
    if (isTiDbConfigured()) {
      const created = await getPrisma().user.create({
        data: {
          name: input.name.trim(),
          email: normalizedEmail,
          passwordHash: input.passwordHash,
          role: input.role,
        },
      });
      return {
        id: created.id,
        name: created.name,
        email: created.email,
        role: created.role as UserRole,
        createdAt: created.createdAt.toISOString(),
      };
    }
    return withLock(async () => {
      const store = readLocalDb();
      if (store.users.some((u) => u.email.toLowerCase() === normalizedEmail)) {
        throw new Error('An account with this email already exists.');
      }
      const user: InternalUser = {
        id: newId('usr'),
        name: input.name.trim(),
        email: normalizedEmail,
        passwordHash: input.passwordHash,
        role: input.role,
        createdAt: new Date().toISOString(),
      };
      store.users.push(user);
      writeLocalDb(store);
      return toPublicUser(user);
    });
  },

  async updateUserRole(userId: string, role: UserRole): Promise<PublicUser> {
    if (isTiDbConfigured()) {
      const updated = await getPrisma().user.update({
        where: { id: userId },
        data: { role },
      });
      return {
        id: updated.id,
        name: updated.name,
        email: updated.email,
        role: updated.role as UserRole,
        createdAt: updated.createdAt.toISOString(),
      };
    }
    return withLock(async () => {
      const store = readLocalDb();
      const idx = store.users.findIndex((u) => u.id === userId);
      if (idx === -1) throw new Error('User not found.');
      store.users[idx].role = role;
      writeLocalDb(store);
      return toPublicUser(store.users[idx]);
    });
  },

  // ---------------- DISASTERS & AFFECTED AREAS ----------------
  async listDisasters(): Promise<DisasterEventRecord[]> {
    if (isTiDbConfigured()) {
      const rows = await getPrisma().disasterEvent.findMany({ orderBy: { createdAt: 'desc' } });
      return rows.map((d) => ({
        ...d,
        severity: d.severity as SeverityLevel,
        createdAt: d.createdAt.toISOString(),
      }));
    }
    return withLock(async () =>
      [...readLocalDb().disasters].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    );
  },

  async createDisaster(input: {
    name: string;
    disasterType: string;
    description: string;
    severity: SeverityLevel;
    status?: string;
    latitude: number;
    longitude: number;
    affectedRadius: number;
    isDemo?: boolean;
  }): Promise<DisasterEventRecord> {
    if (isTiDbConfigured()) {
      const d = await getPrisma().disasterEvent.create({
        data: {
          name: input.name,
          disasterType: input.disasterType,
          description: input.description,
          severity: input.severity,
          status: input.status || 'ACTIVE',
          latitude: input.latitude,
          longitude: input.longitude,
          affectedRadius: input.affectedRadius,
          isDemo: Boolean(input.isDemo),
        },
      });
      return { ...d, severity: d.severity as SeverityLevel, createdAt: d.createdAt.toISOString() };
    }
    return withLock(async () => {
      const store = readLocalDb();
      const rec: DisasterEventRecord = {
        id: newId('dis'),
        name: input.name,
        disasterType: input.disasterType,
        description: input.description,
        severity: input.severity,
        status: input.status || 'ACTIVE',
        latitude: input.latitude,
        longitude: input.longitude,
        affectedRadius: input.affectedRadius,
        isDemo: Boolean(input.isDemo),
        createdAt: new Date().toISOString(),
      };
      store.disasters.push(rec);
      writeLocalDb(store);
      return rec;
    });
  },

  async updateDisasterStatus(id: string, status: string, severity?: SeverityLevel): Promise<DisasterEventRecord> {
    if (isTiDbConfigured()) {
      const d = await getPrisma().disasterEvent.update({
        where: { id },
        data: { status, ...(severity ? { severity } : {}) },
      });
      return { ...d, severity: d.severity as SeverityLevel, createdAt: d.createdAt.toISOString() };
    }
    return withLock(async () => {
      const store = readLocalDb();
      const idx = store.disasters.findIndex((d) => d.id === id);
      if (idx === -1) throw new Error('Disaster event not found.');
      store.disasters[idx].status = status;
      if (severity) store.disasters[idx].severity = severity;
      writeLocalDb(store);
      return store.disasters[idx];
    });
  },

  async listAffectedAreas(): Promise<AffectedAreaRecord[]> {
    if (isTiDbConfigured()) {
      const rows = await getPrisma().affectedArea.findMany({ orderBy: { reportedAt: 'desc' } });
      return rows.map((a) => ({
        ...a,
        priority: a.priority as PriorityLevel,
        reportedAt: a.reportedAt.toISOString(),
      }));
    }
    return withLock(async () =>
      [...readLocalDb().affectedAreas].sort((a, b) => b.reportedAt.localeCompare(a.reportedAt)),
    );
  },

  async createAffectedArea(input: {
    disasterId: string;
    areaName: string;
    population: number;
    priority: PriorityLevel;
    latitude: number;
    longitude: number;
    isDemo?: boolean;
  }): Promise<AffectedAreaRecord> {
    if (isTiDbConfigured()) {
      const a = await getPrisma().affectedArea.create({
        data: {
          disasterId: input.disasterId,
          areaName: input.areaName,
          population: input.population,
          priority: input.priority,
          latitude: input.latitude,
          longitude: input.longitude,
          isDemo: Boolean(input.isDemo),
        },
      });
      return { ...a, priority: a.priority as PriorityLevel, reportedAt: a.reportedAt.toISOString() };
    }
    return withLock(async () => {
      const store = readLocalDb();
      if (!store.disasters.some((d) => d.id === input.disasterId)) {
        throw new Error('Referenced disaster event not found.');
      }
      const rec: AffectedAreaRecord = {
        id: newId('area'),
        disasterId: input.disasterId,
        areaName: input.areaName,
        population: input.population,
        priority: input.priority,
        latitude: input.latitude,
        longitude: input.longitude,
        isDemo: Boolean(input.isDemo),
        reportedAt: new Date().toISOString(),
      };
      store.affectedAreas.push(rec);
      writeLocalDb(store);
      return rec;
    });
  },

  // ---------------- RELIEF REQUESTS ----------------
  async listReliefRequests(): Promise<ReliefRequestRecord[]> {
    if (isTiDbConfigured()) {
      const rows = await getPrisma().reliefRequest.findMany({
        include: { disaster: true, area: true },
        orderBy: { createdAt: 'desc' },
      });
      return rows.map((r) => ({
        id: r.id,
        disasterId: r.disasterId,
        areaId: r.areaId,
        requestedBy: r.requestedBy || '',
        requestedSupplies: parseSupplies(r.requestedSupplies),
        affectedPopulation: r.affectedPopulation,
        priority: r.priority as PriorityLevel,
        status: r.status as RequestStatus,
        notes: r.notes,
        isDemo: r.isDemo,
        createdAt: r.createdAt.toISOString(),
        disaster: r.disaster
          ? {
              ...r.disaster,
              severity: r.disaster.severity as SeverityLevel,
              createdAt: r.disaster.createdAt.toISOString(),
            }
          : undefined,
        area: r.area
          ? {
              ...r.area,
              priority: r.area.priority as PriorityLevel,
              reportedAt: r.area.reportedAt.toISOString(),
            }
          : undefined,
      }));
    }
    return withLock(async () => {
      const store = readLocalDb();
      return [...store.reliefRequests]
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map((r) => ({
          ...r,
          disaster: store.disasters.find((d) => d.id === r.disasterId),
          area: store.affectedAreas.find((a) => a.id === r.areaId),
        }));
    });
  },

  async getReliefRequestById(id: string): Promise<ReliefRequestRecord | null> {
    const all = await this.listReliefRequests();
    return all.find((r) => r.id === id) || null;
  },

  async createReliefRequest(input: {
    disasterId: string;
    areaId: string;
    requestedBy: string;
    requestedSupplies: RequestedSupplyItem[];
    affectedPopulation: number;
    priority: PriorityLevel;
    notes?: string;
    isDemo?: boolean;
  }): Promise<ReliefRequestRecord> {
    if (isTiDbConfigured()) {
      const r = await getPrisma().reliefRequest.create({
        data: {
          disasterId: input.disasterId,
          areaId: input.areaId,
          requestedBy: input.requestedBy || null,
          requestedSupplies: JSON.stringify(input.requestedSupplies),
          affectedPopulation: input.affectedPopulation,
          priority: input.priority,
          status: 'PENDING',
          notes: input.notes || null,
          isDemo: Boolean(input.isDemo),
        },
        include: { disaster: true, area: true },
      });
      return {
        id: r.id,
        disasterId: r.disasterId,
        areaId: r.areaId,
        requestedBy: r.requestedBy || '',
        requestedSupplies: parseSupplies(r.requestedSupplies),
        affectedPopulation: r.affectedPopulation,
        priority: r.priority as PriorityLevel,
        status: r.status as RequestStatus,
        notes: r.notes,
        isDemo: r.isDemo,
        createdAt: r.createdAt.toISOString(),
        disaster: r.disaster
          ? {
              ...r.disaster,
              severity: r.disaster.severity as SeverityLevel,
              createdAt: r.disaster.createdAt.toISOString(),
            }
          : undefined,
        area: r.area
          ? {
              ...r.area,
              priority: r.area.priority as PriorityLevel,
              reportedAt: r.area.reportedAt.toISOString(),
            }
          : undefined,
      };
    }
    return withLock(async () => {
      const store = readLocalDb();
      const disaster = store.disasters.find((d) => d.id === input.disasterId);
      const area = store.affectedAreas.find((a) => a.id === input.areaId);
      if (!disaster || !area) throw new Error('Disaster or affected area not found.');
      const rec: ReliefRequestRecord = {
        id: newId('req'),
        disasterId: input.disasterId,
        areaId: input.areaId,
        requestedBy: input.requestedBy,
        requestedSupplies: input.requestedSupplies,
        affectedPopulation: input.affectedPopulation,
        priority: input.priority,
        status: 'PENDING',
        notes: input.notes || null,
        isDemo: Boolean(input.isDemo),
        createdAt: new Date().toISOString(),
      };
      store.reliefRequests.push(rec);
      writeLocalDb(store);
      return { ...rec, disaster, area };
    });
  },

  async updateReliefRequestStatus(id: string, status: RequestStatus): Promise<ReliefRequestRecord> {
    if (isTiDbConfigured()) {
      const r = await getPrisma().reliefRequest.update({
        where: { id },
        data: { status },
        include: { disaster: true, area: true },
      });
      return {
        id: r.id,
        disasterId: r.disasterId,
        areaId: r.areaId,
        requestedBy: r.requestedBy || '',
        requestedSupplies: parseSupplies(r.requestedSupplies),
        affectedPopulation: r.affectedPopulation,
        priority: r.priority as PriorityLevel,
        status: r.status as RequestStatus,
        notes: r.notes,
        isDemo: r.isDemo,
        createdAt: r.createdAt.toISOString(),
        disaster: r.disaster
          ? {
              ...r.disaster,
              severity: r.disaster.severity as SeverityLevel,
              createdAt: r.disaster.createdAt.toISOString(),
            }
          : undefined,
        area: r.area
          ? {
              ...r.area,
              priority: r.area.priority as PriorityLevel,
              reportedAt: r.area.reportedAt.toISOString(),
            }
          : undefined,
      };
    }
    return withLock(async () => {
      const store = readLocalDb();
      const idx = store.reliefRequests.findIndex((r) => r.id === id);
      if (idx === -1) throw new Error('Relief request not found.');
      store.reliefRequests[idx].status = status;
      writeLocalDb(store);
      const r = store.reliefRequests[idx];
      return {
        ...r,
        disaster: store.disasters.find((d) => d.id === r.disasterId),
        area: store.affectedAreas.find((a) => a.id === r.areaId),
      };
    });
  },

  // ---------------- WAREHOUSES & INVENTORY ----------------
  async listWarehouses(): Promise<WarehouseRecord[]> {
    if (isTiDbConfigured()) {
      return getPrisma().warehouse.findMany({ orderBy: { name: 'asc' } });
    }
    return withLock(async () => [...readLocalDb().warehouses]);
  },

  async createWarehouse(input: {
    name: string;
    address: string;
    latitude: number;
    longitude: number;
    status?: string;
    isDemo?: boolean;
  }): Promise<WarehouseRecord> {
    if (isTiDbConfigured()) {
      return getPrisma().warehouse.create({
        data: {
          name: input.name,
          address: input.address,
          latitude: input.latitude,
          longitude: input.longitude,
          status: input.status || 'OPERATIONAL',
          isDemo: Boolean(input.isDemo),
        },
      });
    }
    return withLock(async () => {
      const store = readLocalDb();
      const rec: WarehouseRecord = {
        id: newId('wh'),
        name: input.name,
        address: input.address,
        latitude: input.latitude,
        longitude: input.longitude,
        status: input.status || 'OPERATIONAL',
        isDemo: Boolean(input.isDemo),
      };
      store.warehouses.push(rec);
      writeLocalDb(store);
      return rec;
    });
  },

  async listInventory(warehouseId?: string): Promise<InventoryRecord[]> {
    if (isTiDbConfigured()) {
      const rows = await getPrisma().inventory.findMany({
        where: warehouseId ? { warehouseId } : undefined,
        include: { warehouse: true },
        orderBy: [{ warehouseId: 'asc' }, { supplyName: 'asc' }],
      });
      return rows.map((i) => ({
        id: i.id,
        warehouseId: i.warehouseId,
        supplyName: i.supplyName,
        category: i.category,
        quantityAvailable: i.quantityAvailable,
        quantityReserved: i.quantityReserved,
        unit: i.unit,
        minimumStock: i.minimumStock,
        updatedAt: i.updatedAt.toISOString(),
        warehouseName: i.warehouse.name,
      }));
    }
    return withLock(async () => {
      const store = readLocalDb();
      return store.inventory
        .filter((i) => !warehouseId || i.warehouseId === warehouseId)
        .map((i) => ({
          ...i,
          warehouseName: store.warehouses.find((w) => w.id === i.warehouseId)?.name || 'Warehouse',
        }));
    });
  },

  async upsertInventoryItem(input: {
    warehouseId: string;
    supplyName: string;
    category: string;
    quantityAvailable: number;
    unit: string;
    minimumStock: number;
  }): Promise<InventoryRecord> {
    if (input.quantityAvailable < 0 || input.minimumStock < 0) {
      throw new Error('Inventory quantities cannot be negative.');
    }
    if (isTiDbConfigured()) {
      const item = await getPrisma().inventory.upsert({
        where: {
          warehouseId_supplyName: {
            warehouseId: input.warehouseId,
            supplyName: input.supplyName,
          },
        },
        update: {
          category: input.category,
          quantityAvailable: input.quantityAvailable,
          unit: input.unit,
          minimumStock: input.minimumStock,
        },
        create: {
          warehouseId: input.warehouseId,
          supplyName: input.supplyName,
          category: input.category,
          quantityAvailable: input.quantityAvailable,
          quantityReserved: 0,
          unit: input.unit,
          minimumStock: input.minimumStock,
        },
        include: { warehouse: true },
      });
      return {
        ...item,
        updatedAt: item.updatedAt.toISOString(),
        warehouseName: item.warehouse.name,
      };
    }
    return withLock(async () => {
      const store = readLocalDb();
      const wh = store.warehouses.find((w) => w.id === input.warehouseId);
      if (!wh) throw new Error('Warehouse not found.');
      const existingIdx = store.inventory.findIndex(
        (i) => i.warehouseId === input.warehouseId && i.supplyName.toLowerCase() === input.supplyName.toLowerCase(),
      );
      if (existingIdx >= 0) {
        store.inventory[existingIdx] = {
          ...store.inventory[existingIdx],
          category: input.category,
          quantityAvailable: input.quantityAvailable,
          unit: input.unit,
          minimumStock: input.minimumStock,
          updatedAt: new Date().toISOString(),
        };
        writeLocalDb(store);
        return { ...store.inventory[existingIdx], warehouseName: wh.name };
      }
      const created = {
        id: newId('inv'),
        warehouseId: input.warehouseId,
        supplyName: input.supplyName,
        category: input.category,
        quantityAvailable: input.quantityAvailable,
        quantityReserved: 0,
        unit: input.unit,
        minimumStock: input.minimumStock,
        updatedAt: new Date().toISOString(),
      };
      store.inventory.push(created);
      writeLocalDb(store);
      return { ...created, warehouseName: wh.name };
    });
  },

  async adjustInventoryQuantity(inventoryId: string, delta: number): Promise<InventoryRecord> {
    if (isTiDbConfigured()) {
      return getPrisma().$transaction(async (tx) => {
        const current = await tx.inventory.findUnique({
          where: { id: inventoryId },
          include: { warehouse: true },
        });
        if (!current) throw new Error('Inventory item not found.');
        const nextQty = current.quantityAvailable + delta;
        if (nextQty < 0) {
          throw new Error(`Cannot reduce ${current.supplyName} below 0.`);
        }
        const updated = await tx.inventory.update({
          where: { id: inventoryId },
          data: { quantityAvailable: nextQty },
          include: { warehouse: true },
        });
        return {
          ...updated,
          updatedAt: updated.updatedAt.toISOString(),
          warehouseName: updated.warehouse.name,
        };
      });
    }
    return withLock(async () => {
      const store = readLocalDb();
      const idx = store.inventory.findIndex((i) => i.id === inventoryId);
      if (idx === -1) throw new Error('Inventory item not found.');
      const nextQty = store.inventory[idx].quantityAvailable + delta;
      if (nextQty < 0) {
        throw new Error(`Cannot reduce ${store.inventory[idx].supplyName} below 0.`);
      }
      store.inventory[idx].quantityAvailable = nextQty;
      store.inventory[idx].updatedAt = new Date().toISOString();
      writeLocalDb(store);
      const whName = store.warehouses.find((w) => w.id === store.inventory[idx].warehouseId)?.name;
      return { ...store.inventory[idx], warehouseName: whName };
    });
  },

  // ---------------- VEHICLES ----------------
  async listVehicles(): Promise<VehicleRecord[]> {
    if (isTiDbConfigured()) {
      const rows = await getPrisma().vehicle.findMany({ orderBy: { registrationNumber: 'asc' } });
      return rows.map((v) => ({
        ...v,
        status: v.status as VehicleStatus,
        lastLocationUpdate: v.lastLocationUpdate.toISOString(),
      }));
    }
    return withLock(async () => [...readLocalDb().vehicles]);
  },

  async createVehicle(input: {
    registrationNumber: string;
    vehicleType: string;
    capacity: number;
    currentLatitude: number;
    currentLongitude: number;
    driverName: string;
    status?: VehicleStatus;
    isSimulated?: boolean;
  }): Promise<VehicleRecord> {
    if (isTiDbConfigured()) {
      const v = await getPrisma().vehicle.create({
        data: {
          registrationNumber: input.registrationNumber,
          vehicleType: input.vehicleType,
          capacity: input.capacity,
          currentLatitude: input.currentLatitude,
          currentLongitude: input.currentLongitude,
          status: input.status || 'AVAILABLE',
          driverName: input.driverName,
          isSimulated: Boolean(input.isSimulated),
        },
      });
      return {
        ...v,
        status: v.status as VehicleStatus,
        lastLocationUpdate: v.lastLocationUpdate.toISOString(),
      };
    }
    return withLock(async () => {
      const store = readLocalDb();
      if (store.vehicles.some((v) => v.registrationNumber === input.registrationNumber)) {
        throw new Error('Vehicle registration number already exists.');
      }
      const rec: VehicleRecord = {
        id: newId('veh'),
        registrationNumber: input.registrationNumber,
        vehicleType: input.vehicleType,
        capacity: input.capacity,
        currentLatitude: input.currentLatitude,
        currentLongitude: input.currentLongitude,
        status: input.status || 'AVAILABLE',
        driverName: input.driverName,
        isSimulated: Boolean(input.isSimulated),
        lastLocationUpdate: new Date().toISOString(),
      };
      store.vehicles.push(rec);
      writeLocalDb(store);
      return rec;
    });
  },

  async updateVehicle(
    id: string,
    patch: {
      currentLatitude?: number;
      currentLongitude?: number;
      status?: VehicleStatus;
      isSimulated?: boolean;
    },
  ): Promise<VehicleRecord> {
    if (isTiDbConfigured()) {
      const v = await getPrisma().vehicle.update({
        where: { id },
        data: {
          ...(patch.currentLatitude !== undefined ? { currentLatitude: patch.currentLatitude } : {}),
          ...(patch.currentLongitude !== undefined ? { currentLongitude: patch.currentLongitude } : {}),
          ...(patch.status !== undefined ? { status: patch.status } : {}),
          ...(patch.isSimulated !== undefined ? { isSimulated: patch.isSimulated } : {}),
          lastLocationUpdate: new Date(),
        },
      });
      return {
        ...v,
        status: v.status as VehicleStatus,
        lastLocationUpdate: v.lastLocationUpdate.toISOString(),
      };
    }
    return withLock(async () => {
      const store = readLocalDb();
      const idx = store.vehicles.findIndex((v) => v.id === id);
      if (idx === -1) throw new Error('Vehicle not found.');
      store.vehicles[idx] = {
        ...store.vehicles[idx],
        ...patch,
        lastLocationUpdate: new Date().toISOString(),
      };
      writeLocalDb(store);
      return store.vehicles[idx];
    });
  },

  // ---------------- RELIEF ORDERS & TRANSACTIONAL RESERVATION ----------------
  async listReliefOrders(): Promise<ReliefOrderRecord[]> {
    if (isTiDbConfigured()) {
      const rows = await getPrisma().reliefOrder.findMany({
        include: {
          disaster: true,
          warehouse: true,
          destinationArea: true,
          vehicle: true,
          items: { include: { inventory: true } },
          routes: { orderBy: { createdAt: 'desc' } },
        },
        orderBy: { createdAt: 'desc' },
      });
      return rows.map((o) => ({
        id: o.id,
        requestId: o.requestId,
        disasterId: o.disasterId,
        warehouseId: o.warehouseId,
        destinationAreaId: o.destinationAreaId,
        vehicleId: o.vehicleId,
        priority: o.priority as PriorityLevel,
        status: o.status as OrderStatus,
        aiRecommendation: o.aiRecommendation,
        estimatedArrival: o.estimatedArrival ? o.estimatedArrival.toISOString() : null,
        createdAt: o.createdAt.toISOString(),
        updatedAt: o.updatedAt.toISOString(),
        disaster: o.disaster
          ? {
              ...o.disaster,
              severity: o.disaster.severity as SeverityLevel,
              createdAt: o.disaster.createdAt.toISOString(),
            }
          : undefined,
        warehouse: o.warehouse,
        destinationArea: o.destinationArea
          ? {
              ...o.destinationArea,
              priority: o.destinationArea.priority as PriorityLevel,
              reportedAt: o.destinationArea.reportedAt.toISOString(),
            }
          : undefined,
        vehicle: o.vehicle
          ? {
              ...o.vehicle,
              status: o.vehicle.status as VehicleStatus,
              lastLocationUpdate: o.vehicle.lastLocationUpdate.toISOString(),
            }
          : null,
        items: o.items.map((item) => ({
          id: item.id,
          orderId: item.orderId,
          inventoryId: item.inventoryId,
          quantity: item.quantity,
          supplyName: item.inventory.supplyName,
          category: item.inventory.category,
          unit: item.inventory.unit,
        })),
        routes: o.routes.map((rt) => ({
          id: rt.id,
          orderId: rt.orderId,
          distance: rt.distance,
          estimatedDuration: rt.estimatedDuration,
          riskScore: rt.riskScore,
          routeGeometry: parseGeometry(rt.routeGeometry),
          weatherSummary: rt.weatherSummary,
          routingProvider: rt.routingProvider,
          isEstimated: rt.isEstimated,
          warnings: rt.warnings,
          createdAt: rt.createdAt.toISOString(),
        })),
      }));
    }

    return withLock(async () => {
      const store = readLocalDb();
      return [...store.reliefOrders]
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map((o) => ({
          ...o,
          disaster: store.disasters.find((d) => d.id === o.disasterId),
          warehouse: store.warehouses.find((w) => w.id === o.warehouseId),
          destinationArea: store.affectedAreas.find((a) => a.id === o.destinationAreaId),
          vehicle: o.vehicleId ? store.vehicles.find((v) => v.id === o.vehicleId) || null : null,
          items: store.orderItems
            .filter((it) => it.orderId === o.id)
            .map((it) => {
              const inv = store.inventory.find((i) => i.id === it.inventoryId);
              return {
                ...it,
                supplyName: inv?.supplyName,
                category: inv?.category,
                unit: inv?.unit,
              };
            }),
          routes: store.routes.filter((rt) => rt.orderId === o.id),
        }));
    });
  },

  async createReliefOrderWithRoute(input: {
    requestId?: string | null;
    disasterId: string;
    warehouseId: string;
    destinationAreaId: string;
    vehicleId?: string | null;
    priority: PriorityLevel;
    status: OrderStatus;
    aiRecommendation?: string;
    estimatedArrival?: string | null;
    items: { inventoryId: string; quantity: number }[];
    route?: {
      distance: number;
      estimatedDuration: number;
      riskScore: number;
      routeGeometry: RouteGeometry;
      weatherSummary: string;
      routingProvider: string;
      isEstimated: boolean;
      warnings?: string | null;
    };
  }): Promise<ReliefOrderRecord> {
    if (input.items.some((i) => i.quantity <= 0)) {
      throw new Error('Order item quantities must be positive.');
    }

    if (isTiDbConfigured()) {
      const orderId = await getPrisma().$transaction(async (tx) => {
        const created = await tx.reliefOrder.create({
          data: {
            requestId: input.requestId || null,
            disasterId: input.disasterId,
            warehouseId: input.warehouseId,
            destinationAreaId: input.destinationAreaId,
            vehicleId: input.vehicleId || null,
            priority: input.priority,
            status: input.status,
            aiRecommendation: input.aiRecommendation || null,
            estimatedArrival: input.estimatedArrival ? new Date(input.estimatedArrival) : null,
          },
        });

        for (const item of input.items) {
          await tx.orderItem.create({
            data: {
              orderId: created.id,
              inventoryId: item.inventoryId,
              quantity: item.quantity,
            },
          });
        }

        if (input.route) {
          await tx.route.create({
            data: {
              orderId: created.id,
              distance: input.route.distance,
              estimatedDuration: input.route.estimatedDuration,
              riskScore: input.route.riskScore,
              routeGeometry: JSON.stringify(input.route.routeGeometry),
              weatherSummary: input.route.weatherSummary,
              routingProvider: input.route.routingProvider,
              isEstimated: input.route.isEstimated,
              warnings: input.route.warnings || null,
            },
          });
        }

        return created.id;
      });
      const orders = await this.listReliefOrders();
      const found = orders.find((o) => o.id === orderId);
      if (!found) throw new Error('Order creation failed.');
      return found;
    }

    return withLock(async () => {
      const store = readLocalDb();
      const now = new Date().toISOString();
      const orderId = newId('ord');
      store.reliefOrders.push({
        id: orderId,
        requestId: input.requestId || null,
        disasterId: input.disasterId,
        warehouseId: input.warehouseId,
        destinationAreaId: input.destinationAreaId,
        vehicleId: input.vehicleId || null,
        priority: input.priority,
        status: input.status,
        aiRecommendation: input.aiRecommendation || null,
        estimatedArrival: input.estimatedArrival || null,
        createdAt: now,
        updatedAt: now,
      });

      for (const item of input.items) {
        store.orderItems.push({
          id: newId('oi'),
          orderId,
          inventoryId: item.inventoryId,
          quantity: item.quantity,
        });
      }

      if (input.route) {
        store.routes.push({
          id: newId('rt'),
          orderId,
          distance: input.route.distance,
          estimatedDuration: input.route.estimatedDuration,
          riskScore: input.route.riskScore,
          routeGeometry: input.route.routeGeometry,
          weatherSummary: input.route.weatherSummary,
          routingProvider: input.route.routingProvider,
          isEstimated: input.route.isEstimated,
          warnings: input.route.warnings || null,
          createdAt: now,
        });
      }

      writeLocalDb(store);
      const hydrated = {
        ...store.reliefOrders[store.reliefOrders.length - 1],
        disaster: store.disasters.find((d) => d.id === input.disasterId),
        warehouse: store.warehouses.find((w) => w.id === input.warehouseId),
        destinationArea: store.affectedAreas.find((a) => a.id === input.destinationAreaId),
        vehicle: input.vehicleId ? store.vehicles.find((v) => v.id === input.vehicleId) || null : null,
        items: store.orderItems
          .filter((it) => it.orderId === orderId)
          .map((it) => {
            const inv = store.inventory.find((i) => i.id === it.inventoryId);
            return { ...it, supplyName: inv?.supplyName, category: inv?.category, unit: inv?.unit };
          }),
        routes: store.routes.filter((rt) => rt.orderId === orderId),
      };
      return hydrated;
    });
  },

  async reserveOrderInventory(orderId: string, actorUserId: string): Promise<ReliefOrderRecord> {
    if (isTiDbConfigured()) {
      await getPrisma().$transaction(async (tx) => {
        const order = await tx.reliefOrder.findUnique({
          where: { id: orderId },
          include: { items: { include: { inventory: true } } },
        });
        if (!order) throw new Error('Relief order not found.');
        if (order.status !== 'APPROVED') {
          throw new Error(`Order must be APPROVED before reserving inventory (current: ${order.status}).`);
        }

        for (const item of order.items) {
          const updated = await tx.inventory.updateMany({
            where: {
              id: item.inventoryId,
              quantityAvailable: { gte: item.quantity },
            },
            data: {
              quantityAvailable: { decrement: item.quantity },
              quantityReserved: { increment: item.quantity },
            },
          });
          if (updated.count === 0) {
            throw new Error(
              `Insufficient available stock for ${item.inventory.supplyName} (requested ${item.quantity}, available ${item.inventory.quantityAvailable}).`,
            );
          }
        }

        await tx.reliefOrder.update({
          where: { id: orderId },
          data: { status: 'INVENTORY_RESERVED' },
        });

        await tx.auditLog.create({
          data: {
            userId: actorUserId,
            action: 'INVENTORY_RESERVED',
            entityType: 'ReliefOrder',
            entityId: orderId,
            details: `Reserved ${order.items.length} supply line items.`,
          },
        });
      });

      const list = await this.listReliefOrders();
      const updated = list.find((o) => o.id === orderId);
      if (!updated) throw new Error('Order not found after reservation.');
      return updated;
    }

    return withLock(async () => {
      const store = readLocalDb();
      const orderIdx = store.reliefOrders.findIndex((o) => o.id === orderId);
      if (orderIdx === -1) throw new Error('Relief order not found.');
      const order = store.reliefOrders[orderIdx];
      if (order.status !== 'APPROVED') {
        throw new Error(`Order must be APPROVED before reserving inventory (current: ${order.status}).`);
      }

      const items = store.orderItems.filter((it) => it.orderId === orderId);
      // Pre-check all items atomically before mutating
      for (const item of items) {
        const inv = store.inventory.find((i) => i.id === item.inventoryId);
        if (!inv) throw new Error(`Inventory item ${item.inventoryId} not found.`);
        if (inv.quantityAvailable < item.quantity) {
          throw new Error(
            `Insufficient available stock for ${inv.supplyName} (requested ${item.quantity}, available ${inv.quantityAvailable}).`,
          );
        }
      }

      for (const item of items) {
        const inv = store.inventory.find((i) => i.id === item.inventoryId)!;
        inv.quantityAvailable -= item.quantity;
        inv.quantityReserved += item.quantity;
        inv.updatedAt = new Date().toISOString();
      }

      order.status = 'INVENTORY_RESERVED';
      order.updatedAt = new Date().toISOString();
      store.auditLogs.push({
        id: newId('aud'),
        userId: actorUserId,
        action: 'INVENTORY_RESERVED',
        entityType: 'ReliefOrder',
        entityId: orderId,
        details: `Reserved ${items.length} supply line items.`,
        createdAt: new Date().toISOString(),
      });
      writeLocalDb(store);
      return {
        ...order,
        disaster: store.disasters.find((d) => d.id === order.disasterId),
        warehouse: store.warehouses.find((w) => w.id === order.warehouseId),
        destinationArea: store.affectedAreas.find((a) => a.id === order.destinationAreaId),
        vehicle: order.vehicleId ? store.vehicles.find((v) => v.id === order.vehicleId) || null : null,
        items: items.map((it) => {
          const inv = store.inventory.find((i) => i.id === it.inventoryId);
          return { ...it, supplyName: inv?.supplyName, category: inv?.category, unit: inv?.unit };
        }),
        routes: store.routes.filter((rt) => rt.orderId === orderId),
      };
    });
  },

  async assignVehicleToOrder(orderId: string, vehicleId: string, actorUserId: string): Promise<ReliefOrderRecord> {
    if (isTiDbConfigured()) {
      await getPrisma().$transaction(async (tx) => {
        const order = await tx.reliefOrder.findUnique({ where: { id: orderId } });
        if (!order) throw new Error('Relief order not found.');
        if (order.status !== 'INVENTORY_RESERVED') {
          throw new Error(`Order must have INVENTORY_RESERVED before vehicle assignment (current: ${order.status}).`);
        }

        const vehicle = await tx.vehicle.findUnique({ where: { id: vehicleId } });
        if (!vehicle) throw new Error('Vehicle not found.');
        if (vehicle.status !== 'AVAILABLE') {
          throw new Error(`Vehicle ${vehicle.registrationNumber} is not AVAILABLE (current: ${vehicle.status}).`);
        }

        await tx.vehicle.update({
          where: { id: vehicleId },
          data: { status: 'ASSIGNED' },
        });
        await tx.reliefOrder.update({
          where: { id: orderId },
          data: { vehicleId, status: 'VEHICLE_ASSIGNED' },
        });
        await tx.auditLog.create({
          data: {
            userId: actorUserId,
            action: 'VEHICLE_ASSIGNED',
            entityType: 'ReliefOrder',
            entityId: orderId,
            details: `Assigned vehicle ${vehicle.registrationNumber}`,
          },
        });
      });

      const list = await this.listReliefOrders();
      const updated = list.find((o) => o.id === orderId);
      if (!updated) throw new Error('Order not found after vehicle assignment.');
      return updated;
    }

    return withLock(async () => {
      const store = readLocalDb();
      const order = store.reliefOrders.find((o) => o.id === orderId);
      if (!order) throw new Error('Relief order not found.');
      if (order.status !== 'INVENTORY_RESERVED') {
        throw new Error(`Order must have INVENTORY_RESERVED before vehicle assignment (current: ${order.status}).`);
      }

      const vehicle = store.vehicles.find((v) => v.id === vehicleId);
      if (!vehicle) throw new Error('Vehicle not found.');
      if (vehicle.status !== 'AVAILABLE') {
        throw new Error(`Vehicle ${vehicle.registrationNumber} is not AVAILABLE (current: ${vehicle.status}).`);
      }

      vehicle.status = 'ASSIGNED';
      order.vehicleId = vehicleId;
      order.status = 'VEHICLE_ASSIGNED';
      order.updatedAt = new Date().toISOString();
      store.auditLogs.push({
        id: newId('aud'),
        userId: actorUserId,
        action: 'VEHICLE_ASSIGNED',
        entityType: 'ReliefOrder',
        entityId: orderId,
        details: `Assigned vehicle ${vehicle.registrationNumber}`,
        createdAt: new Date().toISOString(),
      });
      writeLocalDb(store);
      return {
        ...order,
        disaster: store.disasters.find((d) => d.id === order.disasterId),
        warehouse: store.warehouses.find((w) => w.id === order.warehouseId),
        destinationArea: store.affectedAreas.find((a) => a.id === order.destinationAreaId),
        vehicle,
        items: store.orderItems
          .filter((it) => it.orderId === orderId)
          .map((it) => {
            const inv = store.inventory.find((i) => i.id === it.inventoryId);
            return { ...it, supplyName: inv?.supplyName, category: inv?.category, unit: inv?.unit };
          }),
        routes: store.routes.filter((rt) => rt.orderId === orderId),
      };
    });
  },

  async transitionOrderStatus(
    orderId: string,
    targetStatus: OrderStatus,
    actorUserId: string,
  ): Promise<ReliefOrderRecord> {
    if (targetStatus === 'INVENTORY_RESERVED') {
      return this.reserveOrderInventory(orderId, actorUserId);
    }

    if (isTiDbConfigured()) {
      await getPrisma().$transaction(async (tx) => {
        const order = await tx.reliefOrder.findUnique({
          where: { id: orderId },
          include: { items: true },
        });
        if (!order) throw new Error('Relief order not found.');
        const current = order.status as OrderStatus;
        if (!ALLOWED_ORDER_TRANSITIONS[current].includes(targetStatus)) {
          throw new Error(`Invalid state transition from ${current} to ${targetStatus}.`);
        }

        if (targetStatus === 'CANCELLED' && (current === 'INVENTORY_RESERVED' || current === 'VEHICLE_ASSIGNED' || current === 'IN_TRANSIT')) {
          for (const item of order.items) {
            await tx.inventory.update({
              where: { id: item.inventoryId },
              data: {
                quantityAvailable: { increment: item.quantity },
                quantityReserved: { decrement: item.quantity },
              },
            });
          }
          if (order.vehicleId) {
            await tx.vehicle.update({
              where: { id: order.vehicleId },
              data: { status: 'AVAILABLE' },
            });
          }
        }

        if (targetStatus === 'IN_TRANSIT' && order.vehicleId) {
          await tx.vehicle.update({
            where: { id: order.vehicleId },
            data: { status: 'IN_TRANSIT' },
          });
        }

        if (targetStatus === 'DELIVERED') {
          for (const item of order.items) {
            await tx.inventory.update({
              where: { id: item.inventoryId },
              data: { quantityReserved: { decrement: item.quantity } },
            });
          }
          if (order.vehicleId) {
            const area = await tx.affectedArea.findUnique({ where: { id: order.destinationAreaId } });
            await tx.vehicle.update({
              where: { id: order.vehicleId },
              data: {
                status: 'DELIVERED',
                ...(area ? { currentLatitude: area.latitude, currentLongitude: area.longitude } : {}),
                lastLocationUpdate: new Date(),
              },
            });
          }
          if (order.requestId) {
            await tx.reliefRequest.update({
              where: { id: order.requestId },
              data: { status: 'COMPLETED' },
            });
          }
        }

        if (targetStatus === 'APPROVED' && order.requestId) {
          await tx.reliefRequest.update({
            where: { id: order.requestId },
            data: { status: 'APPROVED' },
          });
        }

        await tx.reliefOrder.update({
          where: { id: orderId },
          data: { status: targetStatus },
        });

        await tx.auditLog.create({
          data: {
            userId: actorUserId,
            action: `ORDER_${targetStatus}`,
            entityType: 'ReliefOrder',
            entityId: orderId,
            details: `Order transitioned from ${current} to ${targetStatus}.`,
          },
        });
      });

      const list = await this.listReliefOrders();
      const updated = list.find((o) => o.id === orderId);
      if (!updated) throw new Error('Order not found.');
      return updated;
    }

    return withLock(async () => {
      const store = readLocalDb();
      const order = store.reliefOrders.find((o) => o.id === orderId);
      if (!order) throw new Error('Relief order not found.');
      const current = order.status;
      if (!ALLOWED_ORDER_TRANSITIONS[current].includes(targetStatus)) {
        throw new Error(`Invalid state transition from ${current} to ${targetStatus}.`);
      }

      const items = store.orderItems.filter((it) => it.orderId === orderId);

      if (targetStatus === 'CANCELLED' && (current === 'INVENTORY_RESERVED' || current === 'VEHICLE_ASSIGNED' || current === 'IN_TRANSIT')) {
        for (const item of items) {
          const inv = store.inventory.find((i) => i.id === item.inventoryId);
          if (inv) {
            inv.quantityAvailable += item.quantity;
            inv.quantityReserved = Math.max(0, inv.quantityReserved - item.quantity);
            inv.updatedAt = new Date().toISOString();
          }
        }
        if (order.vehicleId) {
          const v = store.vehicles.find((vh) => vh.id === order.vehicleId);
          if (v) v.status = 'AVAILABLE';
        }
      }

      if (targetStatus === 'IN_TRANSIT' && order.vehicleId) {
        const v = store.vehicles.find((vh) => vh.id === order.vehicleId);
        if (v) v.status = 'IN_TRANSIT';
      }

      if (targetStatus === 'DELIVERED') {
        for (const item of items) {
          const inv = store.inventory.find((i) => i.id === item.inventoryId);
          if (inv) {
            inv.quantityReserved = Math.max(0, inv.quantityReserved - item.quantity);
            inv.updatedAt = new Date().toISOString();
          }
        }
        if (order.vehicleId) {
          const v = store.vehicles.find((vh) => vh.id === order.vehicleId);
          const area = store.affectedAreas.find((a) => a.id === order.destinationAreaId);
          if (v) {
            v.status = 'DELIVERED';
            if (area) {
              v.currentLatitude = area.latitude;
              v.currentLongitude = area.longitude;
            }
            v.lastLocationUpdate = new Date().toISOString();
          }
        }
        if (order.requestId) {
          const req = store.reliefRequests.find((r) => r.id === order.requestId);
          if (req) req.status = 'COMPLETED';
        }
      }

      if (targetStatus === 'APPROVED' && order.requestId) {
        const req = store.reliefRequests.find((r) => r.id === order.requestId);
        if (req) req.status = 'APPROVED';
      }

      order.status = targetStatus;
      order.updatedAt = new Date().toISOString();
      store.auditLogs.push({
        id: newId('aud'),
        userId: actorUserId,
        action: `ORDER_${targetStatus}`,
        entityType: 'ReliefOrder',
        entityId: orderId,
        details: `Order transitioned from ${current} to ${targetStatus}.`,
        createdAt: new Date().toISOString(),
      });
      writeLocalDb(store);
      return {
        ...order,
        disaster: store.disasters.find((d) => d.id === order.disasterId),
        warehouse: store.warehouses.find((w) => w.id === order.warehouseId),
        destinationArea: store.affectedAreas.find((a) => a.id === order.destinationAreaId),
        vehicle: order.vehicleId ? store.vehicles.find((v) => v.id === order.vehicleId) || null : null,
        items: items.map((it) => {
          const inv = store.inventory.find((i) => i.id === it.inventoryId);
          return { ...it, supplyName: inv?.supplyName, category: inv?.category, unit: inv?.unit };
        }),
        routes: store.routes.filter((rt) => rt.orderId === orderId),
      };
    });
  },

  // ---------------- WEATHER RECORDS ----------------
  async listWeatherRecords(limit = 50): Promise<WeatherRecordItem[]> {
    if (isTiDbConfigured()) {
      const rows = await getPrisma().weatherRecord.findMany({
        orderBy: { observedAt: 'desc' },
        take: limit,
      });
      return rows.map((w) => ({
        ...w,
        riskLevel: w.riskLevel as SeverityLevel,
        observedAt: w.observedAt.toISOString(),
      }));
    }
    return withLock(async () =>
      [...readLocalDb().weatherRecords]
        .sort((a, b) => b.observedAt.localeCompare(a.observedAt))
        .slice(0, limit),
    );
  },

  async createWeatherRecord(input: Omit<WeatherRecordItem, 'id'>): Promise<WeatherRecordItem> {
    if (isTiDbConfigured()) {
      const row = await getPrisma().weatherRecord.create({
        data: {
          locationName: input.locationName,
          latitude: input.latitude,
          longitude: input.longitude,
          temperature: input.temperature,
          rainfall: input.rainfall,
          windSpeed: input.windSpeed,
          humidity: input.humidity,
          weatherCondition: input.weatherCondition,
          riskLevel: input.riskLevel,
          source: input.source,
          isForecast: input.isForecast,
          observedAt: new Date(input.observedAt),
        },
      });
      return {
        ...row,
        riskLevel: row.riskLevel as SeverityLevel,
        observedAt: row.observedAt.toISOString(),
      };
    }
    return withLock(async () => {
      const store = readLocalDb();
      const rec: WeatherRecordItem = { id: newId('wx'), ...input };
      store.weatherRecords.push(rec);
      if (store.weatherRecords.length > 250) {
        store.weatherRecords = store.weatherRecords.slice(-250);
      }
      writeLocalDb(store);
      return rec;
    });
  },

  // ---------------- AGENT EXECUTIONS ----------------
  async listAgentExecutions(limit = 80): Promise<AgentExecutionRecord[]> {
    if (isTiDbConfigured()) {
      const rows = await getPrisma().agentExecution.findMany({
        orderBy: { createdAt: 'desc' },
        take: limit,
      });
      return rows.map((a) => ({
        ...a,
        status: a.status as AgentStatus,
        createdAt: a.createdAt.toISOString(),
      }));
    }
    return withLock(async () =>
      [...readLocalDb().agentExecutions]
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, limit),
    );
  },

  async recordAgentExecution(input: {
    agentName: string;
    action: string;
    inputSummary: string;
    outputSummary: string;
    status: AgentStatus;
    executionTime: number;
    errorMessage?: string | null;
  }): Promise<AgentExecutionRecord> {
    if (isTiDbConfigured()) {
      const row = await getPrisma().agentExecution.create({
        data: {
          agentName: input.agentName,
          action: input.action,
          inputSummary: input.inputSummary,
          outputSummary: input.outputSummary,
          status: input.status,
          executionTime: input.executionTime,
          errorMessage: input.errorMessage || null,
        },
      });
      return { ...row, status: row.status as AgentStatus, createdAt: row.createdAt.toISOString() };
    }
    return withLock(async () => {
      const store = readLocalDb();
      const rec: AgentExecutionRecord = {
        id: newId('agt'),
        agentName: input.agentName,
        action: input.action,
        inputSummary: input.inputSummary,
        outputSummary: input.outputSummary,
        status: input.status,
        executionTime: input.executionTime,
        errorMessage: input.errorMessage || null,
        createdAt: new Date().toISOString(),
      };
      store.agentExecutions.push(rec);
      if (store.agentExecutions.length > 300) {
        store.agentExecutions = store.agentExecutions.slice(-300);
      }
      writeLocalDb(store);
      return rec;
    });
  },

  // ---------------- NOTIFICATIONS & AUDIT LOGS ----------------
  async listNotifications(userId?: string): Promise<NotificationRecord[]> {
    if (isTiDbConfigured()) {
      const rows = await getPrisma().notification.findMany({
        where: userId ? { OR: [{ userId }, { userId: null }] } : undefined,
        orderBy: { createdAt: 'desc' },
        take: 50,
      });
      return rows.map((n) => ({
        ...n,
        severity: n.severity as SeverityLevel,
        createdAt: n.createdAt.toISOString(),
      }));
    }
    return withLock(async () =>
      [...readLocalDb().notifications]
        .filter((n) => !userId || !n.userId || n.userId === userId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, 50),
    );
  },

  async createNotification(input: {
    userId?: string | null;
    title: string;
    message: string;
    severity: SeverityLevel;
  }): Promise<NotificationRecord> {
    if (isTiDbConfigured()) {
      const row = await getPrisma().notification.create({
        data: {
          userId: input.userId || null,
          title: input.title,
          message: input.message,
          severity: input.severity,
        },
      });
      return {
        ...row,
        severity: row.severity as SeverityLevel,
        createdAt: row.createdAt.toISOString(),
      };
    }
    return withLock(async () => {
      const store = readLocalDb();
      const rec: NotificationRecord = {
        id: newId('ntf'),
        userId: input.userId || null,
        title: input.title,
        message: input.message,
        severity: input.severity,
        isRead: false,
        createdAt: new Date().toISOString(),
      };
      store.notifications.push(rec);
      writeLocalDb(store);
      return rec;
    });
  },

  async markNotificationRead(id: string): Promise<void> {
    if (isTiDbConfigured()) {
      await getPrisma().notification.update({ where: { id }, data: { isRead: true } });
      return;
    }
    return withLock(async () => {
      const store = readLocalDb();
      const n = store.notifications.find((item) => item.id === id);
      if (n) {
        n.isRead = true;
        writeLocalDb(store);
      }
    });
  },

  async listAuditLogs(limit = 100): Promise<AuditLogRecord[]> {
    if (isTiDbConfigured()) {
      const rows = await getPrisma().auditLog.findMany({
        orderBy: { createdAt: 'desc' },
        take: limit,
      });
      return rows.map((a) => ({ ...a, createdAt: a.createdAt.toISOString() }));
    }
    return withLock(async () =>
      [...readLocalDb().auditLogs]
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, limit),
    );
  },

  async recordAuditLog(input: {
    userId?: string | null;
    action: string;
    entityType: string;
    entityId: string;
    details?: string | null;
  }): Promise<AuditLogRecord> {
    if (isTiDbConfigured()) {
      const row = await getPrisma().auditLog.create({
        data: {
          userId: input.userId || null,
          action: input.action,
          entityType: input.entityType,
          entityId: input.entityId,
          details: input.details || null,
        },
      });
      return { ...row, createdAt: row.createdAt.toISOString() };
    }
    return withLock(async () => {
      const store = readLocalDb();
      const rec: AuditLogRecord = {
        id: newId('aud'),
        userId: input.userId || null,
        action: input.action,
        entityType: input.entityType,
        entityId: input.entityId,
        details: input.details || null,
        createdAt: new Date().toISOString(),
      };
      store.auditLogs.push(rec);
      writeLocalDb(store);
      return rec;
    });
  },

  // ---------------- DASHBOARD AGGREGATION ----------------
  async getDashboardSummary(): Promise<DashboardSummary> {
    const [disasters, areas, requests, orders, vehicles, inventory, executions] = await Promise.all([
      this.listDisasters(),
      this.listAffectedAreas(),
      this.listReliefRequests(),
      this.listReliefOrders(),
      this.listVehicles(),
      this.listInventory(),
      this.listAgentExecutions(200),
    ]);

    return {
      activeDisasters: disasters.filter((d) => d.status === 'ACTIVE').length,
      affectedVillages: areas.length,
      emergencyRequests: requests.filter((r) => r.status !== 'COMPLETED' && r.status !== 'REJECTED').length,
      pendingOrders: orders.filter(
        (o) => !['DELIVERED', 'CANCELLED', 'FAILED'].includes(o.status),
      ).length,
      availableVehicles: vehicles.filter((v) => v.status === 'AVAILABLE').length,
      vehiclesInTransit: vehicles.filter((v) => v.status === 'IN_TRANSIT').length,
      totalWarehouseStock: inventory.reduce((sum, item) => sum + item.quantityAvailable, 0),
      criticalShortages: inventory.filter((item) => item.quantityAvailable < item.minimumStock).length,
      completedDeliveries: orders.filter((o) => o.status === 'DELIVERED').length,
      agentSuccessCount: executions.filter((e) => e.status === 'COMPLETED').length,
      agentFailureCount: executions.filter((e) => e.status === 'FAILED').length,
      databaseMode: this.getMode(),
    };
  },

  async getWorkspaceBootstrap(userId?: string) {
    const [
      disasters,
      affectedAreas,
      requests,
      warehouses,
      inventory,
      vehicles,
      orders,
      weatherRecords,
      thresholds,
      executions,
      notifications,
    ] = await Promise.all([
      this.listDisasters(),
      this.listAffectedAreas(),
      this.listReliefRequests(),
      this.listWarehouses(),
      this.listInventory(),
      this.listVehicles(),
      this.listReliefOrders(),
      this.listWeatherRecords(50),
      this.getWeatherThresholds(),
      this.listAgentExecutions(100),
      this.listNotifications(userId),
    ]);

    const summary: DashboardSummary = {
      activeDisasters: disasters.filter((d) => d.status === 'ACTIVE').length,
      affectedVillages: affectedAreas.length,
      emergencyRequests: requests.filter((r) => r.status !== 'COMPLETED' && r.status !== 'REJECTED').length,
      pendingOrders: orders.filter(
        (o) => !['DELIVERED', 'CANCELLED', 'FAILED'].includes(o.status),
      ).length,
      availableVehicles: vehicles.filter((v) => v.status === 'AVAILABLE').length,
      vehiclesInTransit: vehicles.filter((v) => v.status === 'IN_TRANSIT').length,
      totalWarehouseStock: inventory.reduce((sum, item) => sum + item.quantityAvailable, 0),
      criticalShortages: inventory.filter((item) => item.quantityAvailable < item.minimumStock).length,
      completedDeliveries: orders.filter((o) => o.status === 'DELIVERED').length,
      agentSuccessCount: executions.filter((e) => e.status === 'COMPLETED').length,
      agentFailureCount: executions.filter((e) => e.status === 'FAILED').length,
      databaseMode: this.getMode(),
    };

    return {
      summary,
      disasters,
      affectedAreas,
      requests,
      warehouses,
      inventory,
      vehicles,
      orders,
      weatherRecords,
      thresholds,
      executions,
      notifications,
    };
  },

  // ---------------- DEMO FLOOD SCENARIO SEEDER ----------------
  async seedDemoScenario(actorUserId?: string, forceReset = false): Promise<{ seeded: boolean; message: string }> {
    const existingDisasters = await this.listDisasters();
    if (existingDisasters.some((d) => d.isDemo) && !forceReset) {
      return { seeded: false, message: 'Demo flood scenario is already present.' };
    }

    if (forceReset) {
      if (isTiDbConfigured()) {
        const prisma = getPrisma();
        await prisma.$transaction([
          prisma.route.deleteMany(),
          prisma.orderItem.deleteMany(),
          prisma.reliefOrder.deleteMany(),
          prisma.reliefRequest.deleteMany(),
          prisma.affectedArea.deleteMany(),
          prisma.disasterEvent.deleteMany(),
          prisma.inventory.deleteMany(),
          prisma.warehouse.deleteMany(),
          prisma.vehicle.deleteMany(),
        ]);
      } else {
        await withLock(async () => {
          const store = readLocalDb();
          store.routes = [];
          store.orderItems = [];
          store.reliefOrders = [];
          store.reliefRequests = [];
          store.affectedAreas = [];
          store.disasters = [];
          store.inventory = [];
          store.warehouses = [];
          store.vehicles = [];
          writeLocalDb(store);
        });
      }
    }

    // 1. One simulated flood event
    const flood = await this.createDisaster({
      name: 'DEMO DATA: Godavari Basin Monsoon Flood',
      disasterType: 'Flood',
      description:
        'DEMO DATA: Simulated river embankment overflow affecting low-lying riverside wards and delta settlements. Coordinates are for hackathon demonstration.',
      severity: 'CRITICAL',
      status: 'ACTIVE',
      latitude: 17.0005,
      longitude: 81.804,
      affectedRadius: 24,
      isDemo: true,
    });

    // 2. Three affected villages
    const kovvur = await this.createAffectedArea({
      disasterId: flood.id,
      areaName: 'DEMO DATA: Kovvur Riverside Village',
      population: 1450,
      priority: 'CRITICAL',
      latitude: 17.0156,
      longitude: 81.7279,
      isDemo: true,
    });

    const polavaram = await this.createAffectedArea({
      disasterId: flood.id,
      areaName: 'DEMO DATA: Polavaram Lower Ward',
      population: 980,
      priority: 'HIGH',
      latitude: 17.2478,
      longitude: 81.6433,
      isDemo: true,
    });

    const dowleswaram = await this.createAffectedArea({
      disasterId: flood.id,
      areaName: 'DEMO DATA: Dowleswaram Delta Camp',
      population: 640,
      priority: 'MEDIUM',
      latitude: 16.9395,
      longitude: 81.7852,
      isDemo: true,
    });

    // 3. Three warehouses
    const whRajahmundry = await this.createWarehouse({
      name: 'DEMO DATA: Rajahmundry Central Relief Depot',
      address: 'NH-16 Logistics Corridor, Rajahmundry',
      latitude: 17.0052,
      longitude: 81.7975,
      status: 'OPERATIONAL',
      isDemo: true,
    });

    const whEluru = await this.createWarehouse({
      name: 'DEMO DATA: Eluru West Staging Warehouse',
      address: 'Industrial Estate Sector 4, Eluru',
      latitude: 16.7107,
      longitude: 81.0952,
      status: 'OPERATIONAL',
      isDemo: true,
    });

    const whKakinada = await this.createWarehouse({
      name: 'DEMO DATA: Kakinada Coastal Medical Hub',
      address: 'Port Approach Road, Kakinada',
      latitude: 16.9891,
      longitude: 82.2475,
      status: 'OPERATIONAL',
      isDemo: true,
    });

    // 4. Inventory items across warehouses (varied levels + shortage demo)
    const invKovvurFood = await this.upsertInventoryItem({
      warehouseId: whRajahmundry.id,
      supplyName: 'Food Packets',
      category: 'Food',
      quantityAvailable: 4200,
      unit: 'packets',
      minimumStock: 800,
    });
    const invKovvurWater = await this.upsertInventoryItem({
      warehouseId: whRajahmundry.id,
      supplyName: 'Drinking Water',
      category: 'Water',
      quantityAvailable: 6500,
      unit: 'liters',
      minimumStock: 1500,
    });
    const invKovvurMed = await this.upsertInventoryItem({
      warehouseId: whRajahmundry.id,
      supplyName: 'Medicines',
      category: 'Medical',
      quantityAvailable: 42, // Deliberate low stock vs minimumStock 100 to demonstrate real shortage flagging
      unit: 'kits',
      minimumStock: 100,
    });
    const invKovvurBlankets = await this.upsertInventoryItem({
      warehouseId: whRajahmundry.id,
      supplyName: 'Blankets',
      category: 'Shelter',
      quantityAvailable: 1200,
      unit: 'units',
      minimumStock: 300,
    });
    await this.upsertInventoryItem({
      warehouseId: whRajahmundry.id,
      supplyName: 'First-Aid Kits',
      category: 'Medical',
      quantityAvailable: 260,
      unit: 'kits',
      minimumStock: 80,
    });

    await this.upsertInventoryItem({
      warehouseId: whEluru.id,
      supplyName: 'Food Packets',
      category: 'Food',
      quantityAvailable: 2800,
      unit: 'packets',
      minimumStock: 600,
    });
    await this.upsertInventoryItem({
      warehouseId: whEluru.id,
      supplyName: 'Drinking Water',
      category: 'Water',
      quantityAvailable: 5000,
      unit: 'liters',
      minimumStock: 1000,
    });
    await this.upsertInventoryItem({
      warehouseId: whEluru.id,
      supplyName: 'Blankets',
      category: 'Shelter',
      quantityAvailable: 850,
      unit: 'units',
      minimumStock: 250,
    });

    await this.upsertInventoryItem({
      warehouseId: whKakinada.id,
      supplyName: 'Medicines',
      category: 'Medical',
      quantityAvailable: 950,
      unit: 'kits',
      minimumStock: 200,
    });
    await this.upsertInventoryItem({
      warehouseId: whKakinada.id,
      supplyName: 'First-Aid Kits',
      category: 'Medical',
      quantityAvailable: 620,
      unit: 'kits',
      minimumStock: 150,
    });
    await this.upsertInventoryItem({
      warehouseId: whKakinada.id,
      supplyName: 'Drinking Water',
      category: 'Water',
      quantityAvailable: 3200,
      unit: 'liters',
      minimumStock: 1000,
    });

    // 5. Five simulated vehicles
    const vehiclesData: {
      registrationNumber: string;
      vehicleType: string;
      capacity: number;
      currentLatitude: number;
      currentLongitude: number;
      driverName: string;
      status: VehicleStatus;
    }[] = [
      {
        registrationNumber: 'DEMO-AP-05-TR-101',
        vehicleType: 'Heavy Relief Truck',
        capacity: 6000,
        currentLatitude: 17.004,
        currentLongitude: 81.792,
        driverName: 'Ramesh Rao',
        status: 'AVAILABLE',
      },
      {
        registrationNumber: 'DEMO-AP-05-TR-102',
        vehicleType: '4x4 Flood Rescue Carrier',
        capacity: 3500,
        currentLatitude: 16.998,
        currentLongitude: 81.812,
        driverName: 'Suresh Babu',
        status: 'AVAILABLE',
      },
      {
        registrationNumber: 'DEMO-AP-37-MD-204',
        vehicleType: 'Mobile Medical Van',
        capacity: 1800,
        currentLatitude: 16.985,
        currentLongitude: 82.238,
        driverName: 'Dr. Kavitha Nair',
        status: 'AVAILABLE',
      },
      {
        registrationNumber: 'DEMO-AP-37-WT-308',
        vehicleType: 'Potable Water Tanker',
        capacity: 8000,
        currentLatitude: 16.715,
        currentLongitude: 81.102,
        driverName: 'Imran Khan',
        status: 'AVAILABLE',
      },
      {
        registrationNumber: 'DEMO-AP-05-UT-412',
        vehicleType: 'Utility Supply Pickup',
        capacity: 1200,
        currentLatitude: 16.961,
        currentLongitude: 81.775,
        driverName: 'Lakshmi Devi',
        status: 'MAINTENANCE',
      },
    ];

    for (const v of vehiclesData) {
      await this.createVehicle({ ...v, isSimulated: true });
    }

    // 6. Multiple emergency requests
    const req1 = await this.createReliefRequest({
      disasterId: flood.id,
      areaId: kovvur.id,
      requestedBy: actorUserId || '',
      requestedSupplies: [
        { supplyName: 'Food Packets', category: 'Food', quantity: 1450, unit: 'packets' },
        { supplyName: 'Drinking Water', category: 'Water', quantity: 2900, unit: 'liters' },
        { supplyName: 'Blankets', category: 'Shelter', quantity: 500, unit: 'units' },
      ],
      affectedPopulation: 1450,
      priority: 'CRITICAL',
      notes: 'DEMO DATA: Riverbank sector cut off by rising floodwater; immediate food and potable water requested.',
      isDemo: true,
    });
    await this.updateReliefRequestStatus(req1.id, 'PROPOSED');

    await this.createReliefRequest({
      disasterId: flood.id,
      areaId: polavaram.id,
      requestedBy: actorUserId || '',
      requestedSupplies: [
        { supplyName: 'Food Packets', category: 'Food', quantity: 980, unit: 'packets' },
        { supplyName: 'Drinking Water', category: 'Water', quantity: 1960, unit: 'liters' },
        { supplyName: 'Medicines', category: 'Medical', quantity: 60, unit: 'kits' },
      ],
      affectedPopulation: 980,
      priority: 'HIGH',
      notes: 'DEMO DATA: Lower ward relief shelter requesting medical kits and drinking water.',
      isDemo: true,
    });

    await this.createReliefRequest({
      disasterId: flood.id,
      areaId: dowleswaram.id,
      requestedBy: actorUserId || '',
      requestedSupplies: [
        { supplyName: 'Food Packets', category: 'Food', quantity: 640, unit: 'packets' },
        { supplyName: 'Blankets', category: 'Shelter', quantity: 320, unit: 'units' },
      ],
      affectedPopulation: 640,
      priority: 'MEDIUM',
      notes: 'DEMO DATA: Delta camp replenishment for evening distribution.',
      isDemo: true,
    });

    // 7. One proposed relief order awaiting human approval
    await this.createReliefOrderWithRoute({
      requestId: req1.id,
      disasterId: flood.id,
      warehouseId: whRajahmundry.id,
      destinationAreaId: kovvur.id,
      vehicleId: null,
      priority: 'CRITICAL',
      status: 'AWAITING_APPROVAL',
      aiRecommendation:
        'DEMO DATA: Proposed order generated for Kovvur Riverside Village. Rajahmundry Central Relief Depot provides Food Packets, Drinking Water, and Blankets within ~9.5 km. Human coordinator approval is required before inventory reservation and vehicle assignment.',
      items: [
        { inventoryId: invKovvurFood.id, quantity: 1450 },
        { inventoryId: invKovvurWater.id, quantity: 2900 },
        { inventoryId: invKovvurBlankets.id, quantity: 500 },
      ],
      route: {
        distance: 9.4,
        estimatedDuration: 22,
        riskScore: 42,
        routeGeometry: {
          type: 'LineString',
          coordinates: [
            [whRajahmundry.longitude, whRajahmundry.latitude],
            [81.765, 17.011],
            [kovvur.longitude, kovvur.latitude],
          ],
        },
        weatherSummary: 'DEMO DATA: Baseline flood scenario corridor; refresh live Open-Meteo telemetry before dispatch.',
        routingProvider: 'DEMO_BASELINE',
        isEstimated: true,
        warnings: 'Demo baseline corridor; run Route Optimisation or AI Orchestrator for live OSRM road geometry.',
      },
    });

    await this.createNotification({
      title: 'DEMO DATA: Flood Scenario Ready',
      message: `Seeded ${flood.name} with 3 affected villages, 3 warehouses, 5 simulated vehicles, and 3 relief requests.`,
      severity: 'HIGH',
    });

    // Reference unused variable to keep inventory item creation clean
    void invKovvurMed;

    return { seeded: true, message: 'Demo flood response scenario seeded successfully.' };
  },
};

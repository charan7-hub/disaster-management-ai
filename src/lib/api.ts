import type {
  AffectedAreaRecord,
  AgentExecutionRecord,
  AuditLogRecord,
  DashboardSummary,
  DisasterEventRecord,
  InventoryRecord,
  NotificationRecord,
  OrderStatus,
  PriorityLevel,
  PublicUser,
  ReliefOrderRecord,
  ReliefRequestRecord,
  RequestedSupplyItem,
  SeverityLevel,
  UserRole,
  VehicleRecord,
  VehicleStatus,
  WarehouseRecord,
  WeatherRecordItem,
  WeatherThresholds,
} from '../types/resqnet';

let memoryAuthToken: string | null = null;

export function setAuthToken(token: string | null): void {
  memoryAuthToken = token;
}

export function getAuthToken(): string | null {
  return memoryAuthToken;
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'RESQNET-UI',
    ...(options.headers as Record<string, string> | undefined),
  };

  if (memoryAuthToken) {
    headers.Authorization = `Bearer ${memoryAuthToken}`;
  }

  const res = await fetch(path, {
    ...options,
    credentials: 'include',
    headers,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export const api = {
  health: () =>
    request<{
      ok: boolean;
      databaseMode: 'tidb-prisma' | 'local-demo-store';
      tidbConfigured: boolean;
      geminiConfigured: boolean;
      osmTileUrl: string;
      osrmBaseUrl: string;
      timestamp: string;
    }>('/api/health'),

  mapConfig: () =>
    request<{ tileUrl: string; attribution: string; osrmBaseUrl: string }>('/api/config/map'),

  authStatus: () =>
    request<{ hasUsers: boolean; authenticated: boolean; user: PublicUser | null }>('/api/auth/status'),

  register: (payload: {
    name: string;
    email: string;
    password: string;
    role?: UserRole;
    seedDemo?: boolean;
  }) =>
    request<{ user: PublicUser; token: string }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  login: (payload: { email: string; password: string }) =>
    request<{ user: PublicUser; token: string }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),

  me: () => request<{ user: PublicUser }>('/api/auth/me'),

  workspaceBootstrap: () =>
    request<{
      mapConfig: { tileUrl: string; attribution: string; osrmBaseUrl: string };
      summary: DashboardSummary;
      disasters: DisasterEventRecord[];
      affectedAreas: AffectedAreaRecord[];
      requests: ReliefRequestRecord[];
      warehouses: WarehouseRecord[];
      inventory: InventoryRecord[];
      vehicles: VehicleRecord[];
      orders: ReliefOrderRecord[];
      weatherRecords: WeatherRecordItem[];
      thresholds: WeatherThresholds;
      executions: AgentExecutionRecord[];
      notifications: NotificationRecord[];
    }>('/api/workspace/bootstrap'),

  dashboardSummary: () => request<DashboardSummary>('/api/dashboard/summary'),

  analytics: () =>
    request<{
      summary: DashboardSummary;
      requestsByPriority: { priority: PriorityLevel; count: number }[];
      ordersByStatus: { status: OrderStatus; count: number }[];
      inventoryByCategory: { category: string; available: number; reserved: number; minimum: number }[];
      agentPerformance: { agentName: string; runs: number; failures: number; avgMs: number }[];
      recentWeatherCount: number;
    }>('/api/analytics'),

  disasters: () =>
    request<{ disasters: DisasterEventRecord[]; affectedAreas: AffectedAreaRecord[] }>('/api/disasters'),

  createDisaster: (payload: {
    name: string;
    disasterType: string;
    description: string;
    severity: SeverityLevel;
    latitude: number;
    longitude: number;
    affectedRadius: number;
  }) =>
    request<{ disaster: DisasterEventRecord }>('/api/disasters', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateDisasterStatus: (id: string, status: 'ACTIVE' | 'CONTAINED' | 'RESOLVED', severity?: SeverityLevel) =>
    request<{ disaster: DisasterEventRecord }>(`/api/disasters/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status, severity }),
    }),

  createArea: (payload: {
    disasterId: string;
    areaName: string;
    population: number;
    priority: PriorityLevel;
    latitude: number;
    longitude: number;
  }) =>
    request<{ area: AffectedAreaRecord }>('/api/areas', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  weatherRecords: () =>
    request<{ records: WeatherRecordItem[]; thresholds: WeatherThresholds }>('/api/weather/records'),

  fetchLiveWeather: (payload: { locationName: string; latitude: number; longitude: number }) =>
    request<{
      observed: WeatherRecordItem;
      hourlyForecast: Array<{
        time: string;
        temperature: number;
        rainfall: number;
        windSpeed: number;
        humidity: number;
        riskLevel: SeverityLevel;
      }>;
      source: string;
      fetchedAt: string;
      isStale: boolean;
      error?: string;
    }>('/api/weather/fetch', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateWeatherThresholds: (payload: Partial<WeatherThresholds>) =>
    request<{ thresholds: WeatherThresholds }>('/api/weather/thresholds', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  requests: () => request<{ requests: ReliefRequestRecord[] }>('/api/requests'),

  createRequest: (payload: {
    disasterId: string;
    areaId: string;
    affectedPopulation: number;
    priority: PriorityLevel;
    notes?: string;
    requestedSupplies: RequestedSupplyItem[];
  }) =>
    request<{ request: ReliefRequestRecord }>('/api/requests', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateRequestStatus: (id: string, status: 'APPROVED' | 'REJECTED' | 'PENDING') =>
    request<{ request: ReliefRequestRecord }>(`/api/requests/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),

  warehouses: () =>
    request<{ warehouses: WarehouseRecord[]; inventory: InventoryRecord[] }>('/api/warehouses'),

  createWarehouse: (payload: {
    name: string;
    address: string;
    latitude: number;
    longitude: number;
    status?: 'OPERATIONAL' | 'LIMITED' | 'CLOSED';
  }) =>
    request<{ warehouse: WarehouseRecord }>('/api/warehouses', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  upsertInventory: (payload: {
    warehouseId: string;
    supplyName: string;
    category: string;
    quantityAvailable: number;
    unit: string;
    minimumStock: number;
  }) =>
    request<{ item: InventoryRecord }>('/api/inventory', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  adjustInventory: (id: string, delta: number) =>
    request<{ item: InventoryRecord }>(`/api/inventory/${id}/adjust`, {
      method: 'PATCH',
      body: JSON.stringify({ delta }),
    }),

  vehicles: () => request<{ vehicles: VehicleRecord[] }>('/api/vehicles'),

  createVehicle: (payload: {
    registrationNumber: string;
    vehicleType: string;
    capacity: number;
    currentLatitude: number;
    currentLongitude: number;
    driverName: string;
    status?: VehicleStatus;
    isSimulated?: boolean;
  }) =>
    request<{ vehicle: VehicleRecord }>('/api/vehicles', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateVehicle: (
    id: string,
    payload: {
      currentLatitude?: number;
      currentLongitude?: number;
      status?: VehicleStatus;
      isSimulated?: boolean;
    },
  ) =>
    request<{ vehicle: VehicleRecord }>(`/api/vehicles/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  simulateVehicleStep: (id: string) =>
    request<{ vehicle: VehicleRecord; label: string }>(`/api/vehicles/${id}/simulate-step`, {
      method: 'POST',
    }),

  optimiseRoute: (payload: {
    warehouseId: string;
    areaId: string;
    disasterId?: string;
    weatherRisk?: SeverityLevel;
  }) =>
    request<{
      recommendedVehicle: VehicleRecord | null;
      vehicleCandidates: Array<{
        vehicle: VehicleRecord;
        distanceToWarehouseKm: number;
        capacitySufficient: boolean;
      }>;
      selectedRoute: {
        routeIndex: number;
        distanceKm: number;
        estimatedDurationMin: number;
        riskScore: number;
        routeGeometry: { type: 'LineString'; coordinates: [number, number][] };
        routingProvider: string;
        isEstimated: boolean;
        warnings: string[];
      };
      routeAlternatives: Array<{
        routeIndex: number;
        distanceKm: number;
        estimatedDurationMin: number;
        riskScore: number;
        routeGeometry: { type: 'LineString'; coordinates: [number, number][] };
        routingProvider: string;
        isEstimated: boolean;
        warnings: string[];
      }>;
      osrmUnavailable: boolean;
      osrmError?: string;
      explanation: string;
      weatherObserved: WeatherRecordItem;
    }>('/api/routes/optimise', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  orders: () => request<{ orders: ReliefOrderRecord[] }>('/api/orders'),

  approveOrder: (id: string) =>
    request<{ order: ReliefOrderRecord }>(`/api/orders/${id}/approve`, { method: 'POST' }),

  reserveOrder: (id: string) =>
    request<{ order: ReliefOrderRecord }>(`/api/orders/${id}/reserve`, { method: 'POST' }),

  assignOrderVehicle: (id: string, vehicleId: string) =>
    request<{ order: ReliefOrderRecord }>(`/api/orders/${id}/assign-vehicle`, {
      method: 'POST',
      body: JSON.stringify({ vehicleId }),
    }),

  transitionOrder: (id: string, status: OrderStatus) =>
    request<{ order: ReliefOrderRecord }>(`/api/orders/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),

  stepOrderTransit: (id: string) =>
    request<{
      orderId: string;
      vehicle: VehicleRecord;
      progressPct: number;
      waypointIndex: number;
      totalWaypoints: number;
      reachedDestination: boolean;
      isEstimatedRoute: boolean;
      label: string;
    }>(`/api/orders/${id}/transit-step`, {
      method: 'POST',
    }),

  agentExecutions: () => request<{ executions: AgentExecutionRecord[] }>('/api/agents/executions'),

  runWeatherAgent: (disasterId: string, areaId: string) =>
    request<{ report: Record<string, unknown> }>('/api/agents/weather-assess', {
      method: 'POST',
      body: JSON.stringify({ disasterId, areaId }),
    }),

  orchestrateRequest: (requestId: string) =>
    request<{
      proposedOrder: ReliefOrderRecord;
      executiveSummary: string;
    }>('/api/agents/orchestrate', {
      method: 'POST',
      body: JSON.stringify({ requestId }),
    }),

  notifications: () => request<{ notifications: NotificationRecord[] }>('/api/notifications'),

  markNotificationRead: (id: string) =>
    request<{ ok: boolean }>(`/api/notifications/${id}/read`, { method: 'PATCH' }),

  adminOverview: () =>
    request<{
      users: PublicUser[];
      auditLogs: AuditLogRecord[];
      thresholds: WeatherThresholds;
      databaseMode: 'tidb-prisma' | 'local-demo-store';
      tidbConfigured: boolean;
      geminiConfigured: boolean;
    }>('/api/admin/overview'),

  updateUserRole: (id: string, role: UserRole) =>
    request<{ user: PublicUser }>(`/api/admin/users/${id}/role`, {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    }),

  seedDemo: (reset = false) =>
    request<{ seeded: boolean; message: string }>('/api/demo/seed', {
      method: 'POST',
      body: JSON.stringify({ reset }),
    }),

  aiShortestDistance: (payload: { areaId: string; disasterId?: string }) =>
    request<{
      destinationName: string;
      weatherRisk: SeverityLevel;
      candidates: Array<{
        warehouseId: string;
        warehouseName: string;
        vehicleId: string;
        vehicleReg: string;
        vehicleType: string;
        vehicleCapacity: number;
        vehicleIsSimulated: boolean;
        pickupDistanceKm: number;
        pickupDurationMin: number;
        pickupIsEstimated: boolean;
        deliveryDistanceKm: number;
        deliveryDurationMin: number;
        deliveryIsEstimated: boolean;
        totalDistanceKm: number;
        totalDurationMin: number;
        deliveryRiskScore: number;
        pickupGeometry: { type: 'LineString'; coordinates: [number, number][] };
        deliveryGeometry: { type: 'LineString'; coordinates: [number, number][] };
      }>;
      bestCandidate: {
        warehouseId: string;
        warehouseName: string;
        vehicleId: string;
        vehicleReg: string;
        vehicleType: string;
        vehicleCapacity: number;
        vehicleIsSimulated: boolean;
        pickupDistanceKm: number;
        pickupDurationMin: number;
        pickupIsEstimated: boolean;
        deliveryDistanceKm: number;
        deliveryDurationMin: number;
        deliveryIsEstimated: boolean;
        totalDistanceKm: number;
        totalDurationMin: number;
        deliveryRiskScore: number;
        pickupGeometry: { type: 'LineString'; coordinates: [number, number][] };
        deliveryGeometry: { type: 'LineString'; coordinates: [number, number][] };
      };
      aiSummary: string;
      aiTradeoffNote: string;
      aiUsed: boolean;
    }>('/api/ai/shortest-distance', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  aiStockCalculator: (payload: {
    areaId?: string;
    population?: number;
    durationDays: number;
    priority: PriorityLevel;
    disasterType?: string;
  }) =>
    request<{
      targetLabel: string;
      population: number;
      durationDays: number;
      priority: PriorityLevel;
      lines: Array<{
        supplyName: string;
        category: string;
        unit: string;
        requiredQty: number;
        totalNetworkAvailable: number;
        totalNetworkReserved: number;
        networkDeficit: number;
        warehouseBreakdown: Array<{
          warehouseId: string;
          warehouseName: string;
          availableQty: number;
          distanceKm: number | null;
        }>;
      }>;
      recommendedPrimaryWarehouse: string | null;
      aiPlanSummary: string;
      aiReplenishmentActions: string[];
      aiUsed: boolean;
    }>('/api/ai/stock-calculator', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  aiVehicleDistance: (payload: { warehouseId?: string }) =>
    request<{
      focusWarehouseName: string;
      rows: Array<{
        vehicleId: string;
        registrationNumber: string;
        vehicleType: string;
        status: string;
        capacity: number;
        isSimulated: boolean;
        nearestWarehouseName: string;
        straightLineKm: number;
        roadDistanceKm: number;
        estimatedPickupMin: number;
        roadIsEstimated: boolean;
      }>;
      aiRecommendation: string;
      aiUsed: boolean;
    }>('/api/ai/vehicle-distance', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
};

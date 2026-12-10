export type UserRole =
  | 'ADMIN'
  | 'DISASTER_COORDINATOR'
  | 'WAREHOUSE_MANAGER'
  | 'FLEET_MANAGER'
  | 'FIELD_OPERATOR';

export type SeverityLevel = 'LOW' | 'MODERATE' | 'HIGH' | 'CRITICAL';
export type PriorityLevel = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
export type RequestStatus = 'PENDING' | 'ANALYSING' | 'PROPOSED' | 'APPROVED' | 'REJECTED' | 'COMPLETED';
export type VehicleStatus = 'AVAILABLE' | 'ASSIGNED' | 'IN_TRANSIT' | 'DELIVERED' | 'MAINTENANCE';
export type OrderStatus =
  | 'REQUESTED'
  | 'ANALYSING'
  | 'AWAITING_APPROVAL'
  | 'APPROVED'
  | 'INVENTORY_RESERVED'
  | 'VEHICLE_ASSIGNED'
  | 'IN_TRANSIT'
  | 'DELIVERED'
  | 'CANCELLED'
  | 'FAILED';

export type AgentStatus = 'RUNNING' | 'COMPLETED' | 'FAILED';

export interface PublicUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  createdAt: string;
}

export interface DisasterEventRecord {
  id: string;
  name: string;
  disasterType: string;
  description: string;
  severity: SeverityLevel;
  status: string;
  latitude: number;
  longitude: number;
  affectedRadius: number;
  isDemo: boolean;
  createdAt: string;
}

export interface AffectedAreaRecord {
  id: string;
  disasterId: string;
  areaName: string;
  population: number;
  priority: PriorityLevel;
  latitude: number;
  longitude: number;
  isDemo: boolean;
  reportedAt: string;
}

export interface RequestedSupplyItem {
  supplyName: string;
  category: string;
  quantity: number;
  unit: string;
}

export interface ReliefRequestRecord {
  id: string;
  disasterId: string;
  areaId: string;
  requestedBy: string;
  requestedSupplies: RequestedSupplyItem[];
  affectedPopulation: number;
  priority: PriorityLevel;
  status: RequestStatus;
  notes?: string | null;
  isDemo: boolean;
  createdAt: string;
  disaster?: DisasterEventRecord;
  area?: AffectedAreaRecord;
}

export interface WarehouseRecord {
  id: string;
  name: string;
  address: string;
  latitude: number;
  longitude: number;
  status: string;
  isDemo: boolean;
}

export interface InventoryRecord {
  id: string;
  warehouseId: string;
  supplyName: string;
  category: string;
  quantityAvailable: number;
  quantityReserved: number;
  unit: string;
  minimumStock: number;
  updatedAt: string;
  warehouseName?: string;
}

export interface VehicleRecord {
  id: string;
  registrationNumber: string;
  vehicleType: string;
  capacity: number;
  currentLatitude: number;
  currentLongitude: number;
  status: VehicleStatus;
  driverName: string;
  isSimulated: boolean;
  lastLocationUpdate: string;
}

export interface OrderItemRecord {
  id: string;
  orderId: string;
  inventoryId: string;
  quantity: number;
  supplyName?: string;
  category?: string;
  unit?: string;
}

export interface RouteGeometry {
  type: 'LineString';
  coordinates: [number, number][];
}

export interface RouteRecord {
  id: string;
  orderId: string;
  distance: number;
  estimatedDuration: number;
  riskScore: number;
  routeGeometry: RouteGeometry;
  weatherSummary: string;
  routingProvider: string;
  isEstimated: boolean;
  warnings?: string | null;
  createdAt: string;
}

export interface ReliefOrderRecord {
  id: string;
  requestId?: string | null;
  disasterId: string;
  warehouseId: string;
  destinationAreaId: string;
  vehicleId?: string | null;
  priority: PriorityLevel;
  status: OrderStatus;
  aiRecommendation?: string | null;
  estimatedArrival?: string | null;
  createdAt: string;
  updatedAt: string;
  disaster?: DisasterEventRecord;
  warehouse?: WarehouseRecord;
  destinationArea?: AffectedAreaRecord;
  vehicle?: VehicleRecord | null;
  items: OrderItemRecord[];
  routes: RouteRecord[];
}

export interface WeatherRecordItem {
  id: string;
  locationName: string;
  latitude: number;
  longitude: number;
  temperature: number;
  rainfall: number;
  windSpeed: number;
  humidity: number;
  weatherCondition: string;
  riskLevel: SeverityLevel;
  source: string;
  isForecast: boolean;
  observedAt: string;
}

export interface AgentExecutionRecord {
  id: string;
  agentName: string;
  action: string;
  inputSummary: string;
  outputSummary: string;
  status: AgentStatus;
  executionTime: number;
  errorMessage?: string | null;
  createdAt: string;
}

export interface NotificationRecord {
  id: string;
  userId?: string | null;
  title: string;
  message: string;
  severity: SeverityLevel;
  isRead: boolean;
  createdAt: string;
}

export interface AuditLogRecord {
  id: string;
  userId?: string | null;
  action: string;
  entityType: string;
  entityId: string;
  details?: string | null;
  createdAt: string;
}

export interface WeatherThresholds {
  rainfallHighMm: number;
  rainfallCriticalMm: number;
  windHighKmh: number;
  windCriticalKmh: number;
  tempHighC: number;
  tempCriticalC: number;
}

export interface DashboardSummary {
  activeDisasters: number;
  affectedVillages: number;
  emergencyRequests: number;
  pendingOrders: number;
  availableVehicles: number;
  vehiclesInTransit: number;
  totalWarehouseStock: number;
  criticalShortages: number;
  completedDeliveries: number;
  agentSuccessCount: number;
  agentFailureCount: number;
  databaseMode: 'tidb-prisma' | 'local-demo-store';
}

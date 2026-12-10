import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  BarChart3,
  Bell,
  Calculator,
  CloudRain,
  Compass,
  Cpu,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  RefreshCw,
  Settings,
  ShieldAlert,
  Truck,
  Warehouse,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import { OperationsOverview } from './views/OperationsOverview';
import { DisastersWeatherView } from './views/DisastersWeatherView';
import { RequestsOrdersView } from './views/RequestsOrdersView';
import { WarehousesInventoryView } from './views/WarehousesInventoryView';
import { FleetRoutesView } from './views/FleetRoutesView';
import { AgentsAnalyticsAdminView } from './views/AgentsAnalyticsAdminView';
import { AiLogisticsSuiteView } from './views/AiLogisticsSuiteView';
import type {
  AffectedAreaRecord,
  AgentExecutionRecord,
  DashboardSummary,
  DisasterEventRecord,
  InventoryRecord,
  NotificationRecord,
  PublicUser,
  ReliefOrderRecord,
  ReliefRequestRecord,
  VehicleRecord,
  WarehouseRecord,
  WeatherRecordItem,
  WeatherThresholds,
} from '../types/resqnet';

type NavTabId =
  | 'overview'
  | 'disasters'
  | 'weather'
  | 'requests'
  | 'warehouses'
  | 'inventory'
  | 'fleet'
  | 'routes'
  | 'orders'
  | 'ai-optimizer'
  | 'agents'
  | 'analytics'
  | 'admin';

interface DashboardWorkspaceProps {
  currentUser: PublicUser;
  onLogout: () => Promise<void>;
}

const NAV_ITEMS: { id: NavTabId; label: string; icon: typeof LayoutDashboard }[] = [
  { id: 'overview', label: 'Operations', icon: LayoutDashboard },
  { id: 'disasters', label: 'Disasters', icon: ShieldAlert },
  { id: 'weather', label: 'Weather Intel', icon: CloudRain },
  { id: 'requests', label: 'Requests', icon: Activity },
  { id: 'warehouses', label: 'Warehouses', icon: Warehouse },
  { id: 'inventory', label: 'Inventory', icon: Package },
  { id: 'fleet', label: 'Fleet', icon: Truck },
  { id: 'routes', label: 'Routes', icon: Compass },
  { id: 'orders', label: 'Relief Orders', icon: ShieldAlert },
  { id: 'ai-optimizer', label: 'AI Optimizer', icon: Calculator },
  { id: 'agents', label: 'AI Agents', icon: Cpu },
  { id: 'analytics', label: 'Analytics', icon: BarChart3 },
  { id: 'admin', label: 'Admin', icon: Settings },
];

export function DashboardWorkspace({ currentUser, onLogout }: DashboardWorkspaceProps) {
  const [activeTab, setActiveTab] = useState<NavTabId>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [tileUrl, setTileUrl] = useState('https://tile.openstreetmap.org/{z}/{x}/{y}.png');

  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [disasters, setDisasters] = useState<DisasterEventRecord[]>([]);
  const [affectedAreas, setAffectedAreas] = useState<AffectedAreaRecord[]>([]);
  const [requests, setRequests] = useState<ReliefRequestRecord[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseRecord[]>([]);
  const [inventory, setInventory] = useState<InventoryRecord[]>([]);
  const [vehicles, setVehicles] = useState<VehicleRecord[]>([]);
  const [orders, setOrders] = useState<ReliefOrderRecord[]>([]);
  const [weatherRecords, setWeatherRecords] = useState<WeatherRecordItem[]>([]);
  const [thresholds, setThresholds] = useState<WeatherThresholds | null>(null);
  const [executions, setExecutions] = useState<AgentExecutionRecord[]>([]);
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);

  const refreshAll = useCallback(async () => {
    setLoading(true);
    try {
      const [
        mapCfg,
        sum,
        disRes,
        reqRes,
        whRes,
        vehRes,
        ordRes,
        wxRes,
        agtRes,
        ntfRes,
      ] = await Promise.all([
        api.mapConfig(),
        api.dashboardSummary(),
        api.disasters(),
        api.requests(),
        api.warehouses(),
        api.vehicles(),
        api.orders(),
        api.weatherRecords(),
        api.agentExecutions(),
        api.notifications(),
      ]);

      setTileUrl(mapCfg.tileUrl);
      setSummary(sum);
      setDisasters(disRes.disasters);
      setAffectedAreas(disRes.affectedAreas);
      setRequests(reqRes.requests);
      setWarehouses(whRes.warehouses);
      setInventory(whRes.inventory);
      setVehicles(vehRes.vehicles);
      setOrders(ordRes.orders);
      setWeatherRecords(wxRes.records);
      setThresholds(wxRes.thresholds);
      setExecutions(agtRes.executions);
      setNotifications(ntfRes.notifications);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  const unreadCount = notifications.filter((n) => !n.isRead).length;
  const activeNav = NAV_ITEMS.find((n) => n.id === activeTab);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex">
      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-64 border-r border-slate-200 bg-white flex flex-col transition-transform lg:static lg:translate-x-0 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <span className="font-display text-lg font-bold tracking-tight text-slate-900">
            RESQNET AI
          </span>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="rounded p-1 text-slate-500 hover:text-slate-900 lg:hidden"
            aria-label="Close navigation"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          {NAV_ITEMS.filter((item) => item.id !== 'admin' || ['ADMIN', 'DISASTER_COORDINATOR'].includes(currentUser.role)).map(
            (item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(item.id);
                    setMobileMenuOpen(false);
                  }}
                  className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-sky-50 text-sky-800'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <Icon className={`h-4 w-4 shrink-0 ${isActive ? 'text-sky-700' : 'text-slate-400'}`} />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            },
          )}
        </nav>

        <div className="border-t border-slate-200 p-4 space-y-3">
          <div className="text-xs">
            <p className="font-semibold text-slate-900 truncate">{currentUser.name}</p>
            <p className="font-mono text-[11px] text-slate-500 truncate">{currentUser.role}</p>
          </div>
          <button
            type="button"
            onClick={() => void onLogout()}
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur-xs px-6 py-3.5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-lg border border-slate-200 p-1.5 text-slate-600 lg:hidden"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="text-sm truncate">
              <span className="text-slate-400">Command Center</span>
              <span className="mx-2 text-slate-300">/</span>
              <span className="font-display font-semibold text-slate-900">{activeNav?.label}</span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => void refreshAll()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((v) => !v)}
                className="relative inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                aria-label="Notifications"
              >
                <Bell className="h-3.5 w-3.5" />
                <span className="font-mono">{unreadCount}</span>
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 rounded-xl border border-slate-200 bg-white shadow-lg z-50 overflow-hidden">
                  <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2.5">
                    <span className="text-xs font-semibold text-slate-900">Operational Alerts</span>
                    <button
                      type="button"
                      onClick={() => setNotifOpen(false)}
                      className="text-xs text-slate-500 hover:text-slate-900"
                    >
                      Close
                    </button>
                  </div>
                  <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
                    {notifications.length === 0 ? (
                      <p className="p-4 text-center text-xs text-slate-500">No notifications.</p>
                    ) : (
                      notifications.map((n) => (
                        <div
                          key={n.id}
                          className={`px-4 py-3 text-xs ${n.isRead ? 'bg-white text-slate-500' : 'bg-sky-50/50 text-slate-900'}`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <p className="font-semibold">{n.title}</p>
                            {!n.isRead && (
                              <button
                                type="button"
                                onClick={async () => {
                                  await api.markNotificationRead(n.id);
                                  await refreshAll();
                                }}
                                className="text-[11px] font-medium text-sky-700 hover:underline shrink-0"
                              >
                                Mark read
                              </button>
                            )}
                          </div>
                          <p className="mt-0.5 text-slate-600">{n.message}</p>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="flex-1 p-6 max-w-7xl w-full mx-auto">
          {activeTab === 'overview' && (
            <OperationsOverview
              summary={summary}
              disasters={disasters}
              affectedAreas={affectedAreas}
              warehouses={warehouses}
              vehicles={vehicles}
              orders={orders}
              requests={requests}
              executions={executions}
              tileUrl={tileUrl}
              onNavigate={(t) => setActiveTab(t as NavTabId)}
            />
          )}

          {(activeTab === 'disasters' || activeTab === 'weather') && (
            <DisastersWeatherView
              mode={activeTab}
              disasters={disasters}
              affectedAreas={affectedAreas}
              warehouses={warehouses}
              weatherRecords={weatherRecords}
              thresholds={thresholds}
              onRefresh={refreshAll}
            />
          )}

          {(activeTab === 'requests' || activeTab === 'orders') && (
            <RequestsOrdersView
              mode={activeTab}
              disasters={disasters}
              affectedAreas={affectedAreas}
              requests={requests}
              orders={orders}
              vehicles={vehicles}
              onRefresh={refreshAll}
            />
          )}

          {(activeTab === 'warehouses' || activeTab === 'inventory') && (
            <WarehousesInventoryView
              mode={activeTab}
              warehouses={warehouses}
              inventory={inventory}
              onRefresh={refreshAll}
            />
          )}

          {(activeTab === 'fleet' || activeTab === 'routes') && (
            <FleetRoutesView
              mode={activeTab}
              disasters={disasters}
              affectedAreas={affectedAreas}
              warehouses={warehouses}
              vehicles={vehicles}
              orders={orders}
              tileUrl={tileUrl}
              onRefresh={refreshAll}
            />
          )}

          {activeTab === 'ai-optimizer' && (
            <AiLogisticsSuiteView
              disasters={disasters}
              affectedAreas={affectedAreas}
              warehouses={warehouses}
              vehicles={vehicles}
              orders={orders}
              tileUrl={tileUrl}
              onRefresh={refreshAll}
            />
          )}

          {(activeTab === 'agents' || activeTab === 'analytics' || activeTab === 'admin') && (
            <AgentsAnalyticsAdminView
              mode={activeTab}
              currentUser={currentUser}
              executions={executions}
              onRefresh={refreshAll}
            />
          )}
        </main>
      </div>
    </div>
  );
}

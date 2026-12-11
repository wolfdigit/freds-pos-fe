import type { ActiveTab, InventorySubTab, ReportsSubTab } from '@/store/uiStore';

export type SettingsSectionRoute = 'exports' | null;

export interface RouteState {
  activeTab: ActiveTab | null;
  selectedCustomerId: string | null;
  inventorySubTab: InventorySubTab;
  /** 系統設定裡的「資料匯出」分頁。#/exports 會導到這裡。 */
  settingsSection: SettingsSectionRoute;
  /** 報表分頁。#/reports、#/reports/monthly、#/reports/points、#/reports/points/monthly。 */
  reportsSubTab: ReportsSubTab;
}

/**
 * 根據 activeTab、selectedCustomerId 與 inventorySubTab 產生標準 URL Hash
 */
export function getHashFromState(
  activeTab: ActiveTab | null,
  selectedCustomerId?: string | null,
  inventorySubTab: InventorySubTab = 'products',
  settingsSection: SettingsSectionRoute = null,
  reportsSubTab: ReportsSubTab = 'daily'
): string {
  if (!activeTab) {
    return '#/';
  }
  if (activeTab === 'inventory') {
    return inventorySubTab === 'logs' ? '#/inventory/logs' : '#/inventory';
  }
  if (activeTab === 'customers') {
    if (selectedCustomerId) {
      return `#/customers/${encodeURIComponent(selectedCustomerId)}`;
    }
    return '#/customers';
  }
  if (activeTab === 'settings' && settingsSection === 'exports') {
    return '#/settings/exports';
  }
  if (activeTab === 'reports') {
    if (reportsSubTab === 'monthly') return '#/reports/monthly';
    if (reportsSubTab === 'points-monthly') return '#/reports/points/monthly';
    if (reportsSubTab === 'points') return '#/reports/points';
    return '#/reports';
  }
  return `#/${activeTab}`;
}

/**
 * 解析 URL Hash 並傳回對應的 activeTab、selectedCustomerId 與 inventorySubTab
 * 支援絕對與相對 Hash 路徑（如 #/checkout, #checkout, #/inventory/logs）
 */
export function getStateFromHash(hash: string): RouteState {
  const raw = hash.replace(/^#\/?(\.\/)?/, '').trim();
  if (!raw || raw === '/' || raw === '.') {
    return { activeTab: null, selectedCustomerId: null, inventorySubTab: 'products', settingsSection: null, reportsSubTab: 'daily' };
  }

  // 例如 checkout 或 checkout?xxx
  if (raw.startsWith('checkout')) {
    return { activeTab: 'checkout', selectedCustomerId: null, inventorySubTab: 'products', settingsSection: null, reportsSubTab: 'daily' };
  }

  // 例如 inventory 或 inventory/logs
  if (raw.startsWith('inventory')) {
    const pathPart = raw.split('?')[0];
    const isLogs = pathPart === 'inventory/logs' || pathPart.startsWith('inventory/logs/');
    return {
      activeTab: 'inventory',
      selectedCustomerId: null,
      inventorySubTab: isLogs ? 'logs' : 'products',
      settingsSection: null,
      reportsSubTab: 'daily',
    };
  }

  // 例如 customers 或 customers/c1 或 customers?id=c1
  if (raw.startsWith('customers')) {
    let customerId: string | null = null;
    const parts = raw.split('/');
    if (parts.length > 1 && parts[1]) {
      customerId = decodeURIComponent(parts[1].split('?')[0]);
    } else if (raw.includes('?')) {
      const queryString = raw.split('?')[1];
      const params = new URLSearchParams(queryString);
      customerId = params.get('id');
    }
    return {
      activeTab: 'customers',
      selectedCustomerId: customerId || null,
      inventorySubTab: 'products',
      settingsSection: null,
      reportsSubTab: 'daily',
    };
  }

  const pathPart = raw.split('?')[0];
  // #/exports 與 #/settings/exports 都開系統設定的資料匯出分頁。
  if (pathPart === 'exports' || pathPart === 'settings/exports') {
    return { activeTab: 'settings', selectedCustomerId: null, inventorySubTab: 'products', settingsSection: 'exports', reportsSubTab: 'daily' };
  }

  if (pathPart.startsWith('settings')) {
    return { activeTab: 'settings', selectedCustomerId: null, inventorySubTab: 'products', settingsSection: null, reportsSubTab: 'daily' };
  }

  if (pathPart.startsWith('reports')) {
    const isPointsMonthly = pathPart === 'reports/points/monthly' || pathPart.startsWith('reports/points/monthly/');
    const isPoints = pathPart === 'reports/points' || pathPart.startsWith('reports/points/');
    const isMonthly = pathPart === 'reports/monthly' || pathPart.startsWith('reports/monthly/');
    return {
      activeTab: 'reports',
      selectedCustomerId: null,
      inventorySubTab: 'products',
      settingsSection: null,
      reportsSubTab: isPointsMonthly ? 'points-monthly' : isPoints ? 'points' : isMonthly ? 'monthly' : 'daily',
    };
  }

  return { activeTab: null, selectedCustomerId: null, inventorySubTab: 'products', settingsSection: null, reportsSubTab: 'daily' };
}


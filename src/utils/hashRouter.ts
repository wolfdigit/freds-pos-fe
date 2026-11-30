import type { ActiveTab, InventorySubTab } from '@/store/uiStore';

export interface RouteState {
  activeTab: ActiveTab | null;
  selectedCustomerId: string | null;
  inventorySubTab: InventorySubTab;
}

/**
 * 根據 activeTab、selectedCustomerId 與 inventorySubTab 產生標準 URL Hash
 */
export function getHashFromState(
  activeTab: ActiveTab | null,
  selectedCustomerId?: string | null,
  inventorySubTab: InventorySubTab = 'products'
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
  return `#/${activeTab}`;
}

/**
 * 解析 URL Hash 並傳回對應的 activeTab、selectedCustomerId 與 inventorySubTab
 * 支援絕對與相對 Hash 路徑（如 #/checkout, #checkout, #/inventory/logs）
 */
export function getStateFromHash(hash: string): RouteState {
  const raw = hash.replace(/^#\/?(\.\/)?/, '').trim();
  if (!raw || raw === '/' || raw === '.') {
    return { activeTab: null, selectedCustomerId: null, inventorySubTab: 'products' };
  }

  // 例如 checkout 或 checkout?xxx
  if (raw.startsWith('checkout')) {
    return { activeTab: 'checkout', selectedCustomerId: null, inventorySubTab: 'products' };
  }

  // 例如 inventory 或 inventory/logs
  if (raw.startsWith('inventory')) {
    const pathPart = raw.split('?')[0];
    const isLogs = pathPart === 'inventory/logs' || pathPart.startsWith('inventory/logs/');
    return { activeTab: 'inventory', selectedCustomerId: null, inventorySubTab: isLogs ? 'logs' : 'products' };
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
    return { activeTab: 'customers', selectedCustomerId: customerId || null, inventorySubTab: 'products' };
  }

  // 例如 settings
  if (raw.startsWith('settings')) {
    return { activeTab: 'settings', selectedCustomerId: null, inventorySubTab: 'products' };
  }

  // 例如 reports
  if (raw.startsWith('reports')) {
    return { activeTab: 'reports', selectedCustomerId: null, inventorySubTab: 'products' };
  }

  return { activeTab: null, selectedCustomerId: null, inventorySubTab: 'products' };
}


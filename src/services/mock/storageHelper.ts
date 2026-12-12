import { PREORDER_LOCATION_ID } from '@/types/inventory';
import { BusinessError } from '@/utils/errors';
import {
  INITIAL_PRODUCTS,
  INITIAL_CUSTOMERS,
  INITIAL_ORDERS,
  INITIAL_STORES,
} from './mockDataSeed';
import { buildReportDemoOrders } from './reportDemoOrders';
import { buildInventoryDemoRecords } from './inventoryDemoMovements';
import type { Product } from '@/types/product';
import type { Customer } from '@/types/customer';
import type { CheckoutOrder } from '@/types/checkout';
import type { StoreDto } from '@/types/system';
import {
  LOCATIONS_STORAGE_KEY,
  MOVEMENTS_STORAGE_KEY,
  RECEIPTS_STORAGE_KEY,
  defaultLocationRows,
  normalizeSeedProduct,
} from './inventoryCatalog';
import { STORE_PRODUCTS_STORAGE_KEY } from './storeProductCatalog';

export const STORAGE_KEYS = {
  PRODUCTS: 'FREDS_POS_PRODUCTS',
  CUSTOMERS: 'FREDS_POS_CUSTOMERS',
  ORDERS: 'FREDS_POS_ORDERS',
  STORES: 'FREDS_POS_STORES',
  STOCK_LOGS: 'FREDS_POS_STOCK_LOGS',
  INITIALIZED: 'FREDS_POS_INITIALIZED',
  SCHEMA_VERSION: 'FREDS_POS_SCHEMA_VERSION',
} as const;

// 每次修改 seed 資料結構（型別新增/移除欄位）時，遞增此版本號，
// 讓已存在瀏覽器中的舊資料自動失效並重新寫入 seed，避免開發期間手動清 localStorage。
export const CURRENT_SCHEMA_VERSION = '13';

/** 模擬非同步網路延遲，讓 Loading / Skeleton 呈現更真實 */
export function simulateDelay(minMs = 80, maxMs = 180): Promise<void> {
  const ms = Math.floor(Math.random() * (maxMs - minMs + 1)) + minMs;
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** mock 明細分頁的固定延遲，讓「載入中…」與進度文字看得清楚。測試環境不加，以免拖慢 Vitest。 */
export const MOCK_ORDER_PAGE_DELAY_MS = 400;

export function simulateOrderPageDelay(): Promise<void> {
  if (import.meta.env.MODE === 'test' || import.meta.env.VITEST) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, MOCK_ORDER_PAGE_DELAY_MS));
}

function storedSchemaVersion(): string | null {
  const raw = localStorage.getItem(STORAGE_KEYS.SCHEMA_VERSION);
  if (raw == null) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (typeof parsed === 'string' || typeof parsed === 'number') return String(parsed);
  } catch {
    // 舊資料可能是未加引號的純文字
  }
  return raw;
}

function readRaw<T>(key: string): T | null {
  const raw = localStorage.getItem(key);
  if (raw === null) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    throw new BusinessError('STORAGE_CORRUPTED', `localStorage 資料損壞: ${key}`);
  }
}

function writeRaw<T>(key: string, value: T): void {
  localStorage.setItem(key, JSON.stringify(value));
}

const DEMO_CASHIER_ACCOUNTS = [
  { id: 'staff-001', email: 'fred@gmail.com', role: 'admin', name: '店長 Fred', note: null },
  { id: 'staff-fay', email: 'fay@example.com', role: 'staff', name: 'Fay', note: '示範收銀員' },
  { id: 'staff-martin', email: 'martin@example.com', role: 'staff', name: 'Martin', note: '示範收銀員' },
];

/** 補上報表篩選看得到的收銀員。已存在的帳號不覆蓋。 */
function seedDemoCashiers(): void {
  const key = 'FREDS_POS_MOCK_OAUTH_ACCOUNTS';
  let existing: Array<{ id?: string }> = [];
  const raw = localStorage.getItem(key);
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as unknown;
      existing = Array.isArray(parsed) ? parsed : [];
    } catch {
      existing = [];
    }
  }
  const ids = new Set(existing.map((account) => account.id));
  const missing = DEMO_CASHIER_ACCOUNTS.filter((account) => !ids.has(account.id));
  if (missing.length === 0) return;
  localStorage.setItem(key, JSON.stringify([...existing, ...missing]));
}

/** 寫入預設示範資料種子（首次啟動或 resetDemoData 時呼叫） */
function seedAll(): void {
  const locations = defaultLocationRows();
  writeRaw(
    STORAGE_KEYS.PRODUCTS,
    INITIAL_PRODUCTS.map((product) => normalizeSeedProduct(product, locations))
  );
  writeRaw(STORAGE_KEYS.CUSTOMERS, INITIAL_CUSTOMERS);
  writeRaw(STORAGE_KEYS.ORDERS, [...INITIAL_ORDERS, ...buildReportDemoOrders()]);
  writeRaw(STORAGE_KEYS.STORES, INITIAL_STORES);
  writeRaw(LOCATIONS_STORAGE_KEY, locations);
  const inventoryDemo = buildInventoryDemoRecords();
  writeRaw(RECEIPTS_STORAGE_KEY, inventoryDemo.receipts);
  writeRaw(MOVEMENTS_STORAGE_KEY, inventoryDemo.movements);
  localStorage.removeItem(STORAGE_KEYS.STOCK_LOGS);
  localStorage.removeItem(STORE_PRODUCTS_STORAGE_KEY);
  seedDemoCashiers();
  writeRaw(STORAGE_KEYS.INITIALIZED, true);
  writeRaw(STORAGE_KEYS.SCHEMA_VERSION, CURRENT_SCHEMA_VERSION);
}

/** 確保 localStorage 已初始化，且 schema 版本一致；否則自動還原 seed */
export function ensureInitialized(): void {
  const initialized = localStorage.getItem(STORAGE_KEYS.INITIALIZED);
  const version = storedSchemaVersion();

  if (!initialized || version !== CURRENT_SCHEMA_VERSION) {
    seedAll();
    return;
  }

  try {
    readRaw(STORAGE_KEYS.PRODUCTS);
    readRaw(STORAGE_KEYS.CUSTOMERS);
    readRaw(STORAGE_KEYS.ORDERS);
    readRaw(STORAGE_KEYS.STORES);
  } catch {
    seedAll();
  }
}

/** 全域重置示範資料（提供 UI 上的「重置示範資料」按鈕使用） */
export function resetDemoData(): void {
  seedAll();
  try {
    localStorage.removeItem('FREDS_POS_SESSION');
  } catch {
    // ignore
  }
}

export function getProducts(): Product[] {
  const raw = readRaw<Parameters<typeof normalizeSeedProduct>[0][]>(STORAGE_KEYS.PRODUCTS) ?? [];
  return raw.map((product) => normalizeSeedProduct(product));
}
export function setProducts(products: Product[]): void {
  writeRaw(STORAGE_KEYS.PRODUCTS, products);
}

export function getCustomers(): Customer[] {
  return readRaw<Customer[]>(STORAGE_KEYS.CUSTOMERS) ?? [];
}
export function setCustomers(customers: Customer[]): void {
  writeRaw(STORAGE_KEYS.CUSTOMERS, customers);
}

export function getOrders(): CheckoutOrder[] {
  return readRaw<CheckoutOrder[]>(STORAGE_KEYS.ORDERS) ?? [];
}
export function setOrders(orders: CheckoutOrder[]): void {
  writeRaw(STORAGE_KEYS.ORDERS, orders);
}

export function getStoredStores(): StoreDto[] {
  const stores = readRaw<StoreDto[]>(STORAGE_KEYS.STORES) ?? INITIAL_STORES;
  // 舊的 mock 資料沒有預購保留綁定時，跟後端 migration 一樣補成系統地點「預購保留」。
  return stores.map((store) =>
    store.preorderInventoryLocationId
      ? store
      : { ...store, preorderInventoryLocationId: PREORDER_LOCATION_ID, preorderInventoryLocationName: '預購保留' }
  );
}
export function setStoredStores(stores: StoreDto[]): void {
  writeRaw(STORAGE_KEYS.STORES, stores);
}

export function getStockLogs(): any[] {
  return readRaw<any[]>(STORAGE_KEYS.STOCK_LOGS) ?? [];
}
export function addStockLog(log: any): void {
  const current = getStockLogs();
  writeRaw(STORAGE_KEYS.STOCK_LOGS, [log, ...current]);
}

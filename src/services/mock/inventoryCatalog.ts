import type { LocationInventory, Product } from '@/types/product';
import {
  DEFAULT_INVENTORY_LOCATIONS,
  LEGACY_LOCATION_IDS,
  type InventoryLocationDto,
} from '@/types/inventory';
import type { StoreDto } from '@/types/system';

export const LOCATIONS_STORAGE_KEY = 'FREDS_POS_LOCATIONS';
export const RECEIPTS_STORAGE_KEY = 'FREDS_POS_INVENTORY_RECEIPTS';
export const MOVEMENTS_STORAGE_KEY = 'FREDS_POS_INVENTORY_MOVEMENTS';

export interface LegacySeedProduct {
  id: string;
  sku: string;
  normalizedSku?: string;
  barcode?: string;
  brand?: string;
  name?: string;
  scale?: string;
  spec?: string;
  imageUrl?: string;
  listPrice?: number;
  note?: string;
  status?: string;
  deleted?: boolean;
  stocks?: Array<{ location: string; locationName?: string; quantity?: number }>;
  inventories?: Array<{ location: string; locationName?: string; quantity?: number }>;
  totalStock?: number;
  totalInventory?: number;
  createdAt?: string;
  createdBy?: string;
  updatedAt?: string;
  updatedBy?: string;
  [key: string]: unknown;
}

export function defaultLocationRows(): InventoryLocationDto[] {
  return DEFAULT_INVENTORY_LOCATIONS.map((location) => ({
    id: location.id,
    name: location.name,
    icon: location.icon,
    isDefault: location.isDefault,
    displayOrder: location.displayOrder,
    systemRole: 'systemRole' in location ? location.systemRole : null,
    storeNames: [],
    returnedStoreNames: [],
    preorderStoreNames: [],
  }));
}

/**
 * 跟後端 ensure_locations 一樣補齊三個系統地點：先認同 id（公司總倉、退貨品、預購保留），
 * 都沒有才用預設名稱新增。舊的 mock localStorage 沒有預購保留時會在這裡補上。
 */
export function withSystemLocations(rows: InventoryLocationDto[]): InventoryLocationDto[] {
  const next = rows.map((row) => ({ ...row }));
  for (const preset of DEFAULT_INVENTORY_LOCATIONS) {
    const role = 'systemRole' in preset ? preset.systemRole : undefined;
    if (!role || next.some((row) => row.systemRole === role)) continue;
    const existing = next.find((row) => row.id === preset.id && !row.systemRole);
    if (existing) {
      existing.systemRole = role;
      continue;
    }
    next.push({
      id: preset.id,
      name: next.some((row) => row.name === preset.name) ? `${preset.name}（系統）` : preset.name,
      icon: preset.icon,
      isDefault: false,
      displayOrder: preset.displayOrder,
      systemRole: role,
      storeNames: [],
      returnedStoreNames: [],
      preorderStoreNames: [],
    });
  }
  return next;
}

import { resolveLocationDisplayName } from '@/utils/locationName';

export function resolveLocationId(raw: string): string {
  return LEGACY_LOCATION_IDS[raw] ?? raw;
}

export function locationNameFor(locationId: string, locations: Array<{ id: string; name: string }>): string {
  return resolveLocationDisplayName(locationId, locations);
}

function mapInventoryRow(
  row: { location: string; locationName?: string; quantity?: number },
  locations: Array<{ id: string; name: string }>
): LocationInventory {
  const location = resolveLocationId(row.location);
  return {
    location,
    locationName: resolveLocationDisplayName(location, locations, row.locationName),
    quantity: row.quantity ?? 0,
  };
}

export function normalizeSeedProduct(raw: LegacySeedProduct, locations = defaultLocationRows()): Product {
  const source = raw.inventories ?? raw.stocks ?? [];
  const inventories = source.map((row) => mapInventoryRow(row, locations));
  const totalInventory = inventories.reduce((sum, row) => sum + row.quantity, 0);
  return {
    id: raw.id,
    sku: raw.sku,
    normalizedSku: raw.normalizedSku ?? raw.sku.replace(/-/g, ''),
    barcode: raw.barcode ?? '',
    brand: raw.brand ?? '',
    name: raw.name ?? '',
    scale: raw.scale,
    spec: raw.spec,
    imageUrl: raw.imageUrl,
    listPrice: raw.listPrice ?? 0,
    inventories,
    totalInventory,
    loginStoreQuantity: null,
    loginStoreReturnedQuantity: null,
    note: raw.note,
    // 刪除狀態要保留，否則已刪除的 mock 商品讀回來會變成未刪除。
    ...(raw.status !== undefined ? { status: raw.status } : {}),
    ...(raw.deleted !== undefined ? { deleted: raw.deleted } : {}),
    createdAt: raw.createdAt,
    createdBy: raw.createdBy,
    updatedAt: raw.updatedAt,
    updatedBy: raw.updatedBy,
  };
}

export function quantityAt(product: Pick<Product, 'inventories'>, locationId: string): number {
  const id = resolveLocationId(locationId);
  return product.inventories.find((row) => row.location === id)?.quantity ?? 0;
}

export function withStoreQuantities(product: Product, store: StoreDto | null): Product {
  const totalInventory = product.inventories.reduce((sum, row) => sum + row.quantity, 0);
  return {
    ...product,
    totalInventory,
    loginStoreQuantity: store ? quantityAt(product, store.inventoryLocationId) : null,
    loginStoreReturnedQuantity: store ? quantityAt(product, store.returnedInventoryLocationId) : null,
    loginStorePreorderQuantity:
      store && store.preorderInventoryLocationId ? quantityAt(product, store.preorderInventoryLocationId) : null,
  };
}

export function readPersistedStoreName(): string {
  try {
    const raw = localStorage.getItem('FREDS_POS_SESSION');
    if (!raw) return '';
    const parsed = JSON.parse(raw) as { state?: { storeName?: unknown } };
    return typeof parsed?.state?.storeName === 'string' ? parsed.state.storeName : '';
  } catch {
    return '';
  }
}

export function loginStoreFrom(stores: StoreDto[], storeName: string): StoreDto | null {
  const name = storeName.trim();
  if (!name || stores.length === 0) return null;
  return stores.find((store) => store.name === name) ?? stores[0];
}

export function presentProduct(product: Product, stores: StoreDto[], storeName: string): Product {
  return withStoreQuantities(product, loginStoreFrom(stores, storeName));
}

export function setQuantity(
  product: Product,
  locationId: string,
  quantity: number,
  locations: Array<{ id: string; name: string }>
): Product {
  const id = resolveLocationId(locationId);
  const name = locationNameFor(id, locations);
  const inventories = product.inventories.map((row) => ({ ...row }));
  const existing = inventories.find((row) => row.location === id);
  if (existing) {
    existing.quantity = quantity;
    existing.locationName = name;
  } else {
    inventories.push({ location: id, locationName: name, quantity });
  }
  return {
    ...product,
    inventories,
    totalInventory: inventories.reduce((sum, row) => sum + row.quantity, 0),
  };
}

export function addQuantity(
  product: Product,
  locationId: string,
  delta: number,
  locations: Array<{ id: string; name: string }>
): Product {
  return setQuantity(product, locationId, quantityAt(product, locationId) + delta, locations);
}

export function attachStoreBindings(
  locations: InventoryLocationDto[],
  stores: StoreDto[]
): InventoryLocationDto[] {
  return locations
    .map((location) => ({
      ...location,
      storeNames: stores.filter((store) => store.inventoryLocationId === location.id).map((store) => store.name),
      returnedStoreNames: stores
        .filter((store) => store.returnedInventoryLocationId === location.id)
        .map((store) => store.name),
      preorderStoreNames: stores
        .filter((store) => store.preorderInventoryLocationId === location.id)
        .map((store) => store.name),
    }))
    .sort((a, b) => (a.displayOrder ?? 999) - (b.displayOrder ?? 999) || a.id.localeCompare(b.id));
}

export function renameInventoryCopies(products: Product[], locationId: string, name: string): Product[] {
  return products.map((product) => ({
    ...product,
    inventories: product.inventories.map((row) =>
      row.location === locationId ? { ...row, locationName: name } : row
    ),
  }));
}

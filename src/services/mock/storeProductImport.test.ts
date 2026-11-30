import { beforeEach, describe, expect, it } from 'vitest';
import type { Product } from '@/types/product';
import type { StoreProductImportRow } from '@/types/storeProductImport';
import { useSessionStore } from '@/store/sessionStore';
import { MockProductService } from './mockProductService';
import { MockSystemService } from './mockSystemService';
import { getProducts, getStoredStores, setOrders, setProducts, setStoredStores } from './storageHelper';
import { defaultLocationRows, LOCATIONS_STORAGE_KEY, MOVEMENTS_STORAGE_KEY } from './inventoryCatalog';
import { listedProductIds } from './storeProductCatalog';

const NORMAL = 'e1a10001-0000-4000-8000-000000000001';
const RETURNED = 'e1a10005-0000-4000-8000-000000000005';
const TAINAN = '台南門市';

function product(sku: string, extra: Partial<Product> = {}): Product {
  return {
    id: `prod-${sku}`,
    sku,
    normalizedSku: sku.replace(/[^A-Z0-9]/gi, '').toUpperCase(),
    barcode: `BAR-${sku}`,
    brand: 'Mini GT',
    name: `舊-${sku}`,
    listPrice: 100,
    inventories: [{ location: NORMAL, locationName: '門市現貨', quantity: 4 }],
    totalInventory: 4,
    loginStoreQuantity: 4,
    loginStoreReturnedQuantity: 0,
    ...extra,
  };
}

const row = (n: number, sku: string | null, extra: Partial<StoreProductImportRow> = {}): StoreProductImportRow => ({
  rowNumber: n,
  sku,
  name: `車 ${sku}`,
  listPrice: 560,
  barcode: `BC-${sku}`,
  brand: 'MINI GT',
  isInventory: 1,
  quantity: 1,
  ...extra,
});

describe('mock store product import', () => {
  const system = new MockSystemService();
  const products = new MockProductService();

  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem(LOCATIONS_STORAGE_KEY, JSON.stringify(defaultLocationRows()));
    setStoredStores([
      {
        name: TAINAN,
        inventoryLocationId: NORMAL,
        inventoryLocationName: '門市現貨',
        returnedInventoryLocationId: RETURNED,
        returnedInventoryLocationName: '退貨品',
        preorderInventoryLocationId: NORMAL,
        preorderInventoryLocationName: '門市現貨',
      },
    ]);
    setProducts([product('MGT00858-R'), product('GONE-1', { status: 'deleted', deleted: true })]);
    setOrders([]);
    useSessionStore.setState({ storeName: TAINAN, userRole: 'staff', cashierName: '店員乙' });
  });

  it('previews without writing and reports brand suggestions', async () => {
    const res = await system.importStoreProducts(TAINAN, {
      dryRun: true,
      rows: [row(2, 'MGT00858-R', { quantity: 3, name: '新名' }), row(3, 'NEW-1')],
    });
    expect(res.committed).toBe(false);
    expect(res.rows[0]).toMatchObject({ action: 'unchanged', diffs: ['name', 'listPrice', 'brand', 'barcode'], oldQty: 4, newQty: 7 });
    expect(res.rows[1]).toMatchObject({ action: 'create', oldQty: 0, newQty: 1 });
    expect(res.brands).toEqual([{ brand: 'MINI GT', exists: false, suggestions: ['Mini GT'] }]);
    expect(res.productScopeBefore).toBe('all');
    expect(getProducts()).toHaveLength(2);
  });

  it('blocks the whole import when any row has an error', async () => {
    const res = await system.importStoreProducts(TAINAN, {
      dryRun: false,
      rows: [
        row(2, 'OK-1'),
        row(3, 'DUP'),
        row(4, 'DUP'),
        row(5, 'GONE-1'),
        row(6, 'NEG', { quantity: -1 }),
        row(7, 'FRAC', { quantity: 1.5 }),
        row(8, 'MISS', { parseErrors: ['查無商品資料（商品名稱為 X）'] }),
        row(9, null),
      ],
    });
    expect(res.committed).toBe(false);
    expect(res.summary.errorRows).toBe(7);
    expect(res.rows[4].errors).toEqual(['庫存量不可為負數']);
    expect(getProducts()).toHaveLength(2);
    expect(localStorage.getItem(MOVEMENTS_STORAGE_KEY)).toBeNull();
  });

  it('commits products, list, scope and one import log document', async () => {
    const res = await system.importStoreProducts(TAINAN, {
      dryRun: false,
      fileName: '商品資料-台南.xlsx',
      rows: [
        row(2, 'MGT00858-R', { quantity: 3 }),
        row(3, 'NEW-1', { quantity: null }),
        row(4, 'KH-1', { isInventory: 0, quantity: 5 }),
        { rowNumber: 5, sku: null, name: null, listPrice: null, barcode: null, brand: 'MGT OM', isInventory: 1, quantity: null },
      ],
    });
    expect(res.committed).toBe(true);
    expect(res.rows[3].action).toBe('skip');
    expect(res.summary).toMatchObject({ created: 2, unchanged: 1, skipped: 1, listAdded: 3, stockRows: 1, totalQuantity: 3 });
    expect(getStoredStores()[0].productScope).toBe('list');
    expect(listedProductIds(TAINAN).size).toBe(3);
    const existing = getProducts().find((p) => p.sku === 'MGT00858-R')!;
    expect(existing.name).toBe('舊-MGT00858-R');
    expect(existing.inventories.find((i) => i.location === NORMAL)?.quantity).toBe(7);

    const logs = await products.searchInventoryLogs({ category: 'import' });
    expect(logs.items).toHaveLength(1);
    expect(logs.items[0]).toMatchObject({
      id: res.logId,
      category: 'import',
      sourceType: 'import',
      note: '匯入商品清單：商品資料-台南.xlsx',
      totalQtyChange: 3,
    });
    expect((await products.searchInventoryLogs({ category: 'receipt' })).items).toEqual([]);
    expect((await products.searchInventoryLogs({ keyword: res.logId! })).items).toHaveLength(1);
  });

  it('overwrites existing products when asked', async () => {
    await system.importStoreProducts(TAINAN, {
      dryRun: false,
      overwriteExisting: true,
      rows: [row(2, 'MGT00858-R', { name: '新名', quantity: 0 })],
    });
    expect(getProducts().find((p) => p.sku === 'MGT00858-R')).toMatchObject({ name: '新名', listPrice: 560, brand: 'MINI GT' });
  });

  it('rejects an unknown store', async () => {
    await expect(system.importStoreProducts('不存在', { dryRun: true, rows: [row(2, 'A')] })).rejects.toMatchObject({
      code: 'STORE_NOT_FOUND',
    });
  });
});

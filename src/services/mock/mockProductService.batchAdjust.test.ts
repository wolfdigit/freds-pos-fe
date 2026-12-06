import { beforeEach, describe, expect, it } from 'vitest';
import type { Product } from '@/types/product';
import { MockProductService } from './mockProductService';
import { getProducts, setProducts } from './storageHelper';
import { defaultLocationRows, LOCATIONS_STORAGE_KEY } from './inventoryCatalog';

const NORMAL = 'e1a10001-0000-4000-8000-000000000001';
const RETURNED = 'e1a10005-0000-4000-8000-000000000005';

function product(): Product {
  return {
    id: 'prod-1', sku: 'SKU-1', normalizedSku: 'SKU1', barcode: '1', brand: 'B', name: '模型', listPrice: 100,
    inventories: [
      { location: NORMAL, locationName: '門市現貨', quantity: 5 },
      { location: RETURNED, locationName: '退貨品', quantity: 0 },
    ],
    totalInventory: 5, loginStoreQuantity: 5, loginStoreReturnedQuantity: 0,
  };
}

const transfer = {
  productId: 'prod-1', sku: 'SKU-1', name: '模型', brand: 'B', summaryText: '調撥 2 台',
  changes: [
    { location: NORMAL, locationName: '門市現貨', oldQty: 5, newQty: 3, diff: -2 },
    { location: RETURNED, locationName: '退貨品', oldQty: 0, newQty: 2, diff: 2 },
  ],
};

describe('mock batchAdjustStock 異動原因選填', () => {
  beforeEach(async () => {
    localStorage.clear();
    localStorage.setItem(LOCATIONS_STORAGE_KEY, JSON.stringify(defaultLocationRows()));
    // 第一次碰到 session store 會寫入示範異動。這組測試只看自己剛調整的那一筆。
    await import('@/store/sessionStore');
    localStorage.removeItem('FREDS_POS_INVENTORY_MOVEMENTS');
    setProducts([product()]);
  });

  it('accepts a transfer without a reason', async () => {
    const service = new MockProductService();
    await expect(service.batchAdjustStock({ adjustments: [transfer] })).resolves.toBe(true);
    const rows = getProducts()[0].inventories;
    expect(rows.find((r) => r.location === NORMAL)?.quantity).toBe(3);
    expect(rows.find((r) => r.location === RETURNED)?.quantity).toBe(2);
    const logs = await service.searchInventoryLogs({ category: 'adjustment' });
    expect(logs.items[0].note).toBeNull();
  });

  it('treats a blank reason as none and trims a filled one', async () => {
    const service = new MockProductService();
    await service.batchAdjustStock({ adjustments: [transfer], note: '   ' });
    let logs = await service.searchInventoryLogs({ category: 'adjustment' });
    expect(logs.items.some((log) => !log.note)).toBe(true);
    await service.batchAdjustStock({ adjustments: [transfer], note: '  補貨  ' });
    logs = await service.searchInventoryLogs({ category: 'adjustment' });
    expect(logs.items.some((log) => log.note === '補貨')).toBe(true);
  });
});

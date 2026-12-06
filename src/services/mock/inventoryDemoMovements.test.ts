import { beforeEach, describe, expect, it } from 'vitest';
import { ensureInitialized } from './storageHelper';
import { MockProductService } from './mockProductService';
import { taipeiToday, shiftYmd } from '@/utils/date';

describe('mock inventory movement seed', () => {
  beforeEach(() => {
    localStorage.clear();
    ensureInitialized();
  });

  it('fills every log filter with several pages of documents', async () => {
    const products = new MockProductService();
    const today = taipeiToday();
    const all = await products.searchInventoryLogs({ category: 'all', includeCheckout: false, page: 1, pageSize: 20 });
    expect(all.total).toBeGreaterThan(20);
    expect(all.items).toHaveLength(20);

    for (const category of ['receipt', 'adjustment', 'checkout', 'import'] as const) {
      const page = await products.searchInventoryLogs({ category, page: 1, pageSize: 20 });
      expect(page.total).toBeGreaterThan(0);
    }

    const chike = await products.searchInventoryLogs({ storeName: '奇可門市', category: 'all', includeCheckout: true, page: 1, pageSize: 50 });
    const online = await products.searchInventoryLogs({ storeName: '線上網購', category: 'receipt', keyword: '線上網購', page: 1, pageSize: 20 });
    expect(chike.total).toBeGreaterThan(0);
    expect(online.total).toBeGreaterThan(0);
    expect(online.items.every((row) => (row.note ?? '').includes('線上網購') || (row.supplier ?? '').includes('線上'))).toBe(true);

    const shelf = await products.searchInventoryLogs({
      locationId: 'e1a10001-0000-4000-8000-000000000001',
      category: 'receipt',
      page: 1,
      pageSize: 20,
    });
    const warehouseOnly = await products.searchInventoryLogs({
      category: 'adjustment',
      keyword: '倉庫間調撥',
      page: 1,
      pageSize: 20,
    });
    expect(shelf.total).toBeGreaterThan(0);
    expect(warehouseOnly.total).toBeGreaterThan(0);
    expect(
      warehouseOnly.items.every((row) => row.items.every((item) => item.changes.every((change) => change.location !== 'e1a10001-0000-4000-8000-000000000001')))
    ).toBe(true);

    const sku = await products.searchInventoryLogs({ keyword: '18-56801CL16', page: 1, pageSize: 20 });
    expect(sku.total).toBeGreaterThan(0);

    const todayPage = await products.searchInventoryLogs({
      startBusinessDate: today,
      endBusinessDate: today,
      category: 'all',
      includeCheckout: true,
      page: 1,
      pageSize: 50,
    });
    const week = await products.searchInventoryLogs({
      startBusinessDate: shiftYmd(today, -6),
      endBusinessDate: today,
      category: 'all',
      includeCheckout: true,
      page: 1,
      pageSize: 50,
    });
    const older = await products.searchInventoryLogs({
      endBusinessDate: shiftYmd(today, -31),
      category: 'all',
      includeCheckout: true,
      page: 1,
      pageSize: 50,
    });
    expect(todayPage.total).toBeGreaterThan(0);
    expect(week.total).toBeGreaterThan(todayPage.total);
    expect(older.total).toBeGreaterThan(0);
  });
});

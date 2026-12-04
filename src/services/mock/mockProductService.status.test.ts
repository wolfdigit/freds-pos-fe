import { beforeEach, describe, expect, it } from 'vitest';
import type { Product } from '@/types/product';
import { MockProductService } from './mockProductService';
import { setProducts } from './storageHelper';

function product(id: string, extra: Partial<Product> = {}): Product {
  return {
    id, sku: id, normalizedSku: id, barcode: '4711', brand: 'B', name: `模型-${id}`, listPrice: 100,
    inventories: [], totalInventory: 0, loginStoreQuantity: 0, loginStoreReturnedQuantity: 0, ...extra,
  };
}

describe('mock product status filter and delist round trip', () => {
  beforeEach(async () => {
    // 第一次呼叫服務時會載入 '@/services'，它啟動時會重寫示範資料；先載入，才不會蓋掉下面寫入的商品。
    await import('@/services');
    localStorage.clear();
    setProducts([product('A'), product('B', { status: 'deleted', deleted: true })]);
  });

  const skus = async (status?: 'active' | 'deleted' | 'all') =>
    (await new MockProductService().searchProductPage({ status, page: 1, pageSize: 50 })).items.map((p) => p.sku);

  it('lists listed products by default, delisted or all on request, and hides delisted ones from barcode lookups', async () => {
    expect(await skus()).toEqual(['A']);
    expect(await skus('deleted')).toEqual(['B']);
    expect(await skus('all')).toEqual(['A', 'B']);
    expect((await new MockProductService().getProductsByBarcode('4711')).map((p) => p.sku)).toEqual(['A']);
  });

  it('delists and relists with updateProduct and keeps status and deleted in sync', async () => {
    const service = new MockProductService();
    const gone = await service.updateProduct('A', { status: 'deleted' });
    expect(gone).toMatchObject({ status: 'deleted', deleted: true });
    expect(await skus()).toEqual([]);
    const back = await service.updateProduct('A', { status: 'active' });
    expect(back).toMatchObject({ status: 'active', deleted: false });
    expect(await skus()).toEqual(['A']);
  });
});

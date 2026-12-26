import { beforeEach, describe, expect, it } from 'vitest';
import { MockCheckoutService } from './mockCheckoutService';
import { buildReportDemoOrders } from './reportDemoOrders';
import { setOrders, setProducts, setStoredStores } from './storageHelper';

const NOW = new Date('2026-12-07T12:00:00+08:00');
const isPureReturn = (o: { items: { quantity: number }[] }) => !o.items.some((i) => i.quantity > 0);

describe('mock searchOrderPage returnableOnly', () => {
  beforeEach(() => {
    localStorage.clear();
    setStoredStores([
      { name: '奇可門市', isDefault: true } as never,
      { name: '線上網購', isDefault: false } as never,
    ]);
    setProducts([]);
    setOrders(buildReportDemoOrders(NOW));
  });

  it('excludes pure return orders and keeps sales and exchanges', async () => {
    const service = new MockCheckoutService();
    const all = await service.searchOrderPage({ page: 1, pageSize: 5000 });
    const lookup = await service.searchOrderPage({ returnableOnly: true, page: 1, pageSize: 5000 });
    const pureReturns = all.items.filter(isPureReturn).length;
    expect(all.total).toBeGreaterThan(0);
    expect(pureReturns).toBeGreaterThan(0);
    expect(lookup.items.every((o) => !isPureReturn(o))).toBe(true);
    expect(lookup.total).toBe(all.total - pureReturns);
    expect(lookup.items.map((o) => o.id)).toEqual(all.items.filter((o) => !isPureReturn(o)).map((o) => o.id));
    // 換貨單（同時有正、負數量列）仍可作為原單。
    const exchanges = all.items.filter((o) => !isPureReturn(o) && o.items.some((i) => i.quantity < 0));
    for (const exchange of exchanges) expect(lookup.items.some((o) => o.id === exchange.id)).toBe(true);
  });
});

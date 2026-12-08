import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HttpCheckoutService } from './httpCheckoutService';

describe('HttpCheckoutService 跨期退款查詢參數', () => {
  const calls: { url: URL; body?: string }[] = [];

  beforeEach(() => {
    calls.length = 0;
    localStorage.clear();
    window.__APP_CONFIG__ = { USE_MOCK: false, API_BASE_URL: 'http://pos.test/api/v1', GOOGLE_CLIENT_ID: 'test-client' };
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        calls.push({ url: new URL(String(input)), body: typeof init?.body === 'string' ? init.body : undefined });
        const isOrder = init?.method === 'POST';
        return new Response(JSON.stringify(isOrder ? { order: { id: 'x' } } : { items: [], page: 1, pageSize: 50, total: 0 }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('送出 processedDate／processedMonth 與 crossPeriod=true', async () => {
    const service = new HttpCheckoutService();
    await service.searchOrderPage({ processedDate: '2026-12-07', crossPeriod: true, storeName: '奇可門市', page: 1, pageSize: 50 });
    await service.searchOrderPage({ processedMonth: '2026-12', crossPeriod: true, page: 2, pageSize: 50 });
    expect(calls[0].url.searchParams.get('processedDate')).toBe('2026-12-07');
    expect(calls[0].url.searchParams.get('crossPeriod')).toBe('true');
    expect(calls[0].url.searchParams.get('storeName')).toBe('奇可門市');
    expect(calls[1].url.searchParams.get('processedMonth')).toBe('2026-12');
    expect(calls[1].url.searchParams.get('page')).toBe('2');
  });

  it('crossPeriod 沒開時不送', async () => {
    const service = new HttpCheckoutService();
    await service.searchOrderPage({ businessDate: '2026-12-07', page: 1, pageSize: 50 });
    expect(calls[0].url.searchParams.has('crossPeriod')).toBe(false);
    expect(calls[0].url.searchParams.has('processedDate')).toBe(false);
  });

  it('結帳 payload 帶 businessDate', async () => {
    const service = new HttpCheckoutService();
    await service.createCheckoutOrder({
      items: [{ productId: 'p1', quantity: -1 }],
      shippingFee: 0,
      payments: [{ type: 'cash', name: '現金退款', amount: -100 }],
      businessDate: '2026-11-10',
    });
    expect(JSON.parse(calls[0].body ?? '{}').businessDate).toBe('2026-11-10');
  });
});

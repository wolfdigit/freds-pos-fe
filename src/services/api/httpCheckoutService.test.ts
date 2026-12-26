import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CheckoutOrder } from '@/types/checkout';
import { HttpCheckoutService } from './httpCheckoutService';

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function order(id: string, createdAt: string): CheckoutOrder {
  return {
    id,
    orderNumber: `SO-${id}`,
    cashierId: 'staff-001',
    cashierName: '店長 Fred',
    status: 'completed',
    items: [],
    itemsSubtotal: 0,
    discountAmount: 0,
    shippingFee: 0,
    totalAmount: 0,
    payments: [],
    createdAt,
    updatedAt: createdAt,
  };
}

function page(items: CheckoutOrder[], total: number, pageNumber: number) {
  return { items, page: pageNumber, pageSize: 100, total };
}

describe('HttpCheckoutService.getOrderHistory', () => {
  const calls: string[] = [];

  beforeEach(() => {
    calls.length = 0;
    localStorage.clear();
    window.__APP_CONFIG__ = {
      USE_MOCK: false,
      API_BASE_URL: 'http://pos.test/api/v1',
      GOOGLE_CLIENT_ID: 'test-client',
    };
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function stubPages(handler: (url: URL) => unknown) {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = new URL(String(input));
        calls.push(`${url.pathname}${url.search}`);
        return json(handler(url));
      })
    );
  }

  it('unwraps paged results so callers can sort the concatenated orders', async () => {
    const first = Array.from({ length: 100 }, (_, index) => order(`p1-${index}`, `2026-11-16T08:${String(index).padStart(2, '0')}:00.000Z`));
    const second = Array.from({ length: 100 }, (_, index) => order(`p2-${index}`, `2026-11-15T08:${String(index).padStart(2, '0')}:00.000Z`));
    const third = [order('p3-0', '2026-11-14T01:00:00.000Z')];
    stubPages((url) => {
      const pageNumber = Number(url.searchParams.get('page'));
      expect(url.searchParams.get('pageSize')).toBe('100');
      if (pageNumber === 1) return page(first, 201, 1);
      if (pageNumber === 2) return page(second, 201, 2);
      if (pageNumber === 3) return page(third, 201, 3);
      throw new Error(`unexpected page ${pageNumber}`);
    });

    const results = await new HttpCheckoutService().getOrderHistory({ startDate: '2026-11-14T00:00:00.000Z' });

    expect(calls).toEqual([
      '/api/v1/checkout/orders?startDate=2026-11-14T00%3A00%3A00.000Z&page=1&pageSize=100',
      '/api/v1/checkout/orders?startDate=2026-11-14T00%3A00%3A00.000Z&page=2&pageSize=100',
      '/api/v1/checkout/orders?startDate=2026-11-14T00%3A00%3A00.000Z&page=3&pageSize=100',
    ]);
    expect(results.map((row) => row.id)).toEqual([...first, ...second, ...third].map((row) => row.id));
    expect(() => [...results].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))).not.toThrow();
  });

  it('stops when a later page is empty even if total is still larger', async () => {
    stubPages((url) => {
      const pageNumber = Number(url.searchParams.get('page'));
      if (pageNumber === 1) return page([order('only', '2026-11-16T00:00:00.000Z')], 50, 1);
      return page([], 50, pageNumber);
    });

    const results = await new HttpCheckoutService().getOrderHistory({ customerId: 'member-1' });

    expect(results.map((row) => row.id)).toEqual(['only']);
    expect(calls).toHaveLength(2);
  });

  it('sends product and amount filters, including zero amounts, and keeps them on later pages', async () => {
    stubPages((url) => {
      expect(url.searchParams.get('productKeyword')).toBe('鋼彈');
      expect(url.searchParams.get('minAmount')).toBe('0');
      expect(url.searchParams.get('maxAmount')).toBe('0');
      expect(url.searchParams.get('orderNumber')).toBe('SO-1');
      expect(url.searchParams.get('keyword')).toBe('陳');
      expect(url.searchParams.get('customerId')).toBe('cust-1');
      expect(url.searchParams.get('productId')).toBe('prod-1');
      expect(url.searchParams.get('startDate')).toBe('2026-11-16T00:00:00.000Z');
      expect(url.searchParams.get('endDate')).toBe('2026-11-17T00:00:00.000Z');
      expect(url.searchParams.get('status')).toBeNull();
      expect(url.searchParams.get('pageSize')).toBe('100');
      const pageNumber = Number(url.searchParams.get('page'));
      if (pageNumber === 1) return page([order('a', '2026-11-16T01:00:00.000Z')], 2, 1);
      if (pageNumber === 2) return page([order('b', '2026-11-16T00:00:00.000Z')], 2, 2);
      return page([], 2, pageNumber);
    });

    const results = await new HttpCheckoutService().getOrderHistory({
      productKeyword: '鋼彈',
      minAmount: 0,
      maxAmount: 0,
      orderNumber: 'SO-1',
      keyword: '陳',
      customerId: 'cust-1',
      productId: 'prod-1',
      startDate: '2026-11-16T00:00:00.000Z',
      endDate: '2026-11-17T00:00:00.000Z',
      status: 'all',
    });

    expect(results.map((row) => row.id)).toEqual(['a', 'b']);
    expect(calls).toHaveLength(2);
  });

  it('sends a Taipei businessDate and treats it as a narrowing filter', async () => {
    stubPages((url) => {
      expect(url.searchParams.get('businessDate')).toBe('2026-12-01');
      expect(url.searchParams.get('startDate')).toBeNull();
      expect(url.searchParams.get('storeName')).toBe('奇可門市');
      return page([order('a', '2026-11-30T16:30:00Z')], 1, Number(url.searchParams.get('page')));
    });
    const results = await new HttpCheckoutService().getOrderHistory({ businessDate: '2026-12-01', storeName: '奇可門市' });
    expect(results.map((row) => row.id)).toEqual(['a']);
  });

  it('omits amount filters that were not provided and still pages a customer id string', async () => {
    stubPages((url) => {
      expect(url.searchParams.get('customerId')).toBe('member/1');
      expect(url.searchParams.has('minAmount')).toBe(false);
      expect(url.searchParams.has('maxAmount')).toBe(false);
      expect(url.searchParams.has('productKeyword')).toBe(false);
      expect(url.searchParams.get('status')).toBe('completed');
      return page([], 0, 1);
    });

    const results = await new HttpCheckoutService().getOrderHistory({
      customerId: 'member/1',
      status: 'completed',
    });
    expect(results).toEqual([]);
    expect(calls).toHaveLength(1);

    calls.length = 0;
    stubPages((url) => {
      expect(url.searchParams.get('customerId')).toBe('member-9');
      expect(url.searchParams.get('page')).toBe('1');
      expect(url.searchParams.get('pageSize')).toBe('100');
      return page([order('m', '2026-11-16T03:00:00.000Z')], 1, 1);
    });

    const byCustomer = await new HttpCheckoutService().getOrderHistory('member-9');
    expect(byCustomer.map((row) => row.id)).toEqual(['m']);
  });

  it('refuses to page through every order when no narrowing filter is given', async () => {
    stubPages(() => page([], 0, 1));
    const service = new HttpCheckoutService();

    await expect(service.getOrderHistory()).rejects.toThrow('至少需要一個篩選條件');
    await expect(service.getOrderHistory('')).rejects.toThrow('至少需要一個篩選條件');
    await expect(service.getOrderHistory({ status: 'completed', orderNumber: '  ' })).rejects.toThrow('至少需要一個篩選條件');
    expect(calls).toEqual([]);
  });

  it('rejects a bare order array instead of handing that object to callers', async () => {
    stubPages(() => [order('raw', '2026-11-16T00:00:00.000Z')]);

    await expect(new HttpCheckoutService().getOrderHistory({ customerId: 'member-1' })).rejects.toThrow('訂單列表回應不是分頁物件');
    expect(calls).toHaveLength(1);
  });
});

describe('HttpCheckoutService.createCheckoutOrder', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('sends the idempotency key with a longer, toast-free checkout timeout', async () => {
    const { httpClient } = await import('./httpClient');
    const { CHECKOUT_TIMEOUT_MS } = await import('./httpCheckoutService');
    const post = vi.spyOn(httpClient, 'post').mockResolvedValue({ order: {} });

    await new HttpCheckoutService().createCheckoutOrder({ items: [], payments: [] } as never, 'key-1');

    expect(post).toHaveBeenCalledWith('/checkout/orders', { items: [], payments: [] }, {
      headers: { 'X-Idempotency-Key': 'key-1' },
      timeoutMs: CHECKOUT_TIMEOUT_MS,
      silentToast: true,
    });
    expect(CHECKOUT_TIMEOUT_MS).toBeGreaterThanOrEqual(45_000);
  });
});

describe('HttpCheckoutService.searchOrderPage', () => {
  const calls: string[] = [];

  beforeEach(() => {
    calls.length = 0;
    localStorage.clear();
    window.__APP_CONFIG__ = {
      USE_MOCK: false,
      API_BASE_URL: 'http://pos.test/api/v1',
      GOOGLE_CLIENT_ID: 'test-client',
    };
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('requests exactly one page with the filters and returns its total', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = new URL(String(input));
        calls.push(`${url.pathname}${url.search}`);
        return json({ items: [order('a', '2026-11-18T10:47:41.000Z')], page: 2, pageSize: 20, total: 41 });
      })
    );

    const result = await new HttpCheckoutService().searchOrderPage({
      orderNumber: '20261118-184741-0001',
      productKeyword: '4710000000017',
      page: 2,
      pageSize: 20,
    });

    expect(calls).toEqual([
      '/api/v1/checkout/orders?orderNumber=20261118-184741-0001&productKeyword=4710000000017&page=2&pageSize=20',
    ]);
    expect(result).toEqual({ items: [expect.objectContaining({ id: 'a' })], page: 2, pageSize: 20, total: 41 });
  });

  it('caps pageSize at the backend limit', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = new URL(String(input));
        calls.push(`${url.pathname}${url.search}`);
        return json({ items: [], page: 1, pageSize: 100, total: 0 });
      })
    );

    await new HttpCheckoutService().searchOrderPage({ page: 1, pageSize: 500 });

    expect(calls).toEqual(['/api/v1/checkout/orders?page=1&pageSize=100']);
  });

  it('sends a trimmed storeName on the page search and on recent orders, and omits a blank one', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = new URL(String(input));
        calls.push(`${url.pathname}${url.search}`);
        return json({ items: [], page: 1, pageSize: 100, total: 0 });
      })
    );
    const service = new HttpCheckoutService();

    await service.searchOrderPage({ storeName: ' 台南快閃店 ', page: 1, pageSize: 20 });
    await service.searchOrderPage({ storeName: '   ', page: 1, pageSize: 20 });
    await service.getRecentOrders(100, { storeName: '奇可門市' });
    await service.getRecentOrders(100, { storeName: ' ' });
    await service.getRecentOrders(100);

    expect(calls.map((call) => decodeURIComponent(call))).toEqual([
      '/api/v1/checkout/orders?storeName=台南快閃店&page=1&pageSize=20',
      '/api/v1/checkout/orders?page=1&pageSize=20',
      '/api/v1/checkout/orders?page=1&pageSize=100&storeName=奇可門市',
      '/api/v1/checkout/orders?page=1&pageSize=100',
      '/api/v1/checkout/orders?page=1&pageSize=100',
    ]);
  });
});

describe('HttpCheckoutService.updateOrderPayments', () => {
  beforeEach(() => {
    localStorage.clear();
    window.__APP_CONFIG__ = {
      USE_MOCK: false,
      API_BASE_URL: 'http://pos.test/api/v1',
      GOOGLE_CLIENT_ID: 'test-client',
    };
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('PATCHes the payment types and returns the updated order', async () => {
    const seen: { method?: string; path: string; body: unknown }[] = [];
    const updated = order('ord 1', '2026-11-30T02:00:00.000Z');
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(String(input));
        seen.push({ method: init?.method, path: url.pathname, body: JSON.parse(String(init?.body)) });
        return json(updated);
      }),
    );

    const result = await new HttpCheckoutService().updateOrderPayments('ord 1', {
      payments: [{ type: 'line_pay' }],
      reason: '改 LINE Pay',
    });

    expect(result).toEqual(updated);
    expect(seen).toEqual([
      {
        method: 'PATCH',
        path: '/api/v1/checkout/orders/ord%201/payments',
        body: { payments: [{ type: 'line_pay' }], reason: '改 LINE Pay' },
      },
    ]);
  });
});

describe('HttpCheckoutService.getDailyReport and searchOrderPage', () => {
  const calls: string[] = [];

  beforeEach(() => {
    calls.length = 0;
    localStorage.clear();
    window.__APP_CONFIG__ = {
      USE_MOCK: false,
      API_BASE_URL: 'http://pos.test/api/v1',
      GOOGLE_CLIENT_ID: 'test-client',
    };
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('requests the daily totals and a paged order list, including paymentMethod', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = new URL(String(input));
        calls.push(`${url.pathname}${url.search}`);
        if (url.pathname.endsWith('/checkout/reports/daily')) {
          return json({
            date: '2026-06-13',
            totalRevenue: 100,
            totalOrdersCount: 2,
            totalCashAmount: 100,
            cashInflow: 100,
            cashOutflow: 0,
            totalReturnedQuantity: 0,
            totalReturnOrdersCount: 0,
            totalRefundAmount: 0,
            totalSoldQuantity: 1,
            totalDiscountAmount: 0,
            totalPointsDiscountAmount: 0,
            paymentStats: [],
          });
        }
        return json({ items: [order('p1', '2026-06-13T02:00:00.000Z')], page: 2, pageSize: 50, total: 51 });
      }),
    );

    const service = new HttpCheckoutService();
    const totals = await service.getDailyReport({
      businessDate: '2026-06-13',
      storeName: '台北旗艦店',
      paymentMethod: 'cash',
      cashierId: 'acct-clerk',
    });
    const list = await service.searchOrderPage({
      businessDate: '2026-06-13',
      storeName: '台北旗艦店',
      paymentMethod: 'cash',
      cashierId: 'acct-clerk',
      page: 2,
      pageSize: 50,
    });

    expect(totals.totalRevenue).toBe(100);
    expect(totals.totalOrdersCount).toBe(2);
    expect(totals.pointsRedemption).toEqual({
      items: [],
      redeemedQuantity: 0,
      redeemedDiscountAmount: 0,
      returnedQuantity: 0,
      returnedDiscountAmount: 0,
      totalQuantity: 0,
      totalDiscountAmount: 0,
    });
    expect(list.total).toBe(51);
    expect(list.items.map((row) => row.id)).toEqual(['p1']);
    expect(calls).toEqual([
      '/api/v1/checkout/reports/daily?businessDate=2026-06-13&storeName=%E5%8F%B0%E5%8C%97%E6%97%97%E8%89%A6%E5%BA%97&paymentMethod=cash&cashierId=acct-clerk',
      '/api/v1/checkout/orders?businessDate=2026-06-13&storeName=%E5%8F%B0%E5%8C%97%E6%97%97%E8%89%A6%E5%BA%97&paymentMethod=cash&cashierId=acct-clerk&page=2&pageSize=50',
    ]);
  });
});



describe('HttpCheckoutService.getMonthlyReport and month-filtered searchOrderPage', () => {
  const calls: string[] = [];

  beforeEach(() => {
    calls.length = 0;
    localStorage.clear();
    window.__APP_CONFIG__ = {
      USE_MOCK: false,
      API_BASE_URL: 'http://pos.test/api/v1',
      GOOGLE_CLIENT_ID: 'test-client',
    };
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('requests monthly totals and a paged list for that month', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = new URL(String(input));
        calls.push(`${url.pathname}${url.search}`);
        if (url.pathname.endsWith('/checkout/reports/monthly')) {
          return json({
            month: '2026-06',
            totalRevenue: 250,
            totalOrdersCount: 3,
            totalCashAmount: 100,
            cashInflow: 100,
            cashOutflow: 0,
            totalReturnedQuantity: 0,
            totalReturnOrdersCount: 0,
            totalRefundAmount: 0,
            totalSoldQuantity: 3,
            totalDiscountAmount: -10,
            totalPointsDiscountAmount: 360,
            paymentStats: [],
            pointsRedemption: {
              items: [
                { productId: 'prd-1', sku: 'SKU-PTS-A', name: '車 SKU-PTS-A', quantity: 1, discountAmount: 360 },
              ],
              totalQuantity: 1,
              totalDiscountAmount: 360,
            },
          });
        }
        return json({ items: [order('p1', '2026-06-13T02:00:00.000Z')], page: 1, pageSize: 50, total: 3 });
      }),
    );

    const service = new HttpCheckoutService();
    const totals = await service.getMonthlyReport({
      month: '2026-06',
      storeName: '台北旗艦店',
      paymentMethod: 'cash',
      cashierId: 'acct-clerk',
    });
    const list = await service.searchOrderPage({
      month: '2026-06',
      storeName: '台北旗艦店',
      paymentMethod: 'cash',
      cashierId: 'acct-clerk',
      page: 1,
      pageSize: 50,
    });

    expect(totals.month).toBe('2026-06');
    expect(totals.totalRevenue).toBe(250);
    expect(totals.pointsRedemption).toEqual({
      items: [{ productId: 'prd-1', sku: 'SKU-PTS-A', name: '車 SKU-PTS-A', quantity: 1, discountAmount: 360, isReturn: false }],
      redeemedQuantity: 1,
      redeemedDiscountAmount: 360,
      returnedQuantity: 0,
      returnedDiscountAmount: 0,
      totalQuantity: 1,
      totalDiscountAmount: 360,
    });
    expect(list.total).toBe(3);
    expect(calls).toEqual([
      '/api/v1/checkout/reports/monthly?month=2026-06&storeName=%E5%8F%B0%E5%8C%97%E6%97%97%E8%89%A6%E5%BA%97&paymentMethod=cash&cashierId=acct-clerk',
      '/api/v1/checkout/orders?month=2026-06&storeName=%E5%8F%B0%E5%8C%97%E6%97%97%E8%89%A6%E5%BA%97&paymentMethod=cash&cashierId=acct-clerk&page=1&pageSize=50',
    ]);
  });
});

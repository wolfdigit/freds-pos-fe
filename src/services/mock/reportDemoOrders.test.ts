import { beforeEach, describe, expect, it } from 'vitest';
import { MockCheckoutService } from './mockCheckoutService';
import {
  buildReportDemoOrders,
  REPORT_DEMO_PREVIOUS_MONTH_PER_STORE,
  REPORT_DEMO_TODAY_PER_STORE,
} from './reportDemoOrders';
import {
  CURRENT_SCHEMA_VERSION,
  STORAGE_KEYS,
  ensureInitialized,
  setOrders,
  setProducts,
  setStoredStores,
} from './storageHelper';
import { emptyPointsRedemption } from '@/types/report';
import { mockExportCsv } from '@/services/export/mockExportCsv';
import { shiftYearMonth, taipeiMonth } from '@/utils/date';

const PAYMENT_TYPES = [
  'cash',
  'line_pay',
  'credit_card_physical',
  'credit_card_online',
  'bank_transfer_ctbc',
  'bank_transfer_ubot',
  'cod',
] as const;

function taipeiYmd(iso: string): string {
  return new Date(new Date(iso).getTime() + 8 * 3600 * 1000).toISOString().slice(0, 10);
}

function paymentTypesOf(orders: { payments: { type: string }[] }[]): Set<string> {
  return new Set(orders.flatMap((order) => order.payments.map((payment) => payment.type)));
}

const NOW = new Date('2026-12-07T12:00:00+08:00');

describe('buildReportDemoOrders', () => {
  it('spreads fake orders across the current and previous Taipei months with points, markup, and a return', () => {
    const orders = buildReportDemoOrders(NOW);
    const current = orders.filter((order) => order.createdAt >= '2026-11-30T16:00:00.000Z' && order.createdAt < '2026-12-31T16:00:00.000Z');
    const previous = orders.filter((order) => order.createdAt >= '2026-10-31T16:00:00.000Z' && order.createdAt < '2026-11-30T16:00:00.000Z');
    expect(current.length).toBeGreaterThanOrEqual(4);
    expect(previous.length).toBeGreaterThanOrEqual(3);
    expect(new Set(current.map((order) => taipeiMonth(new Date(order.createdAt)))).size).toBe(1);
    expect(new Set(orders.map((order) => order.branchId))).toEqual(new Set(['奇可門市', '線上網購']));
    expect(new Set(orders.flatMap((order) => order.payments.map((payment) => payment.type))).size).toBeGreaterThanOrEqual(5);
    expect(orders.some((order) => order.items.some((item) => item.pointsDiscountApplied))).toBe(true);
    expect(orders.some((order) => order.items.some((item) => item.isManualPrice && item.unitPrice > item.originalPrice))).toBe(true);
    expect(orders.some((order) => order.items.some((item) => item.quantity < 0))).toBe(true);
    expect(orders.every((order) => !order.customerPhone || /^09\d{8}$/.test(order.customerPhone))).toBe(true);
    expect(orders.some((order) => order.customerName === '陳示範' || order.customerName === '林測試')).toBe(true);
  });

  it('gives the default store enough rows for three pages on today, this month, and last month', () => {
    const orders = buildReportDemoOrders(NOW);
    const todayYmd = '2026-12-07';
    const today = orders.filter((order) => taipeiYmd(order.createdAt) === todayYmd);
    const current = orders.filter((order) => taipeiMonth(new Date(order.createdAt)) === '2026-12');
    const previous = orders.filter((order) => taipeiMonth(new Date(order.createdAt)) === '2026-11');

    expect(today.length).toBeGreaterThanOrEqual(REPORT_DEMO_TODAY_PER_STORE);
    expect(current.length).toBeGreaterThanOrEqual(200);
    expect(previous.length).toBeGreaterThanOrEqual(REPORT_DEMO_PREVIOUS_MONTH_PER_STORE * 2);
    expect(new Set(current.map((order) => taipeiYmd(order.createdAt))).size).toBeGreaterThan(1);
    expect(new Set(previous.map((order) => taipeiYmd(order.createdAt))).size).toBeGreaterThan(1);

    for (const store of ['奇可門市', '線上網購'] as const) {
      const todayAtStore = today.filter((order) => order.branchId === store);
      const currentAtStore = current.filter((order) => order.branchId === store);
      const previousAtStore = previous.filter((order) => order.branchId === store);
      expect(todayAtStore.length).toBeGreaterThanOrEqual(REPORT_DEMO_TODAY_PER_STORE);
      expect(currentAtStore.length).toBeGreaterThanOrEqual(REPORT_DEMO_TODAY_PER_STORE);
      expect(previousAtStore.length).toBeGreaterThanOrEqual(REPORT_DEMO_PREVIOUS_MONTH_PER_STORE);
      expect(paymentTypesOf(todayAtStore)).toEqual(new Set(PAYMENT_TYPES));
      expect(paymentTypesOf(currentAtStore)).toEqual(new Set(PAYMENT_TYPES));
      expect(paymentTypesOf(previousAtStore)).toEqual(new Set(PAYMENT_TYPES));
    }
  });

  it('keeps the points sale on the 3rd and the return on the 7th once that day has passed', () => {
    const orders = buildReportDemoOrders(new Date('2026-12-09T12:00:00+08:00'));
    const points = orders.filter((order) => order.items.some((item) => item.pointsDiscountApplied && item.sku === 'MGT00895-R'));
    const sale = points.find((order) => order.items.some((item) => item.quantity > 0));
    const returned = points.find((order) => order.items.some((item) => item.quantity < 0));
    expect(sale && taipeiYmd(sale.createdAt)).toBe('2026-12-03');
    expect(returned && taipeiYmd(returned.createdAt)).toBe('2026-12-07');
    expect(returned?.items.find((item) => item.sku === 'MGT00895-R')?.quantity).toBe(-1);
  });

  it('still includes points, markup, and a return when today is the first of the month', () => {
    const orders = buildReportDemoOrders(new Date('2026-12-01T09:00:00+08:00'));
    const current = orders.filter((order) => order.createdAt.startsWith('2026-11-30') || order.createdAt.startsWith('2026-12-'));
    // 2026-12-01 00:00 Taipei = 2026-11-30T16:00:00Z, so filter by business month instead
    const currentMonth = orders.filter((order) => {
      const day = new Date(new Date(order.createdAt).getTime() + 8 * 3600 * 1000).toISOString().slice(0, 7);
      return day === '2026-12';
    });
    expect(currentMonth.some((order) => order.items.some((item) => item.pointsDiscountApplied))).toBe(true);
    expect(currentMonth.some((order) => order.items.some((item) => item.isManualPrice && item.unitPrice > item.originalPrice))).toBe(true);
    expect(currentMonth.some((order) => order.items.some((item) => item.quantity < 0))).toBe(true);
    expect(current.length).toBeGreaterThan(0);
  });
});

describe('mock checkout monthly summary and filters', () => {
  beforeEach(() => {
    localStorage.clear();
    setStoredStores([
      { name: '奇可門市', isDefault: true } as never,
      { name: '線上網購', isDefault: false } as never,
    ]);
    setProducts([]);
    setOrders(buildReportDemoOrders(NOW));
    // 報表服務會載入 services，未標版本時 ensureInitialized 會用「今天」重寫訂單。
    localStorage.setItem(STORAGE_KEYS.INITIALIZED, 'true');
    localStorage.setItem(STORAGE_KEYS.SCHEMA_VERSION, JSON.stringify(CURRENT_SCHEMA_VERSION));
  });

  it('totals the current Taipei month, including points, a markup, and a return', async () => {
    const service = new MockCheckoutService();
    const totals = await service.getMonthlyReport({ month: '2026-12' });
    expect(totals.month).toBe('2026-12');
    expect(totals.totalOrdersCount).toBeGreaterThanOrEqual(4);
    expect(totals.totalPointsDiscountAmount).toBeGreaterThan(0);
    expect(totals.pointsRedemption.totalDiscountAmount).toBe(totals.totalPointsDiscountAmount);
    expect(totals.pointsRedemption.totalQuantity).toBe(4);
    expect(totals.pointsRedemption.redeemedQuantity).toBe(6);
    expect(totals.pointsRedemption.returnedQuantity).toBe(-2);
    expect(totals.pointsRedemption.totalDiscountAmount).toBe(1430);
    expect(totals.pointsRedemption.items).toEqual([
      expect.objectContaining({ sku: '18-56801CL16', quantity: 1, discountAmount: 350, isReturn: false }),
      expect.objectContaining({ sku: 'MGT00895-R', quantity: 2, discountAmount: 720, isReturn: false }),
      expect.objectContaining({ sku: 'MGT01100-L', quantity: 3, discountAmount: 1080, isReturn: false }),
      expect.objectContaining({ sku: 'MGT00895-R', quantity: -1, discountAmount: -360, isReturn: true }),
      expect.objectContaining({ sku: 'MGT01100-L', quantity: -1, discountAmount: -360, isReturn: true }),
    ]);
    expect(totals.totalDiscountAmount).toBeLessThan(0);
    expect(totals.totalReturnedQuantity).toBeGreaterThan(0);
    expect(totals.totalReturnOrdersCount).toBeGreaterThan(0);

    const previous = await service.getMonthlyReport({ month: shiftYearMonth('2026-12', -1) });
    expect(previous.totalOrdersCount).toBeGreaterThanOrEqual(3);
    expect(previous.totalRevenue).toBeGreaterThan(0);
    expect(previous.pointsRedemption.items).toEqual([
      expect.objectContaining({ sku: '18-56801CL16', quantity: 1, discountAmount: 350, isReturn: false }),
      expect.objectContaining({ sku: 'MGT01100-L', quantity: 1, discountAmount: 360, isReturn: false }),
    ]);
    expect(previous.pointsRedemption.redeemedQuantity).toBe(2);
    expect(previous.pointsRedemption.returnedQuantity).toBe(0);
    expect(previous.pointsRedemption.totalDiscountAmount).toBe(previous.totalPointsDiscountAmount);

    const page = await service.searchOrderPage({ month: '2026-12', page: 1, pageSize: 50 });
    expect(page.total).toBe(totals.totalOrdersCount);
    const sliced = await service.searchOrderPage({
      month: '2026-12',
      businessDateFrom: '2026-12-01',
      businessDateTo: '2026-12-03',
      page: 1,
      pageSize: 50,
    });
    expect(sliced.items.every((order) => {
      const day = new Date(new Date(order.createdAt).getTime() + 8 * 3600 * 1000).toISOString().slice(0, 10);
      return day >= '2026-12-01' && day <= '2026-12-03';
    })).toBe(true);
    expect(sliced.total).toBeGreaterThan(0);
    expect(sliced.total).toBeLessThan(page.total);
  });

  it('pages default-store today, current month, and previous month into at least three pages', async () => {
    const service = new MockCheckoutService();
    const today = await service.searchOrderPage({
      businessDate: '2026-12-07',
      storeName: '奇可門市',
      page: 1,
      pageSize: 50,
    });
    const current = await service.searchOrderPage({
      month: '2026-12',
      storeName: '奇可門市',
      page: 1,
      pageSize: 50,
    });
    const previous = await service.searchOrderPage({
      month: '2026-11',
      storeName: '奇可門市',
      page: 1,
      pageSize: 50,
    });
    expect(today.items).toHaveLength(50);
    expect(today.total).toBeGreaterThanOrEqual(REPORT_DEMO_TODAY_PER_STORE);
    expect(today.total).toBeGreaterThan(100);
    expect(current.items).toHaveLength(50);
    expect(current.total).toBeGreaterThanOrEqual(200);
    expect(current.total).toBeGreaterThan(today.total);
    expect(previous.items).toHaveLength(50);
    expect(previous.total).toBeGreaterThanOrEqual(REPORT_DEMO_PREVIOUS_MONTH_PER_STORE);
    expect(previous.total).toBeGreaterThan(100);
  });

  it('puts a points sale on its business day and the partial return on the return day', async () => {
    const service = new MockCheckoutService();
    const sale = await service.getDailyReport({ businessDate: '2026-12-03' });
    expect(sale.pointsRedemption).toEqual({
      items: [
        expect.objectContaining({
          productId: 'prod-mgt00895r',
          sku: 'MGT00895-R',
          quantity: 2,
          discountAmount: 720,
          isReturn: false,
        }),
      ],
      redeemedQuantity: 2,
      redeemedDiscountAmount: 720,
      returnedQuantity: 0,
      returnedDiscountAmount: 0,
      totalQuantity: 2,
      totalDiscountAmount: 720,
    });
    expect(sale.pointsRedemption.totalDiscountAmount).toBe(sale.totalPointsDiscountAmount);

    const returned = await service.getDailyReport({ businessDate: '2026-12-07' });
    expect(returned.pointsRedemption).toEqual({
      items: [
        expect.objectContaining({ sku: '18-56801CL16', quantity: 1, discountAmount: 350, isReturn: false }),
        expect.objectContaining({ sku: 'MGT01100-L', quantity: 1, discountAmount: 360, isReturn: false }),
        expect.objectContaining({ sku: 'MGT00895-R', quantity: -1, discountAmount: -360, isReturn: true }),
      ],
      redeemedQuantity: 2,
      redeemedDiscountAmount: 710,
      returnedQuantity: -1,
      returnedDiscountAmount: -360,
      totalQuantity: 1,
      totalDiscountAmount: 350,
    });
    expect(returned.pointsRedemption.totalDiscountAmount).toBe(returned.totalPointsDiscountAmount);

    const otherStore = await service.getDailyReport({ businessDate: '2026-12-03', storeName: '線上網購' });
    expect(otherStore.pointsRedemption).toEqual(emptyPointsRedemption());
    const otherPay = await service.getDailyReport({ businessDate: '2026-12-03', paymentMethod: 'line_pay' });
    expect(otherPay.pointsRedemption.items).toEqual([]);
    expect(otherPay.totalPointsDiscountAmount).toBe(0);
  });

  it('lists several products, a same-day return, and filterable stores, payments, and cashiers', async () => {
    const service = new MockCheckoutService();
    const orders = buildReportDemoOrders(NOW);
    const pointsOrders = orders.filter((order) => order.items.some((item) => item.pointsDiscountApplied));
    expect(pointsOrders.length).toBeGreaterThanOrEqual(6);
    expect(pointsOrders.every((order) => order.orderNumber && order.orderNumber !== order.id)).toBe(true);
    expect(pointsOrders.every((order) => !order.orderNumber.includes(order.id))).toBe(true);
    expect(new Set(pointsOrders.map((order) => order.branchId))).toEqual(new Set(['奇可門市', '線上網購']));
    expect(new Set(pointsOrders.flatMap((order) => order.payments.map((payment) => payment.type))).size).toBeGreaterThanOrEqual(3);
    expect(new Set(pointsOrders.map((order) => order.cashierId))).toEqual(new Set(['staff-fay', 'staff-martin']));

    const sameDay = await service.getDailyReport({ businessDate: '2026-12-05' });
    expect(sameDay.pointsRedemption.items).toEqual([
      expect.objectContaining({ sku: 'MGT01100-L', quantity: 2, discountAmount: 720, isReturn: false }),
      expect.objectContaining({ sku: 'MGT01100-L', quantity: -1, discountAmount: -360, isReturn: true }),
    ]);
    expect(sameDay.pointsRedemption.totalDiscountAmount).toBe(sameDay.totalPointsDiscountAmount);

    const web = await service.getDailyReport({ businessDate: '2026-12-07', storeName: '線上網購' });
    expect(web.pointsRedemption.items.map((row) => row.sku)).toEqual(['18-56801CL16']);
    expect(web.totalPointsDiscountAmount).toBe(350);
    const store = await service.getDailyReport({ businessDate: '2026-12-07', storeName: '奇可門市' });
    expect(store.pointsRedemption.items.map((row) => `${row.sku}:${row.quantity}`)).toEqual(['MGT01100-L:1', 'MGT00895-R:-1']);

    const line = await service.getDailyReport({ businessDate: '2026-12-07', paymentMethod: 'line_pay' });
    expect(line.pointsRedemption.items.map((row) => row.sku)).toEqual(['18-56801CL16']);
    const fay = await service.getDailyReport({ businessDate: '2026-12-05', cashierId: 'staff-fay' });
    expect(fay.pointsRedemption.items).toEqual([
      expect.objectContaining({ sku: 'MGT01100-L', quantity: 2, isReturn: false }),
    ]);
    const martin = await service.getDailyReport({ businessDate: '2026-12-05', cashierId: 'staff-martin' });
    expect(martin.pointsRedemption.items).toEqual([
      expect.objectContaining({ sku: 'MGT01100-L', quantity: -1, isReturn: true }),
    ]);

    const below = pointsOrders.find((order) => order.note === '示範今日點數折抵（原價未滿 360）');
    expect(below?.items[0]).toMatchObject({ sku: '18-56801CL16', originalPrice: 350, quantity: 1 });
    const multi = pointsOrders.find((order) => order.note === '示範點數折抵');
    expect(multi?.items[0]?.quantity).toBe(2);
  });
});

describe('mock schema reseed for report volume', () => {
  it('rebuilds orders when an older schema version is already in localStorage', () => {
    localStorage.clear();
    localStorage.setItem(STORAGE_KEYS.INITIALIZED, 'true');
    localStorage.setItem(STORAGE_KEYS.SCHEMA_VERSION, '"8"');
    localStorage.setItem(STORAGE_KEYS.PRODUCTS, '[]');
    localStorage.setItem(STORAGE_KEYS.CUSTOMERS, '[]');
    localStorage.setItem(STORAGE_KEYS.ORDERS, '[]');
    localStorage.setItem(STORAGE_KEYS.STORES, '[]');
    ensureInitialized();
    expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.SCHEMA_VERSION) ?? '')).toBe(CURRENT_SCHEMA_VERSION);
    const orders = JSON.parse(localStorage.getItem(STORAGE_KEYS.ORDERS) ?? '[]') as unknown[];
    expect(orders.length).toBeGreaterThanOrEqual(200);
    expect(CURRENT_SCHEMA_VERSION).toBe('13');
    const accounts = JSON.parse(localStorage.getItem('FREDS_POS_MOCK_OAUTH_ACCOUNTS') ?? '[]') as { id: string; name: string }[];
    expect(accounts.map((account) => account.id).sort()).toEqual(['staff-001', 'staff-fay', 'staff-martin']);
  });
});

describe('mock monthly CSV export', () => {
  it('uses the daily report headers and writes the requested month in the date column', () => {
    const csv = mockExportCsv('/checkout/reports/monthly/export?month=2026-12&storeName=奇可門市');
    const lines = csv.replace(/^\uFEFF/, '').trimEnd().split('\n');
    expect(lines[0]).toContain('日期,門市,營業額');
    expect(lines[1].startsWith('2026-12,奇可門市,')).toBe(true);
  });
});

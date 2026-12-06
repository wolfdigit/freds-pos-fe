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
  });

  it('totals the current Taipei month, including points, a markup, and a return', async () => {
    const service = new MockCheckoutService();
    const totals = await service.getMonthlyReport({ month: '2026-12' });
    expect(totals.month).toBe('2026-12');
    expect(totals.totalOrdersCount).toBeGreaterThanOrEqual(4);
    expect(totals.totalPointsDiscountAmount).toBeGreaterThan(0);
    // 加價 70（負折讓）＋換貨換回點數折抵後小計 440（折讓）。
    expect(totals.totalDiscountAmount).toBe(-70 + 440);
    expect(totals.totalReturnedQuantity).toBeGreaterThan(0);
    expect(totals.totalReturnOrdersCount).toBeGreaterThan(0);

    const previous = await service.getMonthlyReport({ month: shiftYearMonth('2026-12', -1) });
    expect(previous.totalOrdersCount).toBeGreaterThanOrEqual(3);
    expect(previous.totalRevenue).toBeGreaterThan(0);

    const page = await service.searchOrderPage({ month: '2026-12', page: 1, pageSize: 50 });
    expect(page.total).toBe(totals.totalOrdersCount);
    const sliced = await service.searchOrderPage({
      month: '2026-12',
      businessDateFrom: '2026-12-01',
      businessDateTo: '2026-12-03',
      page: 1,
      pageSize: 50,
    });
    // 依歸屬營業日篩：跨日退貨（今天辦理、原單 12/01）也算在 12/01。
    expect(sliced.items.every((order) => {
      const day = order.businessDate ?? '';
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
    expect(CURRENT_SCHEMA_VERSION).toBe('12');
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

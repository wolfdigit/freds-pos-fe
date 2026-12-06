import { beforeEach, describe, expect, it } from 'vitest';
import { MockCheckoutService } from './mockCheckoutService';
import { buildReportDemoOrders } from './reportDemoOrders';
import { setOrders, setProducts, setStoredStores } from './storageHelper';
import { mockExportCsv } from '@/services/export/mockExportCsv';
import { shiftYearMonth, taipeiMonth } from '@/utils/date';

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
    expect(totals.totalDiscountAmount).toBeLessThan(0);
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
    expect(sliced.items.every((order) => {
      const day = new Date(new Date(order.createdAt).getTime() + 8 * 3600 * 1000).toISOString().slice(0, 10);
      return day >= '2026-12-01' && day <= '2026-12-03';
    })).toBe(true);
    expect(sliced.total).toBeGreaterThan(0);
    expect(sliced.total).toBeLessThan(page.total);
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

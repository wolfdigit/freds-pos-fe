import { vi } from 'vitest';
import { checkoutService } from '@/services';
import type { CheckoutOrder } from '@/types/checkout';
import { isYearMonth, monthBounds, taipeiDate } from '@/utils/date';
import { buildDailyReportSummary, DAILY_REPORT_PAGE_SIZE } from '../hooks/useDailyReport';

/** 用既有訂單陣列模擬 getDailyReport + searchOrderPage（加總看全部，明細分頁）。 */
export function stubDailyReportApis(orders: unknown[] = [], recent?: unknown[]) {
  const list = orders as CheckoutOrder[];
  const recentSpy = vi.spyOn(checkoutService, 'getRecentOrders').mockResolvedValue((recent ?? list) as never);
  const inPeriod = (order: CheckoutOrder, params: { businessDate?: string; month?: string; businessDateFrom?: string; businessDateTo?: string }) => {
    if (!order.createdAt) return false;
    const day = taipeiDate(order.createdAt);
    if (params.businessDate && day !== params.businessDate) return false;
    if (params.month && isYearMonth(params.month)) {
      const bounds = monthBounds(params.month);
      if (!bounds || day < bounds.from || day > bounds.to) return false;
    }
    if (params.businessDateFrom && day < params.businessDateFrom) return false;
    if (params.businessDateTo && day > params.businessDateTo) return false;
    return true;
  };
  const byCashier = (orders: CheckoutOrder[], cashierId?: string) =>
    cashierId ? orders.filter((order) => order.cashierId === cashierId) : orders;
  const daily = vi.spyOn(checkoutService, 'getDailyReport').mockImplementation(async (params) => {
    const day = list.filter((order) => inPeriod(order, params));
    const scoped = byCashier(params.storeName ? day.filter((order) => order.branchId === params.storeName) : day, params.cashierId);
    const { orders: _orders, ...totals } = buildDailyReportSummary(
      scoped,
      params.businessDate,
      params.paymentMethod ?? 'all',
    );
    return totals;
  });
  const monthly = vi.spyOn(checkoutService, 'getMonthlyReport').mockImplementation(async (params) => {
    const monthOrders = list.filter((order) => inPeriod(order, params));
    const scoped = byCashier(
      params.storeName ? monthOrders.filter((order) => order.branchId === params.storeName) : monthOrders,
      params.cashierId,
    );
    const { orders: _orders, date: _date, ...totals } = buildDailyReportSummary(
      scoped,
      params.month,
      params.paymentMethod ?? 'all',
    );
    return { ...totals, month: params.month };
  });
  const pages = vi.spyOn(checkoutService, 'searchOrderPage').mockImplementation(async (params) => {
    let matched = list.filter((order) => inPeriod(order, params));
    if (params.storeName) matched = matched.filter((order) => order.branchId === params.storeName);
    if (params.cashierId) matched = matched.filter((order) => order.cashierId === params.cashierId);
    if (params.paymentMethod && params.paymentMethod !== 'all') {
      matched = matched.filter((order) => order.payments?.some((payment) => payment.type === params.paymentMethod));
    }
    matched = matched.slice().sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
    const start = (Math.max(1, params.page) - 1) * params.pageSize;
    return {
      items: matched.slice(start, start + params.pageSize),
      page: params.page,
      pageSize: params.pageSize,
      total: matched.length,
    };
  });
  return { daily, monthly, pages, recent: recentSpy, pageSize: DAILY_REPORT_PAGE_SIZE };
}

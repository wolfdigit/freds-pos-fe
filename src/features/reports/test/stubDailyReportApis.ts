import { vi } from 'vitest';
import { checkoutService } from '@/services';
import type { CheckoutOrder } from '@/types/checkout';
import { taipeiDate } from '@/utils/date';
import { buildDailyReportSummary, DAILY_REPORT_PAGE_SIZE } from '../hooks/useDailyReport';

/** 用既有訂單陣列模擬 getDailyReport + searchOrderPage（加總看全部，明細分頁）。 */
export function stubDailyReportApis(orders: unknown[] = [], recent?: unknown[]) {
  const list = orders as CheckoutOrder[];
  const recentSpy = vi.spyOn(checkoutService, 'getRecentOrders').mockResolvedValue((recent ?? list) as never);
  const daily = vi.spyOn(checkoutService, 'getDailyReport').mockImplementation(async (params) => {
    const day = list.filter((order) => order.createdAt && taipeiDate(order.createdAt) === params.businessDate);
    const scoped = params.storeName ? day.filter((order) => order.branchId === params.storeName) : day;
    const { orders: _orders, ...totals } = buildDailyReportSummary(
      scoped,
      params.businessDate,
      params.paymentMethod ?? 'all',
    );
    return totals;
  });
  const pages = vi.spyOn(checkoutService, 'searchOrderPage').mockImplementation(async (params) => {
    let matched = list.filter((order) => !params.businessDate || taipeiDate(order.createdAt) === params.businessDate);
    if (params.storeName) matched = matched.filter((order) => order.branchId === params.storeName);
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
  return { daily, pages, recent: recentSpy, pageSize: DAILY_REPORT_PAGE_SIZE };
}

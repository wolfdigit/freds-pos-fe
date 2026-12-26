import { vi } from 'vitest';
import { checkoutService, systemService } from '@/services';
import type { CheckoutOrder } from '@/types/checkout';
import { isYearMonth, monthBounds, taipeiDate } from '@/utils/date';
import { matchesAny, matchesMulti } from '../reportMultiFilter';
import { buildDailyReportSummary, DAILY_REPORT_PAGE_SIZE } from '../hooks/useDailyReport';

/** 用既有訂單陣列模擬 getDailyReport + searchOrderPage（加總看全部，明細分頁）。 */
export function stubDailyReportApis(orders: unknown[] = [], recent?: unknown[]) {
  // useDailyReport 會等 listCashierChoices 才查報表，並在清單含登入帳號時預設只選自己。
  // 示範 mock 帳號含 staff-001（session 預設），未覆寫時會把訂單濾掉；測試若未自訂收銀員清單就給空陣列＝全選。
  if (!vi.isMockFunction(systemService.listCashierChoices)) {
    vi.spyOn(systemService, 'listCashierChoices').mockResolvedValue([]);
  }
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
  const inScope = (orders: CheckoutOrder[], params: { storeName?: string | readonly string[]; cashierId?: string | readonly string[] }) =>
    orders.filter((order) => matchesMulti(order.branchId, params.storeName) && matchesMulti(order.cashierId, params.cashierId));
  const daily = vi.spyOn(checkoutService, 'getDailyReport').mockImplementation(async (params) => {
    const day = list.filter((order) => inPeriod(order, params));
    const scoped = inScope(day, params);
    const { orders: _orders, ...totals } = buildDailyReportSummary(
      scoped,
      params.businessDate,
      params.paymentMethod ?? 'all',
    );
    return totals;
  });
  const monthly = vi.spyOn(checkoutService, 'getMonthlyReport').mockImplementation(async (params) => {
    const monthOrders = list.filter((order) => inPeriod(order, params));
    const scoped = inScope(monthOrders, params);
    const { orders: _orders, date: _date, ...totals } = buildDailyReportSummary(
      scoped,
      params.month,
      params.paymentMethod ?? 'all',
    );
    return { ...totals, month: params.month };
  });
  const pages = vi.spyOn(checkoutService, 'searchOrderPage').mockImplementation(async (params) => {
    let matched = inScope(list.filter((order) => inPeriod(order, params)), params);
    matched = matched.filter((order) => matchesAny((order.payments ?? []).map((payment) => payment.type), params.paymentMethod));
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

import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { useSessionStore } from '@/store/sessionStore';
import { useUiStore } from '@/store/uiStore';
import { shiftYmd, shiftYearMonth, taipeiMonth, taipeiToday } from '@/utils/date';
import { checkoutService } from '@/services';
import type { CheckoutOrder } from '@/types/checkout';
import { emptyPointsRedemption, normalizePointsRedemption } from '@/types/report';
import { businessDateQuery, buildDailyReportSummary, buildPointsRedemption, DAILY_REPORT_PAGE_SIZE, emptyDailyReportTotals, monthQuery, reportDiscountSplit, useDailyReport } from './useDailyReport';
import { stubDailyReportApis } from '../test/stubDailyReportApis';
import { PAYMENT_METHOD_LABELS, PAYMENT_METHOD_OPTIONS, paymentMethodLabel } from '@/types/report';

function taipeiDay(offsetDays: number): string {
  return shiftYmd(taipeiToday(), offsetDays);
}

describe('useDailyReport', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    useSessionStore.setState({ storeName: '' });
    useUiStore.setState({ reportsSubTab: 'daily' });
  });

  it('sends the selected day as a Taipei businessDate', () => {
    expect(businessDateQuery('2026-11-18')).toEqual({ businessDate: '2026-11-18' });
    expect(businessDateQuery('2026-02-30')).toBeNull();
    expect(businessDateQuery('not-a-date')).toBeNull();
  });

  it('uses the Taipei day for today, the quick chips and the day re-filter even when the browser is elsewhere', async () => {
    // 瀏覽器在 America/Los_Angeles（見 vitest.config.ts）：洛杉磯 11/30 09:30 = 台北 12/01 01:30。
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-30T17:30:00Z'));
    try {
      const inTaipeiDay = {
        id: 'o1', orderNumber: 'SO-20261201-003000-0001', createdAt: '2026-11-30T16:30:00Z', totalAmount: 100,
        discountAmount: 0, items: [{ quantity: 1, subtotal: 100 }], payments: [{ type: 'cash', name: '現金', amount: 100 }],
      };
      const previousTaipeiDay = { ...inTaipeiDay, id: 'o0', createdAt: '2026-11-30T15:59:59Z' };
      const { daily, pages } = stubDailyReportApis([inTaipeiDay, previousTaipeiDay]);
      const { result } = renderHook(() => useDailyReport());

      await waitFor(() => expect(result.current.isLoading).toBe(false));
      expect(result.current.selectedDate).toBe('2026-12-01');
      expect(daily).toHaveBeenLastCalledWith({ businessDate: '2026-12-01' });
      expect(pages).toHaveBeenLastCalledWith({ businessDate: '2026-12-01', page: 1, pageSize: DAILY_REPORT_PAGE_SIZE });
      await waitFor(() => expect(result.current.summary.orders.map((o) => o.id)).toEqual(['o1']));
      await waitFor(() => expect(result.current.availableDatesWithOrders).toEqual(['2026-12-01', '2026-11-30']));

      act(() => result.current.setQuickDate('yesterday'));
      await waitFor(() => expect(daily).toHaveBeenLastCalledWith({ businessDate: '2026-11-30' }));
      act(() => result.current.setQuickDate('beforeYesterday'));
      await waitFor(() => expect(daily).toHaveBeenLastCalledWith({ businessDate: '2026-11-29' }));
      act(() => result.current.setQuickDate('today'));
      await waitFor(() => expect(daily).toHaveBeenLastCalledWith({ businessDate: '2026-12-01' }));
    } finally {
      vi.useRealTimers();
    }
  });

  it('asks the backend only for the selected day and follows the quick-date chips', async () => {
    const { daily, pages, recent } = stubDailyReportApis([]);
    const { result } = renderHook(() => useDailyReport());

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(daily).toHaveBeenCalledTimes(1);
    expect(daily).toHaveBeenLastCalledWith(businessDateQuery(taipeiDay(0)));
    expect(pages).toHaveBeenLastCalledWith({ ...businessDateQuery(taipeiDay(0)), page: 1, pageSize: DAILY_REPORT_PAGE_SIZE });
    expect(recent).toHaveBeenCalledTimes(1);

    act(() => result.current.setQuickDate('yesterday'));
    await waitFor(() => expect(daily).toHaveBeenCalledTimes(2));
    expect(daily).toHaveBeenLastCalledWith(businessDateQuery(taipeiDay(-1)));

    act(() => result.current.setQuickDate('beforeYesterday'));
    await waitFor(() => expect(daily).toHaveBeenCalledTimes(3));
    expect(daily).toHaveBeenLastCalledWith(businessDateQuery(taipeiDay(-2)));

    act(() => result.current.setSelectedDate('2026-10-17'));
    await waitFor(() => expect(daily).toHaveBeenCalledTimes(4));
    expect(daily).toHaveBeenLastCalledWith(businessDateQuery('2026-10-17'));
    // 換日期不重抓「有紀錄」日期。
    expect(recent).toHaveBeenCalledTimes(1);
  });

  it('shows no orders instead of fetching all history when the date cannot be parsed', async () => {
    const { daily } = stubDailyReportApis([]);
    const { result } = renderHook(() => useDailyReport());
    await waitFor(() => expect(daily).toHaveBeenCalledTimes(1));

    act(() => result.current.setSelectedDate('not-a-date'));
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(daily).toHaveBeenCalledTimes(1);
    expect(daily).not.toHaveBeenCalledWith(undefined);
    expect(result.current.summary.totalOrdersCount).toBe(0);
  });

  it('builds the date shortcuts from the recent orders page', async () => {
    stubDailyReportApis([], [
      { createdAt: '2026-11-17T07:00:00Z' },
      { createdAt: '2026-11-16T01:00:00Z' },
    ] as never);
    const { result } = renderHook(() => useDailyReport());
    await waitFor(() =>
      expect(result.current.availableDatesWithOrders).toEqual(['2026-11-17', '2026-11-16'])
    );
  });

  it('sums discounts, returns, cash flow and per-method shares for the selected day', async () => {
    const at = (h: number) => `2026-08-23T${String(h).padStart(2, '0')}:00:00+08:00`;
    stubDailyReportApis([
      {
        id: 'o1', orderNumber: 'SO-1', createdAt: at(10), totalAmount: 900, discountAmount: 100,
        items: [{ quantity: 2, subtotal: 900 }],
        payments: [{ type: 'cash', name: '現金', amount: 600 }, { type: 'line_pay', name: 'LinePay', amount: 300 }],
      },
      {
        id: 'o2', orderNumber: 'SO-2', createdAt: at(12), totalAmount: -200, discountAmount: 0,
        items: [{ quantity: -1, subtotal: -200 }],
        payments: [{ type: 'cash', name: '現金', amount: -200 }],
      },
      {
        id: 'o3', orderNumber: 'SO-3', createdAt: at(15), totalAmount: 100, discountAmount: 0,
        items: [{ quantity: 1, subtotal: 100 }],
        payments: [{ type: 'credit_card_online', name: '信用卡(線上)', amount: 100 }],
      },
    ] as never);
    const { result } = renderHook(() => useDailyReport());
    act(() => result.current.setSelectedDate('2026-08-23'));
    await waitFor(() => expect(result.current.summary.totalOrdersCount).toBe(3));

    const s = result.current.summary;
    expect(s.totalRevenue).toBe(800);
    expect(s.totalSoldQuantity).toBe(3);
    expect(s.totalDiscountAmount).toBe(100);
    expect(s.totalPointsDiscountAmount).toBe(0);
    expect([s.totalReturnedQuantity, s.totalReturnOrdersCount, s.totalRefundAmount]).toEqual([1, 1, 200]);
    expect([s.cashInflow, s.cashOutflow, s.totalCashAmount]).toEqual([600, 200, 400]);

    const byType = Object.fromEntries(s.paymentStats.map((p) => [p.type, p]));
    expect(byType.cash.totalAmount).toBe(400);
    expect(byType.line_pay.label).toBe('LINE Pay');
    expect(byType.credit_card_online.label).toBe('官網刷卡');
    // 門市的 LINE Pay 排在網購的官網刷卡前面。
    expect(s.paymentStats.map((p) => p.type).indexOf('line_pay')).toBeLessThan(
      s.paymentStats.map((p) => p.type).indexOf('credit_card_online'),
    );
    // 佔比分母只算正數收款（600+300+100），退款不會讓加總超過 100%。
    expect(byType.cash.percentage).toBeCloseTo(40);
    expect(byType.line_pay.percentage).toBeCloseTo(30);
    expect(byType.credit_card_online.percentage).toBeCloseTo(10);
  });

  it('splits 點數折抵 from 折讓 and nets a returned points line', async () => {
    const at = (h: number) => `2026-08-23T${String(h).padStart(2, '0')}:00:00+08:00`;
    stubDailyReportApis([
      {
        // 400 元點數折抵後再改成 0：點數 360、折讓 40（與後端結帳拆分相同）。
        id: 'o1', orderNumber: 'SO-1', createdAt: at(10), totalAmount: 0, discountAmount: 40, pointsDiscountAmount: 360,
        items: [{ originalPrice: 400, unitPrice: 0, quantity: 1, subtotal: 0, pointsDiscountApplied: true }],
        payments: [{ type: 'cash', name: '現金', amount: 0 }],
      },
      {
        id: 'o2', orderNumber: 'SO-2', createdAt: at(11), totalAmount: 140, discountAmount: 0, pointsDiscountAmount: 360,
        items: [{ originalPrice: 500, unitPrice: 140, quantity: 1, subtotal: 140, pointsDiscountApplied: true }],
        payments: [{ type: 'cash', name: '現金', amount: 140 }],
      },
      {
        // 退回上一張的點數折抵列
        id: 'o3', orderNumber: 'SO-3', createdAt: at(12), totalAmount: -140, discountAmount: 0, pointsDiscountAmount: -360,
        items: [{ originalPrice: 500, unitPrice: 140, quantity: -1, subtotal: -140, pointsDiscountApplied: true }],
        payments: [{ type: 'cash', name: '現金', amount: -140 }],
      },
      {
        // 沒有原價時退回訂單上的欄位
        id: 'o4', orderNumber: 'SO-4', createdAt: at(13), totalAmount: 80, discountAmount: 20, pointsDiscountAmount: 0,
        items: [{ quantity: 1, subtotal: 80 }],
        payments: [{ type: 'cash', name: '現金', amount: 80 }],
      },
    ] as never);
    const { result } = renderHook(() => useDailyReport());
    act(() => result.current.setSelectedDate('2026-08-23'));
    await waitFor(() => expect(result.current.summary.totalOrdersCount).toBe(4));

    const s = result.current.summary;
    expect(s.totalDiscountAmount).toBe(60);
    expect(s.totalPointsDiscountAmount).toBe(360);
    expect(s.totalRevenue).toBe(80);
    expect(s.pointsRedemption.totalQuantity).toBe(1);
    expect(s.pointsRedemption.totalDiscountAmount).toBe(s.totalPointsDiscountAmount);
  });

  it('treats a missing or null pointsRedemption as an empty redemption section', async () => {
    vi.spyOn(checkoutService, 'getRecentOrders').mockResolvedValue([]);
    vi.spyOn(checkoutService, 'searchOrderPage').mockResolvedValue({ items: [], page: 1, pageSize: 50, total: 0 });
    vi.spyOn(checkoutService, 'getDailyReport').mockResolvedValue({
      ...emptyDailyReportTotals(taipeiToday()),
      pointsRedemption: null as never,
    });
    const { result } = renderHook(() => useDailyReport());
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.summary.pointsRedemption).toEqual(emptyPointsRedemption());
    expect(normalizePointsRedemption(undefined)).toEqual(emptyPointsRedemption());
    expect(normalizePointsRedemption({ items: 'nope', totalQuantity: 4 })).toEqual(emptyPointsRedemption());
    expect(normalizePointsRedemption({
      items: [
        { productId: 'p', sku: 'A', name: '車', quantity: 2, discountAmount: 720 },
        { sku: 'A', name: '車', quantity: -1, discountAmount: -360 },
      ],
    })).toEqual({
      items: [
        { productId: 'p', sku: 'A', name: '車', quantity: 2, discountAmount: 720, isReturn: false },
        { productId: '', sku: 'A', name: '車', quantity: -1, discountAmount: -360, isReturn: true },
      ],
      redeemedQuantity: 2,
      redeemedDiscountAmount: 720,
      returnedQuantity: -1,
      returnedDiscountAmount: -360,
      totalQuantity: 1,
      totalDiscountAmount: 360,
    });
  });
});

describe('useDailyReport store filter', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    useSessionStore.setState({ storeName: '' });
    useUiStore.setState({ reportsSubTab: 'daily' });
  });

  it('starts with the login store only, payment unrestricted, and sends only the values that are turned on', async () => {
    useSessionStore.setState({ storeName: '奇可門市' });
    const { daily, recent } = stubDailyReportApis([]);
    const { result } = renderHook(() => useDailyReport());

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.storeSelection).toEqual({ kind: 'some', ids: ['奇可門市'] });
    expect(result.current.paymentSelection).toEqual({ kind: 'all' });
    expect(result.current.cashierSelection).toEqual({ kind: 'all' });
    expect(daily).toHaveBeenLastCalledWith({ ...businessDateQuery(taipeiDay(0)), storeName: ['奇可門市'] });
    expect(recent).toHaveBeenLastCalledWith(100, { storeName: ['奇可門市'] });

    act(() => result.current.setStoreSelection({ kind: 'some', ids: ['台南快閃店', '奇可門市'] }));
    await waitFor(() => expect(daily).toHaveBeenCalledTimes(2));
    expect(daily).toHaveBeenLastCalledWith({
      ...businessDateQuery(taipeiDay(0)),
      storeName: ['台南快閃店', '奇可門市'],
    });
    await waitFor(() => expect(recent).toHaveBeenLastCalledWith(100, { storeName: ['台南快閃店', '奇可門市'] }));

    act(() => result.current.setStoreSelection({ kind: 'none' }));
    await waitFor(() => expect(daily).toHaveBeenCalledTimes(3));
    expect(daily).toHaveBeenLastCalledWith({ ...businessDateQuery(taipeiDay(0)), storeName: ['__none__'] });
    await waitFor(() => expect(recent).toHaveBeenLastCalledWith(100, { storeName: ['__none__'] }));
  });

  it('keeps a subset when the date or the login store changes', async () => {
    useSessionStore.setState({ storeName: '奇可門市' });
    const { daily } = stubDailyReportApis([]);
    const { result } = renderHook(() => useDailyReport());
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    act(() => result.current.setStoreSelection({ kind: 'some', ids: ['奇可門市'] }));
    act(() => result.current.setSelectedDate('2026-10-17'));
    act(() => result.current.setPaymentSelection({ kind: 'some', ids: ['cash', 'line_pay'] }));
    await waitFor(() =>
      expect(daily).toHaveBeenLastCalledWith({
        businessDate: '2026-10-17',
        storeName: ['奇可門市'],
        paymentMethod: ['cash', 'line_pay'],
      })
    );

    act(() => useSessionStore.setState({ storeName: '台南快閃店' }));
    await waitFor(() => expect(result.current.storeSelection).toEqual({ kind: 'some', ids: ['奇可門市'] }));
    expect(daily).toHaveBeenLastCalledWith({
      businessDate: '2026-10-17',
      storeName: ['奇可門市'],
      paymentMethod: ['cash', 'line_pay'],
    });
  });

  it('defaults to all stores when there is no login store', async () => {
    const { daily } = stubDailyReportApis([]);
    const { result } = renderHook(() => useDailyReport());
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.storeSelection).toEqual({ kind: 'all' });
    expect(daily).toHaveBeenLastCalledWith(businessDateQuery(taipeiDay(0)));
  });

  it('does not keep another store\'s orders when switching stores fails', async () => {
    useSessionStore.setState({ storeName: '奇可門市' });
    const order = {
      id: 'o1', orderNumber: 'SO-1', createdAt: new Date().toISOString(), totalAmount: 100, discountAmount: 0,
      items: [{ quantity: 1, subtotal: 100 }], payments: [{ type: 'cash', name: '現金', amount: 100 }],
      branchId: '奇可門市',
    };
    const { daily, pages, recent } = stubDailyReportApis([order]);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { result } = renderHook(() => useDailyReport());
    await waitFor(() => expect(result.current.summary.totalOrdersCount).toBe(1));
    expect(result.current.availableDatesWithOrders).toHaveLength(1);

    daily.mockRejectedValue(new Error('STORE_NOT_FOUND'));
    pages.mockRejectedValue(new Error('STORE_NOT_FOUND'));
    recent.mockRejectedValue(new Error('STORE_NOT_FOUND'));
    act(() => result.current.setStoreSelection({ kind: 'some', ids: ['已刪除門市'] }));
    await waitFor(() => expect(result.current.summary.totalOrdersCount).toBe(0));
    await waitFor(() => expect(result.current.availableDatesWithOrders).toEqual([]));
  });
});

describe('useDailyReport infinite scroll', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    useSessionStore.setState({ storeName: '' });
    useUiStore.setState({ reportsSubTab: 'daily' });
  });

  const at = (h: number) => `2026-08-23T${String(h).padStart(2, '0')}:00:00+08:00`;
  const manyOrders = () =>
    Array.from({ length: 51 }, (_, index) => ({
      id: `o${index + 1}`,
      orderNumber: `SO-${index + 1}`,
      createdAt: at(10),
      totalAmount: 100,
      discountAmount: 0,
      items: [{ quantity: 1, subtotal: 100 }],
      payments: [{ type: 'cash', name: '現金', amount: 100 }],
    }));

  it('appends the next page and keeps day totals from the summary API', async () => {
    const { pages } = stubDailyReportApis(manyOrders());
    const { result } = renderHook(() => useDailyReport());
    act(() => result.current.setSelectedDate('2026-08-23'));
    await waitFor(() => expect(result.current.summary.totalOrdersCount).toBe(51));
    expect(result.current.summary.orders).toHaveLength(DAILY_REPORT_PAGE_SIZE);
    expect(result.current.hasMore).toBe(true);
    expect(result.current.pageTotal).toBe(51);
    expect(result.current.summary.totalRevenue).toBe(5100);

    await act(async () => {
      await result.current.loadMore();
    });
    expect(result.current.summary.orders).toHaveLength(51);
    expect(result.current.hasMore).toBe(false);
    expect(result.current.summary.totalOrdersCount).toBe(51);
    expect(result.current.summary.totalRevenue).toBe(5100);
    expect(pages).toHaveBeenLastCalledWith({
      businessDate: '2026-08-23',
      page: 2,
      pageSize: DAILY_REPORT_PAGE_SIZE,
    });
  });

  it('resets to the first page when the date filter changes and ignores a stale next page', async () => {
    const { pages } = stubDailyReportApis(manyOrders());
    let releasePage2: (() => void) | undefined;
    const pending = new Promise<void>((resolve) => {
      releasePage2 = resolve;
    });
    const originalPages = pages.getMockImplementation()!;
    pages.mockImplementation(async (params) => {
      if (params.page === 2) await pending;
      return originalPages(params);
    });

    const { result } = renderHook(() => useDailyReport());
    act(() => result.current.setSelectedDate('2026-08-23'));
    await waitFor(() => expect(result.current.summary.orders).toHaveLength(DAILY_REPORT_PAGE_SIZE));

    let loadMoreDone: Promise<void> | undefined;
    act(() => {
      loadMoreDone = result.current.loadMore();
    });
    act(() => result.current.setSelectedDate('2026-08-22'));
    releasePage2?.();
    await loadMoreDone;
    await waitFor(() =>
      expect(pages).toHaveBeenCalledWith(expect.objectContaining({ businessDate: '2026-08-22', page: 1 })),
    );
    expect(result.current.summary.orders.map((order) => order.id)).not.toContain('o51');
    expect(result.current.summary.orders.length).toBeLessThanOrEqual(DAILY_REPORT_PAGE_SIZE);
  });

  it('re-fetches the already-loaded range after a quiet refresh, without dropping rows', async () => {
    const { pages, daily } = stubDailyReportApis(manyOrders());
    const { result } = renderHook(() => useDailyReport());
    act(() => result.current.setSelectedDate('2026-08-23'));
    await waitFor(() => expect(result.current.summary.orders).toHaveLength(DAILY_REPORT_PAGE_SIZE));
    await act(async () => {
      await result.current.loadMore();
    });
    expect(result.current.summary.orders).toHaveLength(51);
    const listCalls = pages.mock.calls.length;
    const dailyCalls = daily.mock.calls.length;
    await act(async () => {
      await result.current.refreshOrders();
    });
    expect(daily.mock.calls.length).toBeGreaterThan(dailyCalls);
    expect(pages.mock.calls.length).toBeGreaterThanOrEqual(listCalls + 2);
    expect(result.current.summary.orders).toHaveLength(51);
  });
});

describe('payment method labels', () => {
  it('uses one label per type for options, stats and order rows', () => {
    for (const option of PAYMENT_METHOD_OPTIONS) {
      if (option.type === 'all') continue;
      expect(option.label).toBe(PAYMENT_METHOD_LABELS[option.type]);
    }
    // 舊資料或後端帶的 name 不同時，仍顯示統一名稱。
    expect(paymentMethodLabel('line_pay', 'LinePay')).toBe('LINE Pay');
    expect(paymentMethodLabel('credit_card_online', '信用卡(線上)')).toBe('官網刷卡');
    expect(paymentMethodLabel('gift_card', '禮券')).toBe('禮券');
    expect(paymentMethodLabel('gift_card')).toBe('gift_card');
  });
});

describe('reportDiscountSplit', () => {
  it('keeps leftover manual adjustment in 折讓 and caps 點數折抵 at 360 per unit', () => {
    expect(reportDiscountSplit({
      discountAmount: 40,
      pointsDiscountAmount: 400,
      items: [{ originalPrice: 400, unitPrice: 0, quantity: 1, pointsDiscountApplied: true }],
    } as never)).toEqual({ discount: 40, points: 360 });
  });

  it('falls back to stored amounts when line prices have no originalPrice', () => {
    expect(reportDiscountSplit({
      discountAmount: 100,
      pointsDiscountAmount: 360,
      items: [{ quantity: 1, unitPrice: 140, subtotal: 140 }],
    } as never)).toEqual({ discount: 100, points: 360 });
  });

  it('counts an exchange returned line as 折讓 and does not reduce 點數折抵', () => {
    expect(reportDiscountSplit({
      discountAmount: 0,
      pointsDiscountAmount: -360,
      items: [
        { originalPrice: 800, unitPrice: 440, quantity: -1, subtotal: -440, pointsDiscountApplied: true },
        { originalPrice: 350, unitPrice: 350, quantity: 1, subtotal: 350 },
      ],
    } as never)).toEqual({ discount: 440, points: 0 });
  });
});


describe('useDailyReport monthly tab', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    useSessionStore.setState({ storeName: '' });
    useUiStore.setState({ reportsSubTab: 'daily' });
  });

  it('sends month=YYYY-MM and refreshes monthly totals after a quiet reload', async () => {
    expect(monthQuery('2026-06')).toEqual({ month: '2026-06' });
    expect(monthQuery('2026-13')).toBeNull();

    const current = taipeiMonth();
    const previous = shiftYearMonth(current, -1);
    const inMonth = {
      id: 'o1', orderNumber: 'SO-M', createdAt: new Date().toISOString(), totalAmount: 100,
      discountAmount: 0, items: [{ quantity: 1, subtotal: 100 }], payments: [{ type: 'cash', name: '現金', amount: 100 }],
    };
    const { monthly, pages, daily } = stubDailyReportApis([inMonth]);
    const { result } = renderHook(() => useDailyReport());
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(daily).toHaveBeenCalled();

    act(() => result.current.setReportTab('monthly'));
    await waitFor(() => expect(monthly).toHaveBeenCalled());
    expect(result.current.reportTab).toBe('monthly');
    expect(result.current.selectedMonth).toBe(current);
    expect(result.current.periodLabel).toBe(current);
    expect(monthly).toHaveBeenLastCalledWith({ month: current });
    expect(pages).toHaveBeenLastCalledWith({ month: current, page: 1, pageSize: DAILY_REPORT_PAGE_SIZE });

    act(() => result.current.setQuickMonth('previous'));
    await waitFor(() => expect(monthly).toHaveBeenLastCalledWith({ month: previous }));

    const monthCalls = monthly.mock.calls.length;
    await act(async () => {
      await result.current.refreshOrders();
    });
    expect(monthly.mock.calls.length).toBeGreaterThan(monthCalls);
  });

  it('loads a daily points report, then a monthly one from the points screen period', async () => {
    const { daily, monthly } = stubDailyReportApis([]);
    const { result } = renderHook(() => useDailyReport());
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    act(() => result.current.setReportTab('points'));
    await waitFor(() => expect(daily.mock.calls.length).toBeGreaterThan(1));
    expect(daily).toHaveBeenLastCalledWith(expect.objectContaining({ businessDate: taipeiToday() }));

    act(() => result.current.setReportTab('points-monthly'));
    await waitFor(() => expect(monthly).toHaveBeenCalled());
    expect(monthly).toHaveBeenLastCalledWith(expect.objectContaining({ month: taipeiMonth() }));
    expect(result.current.periodLabel).toBe(taipeiMonth());
  });
});

describe('buildPointsRedemption', () => {
  function order(
    id: string,
    payment: 'cash' | 'line_pay',
    items: CheckoutOrder['items'],
  ): CheckoutOrder {
    const total = items.reduce((sum, item) => sum + item.subtotal, 0);
    return {
      id,
      orderNumber: `SO-${id}`,
      cashierId: 'acct-1',
      cashierName: '店員甲',
      status: 'completed',
      items,
      itemsSubtotal: total,
      discountAmount: 0,
      shippingFee: 0,
      totalAmount: total,
      payments: [{ type: payment, name: payment, amount: total }],
      createdAt: '2026-08-23T02:00:00.000Z',
      updatedAt: '2026-08-23T02:00:00.000Z',
    };
  }

  const item = (
    sku: string,
    originalPrice: number,
    quantity: number,
    extra: Partial<CheckoutOrder['items'][number]> = {},
  ): CheckoutOrder['items'][number] => {
    const unitPrice = extra.unitPrice ?? Math.max(0, originalPrice - 360);
    return {
      id: extra.id ?? `oi-${sku}-${quantity}-${unitPrice}`,
      productId: extra.productId ?? `prd-${sku}`,
      sku,
      name: extra.name ?? `車 ${sku}`,
      originalPrice,
      unitPrice,
      quantity,
      subtotal: unitPrice * quantity,
      isManualPrice: false,
      pointsDiscountApplied: true,
      ...extra,
    };
  };

  it('lists a redemption and its return separately, and ignores manual cuts and non-points lines', () => {
    const report = buildPointsRedemption([
      order('sale', 'cash', [
        item('SKU-PTS-A', 500, 2),
        item('SKU-PTS-A', 500, 1, { pointsDiscountApplied: false, unitPrice: 500, subtotal: 500 }),
        item('SKU-PTS-B', 200, 1, { unitPrice: 0, subtotal: 0 }),
        item('SKU-PTS-C', 400, 1, { unitPrice: 0, subtotal: 0, isManualPrice: true }),
      ]),
      order('ret', 'cash', [item('SKU-PTS-A', 500, -1, { unitPrice: 140, subtotal: -140 })]),
      order('sale-d', 'cash', [item('SKU-PTS-D', 500, 1)]),
      order('ret-d', 'cash', [item('SKU-PTS-D', 500, -1, { unitPrice: 140, subtotal: -140 })]),
    ]);

    expect(report).toEqual({
      items: [
        { productId: 'prd-SKU-PTS-A', sku: 'SKU-PTS-A', name: '車 SKU-PTS-A', quantity: 2, discountAmount: 720, isReturn: false },
        { productId: 'prd-SKU-PTS-B', sku: 'SKU-PTS-B', name: '車 SKU-PTS-B', quantity: 1, discountAmount: 200, isReturn: false },
        { productId: 'prd-SKU-PTS-C', sku: 'SKU-PTS-C', name: '車 SKU-PTS-C', quantity: 1, discountAmount: 360, isReturn: false },
        { productId: 'prd-SKU-PTS-D', sku: 'SKU-PTS-D', name: '車 SKU-PTS-D', quantity: 1, discountAmount: 360, isReturn: false },
        { productId: 'prd-SKU-PTS-A', sku: 'SKU-PTS-A', name: '車 SKU-PTS-A', quantity: -1, discountAmount: -360, isReturn: true },
        { productId: 'prd-SKU-PTS-D', sku: 'SKU-PTS-D', name: '車 SKU-PTS-D', quantity: -1, discountAmount: -360, isReturn: true },
      ],
      redeemedQuantity: 5,
      redeemedDiscountAmount: 1640,
      returnedQuantity: -2,
      returnedDiscountAmount: -720,
      totalQuantity: 3,
      totalDiscountAmount: 920,
    });
  });

  it('follows the same payment filter as the points total', () => {
    const orders = [
      order('cash-sale', 'cash', [item('SKU-PAY-CASH', 500, 2)]),
      order('cash-ret', 'cash', [item('SKU-PAY-CASH', 500, -1)]),
      order('line', 'line_pay', [item('SKU-PAY-LINE', 500, 1)]),
    ];
    const cash = buildDailyReportSummary(orders, '2026-08-23', 'cash');
    expect(cash.pointsRedemption).toEqual({
      items: [
        { productId: 'prd-SKU-PAY-CASH', sku: 'SKU-PAY-CASH', name: '車 SKU-PAY-CASH', quantity: 2, discountAmount: 720, isReturn: false },
        { productId: 'prd-SKU-PAY-CASH', sku: 'SKU-PAY-CASH', name: '車 SKU-PAY-CASH', quantity: -1, discountAmount: -360, isReturn: true },
      ],
      redeemedQuantity: 2,
      redeemedDiscountAmount: 720,
      returnedQuantity: -1,
      returnedDiscountAmount: -360,
      totalQuantity: 1,
      totalDiscountAmount: 360,
    });
    expect(cash.pointsRedemption.totalDiscountAmount).toBe(cash.totalPointsDiscountAmount);
    const line = buildDailyReportSummary(orders, '2026-08-23', 'line_pay');
    expect(line.pointsRedemption.items.map((row) => row.sku)).toEqual(['SKU-PAY-LINE']);
    expect(line.pointsRedemption.totalDiscountAmount).toBe(line.totalPointsDiscountAmount);
  });

  it('skips negative points lines inside exchange orders (matching BE #54)', () => {
    const exchange = order('exch', 'cash', [
      item('SKU-EX-RET', 800, -1, { unitPrice: 440, subtotal: -440 }),
      item('SKU-EX-BUY', 500, 1, { unitPrice: 140, subtotal: 140 }),
    ]);
    const report = buildPointsRedemption([exchange]);
    expect(report.items).toEqual([
      { productId: 'prd-SKU-EX-BUY', sku: 'SKU-EX-BUY', name: '車 SKU-EX-BUY', quantity: 1, discountAmount: 360, isReturn: false },
    ]);
    expect(report.returnedQuantity).toBe(0);
    expect(report.totalDiscountAmount).toBe(360);
  });
});

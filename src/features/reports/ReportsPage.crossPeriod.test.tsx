import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { checkoutService, systemService } from '@/services';
import { useSessionStore } from '@/store/sessionStore';
import { useUiStore } from '@/store/uiStore';
import type { CheckoutOrder, OrderPageParams } from '@/types/checkout';
import type { CashierChoice, StoreDto } from '@/types/system';
import { activeAutoLoadObserver, installFakeIntersectionObserver } from '@/test/fakeIntersectionObserver';
import { emptyDailyReportTotals } from './hooks/useDailyReport';
import { ReportsPage } from './ReportsPage';
import { taipeiToday } from '@/utils/date';

function refundOrder(index: number): CheckoutOrder {
  const createdAt = new Date().toISOString();
  return {
    id: `r${index}`,
    orderNumber: `SO-R${index}`,
    cashierId: 'acct-1',
    cashierName: '店員甲',
    status: 'completed',
    kind: 'return',
    businessDate: '2026-11-10',
    items: [
      { id: `oi-r${index}-0`, productId: 'p1', sku: 'SKU-1', name: '模型', quantity: -1, unitPrice: 100, originalPrice: 100, subtotal: -100, isManualPrice: false },
    ],
    itemsSubtotal: -100,
    discountAmount: 0,
    shippingFee: 0,
    totalAmount: -100,
    payments: [{ type: 'cash', name: '現金退款', amount: -100 }],
    branchId: '奇可門市',
    createdAt,
    updatedAt: createdAt,
  };
}

const CROSS = Array.from({ length: 60 }, (_, i) => refundOrder(i + 1));

describe('ReportsPage 跨日／跨月退款區塊', () => {
  let pageCalls: OrderPageParams[] = [];

  beforeEach(() => {
    installFakeIntersectionObserver();
    pageCalls = [];
    useSessionStore.setState({ storeName: '奇可門市' });
    vi.spyOn(systemService, 'listStoreChoices').mockResolvedValue([{ name: '奇可門市' } as StoreDto]);
    vi.spyOn(checkoutService, 'getRecentOrders').mockResolvedValue([]);
    const cross = {
      count: 60,
      returnedQuantity: 60,
      refundAmount: 6000,
      paymentStats: [
        { type: 'cash' as const, label: '現金', count: 50, totalAmount: -5000, percentage: 83.3 },
        { type: 'line_pay' as const, label: 'LINE Pay', count: 10, totalAmount: -1000, percentage: 16.7 },
      ],
    };
    vi.spyOn(checkoutService, 'getDailyReport').mockImplementation(async (params) => ({
      ...emptyDailyReportTotals(params.businessDate),
      crossPeriodRefunds: cross,
    }));
    vi.spyOn(checkoutService, 'getMonthlyReport').mockImplementation(async (params) => {
      const { date: _date, ...totals } = emptyDailyReportTotals(params.month);
      return { ...totals, month: params.month, crossPeriodRefunds: { ...cross, count: 3 } };
    });
    vi.spyOn(checkoutService, 'searchOrderPage').mockImplementation(async (params) => {
      pageCalls.push(params);
      if (!params.crossPeriod) return { items: [], page: params.page, pageSize: params.pageSize, total: 0 };
      const start = (params.page - 1) * params.pageSize;
      return { items: CROSS.slice(start, start + params.pageSize), page: params.page, pageSize: params.pageSize, total: CROSS.length };
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    useSessionStore.setState({ storeName: '' });
    useUiStore.setState({ reportsSubTab: 'daily' });
  });

  it('日報另列跨日退款與付款拆分，展開後依辦理日查明細並捲到底自動載入', async () => {
    render(<ReportsPage />);
    const panel = await screen.findByTestId('cross-period-refunds');
    expect(within(panel).getByText('跨日退款')).toBeInTheDocument();
    expect(within(panel).getByText('60 單 / 60 件')).toBeInTheDocument();
    expect(within(panel).getByTestId('cross-period-refund-amount')).toHaveTextContent('6,000');
    const payments = within(panel).getByTestId('cross-period-payments');
    expect(payments).toHaveTextContent('現金');
    expect(payments).toHaveTextContent('LINE Pay');
    // 收合時不查明細
    expect(pageCalls.some((p) => p.crossPeriod)).toBe(false);

    fireEvent.click(within(panel).getByTestId('cross-period-toggle'));
    await waitFor(() => expect(within(panel).getAllByTestId('cross-period-row')).toHaveLength(50));
    const first = pageCalls.find((p) => p.crossPeriod);
    expect(first).toMatchObject({ processedDate: taipeiToday(), crossPeriod: true, storeName: ['奇可門市'], page: 1, pageSize: 50 });
    expect(first).not.toHaveProperty('businessDate');
    expect(within(panel).getByTestId('cross-period-load-progress')).toHaveTextContent('已載入 50 / 60 筆');
    expect(within(panel).getAllByTestId('cross-period-business-date')[0]).toHaveTextContent('2026-11-10');

    act(() => activeAutoLoadObserver().fire());
    await waitFor(() => expect(within(panel).getAllByTestId('cross-period-row')).toHaveLength(60));
    expect(pageCalls.filter((p) => p.crossPeriod).map((p) => p.page)).toEqual([1, 2]);
    expect(within(panel).queryByTestId('cross-period-load-progress')).toBeNull();
  });

  it('月報顯示跨月退款並用 processedMonth 查明細', async () => {
    useUiStore.setState({ reportsSubTab: 'monthly' });
    render(<ReportsPage />);
    const panel = await screen.findByTestId('cross-period-refunds');
    expect(within(panel).getByText('跨月退款')).toBeInTheDocument();
    fireEvent.click(within(panel).getByTestId('cross-period-toggle'));
    await waitFor(() => expect(pageCalls.some((p) => p.crossPeriod)).toBe(true));
    expect(pageCalls.find((p) => p.crossPeriod)).toMatchObject({ processedMonth: taipeiToday().slice(0, 7), crossPeriod: true });
  });

  it('沒有跨期退款時不顯示區塊', async () => {
    vi.mocked(checkoutService.getDailyReport).mockImplementation(async (params) => emptyDailyReportTotals(params.businessDate));
    render(<ReportsPage />);
    await waitFor(() => expect(checkoutService.getDailyReport).toHaveBeenCalled());
    await screen.findByText(/查無符合條件/);
    expect(screen.queryByTestId('cross-period-refunds')).toBeNull();
  });

  it('延遲載入相同的收銀員清單時，不重新載入已展開的跨期退款', async () => {
    const cashiers: CashierChoice[] = [
      { id: useSessionStore.getState().cashierId, email: 'a@example.com' },
      { id: 'other-cashier', email: 'b@example.com' },
    ];
    let releaseSecond: () => void = () => {};
    const second = new Promise<CashierChoice[]>((resolve) => {
      releaseSecond = () => resolve(cashiers);
    });
    vi.spyOn(systemService, 'listCashierChoices')
      .mockResolvedValueOnce(cashiers)
      .mockImplementationOnce(() => second);

    render(<ReportsPage />);
    const panel = await screen.findByTestId('cross-period-refunds');
    fireEvent.click(within(panel).getByTestId('cross-period-toggle'));
    await waitFor(() => expect(within(panel).getAllByTestId('cross-period-row')).toHaveLength(50));
    act(() => activeAutoLoadObserver().fire());
    await waitFor(() => expect(within(panel).getAllByTestId('cross-period-row')).toHaveLength(60));
    const dailyCalls = vi.mocked(checkoutService.getDailyReport).mock.calls.length;

    await act(async () => {
      releaseSecond();
      await second;
    });

    expect(vi.mocked(checkoutService.getDailyReport).mock.calls.length).toBe(dailyCalls);
    expect(screen.getByTestId('cross-period-refunds')).toBe(panel);
    expect(within(panel).getAllByTestId('cross-period-row')).toHaveLength(60);
    expect(pageCalls.filter((p) => p.crossPeriod).map((p) => p.page)).toEqual([1, 2]);
  });

});

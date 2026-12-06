import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import type { CheckoutOrder } from '@/types/checkout';
import type { DailyReportSummary } from '@/types/report';
import {
  activeAutoLoadObserver,
  installFakeIntersectionObserver,
  noActiveAutoLoadObserver,
} from '@/test/fakeIntersectionObserver';
import { DailyReportTable } from './DailyReportTable';
import { emptyDailyReportTotals } from '../hooks/useDailyReport';

function order(index: number): CheckoutOrder {
  const createdAt = '2026-08-23T10:00:00+08:00';
  return {
    id: `o${index}`,
    orderNumber: `SO-${index}`,
    cashierId: 'acct-1',
    cashierName: '店員甲',
    status: 'completed',
    items: [
      {
        productId: 'p1',
        sku: 'SKU-1',
        name: '模型',
        quantity: 1,
        unitPrice: 100,
        originalPrice: 100,
        subtotal: 100,
        isManualPrice: false,
      },
    ],
    itemsSubtotal: 100,
    discountAmount: 0,
    shippingFee: 0,
    totalAmount: 100,
    payments: [{ type: 'cash', name: '現金', amount: 100 }],
    createdAt,
    updatedAt: createdAt,
  };
}

function summary(orders: CheckoutOrder[]): DailyReportSummary {
  return {
    ...emptyDailyReportTotals('2026-08-23'),
    totalOrdersCount: 70,
    totalRevenue: 7000,
    totalSoldQuantity: 70,
    orders,
  };
}

describe('DailyReportTable auto-load', () => {
  beforeEach(() => {
    installFakeIntersectionObserver();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('shows loaded progress next to the total pill, appends on scroll, and hides progress when complete', async () => {
    const onLoadMore = vi.fn();
    const first = Array.from({ length: 50 }, (_, index) => order(index + 1));
    const { rerender } = render(
      <DailyReportTable
        orders={first}
        summary={summary(first)}
        selectedDate="2026-08-23"
        selectedPaymentMethod="all"
        availableDates={[]}
        onSelectDate={vi.fn()}
        pageTotal={70}
        hasMore
        onLoadMore={onLoadMore}
      />,
    );

    expect(screen.getByText('共 70 筆紀錄')).toBeInTheDocument();
    expect(screen.getByTestId('report-load-progress')).toHaveTextContent('已載入 50 / 70 筆');
    expect(screen.queryByRole('button', { name: '上一頁' })).toBeNull();
    expect(screen.queryByTestId('daily-report-pager')).toBeNull();
    expect(activeAutoLoadObserver().options?.root).toBe(screen.getByTestId('daily-report-scroll'));

    act(() => activeAutoLoadObserver().fire());
    expect(onLoadMore).toHaveBeenCalledTimes(1);

    const all = Array.from({ length: 70 }, (_, index) => order(index + 1));
    rerender(
      <DailyReportTable
        orders={all}
        summary={summary(all)}
        selectedDate="2026-08-23"
        selectedPaymentMethod="all"
        availableDates={[]}
        onSelectDate={vi.fn()}
        pageTotal={70}
        hasMore={false}
        onLoadMore={onLoadMore}
      />,
    );
    expect(screen.getByText('共 70 筆紀錄')).toBeInTheDocument();
    expect(screen.queryByTestId('report-load-progress')).toBeNull();
    expect(noActiveAutoLoadObserver()).toBe(true);
  });

  it('hides progress when the first page already has every row, and shows retry after a failed load', async () => {
    const onLoadMore = vi.fn();
    const few = [order(1), order(2), order(3), order(4), order(5)];
    const { rerender } = render(
      <DailyReportTable
        orders={few}
        summary={{ ...summary(few), totalOrdersCount: 5 }}
        selectedDate="2026-08-23"
        selectedPaymentMethod="all"
        availableDates={[]}
        onSelectDate={vi.fn()}
        pageTotal={5}
        hasMore={false}
        onLoadMore={onLoadMore}
      />,
    );
    expect(screen.getByText('共 5 筆紀錄')).toBeInTheDocument();
    expect(screen.queryByTestId('report-load-progress')).toBeNull();

    const first = Array.from({ length: 50 }, (_, index) => order(index + 1));
    rerender(
      <DailyReportTable
        orders={first}
        summary={summary(first)}
        selectedDate="2026-08-23"
        selectedPaymentMethod="all"
        availableDates={[]}
        onSelectDate={vi.fn()}
        pageTotal={70}
        hasMore
        loadMoreFailed
        onLoadMore={onLoadMore}
      />,
    );
    expect(screen.getByRole('button', { name: '重試' })).toBeInTheDocument();
    expect(noActiveAutoLoadObserver()).toBe(true);
  });
});

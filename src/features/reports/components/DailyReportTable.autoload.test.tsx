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
import { formatDateTime } from '@/utils/date';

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
        id: `oi-o${index}-0`,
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

  it('shows how many rows are loaded, appends on scroll, and keeps the count when complete', async () => {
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

    expect(screen.queryByText('共 70 筆紀錄')).toBeNull();
    expect(screen.getByTestId('report-list-heading')).toHaveTextContent('訂單共 70 筆');
    expect(screen.getByTestId('report-list-heading')).toHaveTextContent('銷售 70 筆');
    expect(screen.getByTestId('report-list-heading')).toHaveTextContent('退貨 0 筆');
    expect(screen.getByTestId('report-load-progress')).toHaveTextContent('已載入 50 / 70 筆');
    expect(screen.getByTestId('report-load-progress')).toHaveClass('ml-auto');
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
    expect(screen.queryByText('共 70 筆紀錄')).toBeNull();
    expect(screen.getByTestId('report-list-heading')).toHaveTextContent('明細清單');
    expect(screen.queryByTestId('report-load-progress')).toBeNull();
    expect(noActiveAutoLoadObserver()).toBe(true);
  });

  it('shows a full first page as loaded, and shows retry after a failed load', async () => {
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
    expect(screen.queryByText('共 5 筆紀錄')).toBeNull();
    expect(screen.getByTestId('report-list-heading')).toHaveTextContent('訂單共 5 筆');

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

  it('hides 正常完成 and summarizes the item list only past three items', () => {
    const line = (name: string) => ({
      id: `oi-${name}`,
      productId: name,
      sku: name,
      name,
      quantity: 1,
      unitPrice: 100,
      originalPrice: 100,
      subtotal: 100,
      isManualPrice: false,
    });
    const three = order(1);
    three.items = [line('甲'), line('乙'), line('丙')];
    const four = order(2);
    four.status = 'refunded';
    four.items = [line('丁'), line('戊'), line('己'), line('庚')];
    render(
      <DailyReportTable
        orders={[three, four]}
        summary={summary([three, four])}
        selectedDate="2026-08-23"
        selectedPaymentMethod="all"
        availableDates={[]}
        onSelectDate={vi.fn()}
      />,
    );
    expect(screen.queryByText('正常完成')).toBeNull();
    expect(screen.getByText('已全額退款')).toBeInTheDocument();
    expect(screen.getByText('丙')).toBeInTheDocument();
    expect(screen.queryByText('…等共 3 項品項')).toBeNull();
    expect(screen.getByText('丁')).toBeInTheDocument();
    expect(screen.getByText('戊')).toBeInTheDocument();
    expect(screen.queryByText('己')).toBeNull();
    expect(screen.getByText('…等共 4 項品項')).toBeInTheDocument();
  });

  it('shows MM-DD and the clock on one line for monthly rows, and only the clock on daily rows', () => {
    const row = order(1);
    const [orderDate, clock] = formatDateTime(row.createdAt).split(' ');
    const { rerender } = render(
      <DailyReportTable
        orders={[row]}
        summary={summary([row])}
        selectedDate="2026-08"
        periodKind="month"
        selectedPaymentMethod="all"
        availableDates={[]}
        onSelectDate={vi.fn()}
      />,
    );
    expect(screen.getByText(`${orderDate.slice(5)} ${clock}`)).toBeInTheDocument();
    expect(screen.queryByText(orderDate)).toBeNull();

    rerender(
      <DailyReportTable
        orders={[row]}
        summary={summary([row])}
        selectedDate="2026-08-23"
        periodKind="day"
        selectedPaymentMethod="all"
        availableDates={[]}
        onSelectDate={vi.fn()}
      />,
    );
    expect(screen.getByText(clock)).toBeInTheDocument();
    expect(screen.queryByText(orderDate.slice(5))).toBeNull();
  });
});

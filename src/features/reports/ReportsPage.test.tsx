import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { systemService } from '@/services';
import { useSessionStore } from '@/store/sessionStore';
import { useUiStore } from '@/store/uiStore';
import type { CheckoutOrder } from '@/types/checkout';
import type { StoreDto } from '@/types/system';
import { ReportsPage } from './ReportsPage';
import { shiftYearMonth, taipeiMonth } from '@/utils/date';
import { stubDailyReportApis } from './test/stubDailyReportApis';

const store = (name: string) => ({ name }) as StoreDto;

function order(id: string, branchName: string, branchId = branchName): CheckoutOrder {
  const createdAt = new Date().toISOString();
  return {
    id,
    orderNumber: `SO-${id}`,
    cashierId: 'acct-1',
    cashierName: '店員甲',
    status: 'completed',
    items: [{ id: `oi-${id}-0`, productId: 'p1', sku: 'SKU-1', name: '模型', quantity: 1, unitPrice: 100, originalPrice: 100, subtotal: 100 }],
    itemsSubtotal: 100,
    discountAmount: 0,
    shippingFee: 0,
    totalAmount: 100,
    payments: [{ type: 'cash', name: '現金', amount: 100 }],
    branchId,
    branchName,
    createdAt,
    updatedAt: createdAt,
  } as CheckoutOrder;
}

describe('ReportsPage store buttons', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    useSessionStore.setState({ storeName: '' });
    useUiStore.setState({ reportsSubTab: 'daily' });
  });

  it('puts 所有門市 first, starts on the login store, and shows the store column until only one store stays on', async () => {
    useSessionStore.setState({ storeName: '奇可門市' });
    vi.spyOn(systemService, 'listStoreChoices').mockResolvedValue([store('台南快閃店'), store('奇可門市')]);
    const { daily } = stubDailyReportApis([
      order('a', '奇可門市'),
      order('b', '台南快閃店'),
      order('c', '台北旗艦店', 'branch-store'),
    ]);

    render(<ReportsPage />);
    const tabs = screen.getByTestId('report-store-tabs');
    await waitFor(() =>
      expect(within(tabs).getAllByRole('button').map((button) => button.textContent)).toEqual([
        '所有門市',
        '奇可門市',
        '台南快閃店',
      ])
    );
    // 預設只選登入門市。
    expect(within(tabs).getByRole('button', { name: '所有門市' })).toHaveAttribute('aria-pressed', 'false');
    expect(within(tabs).getByRole('button', { name: '奇可門市' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(tabs).getByRole('button', { name: '台南快閃店' })).toHaveAttribute('aria-pressed', 'false');
    await screen.findByText('SO-a');
    expect(screen.queryByRole('columnheader', { name: '門市' })).toBeNull();
    expect(daily).toHaveBeenLastCalledWith(expect.objectContaining({ storeName: ['奇可門市'] }));
    expect(screen.queryByText('SO-b')).toBeNull();

    fireEvent.click(within(tabs).getByRole('button', { name: '所有門市' }));
    await screen.findByText('SO-b');
    expect(within(tabs).getByRole('button', { name: '所有門市' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('columnheader', { name: '門市' })).toBeInTheDocument();
    expect(daily).toHaveBeenLastCalledWith(expect.not.objectContaining({ storeName: expect.anything() }));
    // 對不到現有門市的舊訂單門市留空，不顯示 branchName / branchId。
    expect(screen.getAllByTestId('report-order-store').map((cell) => cell.textContent).sort()).toEqual(['', '台南快閃店', '奇可門市']);
    expect(screen.queryByText(/台北旗艦店|branch-store/)).toBeNull();

    // 「所有門市」已全選時再按不會變成全空。
    fireEvent.click(within(tabs).getByRole('button', { name: '所有門市' }));
    expect(within(tabs).getByRole('button', { name: '所有門市' })).toHaveAttribute('aria-pressed', 'true');
    expect(await screen.findByText('SO-b')).toBeInTheDocument();

    // 全選時按奇可門市，改成只選奇可門市。
    fireEvent.click(within(tabs).getByRole('button', { name: '奇可門市' }));
    await waitFor(() => expect(screen.queryByRole('columnheader', { name: '門市' })).toBeNull());
    expect(within(tabs).getByRole('button', { name: '所有門市' })).toHaveAttribute('aria-pressed', 'false');
    expect(within(tabs).getByRole('button', { name: '台南快閃店' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByText('SO-a')).toBeInTheDocument();
    expect(screen.queryByText('SO-b')).toBeNull();

    // 只有兩間門市：再加上台南快閃店就等於全選。
    fireEvent.click(within(tabs).getByRole('button', { name: '台南快閃店' }));
    await screen.findByText('SO-b');
    expect(screen.getByRole('columnheader', { name: '門市' })).toBeInTheDocument();
    expect(within(tabs).getByRole('button', { name: '所有門市' })).toHaveAttribute('aria-pressed', 'true');

    // 全選時按台南快閃店，改成只選台南快閃店。
    fireEvent.click(within(tabs).getByRole('button', { name: '台南快閃店' }));
    await waitFor(() => expect(screen.queryByRole('columnheader', { name: '門市' })).toBeNull());
    expect(within(tabs).getByRole('button', { name: '台南快閃店' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(tabs).getByRole('button', { name: '奇可門市' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByText('SO-a')).toBeNull();
    expect(screen.getByText('SO-b')).toBeInTheDocument();

    // 取消最後一個時回到全選，不會變成全空。
    fireEvent.click(within(tabs).getByRole('button', { name: '台南快閃店' }));
    await screen.findByText('SO-a');
    expect(within(tabs).getByRole('button', { name: '所有門市' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('SO-b')).toBeInTheDocument();

    fireEvent.click(within(tabs).getByRole('button', { name: '台南快閃店' }));
    await waitFor(() => expect(screen.queryByRole('columnheader', { name: '門市' })).toBeNull());
    expect(screen.getByText('SO-b')).toBeInTheDocument();

    const rowOf = (orderNumber: string) => screen.getByText(orderNumber).closest('tr') as HTMLElement;
    fireEvent.click(within(rowOf('SO-b')).getByRole('button', { name: '查看明細' }));
    expect(await screen.findByTestId('order-detail-store')).toHaveTextContent('台南快閃店');
  });

  it('leaves the store blank in the detail popup for an order of an unknown store', async () => {
    useSessionStore.setState({ storeName: '' });
    useUiStore.setState({ reportsSubTab: 'daily' });
    vi.spyOn(systemService, 'listStoreChoices').mockResolvedValue([store('奇可門市')]);
    stubDailyReportApis([order('c', '台北旗艦店', 'branch-store')]);

    render(<ReportsPage />);
    await screen.findByText('SO-c');
    fireEvent.click(screen.getByRole('button', { name: '查看明細' }));
    expect(await screen.findByText(/銷售時間：/)).toBeInTheDocument();
    expect(screen.queryByTestId('order-detail-store')).toBeNull();
    expect(screen.queryByText(/台北旗艦店|branch-store/)).toBeNull();
  });
});

describe('ReportsPage 點數折抵', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    useSessionStore.setState({ storeName: '' });
    useUiStore.setState({ reportsSubTab: 'daily' });
  });

  it('shows 點數折抵 before 折讓 as positive add-backs on the strip, order row and totals', async () => {
    useSessionStore.setState({ storeName: '' });
    useUiStore.setState({ reportsSubTab: 'daily' });
    vi.spyOn(systemService, 'listStoreChoices').mockResolvedValue([store('奇可門市')]);
    const createdAt = new Date().toISOString();
    stubDailyReportApis([
      {
        id: 'p1',
        orderNumber: 'SO-points',
        cashierId: 'acct-1',
        cashierName: '店員甲',
        status: 'completed',
        items: [
          {
            id: 'oi-points-0',
            productId: 'p1',
            sku: 'SKU-1',
            name: '模型',
            quantity: 1,
            unitPrice: 0,
            originalPrice: 400,
            subtotal: 0,
            pointsDiscountApplied: true,
          },
        ],
        itemsSubtotal: 0,
        discountAmount: 40,
        pointsDiscountAmount: 360,
        shippingFee: 0,
        totalAmount: 0,
        payments: [{ type: 'cash', name: '現金', amount: 0 }],
        branchId: '奇可門市',
        branchName: '奇可門市',
        createdAt,
        updatedAt: createdAt,
      } as CheckoutOrder,
    ]);

    render(<ReportsPage />);
    await screen.findByText('SO-points');

    const orderRow = screen.getByText('SO-points').closest('tr') as HTMLElement;
    expect(within(orderRow).getByText('點數折抵').nextElementSibling).toHaveClass('text-cyan-300');
    expect(within(orderRow).getByText('點數折抵').parentElement).toHaveTextContent('點數折抵 NT$ 360');
    expect(within(orderRow).getByText('折讓').nextElementSibling).toHaveClass('text-cyan-300');
    expect(within(orderRow).getByText('折讓').parentElement).toHaveTextContent('折讓 NT$ 40');

    const totals = screen.getByTestId('report-settlement');
    expect(within(totals).getByText('總營業額').nextElementSibling).toHaveClass('text-cyan-300');
    expect(within(totals).queryByText(/實收淨額/)).toBeNull();
    expect(within(totals).getByText('點數折抵').nextElementSibling).toHaveClass('text-amber-400');
    expect(within(totals).getByText('點數折抵').parentElement).toHaveTextContent('點數折抵 NT$ 360');
    expect(within(totals).getByText('折讓').nextElementSibling).toHaveClass('text-amber-400');
    expect(within(totals).getByText('折讓').parentElement).toHaveTextContent('折讓 NT$ 40');
  });

  it('shows a net markup day as 折讓 −NT$ 40 instead of 0', async () => {
    useSessionStore.setState({ storeName: '' });
    useUiStore.setState({ reportsSubTab: 'daily' });
    vi.spyOn(systemService, 'listStoreChoices').mockResolvedValue([store('奇可門市')]);
    const createdAt = new Date().toISOString();
    stubDailyReportApis([
      {
        id: 'm1',
        orderNumber: 'SO-markup',
        cashierId: 'acct-1',
        cashierName: '店員甲',
        status: 'completed',
        items: [
          {
            id: 'oi-markup-0',
            productId: 'p1',
            sku: 'SKU-1',
            name: '模型',
            quantity: 1,
            unitPrice: 140,
            originalPrice: 100,
            isManualPrice: true,
            subtotal: 140,
          },
        ],
        itemsSubtotal: 140,
        discountAmount: -40,
        shippingFee: 0,
        totalAmount: 140,
        payments: [{ type: 'cash', name: '現金', amount: 140 }],
        branchId: '奇可門市',
        branchName: '奇可門市',
        createdAt,
        updatedAt: createdAt,
      } as CheckoutOrder,
    ]);

    render(<ReportsPage />);
    await screen.findByText('SO-markup');

    const orderRow = screen.getByText('SO-markup').closest('tr') as HTMLElement;
    expect(within(orderRow).getByText('折讓').parentElement).toHaveTextContent('折讓 −NT$ 40');
    expect(within(orderRow).getByText('−NT$ 40')).toHaveClass('text-cyan-300');
    expect(within(orderRow).queryByText(/點數折抵/)).toBeNull();

    const totals = screen.getByTestId('report-settlement');
    expect(within(totals).getByText('折讓').parentElement).toHaveTextContent('折讓 −NT$ 40');
    expect(within(totals).getByText('−NT$ 40')).toHaveClass('text-amber-400');
    expect(within(totals).getByTestId('points-discount-footer-link')).toHaveTextContent('點數折抵 NT$ 0');
    fireEvent.click(within(totals).getByTestId('points-discount-footer-link'));
    expect(await screen.findByTestId('points-redemption-report')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '營運報表' })).toBeInTheDocument();
  });
});


describe('ReportsPage 月報表', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    useSessionStore.setState({ storeName: '' });
    useUiStore.setState({ reportsSubTab: 'daily' });
  });

  it('switches to the monthly tab, loads the current Taipei month, and shows monthly totals', async () => {
    useSessionStore.setState({ storeName: '奇可門市' });
    vi.spyOn(systemService, 'listStoreChoices').mockResolvedValue([store('奇可門市')]);
    const thisMonth = order('m1', '奇可門市');
    const lastMonthDay = new Date(`${taipeiMonth()}-01T00:00:00+08:00`);
    lastMonthDay.setUTCMonth(lastMonthDay.getUTCMonth() - 1);
    const previous = {
      ...order('m0', '奇可門市'),
      createdAt: new Date(Date.UTC(lastMonthDay.getUTCFullYear(), lastMonthDay.getUTCMonth(), 15, 4, 0, 0)).toISOString(),
    };
    const { monthly, pages, daily } = stubDailyReportApis([thisMonth, previous]);

    render(<ReportsPage />);
    await screen.findByText('SO-m1');
    expect(screen.getByRole('heading', { name: '營運報表' })).toBeInTheDocument();
    expect(daily).toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: '月報表' }));
    await waitFor(() => expect(monthly).toHaveBeenCalled());
    expect(screen.getByRole('heading', { name: '營運報表' })).toBeInTheDocument();
    expect(screen.getByText('明細清單')).toBeInTheDocument();
    expect(screen.getByTestId('report-settlement')).toHaveTextContent(taipeiMonth());
    expect(screen.getByRole('button', { name: '選擇結算月份' })).toHaveTextContent(taipeiMonth());
    expect(document.querySelector('input[type="month"]')).toBeNull();
    expect(monthly).toHaveBeenLastCalledWith(expect.objectContaining({ month: taipeiMonth() }));
    expect(monthly).toHaveBeenLastCalledWith(expect.objectContaining({ storeName: ['奇可門市'] }));
    expect(pages).toHaveBeenLastCalledWith(expect.objectContaining({ month: taipeiMonth(), page: 1 }));
    expect(pages).toHaveBeenLastCalledWith(expect.objectContaining({ storeName: ['奇可門市'] }));
    expect(screen.getByText('SO-m1')).toBeInTheDocument();
    expect(screen.queryByText('SO-m0')).toBeNull();
    expect(screen.getByTestId('export-monthly-report')).toBeInTheDocument();
    expect(screen.queryByTestId('export-daily-report')).toBeNull();
    expect(screen.queryByText('結帳紀錄與收支加總')).toBeNull();
    expect(screen.queryByText('結帳日報表、各付款管道營收明細、現金流水加總與退貨件數彙整')).toBeNull();
  });

  it('changes month with side arrows and keeps 本月 / 上月 shortcuts', async () => {
    useSessionStore.setState({ storeName: '奇可門市' });
    vi.spyOn(systemService, 'listStoreChoices').mockResolvedValue([store('奇可門市')]);
    const { monthly } = stubDailyReportApis([order('m1', '奇可門市')]);

    render(<ReportsPage />);
    fireEvent.click(screen.getByRole('button', { name: '月報表' }));
    await waitFor(() => expect(monthly).toHaveBeenCalled());

    fireEvent.click(screen.getByRole('button', { name: '下個月' }));
    await waitFor(() =>
      expect(monthly).toHaveBeenCalledWith(expect.objectContaining({ month: shiftYearMonth(taipeiMonth(), 1) })),
    );
    expect(screen.getByRole('button', { name: '選擇結算月份' })).toHaveTextContent(shiftYearMonth(taipeiMonth(), 1));

    fireEvent.click(screen.getByRole('button', { name: '本月' }));
    await waitFor(() =>
      expect(monthly).toHaveBeenCalledWith(expect.objectContaining({ month: taipeiMonth() })),
    );
    fireEvent.click(screen.getByRole('button', { name: '上月' }));
    await waitFor(() =>
      expect(monthly).toHaveBeenCalledWith(expect.objectContaining({ month: shiftYearMonth(taipeiMonth(), -1) })),
    );
  });

  it('wraps the store and payment filter rows instead of scrolling sideways', async () => {
    useSessionStore.setState({ storeName: '奇可門市' });
    vi.spyOn(systemService, 'listStoreChoices').mockResolvedValue([store('奇可門市')]);
    stubDailyReportApis([order('m1', '奇可門市')]);
    render(<ReportsPage />);
    const storeTabs = screen.getByTestId('report-store-tabs');
    expect(storeTabs.className).toContain('flex-wrap');
    expect(storeTabs.className).not.toContain('overflow-x-auto');
    const paymentTabs = screen.getByTestId('report-payment-tabs');
    expect(paymentTabs.className).toContain('flex-wrap');
    expect(paymentTabs.className).not.toContain('overflow-x-auto');
  });

  it('keeps store and period filters as wrap-as-groups with the period aligned right and no divider', async () => {
    useSessionStore.setState({ storeName: '奇可門市' });
    vi.spyOn(systemService, 'listStoreChoices').mockResolvedValue([store('奇可門市')]);
    stubDailyReportApis([order('m1', '奇可門市')]);
    render(<ReportsPage />);

    const row = screen.getByTestId('report-store-period-filters');
    expect(row.className).toContain('grid-cols-1');
    expect(row.className).toContain('lg:grid-cols-[minmax(0,1fr)_auto]');
    expect(screen.queryByTestId('report-filter-divider')).toBeNull();
    expect(screen.getByTestId('report-store-filter-group')).toBeInTheDocument();
    expect(screen.getByTestId('report-period-filter-group')).toBeInTheDocument();
    expect(screen.queryByText('結帳紀錄與收支加總')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: '月報表' }));
    expect(screen.getByRole('heading', { name: '營運報表' })).toBeInTheDocument();
    expect(screen.queryByTestId('report-filter-divider')).toBeNull();
    expect(screen.getByTestId('report-store-period-filters').className).toContain('lg:grid-cols-[minmax(0,1fr)_auto]');
    expect(screen.getByTestId('report-period-filter-group')).toHaveTextContent('結算月份');
  });
});

describe('ReportsPage cashier buttons', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    useSessionStore.setState({ storeName: '' });
    useUiStore.setState({ reportsSubTab: 'daily' });
  });

  it('shows a display name when set, otherwise the email, and keeps only that cashier', async () => {
    useSessionStore.setState({ storeName: '奇可門市' });
    vi.spyOn(systemService, 'listStoreChoices').mockResolvedValue([store('奇可門市')]);
    vi.spyOn(systemService, 'listCashierChoices').mockResolvedValue([
      { id: 'acct-b', email: 'clerk@example.com', name: '   ' },
      { id: 'acct-a', email: 'cashier@example.com', name: '店長' },
    ]);
    const mine = order('a', '奇可門市');
    const theirs = { ...order('b', '奇可門市'), cashierId: 'acct-b' };
    const { daily, monthly } = stubDailyReportApis([mine, theirs]);

    render(<ReportsPage />);
    const tabs = screen.getByTestId('report-cashier-tabs');
    await waitFor(() =>
      expect(within(tabs).getAllByRole('button').map((button) => button.textContent)).toEqual([
        '所有收銀員',
        '店長',
        'clerk@example.com',
      ])
    );
    expect(within(tabs).getByRole('button', { name: '所有收銀員' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(tabs).getByRole('button', { name: 'clerk@example.com' })).toHaveAttribute('aria-pressed', 'true');
    await screen.findByText('SO-a');
    expect(screen.getByText('SO-b')).toBeInTheDocument();

    // 全選時按「所有收銀員」不會變成全空。
    fireEvent.click(within(tabs).getByRole('button', { name: '所有收銀員' }));
    expect(within(tabs).getByRole('button', { name: 'clerk@example.com' })).toHaveAttribute('aria-pressed', 'true');
    // 全選時按某一個收銀員，改成只選那一個。
    fireEvent.click(within(tabs).getByRole('button', { name: 'clerk@example.com' }));
    await waitFor(() => expect(screen.queryByText('SO-a')).toBeNull());
    expect(screen.getByText('SO-b')).toBeInTheDocument();
    expect(daily).toHaveBeenLastCalledWith(expect.objectContaining({ cashierId: ['acct-b'] }));
    expect(daily).toHaveBeenLastCalledWith(expect.objectContaining({ storeName: ['奇可門市'] }));

    fireEvent.click(screen.getByRole('button', { name: '月報表' }));
    await waitFor(() => expect(monthly).toHaveBeenLastCalledWith(expect.objectContaining({ cashierId: ['acct-b'] })));
    expect(screen.queryByText('SO-a')).toBeNull();
    expect(screen.getByText('SO-b')).toBeInTheDocument();
  });
});

describe('ReportsPage 點數兌換報表', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    useSessionStore.setState({ storeName: '' });
    useUiStore.setState({ reportsSubTab: 'daily' });
  });

  function redeemed(id: string, items: CheckoutOrder['items'], totalAmount: number): CheckoutOrder {
    const createdAt = new Date().toISOString();
    return {
      id,
      orderNumber: `SO-${id}`,
      cashierId: 'acct-1',
      cashierName: '店員甲',
      status: totalAmount < 0 ? 'refunded' : 'completed',
      items,
      itemsSubtotal: totalAmount,
      discountAmount: 0,
      shippingFee: 0,
      totalAmount,
      payments: [{ type: 'cash', name: totalAmount < 0 ? '現金退款' : '現金', amount: totalAmount }],
      branchId: '奇可門市',
      branchName: '奇可門市',
      createdAt,
      updatedAt: createdAt,
    };
  }

  it('keeps redemptions and returns on their own screens, and the points total opens that screen', async () => {
    useSessionStore.setState({ storeName: '' });
    vi.spyOn(systemService, 'listStoreChoices').mockResolvedValue([store('奇可門市')]);
    stubDailyReportApis([
      redeemed('sale', [
        {
          id: 'oi-sale-0',
          productId: 'prd-hidden-a',
          sku: 'SKU-PTS-A',
          name: '車A',
          quantity: 2,
          originalPrice: 500,
          unitPrice: 140,
          subtotal: 280,
          isManualPrice: false,
          pointsDiscountApplied: true,
        },
      ], 280),
      redeemed('ret', [
        {
          id: 'oi-ret-0',
          productId: 'prd-hidden-a',
          sku: 'SKU-PTS-A',
          name: '車A',
          quantity: -1,
          originalPrice: 500,
          unitPrice: 140,
          subtotal: -140,
          isManualPrice: false,
          pointsDiscountApplied: true,
        },
      ], -140),
    ]);

    render(<ReportsPage />);
    await screen.findByText('SO-sale');
    const tabs = screen.getByTestId('report-period-tabs');
    expect(within(tabs).getByRole('button', { name: '日報表' })).toBeInTheDocument();
    expect(within(tabs).getByRole('button', { name: '月報表' })).toBeInTheDocument();
    expect(within(tabs).getByRole('button', { name: '點數兌換日報表' })).toBeInTheDocument();
    expect(within(tabs).getByRole('button', { name: '點數兌換月報表' })).toBeInTheDocument();
    expect(screen.queryByTestId('points-period-tabs')).toBeNull();
    expect(screen.queryByTestId('points-redemption-report')).toBeNull();

    // 全選時按某一付款方式會改成「只選那一個」；用非現金篩掉示範訂單，確認點數連結會保留篩選。
    fireEvent.click(within(screen.getByTestId('report-payment-tabs')).getByRole('button', { name: 'LINE Pay' }));
    await waitFor(() => expect(screen.queryByText('SO-sale')).toBeNull());
    fireEvent.click(screen.getByTestId('points-discount-footer-link'));
    expect(await screen.findByTestId('points-redemption-report')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '營運報表' })).toBeInTheDocument();
    expect(within(screen.getByTestId('report-payment-tabs')).getByRole('button', { name: 'LINE Pay' })).toHaveAttribute('aria-pressed', 'true');
    expect(document.querySelector('input[type="date"]')).not.toBeNull();

    fireEvent.click(within(screen.getByTestId('report-payment-tabs')).getByRole('button', { name: '所有付款方式' }));
    await waitFor(() => expect(screen.getByTestId('points-redemption-redeemed-quantity')).toHaveTextContent('2'));
    const section = screen.getByTestId('points-redemption-report');
    expect(within(section).getByTestId('points-redemption-redeemed-quantity')).toHaveTextContent('2');
    expect(within(section).getByTestId('points-redemption-redeemed-discount')).toHaveTextContent('NT$ 720');
    expect(within(section).getByTestId('points-redemption-returned-quantity')).toHaveTextContent('退1');
    expect(within(section).getByTestId('points-redemption-returned-discount')).toHaveTextContent('−NT$ 360');
    const rows = within(section).getAllByTestId('points-redemption-row');
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain('2');
    expect(rows[0].textContent).toContain('NT$ 720');
    expect(rows[1].textContent).toContain('退1');
    expect(rows[1].textContent).toContain('−NT$ 360');
    expect(screen.queryByText(/prd-hidden/)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: '點數兌換月報表' }));
    expect(await screen.findByRole('button', { name: '選擇結算月份' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '營運報表' })).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: '選擇結算月份' })).toBeInTheDocument();
    expect(document.querySelector('input[type="date"]')).toBeNull();
    expect(within(screen.getByTestId('points-redemption-report')).getAllByTestId('points-redemption-row')).toHaveLength(2);
    expect(within(screen.getByTestId('report-payment-tabs')).getByRole('button', { name: '所有付款方式' })).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(screen.getByRole('button', { name: '日報表' }));
    expect(await screen.findByText('SO-sale')).toBeInTheDocument();
    expect(screen.queryByTestId('points-redemption-report')).toBeNull();
  });

  it('opens the monthly points report from a zero 點數折抵 total', async () => {
    useSessionStore.setState({ storeName: '' });
    vi.spyOn(systemService, 'listStoreChoices').mockResolvedValue([store('奇可門市')]);
    stubDailyReportApis([]);

    render(<ReportsPage />);
    expect(await screen.findByText(/查無符合條件的結帳紀錄/)).toBeInTheDocument();
    expect(screen.getByTestId('points-discount-footer-link')).toHaveTextContent('點數折抵 NT$ 0');
    fireEvent.click(screen.getByTestId('points-discount-footer-link'));
    expect(await screen.findByText('當日沒有點數兌換')).toBeInTheDocument();
    expect(screen.getByTestId('points-redemption-returned-quantity')).toHaveTextContent('0');

    fireEvent.click(screen.getByRole('button', { name: '月報表' }));
    expect(await screen.findByRole('button', { name: '選擇結算月份' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '營運報表' })).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('points-discount-footer-link'));
    expect(await screen.findByText('當月沒有點數兌換')).toBeInTheDocument();
  });

  it('shows a return-only day as 退1 and does not crash when pointsRedemption is missing', async () => {
    useSessionStore.setState({ storeName: '' });
    vi.spyOn(systemService, 'listStoreChoices').mockResolvedValue([store('奇可門市')]);
    stubDailyReportApis([
      redeemed('ret', [
        {
          id: 'oi-ret-0',
          productId: 'prd-hidden-a',
          sku: 'SKU-PTS-A',
          name: '車A',
          quantity: -1,
          originalPrice: 500,
          unitPrice: 140,
          subtotal: -140,
          isManualPrice: false,
          pointsDiscountApplied: true,
        },
      ], -140),
    ]);

    render(<ReportsPage />);
    await screen.findByText('SO-ret');
    fireEvent.click(screen.getByRole('button', { name: '點數兌換日報表' }));
    const section = await screen.findByTestId('points-redemption-report');
    expect(within(section).getByTestId('points-redemption-row')).toHaveTextContent('退1');
    expect(screen.queryByText('prd-hidden-a')).toBeNull();
    expect(screen.queryByText('SO-ret')).toBeNull();
  });
});

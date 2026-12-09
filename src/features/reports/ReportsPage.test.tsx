import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { systemService } from '@/services';
import { useSessionStore } from '@/store/sessionStore';
import { useUiStore } from '@/store/uiStore';
import type { CheckoutOrder } from '@/types/checkout';
import type { StoreDto } from '@/types/system';
import { ReportsPage } from './ReportsPage';
import { shiftYearMonth, taipeiMonth } from '@/utils/date';
import { emptyDailyReportTotals } from './hooks/useDailyReport';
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
    items: [{ productId: 'p1', sku: 'SKU-1', name: '模型', quantity: 1, unitPrice: 100, originalPrice: 100, subtotal: 100 }],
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

  it('lists the login store, other stores, then 所有門市總計, and adds a store column only for all stores', async () => {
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
        '奇可門市',
        '台南快閃店',
        '所有門市總計',
      ])
    );
    expect(within(tabs).getByRole('button', { name: '奇可門市' })).toHaveAttribute('aria-pressed', 'true');
    await screen.findByText('SO-a');
    expect(screen.queryByRole('columnheader', { name: '門市' })).toBeNull();

    fireEvent.click(within(tabs).getByRole('button', { name: '所有門市總計' }));
    await screen.findByText('SO-b');
    expect(daily).toHaveBeenLastCalledWith(expect.not.objectContaining({ storeName: expect.anything() }));
    expect(screen.getByRole('columnheader', { name: '門市' })).toBeInTheDocument();
    // 對不到現有門市的舊訂單門市留空，不顯示 branchName / branchId。
    expect(screen.getAllByTestId('report-order-store').map((cell) => cell.textContent).sort()).toEqual(['', '台南快閃店', '奇可門市']);
    expect(screen.queryByText(/台北旗艦店|branch-store/)).toBeNull();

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

    // 摘要列：先點數折抵再折讓（400 元點數折抵後再改成 0 → 實收 0，點數 360、折讓 40）
    const strip = screen.getByText('營業額').parentElement?.parentElement as HTMLElement;
    const stripLabels = [...strip.querySelectorAll('.text-zinc-400')].map((el) => el.textContent);
    expect(stripLabels.indexOf('點數折抵')).toBeGreaterThanOrEqual(0);
    expect(stripLabels.indexOf('點數折抵')).toBeLessThan(stripLabels.indexOf('折讓'));
    expect(within(strip).getByText('NT$ 360')).toBeInTheDocument();
    expect(within(strip).getByText('NT$ 40')).toBeInTheDocument();
    expect(within(strip).queryByText(/^-NT\$/)).toBeNull();

    const orderRow = screen.getByText('SO-points').closest('tr') as HTMLElement;
    const orderAddons = [...orderRow.querySelectorAll('.text-amber-400')].map((el) => el.textContent);
    expect(orderAddons).toEqual(['點數折抵 NT$ 360', '折讓 NT$ 40']);

    const totals = screen.getByText('當日結算總計').closest('tr') as HTMLElement;
    const totalAddons = [...totals.querySelectorAll('.text-amber-400')].map((el) => el.textContent);
    expect(totalAddons).toEqual(['點數折抵 NT$ 360', '折讓 NT$ 40']);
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

    const strip = screen.getByText('營業額').parentElement?.parentElement as HTMLElement;
    expect(within(strip).getByText('−NT$ 40')).toBeInTheDocument();

    const orderRow = screen.getByText('SO-markup').closest('tr') as HTMLElement;
    expect(within(orderRow).getByText('折讓 −NT$ 40')).toBeInTheDocument();
    expect(within(orderRow).queryByText(/點數折抵/)).toBeNull();

    const totals = screen.getByText('當日結算總計').closest('tr') as HTMLElement;
    expect(within(totals).getByText('折讓 −NT$ 40')).toBeInTheDocument();
    expect(within(totals).queryByText(/點數折抵/)).toBeNull();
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
    expect(screen.getByRole('heading', { name: '營運日報表' })).toBeInTheDocument();
    expect(daily).toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: '月報表' }));
    await waitFor(() => expect(monthly).toHaveBeenCalled());
    expect(await screen.findByRole('heading', { name: '營運月報表' })).toBeInTheDocument();
    expect(screen.getByText('當月結算總計')).toBeInTheDocument();
    expect(screen.getByText('報表月份：')).toBeInTheDocument();
    expect(screen.getByText(taipeiMonth(), { selector: 'span' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '選擇結算月份' })).toHaveTextContent(taipeiMonth());
    expect(document.querySelector('input[type="month"]')).toBeNull();
    expect(monthly).toHaveBeenLastCalledWith(expect.objectContaining({ month: taipeiMonth(), storeName: '奇可門市' }));
    expect(pages).toHaveBeenLastCalledWith(expect.objectContaining({ month: taipeiMonth(), storeName: '奇可門市', page: 1 }));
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
    expect(await screen.findByRole('heading', { name: '營運月報表' })).toBeInTheDocument();
    expect(screen.queryByTestId('report-filter-divider')).toBeNull();
    expect(screen.getByTestId('report-store-period-filters').className).toContain('lg:grid-cols-[minmax(0,1fr)_auto]');
    expect(screen.getByTestId('report-period-filter-group')).toHaveTextContent('結算月份');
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

  it('keeps redeemed items off the daily and monthly sales lists, on their own screen', async () => {
    useSessionStore.setState({ storeName: '' });
    vi.spyOn(systemService, 'listStoreChoices').mockResolvedValue([store('奇可門市')]);
    stubDailyReportApis([
      redeemed('sale', [
        {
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
        {
          productId: 'prd-hidden-plain',
          sku: 'SKU-PLAIN',
          name: '一般車',
          quantity: 1,
          originalPrice: 500,
          unitPrice: 450,
          subtotal: 450,
          isManualPrice: true,
        },
      ], 730),
      redeemed('ret', [
        {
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
      redeemed('cheap', [
        {
          productId: 'prd-hidden-b',
          sku: 'SKU-PTS-B',
          name: '車B',
          quantity: 1,
          originalPrice: 80,
          unitPrice: 0,
          subtotal: 0,
          isManualPrice: false,
          pointsDiscountApplied: true,
        },
      ], 0),
    ]);

    render(<ReportsPage />);
    await screen.findByText('SO-sale');
    expect(screen.queryByTestId('points-redemption-report')).toBeNull();
    expect(screen.queryByRole('heading', { name: '點數兌換報表' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: '點數兌換' }));
    expect(await screen.findByRole('heading', { name: '點數兌換報表' })).toBeInTheDocument();
    expect(screen.queryByText('SO-sale')).toBeNull();
    expect(screen.queryByText('結帳與退換貨明細清單')).toBeNull();
    expect(screen.getByTestId('report-store-tabs')).toBeInTheDocument();
    expect(screen.getByTestId('report-payment-tabs')).toBeInTheDocument();
    expect(screen.getByTestId('points-period-tabs')).toBeInTheDocument();
    expect(document.querySelector('input[type="date"]')).not.toBeNull();

    const section = screen.getByTestId('points-redemption-report');
    expect(within(section).getByText('總計件數')).toBeInTheDocument();
    expect(within(section).getAllByText('折扣金額').length).toBeGreaterThanOrEqual(1);
    expect(within(section).getByText('品名')).toBeInTheDocument();
    expect(within(section).getByTestId('points-redemption-total-quantity')).toHaveTextContent('2');
    expect(within(section).getByTestId('points-redemption-total-discount')).toHaveTextContent('NT$ 440');

    const rows = within(section).getAllByTestId('points-redemption-row');
    expect(rows.map((row) => row.textContent)).toEqual([
      expect.stringContaining('車A'),
      expect.stringContaining('車B'),
    ]);
    expect(rows[0].textContent).toContain('SKU-PTS-A');
    expect(rows[0].textContent).toContain('NT$ 360');
    expect(rows[1].textContent).toContain('SKU-PTS-B');
    expect(rows[1].textContent).toContain('NT$ 80');
    expect(within(section).queryByText('一般車')).toBeNull();
    expect(screen.queryByText(/prd-hidden/)).toBeNull();

    fireEvent.click(within(screen.getByTestId('points-period-tabs')).getByRole('button', { name: '月' }));
    expect(await screen.findByRole('button', { name: '選擇結算月份' })).toBeInTheDocument();
    expect(document.querySelector('input[type="date"]')).toBeNull();
    expect(within(screen.getByTestId('points-redemption-report')).getByText('車A')).toBeInTheDocument();
    expect(screen.queryByText('當月沒有點數兌換')).toBeNull();
    expect(screen.getByRole('heading', { name: '點數兌換報表' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '日報表' }));
    expect(await screen.findByText('SO-sale')).toBeInTheDocument();
    expect(screen.queryByTestId('points-redemption-report')).toBeNull();
    expect(screen.getByRole('heading', { name: '營運日報表' })).toBeInTheDocument();
  });

  it('shows the section with zeros when the day has no points redemptions', async () => {
    useSessionStore.setState({ storeName: '' });
    vi.spyOn(systemService, 'listStoreChoices').mockResolvedValue([store('奇可門市')]);
    stubDailyReportApis([]);

    render(<ReportsPage />);
    expect(await screen.findByText(/查無符合條件的結帳紀錄/)).toBeInTheDocument();
    expect(screen.queryByText('當日沒有點數兌換')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: '點數兌換' }));
    expect(await screen.findByText('當日沒有點數兌換')).toBeInTheDocument();
    const section = screen.getByTestId('points-redemption-report');
    expect(within(section).getByTestId('points-redemption-total-quantity')).toHaveTextContent('0');
    expect(within(section).getByTestId('points-redemption-total-discount')).toHaveTextContent('NT$ 0');
    expect(screen.queryByText(/查無符合條件的結帳紀錄/)).toBeNull();
  });

  it('shows a return-only day as negative quantity and discount', async () => {
    useSessionStore.setState({ storeName: '' });
    vi.spyOn(systemService, 'listStoreChoices').mockResolvedValue([store('奇可門市')]);
    stubDailyReportApis([
      redeemed('ret', [
        {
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
    expect(screen.queryByTestId('points-redemption-report')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: '點數兌換' }));
    const section = await screen.findByTestId('points-redemption-report');
    expect(screen.queryByText('SO-ret')).toBeNull();
    expect(within(section).getByTestId('points-redemption-total-quantity')).toHaveTextContent('-1');
    expect(within(section).getByTestId('points-redemption-total-discount')).toHaveTextContent('−NT$ 360');
    expect(within(section).getByTestId('points-redemption-row')).toHaveTextContent('-1');
    expect(screen.queryByText('prd-hidden-a')).toBeNull();
  });

  it('does not crash when an older API omits pointsRedemption', async () => {
    useSessionStore.setState({ storeName: '' });
    vi.spyOn(systemService, 'listStoreChoices').mockResolvedValue([store('奇可門市')]);
    const { daily } = stubDailyReportApis([order('keep', '奇可門市')]);
    daily.mockImplementation(async () => ({
      ...emptyDailyReportTotals('2026-12-06'),
      pointsRedemption: undefined as never,
    }));

    render(<ReportsPage />);
    expect(await screen.findByText('SO-keep')).toBeInTheDocument();
    expect(screen.queryByTestId('points-redemption-report')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: '點數兌換' }));
    expect(await screen.findByText('當日沒有點數兌換')).toBeInTheDocument();
    expect(screen.getByTestId('points-redemption-total-quantity')).toHaveTextContent('0');
    expect(screen.queryByText('SO-keep')).toBeNull();
  });
});

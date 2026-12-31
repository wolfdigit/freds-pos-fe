import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { systemService } from '@/services';
import { useSessionStore } from '@/store/sessionStore';
import { useUiStore } from '@/store/uiStore';
import type { CheckoutOrder } from '@/types/checkout';
import type { StoreDto } from '@/types/system';
import { ReportsPage } from './ReportsPage';
import { stubDailyReportApis } from './test/stubDailyReportApis';

const store = (name: string) => ({ name }) as StoreDto;

function order(id: string, branchName: string, cashierId = 'acct-1'): CheckoutOrder {
  const createdAt = new Date().toISOString();
  return {
    id,
    orderNumber: `SO-${id}`,
    cashierId,
    cashierName: 'snapshot@example.com',
    status: 'completed',
    items: [{ id: `oi-${id}-0`, productId: 'p1', sku: 'SKU-1', name: '模型', quantity: 1, unitPrice: 100, originalPrice: 100, subtotal: 100 }],
    itemsSubtotal: 100,
    discountAmount: 0,
    shippingFee: 0,
    totalAmount: 100,
    payments: [{ type: 'cash', name: '現金', amount: 100 }],
    branchId: branchName,
    branchName,
    createdAt,
    updatedAt: createdAt,
  } as CheckoutOrder;
}

const cashiers = [
  { id: 'acct-me', email: 'me@example.com', name: '我自己' },
  { id: 'acct-b', email: 'clerk@example.com', name: null },
];

function setup(options: { storeName: string; cashierId: string; cashierRows?: typeof cashiers }) {
  useSessionStore.setState({ storeName: options.storeName, cashierId: options.cashierId });
  vi.spyOn(systemService, 'listStoreChoices').mockResolvedValue([store('奇可門市'), store('台南快閃店')]);
  vi.spyOn(systemService, 'listCashierChoices').mockResolvedValue(options.cashierRows ?? cashiers);
  return stubDailyReportApis([
    order('a', '奇可門市', 'acct-me'),
    order('b', '台南快閃店', 'acct-b'),
  ]);
}

const pressed = (testId: string, name: string) =>
  within(screen.getByTestId(testId)).getByRole('button', { name }).getAttribute('aria-pressed');

describe('ReportsPage 篩選預設', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    useSessionStore.setState({ storeName: '', cashierId: 'staff-001' });
    useUiStore.setState({ reportsSubTab: 'daily' });
  });

  it('defaults the daily store filter to the login store and the cashier filter to the current user', async () => {
    const { daily, pages } = setup({ storeName: '奇可門市', cashierId: 'acct-me' });
    render(<ReportsPage />);
    await screen.findByText('SO-a');

    expect(pressed('report-store-tabs', '奇可門市')).toBe('true');
    expect(pressed('report-store-tabs', '台南快閃店')).toBe('false');
    expect(pressed('report-cashier-tabs', '我自己')).toBe('true');
    expect(pressed('report-cashier-tabs', 'clerk@example.com')).toBe('false');
    expect(pressed('report-payment-tabs', '所有付款方式')).toBe('true');
    expect(screen.queryByText('SO-b')).toBeNull();
    expect(daily).toHaveBeenLastCalledWith(expect.objectContaining({ storeName: ['奇可門市'], cashierId: ['acct-me'] }));
    expect(pages).toHaveBeenLastCalledWith(expect.objectContaining({ storeName: ['奇可門市'], cashierId: ['acct-me'] }));
    // 不會先用不限收銀員的條件查一次。
    for (const call of daily.mock.calls) expect(call[0]).toEqual(expect.objectContaining({ cashierId: ['acct-me'] }));
  });

  it('defaults all stores when logged in without a store, and all cashiers when the current user is not in the list', async () => {
    const { daily } = setup({ storeName: '', cashierId: 'acct-never' });
    render(<ReportsPage />);
    await screen.findByText('SO-a');
    expect(screen.getByText('SO-b')).toBeInTheDocument();

    expect(pressed('report-store-tabs', '所有門市')).toBe('true');
    expect(pressed('report-cashier-tabs', '所有收銀員')).toBe('true');
    expect(daily).toHaveBeenLastCalledWith(expect.not.objectContaining({ storeName: expect.anything() }));
    expect(daily).toHaveBeenLastCalledWith(expect.not.objectContaining({ cashierId: expect.anything() }));
  });

  it('defaults all cashiers when the cashier list cannot be read', async () => {
    useSessionStore.setState({ storeName: '奇可門市', cashierId: 'acct-me' });
    vi.spyOn(systemService, 'listStoreChoices').mockResolvedValue([store('奇可門市')]);
    vi.spyOn(systemService, 'listCashierChoices').mockRejectedValue(new Error('offline'));
    const { daily } = stubDailyReportApis([order('a', '奇可門市', 'acct-me')]);
    render(<ReportsPage />);
    await screen.findByText('SO-a');
    expect(pressed('report-cashier-tabs', '所有收銀員')).toBe('true');
    expect(daily).toHaveBeenLastCalledWith(expect.not.objectContaining({ cashierId: expect.anything() }));
  });

  it('applies the same defaults on the monthly tab and keeps a user change when switching tabs', async () => {
    const { monthly } = setup({ storeName: '台南快閃店', cashierId: 'acct-b' });
    useUiStore.setState({ reportsSubTab: 'monthly' });
    render(<ReportsPage />);
    await screen.findByText('SO-b');

    expect(pressed('report-store-tabs', '台南快閃店')).toBe('true');
    expect(pressed('report-store-tabs', '奇可門市')).toBe('false');
    expect(pressed('report-cashier-tabs', 'clerk@example.com')).toBe('true');
    expect(pressed('report-cashier-tabs', '我自己')).toBe('false');
    expect(monthly).toHaveBeenLastCalledWith(expect.objectContaining({ storeName: ['台南快閃店'], cashierId: ['acct-b'] }));

    fireEvent.click(within(screen.getByTestId('report-store-tabs')).getByRole('button', { name: '所有門市' }));
    await waitFor(() => expect(monthly).toHaveBeenLastCalledWith(expect.not.objectContaining({ storeName: expect.anything() })));
    fireEvent.click(screen.getByRole('button', { name: '日報表' }));
    await waitFor(() => expect(screen.getByRole('heading', { name: '營運報表' })).toBeInTheDocument());
    expect(pressed('report-store-tabs', '所有門市')).toBe('true');
    expect(pressed('report-cashier-tabs', 'clerk@example.com')).toBe('true');
  });

  it('applies defaults for admins too', async () => {
    setup({ storeName: '奇可門市', cashierId: 'acct-me' });
    useSessionStore.setState({ userRole: 'admin' });
    render(<ReportsPage />);
    await screen.findByText('SO-a');
    expect(pressed('report-store-tabs', '奇可門市')).toBe('true');
    expect(pressed('report-store-tabs', '台南快閃店')).toBe('false');
    expect(pressed('report-cashier-tabs', '我自己')).toBe('true');
  });
});

describe('ReportsPage 篩選不會全空', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    useSessionStore.setState({ storeName: '', cashierId: 'staff-001' });
    useUiStore.setState({ reportsSubTab: 'daily' });
  });

  it('never leaves the payment row empty on daily and monthly reports', async () => {
    const { daily, monthly } = setup({ storeName: '', cashierId: 'acct-never' });
    render(<ReportsPage />);
    await screen.findByText('SO-a');
    const pay = () => within(screen.getByTestId('report-payment-tabs'));

    fireEvent.click(pay().getByRole('button', { name: '現金支付' }));
    await waitFor(() => expect(pressed('report-payment-tabs', '所有付款方式')).toBe('false'));
    expect(pressed('report-payment-tabs', '現金支付')).toBe('true');
    expect(pressed('report-payment-tabs', '信用卡付款')).toBe('false');
    await waitFor(() => expect(daily).toHaveBeenLastCalledWith(expect.objectContaining({ paymentMethod: ['cash'] })));

    // 取消最後一個：回到全選。
    fireEvent.click(pay().getByRole('button', { name: '現金支付' }));
    await waitFor(() => expect(pressed('report-payment-tabs', '所有付款方式')).toBe('true'));
    expect(pressed('report-payment-tabs', '信用卡付款')).toBe('true');

    fireEvent.click(pay().getByRole('button', { name: '所有付款方式' }));
    expect(pressed('report-payment-tabs', '所有付款方式')).toBe('true');
    for (const call of daily.mock.calls) expect(call[0]).not.toEqual(expect.objectContaining({ paymentMethod: ['__none__'] }));

    fireEvent.click(screen.getByRole('button', { name: '月報表' }));
    await waitFor(() => expect(monthly).toHaveBeenCalled());
    fireEvent.click(pay().getByRole('button', { name: '信用卡付款' }));
    await waitFor(() => expect(monthly).toHaveBeenLastCalledWith(expect.objectContaining({ paymentMethod: ['credit_card_physical'] })));
    expect(pressed('report-payment-tabs', '現金支付')).toBe('false');
  });
});

describe('ReportsPage 訂單列表收銀員', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    useSessionStore.setState({ storeName: '', cashierId: 'staff-001' });
    useUiStore.setState({ reportsSubTab: 'daily' });
  });

  it('shows the same cashier name as the filter chip, falling back to the order name when unknown', async () => {
    useSessionStore.setState({ storeName: '', cashierId: 'acct-never' });
    vi.spyOn(systemService, 'listStoreChoices').mockResolvedValue([store('奇可門市')]);
    vi.spyOn(systemService, 'listCashierChoices').mockResolvedValue(cashiers);
    stubDailyReportApis([
      order('a', '奇可門市', 'acct-me'),
      order('b', '奇可門市', 'acct-b'),
      { ...order('c', '奇可門市', 'acct-gone'), cashierName: '已刪除帳號' },
    ]);
    render(<ReportsPage />);
    await screen.findByText('SO-a');
    await waitFor(() => expect(within(screen.getByTestId('report-cashier-tabs')).getByRole('button', { name: '我自己' })).toBeInTheDocument());

    const cashierOf = (orderNumber: string) => {
      const row = screen.getByText(orderNumber).closest('tr') as HTMLElement;
      const cells = within(row).getAllByRole('cell');
      const timeCell = cells.find((cell) => cell.textContent?.match(/^\d\d:\d\d/)) as HTMLElement;
      return timeCell.querySelectorAll('div')[1]?.textContent;
    };
    await waitFor(() => expect(cashierOf('SO-a')).toBe('我自己'));
    expect(cashierOf('SO-b')).toBe('clerk@example.com');
    expect(cashierOf('SO-c')).toBe('已刪除帳號');
  });
});

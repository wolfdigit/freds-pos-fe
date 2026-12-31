import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { checkoutService, systemService } from '@/services';
import { useSessionStore } from '@/store/sessionStore';
import { useUiStore } from '@/store/uiStore';
import type { CheckoutOrder } from '@/types/checkout';
import type { StoreDto } from '@/types/system';
import { ReportsPage } from './ReportsPage';
import { stubDailyReportApis } from './test/stubDailyReportApis';
import { buildDailyReportSummary } from './hooks/useDailyReport';

const store = (name: string) => ({ name }) as StoreDto;

function order(id: string, branchId: string, payment = { type: 'cash', name: '現金', amount: 100 }): CheckoutOrder {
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
    payments: [payment],
    branchId,
    branchName: branchId,
    createdAt,
    updatedAt: createdAt,
  } as CheckoutOrder;
}

describe('ReportsPage 更改付款方式', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    useSessionStore.setState({ storeName: '', userRole: 'admin' });
    useUiStore.setState({ reportsSubTab: 'daily' });
  });

  it('saves a new method, keeps the detail popup open with history, and refreshes the report', async () => {
    useSessionStore.setState({ storeName: '奇可門市', userRole: 'staff' });
    vi.spyOn(systemService, 'listStoreChoices').mockResolvedValue([store('奇可門市')]);
    const original = order('a', '奇可門市');
    const edited: CheckoutOrder = {
      ...original,
      payments: [{ type: 'credit_card_physical', name: '信用卡', amount: 100 }],
      paymentChanges: [
        {
          id: 'pch-1',
          changedAt: new Date().toISOString(),
          changedBy: '店員乙',
          changedByAccountId: 'acct-2',
          storeName: '奇可門市',
          reason: null,
          before: [{ lineNo: 1, type: 'cash', name: '現金', amount: 100 }],
          after: [{ lineNo: 1, type: 'credit_card_physical', name: '信用卡', amount: 100 }],
        },
      ],
    };
    let current = original;
    const { daily, pages } = stubDailyReportApis([original]);
    const refreshFromCurrent = async (params: { businessDate: string; paymentMethod?: 'cash' | 'all' | string }) => {
      const { orders: _orders, ...totals } = buildDailyReportSummary(
        [current],
        params.businessDate,
        (params.paymentMethod as 'all') ?? 'all',
      );
      return totals;
    };
    daily.mockImplementation(refreshFromCurrent as never);
    pages.mockImplementation(async (params) => ({
      items: [current],
      page: params.page,
      pageSize: params.pageSize,
      total: 1,
    }));
    const update = vi.spyOn(checkoutService, 'updateOrderPayments').mockImplementation(async () => {
      current = edited;
      return edited;
    });

    render(<ReportsPage />);
    await screen.findByText('SO-a');
    const calls = pages.mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: '查看明細' }));
    expect(await screen.findByTestId('order-payment-methods')).toHaveTextContent('現金支付');
    fireEvent.click(await screen.findByRole('button', { name: '更改付款方式' }));
    const dialog = await screen.findByTestId('edit-payments-modal');
    fireEvent.change(within(dialog).getByLabelText('第 1 筆付款方式'), { target: { value: 'credit_card_physical' } });
    fireEvent.click(within(dialog).getByRole('button', { name: '儲存' }));

    await waitFor(() => expect(update).toHaveBeenCalledWith('a', { payments: [{ type: 'credit_card_physical' }] }));
    expect(await screen.findByTestId('payment-change-history')).toHaveTextContent('現金支付 → 信用卡付款');
    expect(screen.getByTestId('order-payment-methods')).toHaveTextContent('信用卡付款');
    expect(screen.getByTestId('order-payment-methods')).not.toHaveTextContent('現金支付');
    await waitFor(() => expect(pages.mock.calls.length).toBeGreaterThan(calls));
    expect(screen.queryByTestId('edit-payments-modal')).toBeNull();
    expect(screen.queryByTestId('payment-edit-locked')).toBeNull();
  });

  it('shows the pill instead of the button when staff opens another store’s order', async () => {
    useSessionStore.setState({ storeName: '奇可門市', userRole: 'staff' });
    vi.spyOn(systemService, 'listStoreChoices').mockResolvedValue([store('奇可門市'), store('台南門市')]);
    stubDailyReportApis([order('t', '台南門市')]);

    render(<ReportsPage />);
    fireEvent.click(within(screen.getByTestId('report-store-tabs')).getByRole('button', { name: '所有門市' }));
    await screen.findByText('SO-t');
    fireEvent.click(screen.getByRole('button', { name: '查看明細' }));
    expect(await screen.findByText(/銷售時間：/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '更改付款方式' })).toBeNull();
    expect(screen.getByTestId('payment-edit-locked')).toHaveTextContent('僅可修改登入門市付款紀錄');
  });

  it('shows the button and no pill for admin on another store’s order', async () => {
    useSessionStore.setState({ storeName: '奇可門市', userRole: 'admin' });
    vi.spyOn(systemService, 'listStoreChoices').mockResolvedValue([store('奇可門市'), store('台南門市')]);
    stubDailyReportApis([order('t', '台南門市')]);

    const { container } = render(<ReportsPage />);
    fireEvent.click(within(screen.getByTestId('report-store-tabs')).getByRole('button', { name: '所有門市' }));
    await screen.findByText('SO-t');
    fireEvent.click(screen.getByRole('button', { name: '查看明細' }));
    const dialog = await screen.findByRole('dialog');
    expect(container.contains(dialog)).toBe(false);
    expect(document.body.contains(dialog)).toBe(true);
    expect(within(dialog).getByRole('button', { name: '更改付款方式' })).toBeInTheDocument();
    expect(screen.queryByTestId('payment-edit-locked')).toBeNull();
  });
});

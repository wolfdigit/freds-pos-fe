import { render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CheckoutOrder, CheckoutOrderPage, OrderPageParams } from '@/types/checkout';
import { CUSTOMER_HISTORY_PAGE_SIZE, CustomerHistoryTab } from './CustomerHistoryTab';

const searchOrderPage = vi.fn<(params: OrderPageParams) => Promise<CheckoutOrderPage>>();

vi.mock('@/services', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/services')>()),
  checkoutService: {
    searchOrderPage: (params: OrderPageParams) => searchOrderPage(params),
    getOrderHistory: vi.fn(),
  },
}));

function order(id: string, payments: CheckoutOrder['payments']): CheckoutOrder {
  const createdAt = '2026-11-30T02:00:00.000Z';
  return {
    id,
    orderNumber: `SO-${id}`,
    cashierId: 'staff-001',
    cashierName: '店長',
    customerId: 'member-1',
    status: 'completed',
    items: [],
    itemsSubtotal: 100,
    discountAmount: 0,
    shippingFee: 0,
    totalAmount: 100,
    payments,
    createdAt,
    updatedAt: createdAt,
  } as CheckoutOrder;
}

describe('CustomerHistoryTab 付款方式', () => {
  beforeEach(() => searchOrderPage.mockReset());

  it('shows the actual method for a single payment and lists each method for legacy multi-payment rows', async () => {
    searchOrderPage.mockResolvedValueOnce({
      items: [
        order('one', [{ type: 'credit_card_online', name: '官網刷卡', amount: 100 }]),
        order('two', [
          { type: 'cash', name: '現金', amount: 60 },
          { type: 'line_pay', name: 'LINE Pay', amount: 40 },
        ]),
      ],
      page: 1,
      pageSize: CUSTOMER_HISTORY_PAGE_SIZE,
      total: 2,
    });

    render(<CustomerHistoryTab customerId="member-1" />);
    await screen.findByText('SO-one');

    const [single, multi] = screen.getAllByTestId('history-payment-methods');
    expect(single).toHaveTextContent('官網刷卡');
    expect(within(multi).getByText(/現金支付\s*NT\$\s*60/)).toBeInTheDocument();
    expect(within(multi).getByText(/LINE Pay\s*NT\$\s*40/)).toBeInTheDocument();
    expect(screen.queryByText(/組合支付/)).toBeNull();

    // 付款方式寫在實收總計旁，訂單號那一列不再有付款方式標籤。
    for (const el of [single, multi]) {
      expect(el.parentElement).toHaveTextContent('實收總計');
    }
    expect(screen.getByText('SO-one').parentElement).not.toHaveTextContent('官網刷卡');
    expect(screen.getByText('SO-two').parentElement).not.toHaveTextContent('LINE Pay');
  });
});

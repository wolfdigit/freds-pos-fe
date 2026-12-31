import { render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CheckoutOrder, CheckoutOrderItem, CheckoutOrderPage, OrderPageParams } from '@/types/checkout';
import { buildReturnOrderFilters, canBeReturnOriginal, ReturnOrderModal, RETURN_ORDER_PAGE_SIZE } from './ReturnOrderModal';

const searchOrderPage = vi.fn<(params: OrderPageParams) => Promise<CheckoutOrderPage>>();

vi.mock('@/services', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/services')>()),
  checkoutService: {
    searchOrderPage: (params: OrderPageParams) => searchOrderPage(params),
    getOrderHistory: vi.fn(),
  },
}));

function line(id: string, name: string, quantity: number): CheckoutOrderItem {
  return {
    id,
    productId: `prod-${id}`,
    sku: `SKU-${id}`,
    name,
    unitPrice: 250,
    originalPrice: 250,
    isManualPrice: false,
    quantity,
    subtotal: 250 * quantity,
    returnedQuantity: 0,
  };
}

function order(id: string, orderNumber: string, items: CheckoutOrderItem[], kind?: CheckoutOrder['kind']): CheckoutOrder {
  const createdAt = '2026-12-26T12:11:27.000Z';
  return {
    id,
    orderNumber,
    cashierId: 'staff-001',
    cashierName: '店長',
    status: 'completed',
    kind,
    items,
    itemsSubtotal: 0,
    discountAmount: 0,
    shippingFee: 0,
    totalAmount: 0,
    payments: [],
    createdAt,
    updatedAt: createdAt,
  };
}

const sale = order('sale', 'SO-20261212-143004-0001', [line('s1', '銷售商品', 2)], 'sale');
const pureReturn = order('ret', 'SO-20261226-201127-0001', [line('r1', '純退貨商品', -1)], 'return');
const exchange = order(
  'ex',
  'SO-20261212-195555-0001',
  [line('e1', '換貨退回商品', -1), line('e2', '換貨購買商品', 1)],
  'exchange'
);

describe('查原單退貨：純退貨單不可選成原單', () => {
  beforeEach(() => searchOrderPage.mockReset());

  it('asks the backend for returnable orders only', () => {
    const filters = buildReturnOrderFilters({
      productKeyword: '',
      startDateTime: '',
      endDateTime: '',
      amountInput: '',
      orderNumber: '',
      customerKeyword: '',
    });
    expect(filters.returnableOnly).toBe(true);
  });

  it('hides pure return orders and negative exchange lines even if the backend returns them', async () => {
    searchOrderPage.mockResolvedValue({
      items: [pureReturn, exchange, sale],
      page: 1,
      pageSize: RETURN_ORDER_PAGE_SIZE,
      total: 3,
    });
    render(<ReturnOrderModal open onClose={vi.fn()} />);
    await screen.findByText('SO-20261212-143004-0001');

    expect(searchOrderPage.mock.calls[0][0]).toMatchObject({ returnableOnly: true });
    expect(screen.queryByText('SO-20261226-201127-0001')).not.toBeInTheDocument();
    expect(screen.queryByText('純退貨商品')).not.toBeInTheDocument();

    // 換貨單保留，但只列出正數量的購買列。
    expect(screen.getByText('SO-20261212-195555-0001')).toBeInTheDocument();
    expect(screen.getByText('換貨購買商品')).toBeInTheDocument();
    expect(screen.queryByText('換貨退回商品')).not.toBeInTheDocument();
    expect(screen.queryByText(/原購: -1 件/)).not.toBeInTheDocument();
    expect(screen.queryByText(/可退: -1 件/)).not.toBeInTheDocument();

    const list = screen.getByTestId('return-order-list');
    expect(within(list).getAllByRole('checkbox')).toHaveLength(2);
    for (const checkbox of within(list).getAllByRole('checkbox')) expect(checkbox).toBeEnabled();
  });

  it('shows the empty message when only pure return orders come back', async () => {
    searchOrderPage.mockResolvedValue({ items: [pureReturn], page: 1, pageSize: RETURN_ORDER_PAGE_SIZE, total: 1 });
    render(<ReturnOrderModal open onClose={vi.fn()} />);
    expect(await screen.findByText('查無符合條件之歷史訂單，請調整搜尋條件')).toBeInTheDocument();
  });

  it('treats orders without kind by their line quantities', () => {
    expect(canBeReturnOriginal(order('a', 'A', [line('a1', 'x', -1)]))).toBe(false);
    expect(canBeReturnOriginal(order('b', 'B', [line('b1', 'x', -1), line('b2', 'y', 1)]))).toBe(true);
    expect(canBeReturnOriginal(sale)).toBe(true);
  });
});

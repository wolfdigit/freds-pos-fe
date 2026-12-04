import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { checkoutService, systemService } from '@/services';
import { useSessionStore } from '@/store/sessionStore';
import type { CheckoutOrder } from '@/types/checkout';
import type { StoreDto } from '@/types/system';
import { ReportsPage } from './ReportsPage';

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
  });

  it('lists the login store, other stores, then 所有門市總計, and adds a store column only for all stores', async () => {
    useSessionStore.setState({ storeName: '奇可門市' });
    vi.spyOn(systemService, 'listStoreChoices').mockResolvedValue([store('台南快閃店'), store('奇可門市')]);
    const history = vi
      .spyOn(checkoutService, 'getOrderHistory')
      .mockImplementation(async (params) =>
        typeof params === 'object' && params.storeName
          ? [order('a', params.storeName)]
          : [order('a', '奇可門市'), order('b', '台南快閃店'), order('c', '台北旗艦店', 'branch-store')]
      );
    vi.spyOn(checkoutService, 'getRecentOrders').mockResolvedValue([]);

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
    expect(history).toHaveBeenLastCalledWith(expect.not.objectContaining({ storeName: expect.anything() }));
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
    vi.spyOn(systemService, 'listStoreChoices').mockResolvedValue([store('奇可門市')]);
    vi.spyOn(checkoutService, 'getOrderHistory').mockResolvedValue([order('c', '台北旗艦店', 'branch-store')]);
    vi.spyOn(checkoutService, 'getRecentOrders').mockResolvedValue([]);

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
  });

  it('shows 點數折抵 next to 折讓 in the summary strip, order row and totals', async () => {
    useSessionStore.setState({ storeName: '' });
    vi.spyOn(systemService, 'listStoreChoices').mockResolvedValue([store('奇可門市')]);
    const createdAt = new Date().toISOString();
    vi.spyOn(checkoutService, 'getOrderHistory').mockResolvedValue([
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
    vi.spyOn(checkoutService, 'getRecentOrders').mockResolvedValue([]);

    render(<ReportsPage />);
    await screen.findByText('SO-points');

    // 摘要列：折讓與點數折抵並排（400 元點數折抵後再改成 0 → 折讓 40、點數 360）
    expect(screen.getByText('折讓')).toBeInTheDocument();
    expect(screen.getByText('點數折抵')).toBeInTheDocument();
    expect(screen.getAllByText('-NT$ 40').length).toBeGreaterThan(0);
    expect(screen.getAllByText('-NT$ 360').length).toBeGreaterThan(0);

    const orderRow = screen.getByText('SO-points').closest('tr') as HTMLElement;
    expect(within(orderRow).getByText('折 NT$ 40')).toBeInTheDocument();
    expect(within(orderRow).getByText('點數折抵 -NT$ 360')).toBeInTheDocument();

    const totals = screen.getByText('當日結算總計').closest('tr') as HTMLElement;
    expect(within(totals).getByText('折讓: -NT$ 40')).toBeInTheDocument();
    expect(within(totals).getByText('點數折抵: -NT$ 360')).toBeInTheDocument();
  });
});

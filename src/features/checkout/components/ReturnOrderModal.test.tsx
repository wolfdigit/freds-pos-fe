import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CheckoutOrder, CheckoutOrderPage, OrderPageParams } from '@/types/checkout';
import type { CheckoutOrderItem } from '@/types/checkout';
import { useSessionStore } from '@/store/sessionStore';
import {
  buildReturnOrderFilters,
  getReturnOrderItemKey,
  ReturnOrderModal,
  RETURN_ORDER_PAGE_SIZE,
} from './ReturnOrderModal';
import { activeAutoLoadObserver, installFakeIntersectionObserver, noActiveAutoLoadObserver } from '@/test/fakeIntersectionObserver';

const searchOrderPage = vi.fn<(params: OrderPageParams) => Promise<CheckoutOrderPage>>();
const getOrderHistory = vi.fn();
const importReturnItem = vi.fn();

vi.mock('@/store/cartStore', () => ({
  useCartStore: () => ({
    importReturnItem,
    addUnlinkedReturnItem: vi.fn(),
    attachedCustomer: null,
  }),
}));

vi.mock('@/services', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/services')>()),
  checkoutService: {
    searchOrderPage: (params: OrderPageParams) => searchOrderPage(params),
    getOrderHistory: (...args: unknown[]) => getOrderHistory(...args),
  },
}));

function order(n: number, quantity = 2, returnedQuantity = 0): CheckoutOrder {
  const createdAt = new Date(Date.UTC(2026, 10, 18, 10, 0, 0) - n * 60_000).toISOString();
  return {
    id: `order-${n}`,
    orderNumber: `SO-20261118-1800${String(n).padStart(2, '0')}-0001`,
    cashierId: 'staff-001',
    cashierName: '店長',
    status: returnedQuantity > 0 ? 'partially_refunded' : 'completed',
    items: [
      {
        id: `oi-order-${n}-0`,
        productId: `prod-${n}`,
        sku: `SKU-${n}`,
        name: `QA-商品${n}`,
        unitPrice: 100,
        originalPrice: 100,
        isManualPrice: false,
        quantity,
        subtotal: 100 * quantity,
        returnedQuantity,
      },
    ],
    itemsSubtotal: 100 * quantity,
    discountAmount: 0,
    shippingFee: 0,
    totalAmount: 100 * quantity,
    payments: [],
    createdAt,
    updatedAt: createdAt,
  };
}

function pageOf(items: CheckoutOrder[], page: number, total: number): CheckoutOrderPage {
  return { items, page, pageSize: RETURN_ORDER_PAGE_SIZE, total };
}

function splitProductOrder(): CheckoutOrder {
  const createdAt = new Date(Date.UTC(2026, 10, 18, 10, 0, 0)).toISOString();
  const line = (id: string, name: string): CheckoutOrderItem => ({
    id,
    productId: 'prod-shared',
    sku: 'SKU-SHARED',
    name,
    unitPrice: 350,
    originalPrice: 350,
    isManualPrice: false,
    quantity: 1,
    subtotal: 350,
    returnedQuantity: 0,
  });
  return {
    id: 'order-split',
    orderNumber: 'SO-SPLIT-0001',
    cashierId: 'staff-001',
    cashierName: '店長',
    status: 'completed',
    items: [line('oi-line-0', '拆行商品 A'), line('oi-line-1', '拆行商品 B')],
    itemsSubtotal: 700,
    discountAmount: 0,
    shippingFee: 0,
    totalAmount: 700,
    payments: [],
    createdAt,
    updatedAt: createdAt,
  };
}

describe('getReturnOrderItemKey', () => {
  it('uses order id and line id so split rows of the same product stay distinct', () => {
    const order = splitProductOrder();
    const [a, b] = order.items;
    expect(getReturnOrderItemKey(order, a)).toBe('order-split_oi-line-0');
    expect(getReturnOrderItemKey(order, b)).toBe('order-split_oi-line-1');
    expect(getReturnOrderItemKey(order, a)).not.toBe(getReturnOrderItemKey(order, b));
  });
});

describe('ReturnOrderModal', () => {
  beforeEach(() => {
    searchOrderPage.mockReset();
    getOrderHistory.mockReset();
    importReturnItem.mockReset();
  });

  it('loads only the first page on open and never fetches the whole history', async () => {
    searchOrderPage.mockResolvedValueOnce(pageOf([order(1, 3, 1)], 1, 9000));

    render(<ReturnOrderModal open onClose={vi.fn()} />);

    expect(await screen.findByText('SO-20261118-180001-0001')).toBeInTheDocument();
    expect(searchOrderPage).toHaveBeenCalledTimes(1);
    expect(searchOrderPage.mock.calls[0][0]).toMatchObject({ page: 1, pageSize: RETURN_ORDER_PAGE_SIZE });
    expect(getOrderHistory).not.toHaveBeenCalled();
    // 可退 = 原購 - 已退，直接來自該張訂單的品項。
    expect(screen.getByText('可退: 2 件')).toBeInTheDocument();
    expect(screen.getByText(/已顯示 1 \/ 共 9000 張單據/)).toBeInTheDocument();
  });

  it('sends the filters to the server and pages with 載入更多 using the same filters', async () => {
    searchOrderPage
      .mockResolvedValueOnce(pageOf([order(1)], 1, 1))
      .mockResolvedValueOnce(pageOf([order(2), order(3)], 1, 3))
      .mockResolvedValueOnce(pageOf([order(3), order(4)], 2, 3));

    render(<ReturnOrderModal open onClose={vi.fn()} />);
    await screen.findByText('SO-20261118-180001-0001');

    fireEvent.change(screen.getByLabelText('銷售單號'), { target: { value: ' 20261118-184741-0001 ' } });
    fireEvent.click(screen.getByRole('button', { name: '查詢' }));
    await screen.findByText('SO-20261118-180002-0001');
    expect(searchOrderPage.mock.calls[1][0]).toMatchObject({ orderNumber: '20261118-184741-0001', page: 1 });

    // 改了欄位但沒按查詢，載入更多仍沿用上一次的條件。
    fireEvent.change(screen.getByLabelText('銷售單號'), { target: { value: 'other' } });
    fireEvent.click(screen.getByRole('button', { name: '載入更多' }));
    await screen.findByText('SO-20261118-180004-0001');
    expect(searchOrderPage.mock.calls[2][0]).toMatchObject({ orderNumber: '20261118-184741-0001', page: 2 });
    // 重複出現的單據不會列兩次。
    expect(screen.getAllByText('SO-20261118-180003-0001')).toHaveLength(1);
    expect(screen.queryByRole('button', { name: '載入更多' })).toBeNull();
  });

  it('重置 clears the fields and reloads the latest page', async () => {
    searchOrderPage.mockResolvedValue(pageOf([order(1)], 1, 1));
    render(<ReturnOrderModal open onClose={vi.fn()} />);
    await screen.findByText('SO-20261118-180001-0001');

    fireEvent.change(screen.getByLabelText('會員姓名 / 手機電話'), { target: { value: '0912' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '重置' }));
    });

    await waitFor(() => expect(searchOrderPage).toHaveBeenCalledTimes(2));
    expect(screen.getByLabelText('會員姓名 / 手機電話')).toHaveValue('');
    expect(searchOrderPage.mock.calls[1][0]).toEqual({
      productKeyword: undefined,
      productId: undefined,
      startDate: undefined,
      endDate: undefined,
      orderNumber: undefined,
      keyword: undefined,
      minAmount: undefined,
      maxAmount: undefined,
      returnableOnly: true,
      page: 1,
      pageSize: RETURN_ORDER_PAGE_SIZE,
    });
  });

  it('keeps letters in the barcode field, expands on 文字搜尋 with debounced search, and clears + shrinks on 取消', async () => {
    searchOrderPage
      .mockResolvedValueOnce(pageOf([order(1)], 1, 1))
      .mockResolvedValueOnce(pageOf([order(2)], 1, 1))
      .mockResolvedValueOnce(pageOf([order(1)], 1, 1))
      .mockResolvedValueOnce(pageOf([order(3)], 1, 1))
      .mockResolvedValue(pageOf([order(1)], 1, 1));

    render(<ReturnOrderModal open onClose={vi.fn()} />);
    await screen.findByText('SO-20261118-180001-0001');

    // 條碼框接受英數，搜尋關鍵字帶著字母送出。
    const barcodeInput = screen.getByLabelText('商品條碼');
    fireEvent.change(barcodeInput, { target: { value: '4981932abc' } });
    expect(barcodeInput).toHaveValue('4981932abc');
    await waitFor(() =>
      expect(searchOrderPage).toHaveBeenLastCalledWith(expect.objectContaining({ productKeyword: '4981932abc', page: 1 }))
    );

    // 點擊「文字搜尋」放大為品名/貨號輸入框，debounce 後自動搜尋（不需按查詢鈕）
    fireEvent.click(screen.getByRole('button', { name: '文字搜尋' }));
    const textInput = screen.getByLabelText('商品品名 / 貨號 (SKU)');
    fireEvent.change(textInput, { target: { value: '保時捷' } });
    await waitFor(() =>
      expect(searchOrderPage).toHaveBeenLastCalledWith(expect.objectContaining({ productKeyword: '保時捷', page: 1 }))
    );

    // 點擊「取消」清空搜尋、立即重查並縮回條碼框
    fireEvent.click(screen.getByRole('button', { name: '取消' }));
    expect(screen.getByLabelText('商品條碼')).toHaveValue('');
    await waitFor(() =>
      expect(searchOrderPage).toHaveBeenLastCalledWith(expect.objectContaining({ productKeyword: undefined, page: 1 }))
    );
  });

  it('selects split same-product lines independently and sums refund per row', async () => {
    searchOrderPage.mockResolvedValueOnce(pageOf([splitProductOrder()], 1, 1));

    render(<ReturnOrderModal open onClose={vi.fn()} />);
    await screen.findByText('SO-SPLIT-0001');

    const checkboxes = screen.getAllByRole('checkbox');
    expect(checkboxes).toHaveLength(2);
    expect(screen.queryByText(/已勾選退貨品項清單/)).not.toBeInTheDocument();

    fireEvent.click(checkboxes[0]);
    expect(screen.getByText('已勾選退貨品項清單 (1 項，共 1 件商品)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /確認帶入退貨清單 \(1 項，折抵 -NT\$ 350\)/ })).toBeInTheDocument();
    expect(checkboxes[0]).toBeChecked();
    expect(checkboxes[1]).not.toBeChecked();

    fireEvent.click(checkboxes[1]);
    expect(screen.getByText('已勾選退貨品項清單 (2 項，共 2 件商品)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /確認帶入退貨清單 \(2 項，折抵 -NT\$ 700\)/ })).toBeInTheDocument();
    expect(checkboxes[0]).toBeChecked();
    expect(checkboxes[1]).toBeChecked();

    useSessionStore.setState({ storeName: '奇可門市' });
    fireEvent.click(screen.getByRole('button', { name: /確認帶入退貨清單/ }));
    expect(importReturnItem).toHaveBeenCalledTimes(2);
    expect(importReturnItem.mock.calls[0][1].id).toBe('oi-line-0');
    expect(importReturnItem.mock.calls[1][1].id).toBe('oi-line-1');
  });

  it('keeps a letter-containing barcode prefill in barcode mode and a SKU prefill in text mode', async () => {
    searchOrderPage.mockResolvedValue(pageOf([order(1)], 1, 1));

    const { rerender } = render(
      <ReturnOrderModal open onClose={vi.fn()} prefill={{ keyword: 'ABC-12/3', mode: 'barcode' }} />
    );
    const barcode = await screen.findByLabelText('商品條碼');
    expect(barcode).toHaveValue('ABC-12/3');
    expect(screen.getByRole('button', { name: '文字搜尋' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '取消' })).not.toBeInTheDocument();
    await waitFor(() =>
      expect(searchOrderPage).toHaveBeenLastCalledWith(expect.objectContaining({ productKeyword: 'ABC-12/3' }))
    );

    rerender(<ReturnOrderModal open onClose={vi.fn()} prefill={{ keyword: '12345', mode: 'text' }} />);
    const text = await screen.findByLabelText('商品品名 / 貨號 (SKU)');
    expect(text).toHaveValue('12345');
    expect(screen.getByRole('button', { name: '取消' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '文字搜尋' })).not.toBeInTheDocument();
  });
});

describe('buildReturnOrderFilters', () => {
  it('uses one exact amount and makes the end minute inclusive', () => {
    const filters = buildReturnOrderFilters({
      productKeyword: ' 鋼彈 ',
      startDateTime: '2026-11-18T18:00',
      endDateTime: '2026-11-18T18:47',
      amountInput: '7450',
      orderNumber: '',
      customerKeyword: '',
      productId: 'prod-1',
    });
    expect(filters.productKeyword).toBe('鋼彈');
    expect(filters.productId).toBe('prod-1');
    expect(filters.minAmount).toBe(7450);
    expect(filters.maxAmount).toBe(7450);
    expect(filters.startDate).toBe(new Date('2026-11-18T18:00').toISOString());
    expect(filters.endDate).toBe(new Date('2026-11-18T18:48').toISOString());
  });
});

describe('ReturnOrderModal auto-load', () => {
  beforeEach(() => {
    searchOrderPage.mockReset();
    getOrderHistory.mockReset();
    installFakeIntersectionObserver();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('loads the next page when the list is scrolled to the bottom, with 重試 after a failure', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    searchOrderPage
      .mockResolvedValueOnce(pageOf([order(1)], 1, 3))
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValueOnce(pageOf([order(2)], 2, 3))
      .mockResolvedValueOnce(pageOf([order(3)], 3, 3));

    render(<ReturnOrderModal open onClose={vi.fn()} />);
    await screen.findByText('SO-20261118-180001-0001');
    expect(screen.queryByRole('button', { name: '載入更多' })).toBeNull();
    // 觀察範圍是 modal 裡的訂單清單捲動區。
    expect(activeAutoLoadObserver().options?.root).toBe(screen.getByTestId('return-order-list'));

    act(() => activeAutoLoadObserver().fire());
    fireEvent.click(await screen.findByRole('button', { name: '重試' }));
    expect(await screen.findByText('SO-20261118-180002-0001')).toBeInTheDocument();
    expect(searchOrderPage.mock.calls[2][0]).toMatchObject({ page: 2 });

    act(() => activeAutoLoadObserver().fire());
    expect(await screen.findByText('SO-20261118-180003-0001')).toBeInTheDocument();
    expect(screen.getByText(/已顯示 3 \/ 共 3 張單據/)).toBeInTheDocument();
    expect(noActiveAutoLoadObserver()).toBe(true);
    expect(searchOrderPage).toHaveBeenCalledTimes(4);
  });
});

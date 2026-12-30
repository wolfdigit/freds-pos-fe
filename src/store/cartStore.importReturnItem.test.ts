import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setBoundCartUserId } from '@/auth/cartOwner';
import type { CheckoutOrder, CheckoutOrderItem } from '@/types/checkout';
import { useCartStore } from './cartStore';

function saleLine(id: string): CheckoutOrderItem {
  return {
    id,
    productId: 'prod-shared',
    sku: 'SKU-SHARED',
    name: '拆行商品',
    unitPrice: 350,
    originalPrice: 350,
    isManualPrice: false,
    quantity: 1,
    subtotal: 350,
    returnedQuantity: 0,
  };
}

function splitSaleOrder(): CheckoutOrder {
  const createdAt = '2026-11-18T10:00:00.000Z';
  return {
    id: 'order-split',
    orderNumber: 'SO-SPLIT-0001',
    cashierId: 'staff-001',
    cashierName: '店長',
    status: 'completed',
    items: [saleLine('oi-line-0'), saleLine('oi-line-1')],
    itemsSubtotal: 700,
    discountAmount: 0,
    shippingFee: 0,
    totalAmount: 700,
    payments: [],
    createdAt,
    updatedAt: createdAt,
  };
}

describe('cartStore importReturnItem (split original lines)', () => {
  beforeEach(() => {
    setBoundCartUserId('user-1');
    useCartStore.setState({ items: [], attachedCustomer: null, shippingFee: 0, orderNote: '', highlightTokens: {} });
  });

  afterEach(() => {
    setBoundCartUserId(null);
  });

  it('keeps separate cart lines per originalOrderItemId when the same product was split on the sale', () => {
    const order = splitSaleOrder();
    const cart = () => useCartStore.getState();

    cart().importReturnItem(order, order.items[0], 1);
    cart().importReturnItem(order, order.items[1], 1);

    const returns = cart().items.filter((i) => i.quantity < 0);
    expect(returns).toHaveLength(2);
    expect(returns.map((i) => i.originalOrderItemId).sort()).toEqual(['oi-line-0', 'oi-line-1']);
  });
});
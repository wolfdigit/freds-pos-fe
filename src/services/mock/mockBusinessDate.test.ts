import { beforeEach, describe, expect, it } from 'vitest';
import type { CheckoutOrder } from '@/types/checkout';
import { MockCheckoutService } from './mockCheckoutService';
import { setOrders } from './storageHelper';

function order(id: string, createdAt: string): CheckoutOrder {
  return {
    id,
    orderNumber: `SO-${id}`,
    status: 'completed',
    items: [],
    itemsSubtotal: 0,
    discountAmount: 0,
    shippingFee: 0,
    totalAmount: 0,
    payments: [],
    createdAt,
  } as unknown as CheckoutOrder;
}

describe('mock checkout businessDate', () => {
  beforeEach(() => {
    localStorage.clear();
    setOrders([
      order('prev', '2026-11-30T15:59:59.000Z'),
      order('first', '2026-11-30T16:00:00.000Z'),
      order('last', '2026-12-01T15:59:59.000Z'),
      order('next', '2026-12-01T16:00:00.000Z'),
    ]);
  });

  it('keeps only orders inside the Taipei day', async () => {
    const rows = await new MockCheckoutService().getOrderHistory({ businessDate: '2026-12-01' });
    expect(rows.map((row) => row.id).sort()).toEqual(['first', 'last']);
  });
});

import { beforeEach, describe, expect, it } from 'vitest';
import type { CheckoutOrder, PaymentTender } from '@/types/checkout';
import { useSessionStore } from '@/store/sessionStore';
import { MockCheckoutService } from './mockCheckoutService';
import { getOrders, setOrders } from './storageHelper';

function order(id: string, branchId: string, payments: PaymentTender[]): CheckoutOrder {
  const total = payments.reduce((sum, p) => sum + p.amount, 0);
  return {
    id,
    orderNumber: `SO-${id}`,
    branchId,
    branchName: branchId,
    cashierId: 'c',
    cashierName: 'Fred',
    status: 'completed',
    items: [],
    itemsSubtotal: total,
    discountAmount: 0,
    shippingFee: 0,
    totalAmount: total,
    payments,
    createdAt: '2026-11-30T02:00:00.000Z',
    updatedAt: '2026-11-30T02:00:00.000Z',
  };
}

const service = new MockCheckoutService();

describe('MockCheckoutService.updateOrderPayments', () => {
  beforeEach(() => {
    localStorage.clear();
    setOrders([
      order('cash', '奇可門市', [{ type: 'cash', name: '現金', amount: 100, tenderedCash: 500, changeAmount: 400 }]),
      order('refund', '奇可門市', [{ type: 'cash', name: '現金退款', amount: -100 }]),
      order('split', '奇可門市', [
        { type: 'cash', name: '現金', amount: 60 },
        { type: 'line_pay', name: 'LINE Pay', amount: 40 },
      ]),
      order('tainan', '台南門市', [{ type: 'cash', name: '現金', amount: 100 }]),
    ]);
    useSessionStore.setState({ storeName: '奇可門市', userRole: 'admin', cashierName: '店長 Fred', cashierId: 'staff-001' });
  });

  it('changes cash to card, clears change, and records who/when/before/after/reason', async () => {
    const updated = await service.updateOrderPayments('cash', {
      payments: [{ type: 'credit_card_physical' }],
      reason: ' 客人改刷卡 ',
    });
    expect(updated.payments).toEqual([{ type: 'credit_card_physical', name: '信用卡', amount: 100 }]);
    expect(updated.totalAmount).toBe(100);
    expect(updated.updatedBy).toBe('店長 Fred');
    expect(updated.paymentChanges).toHaveLength(1);
    expect(updated.paymentChanges![0]).toMatchObject({
      changedBy: '店長 Fred',
      storeName: '奇可門市',
      reason: '客人改刷卡',
      before: [{ lineNo: 1, type: 'cash', name: '現金', amount: 100 }],
      after: [{ lineNo: 1, type: 'credit_card_physical', name: '信用卡', amount: 100 }],
    });
    expect(getOrders().find((o) => o.id === 'cash')).toEqual(updated);
  });

  it('keeps the 退款 suffix on refunds and treats blank reason as none', async () => {
    const updated = await service.updateOrderPayments('refund', { payments: [{ type: 'line_pay' }], reason: '  ' });
    expect(updated.payments[0]).toMatchObject({ type: 'line_pay', name: 'LINE Pay退款', amount: -100 });
    expect(updated.paymentChanges![0].reason).toBeNull();
  });

  it('writes nothing when no method changes', async () => {
    const before = getOrders().find((o) => o.id === 'cash');
    const result = await service.updateOrderPayments('cash', { payments: [{ type: 'cash' }], reason: '沒改' });
    expect(result).toEqual(before);
    expect(result.paymentChanges).toBeUndefined();
  });

  it('requires the same line count and keeps split amounts', async () => {
    await expect(service.updateOrderPayments('split', { payments: [{ type: 'cash' }] })).rejects.toMatchObject({
      code: 'INVALID_PAYMENT',
    });
    const updated = await service.updateOrderPayments('split', {
      payments: [{ type: 'cash' }, { type: 'bank_transfer_ubot' }],
    });
    expect(updated.payments.map((p) => [p.type, p.name, p.amount])).toEqual([
      ['cash', '現金', 60],
      ['bank_transfer_ubot', '轉帳(聯邦)', 40],
    ]);
  });

  it('rejects unknown orders', async () => {
    await expect(service.updateOrderPayments('missing', { payments: [{ type: 'cash' }] })).rejects.toMatchObject({
      code: 'ORDER_NOT_FOUND',
    });
  });

  it('lets staff edit only login-store orders; admin edits any store', async () => {
    useSessionStore.setState({ userRole: 'staff', storeName: '奇可門市', cashierName: '店員乙' });
    await expect(service.updateOrderPayments('tainan', { payments: [{ type: 'cod' }] })).rejects.toMatchObject({
      code: 'PAYMENT_EDIT_FORBIDDEN',
    });
    const own = await service.updateOrderPayments('cash', { payments: [{ type: 'cod' }] });
    expect(own.paymentChanges![0].changedBy).toBe('店員乙');

    useSessionStore.setState({ userRole: 'admin', storeName: '' });
    const other = await service.updateOrderPayments('tainan', { payments: [{ type: 'cod' }] });
    expect(other.payments[0].name).toBe('貨到付款');
    expect(other.paymentChanges![0].storeName).toBeNull();
  });
});

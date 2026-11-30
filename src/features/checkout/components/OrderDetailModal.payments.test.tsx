import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { CheckoutOrder } from '@/types/checkout';
import { OrderDetailModal } from './OrderDetailModal';

function order(extra: Partial<CheckoutOrder> = {}): CheckoutOrder {
  return {
    id: 'ord-1', orderNumber: 'SO-20261130-100000-0001', createdAt: '2026-11-30T02:00:00Z', updatedAt: '2026-11-30T02:00:00Z',
    cashierId: 'c', cashierName: 'Fred', status: 'completed', items: [],
    payments: [{ type: 'credit_card_physical', name: '信用卡', amount: 100 }],
    itemsSubtotal: 100, shippingFee: 0, totalAmount: 100, discountAmount: 0,
    ...extra,
  } as CheckoutOrder;
}

describe('OrderDetailModal 更改付款方式', () => {
  it('shows the edit button only when the caller passes onEditPayments', () => {
    const onEdit = vi.fn();
    const { rerender } = render(<OrderDetailModal open order={order()} onClose={vi.fn()} />);
    expect(screen.queryByRole('button', { name: '更改付款方式' })).toBeNull();
    rerender(<OrderDetailModal open order={order()} onClose={vi.fn()} onEditPayments={onEdit} />);
    fireEvent.click(screen.getByRole('button', { name: '更改付款方式' }));
    expect(onEdit).toHaveBeenCalledTimes(1);
  });

  it('lists change history in Asia/Taipei with who, before → after and reason', () => {
    render(
      <OrderDetailModal
        open
        onClose={vi.fn()}
        order={order({
          paymentChanges: [
            {
              id: 'pch-1',
              changedAt: '2026-11-30T06:05:09Z',
              changedBy: '店員乙',
              changedByAccountId: 'acct-1',
              storeName: '奇可門市',
              reason: '客人改刷卡',
              before: [{ lineNo: 1, type: 'cash', name: '現金', amount: 100 }],
              after: [{ lineNo: 1, type: 'credit_card_physical', name: '信用卡', amount: 100 }],
            },
          ],
        })}
      />,
    );
    const history = screen.getByTestId('payment-change-history');
    expect(within(history).getByText(/2026-11-30 14:05:09 · 店員乙/)).toBeInTheDocument();
    expect(history).toHaveTextContent('現金 → 信用卡');
    expect(history).toHaveTextContent('原因：客人改刷卡');
  });

  it('has no history section when nothing changed', () => {
    render(<OrderDetailModal open order={order()} onClose={vi.fn()} />);
    expect(screen.queryByTestId('payment-change-history')).toBeNull();
  });
});

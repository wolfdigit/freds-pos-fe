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

  it('lists change history in the browser time zone with who, before → after and reason', () => {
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
    expect(within(history).getByText(/2026-11-29 22:05:09 · 店員乙/)).toBeInTheDocument();
    expect(history).toHaveTextContent('現金支付 → 信用卡付款');
    expect(history).toHaveTextContent('原因：客人改刷卡');
  });

  it('shows the locked pill instead of the button when the caller marks payments locked', () => {
    render(<OrderDetailModal open order={order()} onClose={vi.fn()} paymentEditLocked />);
    expect(screen.getByTestId('payment-edit-locked')).toHaveTextContent('僅可修改登入門市付款紀錄');
    expect(screen.queryByRole('button', { name: '更改付款方式' })).toBeNull();
  });

  it('shows no pill when the button is shown or nothing is passed', () => {
    const { rerender } = render(<OrderDetailModal open order={order()} onClose={vi.fn()} onEditPayments={vi.fn()} />);
    expect(screen.queryByTestId('payment-edit-locked')).toBeNull();
    rerender(<OrderDetailModal open order={order()} onClose={vi.fn()} />);
    expect(screen.queryByTestId('payment-edit-locked')).toBeNull();
  });

  it('never shows a 找零 row, even for legacy payloads with changeAmount: null', () => {
    const legacy = order({
      payments: [{ type: 'cash', name: '現金', amount: 100, changeAmount: null } as unknown as CheckoutOrder['payments'][number]],
    });
    render(<OrderDetailModal open order={legacy} onClose={vi.fn()} />);
    expect(screen.queryByText(/找零/)).toBeNull();
  });

  it('shows the payment method under 實收總金額, not as a tag beside the order number', () => {
    render(<OrderDetailModal open order={order()} onClose={vi.fn()} />);
    expect(screen.queryByText('付款明細')).toBeNull();
    expect(screen.queryByTestId('order-payment-badges')).toBeNull();
    expect(screen.getByTestId('order-payment-methods')).toHaveTextContent('付款方式信用卡付款');
    expect(screen.getByText('正常完成')).toBeInTheDocument();
    expect(screen.getAllByText('信用卡付款')).toHaveLength(1);
  });

  it('lists each method with its amount if legacy data has several payments', () => {
    render(
      <OrderDetailModal
        open
        onClose={vi.fn()}
        order={order({
          payments: [
            { type: 'cash', name: '現金', amount: 60 },
            { type: 'line_pay', name: 'LINE Pay', amount: 40 },
          ],
        })}
      />,
    );
    const methods = screen.getByTestId('order-payment-methods');
    expect(methods).toHaveTextContent('現金支付 NT$ 60');
    expect(methods).toHaveTextContent('LINE Pay NT$ 40');
    expect(methods).not.toHaveTextContent('組合支付');
  });

  it('shows the order note in its own row only when present', () => {
    const { rerender } = render(<OrderDetailModal open order={order()} onClose={vi.fn()} />);
    expect(screen.queryByTestId('order-note')).toBeNull();
    rerender(<OrderDetailModal open order={order({ note: 'QA-下午取貨' })} onClose={vi.fn()} />);
    expect(screen.getByTestId('order-note')).toHaveTextContent('訂單備註：QA-下午取貨');
  });

  it('has no history section when nothing changed', () => {
    render(<OrderDetailModal open order={order()} onClose={vi.fn()} />);
    expect(screen.queryByTestId('payment-change-history')).toBeNull();
  });

  it('marks return lines with a red [退貨] prefix in the detail modal', () => {
    render(
      <OrderDetailModal
        open
        onClose={vi.fn()}
        order={order({
          status: 'refunded',
          items: [
            {
              id: 'oi-ord-1-0',
              productId: 'p1', sku: 'SKU-1', name: 'Ferrari SF-25 CL16', quantity: -1,
              unitPrice: 350, originalPrice: 350, subtotal: -350, isManualPrice: false,
            },
          ],
        })}
      />,
    );
    const name = screen.getByText('[退貨] Ferrari SF-25 CL16');
    expect(name).toHaveClass('text-rose-400');
  });
});

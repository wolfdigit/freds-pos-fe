import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { PaymentModal } from './PaymentModal';
import { taipeiToday } from '@/utils/date';
import { defaultTenderType, isUnlinkedReturnCart, mainPaymentType, type CartItem } from '@/store/cartStore';

function renderModal(props: Partial<Parameters<typeof PaymentModal>[0]> = {}) {
  const onConfirm = vi.fn();
  render(
    <PaymentModal open totalAmount={-100} isSubmitting={false} onClose={() => {}} onConfirm={onConfirm} {...props} />,
  );
  return onConfirm;
}

describe('PaymentModal 退貨營業日與預設付款', () => {
  it('未綁原單的退貨顯示營業日（預設今天），並送出改過的日期', () => {
    const onConfirm = renderModal({ askBusinessDate: true });
    const input = screen.getByTestId('payment-business-date') as HTMLInputElement;
    expect(input.value).toBe(taipeiToday());
    fireEvent.change(input, { target: { value: '2025-03-04' } });
    fireEvent.click(screen.getByRole('button', { name: /完成退款/ }));
    expect(onConfirm).toHaveBeenCalledWith(
      [{ type: 'cash', name: '現金退款', amount: -100 }],
      { businessDate: '2025-03-04' },
    );
  });

  it('不是未綁原單的退貨時不顯示營業日、不送日期', () => {
    const onConfirm = renderModal();
    expect(screen.queryByTestId('payment-business-date')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /完成退款/ }));
    expect(onConfirm).toHaveBeenCalledWith([{ type: 'cash', name: '現金退款', amount: -100 }], undefined);
  });

  it('預選原單付款方式，店員可改', () => {
    const onConfirm = renderModal({ defaultMethod: 'line_pay' });
    expect(screen.getByRole('button', { name: '確認以【LINE Pay】完成退款' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '信用卡退款' }));
    fireEvent.click(screen.getByRole('button', { name: /完成退款/ }));
    expect(onConfirm.mock.calls[0][0][0].type).toBe('credit_card_physical');
  });
});

describe('cartStore 退貨輔助', () => {
  const base: CartItem = {
    productId: 'p',
    sku: 's',
    name: 'n',
    brand: '',
    originalPrice: 100,
    unitPrice: 100,
    isManualPrice: false,
    quantity: -1,
  };

  it('原單主要付款方式取金額最大的那筆', () => {
    expect(
      mainPaymentType({
        payments: [
          { type: 'cash', name: '現金', amount: 100 },
          { type: 'line_pay', name: 'LINE Pay', amount: 300 },
        ],
      }),
    ).toBe('line_pay');
    expect(mainPaymentType({ payments: [] })).toBeUndefined();
  });

  it('預設付款：有原單用第一張原單的方式，否則現金', () => {
    expect(defaultTenderType([base])).toBe('cash');
    expect(
      defaultTenderType([
        { ...base, originalOrderId: 'o1', originalOrderPaymentType: 'cod' },
        { ...base, originalOrderId: 'o2', originalOrderPaymentType: 'line_pay' },
      ]),
    ).toBe('cod');
  });

  it('只有整張未綁原單的退貨才算', () => {
    expect(isUnlinkedReturnCart([base])).toBe(true);
    expect(isUnlinkedReturnCart([{ ...base, originalOrderId: 'o1' }])).toBe(false);
    expect(isUnlinkedReturnCart([base, { ...base, quantity: 1 }])).toBe(false);
    expect(isUnlinkedReturnCart([])).toBe(false);
  });
});

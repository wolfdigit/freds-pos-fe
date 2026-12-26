import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { PaymentModal } from './PaymentModal';
import { CartSummary } from './CartSummary';
import { systemService } from '@/services';
import { useSessionStore } from '@/store/sessionStore';
import type { StoreDto } from '@/types/system';
import { taipeiToday } from '@/utils/date';
import { defaultTenderType, isUnlinkedReturnCart, mainPaymentType, type CartItem } from '@/store/cartStore';

function renderModal(props: Partial<Parameters<typeof PaymentModal>[0]> = {}) {
  const onConfirm = vi.fn();
  render(
    <PaymentModal open totalAmount={-100} isSubmitting={false} onClose={() => {}} onConfirm={onConfirm} {...props} />,
  );
  return onConfirm;
}

describe('PaymentModal 退貨營業日、歸屬門市與預設付款', () => {
  beforeEach(() => {
    useSessionStore.setState({ storeName: '台北旗艦店' });
    vi.spyOn(systemService, 'listStoreChoices').mockResolvedValue([
      { name: '台北旗艦店' } as StoreDto,
      { name: '官網' } as StoreDto,
    ]);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    useSessionStore.setState({ storeName: '' });
  });

  it('未綁原單的退貨顯示營業日（預設今天）與歸屬門市（預設登入門市），並送出改過的值', async () => {
    const onConfirm = renderModal({ askBusinessDate: true });
    const dateInput = screen.getByTestId('payment-business-date') as HTMLInputElement;
    expect(dateInput.value).toBe(taipeiToday());
    const storeSelect = screen.getByTestId('payment-attributed-store') as HTMLSelectElement;
    await waitFor(() => expect(storeSelect.options.length).toBe(2));
    expect(storeSelect.value).toBe('台北旗艦店');

    fireEvent.change(dateInput, { target: { value: '2025-03-04' } });
    fireEvent.change(storeSelect, { target: { value: '官網' } });
    fireEvent.click(screen.getByRole('button', { name: /完成退款/ }));
    expect(onConfirm).toHaveBeenCalledWith(
      [{ type: 'cash', name: '現金支付退款', amount: -100 }],
      { businessDate: '2025-03-04', attributedBranchId: '官網' },
    );
  });

  it('不是未綁原單的退貨時不顯示營業日與歸屬門市、不送選項', () => {
    const onConfirm = renderModal();
    expect(screen.queryByTestId('payment-business-date')).toBeNull();
    expect(screen.queryByTestId('payment-attributed-store')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /完成退款/ }));
    expect(onConfirm).toHaveBeenCalledWith([{ type: 'cash', name: '現金支付退款', amount: -100 }], undefined);
  });

  it('預選原單付款方式，店員可改', () => {
    const onConfirm = renderModal({ defaultMethod: 'line_pay' });
    expect(screen.getByRole('button', { name: '確認以【LINE Pay】完成退款' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '信用卡付款退款' }));
    fireEvent.click(screen.getByRole('button', { name: /完成退款/ }));
    expect(onConfirm.mock.calls[0][0][0].type).toBe('credit_card_physical');
  });

  it('原單跨不同營業日時立即顯示提示並停用確認按鈕', () => {
    const onConfirm = renderModal({ mixedOriginalDates: true });
    expect(screen.getByTestId('payment-mixed-original-dates-warning')).toHaveTextContent('原單跨不同營業日');
    const confirmBtn = screen.getByRole('button', { name: /完成退款/ });
    expect(confirmBtn).toBeDisabled();
    fireEvent.click(confirmBtn);
    expect(onConfirm).not.toHaveBeenCalled();
  });
});

describe('CartSummary 跨日原單提早擋下', () => {
  it('mixedOriginalDates 為 true 時顯示提示並停用退貨處置按鈕', () => {
    const onCheckout = vi.fn();
    render(
      <CartSummary
        originalTotal={-500}
        returnOriginalTotal={-500}
        shippingFee={0}
        onShippingFeeChange={() => {}}
        totalAmount={-500}
        itemCount={2}
        returnItemCount={2}
        mixedOriginalDates
        onClear={() => {}}
        onCheckout={onCheckout}
      />,
    );
    expect(screen.getByTestId('mixed-original-dates-warning')).toHaveTextContent('原單跨不同營業日');
    const btn = screen.getByRole('button', { name: '確認退貨處置' });
    expect(btn).toBeDisabled();
    fireEvent.click(btn);
    expect(onCheckout).not.toHaveBeenCalled();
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
          { type: 'cash', name: '現金支付', amount: 100 },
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

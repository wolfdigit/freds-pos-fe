import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import type { CheckoutOrder } from '@/types/checkout';
import { OrderDetailModal } from './OrderDetailModal';

function line(name: string, originalPrice: number, unitPrice: number, quantity: number, points = false) {
  return {
    productId: name, sku: 'SKU-' + name, name, originalPrice, unitPrice, quantity,
    isManualPrice: originalPrice !== unitPrice && !points, subtotal: unitPrice * quantity,
    pointsDiscountApplied: points,
  };
}

function order(items: ReturnType<typeof line>[]): CheckoutOrder {
  const itemsSubtotal = items.reduce((s, i) => s + i.subtotal, 0);
  return {
    id: 'ord-1', orderNumber: 'SO-20261118-120000-0001', createdAt: '2026-11-18T04:00:00Z',
    cashierId: 'c', cashierName: 'Fred', status: 'completed', items, payments: [],
    itemsSubtotal, shippingFee: 0, totalAmount: itemsSubtotal, discountAmount: 0, pointsDiscountAmount: 0,
  } as unknown as CheckoutOrder;
}

// A 原價、B 減價 50、C 加價 100、D 點數折抵 500→140
const sample = () => order([line('A', 500, 500, 2), line('B', 500, 450, 1), line('C', 500, 600, 1), line('D', 500, 140, 1, true)]);

function lineTexts(): string[] {
  return screen.getAllByTestId('order-detail-line-amounts').map((el) => (el.textContent ?? '').replace(/\s+/g, ''));
}

describe('OrderDetailModal 報表查看明細：品項列出原價與價格調整／點數折抵', () => {
  it('receiptLineBreakdown shows original price and the per-line 價格調整 (discount negative, markup positive) or 點數折抵', () => {
    render(<OrderDetailModal open order={sample()} onClose={vi.fn()} receiptLineBreakdown />);
    const texts = lineTexts();
    expect(texts).toHaveLength(4);
    expect(texts[0]).toBe('NT$500×2NT$1,000');
    expect(texts[1]).toBe('NT$500×1NT$500價格調整-NT$50×1-NT$50');
    expect(texts[2]).toBe('NT$500×1NT$500價格調整+NT$100×1+NT$100');
    expect(texts[3]).toBe('NT$500×1NT$500點數折抵-NT$360×1-NT$360');
  });

  it('without the prop (checkout) keeps the charged unit price only', () => {
    render(<OrderDetailModal open order={sample()} onClose={vi.fn()} />);
    expect(screen.queryByTestId('order-detail-line-amounts')).toBeNull();
    expect(screen.getByText(/NT\$ 450 × 1 =/)).toBeInTheDocument();
    expect(within(document.body).queryByText('價格調整 -NT$50')).toBeNull();
  });
});

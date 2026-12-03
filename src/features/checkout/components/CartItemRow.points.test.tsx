import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { CartItem } from '@/store/cartStore';
import { CartItemRow } from './CartItemRow';

const base: CartItem = {
  productId: 'a',
  sku: 'SKU-A',
  name: '模型 A',
  brand: 'B',
  originalPrice: 500,
  unitPrice: 500,
  isManualPrice: false,
  quantity: 1,
};

function renderRow(item: CartItem, pointsDiscount: Parameters<typeof CartItemRow>[0]['pointsDiscount']) {
  return render(
    <CartItemRow
      item={item}
      index={1}
      onUpdateQuantity={vi.fn()}
      onUpdatePrice={vi.fn()}
      onRemove={vi.fn()}
      pointsDiscount={pointsDiscount}
    />
  );
}

describe('CartItemRow 點數折抵 $360', () => {
  it('keeps the disabled checkbox with the reason and triggers onDisabledClick when clicked', () => {
    const onToggle = vi.fn();
    const onDisabledClick = vi.fn();
    renderRow(
      { ...base, quantity: 2 },
      { applied: false, disabledReason: '此商品已有點數折抵項', onDisabledClick, onToggle }
    );
    const box = screen.getByRole('checkbox', { name: /此商品已有點數折抵項/ });
    expect(box).toBeDisabled();
    expect(screen.queryByText(/點數折抵 \$360/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('（此商品已有點數折抵項）'));
    expect(onDisabledClick).toHaveBeenCalledTimes(1);
    expect(onToggle).not.toHaveBeenCalled();
  });

  it('toggles and allows price, reason, and quantity edits on the points line', () => {
    const onToggle = vi.fn();
    const onUpdateQuantity = vi.fn();
    const { rerender } = renderRow(base, { applied: false, onToggle });
    fireEvent.click(screen.getByRole('checkbox', { name: /點數折抵 \$360/ }));
    expect(onToggle).toHaveBeenCalledWith(true);

    const redeemed: CartItem = {
      ...base,
      unitPrice: 140,
      pointsDiscountApplied: true,
      pointsBasePrice: 500,
      priceChangeReason: '點數折抵',
    };
    rerender(
      <CartItemRow
        item={redeemed}
        index={1}
        onUpdateQuantity={onUpdateQuantity}
        onUpdatePrice={vi.fn()}
        onUpdatePriceReason={vi.fn()}
        onRemove={vi.fn()}
        pointsDiscount={{ applied: true, onToggle }}
      />
    );
    expect(screen.getByRole('checkbox', { name: /點數折抵 \$360/ })).toBeChecked();
    expect(screen.getByTitle('直接修改單價')).not.toHaveAttribute('readonly');
    expect(screen.getByLabelText('改價原因：點數折抵')).toBeInTheDocument();
    const qtyInput = screen.getByTitle('修改點數折抵的件數');
    expect(qtyInput).not.toBeDisabled();
    fireEvent.click(screen.getByTitle('增加數量 (+1)'));
    expect(onUpdateQuantity).toHaveBeenCalledWith(2);
    fireEvent.click(screen.getByRole('checkbox', { name: /點數折抵 \$360/ }));
    expect(onToggle).toHaveBeenLastCalledWith(false);
  });
});

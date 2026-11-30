import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Product } from '@/types/product';

const transferStock = vi.fn().mockResolvedValue(true);

vi.mock('@/services', () => ({
  productService: {
    transferStock: (...args: unknown[]) => transferStock(...args),
  },
}));

const MOCK_LOCATIONS = [
  { id: 'loc-store', name: '門市現貨', icon: '🏪', storeNames: [], returnedStoreNames: [], preorderStoreNames: [] },
  { id: 'loc-wh', name: '後方倉庫', icon: '📦', storeNames: [], returnedStoreNames: [], preorderStoreNames: [] },
  { id: 'loc-neg', name: '調度暫存', icon: '🚚', storeNames: [], returnedStoreNames: [], preorderStoreNames: [] },
];

vi.mock('../hooks/useLocations', () => ({
  useLocations: () => ({
    locations: MOCK_LOCATIONS,
  }),
}));

import { StockTransferModal } from './StockTransferModal';

const sampleProduct: Product = {
  id: 'prod-1',
  sku: '18-56801CL16',
  normalizedSku: '1856801CL16',
  barcode: '18-56801CL16',
  name: 'Ferrari SF-25 CL16',
  brand: 'Bburago',
  listPrice: 1500,
  status: 'active',
  totalInventory: 8,
  loginStoreQuantity: 2,
  loginStoreReturnedQuantity: 0,
  inventories: [
    { location: 'loc-store', locationName: '門市現貨', quantity: 2 },
    { location: 'loc-wh', locationName: '後方倉庫', quantity: 9 },
    { location: 'loc-neg', locationName: '調度暫存', quantity: -3 },
  ],
};

describe('StockTransferModal 調撥數量與調撥原因', () => {
  beforeEach(() => {
    transferStock.mockClear();
  });

  it('omits reason when left blank on single-product transfer', async () => {
    const onTransferred = vi.fn();
    render(<StockTransferModal product={sampleProduct} onClose={vi.fn()} onTransferred={onTransferred} />);

    expect(screen.getByLabelText('4. 調撥原因')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '移動來源地點全部非零數量' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '調撥這個商品' }));

    await waitFor(() => expect(onTransferred).toHaveBeenCalled());
    expect(transferStock).toHaveBeenCalledWith({
      productId: 'prod-1',
      fromLocation: 'loc-store',
      toLocation: 'loc-wh',
      quantity: 1,
    });
  });

  it('sends trimmed reason for single-product transfer and resets reason when product changes', async () => {
    const onTransferred = vi.fn();
    const { rerender } = render(
      <StockTransferModal product={sampleProduct} onClose={vi.fn()} onTransferred={onTransferred} />
    );

    await userEvent.type(screen.getByLabelText('4. 調撥原因'), '  門市補貨  ');
    await userEvent.click(screen.getByRole('button', { name: '調撥這個商品' }));

    await waitFor(() => expect(onTransferred).toHaveBeenCalled());
    expect(transferStock).toHaveBeenCalledWith({
      productId: 'prod-1',
      fromLocation: 'loc-store',
      toLocation: 'loc-wh',
      quantity: 1,
      reason: '門市補貨',
    });

    rerender(
      <StockTransferModal
        product={{ ...sampleProduct, id: 'prod-2' }}
        onClose={vi.fn()}
        onTransferred={onTransferred}
      />
    );
    expect(screen.getByLabelText('4. 調撥原因')).toHaveValue('');
  });

  it('fills transfer quantity with source location total (>= 0) near the quantity input', async () => {
    const user = userEvent.setup();
    const onTransferred = vi.fn();
    render(<StockTransferModal product={sampleProduct} onClose={vi.fn()} onTransferred={onTransferred} />);

    const qtyInput = screen.getByLabelText(/3\. 這個商品的調撥數量/);
    expect(qtyInput).toHaveValue(1);

    // 預設來源「門市現貨」有 2 台
    const fillBtn = screen.getByRole('button', { name: '填入來源總量 (2)' });
    await user.click(fillBtn);
    expect(qtyInput).toHaveValue(2);

    // 切換來源至「後方倉庫」（9 台），同時改目標為「門市現貨」
    const whButtons = screen.getAllByRole('button', { name: /後方倉庫/ });
    await user.click(whButtons[0]);
    const storeButtons = screen.getAllByRole('button', { name: /門市現貨/ });
    await user.click(storeButtons[1]);

    const updatedFillBtn = screen.getByRole('button', { name: '填入來源總量 (9)' });
    await user.click(updatedFillBtn);
    expect(qtyInput).toHaveValue(9);

    await user.click(screen.getByRole('button', { name: '調撥這個商品' }));
    await waitFor(() =>
      expect(transferStock).toHaveBeenCalledWith({
        productId: 'prod-1',
        fromLocation: 'loc-wh',
        toLocation: 'loc-store',
        quantity: 9,
      })
    );
  });

  it('clamps negative source location quantity to 0 when filling source total', async () => {
    const user = userEvent.setup();
    render(<StockTransferModal product={sampleProduct} onClose={vi.fn()} onTransferred={vi.fn()} />);

    const qtyInput = screen.getByLabelText(/3\. 這個商品的調撥數量/);

    // 切換來源至負數庫存地點「調度暫存」（-3 台）
    const negButtons = screen.getAllByRole('button', { name: /調度暫存/ });
    await user.click(negButtons[0]);

    const fillBtn = screen.getByRole('button', { name: '填入來源總量 (0)' });
    await user.click(fillBtn);
    expect(qtyInput).toHaveValue(0);
    expect(screen.getByRole('button', { name: '調撥這個商品' })).toBeDisabled();
  });
});

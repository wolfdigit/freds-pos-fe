import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { productService } from '@/services';
import type { Product } from '@/types/product';
import { ProductEditModal } from './ProductEditModal';

const MOCK_PRODUCT: Product = {
  id: 'prod-1',
  sku: 'AA-79121',
  normalizedSku: 'AA79121',
  barcode: '4981932075266',
  brand: 'AutoArt',
  name: 'Skyline GT-R',
  listPrice: 5200,
  inventories: [],
  totalInventory: 0,
  loginStoreQuantity: 0,
  loginStoreReturnedQuantity: 0,
};

describe('ProductEditModal barcode numeric lock', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('locks barcode to digits only, warns on IME composition / non-digits, and submits sanitized digits', async () => {
    const updateSpy = vi.spyOn(productService, 'updateProduct').mockResolvedValue(MOCK_PRODUCT);
    const onSuccess = vi.fn();
    const onClose = vi.fn();

    render(<ProductEditModal product={MOCK_PRODUCT} onClose={onClose} onSuccess={onSuccess} />);

    const barcodeInput = screen.getByLabelText(/國際條碼/) as HTMLInputElement;
    expect(barcodeInput).toHaveAttribute('inputmode', 'numeric');
    expect(barcodeInput.value).toBe('4981932075266');

    // 觸發中文輸入法組字時顯示提示，組字結束後清除非數字
    fireEvent.compositionStart(barcodeInput);
    expect(screen.getByText(/僅允許輸入數字，請切換至英數輸入法/)).toBeInTheDocument();
    fireEvent.change(barcodeInput, { target: { value: '4981932075266ㄩㄢ' } });
    fireEvent.compositionEnd(barcodeInput, { currentTarget: { value: '4981932075266ㄩㄢ' } });
    expect(barcodeInput.value).toBe('4981932075266');

    // 改為新條碼（含非數字字元會被濾除）並送出
    fireEvent.change(barcodeInput, { target: { value: '8801234567890XYZ' } });
    expect(barcodeInput.value).toBe('8801234567890');

    fireEvent.click(screen.getByRole('button', { name: '確認更新' }));

    await waitFor(() => expect(updateSpy).toHaveBeenCalledTimes(1));
    expect(updateSpy).toHaveBeenCalledWith(
      'prod-1',
      expect.objectContaining({
        barcode: '8801234567890',
      })
    );
  });
});

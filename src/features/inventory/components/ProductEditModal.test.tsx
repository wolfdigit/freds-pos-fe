import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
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
    expect(updateSpy.mock.calls[0][1]).not.toHaveProperty('status');
  });
});

describe('ProductEditModal listing actions', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('delists only after confirmation and relists immediately, without closing or saving the form', async () => {
    const updateSpy = vi.spyOn(productService, 'updateProduct').mockImplementation(async (_id, updates) => ({
      ...MOCK_PRODUCT,
      status: updates.status,
      deleted: updates.status === 'deleted',
    }));
    const onSuccess = vi.fn();
    const onClose = vi.fn();
    const user = userEvent.setup();

    render(<ProductEditModal product={MOCK_PRODUCT} onClose={onClose} onSuccess={onSuccess} />);

    const edit = screen.getByRole('dialog', { name: '編輯商品資訊：AA-79121' });
    const delist = within(edit).getByRole('button', { name: '下架' });
    expect(delist).toHaveClass('bg-rose-600');
    expect(within(edit).queryByRole('button', { name: '重新上架' })).not.toBeInTheDocument();

    await user.click(delist);
    expect(updateSpy).not.toHaveBeenCalled();
    const confirm = await screen.findByRole('dialog', { name: '下架商品' });

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: '下架商品' })).not.toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: '編輯商品資訊：AA-79121' })).toBeInTheDocument();
    expect(updateSpy).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();

    await user.click(within(edit).getByRole('button', { name: '下架' }));
    await user.click(within(await screen.findByRole('dialog', { name: '下架商品' })).getByRole('button', { name: '確認下架' }));

    await waitFor(() => expect(updateSpy).toHaveBeenCalledTimes(1));
    expect(updateSpy).toHaveBeenCalledWith('prod-1', { status: 'deleted' });
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
    expect(within(edit).getByRole('button', { name: '重新上架' })).toBeInTheDocument();
    expect(within(edit).queryByRole('button', { name: '下架' })).not.toBeInTheDocument();

    await user.click(within(edit).getByRole('button', { name: '重新上架' }));
    await waitFor(() => expect(updateSpy).toHaveBeenCalledTimes(2));
    expect(updateSpy).toHaveBeenLastCalledWith('prod-1', { status: 'active' });
    expect(onSuccess).toHaveBeenCalledTimes(2);
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog', { name: '下架商品' })).not.toBeInTheDocument();
    expect(within(edit).getByRole('button', { name: '下架' })).toBeInTheDocument();
    expect(confirm).not.toBeInTheDocument();
  });

  it('shows 重新上架 for an already delisted product and calls the service immediately', async () => {
    const updateSpy = vi.spyOn(productService, 'updateProduct').mockResolvedValue({
      ...MOCK_PRODUCT,
      status: 'active',
      deleted: false,
    });
    const onSuccess = vi.fn();
    const onClose = vi.fn();
    const user = userEvent.setup();

    render(
      <ProductEditModal
        product={{ ...MOCK_PRODUCT, status: 'deleted', deleted: true }}
        onClose={onClose}
        onSuccess={onSuccess}
      />
    );

    const edit = screen.getByRole('dialog', { name: '編輯商品資訊：AA-79121' });
    expect(within(edit).queryByRole('button', { name: '下架' })).not.toBeInTheDocument();
    await user.click(within(edit).getByRole('button', { name: '重新上架' }));

    await waitFor(() => expect(updateSpy).toHaveBeenCalledTimes(1));
    expect(updateSpy).toHaveBeenCalledWith('prod-1', { status: 'active' });
    expect(screen.queryByRole('dialog', { name: '下架商品' })).not.toBeInTheDocument();
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
    expect(within(edit).getByRole('button', { name: '下架' })).toBeInTheDocument();
  });
});

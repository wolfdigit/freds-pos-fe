import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useToastStore } from '@/components/feedback/toastStore';
import { locationService, productService } from '@/services';
import { useSessionStore } from '@/store/sessionStore';
import type { InventoryLocationDto } from '@/types/inventory';
import type { Product } from '@/types/product';
import { CreateProductModal } from './CreateProductModal';

const LOCATIONS_WITH_OVERLAP: InventoryLocationDto[] = [
  {
    id: 'loc-store',
    name: '奇可門市現貨',
    displayOrder: 1,
    storeNames: ['奇可門市'],
    returnedStoreNames: [],
    preorderStoreNames: [],
    systemRole: null,
  },
  {
    id: 'loc-wh',
    name: '後方倉庫',
    displayOrder: 2,
    storeNames: [],
    returnedStoreNames: [],
    preorderStoreNames: [],
    systemRole: null,
  },
  {
    id: 'loc-company',
    name: '公司總倉',
    displayOrder: 3,
    storeNames: [],
    returnedStoreNames: [],
    preorderStoreNames: [],
    systemRole: 'company',
  },
  {
    id: 'loc-preorder',
    name: '預購保留',
    displayOrder: 6,
    storeNames: [],
    returnedStoreNames: [],
    preorderStoreNames: ['奇可門市'],
    systemRole: 'preorder',
  },
];

describe('CreateProductModal search prefill', () => {
  beforeEach(() => {
    useToastStore.setState({ toasts: [] });
    useSessionStore.setState({ storeName: '奇可門市' });
    vi.spyOn(locationService, 'getLocations').mockResolvedValue([]);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('seeds the barcode field for barcode mode and strips non-ASCII', async () => {
    render(
      <CreateProductModal
        open
        onClose={vi.fn()}
        onSuccess={vi.fn()}
        initialKeyword="ABC-12/3中文"
        initialMode="barcode"
      />
    );
    expect(screen.getByLabelText(/國際條碼/)).toHaveValue('ABC-12/3');
    expect(screen.getByLabelText(/商品貨號/)).toHaveValue('');
    expect(screen.getByLabelText(/商品品名/)).toHaveValue('');
  });

  it('seeds name and SKU for text mode, including a letter-containing SKU', async () => {
    const { rerender } = render(
      <CreateProductModal open onClose={vi.fn()} onSuccess={vi.fn()} initialKeyword="AA-100" initialMode="text" />
    );
    expect(screen.getByLabelText(/商品品名/)).toHaveValue('AA-100');
    expect(screen.getByLabelText(/商品貨號/)).toHaveValue('AA-100');
    expect(screen.getByLabelText(/國際條碼/)).toHaveValue('');

    rerender(
      <CreateProductModal
        open
        onClose={vi.fn()}
        onSuccess={vi.fn()}
        initialKeyword="Skyline R34"
        initialMode="text"
      />
    );
    expect(screen.getByLabelText(/商品品名/)).toHaveValue('Skyline R34');
    expect(screen.getByLabelText(/商品貨號/)).toHaveValue('');
    expect(screen.getByLabelText(/國際條碼/)).toHaveValue('');
  });
});

describe('CreateProductModal featured initial stock locations', () => {
  beforeEach(() => {
    useToastStore.setState({ toasts: [] });
    useSessionStore.setState({ storeName: '奇可門市' });
    vi.spyOn(locationService, 'getLocations').mockResolvedValue(LOCATIONS_WITH_OVERLAP);
    vi.spyOn(productService, 'batchAdjustStock').mockResolvedValue(true);
    vi.spyOn(productService, 'createProduct').mockResolvedValue({
      id: 'prod-1',
      sku: 'AA-100',
      normalizedSku: 'AA100',
      barcode: '4710000000001',
      brand: 'AutoArt',
      name: 'Skyline R34',
      listPrice: 630,
      inventories: [],
      totalInventory: 0,
      loginStoreQuantity: 0,
      loginStoreReturnedQuantity: 0,
    } as Product);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function fillRequiredFields() {
    fireEvent.change(screen.getByLabelText(/商品廠牌/), { target: { value: 'AutoArt' } });
    fireEvent.change(screen.getByLabelText(/商品貨號/), { target: { value: 'AA-100' } });
    fireEvent.change(screen.getByLabelText(/國際條碼/), { target: { value: '4710000000001' } });
    fireEvent.change(screen.getByLabelText(/商品品名/), { target: { value: 'Skyline R34' } });
    fireEvent.change(screen.getByLabelText(/建議售價/), { target: { value: '630' } });
  }

  it('lists store sale, merged preorder, and system company warehouse and saves non-zero initial stock immediately', async () => {
    const onSuccess = vi.fn();
    const onClose = vi.fn();
    render(<CreateProductModal open onClose={onClose} onSuccess={onSuccess} />);

    await waitFor(() => expect(screen.getByText('奇可門市現貨')).toBeInTheDocument());
    expect(screen.getByText(/建檔時直接存檔/)).toBeInTheDocument();
    expect(screen.queryByText(/暫存草稿/)).not.toBeInTheDocument();
    expect(screen.getByText('預購保留')).toBeInTheDocument();
    expect(screen.getByText('公司總倉')).toBeInTheDocument();
    expect(screen.getByText('門市出貨')).toBeInTheDocument();
    expect(screen.getByText('門市預購保留・系統預購保留')).toBeInTheDocument();
    expect(screen.getByText('系統總倉')).toBeInTheDocument();
    expect(screen.queryByText(/後方倉庫/)).not.toBeInTheDocument();

    fillRequiredFields();

    fireEvent.change(screen.getByLabelText(/奇可門市現貨/), { target: { value: '3' } });
    fireEvent.change(screen.getByLabelText(/預購保留/), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText(/公司總倉/), { target: { value: '5' } });

    fireEvent.click(screen.getByRole('button', { name: '確認建檔' }));

    await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1));
    expect(onSuccess).toHaveBeenCalledWith(expect.objectContaining({ id: 'prod-1', sku: 'AA-100' }));
    expect(onSuccess.mock.calls[0]).toHaveLength(1);
    expect(onClose).toHaveBeenCalled();
    expect(productService.batchAdjustStock).toHaveBeenCalledWith({
      adjustments: [
        expect.objectContaining({
          productId: 'prod-1',
          sku: 'AA-100',
          summaryText: '庫存增加 (進貨) +10 台',
          changes: [
            expect.objectContaining({ location: 'loc-store', oldQty: 0, newQty: 3, diff: 3 }),
            expect.objectContaining({ location: 'loc-preorder', oldQty: 0, newQty: 2, diff: 2 }),
            expect.objectContaining({ location: 'loc-company', oldQty: 0, newQty: 5, diff: 5 }),
          ],
        }),
      ],
      note: '新增商品初始庫存',
    });
    expect(useToastStore.getState().toasts.some((toast) => toast.variant === 'success' && toast.message.includes('初始庫存已存檔'))).toBe(true);
  });

  it('does not adjust inventory when every initial quantity is zero', async () => {
    const onSuccess = vi.fn();
    render(<CreateProductModal open onClose={vi.fn()} onSuccess={onSuccess} />);
    await waitFor(() => expect(screen.getByText('奇可門市現貨')).toBeInTheDocument());
    fillRequiredFields();
    fireEvent.click(screen.getByRole('button', { name: '確認建檔' }));
    await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1));
    expect(productService.batchAdjustStock).not.toHaveBeenCalled();
    expect(useToastStore.getState().toasts.some((toast) => toast.message === '新商品建檔成功！')).toBe(true);
  });

  it('still pins the new product when initial stock saving fails', async () => {
    vi.mocked(productService.batchAdjustStock).mockRejectedValueOnce(new Error('stock down'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const onSuccess = vi.fn();
    const onClose = vi.fn();
    render(<CreateProductModal open onClose={onClose} onSuccess={onSuccess} />);
    await waitFor(() => expect(screen.getByText('奇可門市現貨')).toBeInTheDocument());
    fillRequiredFields();
    fireEvent.change(screen.getByLabelText(/公司總倉/), { target: { value: '4' } });
    fireEvent.click(screen.getByRole('button', { name: '確認建檔' }));
    await waitFor(() => expect(onSuccess).toHaveBeenCalledWith(expect.objectContaining({ id: 'prod-1' })));
    expect(onClose).toHaveBeenCalled();
    expect(productService.createProduct).toHaveBeenCalled();
    const toast = useToastStore.getState().toasts.find((row) => row.variant === 'error');
    expect(toast?.message).toContain('商品已建立');
    expect(toast?.message).toContain('初始庫存');
    expect(toast?.message).toContain('商品詳情');
  });

  it('shows 4 separate inputs when store preorder differs from system preorder', async () => {
    vi.spyOn(locationService, 'getLocations').mockResolvedValue([
      ...LOCATIONS_WITH_OVERLAP.map((l) => (l.id === 'loc-preorder' ? { ...l, preorderStoreNames: [] } : l)),
      {
        id: 'loc-store-pre',
        name: '奇可預購區',
        displayOrder: 7,
        storeNames: [],
        returnedStoreNames: [],
        preorderStoreNames: ['奇可門市'],
        systemRole: null,
      },
    ]);

    render(<CreateProductModal open onClose={vi.fn()} onSuccess={vi.fn()} />);

    await waitFor(() => expect(screen.getByText('奇可預購區')).toBeInTheDocument());
    expect(screen.getByText('奇可門市現貨')).toBeInTheDocument();
    expect(screen.getByText('公司總倉')).toBeInTheDocument();
    expect(screen.getByText('預購保留')).toBeInTheDocument();
  });

  it('lets long location names truncate inside the input card', async () => {
    const longName = '這是一個非常非常非常非常非常非常長的庫存地點名稱';
    vi.spyOn(locationService, 'getLocations').mockResolvedValue(
      LOCATIONS_WITH_OVERLAP.map((l) => (l.id === 'loc-store' ? { ...l, name: longName } : l))
    );
    render(<CreateProductModal open onClose={vi.fn()} onSuccess={vi.fn()} />);
    const name = await screen.findByTitle(longName);
    expect(name).toHaveClass('min-w-0', 'max-w-full', 'truncate');
    expect(name.closest('div')).toHaveClass('min-w-0');
  });

  it('accepts letters and symbols, strips IME / full-width paste, and submits the ASCII barcode', async () => {
    render(<CreateProductModal open onClose={vi.fn()} onSuccess={vi.fn()} />);
    const barcodeInput = screen.getByLabelText(/國際條碼/) as HTMLInputElement;
    expect(barcodeInput).toHaveAttribute('inputmode', 'text');
    expect(barcodeInput).not.toHaveAttribute('pattern');
    expect(barcodeInput).toHaveAttribute('autocapitalize', 'off');
    expect(barcodeInput).toHaveAttribute('spellcheck', 'false');

    fireEvent.change(barcodeInput, { target: { value: '  AbC-12/3 .#  ' } });
    expect(barcodeInput.value).toBe('  AbC-12/3 .#  ');
    expect(screen.queryByText(/中文與全形字不會寫入/)).not.toBeInTheDocument();

    fireEvent.change(barcodeInput, { target: { value: '471abcㄅㄆ123' } });
    expect(barcodeInput.value).toBe('471abc123');
    expect(screen.getByText(/中文與全形字不會寫入/)).toBeInTheDocument();

    fireEvent.change(barcodeInput, { target: { value: '471abc1239' } });
    expect(barcodeInput.value).toBe('471abc1239');
    expect(screen.queryByText(/中文與全形字不會寫入/)).not.toBeInTheDocument();

    fireEvent.compositionStart(barcodeInput);
    fireEvent.change(barcodeInput, { target: { value: '471abc1239ㄅㄆ' } });
    fireEvent.compositionEnd(barcodeInput, { currentTarget: { value: '471abc1239中' } });
    expect(barcodeInput.value).toBe('471abc1239');

    fireEvent.change(barcodeInput, { target: { value: '４９８１９３２' } });
    expect(barcodeInput.value).toBe('');
    expect(screen.getByText(/中文與全形字不會寫入/)).toBeInTheDocument();

    fireEvent.change(barcodeInput, { target: { value: '  ABC-12/3  ' } });
    fireEvent.change(screen.getByLabelText(/商品廠牌/), { target: { value: 'AutoArt' } });
    fireEvent.change(screen.getByLabelText(/商品貨號/), { target: { value: 'AA-100' } });
    fireEvent.change(screen.getByLabelText(/商品品名/), { target: { value: 'Skyline R34' } });
    fireEvent.change(screen.getByLabelText(/建議售價/), { target: { value: '630' } });
    fireEvent.click(screen.getByRole('button', { name: '確認建檔' }));
    await waitFor(() =>
      expect(productService.createProduct).toHaveBeenCalledWith(expect.objectContaining({ barcode: 'ABC-12/3' }))
    );
  });
});

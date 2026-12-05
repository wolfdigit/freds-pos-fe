import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useToastStore } from '@/components/feedback/toastStore';
import { locationService, productService } from '@/services';
import { useSessionStore } from '@/store/sessionStore';
import type { InventoryLocationDto } from '@/types/inventory';
import type { Product } from '@/types/product';
import { ProductDetailModal } from './ProductDetailModal';

const SAMPLE_LOCATIONS: InventoryLocationDto[] = [
  {
    id: 'loc-store',
    name: '門市現貨',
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
    id: 'loc-returned',
    name: '退貨品',
    displayOrder: 5,
    storeNames: [],
    returnedStoreNames: ['奇可門市'],
    preorderStoreNames: [],
    systemRole: 'defective',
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

const SAMPLE_PRODUCT: Product = {
  id: 'prod-1',
  sku: 'AA-79122',
  normalizedSku: 'AA79122',
  barcode: '4710000000011',
  brand: 'AutoArt',
  name: 'Nissan GT-R R34',
  scale: '1:18',
  listPrice: 6800,
  inventories: [
    { location: 'loc-store', locationName: '門市現貨', quantity: 4 },
    { location: 'loc-wh', locationName: '後方倉庫', quantity: 7 },
    { location: 'loc-company', locationName: '公司總倉', quantity: 10 },
    { location: 'loc-returned', locationName: '退貨品', quantity: 1 },
    { location: 'loc-preorder', locationName: '預購保留', quantity: 2 },
  ],
  totalInventory: 24,
  loginStoreQuantity: 4,
  loginStoreReturnedQuantity: 1,
  loginStorePreorderQuantity: 2,
};

describe('ProductDetailModal inventory breakdown', () => {
  beforeEach(() => {
    useToastStore.setState({ toasts: [] });
    useSessionStore.setState({ storeName: '奇可門市' });
    vi.spyOn(locationService, 'getLocations').mockResolvedValue(SAMPLE_LOCATIONS);
    vi.spyOn(productService, 'getProductsByBarcode').mockResolvedValue([SAMPLE_PRODUCT]);
    vi.spyOn(productService, 'batchAdjustStock').mockResolvedValue(true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('shows merged store + system featured locations as cards and lists other locations in small chips', async () => {
    render(<ProductDetailModal open product={SAMPLE_PRODUCT} onClose={vi.fn()} />);

    await waitFor(() => expect(screen.getByText('門市預購保留・系統預購保留')).toBeInTheDocument());

    expect(screen.getByText('門市現貨')).toBeInTheDocument();
    expect(screen.getByText('門市可售')).toBeInTheDocument();
    expect(screen.getByText('退貨品')).toBeInTheDocument();
    expect(screen.getByText('門市退貨・系統退貨')).toBeInTheDocument();
    expect(screen.getByText('公司總倉')).toBeInTheDocument();
    expect(screen.getByText('系統總倉')).toBeInTheDocument();

    expect(screen.getByText('4 台')).toBeInTheDocument();
    expect(screen.getByText('2 台')).toBeInTheDocument();
    expect(screen.getByText('1 台')).toBeInTheDocument();
    expect(screen.getByText('10 台')).toBeInTheDocument();
    expect(screen.getByText('24 台')).toBeInTheDocument();

    // Non-featured location stays in small text chips; featured locations are not duplicated as chips
    expect(screen.getByText('後方倉庫 7')).toBeInTheDocument();
    expect(screen.queryByText('門市現貨 4')).not.toBeInTheDocument();
    expect(screen.queryByText('公司總倉 10')).not.toBeInTheDocument();
  });

  it('shows 讀取中 instead of the old 3-card layout while locations load', async () => {
    let resolve: (rows: InventoryLocationDto[]) => void = () => {};
    vi.mocked(locationService.getLocations).mockReturnValue(new Promise((r) => { resolve = r; }));
    render(<ProductDetailModal open product={SAMPLE_PRODUCT} onClose={vi.fn()} />);

    expect(screen.getByText('讀取中')).toBeInTheDocument();
    expect(screen.queryByText('門市退貨')).toBeNull();
    expect(screen.queryByText('門市預購保留')).toBeNull();

    await act(async () => resolve(SAMPLE_LOCATIONS));
    expect(await screen.findByText('門市預購保留・系統預購保留')).toBeInTheDocument();
    expect(screen.queryByText('讀取中')).toBeNull();
  });

  it('lets long location names truncate inside the card', async () => {
    const longName = '這是一個非常非常非常非常非常非常長的庫存地點名稱';
    vi.mocked(locationService.getLocations).mockResolvedValue(
      SAMPLE_LOCATIONS.map((row) => (row.id === 'loc-store' ? { ...row, name: longName } : row))
    );
    render(<ProductDetailModal open product={SAMPLE_PRODUCT} onClose={vi.fn()} />);
    const name = await screen.findByTitle(longName);
    expect(name).toHaveClass('min-w-0', 'max-w-full', 'truncate');
  });

  it('does not load locations while closed, and loads them once opened', async () => {
    const getLocations = vi.mocked(locationService.getLocations);
    const { rerender } = render(<ProductDetailModal open={false} product={null} onClose={vi.fn()} />);
    rerender(<ProductDetailModal open={false} product={SAMPLE_PRODUCT} onClose={vi.fn()} />);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(getLocations).not.toHaveBeenCalled();

    rerender(<ProductDetailModal open product={SAMPLE_PRODUCT} onClose={vi.fn()} />);
    await waitFor(() => expect(getLocations).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('門市預購保留・系統預購保留')).toBeInTheDocument();
  });

  it('stays read-only on checkout (prop omitted) and when allowStockEdit is false', async () => {
    const { rerender } = render(<ProductDetailModal open product={SAMPLE_PRODUCT} onClose={vi.fn()} />);
    expect(await screen.findByText('4 台')).toBeInTheDocument();
    expect(screen.getByText('後方倉庫 7')).toBeInTheDocument();
    expect(screen.queryByRole('spinbutton')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '儲存庫存異動' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '重設' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('異動原因')).not.toBeInTheDocument();
    expect(screen.queryByPlaceholderText(/盤點調整、損壞報廢/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /調撥/ })).not.toBeInTheDocument();
    expect(screen.queryByTestId('stock-net-summary')).not.toBeInTheDocument();

    rerender(<ProductDetailModal open product={SAMPLE_PRODUCT} allowStockEdit={false} onClose={vi.fn()} />);
    expect(screen.getByText('4 台')).toBeInTheDocument();
    expect(screen.queryByRole('spinbutton')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '儲存庫存異動' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /調撥/ })).not.toBeInTheDocument();
  });

  it('edits one product, shows the diff, and saves directly with an optional reason', async () => {
    const onStockSaved = vi.fn();
    const onClose = vi.fn();
    render(
      <ProductDetailModal
        open
        product={SAMPLE_PRODUCT}
        allowStockEdit
        onClose={onClose}
        onStockSaved={onStockSaved}
        showAddToCart={false}
      />
    );

    const storeInput = await screen.findByRole('spinbutton', { name: '門市現貨 庫存' });
    expect(storeInput).toHaveValue(4);
    expect(screen.getByRole('spinbutton', { name: '後方倉庫 庫存' })).toHaveValue(7);
    expect(screen.getByRole('spinbutton', { name: '公司總倉 庫存' })).toHaveValue(10);
    expect(screen.queryByText('後方倉庫 7')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '庫存狀況' })).toBeInTheDocument();
    expect(screen.queryByText('庫存狀況與位置分佈')).not.toBeInTheDocument();
    expect(screen.getByLabelText('異動原因')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '儲存庫存異動' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '重設' })).toBeDisabled();

    fireEvent.change(storeInput, { target: { value: '6' } });
    expect(storeInput).toHaveValue(6);
    expect(screen.getByText('+2')).toBeInTheDocument();
    expect(screen.getByTestId('stock-net-summary')).toHaveTextContent('淨異動：增加 +2 台');
    expect(screen.queryByText('編輯數量淨額')).not.toBeInTheDocument();
    expect(screen.getByTestId('stock-total-line')).toHaveTextContent(/24 台\s*→\s*26 台/);
    expect(screen.getByLabelText('異動原因')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '儲存庫存異動' })).toBeEnabled();
    expect(screen.getByRole('button', { name: '重設' })).toBeEnabled();

    fireEvent.change(screen.getByPlaceholderText('異動原因（例如：盤點調整、損壞報廢...）'), {
      target: { value: '  盤點調整  ' },
    });
    fireEvent.click(screen.getByRole('button', { name: '儲存庫存異動' }));

    await waitFor(() => expect(onStockSaved).toHaveBeenCalledTimes(1));
    expect(productService.batchAdjustStock).toHaveBeenCalledWith({
      adjustments: [
        expect.objectContaining({
          productId: 'prod-1',
          sku: 'AA-79122',
          summaryText: '庫存增加 (進貨) +2 台',
          changes: [
            expect.objectContaining({
              location: 'loc-store',
              locationName: '門市現貨',
              oldQty: 4,
              newQty: 6,
              diff: 2,
            }),
          ],
        }),
      ],
      note: '盤點調整',
    });
    expect(onStockSaved.mock.calls[0][0]).toHaveLength(1);
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.queryByText('+2')).not.toBeInTheDocument();
    expect(screen.getByRole('spinbutton', { name: '門市現貨 庫存' })).toHaveValue(6);
    expect(screen.getByRole('button', { name: '儲存庫存異動' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '重設' })).toBeDisabled();
    expect(screen.getByLabelText('異動原因')).toHaveValue('');
    expect(screen.getByText('26 台')).toBeInTheDocument();
    expect(
      useToastStore.getState().toasts.some((toast) => toast.variant === 'success' && toast.message.includes('AA-79122'))
    ).toBe(true);
  });

  it('omits the note when the reason is left blank and only sends changed locations', async () => {
    render(
      <ProductDetailModal open product={SAMPLE_PRODUCT} allowStockEdit onClose={vi.fn()} onStockSaved={vi.fn()} />
    );
    const warehouse = await screen.findByRole('spinbutton', { name: '後方倉庫 庫存' });
    fireEvent.change(warehouse, { target: { value: '6' } });
    expect(screen.getByText('-1')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '儲存庫存異動' }));
    await waitFor(() => expect(productService.batchAdjustStock).toHaveBeenCalled());
    expect(productService.batchAdjustStock).toHaveBeenCalledWith({
      adjustments: [
        expect.objectContaining({
          changes: [
            expect.objectContaining({ location: 'loc-wh', oldQty: 7, newQty: 6, diff: -1 }),
          ],
          summaryText: '庫存減少 (盤虧/調整) -1 台',
        }),
      ],
    });
    expect(vi.mocked(productService.batchAdjustStock).mock.calls[0][0]).not.toHaveProperty('note');
  });

  it('resets unsaved quantities and the reason without saving', async () => {
    render(<ProductDetailModal open product={SAMPLE_PRODUCT} allowStockEdit onClose={vi.fn()} />);
    const storeInput = await screen.findByRole('spinbutton', { name: '門市現貨 庫存' });
    fireEvent.change(storeInput, { target: { value: '1' } });
    fireEvent.change(screen.getByLabelText('異動原因'), { target: { value: '打錯' } });
    expect(screen.getByText('-3')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '重設' }));
    expect(storeInput).toHaveValue(4);
    expect(screen.queryByText('-3')).not.toBeInTheDocument();
    expect(screen.getByLabelText('異動原因')).toHaveValue('');
    expect(screen.getByRole('button', { name: '儲存庫存異動' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '重設' })).toBeDisabled();
    expect(productService.batchAdjustStock).not.toHaveBeenCalled();
  });

  it('resets the stock draft when switching to a sibling SKU', async () => {
    const sibling: Product = {
      ...SAMPLE_PRODUCT,
      id: 'prod-2',
      sku: 'AA-79199',
      inventories: SAMPLE_PRODUCT.inventories.map((row) =>
        row.location === 'loc-store' ? { ...row, quantity: 9 } : row
      ),
      totalInventory: 29,
      loginStoreQuantity: 9,
    };
    render(
      <ProductDetailModal
        open
        product={SAMPLE_PRODUCT}
        allProducts={[SAMPLE_PRODUCT, sibling]}
        allowStockEdit
        onClose={vi.fn()}
      />
    );
    const storeInput = await screen.findByRole('spinbutton', { name: '門市現貨 庫存' });
    fireEvent.change(storeInput, { target: { value: '8' } });
    expect(screen.getByText('+4')).toBeInTheDocument();
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'prod-2' } });
    await waitFor(() => expect(screen.getByRole('spinbutton', { name: '門市現貨 庫存' })).toHaveValue(9));
    expect(screen.queryByText('+4')).not.toBeInTheDocument();
    expect(screen.getByText('AA-79199')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '儲存庫存異動' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '重設' })).toBeDisabled();
    expect(screen.getByLabelText('異動原因')).toHaveValue('');
  });

  it('shows 調撥 only when onTransfer is provided, then closes the detail', async () => {
    const onTransfer = vi.fn();
    const onClose = vi.fn();
    const { rerender } = render(
      <ProductDetailModal open product={SAMPLE_PRODUCT} allowStockEdit onClose={onClose} showAddToCart={false} />
    );
    await screen.findByRole('spinbutton', { name: '門市現貨 庫存' });
    expect(screen.queryByRole('button', { name: /調撥/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '編輯商品資訊' })).not.toBeInTheDocument();

    rerender(
      <ProductDetailModal
        open
        product={SAMPLE_PRODUCT}
        allowStockEdit
        onClose={onClose}
        onEdit={vi.fn()}
        onTransfer={onTransfer}
        showAddToCart={false}
      />
    );
    expect(screen.getByRole('heading', { name: '庫存狀況' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '編輯商品資訊' })).toBeInTheDocument();
    expect(screen.getByLabelText('異動原因')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /調撥/ }));
    expect(onTransfer).toHaveBeenCalledWith(expect.objectContaining({ id: 'prod-1', sku: 'AA-79122' }));
    expect(onClose).toHaveBeenCalled();
  });

  it('shows a live net summary for a pure transfer, an increase, and a decrease', async () => {
    render(<ProductDetailModal open product={SAMPLE_PRODUCT} allowStockEdit onClose={vi.fn()} showAddToCart={false} />);
    const storeInput = await screen.findByRole('spinbutton', { name: '門市現貨 庫存' });
    const warehouseInput = screen.getByRole('spinbutton', { name: '後方倉庫 庫存' });
    const companyInput = screen.getByRole('spinbutton', { name: '公司總倉 庫存' });
    expect(screen.queryByTestId('stock-net-summary')).not.toBeInTheDocument();

    fireEvent.change(storeInput, { target: { value: '2' } });
    fireEvent.change(warehouseInput, { target: { value: '9' } });
    expect(screen.getByTestId('stock-net-summary')).toHaveTextContent('門市現貨 ➔ 後方倉庫 調撥 2 台');
    expect(screen.getByTestId('stock-total-line')).toHaveTextContent(/24 台\s*→\s*24 台/);

    fireEvent.change(warehouseInput, { target: { value: '7' } });
    fireEvent.change(storeInput, { target: { value: '6' } });
    expect(screen.getByTestId('stock-net-summary')).toHaveTextContent('淨異動：增加 +2 台');
    expect(screen.getByTestId('stock-total-line')).toHaveTextContent(/24 台\s*→\s*26 台/);

    fireEvent.change(storeInput, { target: { value: '4' } });
    fireEvent.change(warehouseInput, { target: { value: '5' } });
    expect(screen.getByTestId('stock-net-summary')).toHaveTextContent('淨異動：減少 -2 台');
    expect(screen.getByTestId('stock-total-line')).toHaveTextContent(/24 台\s*→\s*22 台/);

    fireEvent.change(storeInput, { target: { value: '2' } });
    fireEvent.change(warehouseInput, { target: { value: '8' } });
    fireEvent.change(companyInput, { target: { value: '11' } });
    expect(screen.getByTestId('stock-net-summary')).toHaveTextContent('單純跨據點調撥（淨異動 0 台）');
    expect(screen.getByTestId('stock-total-line')).toHaveTextContent(/24 台\s*→\s*24 台/);
  });

  const OTHER_STORE_LOCATIONS: InventoryLocationDto[] = [
    ...SAMPLE_LOCATIONS,
    {
      id: 'loc-tainan',
      name: '台南現貨',
      displayOrder: 10,
      storeNames: ['台南快閃店'],
      returnedStoreNames: [],
      preorderStoreNames: [],
      systemRole: null,
    },
    {
      id: 'loc-tainan-preorder',
      name: '台南預購',
      displayOrder: 11,
      storeNames: [],
      returnedStoreNames: [],
      preorderStoreNames: ['台南快閃店'],
      systemRole: null,
    },
    {
      id: 'loc-tainan-returned',
      name: '台南退貨',
      displayOrder: 12,
      storeNames: [],
      returnedStoreNames: ['台南快閃店'],
      preorderStoreNames: [],
      systemRole: null,
    },
  ];

  const OTHER_STORE_PRODUCT: Product = {
    ...SAMPLE_PRODUCT,
    inventories: [
      ...SAMPLE_PRODUCT.inventories,
      { location: 'loc-tainan', locationName: '台南現貨', quantity: 8 },
      { location: 'loc-tainan-preorder', locationName: '台南預購', quantity: 3 },
      { location: 'loc-tainan-returned', locationName: '台南退貨', quantity: 1 },
    ],
    totalInventory: 36,
  };

  function firstStockLocationName() {
    const heading = screen.getByRole('heading', { name: '庫存狀況' });
    const section = heading.parentElement?.parentElement;
    return section?.querySelector('[title]')?.getAttribute('title') ?? null;
  }

  it('puts the inventory-page selected store location first, even when it differs from the login store', async () => {
    vi.mocked(locationService.getLocations).mockResolvedValue(OTHER_STORE_LOCATIONS);
    render(
      <ProductDetailModal
        open
        product={OTHER_STORE_PRODUCT}
        allowStockEdit
        focusStoreName="台南快閃店"
        onClose={vi.fn()}
        showAddToCart={false}
      />
    );

    const firstInput = await screen.findByRole('spinbutton', { name: '台南現貨 庫存' });
    expect(screen.getAllByRole('spinbutton')[0]).toBe(firstInput);
    expect(firstStockLocationName()).toBe('台南現貨');
    expect(screen.getByRole('spinbutton', { name: '門市現貨 庫存' })).not.toBe(firstInput);
  });

  it('falls back to the login store when no store override is passed or the override is empty', async () => {
    vi.mocked(locationService.getLocations).mockResolvedValue(OTHER_STORE_LOCATIONS);

    const { rerender } = render(
      <ProductDetailModal open product={OTHER_STORE_PRODUCT} onClose={vi.fn()} />
    );
    expect(await screen.findByTitle('門市現貨')).toBeInTheDocument();
    expect(firstStockLocationName()).toBe('門市現貨');
    expect(screen.getByText('台南現貨 8')).toBeInTheDocument();

    rerender(
      <ProductDetailModal open product={OTHER_STORE_PRODUCT} focusStoreName={null} onClose={vi.fn()} />
    );
    expect(firstStockLocationName()).toBe('門市現貨');

    rerender(
      <ProductDetailModal open product={OTHER_STORE_PRODUCT} focusStoreName="" onClose={vi.fn()} />
    );
    expect(firstStockLocationName()).toBe('門市現貨');

    rerender(
      <ProductDetailModal
        open
        product={OTHER_STORE_PRODUCT}
        allowStockEdit
        onClose={vi.fn()}
        showAddToCart={false}
      />
    );
    const firstInput = await screen.findByRole('spinbutton', { name: '門市現貨 庫存' });
    expect(screen.getAllByRole('spinbutton')[0]).toBe(firstInput);
    expect(firstStockLocationName()).toBe('門市現貨');
  });

  it('keeps the old listing-button spot empty for active products and shows a red 已下架 marker only when delisted', async () => {
    const { rerender } = render(
      <ProductDetailModal
        open
        product={SAMPLE_PRODUCT}
        onClose={vi.fn()}
        onEdit={vi.fn()}
        showDelistedMarker
        showAddToCart={false}
      />
    );

    const detail = await screen.findByRole('dialog', { name: '商品詳細資訊' });
    expect(within(detail).queryByRole('button', { name: '下架' })).not.toBeInTheDocument();
    expect(within(detail).queryByRole('button', { name: '重新上架' })).not.toBeInTheDocument();
    expect(within(detail).queryByTestId('delisted-marker')).not.toBeInTheDocument();
    expect(within(detail).getByRole('button', { name: '編輯商品資訊' })).toBeInTheDocument();

    rerender(
      <ProductDetailModal
        open
        product={{ ...SAMPLE_PRODUCT, status: 'deleted', deleted: true }}
        onClose={vi.fn()}
        onEdit={vi.fn()}
        showDelistedMarker
        showAddToCart={false}
      />
    );

    const marker = within(detail).getByTestId('delisted-marker');
    expect(marker).toHaveTextContent('已下架');
    expect(marker.querySelector('span')).toHaveClass('bg-rose-950', 'text-rose-300');
    expect(marker.querySelector('button')).toBeNull();
    expect(within(detail).queryByRole('button', { name: '下架' })).not.toBeInTheDocument();
    expect(within(detail).queryByRole('button', { name: '重新上架' })).not.toBeInTheDocument();
  });

  it('does not add a listing marker on the read-only detail used by checkout', async () => {
    render(
      <ProductDetailModal
        open
        product={{ ...SAMPLE_PRODUCT, status: 'deleted', deleted: true }}
        onClose={vi.fn()}
      />
    );

    const detail = await screen.findByRole('dialog', { name: '商品詳細資訊' });
    expect(within(detail).queryByTestId('delisted-marker')).not.toBeInTheDocument();
    expect(within(detail).queryByRole('button', { name: '下架' })).not.toBeInTheDocument();
    expect(within(detail).queryByRole('button', { name: '重新上架' })).not.toBeInTheDocument();
    expect(within(detail).queryByRole('button', { name: '編輯商品資訊' })).not.toBeInTheDocument();
    // 標題列原本就有的狀態標籤維持不變。
    expect(within(detail).getByText('已下架')).toBeInTheDocument();
  });
});

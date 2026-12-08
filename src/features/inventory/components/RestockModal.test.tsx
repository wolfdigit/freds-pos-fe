import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { activeAutoLoadObserver, installFakeIntersectionObserver } from '@/test/fakeIntersectionObserver';
import type { Product, ProductPage, ProductPageParams } from '@/types/product';

const searchProductPage = vi.fn();
const getProductsByBarcode = vi.fn();
vi.mock('@/services', () => ({
  productService: {
    searchProductPage: (...args: unknown[]) => searchProductPage(...args),
    getProductsByBarcode: (...args: unknown[]) => getProductsByBarcode(...args),
  },
}));
const mockLocations = vi.hoisted(() => ({ value: [] as Array<{ id: string; name: string }> }));
vi.mock('../hooks/useLocations', () => ({ useLocations: () => ({ locations: mockLocations.value }) }));
const mockSiblingScopes = vi.hoisted(() => ({ value: [] as unknown[] }));
vi.mock('@/hooks/useBarcodeSiblings', () => ({
  useBarcodeSiblings: (_codes: unknown, scope: unknown) => {
    mockSiblingScopes.value.push(scope);
    return {};
  },
}));

import { useToastStore } from '@/components/feedback/toastStore';
import { RestockModal } from './RestockModal';

function product(sku: string, barcode = `BAR-${sku}`, brand = 'MINIGT'): Product {
  return {
    id: `prod-${sku}`,
    sku,
    normalizedSku: sku.replace(/[^A-Za-z0-9]/g, '').toUpperCase(),
    barcode,
    brand,
    name: `QA-${sku}`,
    inventories: [],
  } as unknown as Product;
}

const CATALOG = [product('OLD-1', '4710000000011', 'TOMICA'), product('NEW-2', '4710000000028'), product('NEW-22')];

function fuzzy(keyword: string) {
  const q = keyword.trim().toUpperCase();
  return CATALOG.filter((p) => p.sku.includes(q) || p.barcode.includes(q));
}

function page(items: Product[], params: ProductPageParams, total = items.length): ProductPage {
  return { items, page: params.page, pageSize: params.pageSize, total };
}

function toasts() {
  return useToastStore.getState().toasts.map((t) => t.message);
}

function input() {
  return (
    screen.queryByPlaceholderText('掃描或輸入條碼...') ??
    screen.getByPlaceholderText('輸入品名或貨號搜尋...')
  );
}

function ensureModeFor(value: string) {
  if (/[^0-9]/.test(value)) {
    const textBtn = screen.queryByTestId('enable-text-search');
    if (textBtn) fireEvent.click(textBtn);
  } else {
    const cancelBtn = screen.queryByTestId('cancel-text-search');
    if (cancelBtn) fireEvent.click(cancelBtn);
  }
}

async function typeAndSettle(value: string) {
  ensureModeFor(value);
  fireEvent.change(input(), { target: { value } });
  await waitFor(() =>
    expect(searchProductPage).toHaveBeenCalledWith(expect.objectContaining({ keyword: value, page: 1 }))
  );
}

describe('RestockModal 商品搜尋', () => {
  beforeEach(() => {
    useToastStore.setState({ toasts: [] });
    searchProductPage.mockImplementation(async (params: ProductPageParams) => page(fuzzy(params.keyword ?? ''), params));
    getProductsByBarcode.mockImplementation(async (code: string) => CATALOG.filter((p) => p.barcode === code.trim()));
  });

  afterEach(() => {
    vi.clearAllMocks();
    mockLocations.value = [];
  });

  it('searches one server page at a time and loads more on demand', async () => {
    const many = Array.from({ length: 120 }, (_, i) => product(`QA-${String(i).padStart(3, '0')}`));
    searchProductPage.mockImplementation(async (params: ProductPageParams) => {
      const start = (params.page - 1) * params.pageSize;
      return page(many.slice(start, start + params.pageSize), params, many.length);
    });
    render(<RestockModal open onClose={vi.fn()} onSuccess={vi.fn()} />);
    await typeAndSettle('QA');
    expect(searchProductPage).toHaveBeenCalledWith({ keyword: 'QA', page: 1, pageSize: 50 });
    expect(await screen.findByText('已顯示 50 / 共 120 項')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '載入更多' }));
    expect(await screen.findByText('已顯示 100 / 共 120 項')).toBeInTheDocument();
    expect(searchProductPage).toHaveBeenLastCalledWith({ keyword: 'QA', page: 2, pageSize: 50 });
  });

  it('skips the store product list only when the inventory page shows all products', async () => {
    render(<RestockModal open onClose={vi.fn()} onSuccess={vi.fn()} scope={{ allProducts: true }} />);
    await typeAndSettle('NEW');
    expect(searchProductPage).toHaveBeenCalledWith({ keyword: 'NEW', allProducts: true, page: 1, pageSize: 50 });
  });

  it('searches and scans with the store picked on the inventory page', async () => {
    render(
      <RestockModal
        open
        onClose={vi.fn()}
        onSuccess={vi.fn()}
        scope={{ storeName: '台南快閃店' }}
        targetStoreName="台南快閃店"
        loginStoreName="奇可門市"
      />
    );
    await typeAndSettle('OLD');
    expect(searchProductPage).toHaveBeenCalledWith({
      keyword: 'OLD',
      storeName: '台南快閃店',
      page: 1,
      pageSize: 50,
    });
    fireEvent.click(screen.getByTestId('cancel-text-search'));
    fireEvent.change(input(), { target: { value: '4710000000028' } });
    fireEvent.keyDown(input(), { key: 'Enter' });
    await waitFor(() => expect(toasts()).toContain('已加入進貨: NEW-2 (1台)'));
    expect(getProductsByBarcode).toHaveBeenCalledWith('4710000000028', { storeName: '台南快閃店' });
    // 批次清單的「同條碼其他貨號」也用同一間門市的清單。
    expect(mockSiblingScopes.value.at(-1)).toEqual({ storeName: '台南快閃店' });
  });

  it('defaults to the target store sellable location and warns when it is not the login store', async () => {
    mockLocations.value = [
      { id: 'loc-main', name: '門市現貨' },
      { id: 'loc-popup', name: '快閃店現貨' },
    ];
    const { rerender } = render(
      <RestockModal
        open
        onClose={vi.fn()}
        onSuccess={vi.fn()}
        scope={{ storeName: '台南快閃店' }}
        targetStoreName="台南快閃店"
        defaultLocationId="loc-popup"
        loginStoreName="奇可門市"
      />
    );
    expect(screen.getByRole('combobox')).toHaveValue('loc-popup');
    expect(screen.getByTestId('restock-other-store-warning')).toHaveTextContent(
      '注意：目前進貨門市「台南快閃店」不是登入門市「奇可門市」'
    );
    // 目標地點仍可以改。
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'loc-main' } });
    expect(screen.getByRole('combobox')).toHaveValue('loc-main');

    rerender(
      <RestockModal
        open
        onClose={vi.fn()}
        onSuccess={vi.fn()}
        targetStoreName="奇可門市"
        defaultLocationId="loc-main"
        loginStoreName="奇可門市"
      />
    );
    expect(screen.queryByTestId('restock-other-store-warning')).not.toBeInTheDocument();
  });

  it('adds the scanned barcode, not the stale results, when Enter beats the debounce', async () => {
    render(<RestockModal open onClose={vi.fn()} onSuccess={vi.fn()} />);
    await typeAndSettle('OLD-1');
    expect(await screen.findByText('QA-OLD-1')).toBeInTheDocument();

    // 掃描槍：切回條碼模式後新條碼打完立刻 Enter，畫面上若還有舊結果也不會誤加。
    fireEvent.click(screen.getByTestId('cancel-text-search'));
    fireEvent.change(input(), { target: { value: '4710000000028' } });
    fireEvent.keyDown(input(), { key: 'Enter' });
    await waitFor(() => expect(toasts()).toContain('已加入進貨: NEW-2 (1台)'));
    expect(getProductsByBarcode).toHaveBeenCalledWith('4710000000028', undefined);
    expect(screen.getByText('待入庫進貨批次清單 (1 項)')).toBeInTheDocument();
    expect(input()).toHaveValue('');
  });

  it('prefers the exact barcode / SKU match over the first fuzzy result', async () => {
    searchProductPage.mockImplementation(async (params: ProductPageParams) =>
      page([CATALOG[2], CATALOG[1]].filter((p) => p.sku.includes((params.keyword ?? '').toUpperCase())), params)
    );
    render(<RestockModal open onClose={vi.fn()} onSuccess={vi.fn()} />);
    await typeAndSettle('new-2');
    expect(await screen.findByText('QA-NEW-22')).toBeInTheDocument();
    fireEvent.change(screen.getAllByRole('spinbutton')[0], { target: { value: '3' } });
    fireEvent.keyDown(input(), { key: 'Enter' });
    await waitFor(() => expect(toasts()).toContain('已加入進貨: NEW-2 (3台)'));
  });

  it('finds an exact SKU of any brand when Enter is pressed before results arrive', async () => {
    render(<RestockModal open onClose={vi.fn()} onSuccess={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: '文字搜尋' }));
    fireEvent.change(input(), { target: { value: 'old-1' } });
    fireEvent.keyDown(input(), { key: 'Enter' });
    await waitFor(() => expect(toasts()).toContain('已加入進貨: OLD-1 (1台)'));
    expect(searchProductPage).toHaveBeenCalledWith(expect.objectContaining({ keyword: 'old-1', brand: 'ALL' }));
  });

  it('keeps letters in barcode mode and clears search + shrinks back when 取消 is clicked', async () => {
    render(<RestockModal open onClose={vi.fn()} onSuccess={vi.fn()} />);
    const barcodeEl = screen.getByPlaceholderText('掃描或輸入條碼...');
    fireEvent.change(barcodeEl, { target: { value: '4710000000011XYZ' } });
    expect(barcodeEl).toHaveValue('4710000000011XYZ');
    expect(screen.queryByText(/不接受中文輸入法/)).not.toBeInTheDocument();
    fireEvent.change(barcodeEl, { target: { value: '4710000000011中文' } });
    expect(barcodeEl).toHaveValue('4710000000011');
    expect(screen.getByText(/不接受中文輸入法/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '文字搜尋' }));
    const textEl = screen.getByPlaceholderText('輸入品名或貨號搜尋...');
    fireEvent.change(textEl, { target: { value: 'OLD-1' } });
    expect(await screen.findByText('QA-OLD-1')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('cancel-text-search'));
    expect(screen.getByPlaceholderText('掃描或輸入條碼...')).toHaveValue('');
    expect(screen.queryByText('QA-OLD-1')).not.toBeInTheDocument();
  });

  it('reports an unknown code as not found', async () => {
    render(<RestockModal open onClose={vi.fn()} onSuccess={vi.fn()} />);
    fireEvent.change(input(), { target: { value: '9999999999999' } });
    fireEvent.keyDown(input(), { key: 'Enter' });
    await waitFor(() => expect(toasts()).toContain('找不到條碼/貨號「9999999999999」對應的商品'));
    expect(screen.getByText('待入庫進貨批次清單 (0 項)')).toBeInTheDocument();
  });
});

describe('RestockModal 搜尋結果自動載入', () => {
  beforeEach(() => {
    useToastStore.setState({ toasts: [] });
    installFakeIntersectionObserver();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it('loads the next page at the bottom of the match list and keeps focus in the barcode input', async () => {
    const many = Array.from({ length: 120 }, (_, i) => product(`QA-${String(i).padStart(3, '0')}`));
    let failNext = true;
    searchProductPage.mockImplementation(async (params: ProductPageParams) => {
      if (params.page === 2 && failNext) {
        failNext = false;
        throw new Error('boom');
      }
      const start = (params.page - 1) * params.pageSize;
      return page(many.slice(start, start + params.pageSize), params, many.length);
    });
    render(<RestockModal open onClose={vi.fn()} onSuccess={vi.fn()} />);
    await typeAndSettle('QA');
    expect(await screen.findByText('已顯示 50 / 共 120 項')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '載入更多' })).toBeNull();
    // 觀察範圍是 modal 裡的搜尋結果清單（不是 modal 本體）。
    expect(activeAutoLoadObserver().options?.root).toBe(screen.getByTestId('restock-match-list'));

    input().focus();
    act(() => activeAutoLoadObserver().fire());
    const retry = await screen.findByRole('button', { name: '重試' });
    expect(document.activeElement).toBe(input());

    // 按重試（mousedown 不搶焦點）後接著載入。
    expect(fireEvent.mouseDown(retry)).toBe(false);
    fireEvent.click(retry);
    expect(await screen.findByText('已顯示 100 / 共 120 項')).toBeInTheDocument();
    act(() => activeAutoLoadObserver().fire());
    expect(await screen.findByText('已顯示 120 / 共 120 項')).toBeInTheDocument();
    expect(document.activeElement).toBe(input());
    expect(searchProductPage).toHaveBeenLastCalledWith({ keyword: 'QA', page: 3, pageSize: 50 });
  });
});

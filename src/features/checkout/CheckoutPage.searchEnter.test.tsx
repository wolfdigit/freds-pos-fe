import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { bindCartToUser } from '@/auth/cartPersistence';
import { checkoutService, productService } from '@/services';
import { useCartStore } from '@/store/cartStore';
import { useToastStore } from '@/components/feedback/toastStore';
import { useUiStore } from '@/store/uiStore';
import type { Product, ProductPageParams } from '@/types/product';
import { CheckoutPage } from './CheckoutPage';

function product(sku: string, barcode: string, name = `QA-${sku}`): Product {
  return {
    id: `prod-${sku}`,
    sku,
    normalizedSku: sku.replace(/[^A-Za-z0-9]/g, '').toUpperCase(),
    barcode,
    brand: 'QA',
    name,
    listPrice: 100,
    inventories: [],
    totalInventory: 5,
    loginStoreQuantity: 5,
    loginStoreReturnedQuantity: 0,
    status: 'active',
    deleted: false,
  } as unknown as Product;
}

const OLD = product('OLD-1', '4710000000011', '保時捷 GT3');
const NEW = product('NEW-2', '4710000000028', '日產 GT-R');

describe('CheckoutPage search Enter & barcode/text toggle', () => {
  beforeEach(() => {
    localStorage.clear();
    bindCartToUser('acct-qa');
    useCartStore.getState().clearCart();
    vi.spyOn(productService, 'searchProductPage').mockImplementation(async (params: ProductPageParams) => {
      const q = (params.keyword ?? '').trim().toUpperCase();
      const items = [OLD, NEW].filter(
        (p) => !q || p.sku.includes(q) || p.barcode.includes(q) || p.name.toUpperCase().includes(q)
      );
      return { items, page: 1, pageSize: 50, total: items.length };
    });
    vi.spyOn(productService, 'getProductsByBarcode').mockImplementation(async (code: string) =>
      [OLD, NEW].filter((p) => p.barcode === code.trim())
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
    useCartStore.getState().clearCart();
    bindCartToUser(null);
    useUiStore.setState({
      isProductCreateModalOpen: false,
      productCreateKeyword: '',
      productCreateMode: null,
    });
  });

  it('adds the product for the code just scanned, not the previous result', async () => {
    render(<CheckoutPage />);
    const input = screen.getByPlaceholderText('掃描或輸入條碼...');
    fireEvent.change(input, { target: { value: '4710000000011' } });

    await waitFor(() => expect(screen.getAllByText('保時捷 GT3').length).toBeGreaterThan(0));
    await waitFor(() => expect(screen.queryAllByText('日產 GT-R')).toHaveLength(0));

    // 新條碼打完立刻 Enter，搜尋結果還沒更新。
    fireEvent.change(input, { target: { value: '4710000000028' } });
    await act(async () => {
      fireEvent.keyDown(input, { key: 'Enter' });
    });
    await waitFor(() => expect(useCartStore.getState().items).toHaveLength(1));
    expect(useCartStore.getState().items[0].productId).toBe('prod-NEW-2');
    await waitFor(() => expect(input).toHaveValue(''));
  });

  it('shows not found for an unknown code instead of adding the stale result', async () => {
    useToastStore.setState({ toasts: [] });
    render(<CheckoutPage />);
    const input = screen.getByPlaceholderText('掃描或輸入條碼...');
    fireEvent.change(input, { target: { value: '4710000000011' } });
    await waitFor(() => expect(screen.queryAllByText('日產 GT-R')).toHaveLength(0));
    fireEvent.change(input, { target: { value: '9999999999999' } });
    await act(async () => {
      fireEvent.keyDown(input, { key: 'Enter' });
    });
    await waitFor(() =>
      expect(useToastStore.getState().toasts.map((t) => t.message)).toContain('查無符合之商品，請確認條碼或貨號')
    );
    expect(useCartStore.getState().items).toHaveLength(0);
    expect(input).toHaveValue('9999999999999');
  });

  it('expands into text search on 文字搜尋 click, searches Chinese/English via debounce, and clears + shrinks on 取消', async () => {
    render(<CheckoutPage />);
    fireEvent.click(screen.getByRole('button', { name: '文字搜尋' }));

    const textInput = screen.getByPlaceholderText('輸入品名或貨號搜尋...');
    expect(screen.queryByRole('button', { name: '文字搜尋' })).not.toBeInTheDocument();
    const cancelBtn = screen.getByRole('button', { name: '取消' });
    expect(cancelBtn).toBeInTheDocument();

    // 點擊文字搜尋：動畫跑完前尚未切換 focus，380ms 動畫結束後才自動聚焦到文字搜尋框
    expect(document.activeElement).not.toBe(textInput);
    await waitFor(() => expect(document.activeElement).toBe(textInput));

    // 輸入中文品名後自動 debounce 搜尋（不需按按鈕）
    fireEvent.change(textInput, { target: { value: '保時捷' } });
    await waitFor(() => expect(screen.queryAllByText('日產 GT-R')).toHaveLength(0));
    expect(screen.getAllByText('保時捷 GT3').length).toBeGreaterThan(0);

    // 點擊取消：清空文字並縮小回條碼框，動畫跑完後才聚焦回條碼框
    fireEvent.click(cancelBtn);
    const barcodeInput = screen.getByPlaceholderText('掃描或輸入條碼...');
    expect(barcodeInput).toHaveValue('');
    expect(document.activeElement).not.toBe(barcodeInput);
    expect(screen.getByRole('button', { name: '文字搜尋' })).toBeInTheDocument();
    await waitFor(() => expect(document.activeElement).toBe(barcodeInput));
    await waitFor(() => expect(screen.getAllByText('日產 GT-R').length).toBeGreaterThan(0));
  });

  it('accepts letters and symbols, drops IME and full-width paste, and Enter still submits', async () => {
    const alpha = product('PR-1', 'PR640194', '字母條碼車');
    const symbol = product('SYM-1', 'ABC-12/3', '符號條碼車');
    const catalog = [OLD, NEW, alpha, symbol];
    vi.spyOn(productService, 'searchProductPage').mockImplementation(async (params: ProductPageParams) => {
      const q = (params.keyword ?? '').trim();
      const items = catalog.filter(
        (p) => !q || p.sku.includes(q) || p.barcode.includes(q) || p.name.includes(q)
      );
      return { items, page: 1, pageSize: 50, total: items.length };
    });
    vi.spyOn(productService, 'getProductsByBarcode').mockImplementation(async (code: string) =>
      catalog.filter((p) => p.barcode === code.trim())
    );

    render(<CheckoutPage />);
    const barcodeInput = screen.getByPlaceholderText('掃描或輸入條碼...');
    expect(barcodeInput).toHaveAttribute('inputmode', 'text');
    expect(barcodeInput).not.toHaveAttribute('pattern');
    expect(barcodeInput).toHaveAttribute('autocomplete', 'off');
    expect(barcodeInput).toHaveAttribute('autocapitalize', 'off');
    expect(barcodeInput).toHaveAttribute('autocorrect', 'off');
    expect(barcodeInput).toHaveAttribute('spellcheck', 'false');

    // 大小寫與符號原樣保留，不跳出「僅限數字」提示，也不切到文字搜尋。
    fireEvent.change(barcodeInput, { target: { value: 'AbC-12/3 .#' } });
    expect(barcodeInput).toHaveValue('AbC-12/3 .#');
    expect(screen.queryByText(/不接受中文輸入法/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '文字搜尋' })).toBeInTheDocument();

    // 貼上中文與全形字：只留下可列印 ASCII，並提示改用英數。
    fireEvent.change(barcodeInput, { target: { value: 'PR640194中文！１２' } });
    expect(barcodeInput).toHaveValue('PR640194');
    expect(screen.getByText(/不接受中文輸入法/)).toBeInTheDocument();

    // 輸入法組字（注音／中文）不寫入，Enter（keyCode 229）也不送出。
    fireEvent.compositionStart(barcodeInput);
    fireEvent.change(barcodeInput, { target: { value: 'PR640194ㄅㄆㄇ' } });
    expect(barcodeInput).toHaveValue('PR640194ㄅㄆㄇ');
    expect(screen.getByRole('button', { name: '文字搜尋' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '取消' })).not.toBeInTheDocument();
    fireEvent.keyDown(barcodeInput, { key: 'Enter', keyCode: 229, isComposing: true });
    expect(useCartStore.getState().items).toHaveLength(0);
    fireEvent.compositionEnd(barcodeInput, { currentTarget: { value: 'PR640194保時捷' } });
    expect(barcodeInput).toHaveValue('PR640194');
    expect(screen.getByRole('button', { name: '文字搜尋' })).toBeInTheDocument();

    // 真正的 Enter 仍以當下條碼加入商品。
    fireEvent.change(barcodeInput, { target: { value: 'ABC-12/3' } });
    await act(async () => {
      fireEvent.keyDown(barcodeInput, { key: 'Enter', keyCode: 13 });
    });
    await waitFor(() => expect(useCartStore.getState().items).toHaveLength(1));
    expect(useCartStore.getState().items[0].productId).toBe('prod-SYM-1');
    await waitFor(() => expect(barcodeInput).toHaveValue(''));
  });

  it('refocuses the barcode input when clicking blank areas of the sales or return cart sections', async () => {
    useCartStore.getState().addItem(OLD, 1);
    render(<CheckoutPage />);
    const barcodeInput = screen.getByPlaceholderText('掃描或輸入條碼...');
    await waitFor(() => expect(document.activeElement).toBe(barcodeInput));

    // 先把焦點移到商品單價框（模擬店員剛手動改完價格或數量）
    const priceInput = () => screen.getByTitle('直接修改單價');
    priceInput().focus();
    expect(document.activeElement).toBe(priceInput());

    // 點擊商品列內部不會搶走單價框焦點
    fireEvent.click(priceInput());
    expect(document.activeElement).toBe(priceInput());

    // 點擊待結商品清單空白處 -> 自動將焦點帶回條碼框
    fireEvent.click(screen.getByTestId('sales-cart-section'));
    await waitFor(() => expect(document.activeElement).toBe(barcodeInput));

    // 再次移開焦點，點擊退換貨清單空白處 -> 進入退貨模式並自動聚焦回條碼框
    priceInput().focus();
    expect(document.activeElement).toBe(priceInput());
    fireEvent.click(screen.getByTestId('return-cart-section'));
    expect(screen.getByText(/退貨模式中/)).toBeInTheDocument();
    await waitFor(() => expect(document.activeElement).toBe(barcodeInput));
  });

  it('prefills the return search with the checkout mode, and SKU adds as text', async () => {
    vi.spyOn(checkoutService, 'searchOrderPage').mockResolvedValue({
      items: [],
      page: 1,
      pageSize: 20,
      total: 0,
    });
    render(<CheckoutPage />);

    fireEvent.click(screen.getByTestId('return-cart-section'));
    const barcodeInput = screen.getByPlaceholderText('掃描或輸入條碼...');
    fireEvent.change(barcodeInput, { target: { value: 'ABC-12/3' } });
    await act(async () => {
      fireEvent.keyDown(barcodeInput, { key: 'Enter' });
    });

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByLabelText('商品條碼')).toHaveValue('ABC-12/3');
    expect(within(dialog).getByRole('button', { name: '文字搜尋' })).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: '關閉' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: '文字搜尋' }));
    const textInput = screen.getByPlaceholderText('輸入品名或貨號搜尋...');
    fireEvent.change(textInput, { target: { value: '沒有這個品名' } });
    await act(async () => {
      fireEvent.keyDown(textInput, { key: 'Enter' });
    });
    const textDialog = await screen.findByRole('dialog');
    expect(within(textDialog).getByLabelText('商品品名 / 貨號 (SKU)')).toHaveValue('沒有這個品名');
    expect(within(textDialog).getByRole('button', { name: '取消' })).toBeInTheDocument();

    fireEvent.click(within(textDialog).getByRole('button', { name: '關閉' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    // 回到條碼模式後掃到商品：退貨仍以貨號預填文字搜尋。
    fireEvent.click(screen.getByTestId('cancel-text-search'));
    const barcodeAgain = screen.getByPlaceholderText('掃描或輸入條碼...');
    fireEvent.change(barcodeAgain, { target: { value: '4710000000011' } });
    await act(async () => {
      fireEvent.keyDown(barcodeAgain, { key: 'Enter' });
    });
    const skuDialog = await screen.findByRole('dialog');
    expect(within(skuDialog).getByLabelText('商品品名 / 貨號 (SKU)')).toHaveValue('OLD-1');
    expect(within(skuDialog).getByRole('button', { name: '取消' })).toBeInTheDocument();
  });

  it('opens product create with barcode mode seeding the barcode, and text mode seeding the name', async () => {
    render(<CheckoutPage />);
    const barcodeInput = screen.getByPlaceholderText('掃描或輸入條碼...');
    fireEvent.change(barcodeInput, { target: { value: 'ABC-12/3' } });
    const createButton = () => screen.getByRole('button', { name: /新增此商品建檔/ });
    await waitFor(() => expect(createButton()).toBeInTheDocument());
    fireEvent.click(createButton());
    expect(useUiStore.getState().productCreateKeyword).toBe('ABC-12/3');
    expect(useUiStore.getState().productCreateMode).toBe('barcode');

    useUiStore.setState({ isProductCreateModalOpen: false, productCreateKeyword: '', productCreateMode: null });
    fireEvent.click(screen.getByRole('button', { name: '文字搜尋' }));
    const textInput = screen.getByPlaceholderText('輸入品名或貨號搜尋...');
    fireEvent.change(textInput, { target: { value: '沒有這個品名' } });
    await waitFor(() => expect(createButton()).toBeInTheDocument());
    fireEvent.click(createButton());
    expect(useUiStore.getState().productCreateKeyword).toBe('沒有這個品名');
    expect(useUiStore.getState().productCreateMode).toBe('text');
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { bindCartToUser } from '@/auth/cartPersistence';
import { productService } from '@/services';
import { useCartStore } from '@/store/cartStore';
import type { Product, ProductPageParams } from '@/types/product';
import {
  activeAutoLoadObserver,
  installFakeIntersectionObserver,
  noActiveAutoLoadObserver,
} from '@/test/fakeIntersectionObserver';
import { CheckoutPage } from './CheckoutPage';

function product(n: number): Product {
  const sku = `QA-${String(n).padStart(3, '0')}`;
  return {
    id: `prod-${sku}`,
    sku,
    normalizedSku: sku.replace(/[^A-Za-z0-9]/g, ''),
    barcode: `4710000${String(n).padStart(6, '0')}`,
    brand: 'QA',
    name: `車-${sku}`,
    listPrice: 100,
    inventories: [],
    totalInventory: 5,
    loginStoreQuantity: 5,
    loginStoreReturnedQuantity: 0,
    status: 'active',
    deleted: false,
  } as unknown as Product;
}

const CATALOG = Array.from({ length: 70 }, (_, i) => product(i + 1));

describe('CheckoutPage product search auto-load', () => {
  let failNext = false;

  beforeEach(() => {
    failNext = false;
    localStorage.clear();
    bindCartToUser('acct-qa');
    useCartStore.getState().clearCart();
    installFakeIntersectionObserver();
    vi.spyOn(productService, 'searchProductPage').mockImplementation(async (params: ProductPageParams) => {
      if (params.page > 1 && failNext) {
        failNext = false;
        throw new Error('boom');
      }
      const start = (params.page - 1) * params.pageSize;
      return {
        items: CATALOG.slice(start, start + params.pageSize),
        page: params.page,
        pageSize: params.pageSize,
        total: CATALOG.length,
      };
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    useCartStore.getState().clearCart();
    bindCartToUser(null);
  });

  it('loads the next page at the bottom of the results without taking focus from the barcode input', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<CheckoutPage />);
    const input = screen.getByPlaceholderText('掃描條碼 / 貨號 / 品名...');
    expect(await screen.findByText('已顯示 50 / 共 70 項')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '載入更多' })).toBeNull();
    // 觀察的是左欄搜尋結果自己的捲動區，不是整頁。
    expect(activeAutoLoadObserver().options?.root).toBe(screen.getByTestId('product-result-scroll'));

    input.focus();
    expect(document.activeElement).toBe(input);

    failNext = true;
    act(() => activeAutoLoadObserver().fire());
    const retry = await screen.findByRole('button', { name: '重試' });
    expect(document.activeElement).toBe(input);

    // 按重試：mousedown 被擋下，焦點仍在條碼欄。
    expect(fireEvent.mouseDown(retry)).toBe(false);
    fireEvent.click(retry);
    expect(await screen.findByText('已顯示 70 / 共 70 項')).toBeInTheDocument();
    expect(screen.getAllByText('車-QA-070').length).toBeGreaterThan(0);
    expect(document.activeElement).toBe(input);
    expect(noActiveAutoLoadObserver()).toBe(true);
  });
});

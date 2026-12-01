import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ToastContainer } from '@/components/feedback/ToastContainer';
import { useToastStore } from '@/components/feedback/toastStore';
import {
  buildExportPath,
  downloadExport,
  filenameFromContentDisposition,
} from './downloadExport';

const liveConfig = {
  USE_MOCK: false,
  API_BASE_URL: 'http://pos.test/api/v1',
  API_TIMEOUT_MS: 5000,
  GOOGLE_CLIENT_ID: '',
};

describe('buildExportPath', () => {
  it('keeps filters, drops pagination and blank values, and keeps 0 and false', () => {
    expect(
      buildExportPath('/checkout/orders/export', {
        storeName: '奇可門市',
        includeCheckout: false,
        page: 2,
        pageSize: 50,
        keyword: '',
        minAmount: 0,
      })
    ).toBe(
      '/checkout/orders/export?storeName=%E5%A5%87%E5%8F%AF%E9%96%80%E5%B8%82&includeCheckout=false&minAmount=0'
    );

    expect(
      buildExportPath('/products/export?page=3', {
        allProducts: false,
        loginStoreQuantityMax: 0,
        pageSize: 20,
      })
    ).toBe('/products/export?allProducts=false&loginStoreQuantityMax=0');
  });
});

describe('filenameFromContentDisposition', () => {
  it('prefers filename* and decodes UTF-8, then filename, then the fallback', () => {
    expect(
      filenameFromContentDisposition(
        "attachment; filename=\"orders.csv\"; filename*=UTF-8''orders_20261130-1934.csv",
        'fallback.csv'
      )
    ).toBe('orders_20261130-1934.csv');

    expect(
      filenameFromContentDisposition(
        "attachment; filename*=UTF-8''%E8%A8%82%E5%96%AE_20261130-1934.csv",
        'fallback.csv'
      )
    ).toBe('訂單_20261130-1934.csv');

    expect(filenameFromContentDisposition('attachment; filename="plain.csv"', 'fallback.csv')).toBe('plain.csv');
    expect(filenameFromContentDisposition(null, 'customers.csv')).toBe('customers.csv');
  });
});

describe('downloadExport', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    localStorage.clear();
    useToastStore.setState({ toasts: [] });
    window.__APP_CONFIG__ = liveConfig;
  });

  it('sends the bearer token and saves the filename from Content-Disposition', async () => {
    window.__APP_CONFIG__ = liveConfig;
    localStorage.setItem('AUTH_TOKEN', 'pos-session');
    const fetchMock = vi.fn(
      async () =>
        new Response('orderNumber,totalAmount\nSO-1001,100\n', {
          status: 200,
          headers: {
            'content-type': 'text/csv; charset=utf-8',
            'content-disposition': "attachment; filename*=UTF-8''orders_20261130-1934.csv",
          },
        })
    );
    vi.stubGlobal('fetch', fetchMock);
    const anchors: HTMLAnchorElement[] = [];
    const create = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tag: string) => {
      const element = create(tag);
      if (tag.toLowerCase() === 'a') anchors.push(element as HTMLAnchorElement);
      return element;
    });

    await downloadExport(
      '/checkout/orders/export',
      { storeName: '奇可門市', page: 1, pageSize: 20 },
      'orders.csv'
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(
      'http://pos.test/api/v1/checkout/orders/export?storeName=%E5%A5%87%E5%8F%AF%E9%96%80%E5%B8%82'
    );
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer pos-session');
    expect(anchors[0]?.download).toBe('orders_20261130-1934.csv');
  });

  it('shows the error toast without moving focus', async () => {
    window.__APP_CONFIG__ = liveConfig;
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ message: '匯出失敗' }), {
            status: 500,
            headers: { 'content-type': 'application/json' },
          })
      )
    );
    render(
      <>
        <input placeholder="掃描條碼" />
        <ToastContainer />
      </>
    );
    const input = screen.getByPlaceholderText('掃描條碼');
    input.focus();

    await expect(downloadExport('/customers/export', {}, 'customers.csv')).rejects.toThrow('匯出失敗');

    const toast = screen.getByText('匯出失敗');
    expect(document.activeElement).toBe(input);
    expect(toast).not.toHaveAttribute('tabindex');
    expect(toast).not.toHaveFocus();
  });

  it('returns a small CSV for each export path in mock mode', async () => {
    window.__APP_CONFIG__ = { ...liveConfig, USE_MOCK: true };
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const blobs: Blob[] = [];
    vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
      blobs.push(blob as Blob);
      return 'blob:mock';
    });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);

    const paths = [
      '/checkout/orders/export',
      '/checkout/reports/daily/export',
      '/products/export',
      '/inventory/logs/export',
      '/customers/export',
      '/system/stores/%E5%A5%87%E5%8F%AF%E9%96%80%E5%B8%82/products/export',
    ];
    for (const path of paths) {
      await downloadExport(path, undefined, 'fallback.csv');
    }

    expect(fetchMock).not.toHaveBeenCalled();
    expect(blobs).toHaveLength(paths.length);
    for (const blob of blobs) {
      const bytes = new Uint8Array(await blob.arrayBuffer());
      expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
      const text = new TextDecoder().decode(bytes);
      expect(text).not.toMatch(/(^|\n)id,/);
    }
    const orders = new TextDecoder().decode(new Uint8Array(await blobs[0].arrayBuffer()));
    const storeProducts = new TextDecoder().decode(new Uint8Array(await blobs[5].arrayBuffer()));
    expect(orders).toContain('訂單編號');
    expect(orders).toContain('付款方式');
    expect(orders).toContain('電話');
    expect(orders.match(/SO-1001/g)).toHaveLength(2);
    expect(orders).not.toContain('orderNumber');
    expect(storeProducts.split('\n')[0]).toContain(
      '商品編號,商品名稱,售價1,條碼,品牌,是否庫存,庫存量,比例,規格,材質,顏色,VIP價,門市現有庫存,總庫存'
    );
  });
});

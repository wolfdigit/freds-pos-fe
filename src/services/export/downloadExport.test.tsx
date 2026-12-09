import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ToastContainer } from '@/components/feedback/ToastContainer';
import { useToastStore } from '@/components/feedback/toastStore';
import { mockExportCsv } from './mockExportCsv';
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
      buildExportPath('/checkout/orders/export', {
        storeName: ['奇可門市', '台南快閃店'],
        cashierId: ['__none__'],
      })
    ).toBe(
      '/checkout/orders/export?storeName=%E5%A5%87%E5%8F%AF%E9%96%80%E5%B8%82&storeName=%E5%8F%B0%E5%8D%97%E5%BF%AB%E9%96%83%E5%BA%97&cashierId=__none__'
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
    expect(orders.match(/SO-20261130-0001/g)).toHaveLength(2);
    expect(orders).not.toContain('orderNumber');
    expect(storeProducts.split('\n')[0]).toContain(
      '商品編號,商品名稱,售價1,條碼,品牌,是否庫存,庫存量,比例,規格,材質,顏色,VIP價,門市現有庫存,總庫存'
    );
  });

  it('mock CSV headers match the backend export headers and every row has the same width', () => {
    const expected: Record<string, string> = {
      '/checkout/orders/export':
        '訂單編號,建立時間,更新時間,門市,收銀員,建檔人員,更新人員,訂單狀態,會員姓名,會員電話,會員等級,商品小計(改價後),手動改價折讓,點數折抵總額,運費,實收總額,付款方式,現金,轉帳(中信),轉帳(聯邦),信用卡,官網刷卡,LINE Pay,貨到付款,付款交易參考碼,曾更改付款方式,訂單退貨總件數,訂單備註,SKU,條碼,廠牌,比例,品名,數量,定價(改價前),成交單價(改價後),是否手動改價,改價原因,品項小計(改價後),是否點數折抵,品項點數折抵金額,預購取貨,是否退貨列,已退貨數量,退貨回補庫存,退貨原因,原訂單編號,扣庫地點,品項備註',
      '/checkout/reports/daily/export':
        '日期,門市,營業額,訂單數,銷售件數,折讓,點數折抵,運費總計,毛銷售額(改價前),淨銷售件數,客單價,退貨件數,退貨單數,退貨金額,現金淨額,現金流入,現金流出,現金,轉帳(中信),轉帳(聯邦),信用卡,官網刷卡,LINE Pay,貨到付款',
      '/checkout/reports/monthly/export?month=2026-11':
        '日期,門市,營業額,訂單數,銷售件數,折讓,點數折抵,運費總計,毛銷售額(改價前),淨銷售件數,客單價,退貨件數,退貨單數,退貨金額,現金淨額,現金流入,現金流出,現金,轉帳(中信),轉帳(聯邦),信用卡,官網刷卡,LINE Pay,貨到付款',
      '/products/export':
        'SKU,條碼,品名,廠牌,比例,規格,材質,顏色,門市定價,VIP價,狀態,備註,後方倉庫,總庫存,建檔時間,建檔人員,更新時間,更新人員',
      '/inventory/logs/export':
        '單據類型,來源類型,時間,單號/訂單編號,門市,供應商,來源地點,目的地點,SKU,條碼,廠牌,品名,異動前數量,異動後數量,數量變化,整單總異動量,異動摘要,原因/備註,操作人',
      '/customers/export':
        '姓名,電話,信箱,會員等級,累積消費,備註,建檔時間,建檔人員,更新時間,更新人員,訂單數,退貨單數,最近消費時間,最後消費門市',
      '/system/stores/%E5%A5%87%E5%8F%AF%E9%96%80%E5%B8%82/products/export':
        '商品編號,商品名稱,售價1,條碼,品牌,是否庫存,庫存量,比例,規格,材質,顏色,VIP價,門市現有庫存,總庫存,狀態,備註,建檔時間,更新時間',
    };
    for (const [path, header] of Object.entries(expected)) {
      const lines = mockExportCsv(path).replace(/^\uFEFF/, '').trimEnd().split('\n');
      expect(lines[0]).toBe(header);
      const width = header.split(',').length;
      expect(lines.length).toBeGreaterThan(1);
      for (const line of lines.slice(1)) {
        expect(line.split(',')).toHaveLength(width);
      }
    }
  });
});

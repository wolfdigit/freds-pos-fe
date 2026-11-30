import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const liveConfig = {
  USE_MOCK: false,
  API_BASE_URL: 'http://pos.test/api/v1',
  API_TIMEOUT_MS: 5000,
  GOOGLE_CLIENT_ID: 'test-client',
};

window.__APP_CONFIG__ = liveConfig;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

const TOTAL = 120;

function product(n: number) {
  const id = `P-${String(n).padStart(3, '0')}`;
  return {
    id,
    sku: id,
    normalizedSku: id,
    barcode: id,
    brand: 'AutoArt',
    name: `車-${id}`,
    listPrice: 100,
    inventories: [{ location: 'loc-shelf', locationName: '門市現貨', quantity: 1 }],
    totalInventory: 1,
    loginStoreQuantity: 1,
    loginStoreReturnedQuantity: 0,
  };
}

/** 可以手動觸發的 IntersectionObserver（jsdom 沒有）。 */
class FakeObserver {
  static instances: FakeObserver[] = [];
  observed: Element[] = [];
  disconnected = false;
  constructor(
    private readonly callback: IntersectionObserverCallback,
    readonly options?: IntersectionObserverInit
  ) {
    FakeObserver.instances.push(this);
  }
  observe(target: Element) {
    this.observed.push(target);
  }
  unobserve() {}
  disconnect() {
    this.disconnected = true;
  }
  takeRecords() {
    return [];
  }
  fire(isIntersecting = true) {
    this.callback(
      this.observed.map((target) => ({ target, isIntersecting }) as IntersectionObserverEntry),
      this as unknown as IntersectionObserver
    );
  }
}

/** 目前在觀察表格底部的 observer。 */
function activeObserver(): FakeObserver {
  const live = FakeObserver.instances.filter(
    (observer) => !observer.disconnected && observer.observed.some((el) => el.getAttribute('data-testid') === 'product-table-end')
  );
  expect(live).toHaveLength(1);
  return live[0];
}

describe('inventory product list auto-load and row numbers', () => {
  const calls: string[] = [];
  let failPage: number | null = null;
  let gate: Promise<void> | null = null;

  beforeEach(async () => {
    calls.length = 0;
    failPage = null;
    gate = null;
    FakeObserver.instances = [];
    localStorage.clear();
    localStorage.setItem('AUTH_TOKEN', 'pos-session');
    window.__APP_CONFIG__ = liveConfig;
    vi.stubGlobal('IntersectionObserver', FakeObserver);
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(String(input));
        calls.push(`${init?.method ?? 'GET'} ${url.pathname}${url.search}`);
        if (url.pathname.endsWith('/inventory/locations')) {
          return json([{ id: 'loc-shelf', name: '門市現貨', displayOrder: 1, storeNames: ['奇可門市'], returnedStoreNames: [] }]);
        }
        if (url.pathname.endsWith('/system/stores')) return json([]);
        if (url.pathname.endsWith('/products')) {
          const page = Number(url.searchParams.get('page'));
          const size = Number(url.searchParams.get('pageSize'));
          if (page > 1 && gate) await gate;
          if (page === failPage) return json({ detail: 'boom' }, 500);
          const start = (page - 1) * size;
          const items = Array.from({ length: Math.max(0, Math.min(size, TOTAL - start)) }, (_, i) => product(start + i + 1));
          return json({ items, page, pageSize: size, total: TOTAL });
        }
        return json({ ok: true });
      })
    );
    const { invalidateStoreAndLocationCaches } = await import('@/services/api/sharedCaches');
    invalidateStoreAndLocationCaches();
    const { useSessionStore } = await import('@/store/sessionStore');
    useSessionStore.setState({ storeName: '奇可門市', userRole: 'admin' });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const pageCalls = (page: number) =>
    calls.filter((call) => call.startsWith('GET /api/v1/products') && call.includes(`page=${page}&`));

  const rowNumbers = () => screen.getAllByTestId('product-row-number').map((cell) => cell.textContent);

  it('numbers rows from 1 and auto-loads the next page at the bottom instead of a 載入更多 button', async () => {
    const { InventoryPage } = await import('./InventoryPage');
    render(<InventoryPage />);
    expect(await screen.findByText('車-P-001')).toBeInTheDocument();

    expect(screen.getByRole('columnheader', { name: '#' })).toBeInTheDocument();
    expect(rowNumbers().slice(0, 3)).toEqual(['1', '2', '3']);
    expect(rowNumbers()).toHaveLength(50);
    const footer = screen.getByTestId('load-more-footer');
    expect(footer).toHaveTextContent('已顯示 50 / 共 120 項');
    expect(within(footer).queryByRole('button', { name: '載入更多' })).not.toBeInTheDocument();

    // 觀察的是表格自己的捲動區（單一捲軸），並預載底部 400px。
    const observer = activeObserver();
    expect(observer.options?.root).toBe(screen.getByTestId('product-table-scroll'));

    // 同一批請求還沒回來時多次觸發，只送一次。
    let open!: () => void;
    gate = new Promise((resolve) => (open = resolve));
    act(() => {
      observer.fire();
      observer.fire();
    });
    expect(await screen.findByTestId('auto-load-status')).toHaveTextContent('載入中');
    act(() => observer.fire());
    open();
    await waitFor(() => expect(screen.getByTestId('load-more-footer')).toHaveTextContent('已顯示 100 / 共 120 項'));
    expect(pageCalls(2)).toHaveLength(1);
    expect(rowNumbers()[50]).toBe('51');
    expect(screen.getByText('車-P-051')).toBeInTheDocument();

    // 載入一頁後重新觀察：畫面仍沒填滿（哨兵仍在範圍內）會再觸發一次。
    gate = null;
    act(() => activeObserver().fire());
    await waitFor(() => expect(screen.getByTestId('load-more-footer')).toHaveTextContent('已顯示 120 / 共 120 項'));
    expect(rowNumbers().at(-1)).toBe('120');

    // 全部載入後不再送請求。
    const before = calls.length;
    act(() => activeObserver().fire());
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(calls.length).toBe(before);
  });

  it('stops auto-loading after a failure and offers 重試', async () => {
    failPage = 2;
    const { InventoryPage } = await import('./InventoryPage');
    const user = userEvent.setup();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<InventoryPage />);
    expect(await screen.findByText('車-P-001')).toBeInTheDocument();

    act(() => activeObserver().fire());
    const retry = await screen.findByRole('button', { name: '重試' });
    expect(screen.getByRole('alert')).toHaveTextContent('載入失敗');
    const attempts = pageCalls(2).length;

    // 失敗後捲動不會一直重送。
    act(() => activeObserver().fire());
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(pageCalls(2)).toHaveLength(attempts);

    failPage = null;
    await user.click(retry);
    await waitFor(() => expect(screen.getByTestId('load-more-footer')).toHaveTextContent('已顯示 100 / 共 120 項'));
    expect(screen.queryByRole('button', { name: '重試' })).not.toBeInTheDocument();
  });

  it('does not move focus out of a stock input while the next page loads', async () => {
    const { InventoryPage } = await import('./InventoryPage');
    render(<InventoryPage />);
    expect(await screen.findByText('車-P-001')).toBeInTheDocument();
    const input = screen.getAllByRole('spinbutton')[0];
    input.focus();
    act(() => activeObserver().fire());
    await waitFor(() => expect(screen.getByTestId('load-more-footer')).toHaveTextContent('已顯示 100 / 共 120 項'));
    expect(document.activeElement).toBe(input);
  });
});

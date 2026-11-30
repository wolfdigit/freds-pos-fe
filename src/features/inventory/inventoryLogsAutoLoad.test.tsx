import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  activeAutoLoadObserver,
  installFakeIntersectionObserver,
  noActiveAutoLoadObserver,
} from '@/test/fakeIntersectionObserver';

const liveConfig = {
  USE_MOCK: false,
  API_BASE_URL: 'http://pos.test/api/v1',
  API_TIMEOUT_MS: 5000,
  GOOGLE_CLIENT_ID: 'test-client',
};

window.__APP_CONFIG__ = liveConfig;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

const TOTAL = 50;

function log(n: number) {
  const id = `adj-${String(n).padStart(3, '0')}`;
  return {
    id,
    category: 'adjustment' as const,
    sourceType: 'adjustment' as const,
    createdAt: new Date(Date.UTC(2026, 10, 30, 10, 0, 0) - n * 60_000).toISOString(),
    operatorName: '店員甲',
    totalQtyChange: 1,
    note: `備註-${id}`,
    orderNumber: null,
    branchName: null,
    supplier: null,
    items: [],
  };
}

describe('inventory logs auto-load', () => {
  const pages: number[] = [];
  let failPage: number | null = null;

  beforeEach(async () => {
    pages.length = 0;
    failPage = null;
    localStorage.clear();
    localStorage.setItem('AUTH_TOKEN', 'pos-session');
    window.__APP_CONFIG__ = liveConfig;
    installFakeIntersectionObserver();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = new URL(String(input));
        if (url.pathname.endsWith('/inventory/locations')) return json([]);
        if (url.pathname.endsWith('/auth/stores')) return json([]);
        if (url.pathname.endsWith('/products')) return json({ items: [], page: 1, pageSize: 50, total: 0 });
        if (url.pathname.endsWith('/inventory/logs')) {
          const page = Number(url.searchParams.get('page'));
          const size = Number(url.searchParams.get('pageSize'));
          pages.push(page);
          if (page === failPage) return json({ detail: 'boom' }, 500);
          const start = (page - 1) * size;
          const items = Array.from({ length: Math.max(0, Math.min(size, TOTAL - start)) }, (_, i) =>
            log(start + i + 1),
          );
          return json({ items, page, pageSize: size, total: TOTAL });
        }
        return json({ ok: true });
      }),
    );
    const { invalidateStoreAndLocationCaches } = await import('@/services/api/sharedCaches');
    invalidateStoreAndLocationCaches();
    const { useSessionStore } = await import('@/store/sessionStore');
    useSessionStore.setState({ storeName: '奇可門市', userRole: 'staff' });
    const { useUiStore } = await import('@/store/uiStore');
    useUiStore.setState({ activeTab: 'inventory', inventorySubTab: 'products', inventoryLogProduct: null });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('loads the next page of logs when the page is scrolled to the bottom, with 重試 after a failure', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const user = userEvent.setup();
    const { InventoryPage } = await import('./InventoryPage');
    render(
      // 異動紀錄跟著整頁（MainLayout 的 main）捲動。
      <main data-autoload-root data-testid="main-scroll">
        <InventoryPage />
      </main>,
    );
    await user.click(screen.getByRole('button', { name: '庫存異動紀錄' }));
    const footer = await screen.findByText(/已顯示 \d+ \/ 共 50 筆/);
    const firstShown = Number(/已顯示 (\d+)/.exec(footer.textContent ?? '')![1]);
    expect(firstShown).toBeLessThan(TOTAL);
    expect(screen.queryByRole('button', { name: '載入更多' })).toBeNull();
    expect(activeAutoLoadObserver().options?.root).toBe(screen.getByTestId('main-scroll'));
    // 品項表在畫面上時，自動載入仍觀察整頁捲動容器，不觀察品項表。
    const itemScrollers = screen.getAllByTestId('inventory-log-items-scroll');
    expect(itemScrollers.length).toBeGreaterThan(0);
    expect(itemScrollers.every((node) => node !== activeAutoLoadObserver().options?.root)).toBe(true);

    failPage = 2;
    act(() => activeAutoLoadObserver().fire());
    const retry = await screen.findByRole('button', { name: '重試' });
    expect(noActiveAutoLoadObserver()).toBe(true);

    failPage = null;
    await user.click(retry);
    await waitFor(() => expect(screen.getByTestId('load-more-footer')).toHaveTextContent(/已顯示 (\d+) \/ 共 50 筆/));
    while (!/已顯示 50 \/ 共 50 筆/.test(screen.getByTestId('load-more-footer').textContent ?? '')) {
      const before = pages.length;
      act(() => activeAutoLoadObserver().fire());
      await waitFor(() => expect(pages.length).toBe(before + 1));
      await waitFor(() => expect(screen.queryByTestId('auto-load-status')).toBeNull());
    }
    expect(noActiveAutoLoadObserver()).toBe(true);
    // 下一頁每頁只抓一次（失敗的第 2 頁按重試再抓一次）。
    expect(pages.filter((page) => page > 1)).toEqual([2, 2, 3]);
  });
});

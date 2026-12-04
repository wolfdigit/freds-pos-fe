import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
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

function product(id: string, delisted = false) {
  return {
    id,
    sku: id,
    normalizedSku: id,
    barcode: id,
    brand: 'AutoArt',
    name: `車-${id}`,
    listPrice: 100,
    inventories: [{ location: 'loc-shelf', locationName: '門市現貨', quantity: 2 }],
    totalInventory: 2,
    loginStoreQuantity: 2,
    loginStoreReturnedQuantity: 0,
    status: delisted ? 'deleted' : 'active',
    deleted: delisted,
  };
}

const locations = [
  { id: 'loc-shelf', name: '門市現貨', displayOrder: 1, storeNames: ['奇可門市'], returnedStoreNames: [] },
];

describe('inventory page delist and relist', () => {
  const calls: Array<{ method: string; path: string; body: unknown }> = [];
  let listed: ReturnType<typeof product>[];
  let delisted: ReturnType<typeof product>[];

  beforeEach(async () => {
    calls.length = 0;
    listed = [product('LIVE-1')];
    delisted = [product('GONE-1', true)];
    localStorage.clear();
    localStorage.setItem('AUTH_TOKEN', 'pos-session');
    window.__APP_CONFIG__ = liveConfig;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(String(input));
        const method = init?.method ?? 'GET';
        const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
        calls.push({ method, path: `${url.pathname}${url.search}`, body });
        if (url.pathname.endsWith('/inventory/locations')) return json(locations);
        if (url.pathname.endsWith('/system/stores')) return json([]);
        if (method === 'PUT' && /\/products\/[^/]+$/.test(url.pathname)) {
          const id = decodeURIComponent(url.pathname.split('/').pop() ?? '');
          const target = body.status === 'deleted';
          const all = [...listed, ...delisted];
          const row = all.find((item) => item.id === id);
          if (!row) return json({ code: 'PRODUCT_NOT_FOUND', message: '找不到指定商品' }, 404);
          const next = product(id, target);
          listed = all.filter((item) => item.id !== id && !item.deleted);
          delisted = all.filter((item) => item.id !== id && item.deleted);
          (target ? delisted : listed).push(next);
          return json(next);
        }
        if (url.pathname.endsWith('/products')) {
          const status = url.searchParams.get('status') ?? 'active';
          const items = status === 'deleted' ? delisted : status === 'all' ? [...listed, ...delisted] : listed;
          return json({ items, page: 1, pageSize: 50, total: items.length });
        }
        return json({ ok: true });
      })
    );
    const { invalidateStoreAndLocationCaches } = await import('@/services/api/sharedCaches');
    invalidateStoreAndLocationCaches();
    const { useSessionStore } = await import('@/store/sessionStore');
    useSessionStore.setState({ storeName: '奇可門市', userRole: 'staff' });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const productGets = () => calls.filter((c) => c.method === 'GET' && c.path.startsWith('/api/v1/products'));
  const puts = () => calls.filter((c) => c.method === 'PUT');

  it('lists listed products by default and switches to delisted or all with the status select', async () => {
    const { InventoryPage } = await import('./InventoryPage');
    const user = userEvent.setup();
    render(<InventoryPage />);
    expect(await screen.findByText('車-LIVE-1')).toBeInTheDocument();
    expect(productGets()[0].path).toBe('/api/v1/products?page=1&pageSize=50');

    const select = screen.getByRole('combobox', { name: '上架狀態' });
    await user.selectOptions(select, 'deleted');
    expect(await screen.findByText('車-GONE-1')).toBeInTheDocument();
    expect(screen.queryByText('車-LIVE-1')).not.toBeInTheDocument();
    expect(productGets().map((c) => c.path)).toContain('/api/v1/products?status=deleted&page=1&pageSize=50');
    const row = screen.getByText('車-GONE-1').closest('tr') as HTMLElement;
    expect(within(row).getByText('已下架')).toBeInTheDocument();

    await user.selectOptions(select, 'all');
    expect(await screen.findByText('車-LIVE-1')).toBeInTheDocument();
    expect(screen.getByText('車-GONE-1')).toBeInTheDocument();
    expect(productGets().map((c) => c.path)).toContain('/api/v1/products?status=all&page=1&pageSize=50');
  });

  it('delists a product only after the confirmation and then reloads the list', async () => {
    const { InventoryPage } = await import('./InventoryPage');
    const user = userEvent.setup();
    render(<InventoryPage />);
    await user.click(await screen.findByText('車-LIVE-1'));
    await user.click(await screen.findByRole('button', { name: '下架' }));

    expect(puts()).toHaveLength(0);
    expect(await screen.findByText(/確定要下架/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '取消' }));
    expect(puts()).toHaveLength(0);

    await user.click(screen.getByText('車-LIVE-1'));
    await user.click(await screen.findByRole('button', { name: '下架' }));
    await user.click(await screen.findByRole('button', { name: '確認下架' }));

    await waitFor(() => expect(puts()).toHaveLength(1));
    expect(puts()[0].path).toBe('/api/v1/products/LIVE-1');
    expect(puts()[0].body).toEqual({ status: 'deleted' });
    await waitFor(() => expect(screen.queryByText('車-LIVE-1')).not.toBeInTheDocument());
  });

  it('relists a delisted product in one click without a confirmation', async () => {
    const { InventoryPage } = await import('./InventoryPage');
    const user = userEvent.setup();
    render(<InventoryPage />);
    await screen.findByText('車-LIVE-1');
    await user.selectOptions(screen.getByRole('combobox', { name: '上架狀態' }), 'deleted');
    await user.click(await screen.findByText('車-GONE-1'));
    expect(screen.queryByRole('button', { name: '下架' })).not.toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: '重新上架' }));

    await waitFor(() => expect(puts()).toHaveLength(1));
    expect(puts()[0].path).toBe('/api/v1/products/GONE-1');
    expect(puts()[0].body).toEqual({ status: 'active' });
    await waitFor(() => expect(screen.queryByText('車-GONE-1')).not.toBeInTheDocument());
  });

  it('exports with the selected status', async () => {
    const { InventoryPage } = await import('./InventoryPage');
    const user = userEvent.setup();
    render(<InventoryPage />);
    await screen.findByText('車-LIVE-1');
    await user.selectOptions(screen.getByRole('combobox', { name: '上架狀態' }), 'deleted');
    await screen.findByText('車-GONE-1');
    const mod = await import('@/services/export/downloadExport');
    const spy = vi.spyOn(mod, 'downloadExport').mockResolvedValue(undefined as never);
    await user.click(screen.getByTestId('export-products'));
    expect(spy).toHaveBeenCalledWith('/products/export', expect.objectContaining({ status: 'deleted' }), 'products.csv');
  });
});

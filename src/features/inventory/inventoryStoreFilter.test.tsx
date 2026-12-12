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

type TestLocation = {
  id: string;
  name: string;
  displayOrder: number;
  storeNames: string[];
  returnedStoreNames: string[];
  preorderStoreNames: string[];
  systemRole?: string;
};

let locationRows: TestLocation[] = [];

const LOCATIONS: TestLocation[] = [
  { id: 'loc-main', name: '奇可現貨', displayOrder: 1, storeNames: ['奇可門市'], returnedStoreNames: [], preorderStoreNames: [] },
  { id: 'loc-wh', name: '後方倉庫', displayOrder: 2, storeNames: [], returnedStoreNames: [], preorderStoreNames: [] },
  { id: 'loc-company', name: '公司總倉', displayOrder: 3, storeNames: [], returnedStoreNames: [], preorderStoreNames: [], systemRole: 'company' },
  { id: 'loc-defective', name: '退貨品', displayOrder: 5, storeNames: [], returnedStoreNames: ['奇可門市', '台南快閃店'], preorderStoreNames: [], systemRole: 'defective' },
  { id: 'loc-preorder', name: '預購保留', displayOrder: 6, storeNames: [], returnedStoreNames: [], preorderStoreNames: ['奇可門市', '台南快閃店'], systemRole: 'preorder' },
  { id: 'loc-popup', name: '快閃現貨', displayOrder: 7, storeNames: ['台南快閃店'], returnedStoreNames: [], preorderStoreNames: [] },
];

function store(name: string, shelf: string, productScope: 'all' | 'list') {
  return {
    name,
    inventoryLocationId: shelf,
    inventoryLocationName: shelf,
    returnedInventoryLocationId: 'loc-defective',
    returnedInventoryLocationName: '退貨品',
    preorderInventoryLocationId: 'loc-preorder',
    preorderInventoryLocationName: '預購保留',
    productScope,
  };
}

const STORES = [store('奇可門市', 'loc-main', 'all'), store('台南快閃店', 'loc-popup', 'list')];

function product(id: string, soldInLoginStore = true) {
  return {
    id,
    sku: id,
    normalizedSku: id,
    barcode: id,
    brand: 'AutoArt',
    name: `車-${id}`,
    listPrice: 100,
    inventories: LOCATIONS.map((location) => ({ location: location.id, locationName: location.name, quantity: 1 })),
    totalInventory: LOCATIONS.length,
    loginStoreQuantity: 1,
    loginStoreReturnedQuantity: 0,
    soldInLoginStore,
  };
}

describe('inventory page store filter', () => {
  const calls: string[] = [];

  beforeEach(async () => {
    calls.length = 0;
    locationRows = LOCATIONS.map((row) => ({
      ...row,
      storeNames: [...row.storeNames],
      returnedStoreNames: [...row.returnedStoreNames],
      preorderStoreNames: [...row.preorderStoreNames],
    }));
    localStorage.clear();
    localStorage.setItem('AUTH_TOKEN', 'pos-session');
    window.__APP_CONFIG__ = liveConfig;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(String(input));
        calls.push(`${init?.method ?? 'GET'} ${url.pathname}${url.search}`);
        if (url.pathname.endsWith('/inventory/locations')) return json(locationRows);
        if (url.pathname.endsWith('/auth/stores')) return json(STORES);
        if (url.pathname.endsWith('/products')) {
          const popup = url.searchParams.get('storeName') === '台南快閃店';
          const all = url.searchParams.get('allProducts') === 'true';
          const items = popup ? [product('POP-1')] : all ? [product('ANY-1', false)] : [product('MAIN-1')];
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

  const productCalls = () => calls.filter((call) => call.startsWith('GET /api/v1/products'));
  const headers = () =>
    screen
      .getAllByRole('columnheader')
      .map((cell) => cell.textContent ?? '')
      .filter((text) => LOCATIONS.some((location) => location.name === text));

  it('groups stores by product scope and drops the amber scope note', async () => {
    const { InventoryPage } = await import('./InventoryPage');
    render(<InventoryPage />);
    expect(await screen.findByText('車-MAIN-1')).toBeInTheDocument();
    const tabs = screen.getByTestId('inventory-store-tabs');
    await waitFor(() =>
      expect(within(tabs).getAllByRole('button').map((button) => button.textContent)).toEqual([
        '全部商品',
        '奇可門市',
        '台南快閃店',
      ])
    );
    expect(within(tabs).getByText('全商品門市')).toBeInTheDocument();
    expect(within(tabs).getByText('限定商品門市')).toBeInTheDocument();
    const title = screen.getByRole('heading', { level: 1, name: '商品庫存管理' });
    expect(title.className).toContain('text-lg font-bold tracking-tight text-zinc-100');
    expect(title.nextElementSibling).toBe(screen.getByTestId('inventory-subtabs'));
    const subtabs = screen.getByTestId('inventory-subtabs');
    expect(subtabs.className).toContain('rounded-lg');
    expect(subtabs.className).toContain('p-0.5');
    expect(within(subtabs).getByRole('button', { name: '商品庫存管理' }).className).toContain('px-2 py-0.5 text-xs');
    expect(within(subtabs).getByRole('button', { name: '庫存異動紀錄' }).className).toContain('text-zinc-300');
    expect(screen.queryByText('全部品牌')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('顯示全部商品')).not.toBeInTheDocument();
    expect(screen.queryByTestId('store-product-scope-hint')).not.toBeInTheDocument();
    expect(screen.queryByText('此門市販售全部商品')).not.toBeInTheDocument();
    // 登入門市不帶 storeName，跟現在的後端相容。
    expect(productCalls()).toContain('GET /api/v1/products?page=1&pageSize=50');
    expect(headers()).toEqual(['奇可現貨', '預購保留', '退貨品', '公司總倉', '快閃現貨', '後方倉庫']);
    expect(screen.queryByRole('columnheader', { name: '本門市可售' })).not.toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: '本門市退貨' })).not.toBeInTheDocument();
  });

  it('switches products, location order, labels and restock to another store', async () => {
    const { InventoryPage } = await import('./InventoryPage');
    const user = userEvent.setup();
    render(<InventoryPage />);
    expect(await screen.findByText('車-MAIN-1')).toBeInTheDocument();
    const tabs = screen.getByTestId('inventory-store-tabs');
    await user.click(await within(tabs).findByRole('button', { name: '台南快閃店' }));

    expect(await screen.findByText('車-POP-1')).toBeInTheDocument();
    expect(productCalls()).toContain(
      `GET /api/v1/products?storeName=${encodeURIComponent('台南快閃店')}&page=1&pageSize=50`
    );
    expect(screen.queryByText(/僅顯示「台南快閃店」的可售商品/)).not.toBeInTheDocument();
    expect(headers()).toEqual(['快閃現貨', '預購保留', '退貨品', '公司總倉', '奇可現貨', '後方倉庫']);
    expect(screen.queryByRole('columnheader', { name: '「台南快閃店」可售' })).not.toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: '「台南快閃店」退貨' })).not.toBeInTheDocument();

    // 門市低庫存篩選也跟著所選門市。
    await user.selectOptions(screen.getByRole('combobox', { name: '庫存狀況' }), 'STORE_LOW');
    await waitFor(() =>
      expect(productCalls()).toContain(
        `GET /api/v1/products?storeName=${encodeURIComponent('台南快閃店')}&loginStoreQuantityMax=2&page=1&pageSize=50`
      )
    );

    await user.click(screen.getByRole('button', { name: '條碼進貨' }));
    expect(await screen.findByTestId('restock-other-store-warning')).toHaveTextContent(
      '注意：目前進貨門市「台南快閃店」不是登入門市「奇可門市」'
    );
    const dialog = screen.getByRole('dialog');
    const target = within(dialog).getAllByRole('combobox')[0];
    expect(target).toHaveValue('loc-popup');
  });

  it('shows every product for 全部商品, ordered around the login store, restocking to the login store', async () => {
    const { InventoryPage } = await import('./InventoryPage');
    const user = userEvent.setup();
    render(<InventoryPage />);
    expect(await screen.findByText('車-MAIN-1')).toBeInTheDocument();
    await user.click(within(screen.getByTestId('inventory-store-tabs')).getByRole('button', { name: '全部商品' }));
    expect(await screen.findByText('車-ANY-1')).toBeInTheDocument();
    expect(productCalls()).toContain('GET /api/v1/products?allProducts=true&page=1&pageSize=50');
    expect(screen.queryByText('顯示全部商品（含門市未販售）')).not.toBeInTheDocument();
    expect(headers()[0]).toBe('奇可現貨');
    expect(screen.getByText('本門市未販售')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '條碼進貨' }));
    const dialog = await screen.findByRole('dialog');
    expect(screen.queryByTestId('restock-other-store-warning')).not.toBeInTheDocument();
    await waitFor(() => expect(within(dialog).getAllByRole('combobox')[0]).toHaveValue('loc-main'));
  });

  function firstDetailLocationName() {
    const dialog = screen.getByRole('dialog');
    const heading = within(dialog).getByRole('heading', { name: '庫存狀況' });
    const section = heading.parentElement?.parentElement;
    return section?.querySelector('[title]')?.getAttribute('title') ?? null;
  }

  it('opens the product detail modal with the selected store location first', async () => {
    const { InventoryPage } = await import('./InventoryPage');
    const user = userEvent.setup();
    render(<InventoryPage />);
    expect(await screen.findByText('車-MAIN-1')).toBeInTheDocument();
    const tabs = screen.getByTestId('inventory-store-tabs');
    await user.click(await within(tabs).findByRole('button', { name: '台南快閃店' }));
    expect(await screen.findByText('車-POP-1')).toBeInTheDocument();

    await user.click(screen.getByText('車-POP-1'));
    expect(await screen.findByRole('heading', { name: '庫存狀況' })).toBeInTheDocument();
    expect(firstDetailLocationName()).toBe('快閃現貨');
    expect(within(screen.getByRole('dialog')).getAllByRole('spinbutton')[0]).toHaveAccessibleName('快閃現貨 庫存');
  });

  it('falls back to the login store in the product detail modal for 全部商品', async () => {
    const { InventoryPage } = await import('./InventoryPage');
    const user = userEvent.setup();
    render(<InventoryPage />);
    expect(await screen.findByText('車-MAIN-1')).toBeInTheDocument();
    await user.click(within(screen.getByTestId('inventory-store-tabs')).getByRole('button', { name: '全部商品' }));
    expect(await screen.findByText('車-ANY-1')).toBeInTheDocument();

    await user.click(screen.getByText('車-ANY-1'));
    expect(await screen.findByRole('heading', { name: '庫存狀況' })).toBeInTheDocument();
    expect(firstDetailLocationName()).toBe('奇可現貨');
    expect(within(screen.getByRole('dialog')).getAllByRole('spinbutton')[0]).toHaveAccessibleName('奇可現貨 庫存');
  });

  it('reorders location columns after the store bindings change', async () => {
    const { InventoryPage } = await import('./InventoryPage');
    const view = render(<InventoryPage />);
    expect(await screen.findByText('車-MAIN-1')).toBeInTheDocument();
    expect(headers()).toEqual(['奇可現貨', '預購保留', '退貨品', '公司總倉', '快閃現貨', '後方倉庫']);

    locationRows = locationRows.map((row) => {
      if (row.id === 'loc-main') return { ...row, storeNames: [] };
      if (row.id === 'loc-wh') return { ...row, storeNames: ['奇可門市'] };
      if (row.id === 'loc-defective') return { ...row, returnedStoreNames: ['台南快閃店'] };
      if (row.id === 'loc-company') return { ...row, returnedStoreNames: ['奇可門市'] };
      return row;
    });
    const { invalidateStoreAndLocationCaches } = await import('@/services/api/sharedCaches');
    invalidateStoreAndLocationCaches();
    view.unmount();
    render(<InventoryPage />);
    expect(await screen.findByText('車-MAIN-1')).toBeInTheDocument();
    await waitFor(() =>
      expect(headers()).toEqual(['後方倉庫', '預購保留', '公司總倉', '退貨品', '快閃現貨', '奇可現貨'])
    );
  });
});

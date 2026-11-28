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

const LOCATIONS = [
  { id: 'loc-main', name: '奇可現貨', displayOrder: 1, storeNames: ['奇可門市'], returnedStoreNames: [], preorderStoreNames: [] },
  { id: 'loc-wh', name: '後方倉庫', displayOrder: 2, storeNames: [], returnedStoreNames: [], preorderStoreNames: [] },
  { id: 'loc-company', name: '公司總倉', displayOrder: 3, storeNames: [], returnedStoreNames: [], preorderStoreNames: [], systemRole: 'company' },
  { id: 'loc-defective', name: '退貨品', displayOrder: 5, storeNames: [], returnedStoreNames: ['奇可門市'], preorderStoreNames: [], systemRole: 'defective' },
  { id: 'loc-preorder', name: '預購保留', displayOrder: 6, storeNames: [], returnedStoreNames: [], preorderStoreNames: ['奇可門市'], systemRole: 'preorder' },
];

const STORES = [
  {
    name: '奇可門市',
    inventoryLocationId: 'loc-main',
    inventoryLocationName: '奇可現貨',
    returnedInventoryLocationId: 'loc-defective',
    returnedInventoryLocationName: '退貨品',
    preorderInventoryLocationId: 'loc-preorder',
    preorderInventoryLocationName: '預購保留',
    productScope: 'all' as const,
  },
];

const SAMPLE_PRODUCT = {
  id: 'prod-gtr',
  sku: 'MGT-001',
  normalizedSku: 'MGT001',
  barcode: '4710000000111',
  brand: 'MINI GT',
  name: 'GT-R R34',
  listPrice: 350,
  inventories: [
    { location: 'loc-main', locationName: '奇可現貨', quantity: 3 },
    { location: 'loc-wh', locationName: '後方倉庫', quantity: 2 },
  ],
  totalInventory: 5,
  loginStoreQuantity: 3,
  loginStoreReturnedQuantity: 0,
  soldInLoginStore: true,
};

const STORE_LOG = {
  id: 'trf-store-1',
  category: 'adjustment',
  sourceType: 'transfer',
  createdAt: '2026-11-29T02:00:00Z',
  operatorName: '王店長',
  totalQtyChange: 0,
  note: '門市補貨',
  orderNumber: null,
  branchName: null,
  supplier: null,
  items: [
    {
      productId: 'prod-gtr',
      sku: 'MGT-001',
      barcode: '4710000000111',
      name: 'GT-R R34',
      brand: 'MINI GT',
      summaryText: '後方倉庫 ➔ 奇可現貨 調撥 4 台',
      changes: [
        { location: 'loc-wh', locationName: '後方倉庫', oldQty: 6, newQty: 2, diff: -4 },
        { location: 'loc-main', locationName: '奇可現貨', oldQty: 0, newQty: 4, diff: 4 },
      ],
    },
  ],
};

const WAREHOUSE_LOG = {
  id: 'rcv-wh-1',
  category: 'receipt',
  sourceType: 'receipt',
  createdAt: '2026-11-29T01:00:00Z',
  operatorName: '王店長',
  totalQtyChange: 10,
  note: '總倉進貨',
  orderNumber: null,
  branchName: null,
  supplier: '甲商模型',
  items: [
    {
      productId: 'prod-other',
      sku: 'TLV-888',
      barcode: '4710000000888',
      name: '消防車',
      brand: 'TOMICA',
      summaryText: '公司總倉 0 → 10 (+10)',
      changes: [{ location: 'loc-company', locationName: '公司總倉', oldQty: 0, newQty: 10, diff: 10 }],
    },
  ],
};

describe('inventory logs subtab and filters', () => {
  const logQueries: URLSearchParams[] = [];

  beforeEach(async () => {
    logQueries.length = 0;
    localStorage.clear();
    localStorage.setItem('AUTH_TOKEN', 'pos-session');
    window.location.hash = '#/inventory';
    window.__APP_CONFIG__ = liveConfig;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = new URL(String(input));
        if (url.pathname.endsWith('/inventory/locations')) return json(LOCATIONS);
        if (url.pathname.endsWith('/auth/stores')) return json(STORES);
        if (url.pathname.endsWith('/products')) {
          return json({ items: [SAMPLE_PRODUCT], page: 1, pageSize: 50, total: 1 });
        }
        if (url.pathname.endsWith('/inventory/logs')) {
          logQueries.push(new URLSearchParams(url.search));
          const storeName = url.searchParams.get('storeName');
          const category = url.searchParams.get('category');
          const productId = url.searchParams.get('productId');
          let items = storeName === '奇可門市' ? [STORE_LOG] : [STORE_LOG, WAREHOUSE_LOG];
          if (category) items = items.filter((r) => r.category === category);
          if (productId) items = items.filter((r) => r.items.some((it) => it.productId === productId));
          return json({ items, page: 1, pageSize: 20, total: items.length });
        }
        return json({ ok: true });
      })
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

  it('defaults to login store on logs tab, switches to all locations, and opens tally modal', async () => {
    const user = userEvent.setup();
    const { InventoryPage } = await import('./InventoryPage');
    render(<InventoryPage />);

    await user.click(screen.getByRole('button', { name: '庫存異動紀錄' }));
    expect(window.location.hash).toBe('#/inventory/logs');

    await waitFor(() => expect(logQueries.length).toBeGreaterThan(0));
    expect(logQueries[0].get('storeName')).toBe('奇可門市');
    expect(await screen.findByText('後方倉庫 ➔ 奇可現貨 調撥 4 台')).toBeInTheDocument();
    expect(screen.queryByText('廠商：甲商模型')).not.toBeInTheDocument();

    // 切到「全部據點」後不帶 storeName，可看到公司總倉進貨單
    const storeTabs = screen.getByTestId('inventory-logs-store-tabs');
    await user.click(within(storeTabs).getByRole('button', { name: '全部據點' }));
    await waitFor(() => expect(screen.getByText('廠商：甲商模型')).toBeInTheDocument());
    expect(logQueries[logQueries.length - 1].get('storeName')).toBeNull();

    // 點擊分類篩選「進貨單」
    await user.click(screen.getByRole('button', { name: '進貨單' }));
    await waitFor(() => expect(logQueries[logQueries.length - 1].get('category')).toBe('receipt'));

    // 點擊「理貨核對單」打開倉庫理貨清單彈窗
    await user.click(screen.getByRole('button', { name: '理貨核對單' }));
    expect(await screen.findByText('倉庫理貨清單')).toBeInTheDocument();
  });

  it('jumps from ProductDetailModal to product-filtered inventory logs', async () => {
    const user = userEvent.setup();
    const { InventoryPage } = await import('./InventoryPage');
    render(<InventoryPage />);

    const skuCell = await screen.findByText('MGT-001');
    await user.click(skuCell);

    const viewLogsBtn = await screen.findByRole('button', { name: '查看此商品異動紀錄' });
    await user.click(viewLogsBtn);

    expect(window.location.hash).toBe('#/inventory/logs');
    await waitFor(() => expect(screen.getByTestId('active-product-log-filter')).toBeInTheDocument());
    expect(logQueries[logQueries.length - 1].get('productId')).toBe('prod-gtr');

    // 點擊移除指定商品篩選
    await user.click(within(screen.getByTestId('active-product-log-filter')).getByTitle('移除指定商品篩選'));
    await waitFor(() => expect(logQueries[logQueries.length - 1].get('productId')).toBeNull());
  });
});

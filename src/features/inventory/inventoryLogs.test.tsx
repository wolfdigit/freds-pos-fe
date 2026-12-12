import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { InventoryLocationDto } from '@/types/inventory';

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

const LOCATIONS: InventoryLocationDto[] = [
  { id: 'loc-main', name: '奇可現貨', displayOrder: 1, storeNames: ['奇可門市'], returnedStoreNames: [], preorderStoreNames: [] },
  { id: 'loc-wh', name: '後方倉庫', displayOrder: 2, storeNames: [], returnedStoreNames: [], preorderStoreNames: [] },
  { id: 'loc-company', name: '公司總倉', displayOrder: 3, storeNames: [], returnedStoreNames: [], preorderStoreNames: [], systemRole: 'company' },
  { id: 'loc-defective', name: '退貨品', displayOrder: 5, storeNames: [], returnedStoreNames: ['奇可門市'], preorderStoreNames: [], systemRole: 'defective' },
  { id: 'loc-preorder', name: '預購保留', displayOrder: 6, storeNames: [], returnedStoreNames: [], preorderStoreNames: ['奇可門市'], systemRole: 'preorder' },
  { id: 'loc-tainan', name: '台南現貨', displayOrder: 7, storeNames: ['台南快閃店'], returnedStoreNames: [], preorderStoreNames: [] },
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
  {
    name: '台南快閃店',
    inventoryLocationId: 'loc-tainan',
    inventoryLocationName: '台南現貨',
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
  category: 'adjustment' as const,
  sourceType: 'transfer' as const,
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
  category: 'receipt' as const,
  sourceType: 'receipt' as const,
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

const IMPORT_LOG = {
  id: 'imp-abc123',
  category: 'import' as const,
  sourceType: 'import' as const,
  createdAt: '2026-11-30T04:00:00Z',
  operatorName: '店員乙',
  totalQtyChange: 2,
  note: '匯入商品清單：商品資料-台南.xlsx',
  orderNumber: null,
  branchName: null,
  supplier: null,
  items: [
    {
      productId: 'prod-imp',
      sku: 'MGT00800-L',
      barcode: '810152149300',
      name: 'Porsche 911 GT3 RS',
      brand: 'MINI GT BL',
      summaryText: '台南現貨 0 → 2 (+2)',
      changes: [{ location: 'loc-tainan', locationName: '台南現貨', oldQty: 0, newQty: 2, diff: 2 }],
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
        if (url.pathname.endsWith('/products/prod-gtr')) {
          return json(SAMPLE_PRODUCT);
        }
        if (url.pathname.includes('/products/')) {
          return json({ code: 'PRODUCT_NOT_FOUND', message: '找不到商品' }, 404);
        }
        if (url.pathname.endsWith('/inventory/logs')) {
          logQueries.push(new URLSearchParams(url.search));
          const storeName = url.searchParams.get('storeName');
          const category = url.searchParams.get('category');
          const productId = url.searchParams.get('productId');
          const keyword = url.searchParams.get('keyword');
          let items =
            storeName === '奇可門市'
              ? [STORE_LOG]
              : storeName === '台南快閃店'
                ? [IMPORT_LOG]
                : [STORE_LOG, WAREHOUSE_LOG, IMPORT_LOG];
          if (keyword) items = items.filter((r) => r.id.includes(keyword));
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
    useUiStore.setState({
      activeTab: 'inventory',
      inventorySubTab: 'products',
      inventoryLogProduct: null,
      inventoryLogSearch: null,
    });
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
    expect(screen.getByRole('heading', { level: 1, name: '庫存異動紀錄' })).toHaveClass('text-lg', 'font-bold', 'tracking-tight');

    await waitFor(() => expect(logQueries.length).toBeGreaterThan(0));
    expect(logQueries[0].get('storeName')).toBe('奇可門市');
    expect(await screen.findByTestId('inventory-log-item-summary')).toHaveTextContent('調撥 4 台');
    expect(screen.getByTestId('inventory-log-route')).toHaveTextContent('後方倉庫 → 奇可現貨');
    expect(screen.queryByText('後方倉庫 ➔ 奇可現貨 調撥 4 台')).not.toBeInTheDocument();
    // 右側依涉及據點拆成獨立對齊欄位（奇可現貨、後方倉庫），儲存格不再重複據點名稱
    const colHeaders = screen.getAllByTestId('inventory-log-location-col').map((th) => th.textContent);
    expect(colHeaders).toEqual(['奇可現貨', '後方倉庫']);
    const locCells = screen.getAllByTestId('inventory-log-location-cell');
    expect(locCells.map((cell) => (cell.textContent ?? '').replace(/\s/g, ''))).toEqual(['+40➔4', '-46➔2']);
    expect(locCells[0]).not.toHaveTextContent('奇可現貨');
    expect(locCells[1]).not.toHaveTextContent('後方倉庫');
    expect(screen.queryByText('廠商：甲商模型')).not.toBeInTheDocument();
    expect(screen.getByText('淨變動 0')).toBeInTheDocument();
    expect(screen.queryByText('淨變動 0（調撥）')).not.toBeInTheDocument();

    // 切到「所有門市」後不帶 storeName，可看到公司總倉進貨單
    await user.selectOptions(screen.getByLabelText('門市：'), 'all');
    await waitFor(() => expect(screen.getByText('廠商：甲商模型')).toBeInTheDocument());
    expect(logQueries[logQueries.length - 1].get('storeName')).toBeNull();

    // 點擊分類篩選「進貨單」
    await user.click(screen.getByRole('button', { name: '進貨單' }));
    await waitFor(() => expect(logQueries[logQueries.length - 1].get('category')).toBe('receipt'));

    // 點擊「理貨核對單」打開倉庫理貨清單彈窗
    await user.click(screen.getByRole('button', { name: '理貨核對單' }));
    expect(await screen.findByText('倉庫理貨清單')).toBeInTheDocument();
  });

  it('shows import documents with the 匯入 badge and opens them from navigateToInventoryLog', async () => {
    const user = userEvent.setup();
    const { useUiStore } = await import('@/store/uiStore');
    const { InventoryPage } = await import('./InventoryPage');
    useUiStore.getState().navigateToInventoryLog({
      keyword: 'imp-abc123',
      mode: 'text',
      category: 'import',
      storeName: '台南快閃店',
    });
    render(<InventoryPage />);

    await waitFor(() => {
      const last = logQueries[logQueries.length - 1];
      expect(last?.get('category')).toBe('import');
      expect(last?.get('keyword')).toBe('imp-abc123');
      expect(last?.get('storeName')).toBe('台南快閃店');
    });
    expect(screen.getByPlaceholderText('搜尋貨號 / 品名 / 訂單號 / 廠商 / 原因備註 / 操作人...')).toHaveValue(
      'imp-abc123'
    );
    expect(screen.getByRole('button', { name: '取消' })).toBeInTheDocument();
    expect(await screen.findByText('匯入商品清單：商品資料-台南.xlsx', { exact: false })).toBeInTheDocument();
    expect(screen.getAllByText('匯入').length).toBeGreaterThanOrEqual(2);
    expect(useUiStore.getState().inventoryLogSearch).toBeNull();

    await user.click(screen.getByRole('button', { name: '全部類型' }));
    await waitFor(() => expect(logQueries[logQueries.length - 1].get('category')).not.toBe('import'));
  });

  it('keeps a letter-containing barcode prefill in barcode mode', async () => {
    const { useUiStore } = await import('@/store/uiStore');
    const { InventoryPage } = await import('./InventoryPage');
    useUiStore.getState().navigateToInventoryLog({ keyword: 'ABC-12/3', mode: 'barcode' });
    render(<InventoryPage />);

    const barcode = await screen.findByPlaceholderText('掃描或輸入條碼...');
    expect(barcode).toHaveValue('ABC-12/3');
    expect(screen.getByRole('button', { name: '文字搜尋' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '取消' })).not.toBeInTheDocument();
  });

  it('restores the log search keyword and mode together when returning to the tab', async () => {
    const user = userEvent.setup();
    const { InventoryPage } = await import('./InventoryPage');
    render(<InventoryPage />);

    await user.click(screen.getByRole('button', { name: '庫存異動紀錄' }));
    await user.click(screen.getByRole('button', { name: '文字搜尋' }));
    const text = screen.getByPlaceholderText('搜尋貨號 / 品名 / 訂單號 / 廠商 / 原因備註 / 操作人...');
    await user.type(text, 'imp-abc123');
    expect(text).toHaveValue('imp-abc123');

    await user.click(screen.getByRole('button', { name: '商品庫存管理' }));
    expect(screen.queryByPlaceholderText('搜尋貨號 / 品名 / 訂單號 / 廠商 / 原因備註 / 操作人...')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '庫存異動紀錄' }));
    expect(screen.getByPlaceholderText('搜尋貨號 / 品名 / 訂單號 / 廠商 / 原因備註 / 操作人...')).toHaveValue(
      'imp-abc123'
    );
    expect(screen.getByRole('button', { name: '取消' })).toBeInTheDocument();
  });

  it('restores the product search mode with its keyword after visiting logs', async () => {
    const user = userEvent.setup();
    const { InventoryPage } = await import('./InventoryPage');
    render(<InventoryPage />);

    await user.click(screen.getByRole('button', { name: '文字搜尋' }));
    const text = screen.getByPlaceholderText('搜尋貨號 / 車型品名 / 廠牌...');
    await user.type(text, 'ABC-12/3');
    expect(text).toHaveValue('ABC-12/3');

    await user.click(screen.getByRole('button', { name: '庫存異動紀錄' }));
    await user.click(screen.getByRole('button', { name: '商品庫存管理' }));

    expect(screen.getByPlaceholderText('搜尋貨號 / 車型品名 / 廠牌...')).toHaveValue('ABC-12/3');
    expect(screen.getByRole('button', { name: '取消' })).toBeInTheDocument();
    expect(screen.queryByPlaceholderText('掃描或輸入條碼...')).not.toBeInTheDocument();
  });

  it('lets 全部類型 include or exclude 銷售 / 退貨 via includeCheckout (default: excluded)', async () => {
    const user = userEvent.setup();
    const { InventoryPage } = await import('./InventoryPage');
    render(<InventoryPage />);
    await user.click(screen.getByRole('button', { name: '庫存異動紀錄' }));
    await waitFor(() => expect(logQueries.length).toBeGreaterThan(0));

    const box = screen.getByRole('checkbox', { name: '含銷售 / 退貨' });
    expect(box).not.toBeChecked();
    expect(logQueries[logQueries.length - 1].get('includeCheckout')).toBe('false');
    expect(screen.queryByRole('button', { name: '清除篩選條件' })).toBeNull();

    // 勾選後包含銷售／退貨（不送 includeCheckout=false）
    await user.click(box);
    await waitFor(() => expect(logQueries[logQueries.length - 1].get('includeCheckout')).toBeNull());
    expect(logQueries[logQueries.length - 1].get('category')).toBeNull();

    // 選其他類型時隱藏勾選框，也不送 includeCheckout
    await user.click(screen.getByRole('button', { name: '進貨單' }));
    await waitFor(() => expect(logQueries[logQueries.length - 1].get('category')).toBe('receipt'));
    expect(logQueries[logQueries.length - 1].get('includeCheckout')).toBeNull();
    expect(screen.queryByRole('checkbox', { name: '含銷售 / 退貨' })).toBeNull();

    // 回到全部類型時保留上次的選擇（已勾選）
    await user.click(screen.getByRole('button', { name: '全部類型' }));
    await waitFor(() => expect(logQueries[logQueries.length - 1].get('category')).toBeNull());
    expect(logQueries[logQueries.length - 1].get('includeCheckout')).toBeNull();
    expect(screen.getByRole('checkbox', { name: '含銷售 / 退貨' })).toBeChecked();

    // 清除篩選條件後恢復預設不勾選
    await user.click(screen.getByRole('button', { name: '清除篩選條件' }));
    await waitFor(() => expect(logQueries[logQueries.length - 1].get('includeCheckout')).toBe('false'));
    expect(screen.getByRole('checkbox', { name: '含銷售 / 退貨' })).not.toBeChecked();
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

  it('opens ProductDetailModal when clicking the product detail button on an inventory log item', async () => {
    const user = userEvent.setup();
    const { InventoryPage } = await import('./InventoryPage');
    render(<InventoryPage />);

    await user.click(screen.getByRole('button', { name: '庫存異動紀錄' }));
    const detailBtn = await screen.findByRole('button', { name: '查看 MGT-001 商品詳細資訊' });
    await user.click(detailBtn);

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('商品詳細資訊')).toBeInTheDocument();
    expect(within(dialog).getByText('GT-R R34')).toBeInTheDocument();
    expect(within(dialog).getByText('4710000000111')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: '編輯商品資訊' })).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: /加入待結清單/ })).not.toBeInTheDocument();

    // 可從商品詳細資訊進入編輯商品視窗
    await user.click(within(dialog).getByRole('button', { name: '編輯商品資訊' }));
    expect(await screen.findByText('編輯商品資訊：MGT-001')).toBeInTheDocument();
  });

  it('narrows the location dropdown to the selected store and resets when the location is out of range', async () => {
    const user = userEvent.setup();
    const { InventoryPage } = await import('./InventoryPage');
    render(<InventoryPage />);

    await user.click(screen.getByRole('button', { name: '庫存異動紀錄' }));
    const select = await screen.findByLabelText('據點：');
    await waitFor(() => expect(Array.from(select.querySelectorAll('option')).map((o) => o.textContent)).toEqual([
      '全部庫存據點',
      '奇可現貨',
      '預購保留',
      '退貨品',
    ]));

    const storeSelect = screen.getByLabelText('門市：');
    await user.selectOptions(storeSelect, 'all');
    await waitFor(() =>
      expect(Array.from(select.querySelectorAll('option')).map((o) => o.textContent)).toEqual([
        '全部庫存據點',
        '奇可現貨',
        '後方倉庫',
        '公司總倉',
        '退貨品',
        '預購保留',
        '台南現貨',
      ])
    );

    await user.selectOptions(select, 'loc-wh');
    await waitFor(() => expect(logQueries[logQueries.length - 1].get('locationId')).toBe('loc-wh'));

    await user.selectOptions(storeSelect, 'store:奇可門市');
    await waitFor(() => expect(logQueries[logQueries.length - 1].get('locationId')).toBeNull());
    expect(select).toHaveValue('');
    expect(Array.from(select.querySelectorAll('option')).map((o) => o.textContent)).toEqual([
      '全部庫存據點',
      '奇可現貨',
      '預購保留',
      '退貨品',
    ]);
  });

  it('replaces the scope strip with an info button that keeps the same copy and link', async () => {
    const user = userEvent.setup();
    const { InventoryPage } = await import('./InventoryPage');
    render(<InventoryPage />);
    await user.click(screen.getByRole('button', { name: '庫存異動紀錄' }));
    await waitFor(() => expect(logQueries.length).toBeGreaterThan(0));

    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    const info = screen.getByRole('button', { name: '庫存異動範圍說明' });
    expect(info).toHaveAttribute('aria-expanded', 'false');
    expect(info).toHaveTextContent('ℹ️');
    expect(info.className).not.toContain('rounded-full');
    expect(screen.getByRole('button', { name: '全部類型' }).className).toContain('h-7');
    const searchRow = screen.getByTestId('inventory-logs-row-search');
    expect(searchRow).toContainElement(screen.getByRole('button', { name: '文字搜尋' }));
    expect(searchRow).toContainElement(screen.getByRole('button', { name: '全部類型' }));
    expect(searchRow).toContainElement(screen.getByRole('button', { name: '匯出' }));
    expect(screen.getByRole('button', { name: '匯出' }).className).toContain('h-7');
    const scopeRow = screen.getByTestId('inventory-logs-row-scope');
    const storeSelect = screen.getByLabelText('門市：');
    expect(scopeRow).toContainElement(storeSelect);
    expect(Array.from(storeSelect.querySelectorAll('option')).map((option) => option.textContent)).toEqual([
      '所有門市',
      '──────',
      '奇可門市',
      '台南快閃店',
    ]);
    expect(storeSelect.querySelector('option[value="all"]')).toHaveProperty('disabled', false);
    expect(storeSelect.querySelector('option[value="divider"]')).toHaveProperty('disabled', true);
    expect(storeSelect).toHaveValue('store:奇可門市');
    expect(storeSelect.className).toContain('h-7');
    expect(storeSelect.parentElement).toContainElement(info);
    expect(scopeRow).toContainElement(screen.getByLabelText('據點：'));
    expect(scopeRow).toContainElement(screen.getByRole('button', { name: '不限日期' }));
    expect(screen.getByRole('button', { name: '不限日期' }).parentElement?.className).toContain('ml-auto');
    expect(screen.getByTestId('inventory-logs-type-group').className).toContain('border-l');
    expect(screen.getByRole('button', { name: '文字搜尋' }).className).toContain('h-7');

    const barcode = screen.getByPlaceholderText('掃描或輸入條碼...');
    barcode.focus();
    await user.hover(info);
    expect(document.activeElement).toBe(barcode);
    const popover = await screen.findByRole('dialog', { name: '庫存異動範圍說明' });
    expect(popover).toHaveTextContent('顯示涉及「奇可門市」綁定庫存點（可售／退貨／預購保留）的異動紀錄');
    expect(popover).toHaveTextContent('切至「所有門市」查看純倉庫間調撥 →');

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: '庫存異動範圍說明' })).not.toBeInTheDocument();
    expect(document.activeElement).toBe(barcode);

    fireEvent.click(info);
    fireEvent.click(screen.getByRole('button', { name: '切至「所有門市」查看純倉庫間調撥 →' }));
    await waitFor(() => expect(logQueries[logQueries.length - 1].get('storeName')).toBeNull());
    expect(screen.queryByRole('dialog', { name: '庫存異動範圍說明' })).not.toBeInTheDocument();

    fireEvent.click(info);
    const allCopy = await screen.findByRole('dialog', { name: '庫存異動範圍說明' });
    expect(allCopy).toHaveTextContent('顯示所有門市的庫存異動紀錄（含公司總倉、後方倉庫間調撥與進貨）');
    expect(allCopy).not.toHaveTextContent('切至「所有門市」');
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole('dialog', { name: '庫存異動範圍說明' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '商品庫存管理' }));
    await user.click(screen.getByRole('button', { name: '庫存異動紀錄' }));
    expect(screen.getByLabelText('門市：')).toHaveValue('store:奇可門市');
  });
});

describe('locationsForLogStoreFilter', () => {
  const storeFilter = { kind: 'store' as const, storeName: '奇可門市' };

  async function loadHelper() {
    const mod = await import('./hooks/useInventoryLogs');
    return mod;
  }

  it("lists only the selected store's 3 bound locations in 可售 / 預購 / 退貨 order", async () => {
    const { locationsForLogStoreFilter } = await loadHelper();
    const names = locationsForLogStoreFilter(LOCATIONS, storeFilter, STORES).map((loc) => loc.name);
    expect(names).toEqual(['奇可現貨', '預購保留', '退貨品']);
  });

  it('keeps all locations in the given order when 所有門市 is selected', async () => {
    const { locationsForLogStoreFilter, ALL_LOCATIONS_LOG_FILTER } = await loadHelper();
    const names = locationsForLogStoreFilter(LOCATIONS, ALL_LOCATIONS_LOG_FILTER, STORES).map((loc) => loc.name);
    expect(names).toEqual(['奇可現貨', '後方倉庫', '公司總倉', '退貨品', '預購保留', '台南現貨']);
  });

  it('does not add 公司總倉 just because it is a system location, and dedupes shared bindings', async () => {
    const { locationsForLogStoreFilter } = await loadHelper();
    const shared = {
      ...STORES[0],
      inventoryLocationId: 'loc-main',
      preorderInventoryLocationId: 'loc-main',
      returnedInventoryLocationId: 'loc-defective',
    };
    const names = locationsForLogStoreFilter(LOCATIONS, storeFilter, [shared]).map((loc) => loc.name);
    expect(names).toEqual(['奇可現貨', '退貨品']);
  });
});


describe('inventoryLogDisplay helpers', () => {
  const transferItem = STORE_LOG.items[0];
  const receiptItem = WAREHOUSE_LOG.items[0];

  it('compacts transfer and single-location summaries without repeating location names', async () => {
    const { compactItemSummary, logTransferRouteLabel } = await import('./inventoryLogDisplay');
    expect(compactItemSummary(transferItem)).toBe('調撥 4 台');
    expect(compactItemSummary(receiptItem)).toBe('+10 台');
    expect(
      logTransferRouteLabel(STORE_LOG, LOCATIONS)
    ).toBe('後方倉庫 → 奇可現貨');
    expect(logTransferRouteLabel(WAREHOUSE_LOG, LOCATIONS)).toBeNull();
  });
});

describe('inventory logs large document item list', () => {
  const LARGE_LOG = {
    ...STORE_LOG,
    id: 'trf-bulk-40',
    note: '大批調撥',
    items: Array.from({ length: 40 }, (_, index) => {
      const sku = `MGT-${String(index + 1).padStart(3, '0')}`;
      return {
        productId: `prod-bulk-${index + 1}`,
        sku,
        barcode: `47100000${10000 + index}`,
        name: `展示車 ${sku}`,
        brand: 'MINI GT',
        summaryText: '後方倉庫 ➔ 奇可現貨 調撥 2 台',
        changes: [
          { location: 'loc-wh', locationName: '後方倉庫', oldQty: 5, newQty: 3, diff: -2 },
          { location: 'loc-main', locationName: '奇可現貨', oldQty: 0, newQty: 2, diff: 2 },
        ],
      };
    }),
  };

  beforeEach(async () => {
    localStorage.clear();
    localStorage.setItem('AUTH_TOKEN', 'pos-session');
    window.location.hash = '#/inventory/logs';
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
        if (url.pathname.endsWith('/products/prod-gtr')) {
          return json(SAMPLE_PRODUCT);
        }
        if (url.pathname.includes('/products/')) {
          return json({ code: 'PRODUCT_NOT_FOUND', message: '找不到商品' }, 404);
        }
        if (url.pathname.endsWith('/inventory/logs')) {
          return json({ items: [LARGE_LOG], page: 1, pageSize: 20, total: 1 });
        }
        return json({ ok: true });
      })
    );

    const { invalidateStoreAndLocationCaches } = await import('@/services/api/sharedCaches');
    invalidateStoreAndLocationCaches();
    const { useSessionStore } = await import('@/store/sessionStore');
    useSessionStore.setState({ storeName: '奇可門市', userRole: 'staff' });
    const { useUiStore } = await import('@/store/uiStore');
    useUiStore.setState({ activeTab: 'inventory', inventorySubTab: 'logs', inventoryLogProduct: null });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('defaults to expanded and pages 20 items at a time', async () => {
    const user = userEvent.setup();
    const { InventoryPage } = await import('./InventoryPage');
    render(<InventoryPage />);

    const card = await screen.findByTestId('inventory-log-card');
    expect(card).toHaveTextContent('共 40 品項');
    expect(within(card).getByText('收合 ▲')).toBeInTheDocument();
    expect(await screen.findByTestId('inventory-log-items-scroll')).toBeInTheDocument();
    expect(screen.getAllByTestId('inventory-log-item-summary')).toHaveLength(20);
    expect(screen.getByTestId('inventory-log-show-more-items')).toHaveTextContent('顯示更多（尚有 20 品項）');
    expect(screen.queryByText('展示車 MGT-021')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('在此單據搜尋品項')).not.toBeInTheDocument();
    expect(screen.queryByText('據點欄在右側，可左右滑動查看 →')).not.toBeInTheDocument();

    await user.click(screen.getByTestId('inventory-log-show-more-items'));
    expect(await screen.findByText('展示車 MGT-021')).toBeInTheDocument();
    expect(screen.getAllByTestId('inventory-log-item-summary')).toHaveLength(40);
    expect(screen.queryByTestId('inventory-log-show-more-items')).not.toBeInTheDocument();

    await user.click(within(card).getByText('收合 ▲'));
    expect(screen.queryByTestId('inventory-log-items-scroll')).not.toBeInTheDocument();
    expect(within(card).getByText('展開 ▼')).toBeInTheDocument();
  });

  it('scrolls the log list under a fixed header instead of the page', async () => {
    const { InventoryPage } = await import('./InventoryPage');
    render(
      <main data-autoload-root data-testid="main-scroll">
        <InventoryPage />
      </main>,
    );

    const scroller = await screen.findByTestId('inventory-log-items-scroll');
    const classes = scroller.className.split(/\s+/);
    // 品項表只能橫向捲。垂直交給清單捲動區，避免滾輪停在品項上時清單不動。
    expect(classes).toEqual(expect.arrayContaining(['overflow-x-auto', 'overscroll-x-contain', 'overscroll-y-auto']));
    expect(scroller.className).not.toMatch(
      /(?:^|\s)(?:overflow-auto|overflow-y-auto|overflow-y-scroll|overflow-hidden|overscroll-contain|overscroll-y-contain)(?:\s|$)/,
    );
    expect(scroller.className).not.toMatch(/\bmax-h-/);
    expect(scroller).not.toHaveAttribute('data-autoload-root');

    const page = screen.getByTestId('inventory-logs-view').parentElement;
    expect(page).toHaveClass('flex', 'h-full', 'min-h-0');
    const list = screen.getByTestId('inventory-logs-list');
    expect(list).toHaveClass('overflow-y-auto', 'min-h-0', 'flex-1');
    expect(list).toHaveAttribute('data-autoload-root');
    expect(list).toContainElement(scroller);
    expect(list).not.toContainElement(screen.getByTestId('load-more-footer'));
    expect(list.querySelector('thead th')).toHaveClass('sticky', 'top-0');
  });
});

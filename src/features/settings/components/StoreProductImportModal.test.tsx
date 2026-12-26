import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ISystemService } from '@/services/interfaces/ISystemService';
import type { StoreProductImportRequest } from '@/types/storeProductImport';
import { useUiStore } from '@/store/uiStore';
import { MockSystemService } from '@/services/mock/mockSystemService';
import { setOrders, setProducts, setStoredStores } from '@/services/mock/storageHelper';
import { defaultLocationRows, LOCATIONS_STORAGE_KEY } from '@/services/mock/inventoryCatalog';
import { useSessionStore } from '@/store/sessionStore';
import { fixtureFile } from '../storeProductImport/__fixtures__/fixtureFile';
import { StoreProductImportModal } from './StoreProductImportModal';

const NORMAL = 'e1a10001-0000-4000-8000-000000000001';
const RETURNED = 'e1a10005-0000-4000-8000-000000000005';
const TAINAN = '台南門市';

function setupMock(): ISystemService {
  localStorage.clear();
  localStorage.setItem(LOCATIONS_STORAGE_KEY, JSON.stringify(defaultLocationRows()));
  setStoredStores([
    {
      name: TAINAN,
      inventoryLocationId: NORMAL,
      inventoryLocationName: '門市現貨',
      returnedInventoryLocationId: RETURNED,
      returnedInventoryLocationName: '退貨品',
      preorderInventoryLocationId: NORMAL,
      preorderInventoryLocationName: '門市現貨',
    },
  ]);
  setProducts([
    {
      id: 'prod-e',
      sku: 'OLD-1',
      normalizedSku: 'OLD1',
      barcode: '1',
      brand: 'Mini GT',
      name: '既有',
      listPrice: 100,
      inventories: [],
      totalInventory: 0,
      loginStoreQuantity: null,
      loginStoreReturnedQuantity: null,
    },
  ]);
  setOrders([]);
  useSessionStore.setState({ storeName: TAINAN, userRole: 'staff', cashierName: '店員乙' });
  const service = new MockSystemService();
  return service;
}

describe('StoreProductImportModal', () => {
  let service: ISystemService;
  let calls: StoreProductImportRequest[];

  beforeEach(() => {
    service = setupMock();
    calls = [];
    const original = service.importStoreProducts.bind(service);
    service.importStoreProducts = vi.fn(async (store: string, request: StoreProductImportRequest) => {
      calls.push(request);
      return original(store, request);
    });
  });

  it('parses, maps categories, previews errors and blocks import', async () => {
    const user = userEvent.setup();
    render(<StoreProductImportModal open storeName={TAINAN} service={service} onClose={() => {}} onImported={() => {}} />);
    expect(screen.getByText('商品建檔檔').querySelector('.text-rose-400')).toHaveTextContent('*');
    expect(screen.getByText('類別對照檔').querySelector('.text-rose-400')).toBeNull();
    expect(screen.queryByText(/（必填）|（選填）/)).toBeNull();
    await user.upload(screen.getByTestId('import-category-file'), fixtureFile('類別.xlsx'));
    await user.upload(screen.getByTestId('import-product-file'), fixtureFile('商品資料-台南-sample.xlsx'));

    expect(await screen.findByTestId('import-file-summary')).toHaveTextContent('6 列商品，略過 12 列沒填商品編號的範本列');
    const mapping = screen.getByTestId('import-category-table');
    expect(within(mapping).getByLabelText('類別 3 的品牌')).toHaveValue('MGT OM');
    expect(within(mapping).getByLabelText('類別 5 的品牌')).toHaveValue('');

    await waitFor(() => expect(screen.getByTestId('import-preview-table')).toHaveTextContent('查無商品資料'));
    expect(screen.getByTestId('import-preview-table')).toHaveTextContent('公式但沒有計算結果');
    expect(screen.getByText(/類別 5 還沒有對應品牌/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '確認匯入' })).toBeDisabled();
    // Mini GT 既有品牌會被建議給 MINI GT BL（互相包含）。
    expect(within(mapping).getByRole('button', { name: '改用「Mini GT」' })).toBeInTheDocument();

    await user.type(within(mapping).getByLabelText('類別 5 的品牌'), 'MINI GT');
    await waitFor(() => expect(screen.getByText(/還有 2 列錯誤/)).toBeInTheDocument());
    expect(screen.getByRole('button', { name: '確認匯入' })).toBeDisabled();
    expect(calls.every((c) => c.dryRun)).toBe(true);
  });

  it('imports a clean file and links to the import log', async () => {
    const user = userEvent.setup();
    const onImported = vi.fn();
    const onClose = vi.fn();
    render(<StoreProductImportModal open storeName={TAINAN} service={service} onClose={onClose} onImported={onImported} />);
    await user.upload(screen.getByTestId('import-category-file'), fixtureFile('類別.xlsx'));
    await user.upload(screen.getByTestId('import-product-file'), fixtureFile('商品資料-台南-fixed.xlsx'));
    await waitFor(() => expect(screen.getByRole('button', { name: '確認匯入' })).toBeEnabled());
    expect(screen.getByTestId('import-summary')).toHaveTextContent('新建 4');
    expect(screen.getByTestId('import-file-summary')).toHaveTextContent('匯入後這間門市會改為「只販售清單商品」');

    await user.click(screen.getByRole('button', { name: '確認匯入' }));
    const result = await screen.findByTestId('import-result');
    expect(result).toHaveTextContent('已匯入到「台南門市」');
    expect(onImported).toHaveBeenCalledTimes(1);
    const committed = calls[calls.length - 1];
    expect(committed.dryRun).toBe(false);
    expect(committed.rows.map((r) => r.brand)).toEqual(['MGT OM', 'MINI GT BL', 'Kaido', 'MINI GT']);

    await user.click(within(result).getByRole('button', { name: /查看庫存異動紀錄/ }));
    expect(useUiStore.getState().inventorySubTab).toBe('logs');
    expect(useUiStore.getState().inventoryLogSearch).toMatchObject({
      category: 'import',
      storeName: TAINAN,
      mode: 'text',
    });
    expect(onClose).toHaveBeenCalled();
  });

  it('allows empty brand mapping when all rows are existing products', async () => {
    const user = userEvent.setup();
    const onImported = vi.fn();
    // 將檔案內全部 4 個貨號都預先建成既有商品，且不提供類別對照檔（全部類別品牌留空）
    setProducts([
      'MGT00858-R',
      'MGT00800-L',
      'KHMG001',
      'MGT00901-L',
    ].map((sku, idx) => ({
      id: `prod-exist-${idx}`,
      sku,
      normalizedSku: sku.replace(/[^A-Z0-9]/gi, ''),
      barcode: `BAR-${idx}`,
      brand: 'Mini GT',
      name: `既有 ${sku}`,
      listPrice: 500,
      inventories: [],
      totalInventory: 0,
      loginStoreQuantity: null,
      loginStoreReturnedQuantity: null,
    })));

    render(<StoreProductImportModal open storeName={TAINAN} service={service} onClose={() => {}} onImported={onImported} />);
    await user.upload(screen.getByTestId('import-product-file'), fixtureFile('商品資料-台南-fixed.xlsx'));

    await waitFor(() => expect(screen.getByTestId('import-summary')).toHaveTextContent('既有 4'));
    expect(screen.getByTestId('import-summary')).toHaveTextContent('新建 0');
    expect(screen.getByTestId('import-summary')).toHaveTextContent('錯誤 0');
    expect(screen.queryByText(/還沒有對應品牌/)).toBeNull();

    const commitBtn = screen.getByRole('button', { name: '確認匯入' });
    expect(commitBtn).toBeEnabled();

    await user.click(commitBtn);
    expect(await screen.findByTestId('import-result')).toHaveTextContent('已匯入到「台南門市」');
    expect(onImported).toHaveBeenCalledTimes(1);
  });
});

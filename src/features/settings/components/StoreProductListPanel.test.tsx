import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ISystemService } from '@/services/interfaces/ISystemService';
import type { StoreDto, StoreProductBatchRequest, StoreProductItem, StoreProductQuery } from '@/types/system';
import { hasUnsavedChanges, setUnsavedChanges } from '@/utils/unsavedChanges';
import { StoreProductListPanel } from './StoreProductListPanel';

function store(name: string, productScope: 'all' | 'list'): StoreDto {
  return {
    name,
    productScope,
    inventoryLocationId: 'loc',
    inventoryLocationName: '門市現貨',
    returnedInventoryLocationId: 'ret',
    returnedInventoryLocationName: '退貨品',
    preorderInventoryLocationId: 'pre',
    preorderInventoryLocationName: '預購保留',
  };
}

function row(sku: string, inList: boolean): StoreProductItem {
  return { productId: `prod-${sku}`, sku, barcode: sku, brand: 'B', name: `QA-${sku}`, listPrice: 100, inList };
}

function serviceFor(options: { failSave?: boolean } = {}) {
  const queries: StoreProductQuery[] = [];
  const listed = new Set(['prod-A']);
  const saves: StoreProductBatchRequest[] = [];
  const service = {
    getStores: vi.fn(),
    createStore: vi.fn(),
    rebindStore: vi.fn(),
    deleteStore: vi.fn(),
    listAccounts: vi.fn(),
    createAccount: vi.fn(),
    updateAccount: vi.fn(),
    deleteAccount: vi.fn(),
    listStoreChoices: vi.fn(async () => [store('奇可門市', 'all'), store('台南快閃店', 'list')]),
    setStoreProductScope: vi.fn(async (name: string, scope: 'all' | 'list') => store(name, scope)),
    listStoreProducts: vi.fn(async (storeName: string, query: StoreProductQuery) => {
      queries.push(query);
      const all = ['A', 'B', 'C'].map((sku) => row(sku, listed.has(`prod-${sku}`)));
      const keyword = (query.keyword ?? '').toUpperCase();
      const items = all
        .filter((item) => !keyword || item.sku.includes(keyword))
        .filter((item) => query.inList === undefined || item.inList === query.inList);
      const start = (query.page - 1) * query.pageSize;
      return {
        storeName,
        productScope: storeName === '台南快閃店' ? ('list' as const) : ('all' as const),
        listedTotal: listed.size,
        items: items.slice(start, start + query.pageSize),
        page: query.page,
        pageSize: query.pageSize,
        total: items.length,
      };
    }),
    saveStoreProducts: vi.fn(async (storeName: string, request: StoreProductBatchRequest) => {
      saves.push(request);
      if (options.failSave) throw new Error('網路錯誤');
      request.add.forEach((id) => listed.add(id));
      request.remove.forEach((id) => listed.delete(id));
      return {
        storeName,
        productScope: 'list' as const,
        changed: request.add.length + request.remove.length,
        added: request.add.length,
        removed: request.remove.length,
        listedTotal: listed.size,
      };
    }),
    copyStoreProducts: vi.fn(async (storeName: string) => ({
      storeName,
      productScope: 'list' as const,
      changed: 2,
      listedTotal: 3,
    })),
  };
  return { service: service as unknown as ISystemService, mocks: service, queries, saves };
}

afterEach(() => setUnsavedChanges(null));

describe('StoreProductListPanel', () => {
  it('stages ticks across search, filter and paging, then saves once', async () => {
    const user = userEvent.setup();
    const { service, mocks, queries, saves } = serviceFor();
    render(<StoreProductListPanel currentStoreName="台南快閃店" service={service} pageSize={2} />);

    await waitFor(() => expect(screen.getByText('QA-A')).toBeInTheDocument());
    expect(screen.getByTestId('store-product-scope')).toHaveTextContent('只販售清單商品');
    // 一般店員也看得到切換販售範圍。
    expect(screen.getByRole('button', { name: '改為販售全部商品' })).toBeInTheDocument();
    const save = screen.getByRole('button', { name: '存檔' });
    expect(save).toBeDisabled();

    await user.click(screen.getByLabelText('B 加入清單'));
    await user.click(screen.getByLabelText('A 移出清單'));
    expect(mocks.saveStoreProducts).not.toHaveBeenCalled();
    expect(screen.getByTestId('store-product-save-bar')).toHaveTextContent('未存檔變更 2 項');
    expect(save).toBeEnabled();
    expect(hasUnsavedChanges()).toBe(true);

    // 換頁：C 在第 2 頁。勾選後回第 1 頁，之前的勾選還在。
    await user.click(screen.getByRole('button', { name: '下一頁' }));
    await waitFor(() => expect(screen.getByText('QA-C')).toBeInTheDocument());
    await user.click(screen.getByLabelText('C 加入清單'));
    await user.click(screen.getByRole('button', { name: '上一頁' }));
    await waitFor(() => expect(screen.getByLabelText('B 移出清單')).toBeChecked());
    expect(screen.getByLabelText('A 加入清單')).not.toBeChecked();

    // 搜尋、篩選後勾選仍保留，且交給後端分頁。
    await user.click(screen.getByRole('button', { name: '文字搜尋' }));
    await user.type(screen.getByLabelText('搜尋商品'), 'b');
    await waitFor(() => expect(queries.some((query) => query.keyword === 'b')).toBe(true));
    await waitFor(() => expect(screen.getByLabelText('B 移出清單')).toBeChecked());
    await user.click(screen.getByTestId('cancel-text-search'));
    await user.selectOptions(screen.getByLabelText('清單篩選'), 'in');
    await waitFor(() => expect(queries.at(-1)).toMatchObject({ inList: true, page: 1 }));
    expect(screen.getByTestId('store-product-save-bar')).toHaveTextContent('未存檔變更 3 項');

    // 勾回原狀就不算變更。
    await user.selectOptions(screen.getByLabelText('清單篩選'), 'all');
    await waitFor(() => expect(screen.getByLabelText('A 加入清單')).toBeInTheDocument());
    await user.click(screen.getByLabelText('A 加入清單'));
    expect(screen.getByTestId('store-product-save-bar')).toHaveTextContent('未存檔變更 2 項');

    await user.click(save);
    await waitFor(() => expect(mocks.saveStoreProducts).toHaveBeenCalledTimes(1));
    expect(saves[0].add.sort()).toEqual(['prod-B', 'prod-C']);
    expect(saves[0].remove).toEqual([]);
    await waitFor(() => expect(screen.getByTestId('store-product-save-bar')).toHaveTextContent('沒有未存檔的變更'));
    expect(hasUnsavedChanges()).toBe(false);
    expect(screen.getByRole('button', { name: '存檔' })).toBeDisabled();
  });

  it('keeps the ticks when saving fails', async () => {
    const user = userEvent.setup();
    const { service } = serviceFor({ failSave: true });
    render(<StoreProductListPanel currentStoreName="台南快閃店" service={service} />);
    await waitFor(() => expect(screen.getByText('QA-B')).toBeInTheDocument());
    await user.click(screen.getByLabelText('B 加入清單'));
    await user.click(screen.getByRole('button', { name: '存檔' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('網路錯誤');
    expect(screen.getByLabelText('B 移出清單')).toBeChecked();
    expect(screen.getByTestId('store-product-save-bar')).toHaveTextContent('未存檔變更 1 項');
  });

  it('asks before switching store with unsaved ticks', async () => {
    const user = userEvent.setup();
    const { service, mocks } = serviceFor();
    render(<StoreProductListPanel currentStoreName="台南快閃店" service={service} />);
    await waitFor(() => expect(screen.getByText('QA-B')).toBeInTheDocument());
    await user.click(screen.getByLabelText('B 加入清單'));
    // 有未存檔的勾選時不能複製。
    expect(screen.getByRole('button', { name: '複製' })).toBeDisabled();

    await user.selectOptions(screen.getByLabelText('選擇門市'), '奇可門市');
    let dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: '留在這裡' }));
    expect(screen.getByLabelText('選擇門市')).toHaveValue('台南快閃店');
    expect(screen.getByLabelText('B 移出清單')).toBeChecked();

    await user.selectOptions(screen.getByLabelText('選擇門市'), '奇可門市');
    dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: '放棄變更並切換' }));
    await waitFor(() => expect(screen.getByLabelText('選擇門市')).toHaveValue('奇可門市'));
    await waitFor(() =>
      expect(mocks.listStoreProducts).toHaveBeenLastCalledWith('奇可門市', expect.objectContaining({ page: 1 }))
    );
    // 切到販售全部商品的門市後，未存檔勾選已放棄，編輯區與工具卡收起，不會留下看不見的 dirty。
    expect(await screen.findByTestId('store-product-sell-all-note')).toBeInTheDocument();
    expect(screen.queryByTestId('store-product-save-bar')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('搜尋商品')).not.toBeInTheDocument();
    expect(screen.queryByTestId('store-product-tools')).not.toBeInTheDocument();
    await waitFor(() => expect(hasUnsavedChanges()).toBe(false));
    expect(mocks.saveStoreProducts).not.toHaveBeenCalled();
  });

  it('copies another store list after confirming', async () => {
    const user = userEvent.setup();
    const { service, mocks } = serviceFor();
    render(<StoreProductListPanel currentStoreName="台南快閃店" service={service} />);
    await waitFor(() => expect(screen.getByText('QA-A')).toBeInTheDocument());

    await user.selectOptions(screen.getByLabelText('複製來源門市'), '奇可門市');
    await user.click(screen.getByLabelText(/取代/));
    await user.click(screen.getByRole('button', { name: '複製' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: '確定複製' }));
    await waitFor(() =>
      expect(mocks.copyStoreProducts).toHaveBeenCalledWith('台南快閃店', { sourceStoreName: '奇可門市', replace: true })
    );
  });

  it('any user switches the store scope', async () => {
    const user = userEvent.setup();
    const { service, mocks } = serviceFor();
    render(<StoreProductListPanel currentStoreName="奇可門市" service={service} />);
    await waitFor(() => expect(screen.getByTestId('store-product-scope')).toHaveTextContent('販售全部商品'));
    await user.click(screen.getByRole('button', { name: '改為只販售清單商品' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: '確定切換' }));
    await waitFor(() => expect(mocks.setStoreProductScope).toHaveBeenCalledWith('奇可門市', 'list'));
    await waitFor(() => expect(screen.getByTestId('store-product-scope')).toHaveTextContent('只販售清單商品'));
    expect(screen.getByLabelText('搜尋商品')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '文字搜尋' })).toBeInTheDocument();
    expect(screen.getByTestId('store-product-save-bar')).toBeInTheDocument();
    expect(screen.queryByTestId('store-product-sell-all-note')).not.toBeInTheDocument();
  });

  it('hides search, save bar and the product list in sell-all mode', async () => {
    const { service } = serviceFor();
    render(<StoreProductListPanel currentStoreName="奇可門市" service={service} />);

    const note = await screen.findByTestId('store-product-sell-all-note');
    expect(note).toHaveClass('min-h-64', 'py-12');
    expect(within(note).getByText('這間門市販售全部商品')).toHaveClass('text-lg', 'font-semibold');
    expect(within(note).getByText('不套用清單。改為「只販售清單商品」後即可編輯清單。')).toHaveClass('text-sm');
    expect(screen.queryByText(/清單可以先編輯好/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText('搜尋商品')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '文字搜尋' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('清單篩選')).not.toBeInTheDocument();
    expect(screen.queryByTestId('store-product-save-bar')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '存檔' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '放棄變更' })).not.toBeInTheDocument();
    expect(screen.queryByText('QA-A')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '上一頁' })).not.toBeInTheDocument();
    expect(screen.getByTestId('store-product-scope')).toHaveTextContent('販售全部商品');
    expect(screen.getByRole('button', { name: '改為只販售清單商品' })).toBeInTheDocument();
    expect(screen.getByText('1', { selector: 'strong' }).closest('span')).toHaveTextContent(/清單內\s*1\s*項/);
    expect(hasUnsavedChanges()).toBe(false);
    expect(screen.queryByTestId('store-product-tools')).not.toBeInTheDocument();
    expect(screen.queryByText(/從其他門市複製清單/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '複製' })).not.toBeInTheDocument();
    expect(screen.queryByText('從 Excel 匯入（開新門市）')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '從 Excel 匯入' })).not.toBeInTheDocument();
    expect(screen.queryByTestId('export-store-products')).not.toBeInTheDocument();
  });

  it('shows search, save bar and the product list in list-only mode', async () => {
    const { service } = serviceFor();
    render(<StoreProductListPanel currentStoreName="台南快閃店" service={service} />);

    expect(await screen.findByText('QA-A')).toBeInTheDocument();
    expect(screen.getByLabelText('搜尋商品')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '文字搜尋' })).toBeInTheDocument();
    expect(screen.getByLabelText('清單篩選')).toHaveValue('all');
    expect(screen.getByTestId('store-product-save-bar')).toHaveTextContent('沒有未存檔的變更');
    expect(screen.getByRole('button', { name: '存檔' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '放棄變更' })).toBeDisabled();
    expect(screen.queryByTestId('store-product-sell-all-note')).not.toBeInTheDocument();
    expect(screen.queryByText(/清單可以先編輯好/)).not.toBeInTheDocument();
    expect(screen.getByTestId('store-product-scope')).toHaveTextContent('只販售清單商品');

    const tools = screen.getByTestId('store-product-tools');
    expect(tools).toHaveClass('grid', 'grid-cols-1', 'md:grid-cols-2');
    expect(within(tools).getByText(/從其他門市複製清單/)).toBeInTheDocument();
    expect(within(tools).getByLabelText('複製來源門市')).toBeInTheDocument();
    expect(within(tools).getByRole('button', { name: '複製' })).toBeInTheDocument();
    expect(within(tools).getByText('從 Excel 匯入（開新門市）')).toBeInTheDocument();
    expect(within(tools).getByRole('button', { name: '從 Excel 匯入' })).toBeInTheDocument();
    expect(within(tools).getByTestId('export-store-products')).toBeInTheDocument();
  });

  it('keeps unsaved ticks visible after switching to sell-all, then hides the editor once discarded', async () => {
    const user = userEvent.setup();
    const { service, mocks } = serviceFor();
    render(<StoreProductListPanel currentStoreName="台南快閃店" service={service} />);
    await screen.findByText('QA-B');
    await user.click(screen.getByLabelText('B 加入清單'));
    expect(hasUnsavedChanges()).toBe(true);

    await user.click(screen.getByRole('button', { name: '改為販售全部商品' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: '確定切換' }));
    await waitFor(() => expect(mocks.setStoreProductScope).toHaveBeenCalledWith('台南快閃店', 'all'));
    await waitFor(() => expect(screen.getByTestId('store-product-scope')).toHaveTextContent('販售全部商品'));

    expect(screen.getByTestId('store-product-save-bar')).toHaveTextContent('未存檔變更 1 項');
    expect(screen.getByLabelText('B 移出清單')).toBeChecked();
    expect(screen.getByLabelText('搜尋商品')).toBeInTheDocument();
    expect(screen.queryByTestId('store-product-sell-all-note')).not.toBeInTheDocument();
    expect(screen.queryByTestId('store-product-tools')).not.toBeInTheDocument();
    expect(hasUnsavedChanges()).toBe(true);

    await user.click(screen.getByRole('button', { name: '放棄變更' }));
    expect(await screen.findByTestId('store-product-sell-all-note')).toBeInTheDocument();
    expect(screen.queryByTestId('store-product-save-bar')).not.toBeInTheDocument();
    expect(screen.queryByTestId('store-product-tools')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('搜尋商品')).not.toBeInTheDocument();
    expect(screen.queryByText('QA-B')).not.toBeInTheDocument();
    await waitFor(() => expect(hasUnsavedChanges()).toBe(false));
  });

  it('keeps an open import dialog when the store switches to sell-all', async () => {
    const user = userEvent.setup();
    const { service } = serviceFor();
    render(<StoreProductListPanel currentStoreName="台南快閃店" service={service} />);
    await screen.findByText('QA-A');
    await user.click(screen.getByRole('button', { name: '從 Excel 匯入' }));
    expect(await screen.findByRole('dialog', { name: /從 Excel 匯入商品清單/ })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '改為販售全部商品' }));
    const scopeDialog = await screen.findByRole('dialog', { name: '切換販售範圍' });
    await user.click(within(scopeDialog).getByRole('button', { name: '確定切換' }));

    await waitFor(() => expect(screen.getByTestId('store-product-scope')).toHaveTextContent('販售全部商品'));
    expect(screen.getByRole('dialog', { name: /從 Excel 匯入商品清單/ })).toBeInTheDocument();
    expect(screen.queryByTestId('store-product-tools')).not.toBeInTheDocument();
  });
});

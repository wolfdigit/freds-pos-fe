import { useCallback, useEffect, useMemo, useState } from 'react';
import { useProductList } from './hooks/useProductList';
import { ProductTable } from './components/ProductTable';
import { LoadMoreFooter } from '@/components/common/LoadMoreFooter';
import { supportsAutoLoad } from '@/components/common/AutoLoadSentinel';
import { StockTransferModal } from './components/StockTransferModal';
import { MoveAllStockModal } from './components/MoveAllStockModal';
import { CreateProductModal } from './components/CreateProductModal';
import { RestockModal } from './components/RestockModal';
import { ProductDetailModal } from '@/features/checkout/components/ProductDetailModal';
import { ProductEditModal } from './components/ProductEditModal';
import { InventoryLogsView } from './components/InventoryLogsView';
import type { Product, ProductSearchParams, ProductStatusFilter } from '@/types/product';
import { Button } from '@/components/common/Button';
import { BarcodeTextSearchInput, type DualSearchMode } from '@/components/common/BarcodeTextSearchInput';
import { ExportCsvButton } from '@/components/common/ExportCsvButton';
import { useUiStore } from '@/store/uiStore';
import { useSessionStore } from '@/store/sessionStore';
import { useStoreChoices } from '@/hooks/useStoreChoices';
import { StoreFilterTabs } from '@/components/common/StoreFilterTabs';
import {
  defaultStoreFilter,
  findStore,
  focusStoreName,
  sameStoreFilter,
  storeFilterButtons,
  storeFilterScope,
  storeFilterTabGroups,
  type InventoryStoreFilter,
} from './storeFilter';

export type StockFilterType =
  | 'ALL'
  | 'STORE_LOW'
  | 'STORE_OUT'
  | 'TOTAL_LOW'
  | 'TOTAL_OUT'
  | 'STORE_HAS_STOCK'
  | 'HAS_STOCK';

const STOCK_FILTER_OPTIONS: { value: StockFilterType; label: string }[] = [
  { value: 'ALL', label: '全部庫存狀況' },
  { value: 'STORE_LOW', label: '⚠️ 門市低庫存 (≤ 2)' },
  { value: 'STORE_OUT', label: '🚫 門市缺貨 (= 0)' },
  { value: 'STORE_HAS_STOCK', label: '門市有現貨 (> 0)' },
  { value: 'TOTAL_LOW', label: '⚠️ 全據點低庫存 (≤ 2)' },
  { value: 'TOTAL_OUT', label: '🚫 全據點缺貨 (= 0)' },
  { value: 'HAS_STOCK', label: '任一據點有現貨 (> 0)' },
];

/** 庫存狀況篩選對應的後端參數（上下限含等號，沒有庫存列算 0）。 */
const STATUS_FILTER_OPTIONS: { value: ProductStatusFilter; label: string }[] = [
  { value: 'active', label: '上架中' },
  { value: 'deleted', label: '已下架' },
  { value: 'all', label: '全部' },
];

export function stockFilterParams(filter: StockFilterType): ProductSearchParams {
  switch (filter) {
    case 'STORE_LOW':
      return { loginStoreQuantityMax: 2 };
    case 'STORE_OUT':
      return { loginStoreQuantityMin: 0, loginStoreQuantityMax: 0 };
    case 'TOTAL_LOW':
      return { totalInventoryMax: 2 };
    case 'TOTAL_OUT':
      return { totalInventoryMin: 0, totalInventoryMax: 0 };
    case 'STORE_HAS_STOCK':
      return { loginStoreQuantityMin: 1 };
    case 'HAS_STOCK':
      return { inInventoryOnly: true };
    default:
      return {};
  }
}

export function InventoryPage() {
  const [stockFilter, setStockFilter] = useState<StockFilterType>('ALL');
  const [statusFilter, setStatusFilter] = useState<ProductStatusFilter>('active');

  // 庫存狀況篩選交給後端（以已儲存的數量判斷）並分頁。
  const stockFilters = useMemo(
    () => ({
      ...stockFilterParams(stockFilter),
      ...(statusFilter === 'active' ? {} : { status: statusFilter }),
    }),
    [stockFilter, statusFilter]
  );
  // 表頭門市按鈕：全部商品，再加上全商品門市與限定商品門市。所選門市決定商品清單、地點欄位順序、
  // 可售／退貨欄位、未販售標示與門市低庫存篩選；全部商品時這些都看登入門市。所有店員都可以切換。
  const loginStoreName = useSessionStore((state) => state.storeName).trim();
  const { stores } = useStoreChoices();
  const [storeFilter, setStoreFilter] = useState<InventoryStoreFilter>(() => defaultStoreFilter(loginStoreName));
  useEffect(() => {
    setStoreFilter(defaultStoreFilter(loginStoreName));
  }, [loginStoreName]);
  const storeButtons = useMemo(() => storeFilterButtons(stores, loginStoreName), [stores, loginStoreName]);
  const storeTabLayout = useMemo(() => storeFilterTabGroups(storeButtons, stores), [storeButtons, stores]);
  const productScope = useMemo(() => storeFilterScope(storeFilter, loginStoreName), [storeFilter, loginStoreName]);
  const focusStore = focusStoreName(storeFilter, loginStoreName);
  const otherStoreSelected = storeFilter.kind === 'store' && storeFilter.storeName !== loginStoreName;
  const storeLabel = otherStoreSelected && focusStore ? `「${focusStore}」` : '本門市';
  // 進貨預設進到所選門市（全部商品時是登入門市）的可售地點。
  const restockStore = findStore(stores, focusStore);
  const inventorySubTab = useUiStore((s) => s.inventorySubTab);
  const setInventorySubTab = useUiStore((s) => s.setInventorySubTab);
  const navigateToProductLogs = useUiStore((s) => s.navigateToProductLogs);
  const {
    keyword,
    setKeyword,
    searchMode,
    setSearchMode,
    appliedFilters,
    products,
    total,
    hasMore,
    isLoading,
    isLoadingMore,
    loadMoreError,
    loadMore,
    reload,
    pinProduct,
  } = useProductList({
    stockFilters,
    enabled: inventorySubTab === 'products',
    scope: productScope,
  });

  const [transferTarget, setTransferTarget] = useState<Product | null>(null);
  const [selectedDetailProduct, setSelectedDetailProduct] = useState<Product | null>(null);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);

  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [createPrefill, setCreatePrefill] = useState('');
  const [createPrefillMode, setCreatePrefillMode] = useState<DualSearchMode | null>(null);
  const pendingCreate = useUiStore((s) => s.isProductCreateModalOpen);
  const pendingKeyword = useUiStore((s) => s.productCreateKeyword);
  const pendingMode = useUiStore((s) => s.productCreateMode);
  const closeProductCreateModal = useUiStore((s) => s.closeProductCreateModal);
  // 異動紀錄的搜尋關鍵字與模式留在這一層：子分頁卸載後再進來，兩者一起還原。
  // 若是帶著預填跳進來（例如匯入單），第一幀就用那個模式，不要先畫成條碼再改。
  const [logKeyword, setLogKeyword] = useState(
    () => useUiStore.getState().inventoryLogSearch?.keyword ?? ''
  );
  const [logSearchMode, setLogSearchMode] = useState<DualSearchMode>(
    () => useUiStore.getState().inventoryLogSearch?.mode ?? 'barcode'
  );

  useEffect(() => {
    if (!pendingCreate) return;
    setCreatePrefill(pendingKeyword);
    setCreatePrefillMode(pendingMode);
    setIsCreateModalOpen(true);
    closeProductCreateModal();
  }, [pendingCreate, pendingKeyword, pendingMode, closeProductCreateModal]);
  const [isRestockModalOpen, setIsRestockModalOpen] = useState(false);
  const [isMoveAllModalOpen, setIsMoveAllModalOpen] = useState(false);

  const handleRestockSuccess = () => {
    reload();
  };

  const handleEditProductFromDetail = (product: Product) => {
    setSelectedDetailProduct(null);
    setEditingProduct(product);
  };

  const handleCreateProductSuccess = (createdProduct: Product) => {
    // 分頁時新商品不一定在已載入的頁面裡，先固定顯示在最前面（只看已下架時，新商品不屬於這份清單）。
    if (statusFilter !== 'deleted') pinProduct(createdProduct);
    reload();
  };

  const handleStockSaved = () => {
    // 單筆存檔後重新查詢：數量改了的商品可能不再符合目前的庫存狀況篩選。
    reload();
  };

  // 捲到表格底部自動載入下一頁：載入中、已全部載入或上次失敗（等使用者按重試）時不再觸發。
  const handleReachEnd = useCallback(() => {
    if (!hasMore || isLoading || isLoadingMore || loadMoreError) return;
    void loadMore();
  }, [hasMore, isLoading, isLoadingMore, loadMoreError, loadMore]);
  const autoLoad = supportsAutoLoad();

  return (
    // 商品清單：頁面固定在視窗高度，只有表格自己捲動（單一垂直捲軸，表頭與操作欄維持固定）。
    <div className="flex h-full min-h-0 flex-col gap-3 text-base">
      {/* 標題與子頁開關同一列。樣式比照日報表／月報表標題旁的開關（PR #85，尚未合併，先複製 class，之後可抽成共用元件）。 */}
      <div className="flex shrink-0 flex-wrap items-center gap-2 self-start">
        <h1 className="text-lg font-bold tracking-tight text-zinc-100 flex items-center gap-2">
          {inventorySubTab === 'logs' ? '庫存異動紀錄' : '商品庫存管理'}
        </h1>
        <div
          className="flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-950 p-0.5"
          data-testid="inventory-subtabs"
        >
          <button
            type="button"
            onClick={() => setInventorySubTab('products')}
            className={`rounded-md px-2 py-0.5 text-xs font-medium transition-colors ${
              inventorySubTab === 'products' ? 'bg-cyan-500 text-zinc-950 font-bold' : 'text-zinc-300 hover:text-zinc-100'
            }`}
          >
            商品庫存管理
          </button>
          <button
            type="button"
            onClick={() => setInventorySubTab('logs')}
            className={`rounded-md px-2 py-0.5 text-xs font-medium transition-colors ${
              inventorySubTab === 'logs' ? 'bg-cyan-500 text-zinc-950 font-bold' : 'text-zinc-300 hover:text-zinc-100'
            }`}
          >
            庫存異動紀錄
          </button>
        </div>
      </div>

      {inventorySubTab === 'logs' ? (
        <InventoryLogsView
          enabled={inventorySubTab === 'logs'}
          persistedSearch={{
            keyword: logKeyword,
            mode: logSearchMode,
            setKeyword: setLogKeyword,
            setMode: setLogSearchMode,
          }}
        />
      ) : (
        <>
          {/* 頂部搜尋列、庫存條件過濾選單與功能操作列 */}
          <div className="flex flex-wrap items-center justify-between gap-2 min-[900px]:gap-x-6">
            <div className="flex flex-1 min-w-0 flex-wrap items-center gap-2">
              {/* 1. 條碼 / 文字搜尋切換框 */}
              <div className="relative flex-1 min-w-[180px]">
                <BarcodeTextSearchInput
                  mode={searchMode}
                  onModeChange={setSearchMode}
                  value={keyword}
                  onChange={setKeyword}
                  barcodePlaceholder="掃描或輸入條碼..."
                  textPlaceholder="搜尋貨號 / 車型品名 / 廠牌..."
                  inputClassName="rounded-xl py-2 text-sm"
                />
              </div>

              {/* 2. 庫存狀況進階條件過濾器 */}
              <div className="w-40 shrink-0">
                <select
                  aria-label="庫存狀況"
                  value={stockFilter}
                  onChange={(e) => setStockFilter(e.target.value as StockFilterType)}
                  className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-2.5 py-2 text-sm font-semibold text-cyan-300 focus:border-cyan-400 focus:outline-none"
                >
                  {STOCK_FILTER_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              {/* 3. 上架狀態：上架中、已下架、全部 */}
              <div className="shrink-0">
                <select
                  aria-label="上架狀態"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as ProductStatusFilter)}
                  className="rounded-xl border border-zinc-700 bg-zinc-900 px-2.5 py-2 text-sm font-semibold text-cyan-300 focus:border-cyan-400 focus:outline-none"
                >
                  {STATUS_FILTER_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* 右側功能按鈕：寬螢幕單排 4 顆，較窄時優先折成 2+2 再縮窄左側 */}
            <div className="grid shrink-0 grid-cols-2 gap-2 min-[900px]:flex min-[900px]:items-center">
              <ExportCsvButton
                path="/products/export"
                params={appliedFilters}
                fallbackFilename="products.csv"
                label="匯出"
                testId="export-products"
                size="sm"
                className="justify-center whitespace-nowrap px-3 py-2 text-sm"
              />

              <Button
                variant="secondary"
                size="sm"
                onClick={() => setIsMoveAllModalOpen(true)}
                className="flex items-center justify-center gap-1.5 whitespace-nowrap px-3 py-2 text-sm font-semibold border-amber-500/40 text-amber-300 hover:bg-amber-950/40"
              >
                全商品轉移
              </Button>

              <Button
                variant="secondary"
                size="sm"
                onClick={() => setIsRestockModalOpen(true)}
                className="flex items-center justify-center gap-1.5 whitespace-nowrap px-3 py-2 text-sm font-semibold border-emerald-500/40 text-emerald-300 hover:bg-emerald-950/40"
              >
                條碼進貨
              </Button>

              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setCreatePrefill('');
                  setCreatePrefillMode(null);
                  setIsCreateModalOpen(true);
                }}
                className="flex items-center justify-center gap-1.5 whitespace-nowrap px-3 py-2 text-sm font-semibold border-cyan-500/40 text-cyan-300 hover:bg-cyan-950/40"
              >
                新增商品
              </Button>
            </div>
          </div>

          {/* 門市篩選：全部商品，以及依販售範圍分成的兩組門市 */}
          <StoreFilterTabs
            testId="inventory-store-tabs"
            compact
            tabs={storeTabLayout.loose}
            groups={storeTabLayout.groups}
            activeKey={storeButtons.find((button) => sameStoreFilter(button.filter, storeFilter))?.key ?? ''}
            onSelect={(key) => {
              const button = storeButtons.find((row) => row.key === key);
              if (button) setStoreFilter(button.filter);
            }}
          />

          {/* 庫存列表表格（各地點數量唯讀；點列開啟商品詳情後再改庫存）。剩餘高度給表格，短視窗時由表格捲動。 */}
          <div className="flex min-h-0 flex-1 flex-col">
            <ProductTable
              products={products}
              isLoading={isLoading}
              onTransfer={setTransferTarget}
              onSelectProduct={setSelectedDetailProduct}
              focusStoreName={focusStore}
              storeLabel={storeLabel}
              onReachEnd={autoLoad ? handleReachEnd : undefined}
            />
          </div>
          {!isLoading && (
            <LoadMoreFooter
              shown={products.length}
              total={Math.max(total, products.length)}
              hasMore={hasMore}
              isLoadingMore={isLoadingMore}
              onLoadMore={() => void loadMore()}
              autoLoad={autoLoad}
              sentinel={false}
              loadMoreFailed={Boolean(loadMoreError)}
              compact
            />
          )}

          {/* 跨據點單項調撥彈窗 (套用至編輯列表) */}
          <StockTransferModal
            product={transferTarget}
            onClose={() => setTransferTarget(null)}
            onTransferred={() => {
              setTransferTarget(null);
              reload();
            }}
          />

          {/* 全商品轉移彈窗 */}
          <MoveAllStockModal
            open={isMoveAllModalOpen}
            onClose={() => setIsMoveAllModalOpen(false)}
            onMoved={() => {
              setIsMoveAllModalOpen(false);
              reload();
            }}
          />

          {/* 新增商品建檔彈窗 */}
          <CreateProductModal
            open={isCreateModalOpen}
            initialKeyword={createPrefill}
            initialMode={createPrefillMode ?? undefined}
            onClose={() => setIsCreateModalOpen(false)}
            onSuccess={handleCreateProductSuccess}
          />

          {/* 快速條碼進貨彈窗 */}
          <RestockModal
            open={isRestockModalOpen}
            scope={productScope}
            targetStoreName={storeFilter.kind === 'store' ? storeFilter.storeName : loginStoreName || null}
            defaultLocationId={restockStore?.inventoryLocationId ?? null}
            loginStoreName={loginStoreName}
            onClose={() => setIsRestockModalOpen(false)}
            onSuccess={handleRestockSuccess}
          />

          {/* 商品詳情彈窗：庫存頁可直接改這一筆的各地點數量 */}
          <ProductDetailModal
            open={!!selectedDetailProduct}
            product={selectedDetailProduct}
            onClose={() => setSelectedDetailProduct(null)}
            showAddToCart={false}
            allowStockEdit
            focusStoreName={focusStore}
            onStockSaved={handleStockSaved}
            onTransfer={(product) => {
              setSelectedDetailProduct(null);
              setTransferTarget(product);
            }}
            onEdit={handleEditProductFromDetail}
            showDelistedMarker
            onViewLogs={(p) => navigateToProductLogs({ id: p.id, sku: p.sku, name: p.name })}
          />

          {/* 商品編輯彈窗 */}
          <ProductEditModal
            product={editingProduct}
            onClose={() => setEditingProduct(null)}
            onSuccess={reload}
          />
        </>
      )}
    </div>
  );
}

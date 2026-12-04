import { useCallback, useEffect, useMemo, useState } from 'react';
import { useProductList } from './hooks/useProductList';
import { ProductTable } from './components/ProductTable';
import { LoadMoreFooter } from '@/components/common/LoadMoreFooter';
import { supportsAutoLoad } from '@/components/common/AutoLoadSentinel';
import { StockTransferModal } from './components/StockTransferModal';
import { CreateProductModal } from './components/CreateProductModal';
import { RestockModal } from './components/RestockModal';
import { ProductDetailModal } from '@/features/checkout/components/ProductDetailModal';
import { ProductEditModal } from './components/ProductEditModal';
import { ProductDelistModal, setProductListed } from './components/ProductListingModal';
import { useToastStore } from '@/components/feedback/toastStore';
import { InventoryLogsView } from './components/InventoryLogsView';
import { isDelistedProduct, type Product, type ProductSearchParams, type ProductStatusFilter } from '@/types/product';
import { useLocations } from './hooks/useLocations';
import { Button } from '@/components/common/Button';
import { BarcodeTextSearchInput } from '@/components/common/BarcodeTextSearchInput';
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
  selectedStoreScope,
  storeFilterButtons,
  storeFilterScope,
  type InventoryStoreFilter,
} from './storeFilter';

export type StockFilterType =
  | 'ALL'
  | 'STORE_LOW'
  | 'WAREHOUSE_LOW'
  | 'STORE_OUT'
  | 'TOTAL_OUT'
  | 'HAS_STOCK';

const STOCK_FILTER_OPTIONS: { value: StockFilterType; label: string }[] = [
  { value: 'ALL', label: '全部庫存狀況' },
  { value: 'STORE_LOW', label: '⚠️ 門市現貨低庫存 (≤ 2 台)' },
  { value: 'WAREHOUSE_LOW', label: '⚠️ 後方倉庫低庫存 (≤ 2 台)' },
  { value: 'STORE_OUT', label: '🚫 門市現貨缺貨 (= 0 台)' },
  { value: 'TOTAL_OUT', label: '🚫 全部據點皆無現貨 (= 0 台)' },
  { value: 'HAS_STOCK', label: '任一據點有現貨 (> 0 台)' },
];

/** 庫存狀況篩選對應的後端參數（上下限含等號，沒有庫存列算 0）。 */
const STATUS_FILTER_OPTIONS: { value: ProductStatusFilter; label: string }[] = [
  { value: 'active', label: '上架中' },
  { value: 'deleted', label: '已下架' },
  { value: 'all', label: '全部（含已下架）' },
];

export function stockFilterParams(filter: StockFilterType, warehouseLocationId: string): ProductSearchParams {
  switch (filter) {
    case 'STORE_LOW':
      return { loginStoreQuantityMax: 2 };
    case 'WAREHOUSE_LOW':
      return { locationId: warehouseLocationId, locationQuantityMax: 2 };
    case 'STORE_OUT':
      return { loginStoreQuantityMin: 0, loginStoreQuantityMax: 0 };
    case 'TOTAL_OUT':
      return { totalInventoryMin: 0, totalInventoryMax: 0 };
    case 'HAS_STOCK':
      return { inInventoryOnly: true };
    default:
      return {};
  }
}

export function InventoryPage() {
  const [stockFilter, setStockFilter] = useState<StockFilterType>('ALL');
  const [statusFilter, setStatusFilter] = useState<ProductStatusFilter>('active');
  const { locations, isLoading: locationsLoading } = useLocations();
  const warehouseLocationId = locations.find((location) => location.name === '後方倉庫')?.id ?? '';

  // 庫存狀況篩選交給後端（以已儲存的數量判斷）並分頁。
  const stockFilters = useMemo(
    () => ({
      ...stockFilterParams(stockFilter, warehouseLocationId),
      ...(statusFilter === 'active' ? {} : { status: statusFilter }),
    }),
    [stockFilter, warehouseLocationId, statusFilter]
  );
  // 「後方倉庫低庫存」要等庫存點讀完；沒有後方倉庫時沒有商品符合（跟以前一樣）。
  const filterReady = stockFilter !== 'WAREHOUSE_LOW' || (!locationsLoading && Boolean(warehouseLocationId));
  // 表頭門市按鈕：登入門市、全部商品、其他門市。所選門市決定商品清單、地點欄位順序、
  // 可售／退貨欄位、未販售標示與門市低庫存篩選；全部商品時這些都看登入門市。所有店員都可以切換。
  const loginStoreName = useSessionStore((state) => state.storeName).trim();
  const { stores } = useStoreChoices();
  const [storeFilter, setStoreFilter] = useState<InventoryStoreFilter>(() => defaultStoreFilter(loginStoreName));
  useEffect(() => {
    setStoreFilter(defaultStoreFilter(loginStoreName));
  }, [loginStoreName]);
  const storeButtons = useMemo(() => storeFilterButtons(stores, loginStoreName), [stores, loginStoreName]);
  const productScope = useMemo(() => storeFilterScope(storeFilter, loginStoreName), [storeFilter, loginStoreName]);
  const focusStore = focusStoreName(storeFilter, loginStoreName);
  const selectedScope = selectedStoreScope(storeFilter, stores);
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
    enabled: filterReady && inventorySubTab === 'products',
    scope: productScope,
  });

  const [transferTarget, setTransferTarget] = useState<Product | null>(null);
  const [selectedDetailProduct, setSelectedDetailProduct] = useState<Product | null>(null);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [delistTarget, setDelistTarget] = useState<Product | null>(null);
  const showToast = useToastStore((s) => s.showToast);

  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [createPrefill, setCreatePrefill] = useState('');
  const pendingCreate = useUiStore((s) => s.isProductCreateModalOpen);
  const pendingKeyword = useUiStore((s) => s.productCreateKeyword);
  const closeProductCreateModal = useUiStore((s) => s.closeProductCreateModal);

  useEffect(() => {
    if (!pendingCreate) return;
    setCreatePrefill(pendingKeyword);
    setIsCreateModalOpen(true);
    closeProductCreateModal();
  }, [pendingCreate, pendingKeyword, closeProductCreateModal]);
  const [isRestockModalOpen, setIsRestockModalOpen] = useState(false);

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

  // 已下架的商品直接重新上架；上架中的先跳確認再下架。
  const handleToggleListing = (product: Product) => {
    if (!isDelistedProduct(product)) {
      setDelistTarget(product);
      return;
    }
    void setProductListed(product, true, showToast).then((ok) => {
      if (ok) reload();
    });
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
    <div className={inventorySubTab === 'logs' ? 'space-y-4 text-base' : 'flex h-full min-h-0 flex-col gap-4 text-base'}>
      {/* 頂部子頁籤切換：[商品庫存管理] / [庫存異動紀錄] */}
      <div
        className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 pb-3"
        data-testid="inventory-subtabs"
      >
        <div className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-900/90 p-1">
          <button
            type="button"
            onClick={() => setInventorySubTab('products')}
            className={`min-h-10 rounded-lg px-4 py-2 text-sm font-bold transition-all ${
              inventorySubTab === 'products'
                ? 'bg-cyan-500 text-zinc-950 shadow-sm'
                : 'text-zinc-300 hover:text-zinc-100'
            }`}
          >
            商品庫存管理
          </button>
          <button
            type="button"
            onClick={() => setInventorySubTab('logs')}
            className={`min-h-10 rounded-lg px-4 py-2 text-sm font-bold transition-all ${
              inventorySubTab === 'logs'
                ? 'bg-cyan-500 text-zinc-950 shadow-sm'
                : 'text-zinc-300 hover:text-zinc-100'
            }`}
          >
            庫存異動紀錄
          </button>
        </div>
      </div>

      {inventorySubTab === 'logs' ? (
        <InventoryLogsView enabled={inventorySubTab === 'logs'} />
      ) : (
        <>
      {/* 頂部搜尋列、庫存條件過濾選單與功能操作列 */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-start gap-3 w-full max-w-3xl">
          {/* 1. 條碼 / 文字搜尋切換框 */}
          <div className="relative flex-1 min-w-[260px]">
            <BarcodeTextSearchInput
              value={keyword}
              onChange={setKeyword}
              barcodePlaceholder="掃描或輸入數字條碼..."
              textPlaceholder="搜尋貨號 / 車型品名 / 廠牌..."
              inputClassName="rounded-xl py-2.5 text-base"
            />
          </div>

          {/* 2. 庫存狀況進階條件過濾器 */}
          <div className="w-64">
            <select
              aria-label="庫存狀況"
              value={stockFilter}
              onChange={(e) => setStockFilter(e.target.value as StockFilterType)}
              className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2.5 text-base font-semibold text-cyan-300 focus:border-cyan-400 focus:outline-none"
            >
              {STOCK_FILTER_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {/* 3. 上架狀態：上架中、已下架、全部 */}
          <div className="w-44">
            <select
              aria-label="上架狀態"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as ProductStatusFilter)}
              className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2.5 text-base font-semibold text-cyan-300 focus:border-cyan-400 focus:outline-none"
            >
              {STATUS_FILTER_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* 右側功能按鈕：匯出、快速條碼進貨、建立新商品 */}
        <div className="flex items-center gap-3">
          <ExportCsvButton
            path="/products/export"
            params={appliedFilters}
            fallbackFilename="products.csv"
            testId="export-products"
            size="md"
            className="px-4 py-2.5 text-base"
          />

          <Button
            variant="secondary"
            onClick={() => setIsRestockModalOpen(true)}
            className="flex items-center gap-1.5 px-4 py-2.5 text-base font-semibold border-emerald-500/40 text-emerald-300 hover:bg-emerald-950/40"
          >
            快速條碼進貨
          </Button>

          <Button
            variant="secondary"
            onClick={() => {
              setCreatePrefill('');
              setIsCreateModalOpen(true);
            }}
            className="flex items-center gap-1.5 px-4 py-2.5 text-base font-semibold border-cyan-500/40 text-cyan-300 hover:bg-cyan-950/40"
          >
            建立新商品
          </Button>
        </div>
      </div>

      {/* 門市篩選 (Store Tabs)：登入門市、全部商品、其他門市 */}
      <StoreFilterTabs
        testId="inventory-store-tabs"
        tabs={storeButtons}
        activeKey={storeButtons.find((button) => sameStoreFilter(button.filter, storeFilter))?.key ?? ''}
        onSelect={(key) => {
          const button = storeButtons.find((row) => row.key === key);
          if (button) setStoreFilter(button.filter);
        }}
      />

      <div
        className="flex flex-wrap items-center gap-3 rounded-xl border border-amber-700/50 bg-amber-950/30 px-3 py-2 text-sm text-amber-100"
        role="status"
        data-testid="store-product-scope-hint"
      >
        <span className="font-bold">
          {storeFilter.kind === 'all'
            ? '顯示全部商品（含門市未販售）'
            : selectedScope === 'all'
              ? '此門市販售全部商品'
              : selectedScope === 'list'
                ? `僅顯示「${storeFilter.storeName}」的可售商品`
                : `門市「${storeFilter.storeName}」的商品`}
        </span>
        <span className="text-xs text-amber-200/80">各據點欄位與總庫存仍是全部據點的數量。</span>
      </div>

      {/* 庫存列表表格（各地點數量唯讀；點列開啟商品詳情後再改庫存） */}
      <div className="flex min-h-[280px] flex-1 flex-col">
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

      {/* 新增商品建檔彈窗 */}
      <CreateProductModal
        open={isCreateModalOpen}
        initialKeyword={createPrefill}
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
        onToggleListing={handleToggleListing}
        onViewLogs={(p) => navigateToProductLogs({ id: p.id, sku: p.sku, name: p.name })}
      />

      {/* 下架確認彈窗 */}
      <ProductDelistModal product={delistTarget} onClose={() => setDelistTarget(null)} onSuccess={reload} />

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

import { useState, useRef, useEffect, useMemo } from 'react';
import { Modal } from '@/components/common/Modal';
import { Button } from '@/components/common/Button';
import { Input } from '@/components/common/Input';
import { BarcodeTextSearchInput, type DualSearchMode } from '@/components/common/BarcodeTextSearchInput';
import { Spinner } from '@/components/feedback/Spinner';
import {
  PRODUCT_PAGE_SIZE,
  storeScopeParams,
  type Product,
  type ProductStoreScope,
  type StockLocation,
} from '@/types/product';
import type { InventoryReceipt } from '@/types/inventory';
import { errorMessage } from '@/auth/businessError';
import { productService } from '@/services';
import { useToastStore } from '@/components/feedback/toastStore';
import { useLocations } from '../hooks/useLocations';
import { resolveLocationDisplayName } from '@/utils/locationName';
import { SEARCH_DEBOUNCE_MS } from '@/hooks/useDebouncedValue';
import { useBarcodeSiblings } from '@/hooks/useBarcodeSiblings';
import { LoadMoreFooter } from '@/components/common/LoadMoreFooter';
import { AutoLoadSentinel, supportsAutoLoad } from '@/components/common/AutoLoadSentinel';
import { exactProductMatcher, findExactProduct } from '@/utils/productLookup';

interface RestockModalProps {
  open: boolean;
  onClose: () => void;
  onSuccess: (receipts: InventoryReceipt[]) => void;
  /**
   * 搜尋商品用哪間門市的清單：跟庫存頁所選的門市一樣（storeName），選「全部商品」時 allProducts。
   * 不帶時跟其他畫面一樣看登入門市。
   */
  scope?: ProductStoreScope;
  /** 這次進貨的門市（庫存頁所選門市；全部商品時是登入門市）。跟登入門市不同時顯示提醒。 */
  targetStoreName?: string | null;
  /** 預設進貨地點：進貨門市的可售地點。找不到時用第一個地點。仍可改選。 */
  defaultLocationId?: string | null;
  loginStoreName?: string;
}

function groupKeyOf(product: Product): string {
  return product.barcode ? `barcode-${product.barcode}` : `id-${product.id}`;
}

function mergeById(current: Product[], next: Product[]): Product[] {
  const seen = new Set(current.map((product) => product.id));
  return [...current, ...next.filter((product) => !seen.has(product.id))];
}

interface RestockItem {
  product: Product;
  targetLocation: StockLocation;
  restockQty: number;
}

interface ProductGroup {
  groupKey: string;
  barcode: string;
  brand: string;
  name: string;
  items: Product[];
}

export function RestockModal({
  open,
  onClose,
  onSuccess,
  scope,
  targetStoreName = null,
  defaultLocationId = null,
  loginStoreName = '',
}: RestockModalProps) {
  const scopeKey = JSON.stringify(storeScopeParams(scope));
  const lookupScope = useMemo(() => JSON.parse(scopeKey) as ProductStoreScope, [scopeKey]);
  const otherStoreWarning =
    targetStoreName && targetStoreName !== loginStoreName.trim()
      ? loginStoreName.trim()
        ? `注意：目前進貨門市「${targetStoreName}」不是登入門市「${loginStoreName.trim()}」`
        : `注意：目前進貨門市「${targetStoreName}」不是登入門市（尚未選擇登入門市）`
      : null;
  const showToast = useToastStore((s) => s.showToast);
  const { locations: apiLocations } = useLocations();

  const [barcodeInput, setBarcodeInput] = useState('');
  const [searchMode, setSearchMode] = useState<DualSearchMode>('barcode');
  const [matchedProducts, setMatchedProducts] = useState<Product[]>([]);
  // 搜尋結果分頁：伺服器端搜尋，一次一頁，捲到清單底部自動接下一頁。
  const [matchedTotal, setMatchedTotal] = useState(0);
  const [matchedPage, setMatchedPage] = useState(0);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  // 上一次載入下一頁失敗：停止捲到底自動載入，等使用者按「重試」。
  const [loadMoreFailed, setLoadMoreFailed] = useState(false);
  // matchedProducts 是用哪個關鍵字查出來的；跟目前輸入不同時代表結果是舊的，Enter 不能用。
  const [matchedQuery, setMatchedQuery] = useState<string | null>(null);
  const barcodeInputRef = useRef('');
  const [selectedGroupKey, setSelectedGroupKey] = useState<string>('');
  const [selectedProductMap, setSelectedProductMap] = useState<Record<string, string>>({});

  const [targetLocation, setTargetLocation] = useState<StockLocation>(defaultLocationId ?? '');
  const [quantity, setQuantity] = useState('1');

  const [restockBatch, setRestockBatch] = useState<RestockItem[]>([]);
  // 待入庫清單比對同條碼其他貨號：只查清單裡出現的條碼，不再抓全部商品。
  const siblingsByBarcode = useBarcodeSiblings(
    restockBatch.map((item) => item.product.barcode),
    lookupScope
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [isAdding, setIsAdding] = useState(false);

  const inputRef = useRef<HTMLInputElement>(null);
  const searchReqIdRef = useRef(0);
  const searchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const addingRef = useRef(false);
  const confirmingRef = useRef(false);

  // 1. 將搜尋結果依照 barcode 分組 (完整條碼相同才併入同一組)
  const productGroups = useMemo(() => {
    const groups: ProductGroup[] = [];
    const map = new Map<string, ProductGroup>();

    for (const p of matchedProducts) {
      const key = groupKeyOf(p);
      if (!map.has(key)) {
        const newGroup: ProductGroup = {
          groupKey: key,
          barcode: p.barcode,
          brand: p.brand,
          name: p.name,
          items: [p],
        };
        map.set(key, newGroup);
        groups.push(newGroup);
      } else {
        map.get(key)!.items.push(p);
      }
    }
    return groups;
  }, [matchedProducts]);

  // 當分組變化時，同步設定目前選取的 groupKey
  useEffect(() => {
    if (productGroups.length > 0) {
      const exists = productGroups.some((g) => g.groupKey === selectedGroupKey);
      if (!exists) {
        setSelectedGroupKey(productGroups[0].groupKey);
      }
    } else {
      setSelectedGroupKey('');
    }
  }, [productGroups, selectedGroupKey]);

  // 當前選中的群組與該群組下選中的商品
  const activeGroup = productGroups.find((g) => g.groupKey === selectedGroupKey) || productGroups[0] || null;
  const activeProductId = activeGroup
    ? selectedProductMap[activeGroup.groupKey] || activeGroup.items[0]?.id
    : '';
  const selectedProduct = activeGroup
    ? activeGroup.items.find((p) => p.id === activeProductId) || activeGroup.items[0] || null
    : null;

  // 動態獲取可用進貨地點（API 優先 + 商品 stocks 聚合）
  const dynamicLocationOptions = useMemo(() => {
    const map = new Map<string, string>();
    if (apiLocations && apiLocations.length > 0) {
      apiLocations.forEach((l) => {
        if (l.id) {
          const locKey = l.id;
          map.set(locKey, l.name);
        }
      });
    }
    if (selectedProduct?.inventories) {
      selectedProduct.inventories.forEach((row) => {
        if (row.location && !map.has(row.location)) {
          map.set(row.location, resolveLocationDisplayName(row.location, apiLocations, row.locationName));
        }
      });
    }
    return Array.from(map.entries()).map(([value, label]) => ({ value, label }));
  }, [apiLocations, selectedProduct]);

  useEffect(() => {
    if (open) {
      if (searchTimerRef.current !== null) {
        clearTimeout(searchTimerRef.current);
        searchTimerRef.current = null;
      }
      searchReqIdRef.current += 1;
      setIsSearching(false);
      setBarcodeInput('');
      setSearchMode('barcode');
      barcodeInputRef.current = '';
      clearMatches();
      setSelectedGroupKey('');
      setSelectedProductMap({});
      setRestockBatch([]);
      setTimeout(() => inputRef.current?.focus(), 100);
    }
  }, [open]);

  // 開啟時（或進貨門市改變時）預設進到進貨門市的可售地點。
  useEffect(() => {
    if (open && defaultLocationId) setTargetLocation(defaultLocationId);
  }, [open, defaultLocationId]);

  // 當切換商品時，若當前 targetLocation 不在該商品據點中，自動設為第一個據點
  useEffect(() => {
    if (dynamicLocationOptions.length > 0) {
      const exists = dynamicLocationOptions.some((l) => l.value === targetLocation);
      if (!exists) {
        setTargetLocation(dynamicLocationOptions[0].value);
      }
    }
  }, [dynamicLocationOptions, targetLocation]);

  // 搜尋條碼或關鍵字匹配之商品
  const cancelPendingSearch = () => {
    if (searchTimerRef.current !== null) {
      clearTimeout(searchTimerRef.current);
      searchTimerRef.current = null;
    }
    searchReqIdRef.current += 1;
  };

  useEffect(
    () => () => {
      if (searchTimerRef.current !== null) clearTimeout(searchTimerRef.current);
    },
    []
  );

  function clearMatches() {
    setMatchedProducts([]);
    setMatchedTotal(0);
    setMatchedPage(0);
    setMatchedQuery(null);
    setIsLoadingMore(false);
    setLoadMoreFailed(false);
  }

  /** 搜尋結果出來時，若有條碼 / 貨號完全相符的商品，預先選它（掃條碼時不必再點）。 */
  function selectExact(products: Product[], query: string) {
    const exact = products.find(exactProductMatcher(query));
    if (!exact) return;
    const key = groupKeyOf(exact);
    setSelectedGroupKey(key);
    setSelectedProductMap((prev) => ({ ...prev, [key]: exact.id }));
  }

  // 停止輸入 300ms 後才查詢；序號讓較舊的回應不會蓋掉最新結果。
  const handleBarcodeSearch = (val: string) => {
    setBarcodeInput(val);
    barcodeInputRef.current = val;
    const query = val.trim();
    cancelPendingSearch();
    if (!query) {
      clearMatches();
      setIsSearching(false);
      return;
    }

    const reqId = searchReqIdRef.current;
    setIsSearching(true);
    searchTimerRef.current = setTimeout(() => {
      searchTimerRef.current = null;
      void runBarcodeSearch(query, reqId);
    }, SEARCH_DEBOUNCE_MS);
  };

  // 伺服器端分頁搜尋（GET /products page/pageSize），跟著所選門市的商品清單（lookupScope）；不再一次載入全部商品。
  const runBarcodeSearch = async (query: string, reqId: number) => {
    try {
      const page = await productService.searchProductPage({
        keyword: query,
        ...lookupScope,
        page: 1,
        pageSize: PRODUCT_PAGE_SIZE,
      });
      if (reqId === searchReqIdRef.current) {
        setMatchedProducts(page.items);
        setMatchedTotal(page.total);
        setMatchedPage(1);
        setMatchedQuery(query);
        setIsLoadingMore(false);
        setLoadMoreFailed(false);
        selectExact(page.items, query);
      }
    } catch {
      if (reqId === searchReqIdRef.current) clearMatches();
    } finally {
      if (reqId === searchReqIdRef.current) setIsSearching(false);
    }
  };

  const hasMoreMatches = matchedQuery !== null && matchedProducts.length < matchedTotal;

  const loadMoreMatches = async () => {
    if (!hasMoreMatches || isLoadingMore || matchedQuery === null) return;
    const reqId = searchReqIdRef.current;
    const query = matchedQuery;
    const nextPage = matchedPage + 1;
    setIsLoadingMore(true);
    setLoadMoreFailed(false);
    try {
      const page = await productService.searchProductPage({
        keyword: query,
        ...lookupScope,
        page: nextPage,
        pageSize: PRODUCT_PAGE_SIZE,
      });
      if (reqId !== searchReqIdRef.current) return;
      setMatchedProducts((current) => mergeById(current, page.items));
      setMatchedTotal(page.total);
      setMatchedPage(nextPage);
    } catch {
      if (reqId === searchReqIdRef.current) {
        setLoadMoreFailed(true);
        showToast('載入更多商品失敗，請重試', 'error');
      }
    } finally {
      if (reqId === searchReqIdRef.current) setIsLoadingMore(false);
    }
  };

  const handleProcessBarcode = async (directQuery?: string) => {
    if (addingRef.current || isSubmitting) return;
    const query = (directQuery !== undefined ? directQuery : barcodeInput).trim();
    if (!query && !selectedProduct) {
      showToast('請先掃描或輸入條碼/貨號', 'error');
      return;
    }

    const qty = Number(quantity);
    if (isNaN(qty) || qty <= 0) {
      showToast('請輸入正確的進貨數量', 'error');
      return;
    }

    // 畫面上的結果是目前這串文字查出來的才沿用選取的商品；還在等查詢或是上一次的結果時重新查。
    const resultsCurrent = !query || (matchedQuery === query && !isSearching);
    let targetProduct: Product | undefined = resultsCurrent ? (selectedProduct ?? undefined) : undefined;
    addingRef.current = true;
    setIsAdding(true);
    try {
      // 若尚未匹配到商品（例如條碼槍瞬間送出 Enter），立即執行即時搜尋
      if (!targetProduct && query) {
        // 條碼槍直接送出 Enter：取消還在等待的打字查詢，改用這次的即時查詢結果。
        cancelPendingSearch();
        setIsSearching(false);
        // 條碼 / 貨號完全相符優先（不分品牌）；沒有時才用關鍵字搜尋的第一筆。
        const lookup = await findExactProduct(query, lookupScope);
        let found = lookup.exact ?? undefined;
        if (!found) {
          try {
            const page =
              lookup.page ??
              (await productService.searchProductPage({
                keyword: query,
                ...lookupScope,
                page: 1,
                pageSize: PRODUCT_PAGE_SIZE,
              }));
            found = page.items[0];
          } catch {
            showToast('搜尋商品失敗，請重試', 'error');
            return;
          }
        }
        // 查詢途中輸入框已經改了：這次結果屬於舊文字，不加入。
        if (directQuery === undefined && barcodeInputRef.current.trim() !== query) return;
        if (!found) {
          showToast(`找不到條碼/貨號「${query}」對應的商品`, 'error');
          return;
        }
        targetProduct = found;
      }

      if (!targetProduct) {
        showToast('請先掃描或選擇進貨商品', 'error');
        return;
      }

      // 加入進貨批次清單
      setRestockBatch((prev) => {
        const idx = prev.findIndex(
          (item) => item.product.id === targetProduct!.id && item.targetLocation === targetLocation
        );
        if (idx !== -1) {
          const next = [...prev];
          next[idx] = { ...next[idx], restockQty: next[idx].restockQty + qty };
          return next;
        }
        return [...prev, { product: targetProduct!, targetLocation, restockQty: qty }];
      });

      showToast(`已加入進貨: ${targetProduct.sku} (${qty}台)`, 'success');
      setBarcodeInput('');
      barcodeInputRef.current = '';
      clearMatches();
      setQuantity('1');
      setTimeout(() => inputRef.current?.focus(), 50);
    } finally {
      addingRef.current = false;
      setIsAdding(false);
    }
  };

  const handleRemoveBatchItem = (index: number) => {
    setRestockBatch((prev) => prev.filter((_, i) => i !== index));
  };

  const handleBatchQtyChange = (index: number, newQty: number) => {
    setRestockBatch((prev) => {
      const next = [...prev];
      next[index] = { ...next[index], restockQty: Math.max(1, newQty) };
      return next;
    });
  };

  const handleSwitchBatchProduct = (index: number, newProduct: Product) => {
    setRestockBatch((prev) => {
      const next = [...prev];
      next[index] = { ...next[index], product: newProduct };
      return next;
    });
    showToast(`已將進貨項目切換為: ${newProduct.sku}`, 'info');
  };

  const handleConfirmRestock = async () => {
    if (confirmingRef.current || addingRef.current || restockBatch.length === 0) {
      if (!confirmingRef.current && !addingRef.current && restockBatch.length === 0) {
        showToast('進貨批次清單為空', 'error');
      }
      return;
    }

    confirmingRef.current = true;
    setIsSubmitting(true);
    try {
      const grouped = new Map<string, typeof restockBatch>();
      restockBatch.forEach((item) => {
        const rows = grouped.get(item.targetLocation) ?? [];
        rows.push(item);
        grouped.set(item.targetLocation, rows);
      });
      const receipts = [];
      for (const [locationId, rows] of grouped) {
        const receipt = await productService.createReceipt({
          locationId,
          note: '快速條碼進貨',
          items: rows.map((row) => ({ productId: row.product.id, quantity: row.restockQty })),
        });
        receipts.push(receipt);
      }
      const summary = receipts
        .flatMap((receipt) => receipt.items.map((item) => `${item.sku} ${item.name} ×${item.quantity}`))
        .join('、');
      showToast(`已入庫：${summary}`, 'success');
      onSuccess(receipts);
      onClose();
    } catch (err) {
      showToast(errorMessage(err, '進貨處理失敗，請再試一次'), 'error');
    } finally {
      confirmingRef.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="快速條碼進貨模式" widthClassName="max-w-3xl">
      <div className="space-y-4 text-base">
        {otherStoreWarning && (
          <div
            role="alert"
            data-testid="restock-other-store-warning"
            className="rounded-xl border-2 border-amber-400 bg-amber-400/15 px-4 py-2.5 text-base font-extrabold text-amber-300 shadow-[0_0_12px_rgba(251,191,36,0.35)]"
          >
            ⚠️ {otherStoreWarning}
          </div>
        )}
        {/* 條碼掃描與 SKU 選擇區 */}
        <div className="rounded-xl border border-cyan-800/40 bg-cyan-950/20 p-4 space-y-3">
          <div className="flex items-start gap-3">
            <div className="flex-1 min-w-0 relative">
              <label htmlFor="restock-barcode-input" className="mb-1 block text-xs font-semibold text-cyan-300">
                1. {searchMode === 'text' ? '輸入品名或貨號搜尋' : '掃描或輸入數字條碼'} <span className="text-rose-400">*</span>
              </label>
              <BarcodeTextSearchInput
                ref={inputRef}
                id="restock-barcode-input"
                mode={searchMode}
                onModeChange={setSearchMode}
                value={barcodeInput}
                onChange={handleBarcodeSearch}
                onEnter={() => void handleProcessBarcode()}
                barcodePlaceholder="掃描或輸入數字條碼..."
                textPlaceholder="輸入品名或貨號搜尋..."
                inputClassName="text-lg font-bold border-cyan-500/50"
                expandedInputClassName="text-lg font-medium font-sans"
              />
            </div>
            <div className="w-44">
              <label className="mb-1 block text-xs font-semibold text-zinc-300">
                2. 進貨目標地點 <span className="text-rose-400">*</span>
              </label>
              <select
                value={targetLocation}
                onChange={(e) => setTargetLocation(e.target.value)}
                className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-base text-zinc-100 focus:border-cyan-400 focus:outline-none"
              >
                {dynamicLocationOptions.map((l) => (
                  <option key={l.value} value={l.value}>
                    {l.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="w-28">
              <label className="mb-1 block text-xs font-semibold text-zinc-300">
                3. 數量 <span className="text-rose-400">*</span>
              </label>
              <Input
                monospace
                type="number"
                min={1}
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                className="text-lg font-bold text-center"
              />
            </div>
          </div>

          {/* 條碼匹配結果與選擇區 */}
          <div className="min-h-[140px] rounded-xl border border-zinc-800 bg-zinc-950/80 p-3 flex flex-col justify-center">
            {isSearching && productGroups.length === 0 ? (
              <div className="flex h-24 items-center justify-center gap-2 text-sm text-zinc-400">
                <Spinner size="sm" />
                <span>搜尋商品中...</span>
              </div>
            ) : productGroups.length === 0 ? (
              <div className="flex h-24 flex-col items-center justify-center text-zinc-500 font-mono text-sm">
                <span>請於上方掃描條碼或輸入貨號 SKU</span>
              </div>
            ) : productGroups.length === 1 ? (
              /* 單一條碼/商品匹配 */
              <div className="space-y-3">
                {activeGroup && activeGroup.items.length > 1 && (
                  <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5 space-y-1.5 animate-fade-in">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-bold text-amber-300 flex items-center gap-1">
                        <span>⚠️ 此條碼對應到 {activeGroup.items.length} 項不同貨號 (SKU)，請下拉選擇：</span>
                      </label>
                      <span className="text-[11px] font-mono text-amber-400 font-semibold bg-zinc-900 px-2 py-0.5 rounded border border-amber-600/40">
                        共 {activeGroup.items.length} 個貨號
                      </span>
                    </div>
                    <select
                      value={activeProductId}
                      onChange={(e) =>
                        setSelectedProductMap((prev) => ({
                          ...prev,
                          [activeGroup.groupKey]: e.target.value,
                        }))
                      }
                      className="w-full rounded-lg border border-amber-400/60 bg-zinc-900 px-3 py-2 text-sm font-mono font-bold text-amber-200 focus:border-cyan-400 focus:outline-none focus:ring-1 focus:ring-cyan-400 truncate"
                    >
                      {activeGroup.items.map((p) => (
                        <option key={p.id} value={p.id}>
                          [{p.sku}] {p.spec || p.name} {p.scale ? `(${p.scale})` : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {/* 選定商品的資訊卡片 */}
                {selectedProduct && (
                  <div className="rounded-lg border border-zinc-700/80 bg-zinc-900/90 p-3 space-y-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="rounded bg-zinc-800 px-2 py-0.5 text-xs font-bold text-zinc-300">
                          {selectedProduct.brand}
                        </span>
                        <p className="font-mono text-lg font-bold text-cyan-400">{selectedProduct.sku}</p>
                      </div>
                      <p className="text-base font-bold text-zinc-100 mt-1">{selectedProduct.name}</p>
                      <p className="text-xs text-zinc-400 mt-0.5 flex flex-wrap items-center gap-2">
                        {selectedProduct.scale && (
                          <span>比例: <strong className="text-zinc-200">{selectedProduct.scale}</strong></span>
                        )}
                        {selectedProduct.spec && (
                          <span>規格: <strong className="text-zinc-200">{selectedProduct.spec}</strong></span>
                        )}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono text-zinc-400 pt-1.5 border-t border-zinc-800/80">
                      <span className="text-zinc-500 font-sans">現有庫存：</span>
                      {selectedProduct.inventories.map((s) => (
                        <span key={s.location} className="inline-flex items-center gap-1 bg-zinc-900 px-2 py-0.5 rounded border border-zinc-800">
                          <span className="text-zinc-400">{s.locationName}:</span>
                          <strong className={s.quantity > 0 ? 'text-emerald-400 font-bold' : 'text-zinc-400'}>
                            {s.quantity}
                          </strong>
                          <span className="text-zinc-500">台</span>
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              /* 搜尋關鍵字匹配多筆不同條碼/商品：用卷軸列出所有選項 */
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs text-zinc-400">
                  <span>找到 {productGroups.length} 組符合搜尋的品項（點擊選取）：</span>
                </div>
                <div
                  className="max-h-48 overflow-y-auto space-y-2 pr-1 [&::-webkit-scrollbar]:w-2 [&::-webkit-scrollbar-track]:bg-zinc-900 [&::-webkit-scrollbar-thumb]:bg-zinc-700"
                  data-autoload-root
                  data-testid="restock-match-list"
                >
                  {productGroups.map((group) => {
                    const isSelectedGroup = group.groupKey === selectedGroupKey;
                    const groupSelectedId = selectedProductMap[group.groupKey] || group.items[0].id;
                    const groupProduct = group.items.find((i) => i.id === groupSelectedId) || group.items[0];
                    const hasMultipleSkus = group.items.length > 1;

                    return (
                      <div
                        key={group.groupKey}
                        onClick={() => setSelectedGroupKey(group.groupKey)}
                        className={`cursor-pointer rounded-lg border p-2.5 transition-all ${
                          isSelectedGroup
                            ? 'border-cyan-400 bg-cyan-950/40 text-zinc-100 ring-1 ring-cyan-400'
                            : 'border-zinc-800 bg-zinc-900/60 text-zinc-300 hover:border-zinc-700 hover:bg-zinc-850'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[11px] font-bold text-zinc-300 shrink-0">
                              {group.brand}
                            </span>
                            <span className="font-mono text-cyan-300 font-bold text-sm shrink-0">
                              {groupProduct.sku}
                            </span>
                            <span className="text-sm font-medium text-zinc-200 truncate">
                              {groupProduct.name}
                            </span>
                          </div>
                          {group.barcode && (
                            <span className="font-mono text-[11px] text-amber-300/80 shrink-0">
                              {group.barcode}
                            </span>
                          )}
                        </div>

                        {/* 若該組為同條碼多貨號，提供下拉選單切換 */}
                        {hasMultipleSkus && (
                          <div className="mt-2" onClick={(e) => e.stopPropagation()}>
                            <select
                              value={groupSelectedId}
                              onChange={(e) => {
                                setSelectedProductMap((prev) => ({
                                  ...prev,
                                  [group.groupKey]: e.target.value,
                                }));
                              }}
                              className="w-full rounded border border-amber-500/60 bg-zinc-900 px-2 py-1 text-xs font-mono font-bold text-amber-200 focus:border-cyan-400 focus:outline-none truncate"
                            >
                              {group.items.map((item) => (
                                <option key={item.id} value={item.id}>
                                  [{item.sku}] {item.spec || item.name} {item.scale ? `(${item.scale})` : ''}
                                </option>
                              ))}
                            </select>
                          </div>
                        )}
                      </div>
                    );
                  })}
                  {/* 捲到搜尋結果底部自動載入下一頁；只看捲動位置，焦點留在條碼輸入框。 */}
                  {supportsAutoLoad() && (
                    <AutoLoadSentinel
                      enabled={hasMoreMatches && !isLoadingMore && !loadMoreFailed}
                      onReach={() => void loadMoreMatches()}
                      watchKey={matchedProducts.length}
                    />
                  )}
                </div>
                <LoadMoreFooter
                  shown={matchedProducts.length}
                  total={matchedTotal}
                  hasMore={hasMoreMatches}
                  isLoadingMore={isLoadingMore}
                  onLoadMore={() => void loadMoreMatches()}
                  sentinel={false}
                  loadMoreFailed={loadMoreFailed}
                />
              </div>
            )}
          </div>

          <div className="flex justify-end pt-1">
            <Button
              variant="primary"
              onClick={() => handleProcessBarcode()}
              loading={isAdding}
              disabled={!barcodeInput.trim() && !selectedProduct}
              className="bg-cyan-500 text-zinc-950 font-bold px-4 py-2"
            >
              {isAdding ? '加入中...' : '加入進貨批次清單'}
            </Button>
          </div>
        </div>

        {/* 待入庫進貨批次清單 (同條碼多貨號支援下拉切換) */}
        <div>
          <h4 className="text-sm font-semibold text-zinc-300 mb-2 flex items-center justify-between">
            <span>待入庫進貨批次清單 ({restockBatch.length} 項)</span>
            {restockBatch.length > 0 && (
              <button
                onClick={() => setRestockBatch([])}
                className="text-xs text-zinc-400 hover:text-rose-400 underline"
              >
                清空批次
              </button>
            )}
          </h4>

          {restockBatch.length === 0 ? (
            <div className="flex h-32 items-center justify-center rounded-xl border border-dashed border-zinc-800 text-zinc-500">
              請在上方掃描條碼或輸入貨號加入進貨項目
            </div>
          ) : (
            <div className="max-h-56 overflow-y-auto rounded-xl border border-zinc-800 bg-zinc-950 divide-y divide-zinc-800/80 pr-1 [&::-webkit-scrollbar]:w-2.5 [&::-webkit-scrollbar-track]:bg-zinc-900 [&::-webkit-scrollbar-track]:rounded-lg [&::-webkit-scrollbar-thumb]:bg-cyan-500/80 [&::-webkit-scrollbar-thumb]:rounded-lg hover:[&::-webkit-scrollbar-thumb]:bg-cyan-400">
              {restockBatch.map((item, idx) => {
                // 比對全域商品中具有相同條碼的兄弟 SKU
                const siblingProducts = item.product.barcode
                  ? siblingsByBarcode[item.product.barcode] ?? []
                  : [];
                const hasMultipleSkus = siblingProducts.length > 1;

                return (
                  <div
                    key={`${item.product.id}-${item.targetLocation}`}
                    className="p-3 flex items-center justify-between gap-3 hover:bg-zinc-900/50"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-mono text-xs text-amber-300 bg-zinc-900 border border-zinc-800 px-2 py-0.5 rounded font-medium whitespace-nowrap">
                        {item.product.barcode || '無條碼'}
                      </span>

                      {/* 若有同條碼多貨號，提供下拉選單隨時切換 */}
                      {hasMultipleSkus ? (
                        <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                          <select
                            value={item.product.id}
                            onChange={(e) => {
                              const newProduct = siblingProducts.find((p) => p.id === e.target.value);
                              if (newProduct) {
                                handleSwitchBatchProduct(idx, newProduct);
                              }
                            }}
                            className="rounded-lg border border-cyan-500/60 bg-zinc-900 px-2 py-1 text-xs font-mono font-bold text-cyan-200 focus:border-cyan-400 focus:outline-none max-w-[220px] truncate"
                            title="同條碼切換不同貨號"
                          >
                            {siblingProducts.map((p) => (
                              <option key={p.id} value={p.id}>
                                [{p.sku}] {p.spec || p.name} {p.scale ? `(${p.scale})` : ''}
                              </option>
                            ))}
                          </select>
                        </div>
                      ) : (
                        <span className="font-mono text-cyan-400 font-bold text-base whitespace-nowrap">
                          {item.product.sku}
                        </span>
                      )}

                      <span className="text-zinc-200 text-sm truncate max-w-xs">{item.product.name}</span>
                    </div>

                    <div className="flex items-center gap-3">
                      <span className="text-xs text-emerald-400 bg-emerald-950 border border-emerald-800/60 px-2 py-0.5 rounded font-medium whitespace-nowrap">
                        ➔ {dynamicLocationOptions.find((option) => option.value === item.targetLocation)?.label || item.targetLocation}
                      </span>

                      <div className="flex items-center gap-1">
                        <span className="text-xs text-zinc-400">進貨:</span>
                        <input
                          type="number"
                          min={1}
                          value={item.restockQty}
                          onChange={(e) => handleBatchQtyChange(idx, Number(e.target.value))}
                          className="w-16 rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1 text-center font-mono font-bold text-emerald-300"
                        />
                        <span className="text-xs text-zinc-400">台</span>
                      </div>

                      <button
                        onClick={() => handleRemoveBatchItem(idx)}
                        className="text-zinc-500 hover:text-rose-400 p-1"
                        title="移除此項"
                      >
                        ✕
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex justify-end gap-3 pt-2">
          <Button variant="ghost" onClick={onClose} disabled={isSubmitting}>
            取消
          </Button>
          <Button
            variant="primary"
            onClick={handleConfirmRestock}
            loading={isSubmitting}
            disabled={restockBatch.length === 0}
            className="bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-bold px-5"
          >
            {isSubmitting ? '寫入進貨庫存中...' : '確認完成進貨 (產生理貨單)'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

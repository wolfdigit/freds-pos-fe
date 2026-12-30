import { useState, useEffect, useRef } from 'react';
import { Modal } from '@/components/common/Modal';
import { Button } from '@/components/common/Button';
import { Input } from '@/components/common/Input';
import { YmdDateInput } from '@/components/common/YmdDateInput';
import { BarcodeTextSearchInput, type DualSearchMode, type DualSearchPrefill } from '@/components/common/BarcodeTextSearchInput';
import { SEARCH_DEBOUNCE_MS } from '@/hooks/useDebouncedValue';
import { Badge } from '@/components/common/Badge';
import { Spinner } from '@/components/feedback/Spinner';
import { LoadMoreFooter } from '@/components/common/LoadMoreFooter';
import { checkoutService } from '@/services';
import { useCartStore } from '@/store/cartStore';
import { useSessionStore } from '@/store/sessionStore';
import { useToastStore } from '@/components/feedback/toastStore';
import { formatCurrency } from '@/utils/currency';
import { formatDateTime } from '@/utils/date';
import type { Product } from '@/types/product';
import { orderKind, type CheckoutOrder, type CheckoutOrderItem, type OrderSearchParams } from '@/types/checkout';

/** 每次查詢只抓一頁；捲到清單底部自動載入下一頁。 */
export const RETURN_ORDER_PAGE_SIZE = 20;

interface ReturnOrderFilterInput {
  productKeyword: string;
  startDateTime: string;
  endDateTime: string;
  amountInput: string;
  orderNumber: string;
  customerKeyword: string;
  productId?: string;
}

/** datetime-local 只到分鐘；後端 endDate 不含端點，所以結束時間加一分鐘，讓那一分鐘內的訂單也算進來。 */
function endOfMinuteIso(value: string): string | undefined {
  const time = new Date(value).getTime();
  if (Number.isNaN(time)) return undefined;
  return new Date(time + 60_000).toISOString();
}

function startIso(value: string): string | undefined {
  const time = new Date(value).getTime();
  return Number.isNaN(time) ? undefined : new Date(time).toISOString();
}

export function buildReturnOrderFilters(input: ReturnOrderFilterInput): OrderSearchParams {
  const parsedAmount = Number(input.amountInput);
  const amount = input.amountInput.trim() !== '' && Number.isFinite(parsedAmount) && parsedAmount > 0 ? parsedAmount : undefined;
  return {
    productKeyword: input.productKeyword.trim() || undefined,
    productId: input.productId || undefined,
    startDate: input.startDateTime ? startIso(input.startDateTime) : undefined,
    endDate: input.endDateTime ? endOfMinuteIso(input.endDateTime) : undefined,
    orderNumber: input.orderNumber.trim() || undefined,
    keyword: input.customerKeyword.trim() || undefined,
    minAmount: amount,
    maxAmount: amount,
    // 純退貨單不能當原單，交給後端在分頁前排除（total 與頁數才正確）。
    returnableOnly: true,
  };
}

/** 只有正數量的購買列可以退；換貨單裡的負數量退貨列、純退貨單的列都不算。 */
export function isPurchasedLine(item: Pick<CheckoutOrderItem, 'quantity'>): boolean {
  return item.quantity > 0;
}

/** 純退貨單（或沒有任何購買列的單）不可選成退貨原單。 */
export function canBeReturnOriginal(order: CheckoutOrder): boolean {
  return orderKind(order) !== 'return' && order.items.some(isPurchasedLine);
}

/** 退貨 modal 內原單品項列的唯一 key（選取狀態、列表 React key 同源）。 */
export function getReturnOrderItemKey(
  order: CheckoutOrder,
  item: CheckoutOrderItem,
  lineIndex?: number
): string {
  if (item.id) {
    return `${order.id}_${item.id}`;
  }
  const legacyKey = `${order.id}_${item.productId}_${item.sku}`;
  return lineIndex !== undefined ? `${legacyKey}_${lineIndex}` : legacyKey;
}

function purchasedLineIndex(order: CheckoutOrder, item: CheckoutOrderItem): number {
  return order.items.filter(isPurchasedLine).indexOf(item);
}

function appendUnique(current: CheckoutOrder[], next: CheckoutOrder[]): CheckoutOrder[] {
  // 翻頁期間若有新訂單成立，offset 會位移，同一張單可能出現在兩頁。
  const seen = new Set(current.map((order) => order.id));
  return [...current, ...next.filter((order) => !seen.has(order.id))];
}

interface ReturnOrderModalProps {
  open: boolean;
  onClose: () => void;
  prefillProductId?: string;
  /**
   * 預填商品搜尋。有關鍵字就必須帶 mode（barcode 或 text），
   * 不再依關鍵字裡有沒有非數字來決定模式。
   */
  prefill?: DualSearchPrefill;
  /** 從商品清單點進來時的商品；找不到原單時可以直接以這個商品辦理「無原單退貨」。 */
  prefillProduct?: Product;
}

interface SelectedReturnItemEntry {
  order?: CheckoutOrder;
  /** 未關聯原單的退貨商品。有值時 order 為 undefined。 */
  unlinkedProduct?: Product;
  item: CheckoutOrderItem;
  returnQty: number;
  returnReason: string;
  restock: boolean;
}

export function ReturnOrderModal({
  open,
  onClose,
  prefillProductId,
  prefill,
  prefillProduct,
}: ReturnOrderModalProps) {
  const seededKeyword = prefill?.keyword ?? '';
  const seededMode: DualSearchMode = prefill?.mode ?? 'barcode';
  // 搜尋條件欄位
  const [productKeyword, setProductKeyword] = useState(seededKeyword);
  const [productSearchMode, setProductSearchMode] = useState<DualSearchMode>(seededMode);
  const productDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [startDateTime, setStartDateTime] = useState('');
  const [endDateTime, setEndDateTime] = useState('');
  const [amountInput, setAmountInput] = useState('');
  const [orderNumber, setOrderNumber] = useState('');
  const [customerKeyword, setCustomerKeyword] = useState('');

  const [orders, setOrders] = useState<CheckoutOrder[]>([]);
  const [total, setTotal] = useState(0);
  const [loadedPage, setLoadedPage] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  // 上一次載入下一頁失敗：停止捲到底自動載入，等使用者按「重試」。
  const [loadMoreFailed, setLoadMoreFailed] = useState(false);
  const [trackedOpen, setTrackedOpen] = useState(open);
  const requestIdRef = useRef(0);
  /** 目前清單用的篩選條件；載入下一頁沿用它，避免使用者改了欄位但還沒按查詢時混到不同條件。 */
  const appliedFiltersRef = useRef<OrderSearchParams>({});

  // 複選品項狀態：key 見 getReturnOrderItemKey
  const [selectedItems, setSelectedItems] = useState<Record<string, SelectedReturnItemEntry>>({});

  const { importReturnItem, addUnlinkedReturnItem, attachedCustomer } = useCartStore();
  const showToast = useToastStore((s) => s.showToast);

  if (open !== trackedOpen) {
    setTrackedOpen(open);
    if (open) {
      setIsLoading(true);
      setProductKeyword(seededKeyword);
      setProductSearchMode(seededMode);
      setSelectedItems({});
    }
  }

  const clearProductDebounce = () => {
    if (productDebounceRef.current !== null) {
      clearTimeout(productDebounceRef.current);
      productDebounceRef.current = null;
    }
  };

  useEffect(
    () => () => {
      if (productDebounceRef.current !== null) clearTimeout(productDebounceRef.current);
    },
    []
  );

  /** 從第一頁重新查詢。篩選全部交給後端，前端只拿一頁。 */
  const runSearch = async (filters: OrderSearchParams) => {
    const requestId = ++requestIdRef.current;
    appliedFiltersRef.current = filters;
    setIsLoading(true);
    setIsLoadingMore(false);
    setLoadMoreFailed(false);
    try {
      const result = await checkoutService.searchOrderPage({
        ...filters,
        page: 1,
        pageSize: RETURN_ORDER_PAGE_SIZE,
      });
      if (requestId !== requestIdRef.current) return;
      setOrders(result.items);
      setTotal(result.total);
      setLoadedPage(1);
    } catch (err) {
      if (requestId !== requestIdRef.current) return;
      console.error(err);
      setOrders([]);
      setTotal(0);
      setLoadedPage(0);
      showToast('查詢歷史訂單失敗', 'error');
    } finally {
      if (requestId === requestIdRef.current) setIsLoading(false);
    }
  };

  const fetchOrdersWithProductKeyword = (nextProductKeyword: string) => {
    clearProductDebounce();
    return runSearch(
      buildReturnOrderFilters({
        productKeyword: nextProductKeyword,
        startDateTime,
        endDateTime,
        amountInput,
        orderNumber,
        customerKeyword,
        productId: prefillProductId,
      })
    );
  };

  const fetchOrders = () => fetchOrdersWithProductKeyword(productKeyword);

  const handleProductKeywordChange = (nextValue: string) => {
    setProductKeyword(nextValue);
    clearProductDebounce();
    if (nextValue.trim() === '') {
      void fetchOrdersWithProductKeyword('');
      return;
    }
    productDebounceRef.current = setTimeout(() => {
      productDebounceRef.current = null;
      void fetchOrdersWithProductKeyword(nextValue);
    }, SEARCH_DEBOUNCE_MS);
  };

  const loadMore = async () => {
    if (isLoading || isLoadingMore) return;
    const requestId = requestIdRef.current;
    const nextPage = loadedPage + 1;
    setIsLoadingMore(true);
    setLoadMoreFailed(false);
    try {
      const result = await checkoutService.searchOrderPage({
        ...appliedFiltersRef.current,
        page: nextPage,
        pageSize: RETURN_ORDER_PAGE_SIZE,
      });
      if (requestId !== requestIdRef.current) return;
      setOrders((current) => appendUnique(current, result.items));
      setTotal(result.total);
      setLoadedPage(nextPage);
    } catch (err) {
      if (requestId !== requestIdRef.current) return;
      console.error(err);
      setLoadMoreFailed(true);
      showToast('載入更多歷史訂單失敗', 'error');
    } finally {
      if (requestId === requestIdRef.current) setIsLoadingMore(false);
    }
  };

  useEffect(() => {
    if (open) {
      clearProductDebounce();
      setProductKeyword(seededKeyword);
      setProductSearchMode(seededMode);
      setSelectedItems({});
      // 打開時只看最近一頁（或帶入的商品），不再把全部歷史訂單抓回來。
      runSearch(
        buildReturnOrderFilters({
          productKeyword: seededKeyword,
          startDateTime,
          endDateTime,
          amountInput,
          orderNumber,
          customerKeyword,
          productId: prefillProductId,
        })
      );
    }
    // 只在打開或帶入條件改變時查詢；欄位變動要等使用者按查詢。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, prefillProductId, seededKeyword, seededMode]);

  // 單獨品項勾選 / 取消勾選 (支援複選)
  const handleToggleItem = (order: CheckoutOrder, item: CheckoutOrderItem) => {
    const idx = purchasedLineIndex(order, item);
    const key = getReturnOrderItemKey(order, item, idx >= 0 ? idx : undefined);
    if (selectedItems[key]) {
      // 取消選取
      const updated = { ...selectedItems };
      delete updated[key];
      setSelectedItems(updated);
      return;
    }

    // 檢查會員歸屬限制
    if (attachedCustomer && order.customerId && order.customerId !== attachedCustomer.id) {
      showToast(
        `原單屬於會員【${order.customerName || order.customerId}】，不可在當前會員【${attachedCustomer.name}】之結帳中退貨`,
        'error'
      );
      return;
    }

    if (!canBeReturnOriginal(order) || !isPurchasedLine(item)) {
      showToast('退貨單的品項不可作為退貨原單', 'warning');
      return;
    }

    const returned = item.returnedQuantity ?? 0;
    const remaining = item.quantity - returned;
    if (remaining <= 0) {
      showToast('此商品於該訂單已無可退數量', 'warning');
      return;
    }

    // 加入選取
    setSelectedItems({
      ...selectedItems,
      [key]: {
        order,
        item,
        returnQty: 1,
        returnReason: '門市退換貨',
        restock: false,
      },
    });
  };

  // 修改單一已選品項的數量
  const handleQtyChange = (key: string, qty: number, maxQty: number) => {
    if (!selectedItems[key]) return;
    const validQty = Math.max(1, Math.min(maxQty, qty));
    setSelectedItems({
      ...selectedItems,
      [key]: {
        ...selectedItems[key],
        returnQty: validQty,
      },
    });
  };

  // 修改單一已選品項的退貨原因
  const handleReasonChange = (key: string, reason: string) => {
    if (!selectedItems[key]) return;
    setSelectedItems({
      ...selectedItems,
      [key]: {
        ...selectedItems[key],
        returnReason: reason,
      },
    });
  };

  // 修改單一已選品項的是否回庫
  const handleRestockToggle = (key: string, restock: boolean) => {
    if (!selectedItems[key]) return;
    setSelectedItems({
      ...selectedItems,
      [key]: {
        ...selectedItems[key],
        restock,
      },
    });
  };

  // 移除單一已選項目
  const handleRemoveSelectedItem = (key: string) => {
    const updated = { ...selectedItems };
    delete updated[key];
    setSelectedItems(updated);
  };

  // 批量確認帶入退貨
  const handleConfirmReturn = () => {
    if (!useSessionStore.getState().storeName.trim()) {
      showToast('請先在上方選擇登入門市，才能結帳或辦理退貨。', 'warning');
      return;
    }
    const selectedList = Object.values(selectedItems);
    if (selectedList.length === 0) return;

    let successCount = 0;
    for (const entry of selectedList) {
      try {
        if (entry.unlinkedProduct) {
          addUnlinkedReturnItem(
            entry.unlinkedProduct,
            entry.returnQty,
            entry.returnReason,
            entry.restock
          );
        } else if (entry.order) {
          importReturnItem(
            entry.order,
            entry.item,
            entry.returnQty,
            entry.returnReason,
            entry.restock
          );
        }
        successCount++;
      } catch (err: any) {
        showToast(err.message || `品項【${entry.item.name}】帶入退貨失敗`, 'error');
      }
    }

    if (successCount > 0) {
      showToast(`已成功將 ${successCount} 個退貨品項帶入結帳清單`, 'success');
      onClose();
    }
  };

  const handleResetFilters = () => {
    clearProductDebounce();
    setProductKeyword('');
    setProductSearchMode('barcode');
    setStartDateTime('');
    setEndDateTime('');
    setAmountInput('');
    setOrderNumber('');
    setCustomerKeyword('');
    // 清空後回到最近訂單第一頁（帶入的商品條件保留）。
    runSearch(
      buildReturnOrderFilters({
        productKeyword: '',
        startDateTime: '',
        endDateTime: '',
        amountInput: '',
        orderNumber: '',
        customerKeyword: '',
        productId: prefillProductId,
      })
    );
  };

  const selectedEntries = Object.entries(selectedItems);
  const totalSelectedCount = selectedEntries.length;
  const totalSelectedQty = selectedEntries.reduce((sum, [, e]) => sum + e.returnQty, 0);
  const totalRefundAmount = selectedEntries.reduce(
    (sum, [, e]) => sum + e.item.unitPrice * e.returnQty,
    0
  );

  const unlinkedKey = prefillProduct ? `unlinked_${prefillProduct.id}` : '';
  const handleToggleUnlinkedReturn = () => {
    if (!prefillProduct) return;
    if (selectedItems[unlinkedKey]) {
      handleRemoveSelectedItem(unlinkedKey);
      return;
    }
    setSelectedItems({
      ...selectedItems,
      [unlinkedKey]: {
        unlinkedProduct: prefillProduct,
        item: {
          productId: prefillProduct.id,
          sku: prefillProduct.sku,
          name: prefillProduct.name,
          scale: prefillProduct.scale,
          originalPrice: prefillProduct.listPrice,
          unitPrice: prefillProduct.listPrice,
          isManualPrice: false,
          quantity: 9999,
          subtotal: prefillProduct.listPrice,
        },
        returnQty: 1,
        returnReason: '門市退換貨（無原單）',
        restock: false,
      },
    });
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="辦理退換貨（選擇原始售出單據商品）"
      widthClassName="max-w-5xl"
    >
      <div className="space-y-3.5 text-base">
        {/* 搜尋條件過濾列 (排版寬敞不重疊，時間區間與金額欄位分立) */}
        <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-4 space-y-3">
          {/* 第一排：商品條碼/文字搜尋、原單總金額、銷售單號 */}
          <div className="grid grid-cols-12 gap-3 items-end">
            <div className="col-span-12 md:col-span-6">
              <label htmlFor="return-product-keyword" className="mb-1 block text-xs font-semibold text-zinc-300">
                {productSearchMode === 'text' ? '商品品名 / 貨號 (SKU)' : '商品條碼'}
              </label>
              <BarcodeTextSearchInput
                id="return-product-keyword"
                mode={productSearchMode}
                onModeChange={setProductSearchMode}
                barcodePlaceholder="掃描或輸入條碼..."
                textPlaceholder="輸入品名或貨號搜尋..."
                value={productKeyword}
                onChange={handleProductKeywordChange}
                onEnter={() => void fetchOrders()}
              />
            </div>

            <div className="col-span-12 sm:col-span-6 md:col-span-3">
              <label htmlFor="return-order-amount" className="mb-1 block text-xs font-semibold text-zinc-300">
                原單總金額 ($)
              </label>
              <Input
                id="return-order-amount"
                monospace
                placeholder="例如: 7450"
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value.replace(/[^0-9]/g, ''))}
                onKeyDown={(e) => e.key === 'Enter' && fetchOrders()}
              />
            </div>

            <div className="col-span-12 sm:col-span-6 md:col-span-3">
              <label htmlFor="return-order-number" className="mb-1 block text-xs font-semibold text-zinc-400">銷售單號</label>
              <Input
                id="return-order-number"
                monospace
                placeholder="例如: SO-20260825-0076"
                value={orderNumber}
                onChange={(e) => setOrderNumber(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && fetchOrders()}
              />
            </div>
          </div>

          {/* 第二排：原單時間區間 (獨立足夠空間)、會員姓名/電話、操作按鈕 */}
          <div className="grid grid-cols-12 gap-3 items-end pt-2 border-t border-zinc-900">
            <div className="col-span-12 lg:col-span-6">
              <label htmlFor="return-start" className="mb-1 block text-xs font-semibold text-zinc-300">
                原單時間區間 (年月日時分)
              </label>
              <div className="grid grid-cols-2 gap-2 items-center">
                <YmdDateInput
                  id="return-start"
                  kind="datetime-local"
                  aria-label="起始時間"
                  value={startDateTime}
                  onChange={(e) => setStartDateTime(e.target.value)}
                  className="w-full min-w-0 rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-1.5 text-xs text-zinc-100 font-mono focus:border-cyan-400 focus:outline-none"
                  title="起始時間"
                />
                <YmdDateInput
                  id="return-end"
                  kind="datetime-local"
                  aria-label="結束時間"
                  value={endDateTime}
                  onChange={(e) => setEndDateTime(e.target.value)}
                  className="w-full min-w-0 rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-1.5 text-xs text-zinc-100 font-mono focus:border-cyan-400 focus:outline-none"
                  title="結束時間"
                />
              </div>
            </div>

            <div className="col-span-12 sm:col-span-8 lg:col-span-4">
              <label htmlFor="return-customer-keyword" className="mb-1 block text-xs font-semibold text-zinc-400">會員姓名 / 手機電話</label>
              <Input
                id="return-customer-keyword"
                placeholder="例如: 陳冠宇 或 0912..."
                value={customerKeyword}
                onChange={(e) => setCustomerKeyword(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && fetchOrders()}
              />
            </div>

            <div className="col-span-12 sm:col-span-4 lg:col-span-2 flex items-center gap-2">
              <button
                type="button"
                onClick={handleResetFilters}
                disabled={isLoading}
                className="rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800 transition-colors shrink-0 disabled:cursor-not-allowed disabled:opacity-50"
              >
                重置
              </button>
              <Button size="md" variant="primary" onClick={fetchOrders} loading={isLoading} className="font-bold flex-1">
                {isLoading ? '查詢中...' : '查詢'}
              </Button>
            </div>
          </div>
        </div>

        {/* 歷史訂單列表與品項分項勾選 */}
        <div
          className="max-h-[360px] overflow-y-auto space-y-3 pr-1"
          aria-busy={isLoading || undefined}
          data-autoload-root
          data-testid="return-order-list"
        >
          {isLoading ? (
            <div className="flex flex-col items-center justify-center gap-2 py-12 text-zinc-400">
              <Spinner />
              <p className="text-sm">查詢歷史訂單中...</p>
            </div>
          ) : orders.filter(canBeReturnOriginal).length === 0 ? (
            <div className="py-12 text-center text-zinc-500 rounded-xl border border-dashed border-zinc-800">
              <p className="text-sm">查無符合條件之歷史訂單，請調整搜尋條件</p>
            </div>
          ) : (
            orders.filter(canBeReturnOriginal).map((order) => {
              const purchasedLines = order.items.filter(isPurchasedLine);
              const orderHasSelected = purchasedLines.some(
                (item, idx) => !!selectedItems[getReturnOrderItemKey(order, item, idx)]
              );

              return (
                <div
                  key={order.id}
                  className={`rounded-xl border transition-all ${
                    orderHasSelected
                      ? 'border-rose-800/80 bg-rose-950/10 shadow-md ring-1 ring-rose-500/30'
                      : 'border-zinc-800 bg-zinc-900/40 hover:border-zinc-700'
                  }`}
                >
                  {/* 訂單頂部資訊 */}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/80 p-3 bg-zinc-900/60 rounded-t-xl text-xs">
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <span className="font-mono font-bold text-cyan-300 text-sm">{order.orderNumber}</span>
                      <span className="font-mono text-zinc-400">{formatDateTime(order.createdAt)}</span>
                      {order.customerName && (
                        <span className="rounded bg-zinc-800 px-2 py-0.5 text-zinc-200">
                          {order.customerName} ({order.customerPhone})
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-mono font-bold text-zinc-200 text-sm">
                        原單總額 {formatCurrency(order.totalAmount)}
                      </span>
                      {order.status === 'refunded' ? (
                        <Badge color="rose">已全額退款</Badge>
                      ) : order.status === 'partially_refunded' ? (
                        <Badge color="amber">部分已退款</Badge>
                      ) : (
                        <Badge color="emerald">正常完成</Badge>
                      )}
                    </div>
                  </div>

                  {/* 訂單內商品列表 (每個品項獨立選取與設定) */}
                  <div className="divide-y divide-zinc-800/40 p-1.5">
                    {order.items.filter(isPurchasedLine).map((item, idx) => {
                      const key = getReturnOrderItemKey(order, item, idx);
                      const isSelected = !!selectedItems[key];
                      const returned = item.returnedQuantity ?? 0;
                      const remaining = item.quantity - returned;
                      const isSelectable = remaining > 0;

                      return (
                        <div
                          key={key}
                          className={`p-2.5 rounded-lg transition-all ${
                            !isSelectable
                              ? 'opacity-40 bg-zinc-950/20'
                              : isSelected
                              ? 'bg-rose-950/30 border border-rose-600/50'
                              : 'hover:bg-zinc-800/40'
                          }`}
                        >
                          {/* 品項基本列 */}
                          <div className="flex items-center justify-between gap-3">
                            {/* Checkbox 與 品名貨號 */}
                            <div className="flex items-start gap-2.5 flex-1 min-w-0">
                              <input
                                type="checkbox"
                                disabled={!isSelectable}
                                checked={isSelected}
                                onChange={() => handleToggleItem(order, item)}
                                className="mt-1 h-4 w-4 rounded border-zinc-700 bg-zinc-900 text-rose-500 focus:ring-rose-400 cursor-pointer disabled:cursor-not-allowed"
                              />
                              <div
                                className="cursor-pointer flex-1 min-w-0"
                                onClick={() => isSelectable && handleToggleItem(order, item)}
                              >
                                <p className="font-semibold text-zinc-100 text-sm truncate">{item.name}</p>
                                <p className="text-xs text-zinc-400 font-mono">
                                  貨號: <span className="text-zinc-300 font-bold">{item.sku}</span> · 原售單價:{' '}
                                  <span className="text-zinc-200">{formatCurrency(item.unitPrice)}</span>
                                  {item.isManualPrice && <span className="text-amber-400 ml-1 font-sans">(改價)</span>}
                                </p>
                              </div>
                            </div>

                            {/* 數量與操作按鈕 */}
                            <div className="flex items-center gap-4 shrink-0">
                              <div className="text-xs font-mono text-right">
                                <span className="text-zinc-400 block">原購: {item.quantity} 件</span>
                                <span className={remaining > 0 ? 'text-emerald-400 font-bold' : 'text-zinc-500'}>
                                  可退: {remaining} 件
                                </span>
                              </div>

                              <button
                                type="button"
                                disabled={!isSelectable}
                                onClick={() => handleToggleItem(order, item)}
                                className={`rounded px-3 py-1.5 text-xs font-bold transition-all ${
                                  !isSelectable
                                    ? 'bg-zinc-900 text-zinc-600 cursor-not-allowed'
                                    : isSelected
                                    ? 'bg-rose-900 text-rose-100 border border-rose-500 hover:bg-rose-800'
                                    : 'bg-zinc-800 text-zinc-200 hover:bg-zinc-700'
                                }`}
                              >
                                {isSelected ? '✓ 已選取' : '+ 選取品項'}
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })
          )}
          {!isLoading && (
            <LoadMoreFooter
              shown={orders.length}
              total={total}
              hasMore={orders.length < total}
              isLoadingMore={isLoadingMore}
              onLoadMore={loadMore}
              loadMoreFailed={loadMoreFailed}
              unit="張單據"
            />
          )}
          {prefillProduct && !isLoading && (
            <div className="flex justify-center pt-1 pb-2">
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={handleToggleUnlinkedReturn}
                className={
                  selectedItems[unlinkedKey]
                    ? 'border-amber-500 bg-amber-950/60 text-amber-200 hover:bg-amber-900/60 font-bold'
                    : 'font-bold'
                }
              >
                {selectedItems[unlinkedKey] ? '✓ 已選取（不關聯原單）' : '不關聯原單'}
              </Button>
            </div>
          )}
        </div>

        {/* 底部已勾選退貨品項清單列表 (依需求 3：改為完整清單呈現) */}
        {totalSelectedCount > 0 && (
          <div className="rounded-xl border border-rose-600/80 bg-rose-950/40 p-3.5 space-y-3 shadow-lg">
            {/* 列表標題與總計統計 */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rose-900/60 pb-2">
              <div className="flex items-center gap-2">
                <span className="font-bold text-rose-200 text-sm">
                  已勾選退貨品項清單 ({totalSelectedCount} 項，共 {totalSelectedQty} 件商品)
                </span>
                <Badge color="rose">退貨折抵</Badge>
              </div>

              <div className="flex items-center gap-3">
                <span className="text-xs text-rose-300">總退款折抵金額：</span>
                <span className="font-mono text-xl font-extrabold text-rose-300">
                  -{formatCurrency(totalRefundAmount)}
                </span>
              </div>
            </div>

            {/* 已選品項詳細列表 */}
            <div className="max-h-48 overflow-y-auto space-y-2 pr-1 divide-y divide-rose-900/30">
              {selectedEntries.map(([key, entry], idx) => {
                const isUnlinked = Boolean(entry.unlinkedProduct);
                const returned = entry.item.returnedQuantity ?? 0;
                const remaining = isUnlinked ? 9999 : entry.item.quantity - returned;
                const subtotal = entry.item.unitPrice * entry.returnQty;

                return (
                  <div key={key} className="pt-2 first:pt-0 flex flex-wrap items-center justify-between gap-3 text-xs">
                    {/* 品名、貨號與原單號 */}
                    <div className="flex-1 min-w-[240px]">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-mono text-rose-400 font-bold">{idx + 1}.</span>
                        {isUnlinked ? (
                          <span className="rounded bg-amber-900/60 border border-amber-700/60 px-1.5 py-0.2 font-mono text-[11px] font-bold text-amber-200">
                            不關聯原單
                          </span>
                        ) : (
                          <span className="rounded bg-zinc-800 px-1.5 py-0.2 font-mono text-[11px] text-zinc-300">
                            原單: {entry.order?.orderNumber}
                          </span>
                        )}
                        <span className="font-semibold text-rose-100 text-sm">{entry.item.name}</span>
                      </div>
                      <p className="text-[11px] text-rose-300/70 font-mono mt-0.5">
                        {isUnlinked
                          ? `貨號: ${entry.item.sku} · 定價: ${formatCurrency(entry.item.unitPrice)}（帶入後可改價）`
                          : `貨號: ${entry.item.sku} · 原售單價: ${formatCurrency(entry.item.unitPrice)} · 上限: ${remaining} 件`}
                      </p>
                    </div>

                    {/* 退貨參數設定：數量、原因、回庫 */}
                    <div className="flex items-center gap-3 flex-wrap shrink-0">
                      {/* 數量控制（與待結清單一致：輸入框＋上下微調箭頭） */}
                      <div className="flex items-center gap-1">
                        <span className="text-zinc-400 font-medium">退貨數量:</span>
                        <div className="flex items-center rounded-lg border border-rose-800 bg-rose-950 overflow-hidden">
                          <input
                            type="number"
                            min={1}
                            max={remaining}
                            aria-label="退貨數量"
                            value={entry.returnQty}
                            onChange={(e) => handleQtyChange(key, Number(e.target.value) || 1, remaining)}
                            className="w-12 bg-transparent px-1 py-0.5 text-center font-mono text-sm font-bold text-rose-100 focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                          />
                          <div className="flex flex-col border-l border-rose-900 bg-rose-900/60 shrink-0">
                            <button
                              type="button"
                              disabled={entry.returnQty >= remaining}
                              onClick={() => handleQtyChange(key, entry.returnQty + 1, remaining)}
                              className="flex h-4 w-7 items-center justify-center text-[10px] text-rose-200 transition-colors hover:bg-rose-800 disabled:opacity-40"
                              title="增加退貨數量 (+1)"
                            >
                              ▲
                            </button>
                            <button
                              type="button"
                              disabled={entry.returnQty <= 1}
                              onClick={() => handleQtyChange(key, entry.returnQty - 1, remaining)}
                              className="flex h-4 w-7 items-center justify-center border-t border-rose-900 text-[10px] text-rose-200 transition-colors hover:bg-rose-800 disabled:opacity-40"
                              title="減少退貨數量 (-1)"
                            >
                              ▼
                            </button>
                          </div>
                        </div>
                      </div>

                      {/* 退貨原因 */}
                      <div className="flex items-center gap-1">
                        <input
                          type="text"
                          aria-label="退貨原因"
                          value={entry.returnReason}
                          onChange={(e) => handleReasonChange(key, e.target.value)}
                          placeholder="退貨原因..."
                          className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-xs text-zinc-100 w-28 focus:border-rose-400 focus:outline-none"
                        />
                      </div>

                      {/* 回庫勾選 */}
                      <label className="flex items-center gap-2 rounded-md px-2 py-1 text-sm font-medium text-zinc-200 hover:bg-rose-900/30 cursor-pointer select-none transition-colors">
                        <input
                          type="checkbox"
                          checked={entry.restock}
                          onChange={(e) => handleRestockToggle(key, e.target.checked)}
                          className="h-5 w-5 rounded border-zinc-600 bg-zinc-900 text-rose-500 accent-rose-500 focus:ring-rose-400 cursor-pointer"
                        />
                        <span>回補至門市現貨</span>
                      </label>

                      {/* 小計折抵金額 */}
                      <div className="w-20 text-right font-mono font-bold text-rose-300 text-sm">
                        -{formatCurrency(subtotal)}
                      </div>

                      {/* 移除單項按鈕 */}
                      <button
                        type="button"
                        onClick={() => handleRemoveSelectedItem(key)}
                        className="text-zinc-400 hover:text-rose-400 p-1 text-sm transition-colors"
                        title="取消此品項退貨"
                      >
                        ✕
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* 底部操作按鈕 */}
            <div className="flex items-center justify-between gap-3 pt-2 border-t border-rose-900/60">
              <button
                type="button"
                onClick={() => setSelectedItems({})}
                className="text-xs text-zinc-400 hover:text-zinc-200 underline"
              >
                ✕ 清空全部已選 ({totalSelectedCount} 項)
              </button>

              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={onClose}
                  className="text-zinc-400 hover:text-zinc-200"
                >
                  取消
                </Button>

                <Button
                  size="md"
                  variant="danger"
                  onClick={handleConfirmReturn}
                  className="font-bold px-5 text-sm"
                >
                  ↩️ 確認帶入退貨清單 ({totalSelectedCount} 項，折抵 -{formatCurrency(totalRefundAmount)})
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}

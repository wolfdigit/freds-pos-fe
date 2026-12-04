import { useState, useEffect, useMemo, useRef } from 'react';
import { Modal } from '@/components/common/Modal';
import { Button } from '@/components/common/Button';
import { Input } from '@/components/common/Input';
import { Spinner } from '@/components/feedback/Spinner';
import { useToastStore } from '@/components/feedback/toastStore';
import { formatCurrency } from '@/utils/currency';
import { formatLoginStoreQuantity, inventoryQuantity, isDelistedProduct, type Product } from '@/types/product';
import { Badge } from '@/components/common/Badge';
import type { InventoryItemAdjustment } from '@/types/inventory';
import { productService } from '@/services';
import { useLocations } from '@/features/inventory/hooks/useLocations';
import {
  PRODUCT_DETAIL_LOCATION_ROLES,
  formatFeaturedLocationRoles,
  resolveFeaturedLocations,
  type FeaturedLocationRole,
} from '@/features/inventory/featuredLocations';
import {
  applySavedQuantities,
  buildInventoryAdjustment,
  formatLiveNetSummary,
  parseNonNegativeInt,
} from '@/features/inventory/stockAdjustment';
import { resolveLocationDisplayName } from '@/utils/locationName';
import { useSessionStore } from '@/store/sessionStore';
import { useUiStore } from '@/store/uiStore';

const DETAIL_ROLE_LABELS: Record<FeaturedLocationRole, string> = {
  storeSale: '門市可售',
  storePreorder: '門市預購保留',
  storeReturned: '門市退貨',
  systemCompany: '系統總倉',
  systemPreorder: '系統預購保留',
  systemReturned: '系統退貨',
};

interface ProductDetailModalProps {
  open: boolean;
  product: Product | null;
  allProducts?: Product[];
  onClose: () => void;
  onAddToCart?: (product: Product) => void;
  onEdit?: (product: Product) => void;
  /** 庫存頁傳入後出現「下架」（已下架的商品是「重新上架」）。呼叫端自己確認並送出。 */
  onToggleListing?: (product: Product) => void;
  onViewLogs?: (product: Product) => void;
  /** 庫存頁傳入後，庫存狀況標題列出現調撥；結帳頁不傳，按鈕不會出現。 */
  onTransfer?: (product: Product) => void;
  showAddToCart?: boolean;
  zIndexClassName?: string;
  /**
   * 只有庫存管理頁傳 true。預設（含結帳頁）維持唯讀，不出現庫存輸入、原因欄或存檔按鈕。
   */
  allowStockEdit?: boolean;
  /** 這一筆商品的庫存存檔成功後，讓呼叫端重新載入清單。 */
  onStockSaved?: (adjustments: InventoryItemAdjustment[]) => void;
  /**
   * 用來決定主要據點的門市。庫存頁傳目前選取的門市；
   * 未傳、空白時改用登入門市（結帳頁、全部商品、其他呼叫端）。
   */
  focusStoreName?: string | null;
}

export function ProductDetailModal({
  open,
  product,
  allProducts,
  onClose,
  onAddToCart,
  onEdit,
  onToggleListing,
  onViewLogs,
  onTransfer,
  showAddToCart = true,
  zIndexClassName,
  allowStockEdit = false,
  onStockSaved,
  focusStoreName,
}: ProductDetailModalProps) {
  const loginStoreName = useSessionStore((s) => s.storeName);
  const featuredStoreName = (focusStoreName ?? '').trim() || loginStoreName;
  const navigateToProductLogs = useUiStore((s) => s.navigateToProductLogs);
  const showToast = useToastStore((s) => s.showToast);
  // 結帳頁一直掛著這個視窗；打開時才讀庫存地點，不在每次進結帳頁時多打一次 API。
  const { locations, isLoading: locationsLoading } = useLocations({ enabled: open });
  const [activeProduct, setActiveProduct] = useState<Product | null>(product);
  const [siblingProducts, setSiblingProducts] = useState<Product[]>([]);
  const [siblingsLoading, setSiblingsLoading] = useState(false);
  const [draftQty, setDraftQty] = useState<Record<string, number>>({});
  const [stockReason, setStockReason] = useState('');
  const [isSavingStock, setIsSavingStock] = useState(false);
  const stockSaveLock = useRef(false);
  const stockDraftProductId = useRef<string | null>(null);

  const featuredLocations = useMemo(
    () => resolveFeaturedLocations(locations, featuredStoreName, PRODUCT_DETAIL_LOCATION_ROLES),
    [locations, featuredStoreName]
  );
  const featuredIds = useMemo(
    () => new Set(featuredLocations.map((entry) => entry.location.id)),
    [featuredLocations]
  );

  // 主要地點用輸入框，再加上 useLocations() 裡其他地點，讓每一個據點都能改。
  const editableLocations = useMemo(() => {
    if (!allowStockEdit || !activeProduct) return [];
    const featured = featuredLocations.map((entry) => ({
      id: entry.location.id,
      name: entry.location.name,
      roles: entry.roles,
    }));
    const seen = new Set(featured.map((entry) => entry.id));
    const others = locations
      .filter((location) => !seen.has(location.id))
      .map((location) => {
        seen.add(location.id);
        return { id: location.id, name: location.name, roles: [] as FeaturedLocationRole[] };
      });
    const extras = activeProduct.inventories
      .filter((row) => row.location && !seen.has(row.location))
      .map((row) => ({
        id: row.location,
        name: resolveLocationDisplayName(row.location, locations, row.locationName),
        roles: [] as FeaturedLocationRole[],
      }));
    return [...featured, ...others, ...extras];
  }, [allowStockEdit, activeProduct, featuredLocations, locations]);

  useEffect(() => {
    setActiveProduct(product);
  }, [product]);

  // 換貨號（含同條碼下拉）時，草稿回到該貨號已存檔的數量。地點清單晚到時只補尚未出現的欄位。
  useEffect(() => {
    if (!allowStockEdit || !activeProduct) {
      stockDraftProductId.current = null;
      return;
    }
    const switched = stockDraftProductId.current !== activeProduct.id;
    stockDraftProductId.current = activeProduct.id;
    if (switched) {
      const next: Record<string, number> = {};
      for (const loc of editableLocations) next[loc.id] = inventoryQuantity(activeProduct, loc.id);
      setDraftQty(next);
      setStockReason('');
      return;
    }
    setDraftQty((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const loc of editableLocations) {
        if (next[loc.id] === undefined) {
          next[loc.id] = inventoryQuantity(activeProduct, loc.id);
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [allowStockEdit, activeProduct, editableLocations]);

  useEffect(() => {
    if (!open || !activeProduct) {
      setSiblingProducts([]);
      setSiblingsLoading(false);
      return;
    }

    if (activeProduct.barcode) {
      if (allProducts && allProducts.length > 0) {
        const siblings = allProducts.filter(
          (p) => p.barcode === activeProduct.barcode && p.barcode !== ''
        );
        setSiblingProducts(siblings);
        setSiblingsLoading(false);
      } else {
        // 若未傳入 allProducts，用條碼完全相符查詢同條碼商品
        let cancelled = false;
        setSiblingsLoading(true);
        productService
          .getProductsByBarcode(activeProduct.barcode)
          .then((res) => {
            if (cancelled) return;
            const siblings = res.filter((p) => p.barcode === activeProduct.barcode);
            if (siblings.length > 1) {
              setSiblingProducts(siblings);
            } else {
              setSiblingProducts([activeProduct]);
            }
          })
          .catch((err) => {
            console.error(err);
            if (!cancelled) setSiblingProducts([activeProduct]);
          })
          .finally(() => {
            if (!cancelled) setSiblingsLoading(false);
          });
        return () => {
          cancelled = true;
        };
      }
    } else {
      setSiblingProducts([activeProduct]);
      setSiblingsLoading(false);
    }
  }, [open, activeProduct?.barcode, allProducts]);

  if (!activeProduct) return null;

  const currentProduct = activeProduct;
  const sellable = currentProduct.loginStoreQuantity;
  const preorderQty = currentProduct.loginStorePreorderQuantity;
  const returnedQty = currentProduct.loginStoreReturnedQuantity;
  const sellableKnown = typeof sellable === 'number';
  // 同條碼清單只有上架中的商品；已下架的商品自己也要在選單裡。
  const siblingOptions = siblingProducts.some((p) => p.id === currentProduct.id)
    ? siblingProducts
    : [currentProduct, ...siblingProducts];
  const hasMultipleSkus = siblingOptions.length > 1;
  const delisted = isDelistedProduct(currentProduct);
  const otherInventories = currentProduct.inventories.filter((row) => !featuredIds.has(row.location));
  const featuredGridClass =
    featuredLocations.length === 1
      ? 'grid-cols-1'
      : featuredLocations.length === 2 || featuredLocations.length === 4
        ? 'grid-cols-2'
        : 'grid-cols-2 sm:grid-cols-3';
  const editGridClass = editableLocations.length <= 1 ? 'grid-cols-1' : 'grid-cols-2 sm:grid-cols-3';
  const stockDirty = editableLocations.some((loc) => {
    const saved = inventoryQuantity(currentProduct, loc.id);
    return (draftQty[loc.id] ?? saved) !== saved;
  });
  const pendingAdjustment = allowStockEdit
    ? buildInventoryAdjustment(currentProduct, draftQty, locations)
    : null;
  const liveSummary = pendingAdjustment ? formatLiveNetSummary(pendingAdjustment.changes) : null;
  const netDiff = pendingAdjustment?.changes.reduce((sum, change) => sum + change.diff, 0) ?? 0;
  const projectedTotal = currentProduct.totalInventory + netDiff;
  const projectedClass =
    liveSummary?.tone === 'increase'
      ? 'text-emerald-300'
      : liveSummary?.tone === 'decrease'
        ? 'text-rose-300'
        : 'text-amber-200';

  const handleResetStock = () => {
    const next: Record<string, number> = {};
    for (const loc of editableLocations) next[loc.id] = inventoryQuantity(currentProduct, loc.id);
    setDraftQty(next);
    setStockReason('');
  };

  const handleSaveStock = async () => {
    if (stockSaveLock.current || !stockDirty) return;
    const adjustment = buildInventoryAdjustment(currentProduct, draftQty, locations);
    if (!adjustment) return;
    stockSaveLock.current = true;
    setIsSavingStock(true);
    try {
      const trimmed = stockReason.trim();
      await productService.batchAdjustStock({
        adjustments: [adjustment],
        ...(trimmed ? { note: trimmed } : {}),
      });
      const updated = applySavedQuantities(currentProduct, draftQty, locations);
      setStockReason('');
      setActiveProduct(updated);
      setSiblingProducts((rows) => rows.map((row) => (row.id === updated.id ? updated : row)));
      showToast(`已更新 ${updated.sku} 的庫存`, 'success');
      onStockSaved?.([adjustment]);
    } catch (err) {
      console.error(err);
      showToast('庫存異動儲存失敗，請重試', 'error');
    } finally {
      stockSaveLock.current = false;
      setIsSavingStock(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="商品詳細資訊"
      widthClassName="max-w-2xl"
      zIndexClassName={zIndexClassName}
    >
      <div className="space-y-4 text-base text-zinc-200">
        {/* 頂部廠牌與名稱 */}
        <div>
          <div className="flex items-center gap-2 mb-1.5">
            <span className="rounded bg-zinc-800 px-2.5 py-0.5 text-sm font-bold text-zinc-200">
              {currentProduct.brand}
            </span>
            <span className="rounded bg-zinc-800/80 px-2 py-0.5 text-xs text-zinc-400 font-mono">
              {currentProduct.scale}
            </span>
            {delisted && <Badge color="rose">已下架</Badge>}
          </div>
          <h3 className="text-xl font-bold text-zinc-100">{currentProduct.name}</h3>
          {siblingsLoading && (
            <div className="mt-2 flex items-center gap-2 text-sm text-zinc-400">
              <Spinner size="sm" />
              <span>載入同條碼貨號中...</span>
            </div>
          )}
        </div>

        {/* 同條碼多貨號切換下拉選單 (依需求 6) */}
        {hasMultipleSkus && (
          <div className="rounded-xl border border-cyan-800/60 bg-cyan-950/30 p-3 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="text-cyan-300 font-bold text-sm">同條碼其他貨號：</span>
              <span className="text-xs text-zinc-400 font-mono">
                (條碼: {currentProduct.barcode})
              </span>
            </div>
            <select
              value={currentProduct.id}
              onChange={(e) => {
                const target = siblingProducts.find((p) => p.id === e.target.value);
                if (target) setActiveProduct(target);
              }}
              className="rounded-lg border border-cyan-600/80 bg-zinc-900 px-3 py-1.5 text-sm font-mono font-bold text-cyan-200 focus:border-cyan-400 focus:outline-none"
            >
              {siblingOptions.map((p) => (
                <option key={p.id} value={p.id}>
                  [{p.sku}]{isDelistedProduct(p) ? '［已下架］' : ''} {p.spec ? `${p.spec} - ` : ''}
                  {formatCurrency(p.listPrice)}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* 貨號、條碼、規格與備註 (左右兩欄對齊) */}
        <div className="grid grid-cols-2 gap-3.5 rounded-lg border border-zinc-800 bg-zinc-950/60 p-3.5 font-mono text-base">
          <div>
            <span className="text-zinc-500 text-xs block">貨號 (SKU)</span>
            <span className="font-bold text-zinc-200 text-base">{currentProduct.sku}</span>
          </div>
          <div>
            <span className="text-zinc-500 text-xs block">國際條碼 (Barcode)</span>
            <span className="font-bold text-zinc-200 text-base">{currentProduct.barcode || '無'}</span>
          </div>
          <div>
            <span className="text-zinc-500 text-xs block">規格</span>
            <span className="text-zinc-200 font-sans text-sm block truncate" title={currentProduct.spec}>
              {currentProduct.spec || '未填寫特定規格'}
            </span>
          </div>
          <div>
            <span className="text-zinc-500 text-xs block">備註</span>
            <span className="text-zinc-300 font-sans text-sm block truncate" title={currentProduct.note}>
              {currentProduct.note || '-'}
            </span>
          </div>
        </div>

        {/* 價格設定 */}
        <div className="rounded-lg border border-cyan-900/40 bg-cyan-950/20 p-3.5 flex items-end justify-between gap-3">
          <div>
            <span className="text-zinc-400 text-xs block font-mono">門市定價</span>
            <span className="font-mono text-3xl font-extrabold text-cyan-300">
              {formatCurrency(currentProduct.listPrice)}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {onToggleListing && (
              <Button
                type="button"
                variant="secondary"
                size="md"
                onClick={() => {
                  onToggleListing(currentProduct);
                  onClose();
                }}
                className={
                  delisted
                    ? 'text-sm font-semibold text-emerald-300 border-emerald-700/60 hover:bg-emerald-950/40'
                    : 'text-sm font-semibold text-rose-300 border-rose-700/60 hover:bg-rose-950/40'
                }
              >
                {delisted ? '重新上架' : '下架'}
              </Button>
            )}
            {onEdit && (
              <Button
                type="button"
                variant="secondary"
                size="md"
                onClick={() => {
                  onEdit(currentProduct);
                  onClose();
                }}
                className="text-sm font-semibold text-cyan-300 border-cyan-700/60 hover:bg-cyan-950/40"
              >
                編輯商品資訊
              </Button>
            )}
          </div>
        </div>

        {/* 庫存分佈狀況 (依需求 8：主要顯示各位置數量、可現售數量；總庫存為次要資訊) */}
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-bold text-zinc-300">庫存狀況</h4>
            <div className="flex flex-wrap items-center justify-end gap-2">
              {liveSummary && (
                <div
                  data-testid="stock-net-summary"
                  className={`inline-flex max-w-full flex-wrap items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-bold ${
                    liveSummary.tone === 'increase'
                      ? 'border-emerald-500/50 bg-emerald-950/50 text-emerald-300'
                      : liveSummary.tone === 'decrease'
                        ? 'border-rose-500/50 bg-rose-950/50 text-rose-300'
                        : 'border-amber-500/50 bg-amber-950/40 text-amber-200'
                  }`}
                >
                  <span className="font-mono">{liveSummary.text}</span>
                </div>
              )}
              {onTransfer && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    onTransfer(currentProduct);
                    onClose();
                  }}
                  className="shrink-0 text-sm font-semibold text-zinc-100 border-zinc-600 hover:bg-zinc-800"
                >
                  ⇄ 調撥
                </Button>
              )}
              <span className="text-xs font-mono text-zinc-400" data-testid="stock-total-line">
                全據點合計{' '}
                {liveSummary ? (
                  <>
                    <strong className="text-zinc-400">{currentProduct.totalInventory} 台</strong>
                    <span className="mx-1 text-zinc-500">→</span>
                    <strong className={projectedClass}>{projectedTotal} 台</strong>
                  </>
                ) : (
                  <strong className="text-zinc-200">{currentProduct.totalInventory} 台</strong>
                )}
              </span>
            </div>
          </div>

          {/* 庫存頁可改各地點數量；其他頁面（含結帳）維持唯讀。讀取庫存地點時先顯示讀取中。 */}
          {allowStockEdit ? (
            locationsLoading && locations.length === 0 ? (
              <div className="flex items-center justify-center gap-2 rounded-xl border border-zinc-800 bg-zinc-950 p-3 text-sm text-zinc-400">
                <Spinner size="sm" />
                讀取中
              </div>
            ) : editableLocations.length > 0 ? (
              <div className={`grid ${editGridClass} gap-2.5 font-mono`}>
                {editableLocations.map((loc) => {
                  const isStoreSale = loc.roles.includes('storeSale');
                  const roleLabel =
                    loc.roles.length > 0
                      ? formatFeaturedLocationRoles(loc.roles, DETAIL_ROLE_LABELS)
                      : '其他據點';
                  const saved = inventoryQuantity(currentProduct, loc.id);
                  const qty = draftQty[loc.id] ?? saved;
                  const diff = qty - saved;
                  return (
                    <div
                      key={loc.id}
                      className={
                        isStoreSale
                          ? 'min-w-0 rounded-xl border border-emerald-800/80 bg-emerald-950/30 p-3 ring-1 ring-emerald-500/30'
                          : 'min-w-0 rounded-xl border border-zinc-800 bg-zinc-950 p-3'
                      }
                    >
                      <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 text-left">
                        <span
                          className={`min-w-0 max-w-full truncate text-base font-bold ${isStoreSale ? 'text-emerald-200' : 'text-zinc-100'}`}
                          title={loc.name}
                        >
                          {loc.name}
                        </span>
                        <span
                          className={`min-w-0 max-w-full truncate text-sm ${isStoreSale ? 'text-emerald-300/90' : 'text-zinc-400'}`}
                          title={roleLabel}
                        >
                          {roleLabel}
                        </span>
                      </div>
                      <label className="flex items-center justify-center gap-2">
                        <input
                          type="number"
                          min={0}
                          step={1}
                          inputMode="numeric"
                          aria-label={`${loc.name} 庫存`}
                          value={qty}
                          disabled={isSavingStock}
                          onChange={(e) => {
                            const next = parseNonNegativeInt(e.target.value);
                            setDraftQty((prev) => ({ ...prev, [loc.id]: next }));
                          }}
                          className={`w-24 rounded-lg border bg-zinc-900 px-2 py-1.5 text-center font-mono text-xl font-bold tabular-nums focus:border-cyan-400 focus:outline-none focus:ring-2 focus:ring-cyan-400 ${
                            diff > 0
                              ? 'border-emerald-500 text-emerald-300'
                              : diff < 0
                                ? 'border-rose-500 text-rose-300'
                                : 'border-zinc-700 text-zinc-100'
                          }`}
                        />
                        <span className="text-sm text-zinc-400">台</span>
                      </label>
                      <div className="mt-1 flex h-5 items-center justify-center">
                        {diff !== 0 && (
                          <span
                            className={`font-mono text-sm font-bold ${diff > 0 ? 'text-emerald-400' : 'text-rose-400'}`}
                          >
                            {diff > 0 ? `+${diff}` : diff}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-500">
                尚無可調整的庫存地點
              </p>
            )
          ) : locationsLoading && featuredLocations.length === 0 ? (
            <div className="flex items-center justify-center gap-2 rounded-xl border border-zinc-800 bg-zinc-950 p-3 text-sm text-zinc-400">
              <Spinner size="sm" />
              讀取中
            </div>
          ) : featuredLocations.length > 0 ? (
            <div className={`grid ${featuredGridClass} gap-2.5 text-center font-mono`}>
              {featuredLocations.map((entry) => {
                const isStoreSale = entry.roles.includes('storeSale');
                const roleLabel = formatFeaturedLocationRoles(entry.roles, DETAIL_ROLE_LABELS);
                const qty = inventoryQuantity(currentProduct, entry.location.id);
                return (
                  <div
                    key={entry.location.id}
                    className={
                      isStoreSale
                        ? 'min-w-0 rounded-xl border border-emerald-800/80 bg-emerald-950/30 p-3 ring-1 ring-emerald-500/30'
                        : 'min-w-0 rounded-xl border border-zinc-800 bg-zinc-950 p-3'
                    }
                  >
                    <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 text-left">
                      <span
                        className={`min-w-0 max-w-full truncate text-base font-bold ${isStoreSale ? 'text-emerald-200' : 'text-zinc-100'}`}
                        title={entry.location.name}
                      >
                        {entry.location.name}
                      </span>
                      <span
                        className={`min-w-0 max-w-full truncate text-sm ${isStoreSale ? 'text-emerald-300/90' : 'text-zinc-400'}`}
                        title={roleLabel}
                      >
                        {roleLabel}
                      </span>
                    </div>
                    <span
                      className={`text-2xl font-extrabold ${
                        isStoreSale ? (qty > 0 ? 'text-emerald-300' : 'text-amber-400') : 'text-zinc-200'
                      }`}
                    >
                      {qty} 台
                    </span>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-2.5 text-center font-mono">
              <div className="rounded-xl border border-emerald-800/80 bg-emerald-950/30 p-3 ring-1 ring-emerald-500/30">
                <span className="text-xs text-emerald-300 font-bold block mb-1">門市可售</span>
                <span className={`text-2xl font-extrabold ${sellableKnown && sellable > 0 ? 'text-emerald-300' : sellableKnown ? 'text-amber-400' : 'text-zinc-400'}`}>
                  {sellableKnown ? `${sellable} 台` : '—'}
                </span>
              </div>
              <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-3">
                <span className="text-xs text-zinc-400 block mb-1">門市預購保留</span>
                <span className="text-2xl font-bold text-zinc-200">
                  {formatLoginStoreQuantity(preorderQty)}{typeof preorderQty === 'number' ? ' 台' : ''}
                </span>
              </div>
              <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-3">
                <span className="text-xs text-zinc-400 block mb-1">門市退貨</span>
                <span className="text-2xl font-bold text-zinc-200">
                  {formatLoginStoreQuantity(returnedQty)}{typeof returnedQty === 'number' ? ' 台' : ''}
                </span>
              </div>
            </div>
          )}

          {/* 其他地點保留小字列出（編輯模式已改成輸入框，不再重複） */}
          {!allowStockEdit && otherInventories.length > 0 && (
            <div className="flex flex-wrap gap-2 text-xs font-mono text-zinc-400">
              {otherInventories.map((row) => (
                <span key={row.location} className="rounded border border-zinc-800 bg-zinc-950 px-2 py-1">
                  {row.locationName} {row.quantity}
                </span>
              ))}
            </div>
          )}
        </div>

        {allowStockEdit && (
          <div className="flex items-center gap-2">
            <Input
              id="product-stock-reason"
              aria-label="異動原因"
              value={stockReason}
              onChange={(e) => setStockReason(e.target.value)}
              placeholder="異動原因（例如：盤點調整、損壞報廢...）"
              disabled={isSavingStock}
              className="min-w-0 flex-1"
            />
            <Button
              type="button"
              variant="ghost"
              size="md"
              onClick={handleResetStock}
              disabled={isSavingStock || !stockDirty}
              className="shrink-0"
            >
              重設
            </Button>
            <Button
              type="button"
              variant="primary"
              size="md"
              onClick={() => void handleSaveStock()}
              disabled={!stockDirty}
              loading={isSavingStock}
              className="shrink-0"
            >
              儲存庫存異動
            </Button>
          </div>
        )}

        {/* 彈窗底部操作按鈕 */}
        <div className="flex flex-wrap justify-end gap-3 pt-2">
          <Button
            variant="secondary"
            size="md"
            onClick={() => {
              if (onViewLogs) {
                onViewLogs(currentProduct);
              } else {
                navigateToProductLogs({
                  id: currentProduct.id,
                  sku: currentProduct.sku,
                  name: currentProduct.name,
                });
              }
              onClose();
            }}
            className="text-sm font-semibold text-amber-300 border-amber-700/60 hover:bg-amber-950/40"
          >
            查看此商品異動紀錄
          </Button>
          <Button variant="ghost" size="md" onClick={onClose} className="text-sm">
            關閉
          </Button>
          {showAddToCart && onAddToCart && (
            <Button
              variant="primary"
              size="md"
              onClick={() => {
                onAddToCart(currentProduct);
                onClose();
              }}
              className="text-sm font-bold"
            >
              加入待結清單 ({currentProduct.sku})
            </Button>
          )}
        </div>
      </div>
    </Modal>
  );
}

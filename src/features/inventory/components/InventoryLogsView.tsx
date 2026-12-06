import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { InventoryItemAdjustment, InventoryLog, InventoryLogCategoryFilter } from '@/types/inventory';
import type { Product } from '@/types/product';
import { productService } from '@/services';
import { useToastStore } from '@/components/feedback/toastStore';
import { useLocations } from '../hooks/useLocations';
import {
  locationsForLogStoreFilter,
  logStoreButtons,
  logStoreKey,
  logExportParams,
  useInventoryLogs,
  type DatePreset,
  type LogStoreFilter,
} from '../hooks/useInventoryLogs';
import { useStoreChoices } from '@/hooks/useStoreChoices';
import { AutoLoadSentinel } from '@/components/common/AutoLoadSentinel';
import { LoadMoreFooter } from '@/components/common/LoadMoreFooter';
import { Button } from '@/components/common/Button';
import { BarcodeTextSearchInput, type DualSearchMode } from '@/components/common/BarcodeTextSearchInput';
import { ExportCsvButton } from '@/components/common/ExportCsvButton';
import { Spinner } from '@/components/feedback/Spinner';
import { StockAdjustmentReceiptModal } from './StockAdjustmentReceiptModal';
import { ProductDetailModal } from '@/features/checkout/components/ProductDetailModal';
import { ProductEditModal } from './ProductEditModal';
import { formatReceiptDateTime } from '@/utils/date';
import { orderLocationsForStore } from '../locationOrder';
import { logTransferRouteLabel } from '../inventoryLogDisplay';
import { InventoryLogItemsTable } from './InventoryLogItemsTable';

const CATEGORY_OPTIONS: { value: InventoryLogCategoryFilter; label: string }[] = [
  { value: 'all', label: '全部類型' },
  { value: 'receipt', label: '進貨單' },
  { value: 'adjustment', label: '庫存調整 / 調撥' },
  { value: 'checkout', label: '銷售 / 退貨' },
  { value: 'import', label: '匯入' },
];

const DATE_PRESETS: { value: Exclude<DatePreset, 'custom'>; label: string }[] = [
  { value: 'all', label: '不限日期' },
  { value: 'today', label: '今天' },
  { value: '7d', label: '近 7 天' },
  { value: '30d', label: '近 30 天' },
];

function sourceBadge(log: InventoryLog): { label: string; className: string } {
  if (log.sourceType === 'receipt') {
    return {
      label: '進貨入庫',
      className: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40',
    };
  }
  if (log.sourceType === 'import') {
    return {
      label: '匯入',
      className: 'bg-sky-500/15 text-sky-300 border-sky-500/40',
    };
  }
  if (log.sourceType === 'transfer') {
    return {
      label: '庫存調撥',
      className: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/40',
    };
  }
  if (log.sourceType === 'checkout_order') {
    if (log.totalQtyChange > 0) {
      return {
        label: '結帳退貨',
        className: 'bg-rose-500/15 text-rose-300 border-rose-500/40',
      };
    }
    return {
      label: '結帳銷售',
      className: 'bg-violet-500/15 text-violet-300 border-violet-500/40',
    };
  }
  const isPureTransfer =
    log.totalQtyChange === 0 &&
    log.items.length > 0 &&
    log.items.every((it) => it.changes.length === 2 && it.changes[0].diff + it.changes[1].diff === 0);
  if (isPureTransfer) {
    return {
      label: '跨點調撥',
      className: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/40',
    };
  }
  return {
    label: '庫存調整',
    className: 'bg-amber-500/15 text-amber-300 border-amber-500/40',
  };
}

interface InventoryLogsViewProps {
  enabled: boolean;
}

function logScopeCopy(filter: LogStoreFilter): string {
  return filter.kind === 'all'
    ? '顯示所有門市的庫存異動紀錄（含公司總倉、後方倉庫間調撥與進貨）'
    : `顯示涉及「${filter.storeName}」綁定庫存點（可售／退貨／預購保留）的異動紀錄`;
}

/** 門市篩選旁的說明。滑過或點擊打開，點外面或 Esc 關閉；打開時不把焦點移進彈層。 */
function LogScopeInfo({ filter, onShowAll }: { filter: LogStoreFilter; onShowAll: () => void }) {
  const [open, setOpen] = useState(false);
  const [box, setBox] = useState<{ top: number; left: number } | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const pinned = useRef(false);
  const closeTimer = useRef<number | null>(null);

  const place = () => {
    const rect = buttonRef.current?.getBoundingClientRect();
    if (!rect) return;
    const width = 320;
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
    setBox({ top: rect.bottom + 6, left });
  };

  const cancelClose = () => {
    if (closeTimer.current != null) {
      window.clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
  };

  const scheduleClose = () => {
    if (pinned.current) return;
    cancelClose();
    closeTimer.current = window.setTimeout(() => {
      closeTimer.current = null;
      if (!pinned.current) setOpen(false);
    }, 180);
  };

  const showFromHover = () => {
    cancelClose();
    place();
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target && (buttonRef.current?.contains(target) || popoverRef.current?.contains(target))) return;
      pinned.current = false;
      setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      pinned.current = false;
      setOpen(false);
    };
    const onReflow = () => place();
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onReflow);
    window.addEventListener('scroll', onReflow, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onReflow);
      window.removeEventListener('scroll', onReflow, true);
    };
  }, [open]);

  useEffect(() => () => cancelClose(), []);

  return (
    <div className="relative shrink-0">
      <button
        ref={buttonRef}
        type="button"
        aria-label="庫存異動範圍說明"
        aria-expanded={open}
        aria-controls={open ? 'inventory-logs-scope-popover' : undefined}
        onMouseEnter={showFromHover}
        onMouseLeave={scheduleClose}
        onClick={() => {
          setOpen((current) => {
            const next = !current;
            pinned.current = next;
            if (next) place();
            return next;
          });
        }}
        className="inline-flex h-7 w-7 items-center justify-center rounded-md border-0 bg-transparent p-0 text-base leading-none transition-colors hover:bg-zinc-800/80"
      >
        <span aria-hidden="true">{'\u2139\uFE0F'}</span>
      </button>
      {open &&
        box &&
        createPortal(
          <div
            ref={popoverRef}
            id="inventory-logs-scope-popover"
            role="dialog"
            aria-label="庫存異動範圍說明"
            data-testid="inventory-logs-scope-hint"
            onMouseEnter={cancelClose}
            onMouseLeave={scheduleClose}
            style={{ position: 'fixed', top: box.top, left: box.left, zIndex: 80, width: 320 }}
            className="rounded-lg border border-cyan-800/50 bg-zinc-950 px-3 py-2 text-left text-sm text-cyan-100 shadow-xl"
          >
            <p>{logScopeCopy(filter)}</p>
            {filter.kind === 'store' && (
              <button
                type="button"
                onClick={() => {
                  onShowAll();
                  pinned.current = false;
                  setOpen(false);
                }}
                className="mt-1 text-xs font-semibold text-cyan-300 underline hover:text-cyan-200"
              >
                切至「所有門市」查看純倉庫間調撥 →
              </button>
            )}
          </div>,
          document.body
        )}
    </div>
  );
}

export function InventoryLogsView({ enabled }: InventoryLogsViewProps) {
  const { locations } = useLocations({ enabled });
  const { stores } = useStoreChoices();
  const {
    loginStoreName,
    storeFilter,
    setStoreFilter,
    category,
    setCategory,
    includeCheckout,
    setIncludeCheckout,
    locationId,
    setLocationId,
    keyword,
    setKeyword,
    startDate,
    endDate,
    datePreset,
    applyDatePreset,
    updateStartDate,
    updateEndDate,
    targetProduct,
    clearTargetProduct,
    queryParams,
    resetFilters,
    logs,
    total,
    hasMore,
    isLoading,
    isLoadingMore,
    loadMoreFailed,
    loadMore,
    reload,
  } = useInventoryLogs(enabled);

  const storeButtons = useMemo(
    () => logStoreButtons(stores, loginStoreName),
    [stores, loginStoreName]
  );
  const focusStore = storeFilter.kind === 'store' ? storeFilter.storeName : loginStoreName || null;
  const orderedLocations = useMemo(
    () => orderLocationsForStore(locations, focusStore),
    [locations, focusStore]
  );

  const filterLocations = useMemo(
    () => locationsForLogStoreFilter(locations, storeFilter, stores),
    [locations, storeFilter, stores]
  );

  useEffect(() => {
    if (!locationId) return;
    if (!filterLocations.some((loc) => loc.id === locationId)) {
      setLocationId('');
    }
  }, [filterLocations, locationId, setLocationId]);

  // 記錄手動折疊／展開：所有單據預設展開，可點單頭收合
  const [toggledIds, setToggledIds] = useState<Record<string, boolean>>({});
  const [logSearchMode, setLogSearchMode] = useState<DualSearchMode>(() =>
    keyword && /[^0-9]/.test(keyword) ? 'text' : 'barcode'
  );
  const [tallyTarget, setTallyTarget] = useState<InventoryLog | null>(null);
  const [detailProduct, setDetailProduct] = useState<Product | null>(null);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [loadingProductId, setLoadingProductId] = useState<string | null>(null);
  const detailLockRef = useRef(false);
  const showToast = useToastStore((s) => s.showToast);

  const handleOpenProductDetail = useCallback(
    async (item: InventoryItemAdjustment) => {
      if (detailLockRef.current) return;
      detailLockRef.current = true;
      setLoadingProductId(item.productId);
      try {
        const product = await productService.getProductById(item.productId);
        if (product) {
          setDetailProduct(product);
        } else {
          showToast('找不到此商品詳細資料（可能已刪除）', 'warning');
        }
      } finally {
        detailLockRef.current = false;
        setLoadingProductId(null);
      }
    },
    [showToast]
  );

  const handleEditProductFromDetail = useCallback((product: Product) => {
    setDetailProduct(null);
    setEditingProduct(product);
  }, []);

  const isExpanded = (log: InventoryLog) => {
    const key = `${log.sourceType}:${log.id}`;
    if (key in toggledIds) return toggledIds[key];
    return true;
  };

  const toggleExpand = (log: InventoryLog) => {
    const key = `${log.sourceType}:${log.id}`;
    const current = isExpanded(log);
    setToggledIds((prev) => ({ ...prev, [key]: !current }));
  };

  const hasActiveSubFilters =
    category !== 'all' ||
    includeCheckout ||
    Boolean(locationId) ||
    Boolean(keyword.trim()) ||
    Boolean(startDate) ||
    Boolean(endDate) ||
    Boolean(targetProduct);

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-1.5 text-base" data-testid="inventory-logs-view">
      <div className="shrink-0 space-y-1.5">
        {/* 第一列：搜尋、類型、匯出／重新整理 */}
        <div className="flex min-w-0 max-w-full flex-wrap items-center gap-y-1" data-testid="inventory-logs-row-search">
          <div className="min-w-[160px] max-w-full flex-[1_1_160px]">
            <BarcodeTextSearchInput
              mode={logSearchMode}
              onModeChange={setLogSearchMode}
              value={keyword}
              onChange={setKeyword}
              barcodePlaceholder="掃描或輸入數字條碼..."
              textPlaceholder="搜尋貨號 / 品名 / 訂單號 / 廠商 / 原因備註 / 操作人..."
              inputClassName="h-7 bg-zinc-950 py-0 text-sm"
              actionClassName="h-7 px-2.5 py-0 text-xs"
            />
          </div>
          <div className="ml-3 flex max-w-full flex-wrap items-center gap-1 border-l border-zinc-700/80 pl-3" role="group" aria-label="異動來源分類" data-testid="inventory-logs-type-group">
            {CATEGORY_OPTIONS.map((opt) => {
              const active = category === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setCategory(opt.value)}
                  className={`h-7 rounded-lg border px-2 py-0 text-xs font-semibold transition-colors ${active
                      ? 'border-cyan-400 bg-cyan-500 text-zinc-950 shadow-sm'
                      : 'border-zinc-800 bg-zinc-950/80 text-zinc-300 hover:border-zinc-700 hover:text-zinc-100'
                    }`}
                >
                  {opt.label}
                </button>
              );
            })}
            {category === 'all' && (
              <label className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-lg px-1.5 text-xs text-zinc-300 hover:text-zinc-100">
                <input
                  type="checkbox"
                  checked={includeCheckout}
                  onChange={(e) => setIncludeCheckout(e.target.checked)}
                  className="h-3.5 w-3.5 accent-cyan-500"
                />
                含銷售 / 退貨
              </label>
            )}
          </div>
          <div className="ml-3 flex shrink-0 items-center gap-1.5 border-l border-zinc-700/80 pl-3">
            <ExportCsvButton
              path="/inventory/logs/export"
              params={logExportParams(queryParams)}
              fallbackFilename="inventory-logs.csv"
              label="匯出"
              testId="export-inventory-logs"
              className="h-7 px-2.5 py-0 text-xs"
            />
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void reload()}
              loading={isLoading}
              className="h-7 px-2.5 py-0 text-xs"
            >
              {isLoading ? '重新整理中...' : '重新整理'}
            </Button>
          </div>
        </div>

        {/* 第二列：門市下拉、據點、日期靠右。 */}
        <div className="flex min-w-0 max-w-full flex-wrap items-center gap-x-4 gap-y-1" data-testid="inventory-logs-row-scope">
          <div className="flex items-center gap-1.5">
            <label htmlFor="inventory-log-store-select" className="whitespace-nowrap text-xs text-zinc-400">
              門市：
            </label>
            <select
              id="inventory-log-store-select"
              data-testid="inventory-logs-store-select"
              value={logStoreKey(storeFilter)}
              onChange={(e) => {
                const btn = storeButtons.find((row) => row.key === e.target.value);
                if (btn) setStoreFilter(btn.filter);
              }}
              className="h-7 w-40 rounded-lg border border-zinc-700 bg-zinc-950 px-2 py-0 text-xs font-semibold text-zinc-100 focus:border-cyan-400 focus:outline-none"
            >
              {storeButtons.map((btn, index) => (
                <Fragment key={btn.key}>
                  {index === 1 ? (
                    <option disabled value="divider">
                      ────────
                    </option>
                  ) : null}
                  <option value={btn.key}>{btn.label}</option>
                </Fragment>
              ))}
            </select>
            <LogScopeInfo filter={storeFilter} onShowAll={() => setStoreFilter({ kind: 'all' })} />
          </div>
          <div className="flex items-center gap-1.5">
            <label htmlFor="inventory-log-location-select" className="whitespace-nowrap text-xs text-zinc-400">
              據點：
            </label>
            <select
              id="inventory-log-location-select"
              value={locationId}
              onChange={(e) => setLocationId(e.target.value)}
              className="h-7 w-40 rounded-lg border border-zinc-700 bg-zinc-950 px-2 py-0 text-xs font-semibold text-zinc-100 focus:border-cyan-400 focus:outline-none"
            >
              <option value="">全部庫存據點</option>
              {filterLocations.map((loc) => (
                <option key={loc.id} value={loc.id}>
                  {loc.icon ? `${loc.icon} ` : ''}
                  {loc.name}
                </option>
              ))}
            </select>
          </div>
          <div className="ml-auto flex max-w-full flex-wrap items-center gap-1">
            {DATE_PRESETS.map((preset) => (
              <button
                key={preset.value}
                type="button"
                onClick={() => applyDatePreset(preset.value)}
                className={`h-7 rounded-lg border px-2 py-0 text-xs font-semibold transition-colors ${datePreset === preset.value
                    ? 'border-cyan-500/50 bg-cyan-500/20 text-cyan-200'
                    : 'border-zinc-700/60 bg-zinc-800/80 text-zinc-400 hover:text-zinc-200'
                  }`}
              >
                {preset.label}
              </button>
            ))}
            <div className="flex items-center gap-1 font-mono text-xs">
              <input
                type="date"
                aria-label="起始日期"
                value={startDate}
                onChange={(e) => updateStartDate(e.target.value)}
                className="h-7 rounded-lg border border-zinc-700 bg-zinc-950 px-2 py-0 text-xs text-zinc-100 focus:border-cyan-400 focus:outline-none"
              />
              <span className="text-zinc-500">~</span>
              <input
                type="date"
                aria-label="結束日期"
                value={endDate}
                onChange={(e) => updateEndDate(e.target.value)}
                className="h-7 rounded-lg border border-zinc-700 bg-zinc-950 px-2 py-0 text-xs text-zinc-100 focus:border-cyan-400 focus:outline-none"
              />
            </div>
          </div>
        </div>

        {/* 指定商品篩選標籤 / 一鍵清除篩選 */}
        {(targetProduct || hasActiveSubFilters) && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              {targetProduct && (
                <span
                  className="inline-flex items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-950/40 px-3 py-1 text-amber-200 font-mono"
                  data-testid="active-product-log-filter"
                >
                  <span>
                    指定商品：<strong>{targetProduct.sku}</strong> {targetProduct.name}
                  </span>
                  <button
                    type="button"
                    onClick={clearTargetProduct}
                    className="rounded px-1 text-amber-300 hover:bg-amber-800/40 hover:text-amber-100"
                    title="移除指定商品篩選"
                  >
                    ✕
                  </button>
                </span>
              )}
            </div>
            {hasActiveSubFilters && (
              <button
                type="button"
                onClick={() => {
                  resetFilters();
                  setLogSearchMode('barcode');
                }}
                className="text-zinc-400 hover:text-cyan-300 underline ml-auto"
              >
                清除篩選條件
              </button>
            )}
          </div>
        )}
      </div>

      {/* 3. 異動單據列表：只有這塊捲動，標題與篩選留在上面，筆數列留在下面。 */}
      <div className="flex min-h-0 flex-1 flex-col">
      <div
        className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden"
        data-testid="inventory-logs-list"
        data-autoload-root
      >
      {isLoading ? (
        <div className="flex h-full min-h-52 items-center justify-center gap-2.5 rounded-xl border border-zinc-800 bg-zinc-900/40 text-zinc-400">
          <Spinner size="md" />
          <span>載入庫存異動紀錄中...</span>
        </div>
      ) : logs.length === 0 ? (
        <div className="flex h-full min-h-52 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-zinc-800 bg-zinc-900/30 text-zinc-400">
          <p className="text-base font-medium">目前篩選條件下沒有庫存異動紀錄</p>
          {storeFilter.kind === 'store' && (
            <button
              type="button"
              onClick={() => setStoreFilter({ kind: 'all' })}
              className="text-sm text-cyan-400 hover:text-cyan-300 underline"
            >
              改看「所有門市」紀錄
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {logs.map((log) => {
            const badge = sourceBadge(log);
            const expanded = isExpanded(log);
            const netLabel =
              log.totalQtyChange > 0
                ? `+${log.totalQtyChange} 台`
                : log.totalQtyChange < 0
                  ? `${log.totalQtyChange} 台`
                  : '淨變動 0';
            const netColor =
              log.totalQtyChange > 0
                ? 'text-emerald-400'
                : log.totalQtyChange < 0
                  ? 'text-rose-400'
                  : 'text-cyan-300';
            const routeLabel = logTransferRouteLabel(log, locations);

            return (
              <div
                key={`${log.sourceType}:${log.id}`}
                data-testid="inventory-log-card"
                className="rounded-xl border border-zinc-800 bg-zinc-900/80 transition-colors hover:border-zinc-700"
              >
                {/* 單頭列。清單捲動時貼在捲動區頂端，直到這張單據捲完。 */}
                <div
                  onClick={() => toggleExpand(log)}
                  className="sticky top-0 z-20 cursor-pointer flex flex-wrap items-center justify-between gap-2 bg-zinc-900 px-3 py-1.5 select-none"
                >
                  <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                    <span className={`rounded-md border px-2.5 py-0.5 text-xs font-bold ${badge.className}`}>
                      {badge.label}
                    </span>
                    <span className="font-mono text-sm text-zinc-300">
                      {formatReceiptDateTime(log.createdAt)}
                    </span>
                    <span className="text-sm text-zinc-400">
                      操作人：<strong className="text-zinc-200">{log.operatorName}</strong>
                    </span>
                    {log.orderNumber && (
                      <span className="rounded bg-zinc-950 border border-zinc-800 px-2 py-0.5 font-mono text-xs text-violet-300">
                        訂單 {log.orderNumber}
                        {log.branchName ? `（${log.branchName}）` : ''}
                      </span>
                    )}
                    {log.supplier && (
                      <span className="rounded bg-zinc-950 border border-zinc-800 px-2 py-0.5 text-xs text-emerald-300">
                        廠商：{log.supplier}
                      </span>
                    )}
                    {log.note && (
                      <span className="rounded bg-amber-950/40 border border-amber-800/50 px-2.5 py-0.5 text-xs text-amber-200">
                        備註：{log.note}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-3 ml-auto">
                    {routeLabel && (
                      <span
                        data-testid="inventory-log-route"
                        className="rounded-md border border-cyan-800/50 bg-cyan-950/40 px-2 py-0.5 text-xs font-semibold text-cyan-200 whitespace-nowrap"
                      >
                        {routeLabel}
                      </span>
                    )}
                    <span className="text-xs font-mono text-zinc-400">
                      共 <strong className="text-zinc-200">{log.items.length}</strong> 品項
                    </span>
                    <span className={`font-mono text-sm font-bold ${netColor}`}>{netLabel}</span>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={(e) => {
                        e.stopPropagation();
                        setTallyTarget(log);
                      }}
                      className="px-2.5 py-1 text-xs border-cyan-800/60 text-cyan-300 hover:bg-cyan-950/40"
                    >
                      理貨核對單
                    </Button>
                    <span className="text-xs text-zinc-400 font-mono w-12 text-right">
                      {expanded ? '收合 ▲' : '展開 ▼'}
                    </span>
                  </div>
                </div>

                {expanded && (
                  <InventoryLogItemsTable
                    log={log}
                    locations={locations}
                    orderedLocations={orderedLocations}
                    onViewProductDetail={(item) => void handleOpenProductDetail(item)}
                    loadingProductId={loadingProductId}
                  />
                )}
              </div>
            );
          })}
          <AutoLoadSentinel
            enabled={hasMore && !isLoadingMore && !loadMoreFailed}
            onReach={() => void loadMore()}
            watchKey={logs.length}
          />
        </div>
      )}
      </div>

      {!isLoading && (
        <div className="shrink-0">
          <LoadMoreFooter
            shown={logs.length}
            total={Math.max(total, logs.length)}
            hasMore={hasMore}
            isLoadingMore={isLoadingMore}
            onLoadMore={() => void loadMore()}
            loadMoreFailed={loadMoreFailed}
            sentinel={false}
            unit="筆"
          />
        </div>
      )}
      </div>

      <StockAdjustmentReceiptModal
        open={Boolean(tallyTarget)}
        adjustments={tallyTarget?.items ?? []}
        operatorName={tallyTarget?.operatorName}
        locations={locations}
        onClose={() => setTallyTarget(null)}
      />

      <ProductDetailModal
        open={Boolean(detailProduct)}
        product={detailProduct}
        onClose={() => setDetailProduct(null)}
        showAddToCart={false}
        focusStoreName={focusStore}
        onEdit={handleEditProductFromDetail}
      />

      <ProductEditModal
        product={editingProduct}
        onClose={() => setEditingProduct(null)}
        onSuccess={() => void reload()}
      />
    </div>
  );
}

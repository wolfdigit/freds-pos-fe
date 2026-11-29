import { useEffect, useMemo, useState } from 'react';
import type { InventoryLog, InventoryLogCategoryFilter } from '@/types/inventory';
import { useLocations } from '../hooks/useLocations';
import {
  locationsForLogStoreFilter,
  logStoreButtons,
  logStoreKey,
  useInventoryLogs,
  type DatePreset,
} from '../hooks/useInventoryLogs';
import { useStoreChoices } from '@/hooks/useStoreChoices';
import { StoreFilterTabs } from '@/components/common/StoreFilterTabs';
import { LoadMoreFooter } from '@/components/common/LoadMoreFooter';
import { Button } from '@/components/common/Button';
import { Spinner } from '@/components/feedback/Spinner';
import { StockAdjustmentReceiptModal } from './StockAdjustmentReceiptModal';
import { formatReceiptDateTime } from '@/utils/date';
import { resolveLocationDisplayName, sanitizeSummaryText } from '@/utils/locationName';
import { orderLocationsForStore } from '../locationOrder';
import type { InventoryItemAdjustment } from '@/types/inventory';

const CATEGORY_OPTIONS: { value: InventoryLogCategoryFilter; label: string }[] = [
  { value: 'all', label: '全部類型' },
  { value: 'receipt', label: '進貨單' },
  { value: 'adjustment', label: '庫存調整 / 調撥' },
  { value: 'checkout', label: '銷售 / 退貨' },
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

function itemSummaryBadgeClass(item: InventoryItemAdjustment): string {
  const isTransfer =
    item.changes.length === 2 &&
    item.changes[0].diff + item.changes[1].diff === 0 &&
    item.changes[0].diff !== 0;
  if (isTransfer) {
    return 'bg-cyan-950/80 border-cyan-500/50 text-cyan-200';
  }
  const net = item.changes.reduce((sum, c) => sum + c.diff, 0);
  if (net > 0) {
    return 'bg-emerald-950/80 border-emerald-500/50 text-emerald-200';
  }
  if (net < 0) {
    return 'bg-rose-950/80 border-rose-500/50 text-rose-200';
  }
  return 'bg-amber-950/80 border-amber-500/50 text-amber-200';
}

interface InventoryLogsViewProps {
  enabled: boolean;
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
    resetFilters,
    logs,
    total,
    hasMore,
    isLoading,
    isLoadingMore,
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

  // 記錄手動折疊/展開狀態：品項 <= 3 預設展開，品項較多預設收合可點開
  const [toggledIds, setToggledIds] = useState<Record<string, boolean>>({});
  const [tallyTarget, setTallyTarget] = useState<InventoryLog | null>(null);

  const isExpanded = (log: InventoryLog) => {
    const key = `${log.sourceType}:${log.id}`;
    if (key in toggledIds) return toggledIds[key];
    return log.items.length <= 3;
  };

  const toggleExpand = (log: InventoryLog) => {
    const key = `${log.sourceType}:${log.id}`;
    const current = isExpanded(log);
    setToggledIds((prev) => ({ ...prev, [key]: !current }));
  };

  const hasActiveSubFilters =
    category !== 'all' ||
    Boolean(locationId) ||
    Boolean(keyword.trim()) ||
    Boolean(startDate) ||
    Boolean(endDate) ||
    Boolean(targetProduct);

  return (
    <div className="space-y-4 text-base" data-testid="inventory-logs-view">
      {/* 1. 門市範圍頁籤（與商品頁、日報表一致：有登入門市時預設篩選目前登入門市） */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <StoreFilterTabs
          testId="inventory-logs-store-tabs"
          tabs={storeButtons}
          activeKey={logStoreKey(storeFilter)}
          onSelect={(key) => {
            const btn = storeButtons.find((row) => row.key === key);
            if (btn) setStoreFilter(btn.filter);
          }}
        />
        <Button
          variant="secondary"
          size="sm"
          onClick={() => void reload()}
          loading={isLoading}
          className="px-3 py-2 text-sm"
        >
          {isLoading ? '重新整理中...' : '重新整理'}
        </Button>
      </div>

      {/* 門市範圍說明列 */}
      <div
        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-cyan-800/40 bg-cyan-950/20 px-3.5 py-2 text-sm text-cyan-100"
        role="status"
        data-testid="inventory-logs-scope-hint"
      >
        <span className="font-semibold">
          {storeFilter.kind === 'all'
            ? '顯示全部據點的庫存異動紀錄（含公司總倉、後方倉庫間調撥與進貨）'
            : `顯示涉及「${storeFilter.storeName}」綁定庫存點（可售／退貨／預購保留）的異動紀錄`}
        </span>
        {storeFilter.kind === 'store' && (
          <button
            type="button"
            onClick={() => setStoreFilter({ kind: 'all' })}
            className="text-xs font-semibold text-cyan-300 hover:text-cyan-200 underline"
          >
            切至「全部據點」查看純倉庫間調撥 →
          </button>
        )}
      </div>

      {/* 2. 多維度篩選控制面板 */}
      <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-3.5 space-y-3">
        {/* 分類頁籤 + 單一庫存點下拉 */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="異動來源分類">
            {CATEGORY_OPTIONS.map((opt) => {
              const active = category === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setCategory(opt.value)}
                  className={`min-h-10 rounded-lg px-3.5 py-2 text-sm font-semibold transition-all border ${
                    active
                      ? 'bg-cyan-500 text-zinc-950 border-cyan-400 font-bold shadow-sm'
                      : 'bg-zinc-950/80 text-zinc-300 border-zinc-800 hover:border-zinc-700 hover:text-zinc-100'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2 min-w-[210px]">
            <label htmlFor="inventory-log-location-select" className="text-sm text-zinc-400 whitespace-nowrap">
              據點：
            </label>
            <select
              id="inventory-log-location-select"
              value={locationId}
              onChange={(e) => setLocationId(e.target.value)}
              className="min-h-10 flex-1 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm font-semibold text-zinc-100 focus:border-cyan-400 focus:outline-none"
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
        </div>

        {/* 關鍵字搜尋 + 日期區間與快捷鈕 */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-800/70 pt-3">
          <div className="relative flex-1 min-w-[240px]">
            <input
              type="text"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder="搜尋貨號 / 品名 / 條碼 / 訂單號 / 廠商 / 原因備註 / 操作人..."
              className="w-full min-h-10 rounded-lg border border-zinc-700 bg-zinc-950 pl-3.5 pr-9 py-2 font-mono text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-cyan-400 focus:outline-none"
            />
            {keyword && (
              <button
                type="button"
                onClick={() => setKeyword('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
                title="清空關鍵字"
              >
                ✕
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5">
              {DATE_PRESETS.map((preset) => (
                <button
                  key={preset.value}
                  type="button"
                  onClick={() => applyDatePreset(preset.value)}
                  className={`min-h-10 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors border ${
                    datePreset === preset.value
                      ? 'bg-cyan-500/20 text-cyan-200 border-cyan-500/50'
                      : 'bg-zinc-800/80 text-zinc-400 border-zinc-700/60 hover:text-zinc-200'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1.5 font-mono text-sm">
              <input
                type="date"
                aria-label="起始日期"
                value={startDate}
                onChange={(e) => updateStartDate(e.target.value)}
                className="min-h-10 rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-sm text-zinc-100 focus:border-cyan-400 focus:outline-none"
              />
              <span className="text-zinc-500">~</span>
              <input
                type="date"
                aria-label="結束日期"
                value={endDate}
                onChange={(e) => updateEndDate(e.target.value)}
                className="min-h-10 rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-sm text-zinc-100 focus:border-cyan-400 focus:outline-none"
              />
            </div>
          </div>
        </div>

        {/* 指定商品篩選標籤 / 一鍵清除篩選 */}
        {(targetProduct || hasActiveSubFilters) && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800/70 pt-2.5 text-xs">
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
                onClick={resetFilters}
                className="text-zinc-400 hover:text-cyan-300 underline ml-auto"
              >
                清除篩選條件
              </button>
            )}
          </div>
        )}
      </div>

      {/* 3. 異動單據列表 */}
      {isLoading ? (
        <div className="flex h-52 items-center justify-center gap-2.5 rounded-xl border border-zinc-800 bg-zinc-900/40 text-zinc-400">
          <Spinner size="md" />
          <span>載入庫存異動紀錄中...</span>
        </div>
      ) : logs.length === 0 ? (
        <div className="flex h-52 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-zinc-800 bg-zinc-900/30 text-zinc-400">
          <p className="text-base font-medium">目前篩選條件下沒有庫存異動紀錄</p>
          {storeFilter.kind === 'store' && (
            <button
              type="button"
              onClick={() => setStoreFilter({ kind: 'all' })}
              className="text-sm text-cyan-400 hover:text-cyan-300 underline"
            >
              改看「全部據點」紀錄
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

            return (
              <div
                key={`${log.sourceType}:${log.id}`}
                data-testid="inventory-log-card"
                className="rounded-xl border border-zinc-800 bg-zinc-900/80 overflow-hidden transition-colors hover:border-zinc-700"
              >
                {/* 單頭列 */}
                <div
                  onClick={() => toggleExpand(log)}
                  className="cursor-pointer flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-zinc-900/90 select-none"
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

                {/* 展開商品與據點變化明細（右側依涉及據點獨立分欄對齊） */}
                {expanded && (() => {
                  const orderRank = new Map(orderedLocations.map((loc, idx) => [loc.id, idx]));
                  const iconById = new Map(locations.map((loc) => [loc.id, loc.icon]));
                  const colMap = new Map<string, string>();
                  for (const item of log.items) {
                    for (const c of item.changes) {
                      if (!colMap.has(c.location)) {
                        colMap.set(
                          c.location,
                          resolveLocationDisplayName(c.location, locations, c.locationName)
                        );
                      }
                    }
                  }
                  const cardColumns = Array.from(colMap.entries())
                    .sort((a, b) => {
                      const ra = orderRank.get(a[0]) ?? 9999;
                      const rb = orderRank.get(b[0]) ?? 9999;
                      return ra - rb || a[1].localeCompare(b[1], 'zh-Hant');
                    })
                    .map(([id, name]) => ({ id, name, icon: iconById.get(id) }));

                  return (
                    <div className="border-t border-zinc-800/80 bg-zinc-950/50 overflow-x-auto">
                      <table className="w-full border-collapse text-left">
                        <thead>
                          <tr className="border-b border-zinc-800/80 bg-zinc-900/50 text-xs text-zinc-400">
                            <th className="px-4 py-2 font-semibold">品項與異動說明</th>
                            {cardColumns.map((col) => (
                              <th
                                key={col.id}
                                scope="col"
                                data-testid="inventory-log-location-col"
                                className="w-40 min-w-[9.5rem] border-l border-zinc-800/80 px-3 py-2 text-center text-sm font-bold text-zinc-100 whitespace-nowrap"
                              >
                                {col.icon ? <span className="mr-1">{col.icon}</span> : null}
                                {col.name}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-zinc-800/60">
                          {log.items.map((item) => {
                            const changeByLoc = new Map(item.changes.map((c) => [c.location, c]));
                            return (
                              <tr key={item.productId} className="hover:bg-zinc-900/30 transition-colors">
                                <td className="px-4 py-3 align-middle min-w-[260px]">
                                  <div className="space-y-1.5">
                                    <div className="flex flex-wrap items-center gap-2">
                                      {item.brand && (
                                        <span className="rounded bg-zinc-800 px-2 py-0.5 font-mono text-xs font-bold text-zinc-300">
                                          {item.brand}
                                        </span>
                                      )}
                                      <span className="font-mono text-base font-bold text-cyan-400">
                                        {item.sku}
                                      </span>
                                      {item.barcode && (
                                        <span className="font-mono text-xs text-zinc-400">
                                          ({item.barcode})
                                        </span>
                                      )}
                                      <span
                                        className={`rounded-lg border px-3 py-1 text-sm sm:text-base font-bold tracking-wide shadow-sm ${itemSummaryBadgeClass(
                                          item
                                        )}`}
                                      >
                                        {sanitizeSummaryText(item.summaryText, locations)}
                                      </span>
                                    </div>
                                    <p
                                      className="text-sm sm:text-base font-medium text-zinc-100 truncate"
                                      title={item.name}
                                    >
                                      {item.name}
                                    </p>
                                  </div>
                                </td>

                                {cardColumns.map((col) => {
                                  const c = changeByLoc.get(col.id);
                                  if (!c) {
                                    return (
                                      <td
                                        key={col.id}
                                        data-testid="inventory-log-location-cell"
                                        className="w-40 min-w-[9.5rem] border-l border-zinc-800/80 px-3 py-3 text-center align-middle font-mono text-sm text-zinc-700"
                                      >
                                        —
                                      </td>
                                    );
                                  }
                                  const cellBg =
                                    c.diff > 0
                                      ? 'bg-emerald-950/20'
                                      : c.diff < 0
                                        ? 'bg-rose-950/20'
                                        : 'bg-zinc-900/40';
                                  const diffColor =
                                    c.diff > 0
                                      ? 'text-emerald-400'
                                      : c.diff < 0
                                        ? 'text-rose-400'
                                        : 'text-zinc-300';
                                  return (
                                    <td
                                      key={col.id}
                                      data-testid="inventory-log-location-cell"
                                      className={`w-40 min-w-[9.5rem] border-l border-zinc-800/80 px-3 py-2.5 text-center align-middle ${cellBg}`}
                                    >
                                      <div className="flex flex-col items-center gap-0.5">
                                        <span className="text-xs font-bold text-zinc-200 whitespace-nowrap">
                                          {col.name}
                                        </span>
                                        <div className="flex items-baseline justify-center gap-1.5 font-mono">
                                          <strong className={`text-lg font-extrabold leading-tight ${diffColor}`}>
                                            {c.diff > 0 ? `+${c.diff}` : c.diff}
                                          </strong>
                                          <span className="text-sm text-zinc-400 whitespace-nowrap">
                                            {c.oldQty}
                                            <span className="mx-0.5 text-zinc-500">➔</span>
                                            <strong className="font-bold text-zinc-100">{c.newQty}</strong>
                                          </span>
                                        </div>
                                      </div>
                                    </td>
                                  );
                                })}
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  );
                })()}
              </div>
            );
          })}
        </div>
      )}

      {!isLoading && (
        <LoadMoreFooter
          shown={logs.length}
          total={Math.max(total, logs.length)}
          hasMore={hasMore}
          isLoadingMore={isLoadingMore}
          onLoadMore={() => void loadMore()}
          unit="筆"
        />
      )}

      <StockAdjustmentReceiptModal
        open={Boolean(tallyTarget)}
        adjustments={tallyTarget?.items ?? []}
        operatorName={tallyTarget?.operatorName}
        locations={locations}
        onClose={() => setTallyTarget(null)}
      />
    </div>
  );
}

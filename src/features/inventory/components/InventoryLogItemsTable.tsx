import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import type { InventoryItemAdjustment, InventoryLocationDto, InventoryLog } from '@/types/inventory';
import { Spinner } from '@/components/feedback/Spinner';
import {
  buildLogLocationColumns,
  compactItemSummary,
  itemSummaryBadgeClass,
  LOG_ITEM_PAGE_SIZE,
} from '../inventoryLogDisplay';

interface InventoryLogItemsTableProps {
  log: InventoryLog;
  locations: InventoryLocationDto[];
  orderedLocations: InventoryLocationDto[];
  onViewProductDetail?: (item: InventoryItemAdjustment) => void;
  loadingProductId?: string | null;
}

export function InventoryLogItemsTable({
  log,
  locations,
  orderedLocations,
  onViewProductDetail,
  loadingProductId = null,
}: InventoryLogItemsTableProps) {
  const [visibleCount, setVisibleCount] = useState(LOG_ITEM_PAGE_SIZE);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [hScroll, setHScroll] = useState({ overflow: false, thumbPct: 0, leftPct: 0 });

  const columns = useMemo(
    () => buildLogLocationColumns(log.items, locations, orderedLocations),
    [log.items, locations, orderedLocations]
  );

  const visibleItems = log.items.slice(0, visibleCount);
  const hiddenCount = Math.max(0, log.items.length - visibleItems.length);

  useEffect(() => {
    setVisibleCount(LOG_ITEM_PAGE_SIZE);
  }, [log.id, log.sourceType]);

  useEffect(() => {
    const element = scrollRef.current;
    if (!element) return;

    const update = () => {
      const maxScroll = element.scrollWidth - element.clientWidth;
      const overflow = maxScroll > 2;
      const thumbPct = overflow ? (element.clientWidth / element.scrollWidth) * 100 : 100;
      const leftPct = overflow ? (element.scrollLeft / element.scrollWidth) * 100 : 0;
      setHScroll({ overflow, thumbPct, leftPct });
    };

    update();
    const raf = requestAnimationFrame(update);
    element.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    const Observer = typeof ResizeObserver === 'function' ? ResizeObserver : null;
    const observer = Observer ? new Observer(update) : null;
    if (observer) {
      observer.observe(element);
      if (element.firstElementChild) observer.observe(element.firstElementChild);
    }
    return () => {
      cancelAnimationFrame(raf);
      element.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
      observer?.disconnect();
    };
  }, [columns.length, visibleItems.length]);

  const onHScrollbarPointerDown = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const scroller = scrollRef.current;
    const track = event.currentTarget;
    if (!scroller) return;
    const rect = track.getBoundingClientRect();
    const jump = (clientX: number) => {
      const maxScroll = scroller.scrollWidth - scroller.clientWidth;
      if (maxScroll <= 0) return;
      const thumbW = Math.max((scroller.clientWidth / scroller.scrollWidth) * rect.width, 24);
      const maxLeft = Math.max(rect.width - thumbW, 1);
      const x = clientX - rect.left - thumbW / 2;
      scroller.scrollLeft = (Math.max(0, Math.min(1, x / maxLeft))) * maxScroll;
    };
    jump(event.clientX);
    const move = (ev: PointerEvent) => jump(ev.clientX);
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }, []);

  return (
    <div className="border-t border-zinc-800/80 bg-zinc-950/50">
      <div className="relative">
        {/* 只橫向捲動。垂直交給整頁：內層 overflow-auto + overscroll-contain 會在滑鼠停在品項上時吃掉滾輪，頁面捲軸失效，也會多出第二條垂直捲軸。 */}
        <div
          ref={scrollRef}
          data-testid="inventory-log-items-scroll"
          className="inventory-log-items-scroll overflow-x-auto overscroll-x-contain overscroll-y-auto"
        >
          <table className="w-max min-w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-zinc-800/80 text-xs text-zinc-400">
                <th
                  scope="col"
                  className="sticky top-0 z-30 min-w-[9.5rem] max-w-[11rem] sm:left-0 sm:max-w-none sm:min-w-[16rem] bg-zinc-900 px-3 py-1 text-left font-semibold sm:shadow-[2px_0_0_0_rgba(39,39,42,0.8)]"
                >
                  品項
                </th>
                {columns.map((column) => (
                  <th
                    key={column.id}
                    scope="col"
                    data-testid="inventory-log-location-col"
                    className="sticky top-0 z-20 w-[7.25rem] min-w-[7.25rem] border-l border-zinc-800/80 bg-zinc-900 px-2 py-1 text-center text-xs font-bold text-zinc-100 whitespace-nowrap"
                  >
                    {column.icon ? <span className="mr-1">{column.icon}</span> : null}
                    {column.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/60">
              {visibleItems.length === 0 ? (
                <tr>
                  <td colSpan={Math.max(1, columns.length + 1)} className="px-3 py-6 text-center text-sm text-zinc-500">
                    沒有符合的品項
                  </td>
                </tr>
              ) : (
                visibleItems.map((item) => {
                  const changeByLoc = new Map(item.changes.map((change) => [change.location, change]));
                  const isDetailLoading = loadingProductId === item.productId;
                  return (
                    <tr key={item.productId} className="group hover:bg-zinc-900/40 transition-colors">
                      <td className="min-w-[9.5rem] max-w-[11rem] sm:sticky sm:left-0 sm:z-10 sm:max-w-none sm:min-w-[16rem] bg-zinc-950 px-3 py-1.5 align-middle group-hover:bg-zinc-900 sm:shadow-[2px_0_0_0_rgba(39,39,42,0.8)]">
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
                              {item.brand ? (
                                <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[11px] font-bold text-zinc-300">
                                  {item.brand}
                                </span>
                              ) : null}
                              <span className="font-mono text-sm font-bold text-cyan-400">{item.sku}</span>
                              {item.barcode ? (
                                <span className="font-mono text-[11px] text-zinc-500">({item.barcode})</span>
                              ) : null}
                              <span
                                data-testid="inventory-log-item-summary"
                                className={`rounded-md border px-2 py-0.5 text-xs font-bold tracking-wide ${itemSummaryBadgeClass(
                                  item
                                )}`}
                              >
                                {compactItemSummary(item)}
                              </span>
                            </div>
                            <p className="mt-0.5 truncate text-sm font-medium text-zinc-100" title={item.name}>
                              {item.name}
                            </p>
                          </div>
                          {onViewProductDetail && (
                            <button
                              type="button"
                              onClick={() => onViewProductDetail(item)}
                              disabled={Boolean(loadingProductId)}
                              aria-label={`查看 ${item.sku} 商品詳細資訊`}
                              title="查看商品詳細資訊"
                              data-testid="inventory-log-product-detail-btn"
                              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-xs font-semibold text-zinc-300 transition-colors hover:border-cyan-500/60 hover:bg-zinc-800 hover:text-cyan-300 disabled:cursor-wait disabled:opacity-60"
                            >
                              {isDetailLoading ? <Spinner size="sm" /> : <span>商品詳情</span>}
                            </button>
                          )}
                        </div>
                      </td>
                      {columns.map((column) => {
                        const change = changeByLoc.get(column.id);
                        if (!change) {
                          return (
                            <td
                              key={column.id}
                              data-testid="inventory-log-location-cell"
                              className="w-[7.25rem] min-w-[7.25rem] border-l border-zinc-800/80 px-2 py-1.5 text-center align-middle text-zinc-700"
                            >
                              ·
                            </td>
                          );
                        }
                        const cellBg =
                          change.diff > 0
                            ? 'bg-emerald-950/20'
                            : change.diff < 0
                              ? 'bg-rose-950/20'
                              : 'bg-zinc-900/40';
                        const diffColor =
                          change.diff > 0
                            ? 'text-emerald-400'
                            : change.diff < 0
                              ? 'text-rose-400'
                              : 'text-zinc-300';
                        return (
                          <td
                            key={column.id}
                            data-testid="inventory-log-location-cell"
                            className={`w-[7.25rem] min-w-[7.25rem] border-l border-zinc-800/80 px-2 py-1.5 text-center align-middle ${cellBg}`}
                          >
                            <div className="flex items-baseline justify-center gap-1 font-mono">
                              <strong className={`text-base font-extrabold leading-none ${diffColor}`}>
                                {change.diff > 0 ? `+${change.diff}` : change.diff}
                              </strong>
                              <span className="text-xs text-zinc-400 whitespace-nowrap">
                                {change.oldQty}
                                <span className="mx-0.5 text-zinc-500">➔</span>
                                <strong className="font-bold text-zinc-100">{change.newQty}</strong>
                              </span>
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        {hScroll.overflow && (
          <div
            data-testid="inventory-log-hscrollbar"
            role="scrollbar"
            aria-orientation="horizontal"
            aria-label="品項表橫向捲軸"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(hScroll.leftPct)}
            className="inventory-log-hscrollbar"
            onPointerDown={onHScrollbarPointerDown}
          >
            <div
              className="inventory-log-hscrollbar-thumb"
              style={{ width: `${hScroll.thumbPct}%`, left: `${hScroll.leftPct}%` }}
            />
          </div>
        )}
      </div>

      {hiddenCount > 0 && (
        <div className="flex flex-wrap items-center justify-center gap-3 border-t border-zinc-800/70 px-3 py-2">
          <button
            type="button"
            data-testid="inventory-log-show-more-items"
            onClick={() => setVisibleCount((count) => count + LOG_ITEM_PAGE_SIZE)}
            className="rounded-lg border border-cyan-800/60 bg-cyan-950/30 px-3 py-1.5 text-sm font-semibold text-cyan-200 hover:bg-cyan-950/60"
          >
            顯示更多（尚有 {hiddenCount} 品項）
          </button>
          <button
            type="button"
            data-testid="inventory-log-show-all-items"
            onClick={() => setVisibleCount(log.items.length)}
            className="text-xs font-semibold text-zinc-400 underline hover:text-zinc-200"
          >
            顯示全部
          </button>
        </div>
      )}
    </div>
  );
}

import { useEffect, useMemo, useRef } from 'react';
import { formatLoginStoreQuantity, type Product, type StockLocation } from '@/types/product';
import { Badge } from '@/components/common/Badge';
import { formatCurrency } from '@/utils/currency';
import { Spinner } from '@/components/feedback/Spinner';
import { useLocations } from '../hooks/useLocations';
import { orderLocationsForStore } from '../locationOrder';
import { resolveLocationDisplayName } from '@/utils/locationName';

interface ProductTableProps {
  products: Product[];
  isLoading: boolean;
  draftStocks: Record<string, Record<StockLocation, number>>;
  onStockChange: (productId: string, location: StockLocation, newQty: number) => void;
  onTransfer: (product: Product) => void;
  onSelectProduct: (product: Product) => void;
  /** 地點欄位依這間門市排序（所選門市；全部商品時是登入門市）。 */
  focusStoreName?: string | null;
  /** 「可售／退貨／未販售」欄位指的門市；登入門市時是「本門市」。 */
  storeLabel?: string;
  /**
   * 捲到表格底部附近時呼叫（自動載入下一頁）。不傳就不偵測。
   * 呼叫端自己判斷還有沒有下一頁、是否正在載入。
   */
  onReachEnd?: () => void;
}

function getOrigStock(product: Product, location: StockLocation): number {
  return product.inventories.find((row) => row.location === location)?.quantity ?? 0;
}

export function ProductTable({
  products,
  isLoading,
  draftStocks,
  onStockChange,
  onTransfer,
  onSelectProduct,
  focusStoreName = null,
  storeLabel = '本門市',
  onReachEnd,
}: ProductTableProps) {
  const { locations: apiLocations } = useLocations();
  const scrollRef = useRef<HTMLDivElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const onReachEndRef = useRef(onReachEnd);
  useEffect(() => {
    onReachEndRef.current = onReachEnd;
  }, [onReachEnd]);
  const watchEnd = Boolean(onReachEnd);

  // 底部哨兵進入表格捲動區（含下方 400px 預載範圍）時通知呼叫端載入下一頁。
  // 筆數改變時重新觀察：第一頁不夠填滿畫面、或剛載入的一頁仍不夠時，會再觸發一次。
  useEffect(() => {
    const root = scrollRef.current;
    const sentinel = sentinelRef.current;
    if (!watchEnd || !root || !sentinel || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) onReachEndRef.current?.();
      },
      { root, rootMargin: '0px 0px 400px 0px' }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [watchEnd, products.length, isLoading]);

  // 庫存據點欄位：所選門市的可售、預購、退貨 → 系統地點 → 其他門市地點 → 沒有綁定的地點；
  // 商品資料裡有、但庫存點清單沒有的地點排最後。
  const availableLocations = useMemo(() => {
    const columns = orderLocationsForStore(apiLocations, focusStoreName).map((location) => ({
      key: location.id,
      name: location.name,
    }));
    const seen = new Set(columns.map((column) => column.key));
    const extra = new Map<string, string>();
    products.forEach((product) => {
      product.inventories?.forEach((row) => {
        if (row.location && !seen.has(row.location) && !extra.has(row.location)) {
          extra.set(row.location, resolveLocationDisplayName(row.location, apiLocations, row.locationName));
        }
      });
    });
    const extraColumns = Array.from(extra.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([key, name]) => ({ key, name }));
    return [...columns, ...extraColumns];
  }, [apiLocations, products, focusStoreName]);

  if (isLoading) {
    return (
      <div className="flex h-52 items-center justify-center">
        <Spinner />
      </div>
    );
  }

  if (products.length === 0) {
    return (
      <div className="flex h-52 flex-col items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900/40 text-zinc-400">
        <p className="text-base font-medium">找不到符合條件的商品</p>
        <p className="text-sm text-zinc-500 mt-1">請嘗試變更關鍵字或切換門市</p>
      </div>
    );
  }

  return (
    <div
      ref={scrollRef}
      data-testid="product-table-scroll"
      className="max-h-full min-h-[280px] overflow-auto rounded-xl border border-zinc-800 bg-zinc-950 shadow-md [&::-webkit-scrollbar]:h-2.5 [&::-webkit-scrollbar]:w-2.5 [&::-webkit-scrollbar-corner]:bg-zinc-900 [&::-webkit-scrollbar-track]:rounded-lg [&::-webkit-scrollbar-track]:bg-zinc-900 [&::-webkit-scrollbar-thumb]:rounded-lg [&::-webkit-scrollbar-thumb]:bg-cyan-500/80 hover:[&::-webkit-scrollbar-thumb]:bg-cyan-400"
    >
      <table className="w-full text-left text-base border-collapse">
        <thead className="sticky top-0 z-20 bg-zinc-900 text-sm font-semibold uppercase tracking-wider text-zinc-400 border-b border-zinc-800 shadow-md">
          <tr>
            <th className="w-12 bg-zinc-900 py-3.5 pl-4 pr-1 text-right" scope="col">#</th>
            <th className="px-4 py-3.5 min-w-[160px] bg-zinc-900">商品貨號 (SKU) / 條碼</th>
            <th className="px-4 py-3.5 min-w-[280px] bg-zinc-900">車型與塗裝品名 (廠牌/比例)</th>
            <th className="px-4 py-3.5 text-right bg-zinc-900">門市定價 (MSRP)</th>
            {availableLocations.map((loc) => (
              <th key={loc.key} className="px-4 py-3.5 text-center min-w-[120px] bg-zinc-900">
                {loc.name}
              </th>
            ))}
            <th className="px-4 py-3.5 text-center min-w-[110px] bg-zinc-900">{storeLabel}可售</th>
            <th className="px-4 py-3.5 text-center min-w-[110px] bg-zinc-900">{storeLabel}退貨</th>
            <th className="px-4 py-3.5 text-right font-bold bg-zinc-900">全據點合計</th>
            <th className="sticky right-0 z-30 min-w-[7.25rem] whitespace-nowrap bg-zinc-900 pl-4 pr-5 py-3.5 text-right shadow-[-8px_0_12px_-8px_rgba(0,0,0,0.45)]">操作</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-800/80">
          {products.map((p, index) => {
            const pDraft = draftStocks[p.id] || {};

            // 動態計算預估總計
            const totalCalculated = availableLocations.reduce((sum, loc) => {
              const q = pDraft[loc.key] ?? getOrigStock(p, loc.key);
              return sum + q;
            }, 0);

            return (
              <tr
                key={p.id}
                onClick={() => onSelectProduct(p)}
                className="hover:bg-zinc-900/70 transition-colors cursor-pointer group"
                title="點擊查看商品詳細資訊與編輯"
              >
                {/* 行號：目前已載入清單中的位置（從 1 開始） */}
                <td className="w-12 py-3.5 pl-4 pr-1 text-right font-mono text-sm tabular-nums text-zinc-500" data-testid="product-row-number">
                  {index + 1}
                </td>

                {/* 第一重點欄位：商品貨號 (SKU) 與 國際條碼 */}
                <td className="px-4 py-3.5">
                  <p className="font-mono text-lg font-bold text-cyan-400 tracking-wide group-hover:text-cyan-300 transition-colors">
                    {p.sku}
                  </p>
                  <p className="font-mono text-sm font-medium text-zinc-300 flex items-center gap-1 mt-0.5">
                    <span>{p.barcode || '無條碼'}</span>
                  </p>
                </td>

                {/* 第二重點欄位：車型與塗裝品名、廠牌與比例 */}
                <td className="px-4 py-3.5 max-w-md">
                  <p className="truncate text-lg font-bold text-zinc-100 group-hover:text-cyan-300 transition-colors">
                    {p.name}
                  </p>
                  <div className="flex items-center gap-2 mt-1">
                    <span className="rounded-md border border-zinc-700 bg-zinc-800 px-2.5 py-0.5 text-sm font-bold text-zinc-200 shadow-sm">
                      {p.brand}
                    </span>
                    {p.scale && <Badge color="zinc">{p.scale}</Badge>}
                    {p.soldInLoginStore === false && <Badge color="rose">{storeLabel}未販售</Badge>}
                    {p.spec && <span className="text-xs text-zinc-400">{p.spec}</span>}
                  </div>
                </td>

                {/* 建議售價 (MSRP / 門市定價) */}
                <td className="px-4 py-3.5 text-right font-mono text-xl font-bold text-zinc-100">
                  {formatCurrency(p.listPrice)}
                </td>

                {/* 各動態庫存地點直編欄位 */}
                {availableLocations.map((loc) => {
                  const qty = pDraft[loc.key] ?? getOrigStock(p, loc.key);
                  const origQty = getOrigStock(p, loc.key);
                  const isModified = qty !== origQty;
                  const diff = qty - origQty;

                  return (
                    <td key={loc.key} className="px-4 py-2.5 text-center align-top">
                      <div className="flex flex-col items-center justify-start h-16 pt-1">
                        <div className="relative" onClick={(e) => e.stopPropagation()}>
                          <input
                            type="number"
                            value={qty}
                            onChange={(e) => {
                              const parsed = Number(e.target.value);
                              onStockChange(p.id, loc.key, Number.isFinite(parsed) ? Math.trunc(parsed) : 0);
                            }}
                            className={`w-20 rounded-xl border px-2 py-1.5 text-center font-mono text-xl font-bold transition-all ${
                              qty > origQty
                                ? 'border-emerald-500 bg-emerald-950/40 text-emerald-300 ring-2 ring-emerald-500'
                                : qty < origQty
                                ? 'border-rose-500 bg-rose-950/40 text-rose-300 ring-2 ring-rose-500'
                                : qty > 0
                                ? 'border-zinc-700 bg-zinc-900 text-zinc-100 focus:border-cyan-400'
                                : 'border-zinc-800 bg-zinc-900 text-zinc-500 focus:border-cyan-400'
                            }`}
                          />
                        </div>
                        <div className="h-5 flex items-center justify-center mt-1">
                          {isModified && (
                            <span
                              className={`text-xs font-mono font-bold ${
                                diff > 0 ? 'text-emerald-400' : 'text-rose-400'
                              }`}
                            >
                              {diff > 0 ? `+${diff}` : diff}
                            </span>
                          )}
                        </div>
                      </div>
                    </td>
                  );
                })}

                {/* 預估總計 (放大 text-xl 20px) */}
                <td className={`px-4 py-3.5 text-center font-mono text-lg font-bold ${typeof p.loginStoreQuantity === 'number' ? 'text-emerald-300' : 'text-zinc-500'}`}>
                  {formatLoginStoreQuantity(p.loginStoreQuantity)}
                </td>
                <td className={`px-4 py-3.5 text-center font-mono text-lg font-bold ${typeof p.loginStoreReturnedQuantity === 'number' ? 'text-zinc-200' : 'text-zinc-500'}`}>
                  {formatLoginStoreQuantity(p.loginStoreReturnedQuantity)}
                </td>
                <td className="px-4 py-3.5 text-right font-mono font-extrabold text-xl text-cyan-300">
                  {totalCalculated}
                </td>

                {/* 操作按鈕 (單項調撥) */}
                <td className="sticky right-0 z-10 min-w-[7.25rem] whitespace-nowrap bg-zinc-950 pl-4 pr-5 py-3.5 text-right shadow-[-8px_0_12px_-8px_rgba(0,0,0,0.35)] group-hover:bg-zinc-900">
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onTransfer(p);
                    }}
                    className="whitespace-nowrap rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-sm font-medium text-zinc-300 hover:bg-zinc-800 hover:text-cyan-300 transition-colors"
                    title="跨據點庫存調撥"
                  >
                    ⇄ 調撥
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {onReachEnd && <div ref={sentinelRef} aria-hidden="true" className="h-px" data-testid="product-table-end" />}
    </div>
  );
}

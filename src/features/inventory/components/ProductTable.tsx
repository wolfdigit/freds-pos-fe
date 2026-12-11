import { useMemo } from 'react';
import { AutoLoadSentinel } from '@/components/common/AutoLoadSentinel';
import { isDelistedProduct, type Product } from '@/types/product';
import { Badge } from '@/components/common/Badge';
import { formatCurrency } from '@/utils/currency';
import { Spinner } from '@/components/feedback/Spinner';
import { useLocations } from '../hooks/useLocations';
import { orderLocationsForStore } from '../locationOrder';
import { resolveLocationDisplayName } from '@/utils/locationName';

interface ProductTableProps {
  products: Product[];
  isLoading: boolean;
  onTransfer: (product: Product) => void;
  onSelectProduct: (product: Product) => void;
  /** 地點欄位依這間門市排序（所選門市；全部商品時是登入門市）。 */
  focusStoreName?: string | null;
  /** 「可售／退貨／未販售」欄位指的門市；登入門市時是「本門市」。 */
  storeLabel?: string;
  /**
   * 捲到表格底部附近時呼叫（自動載入下一頁，觀察範圍是表格自己的捲動區）。不傳就不偵測。
   * 呼叫端自己判斷還有沒有下一頁、是否正在載入。
   */
  onReachEnd?: () => void;
}

function getOrigStock(product: Product, location: string): number {
  return product.inventories.find((row) => row.location === location)?.quantity ?? 0;
}

/** 有貨白字、零灰字、負數紅字。沒有數字（尚未選定門市）用灰字。 */
function stockTone(value: number | null | undefined): string {
  if (typeof value !== 'number') return 'text-zinc-500';
  if (value < 0) return 'text-rose-400';
  if (value === 0) return 'text-zinc-500';
  return 'text-zinc-100';
}

function StockQty({ value, testId }: { value: number | null | undefined; testId?: string }) {
  return (
    <span
      data-testid={testId}
      className={`inline-flex min-w-[2.75rem] items-center justify-center rounded-md border border-zinc-700 bg-zinc-950 px-1.5 py-0.5 font-mono text-base font-semibold tabular-nums ${stockTone(value)}`}
    >
      {typeof value === 'number' ? value : '—'}
    </span>
  );
}

export function ProductTable({
  products,
  isLoading,
  onTransfer,
  onSelectProduct,
  focusStoreName = null,
  storeLabel = '本門市',
  onReachEnd,
}: ProductTableProps) {
  const { locations: apiLocations } = useLocations();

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
      data-autoload-root
      data-testid="product-table-scroll"
      className="min-h-0 flex-1 overflow-auto rounded-xl border border-zinc-800 bg-zinc-950 shadow-md [&::-webkit-scrollbar]:h-2.5 [&::-webkit-scrollbar]:w-2.5 [&::-webkit-scrollbar-corner]:bg-zinc-900 [&::-webkit-scrollbar-track]:rounded-lg [&::-webkit-scrollbar-track]:bg-zinc-900 [&::-webkit-scrollbar-thumb]:rounded-lg [&::-webkit-scrollbar-thumb]:bg-cyan-500/80 hover:[&::-webkit-scrollbar-thumb]:bg-cyan-400"
    >
      <table className="w-full text-left text-sm border-collapse">
        <thead className="sticky top-0 z-20 bg-zinc-900 text-xs font-semibold text-zinc-400 border-b border-zinc-800 shadow-md">
          <tr>
            <th className="w-10 whitespace-nowrap bg-zinc-900 py-1.5 pl-3 pr-1 text-right" scope="col">#</th>
            <th className="px-3 py-1.5 min-w-[8rem] whitespace-nowrap bg-zinc-900">商品貨號 (SKU) / 條碼</th>
            <th className="px-3 py-1.5 min-w-[16rem] whitespace-nowrap bg-zinc-900">車型與塗裝品名 (廠牌/比例)</th>
            <th className="px-3 py-1.5 min-w-[6.5rem] whitespace-nowrap text-right bg-zinc-900">門市定價 (MSRP)</th>
            {availableLocations.map((loc) => (
              <th key={loc.key} className="px-2 py-1.5 text-center min-w-[4.5rem] whitespace-nowrap bg-zinc-900">
                {loc.name}
              </th>
            ))}
            <th className="px-2 py-1.5 text-center min-w-[4.5rem] whitespace-nowrap bg-zinc-900">{storeLabel}可售</th>
            <th className="px-2 py-1.5 text-center min-w-[4.5rem] whitespace-nowrap bg-zinc-900">{storeLabel}退貨</th>
            <th className="px-3 py-1.5 text-right whitespace-nowrap font-bold bg-zinc-900">全據點合計</th>
            <th className="sticky right-0 z-30 min-w-[5.5rem] whitespace-nowrap bg-zinc-900 pl-3 pr-3 py-1.5 text-right shadow-[-8px_0_12px_-8px_rgba(0,0,0,0.45)]">操作</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-800/80">
          {products.map((p, index) => {
            const totalCalculated = availableLocations.reduce(
              (sum, loc) => sum + getOrigStock(p, loc.key),
              0
            );

            return (
              <tr
                key={p.id}
                onClick={() => onSelectProduct(p)}
                className="hover:bg-zinc-900/70 transition-colors cursor-pointer group"
                title="點擊查看商品詳細資訊與編輯"
              >
                {/* 行號：目前已載入清單中的位置（從 1 開始） */}
                <td className="w-10 py-2 pl-3 pr-1 text-right font-mono text-sm tabular-nums text-zinc-500" data-testid="product-row-number">
                  {index + 1}
                </td>

                <td className="px-3 py-2">
                  <p className="font-mono text-base font-semibold leading-tight text-cyan-300 group-hover:text-cyan-200">
                    {p.sku}
                  </p>
                  <p className="mt-0.5 font-mono text-xs leading-tight text-zinc-400">
                    {p.barcode || '無條碼'}
                  </p>
                </td>

                <td className="max-w-md px-3 py-2">
                  <p className="truncate text-base font-semibold leading-tight text-zinc-100 group-hover:text-cyan-300">
                    {p.name}
                  </p>
                  <div className="mt-0.5 flex items-center gap-1.5">
                    <span className="rounded border border-zinc-700 bg-zinc-800 px-1.5 py-0 text-xs font-medium text-zinc-200">
                      {p.brand}
                    </span>
                    {p.scale && <Badge color="zinc" className="px-1.5 py-0 text-[11px] leading-4">{p.scale}</Badge>}
                    {isDelistedProduct(p) && <Badge color="rose" className="px-1.5 py-0 text-[11px] leading-4">已下架</Badge>}
                    {p.soldInLoginStore === false && <Badge color="rose" className="px-1.5 py-0 text-[11px] leading-4">{storeLabel}未販售</Badge>}
                    {p.spec && <span className="truncate text-xs text-zinc-400">{p.spec}</span>}
                  </div>
                </td>

                <td className="whitespace-nowrap px-3 py-2 text-right font-mono text-base font-semibold tabular-nums text-zinc-100">
                  {formatCurrency(p.listPrice)}
                </td>

                {availableLocations.map((loc) => {
                  const qty = getOrigStock(p, loc.key);
                  return (
                    <td key={loc.key} className="px-2 py-2 text-center">
                      <StockQty value={qty} testId="product-stock-qty" />
                    </td>
                  );
                })}

                <td className="px-2 py-2 text-center">
                  <StockQty value={p.loginStoreQuantity} />
                </td>
                <td className="px-2 py-2 text-center">
                  <StockQty value={p.loginStoreReturnedQuantity} />
                </td>
                <td className="px-3 py-2 text-right">
                  <StockQty value={totalCalculated} />
                </td>

                <td className="sticky right-0 z-10 min-w-[5.5rem] whitespace-nowrap bg-zinc-950 px-3 py-2 text-right shadow-[-8px_0_12px_-8px_rgba(0,0,0,0.35)] group-hover:bg-zinc-900">
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onTransfer(p);
                    }}
                    className="whitespace-nowrap rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-1 text-xs font-medium text-zinc-300 hover:bg-zinc-800 hover:text-cyan-300 transition-colors"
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
      {onReachEnd && <AutoLoadSentinel enabled onReach={onReachEnd} watchKey={products.length} />}
    </div>
  );
}

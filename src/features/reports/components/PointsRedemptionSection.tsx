import type { PointsRedemptionReport } from '@/types/report';
import { normalizePointsRedemption } from '@/types/report';
import { formatCurrency } from '@/utils/currency';

/** 與結算列相同：減價顯示 NT$ 40，退回的點數折扣顯示 −NT$ 40。 */
function reportAddonAmount(amount: number): string {
  if (Math.round(amount) < 0) return `−${formatCurrency(Math.abs(amount))}`;
  return formatCurrency(amount);
}

interface PointsRedemptionSectionProps {
  report: PointsRedemptionReport | undefined;
  periodKind?: 'day' | 'month';
}

function formatQuantity(quantity: number): string {
  const rounded = Math.round(quantity);
  if (rounded < 0) return `-${Math.abs(rounded)}`;
  return String(rounded);
}

/**
 * 日報與月報共用的點數兌換品項。放在摘要列下方，沒有兌換時也留著，方便找到這張報表。
 * 不顯示 productId；這一段沒有訂單，所以也不出現單號。
 */
export function PointsRedemptionSection({ report, periodKind = 'day' }: PointsRedemptionSectionProps) {
  const data = normalizePointsRedemption(report);
  const emptyLabel = periodKind === 'month' ? '當月沒有點數兌換' : '當日沒有點數兌換';
  const quantityClass = data.totalQuantity < 0 ? 'text-rose-300' : 'text-zinc-100';
  const discountClass = data.totalDiscountAmount < 0 ? 'text-rose-300' : data.totalDiscountAmount > 0 ? 'text-amber-300' : 'text-zinc-300';

  return (
    <section
      aria-label="點數兌換報表"
      data-testid="points-redemption-report"
      className="shrink-0 border-b border-zinc-800 bg-zinc-950/50"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-1">
        <span className="text-sm font-bold text-zinc-100">點數兌換報表</span>
        <div className="flex flex-wrap items-center gap-2">
          <span
            className="whitespace-nowrap rounded-md border border-zinc-700 bg-zinc-800 px-2 py-0.5 font-mono text-xs leading-5 text-zinc-300"
            data-testid="points-redemption-total-quantity"
          >
            總計件數 <strong className={quantityClass}>{formatQuantity(data.totalQuantity)}</strong>
          </span>
          <span
            className={`whitespace-nowrap font-mono text-xs font-semibold ${discountClass}`}
            data-testid="points-redemption-total-discount"
          >
            折扣金額 {reportAddonAmount(data.totalDiscountAmount)}
          </span>
        </div>
      </div>
      {data.items.length === 0 ? (
        <p className="px-3 pb-1.5 text-xs text-zinc-500">{emptyLabel}</p>
      ) : (
        <div className="max-h-36 overflow-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="sticky top-0 bg-zinc-950 text-[11px] font-semibold text-zinc-400">
              <tr className="border-t border-zinc-800">
                <th className="px-3 py-1 font-semibold">品項</th>
                <th className="px-2 py-1 font-semibold">貨號</th>
                <th className="px-2 py-1 text-right font-semibold">數量</th>
                <th className="px-3 py-1 text-right font-semibold">折扣金額</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/60">
              {data.items.map((item, index) => (
                <tr key={`${item.productId}\0${item.sku}\0${item.name}\0${index}`} data-testid="points-redemption-row">
                  <td className="max-w-[18rem] truncate px-3 py-1 text-sm text-zinc-100" title={item.name}>
                    {item.name || '未命名品項'}
                  </td>
                  <td className="whitespace-nowrap px-2 py-1 font-mono text-zinc-300">{item.sku || '—'}</td>
                  <td
                    className={`whitespace-nowrap px-2 py-1 text-right font-mono font-semibold ${
                      item.quantity < 0 ? 'text-rose-300' : 'text-zinc-100'
                    }`}
                  >
                    {formatQuantity(item.quantity)}
                  </td>
                  <td
                    className={`whitespace-nowrap px-3 py-1 text-right font-mono font-semibold ${
                      item.discountAmount < 0 ? 'text-rose-300' : 'text-amber-300'
                    }`}
                  >
                    {reportAddonAmount(item.discountAmount)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

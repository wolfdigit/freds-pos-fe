import type { PointsRedemptionReport } from '@/types/report';
import { normalizePointsRedemption } from '@/types/report';
import { formatCurrency } from '@/utils/currency';

/** 與結算列相同：減價顯示 NT$ 40，退回的點數折扣顯示 −NT$ 40。 */
function reportAddonAmount(amount: number): string {
  if (Math.round(amount) < 0) return `−${formatCurrency(Math.abs(amount))}`;
  return formatCurrency(amount);
}

function formatQuantity(quantity: number): string {
  const rounded = Math.round(quantity);
  if (rounded < 0) return `-${Math.abs(rounded)}`;
  return String(rounded);
}

interface PointsRedemptionScreenProps {
  report: PointsRedemptionReport | undefined;
  periodKind?: 'day' | 'month';
  periodLabel: string;
}

/**
 * 點數兌換自己的畫面：摘要與品項表，不列出銷售明細。
 * 不顯示 productId；這裡沒有訂單，所以也不出現單號。
 */
export function PointsRedemptionScreen({ report, periodKind = 'day', periodLabel }: PointsRedemptionScreenProps) {
  const data = normalizePointsRedemption(report);
  const emptyLabel = periodKind === 'month' ? '當月沒有點數兌換' : '當日沒有點數兌換';
  const emptyHint = periodKind === 'month' ? '該月份沒有用點數兌換售出的品項' : '該日期沒有用點數兌換售出的品項';
  const quantityClass = data.totalQuantity < 0 ? 'text-rose-300' : 'text-zinc-100';
  const discountClass = data.totalDiscountAmount < 0 ? 'text-rose-300' : data.totalDiscountAmount !== 0 ? 'text-amber-300' : 'text-zinc-100';

  return (
    <div
      className="flex min-h-[20rem] min-w-0 flex-1 basis-0 flex-col overflow-hidden"
      data-testid="points-redemption-report"
      aria-label="點數兌換報表"
    >
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-zinc-800/80 bg-zinc-950/40 px-3 py-1">
        <span className="text-sm font-bold text-zinc-100">點數兌換明細</span>
        <div className="font-mono text-xs text-zinc-400">
          {periodKind === 'month' ? '報表月份：' : '報表日期：'}
          <span className="font-semibold text-zinc-200">{periodLabel}</span>
        </div>
      </div>

      <div className="grid shrink-0 grid-cols-2 divide-x divide-zinc-800 border-b border-zinc-800 bg-zinc-950/60">
        <div className="min-w-0 px-3 py-1.5">
          <div className="whitespace-nowrap text-[10px] font-medium leading-none text-zinc-400">總計件數</div>
          <div
            className={`mt-0.5 whitespace-nowrap font-mono text-sm font-bold leading-none ${quantityClass}`}
            data-testid="points-redemption-total-quantity"
          >
            {formatQuantity(data.totalQuantity)}
          </div>
        </div>
        <div className="min-w-0 px-3 py-1.5">
          <div className="whitespace-nowrap text-[10px] font-medium leading-none text-zinc-400">折扣金額</div>
          <div
            className={`mt-0.5 whitespace-nowrap font-mono text-sm font-bold leading-none ${discountClass}`}
            data-testid="points-redemption-total-discount"
          >
            {reportAddonAmount(data.totalDiscountAmount)}
          </div>
        </div>
      </div>

      {data.items.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center px-4 py-12 text-center">
          <h3 className="text-base font-semibold text-zinc-300">{emptyLabel}</h3>
          <p className="mt-1 text-sm text-zinc-500">{emptyHint}</p>
        </div>
      ) : (
        <div className="min-h-0 min-w-0 flex-1 overflow-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead className="sticky top-0 z-10 border-b border-zinc-800 bg-zinc-950 text-xs font-semibold text-zinc-400">
              <tr>
                <th className="px-3 py-1 font-semibold">品名</th>
                <th className="px-2 py-1 font-semibold">貨號</th>
                <th className="px-2 py-1 text-right font-semibold">數量</th>
                <th className="px-3 py-1 text-right font-semibold">折扣金額</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/60">
              {data.items.map((item, index) => (
                <tr key={`${item.productId}\0${item.sku}\0${item.name}\0${index}`} data-testid="points-redemption-row">
                  <td className="max-w-[24rem] truncate px-3 py-1 text-sm text-zinc-100" title={item.name}>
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
    </div>
  );
}

import type { PointsRedemptionReport } from '@/types/report';
import { normalizePointsRedemption } from '@/types/report';
import { formatCurrency } from '@/utils/currency';

/** 與結算列相同：減價顯示 NT$ 40，退回的點數折扣顯示 −NT$ 40。 */
function reportAddonAmount(amount: number): string {
  if (Math.round(amount) < 0) return `−${formatCurrency(Math.abs(amount))}`;
  return formatCurrency(amount);
}

/** 退貨件數寫成「退1」，不寫負號。 */
export function formatPointsQuantity(quantity: number): string {
  const rounded = Math.round(quantity);
  if (rounded < 0) return `退${Math.abs(rounded)}`;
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
  const redeemedDiscountClass = data.redeemedDiscountAmount !== 0 ? 'text-amber-300' : 'text-zinc-100';
  const returnedQuantityClass = data.returnedQuantity < 0 ? 'text-rose-300' : 'text-zinc-100';
  const returnedDiscountClass = data.returnedDiscountAmount < 0 ? 'text-rose-300' : 'text-zinc-100';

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

      <div className="grid shrink-0 grid-cols-2 divide-x divide-zinc-800 border-b border-zinc-800 bg-zinc-950/60 lg:grid-cols-4">
        <div className="min-w-0 px-3 py-1.5">
          <div className="whitespace-nowrap text-[10px] font-medium leading-none text-zinc-400">兌換件數</div>
          <div
            className="mt-0.5 whitespace-nowrap font-mono text-sm font-bold leading-none text-zinc-100"
            data-testid="points-redemption-redeemed-quantity"
          >
            {formatPointsQuantity(data.redeemedQuantity)}
          </div>
        </div>
        <div className="min-w-0 px-3 py-1.5">
          <div className="whitespace-nowrap text-[10px] font-medium leading-none text-zinc-400">兌換折扣</div>
          <div
            className={`mt-0.5 whitespace-nowrap font-mono text-sm font-bold leading-none ${redeemedDiscountClass}`}
            data-testid="points-redemption-redeemed-discount"
          >
            {reportAddonAmount(data.redeemedDiscountAmount)}
          </div>
        </div>
        <div className="min-w-0 border-t border-zinc-800 px-3 py-1.5 lg:border-t-0">
          <div className="whitespace-nowrap text-[10px] font-medium leading-none text-zinc-400">退貨件數</div>
          <div
            className={`mt-0.5 whitespace-nowrap font-mono text-sm font-bold leading-none ${returnedQuantityClass}`}
            data-testid="points-redemption-returned-quantity"
          >
            {formatPointsQuantity(data.returnedQuantity)}
          </div>
        </div>
        <div className="min-w-0 border-t border-zinc-800 px-3 py-1.5 lg:border-t-0">
          <div className="whitespace-nowrap text-[10px] font-medium leading-none text-zinc-400">退貨折扣</div>
          <div
            className={`mt-0.5 whitespace-nowrap font-mono text-sm font-bold leading-none ${returnedDiscountClass}`}
            data-testid="points-redemption-returned-discount"
          >
            {reportAddonAmount(data.returnedDiscountAmount)}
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
                    {formatPointsQuantity(item.quantity)}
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

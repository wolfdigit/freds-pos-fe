import { formatCurrency, formatSignedCurrency } from '@/utils/currency';
import { Button } from '@/components/common/Button';

interface CartSummaryProps {
  /** 商品原價合計（含退貨列，退貨為負）。 */
  originalTotal: number;
  /** 待結銷售列的原價合計；有退貨時顯示「待結銷售原價」。 */
  salesOriginalTotal?: number;
  /** 退貨列的原價合計（為負）；有退貨時顯示「瑕疵退貨折抵（原價）」。 */
  returnOriginalTotal?: number;
  /** 銷售列的價格調整 Σ（成交單價 − 基準價）× 數量。減價為負、加價為正。 */
  priceAdjustment?: number;
  /** 退貨列的價格調整 Σ（成交單價 − 基準價）× 數量。與銷售價格調整分開列。 */
  returnPriceAdjustment?: number;
  /** 點數折抵合計（點數列的原價 − 成交價）。不含在價格調整裡。 */
  pointsDiscount?: number;
  shippingFee: number;
  onShippingFeeChange: (fee: number) => void;
  totalAmount: number;
  itemCount: number;
  salesItemCount?: number;
  returnItemCount?: number;
  /** 退貨原單跨不同營業日時立即擋下並顯示提示，不必等到按確認才報錯。 */
  mixedOriginalDates?: boolean;
  onClear: () => void;
  onCheckout: () => void;
}

// 依需求 9：刪除宅配 $100，超商 $60 改成 $65
const SHIPPING_PRESETS = [
  { label: '免運 $0', fee: 0 },
  { label: '超商 $65', fee: 65 },
];

export function CartSummary({
  originalTotal,
  salesOriginalTotal,
  returnOriginalTotal,
  priceAdjustment = 0,
  returnPriceAdjustment = 0,
  pointsDiscount = 0,
  shippingFee,
  onShippingFeeChange,
  totalAmount,
  itemCount,
  salesItemCount = 0,
  returnItemCount = 0,
  mixedOriginalDates = false,
  onClear,
  onCheckout,
}: CartSummaryProps) {
  const hasReturns = returnItemCount > 0;

  return (
    <div className="mt-2.5 space-y-2.5 border-t border-zinc-800 pt-2.5">
      {/* 費用明細 */}
      <div className="space-y-1.5 font-mono text-sm text-zinc-300">
        {hasReturns ? (
          <>
            <div className="flex justify-between items-center text-xs">
              <span className="text-zinc-400">待結銷售原價</span>
              <span className="font-semibold text-zinc-200">{formatCurrency(salesOriginalTotal ?? 0)}</span>
            </div>
            <div className="flex justify-between items-center text-xs text-rose-400">
              <span>退貨折抵原價</span>
              <span className="font-bold">{formatCurrency(returnOriginalTotal ?? 0)}</span>
            </div>
            {returnPriceAdjustment !== 0 && (
              <div className="flex justify-between items-center text-rose-400 text-xs">
                <span>退貨價格調整</span>
                <span className="font-semibold text-sm">{formatSignedCurrency(returnPriceAdjustment)}</span>
              </div>
            )}
          </>
        ) : (
          <div className="flex justify-between items-center">
            <span className="text-zinc-400 text-xs">商品原價</span>
            <span className="font-semibold text-zinc-200 text-base">{formatCurrency(originalTotal)}</span>
          </div>
        )}

        {pointsDiscount !== 0 && (
          <div className="flex justify-between items-center text-violet-300 text-xs">
            <span>點數折抵</span>
            <span className="font-semibold text-sm">{formatSignedCurrency(-pointsDiscount)}</span>
          </div>
        )}

        {priceAdjustment !== 0 && (
          <div className="flex justify-between items-center text-amber-400 text-xs">
            <span>價格調整</span>
            <span className="font-semibold text-sm">{formatSignedCurrency(priceAdjustment)}</span>
          </div>
        )}

        {/* 運費輸入與快速選取 (依需求 5：運費按鈕放大) */}
        <div className="flex items-center justify-between pt-1">
          <div className="flex items-center gap-2.5">
            <span className="text-zinc-300 text-sm font-semibold">運費</span>
            <div className="flex gap-2">
              {SHIPPING_PRESETS.map((preset) => (
                <button
                  key={preset.fee}
                  type="button"
                  onClick={() => onShippingFeeChange(preset.fee)}
                  className={`rounded-lg px-3 py-1 text-sm font-bold transition-all shadow-sm ${
                    shippingFee === preset.fee
                      ? 'bg-cyan-500 text-zinc-950 ring-2 ring-cyan-400'
                      : 'bg-zinc-800 text-zinc-200 hover:bg-zinc-700 hover:text-white border border-zinc-700'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>
          <div className="flex items-center gap-1">
            <span className="text-zinc-400 text-sm">$</span>
            <input
              type="text"
              inputMode="numeric"
              value={shippingFee}
              onChange={(e) => onShippingFeeChange(Number(e.target.value.replace(/[^0-9]/g, '')) || 0)}
              className="w-24 rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1 text-right font-mono text-base font-bold text-zinc-100 focus:border-cyan-500 focus:outline-none"
            />
          </div>
        </div>
      </div>

      {/* 應收總計與件數統計 (依需求 5 & 10：總計件數字體放大，分開統計購買與退貨) */}
      <div className="flex items-center justify-between border-t border-zinc-800/80 pt-2.5">
        <div className="flex flex-col">
          <span className="text-sm font-bold text-zinc-300">
            {totalAmount < 0 ? '門市退款總額' : '應收總計'}
          </span>
          {/* 件數統計 (字體放大) */}
          <div className="text-sm font-mono text-zinc-300 mt-1">
            {returnItemCount > 0 ? (
              <span className="flex items-center gap-2">
                <span>購買 <strong className="text-cyan-300 text-base font-extrabold">{salesItemCount}</strong> 件</span>
                <span className="text-zinc-500">|</span>
                <span className="text-rose-400">退貨 <strong className="text-rose-300 text-base font-extrabold">{returnItemCount}</strong> 件</span>
              </span>
            ) : (
              <span>共 <strong className="text-cyan-300 text-base font-extrabold">{itemCount}</strong> 件商品</span>
            )}
          </div>
        </div>

        <span
          className={`font-mono text-3xl font-extrabold ${
            totalAmount < 0 ? 'text-rose-400' : 'text-cyan-300'
          }`}
        >
          {formatCurrency(totalAmount)}
        </span>
      </div>

      {mixedOriginalDates && (
        <div
          role="alert"
          data-testid="mixed-original-dates-warning"
          className="rounded-lg border border-rose-500/50 bg-rose-950/60 px-3 py-2 text-xs font-bold text-rose-200"
        >
          原單跨不同營業日，請依原單日期分開退貨
        </div>
      )}

      {/* 操作按鈕組 */}
      <div className="flex items-center gap-2 pt-1.5">
        <Button
          variant="ghost"
          size="md"
          onClick={onClear}
          className="px-3 py-2.5 text-xs font-medium text-zinc-400 hover:text-zinc-200 shrink-0"
        >
          清空
        </Button>

        <Button
          variant="primary"
          size="lg"
          onClick={onCheckout}
          disabled={itemCount === 0 || mixedOriginalDates}
          className={`flex-1 py-2.5 text-base font-bold shadow-lg transition-all ${
            totalAmount < 0
              ? 'bg-rose-600 hover:bg-rose-500 text-white shadow-rose-950/50'
              : 'bg-cyan-500 hover:bg-cyan-400 text-zinc-950 shadow-cyan-950/50'
          }`}
        >
          {totalAmount < 0 ? '確認退貨處置' : '結帳收銀'}
        </Button>
      </div>
    </div>
  );
}

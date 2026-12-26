import { useEffect, useMemo, useState } from 'react';
import { taipeiToday } from '@/utils/date';
import { Modal } from '@/components/common/Modal';
import { Button } from '@/components/common/Button';
import { YmdDateInput } from '@/components/common/YmdDateInput';
import { useStoreChoices } from '@/hooks/useStoreChoices';
import { useSessionStore } from '@/store/sessionStore';
import { formatCurrency } from '@/utils/currency';
import { formatLoginStoreQuantity } from '@/types/product';
import type { PaymentMethodType, PaymentTender } from '@/types/checkout';
import { PAYMENT_METHOD_LABELS } from '@/types/report';

export interface OverStockItemDetail {
  productId?: string;
  name: string;
  quantity: number;
  loginStoreQuantity: number | null;
  loginStoreReturnedQuantity: number | null;
}

interface PaymentModalProps {
  open: boolean;
  totalAmount: number;
  isSubmitting: boolean;
  hasOverStockItems?: boolean;
  overStockItemsList?: OverStockItemDetail[];
  /** 打開時預選的付款方式（有原單時是原單的付款方式），店員可再改。 */
  defaultMethod?: PaymentMethodType;
  /** 整張是未綁原單的退貨：顯示歸屬營業日與歸屬門市欄位（預設今天與登入門市）。 */
  askBusinessDate?: boolean;
  /** 退貨原單跨不同營業日：顯示提示並停用確認按鈕。 */
  mixedOriginalDates?: boolean;
  onClose: () => void;
  onConfirm: (payments: PaymentTender[], options?: { businessDate?: string; attributedBranchId?: string }) => void;
}

// 付款方式分組：門市與官網
const STORE_PAYMENT_METHODS: { type: PaymentMethodType; label: string }[] = [
  { type: 'cash', label: PAYMENT_METHOD_LABELS.cash },
  { type: 'bank_transfer_ctbc', label: PAYMENT_METHOD_LABELS.bank_transfer_ctbc },
  { type: 'bank_transfer_ubot', label: PAYMENT_METHOD_LABELS.bank_transfer_ubot },
  { type: 'credit_card_physical', label: PAYMENT_METHOD_LABELS.credit_card_physical },
  { type: 'line_pay', label: PAYMENT_METHOD_LABELS.line_pay },
];

const ONLINE_PAYMENT_METHODS: { type: PaymentMethodType; label: string }[] = [
  { type: 'cod', label: PAYMENT_METHOD_LABELS.cod },
  { type: 'credit_card_online', label: PAYMENT_METHOD_LABELS.credit_card_online },
];

const PAYMENT_METHODS = [...STORE_PAYMENT_METHODS, ...ONLINE_PAYMENT_METHODS];

export function PaymentModal({
  open,
  totalAmount,
  isSubmitting,
  hasOverStockItems = false,
  overStockItemsList = [],
  defaultMethod = 'cash',
  askBusinessDate = false,
  mixedOriginalDates = false,
  onClose,
  onConfirm,
}: PaymentModalProps) {

  const loginStoreName = useSessionStore((state) => state.storeName);
  const { stores } = useStoreChoices();
  const storeOptions = useMemo(() => {
    const names = stores.map((store) => store.name).filter((name) => Boolean(name.trim()));
    if (loginStoreName && !names.includes(loginStoreName)) {
      names.unshift(loginStoreName);
    }
    return names;
  }, [stores, loginStoreName]);

  const [method, setMethod] = useState<PaymentMethodType>(defaultMethod);
  const [businessDate, setBusinessDate] = useState<string>(() => taipeiToday());
  const [attributedBranchId, setAttributedBranchId] = useState<string>(loginStoreName);
  const [showOverStockConfirm, setShowOverStockConfirm] = useState(false);

  // 每次打開都回到預設付款方式、今天與登入門市。
  useEffect(() => {
    if (!open) return;
    setMethod(defaultMethod);
    setBusinessDate(taipeiToday());
    setAttributedBranchId(loginStoreName);
  }, [open, defaultMethod, loginStoreName]);

  const isNegative = totalAmount < 0;
  const selectedMethodObj = PAYMENT_METHODS.find((m) => m.type === method) || PAYMENT_METHODS[0];

  const proceedSubmit = () => {
    const payment: PaymentTender = {
      type: method,
      name: isNegative ? `${selectedMethodObj.label}退款` : selectedMethodObj.label,
      amount: totalAmount,
    };

    setShowOverStockConfirm(false);
    if (askBusinessDate) {
      const opts: { businessDate?: string; attributedBranchId?: string } = {};
      if (businessDate) opts.businessDate = businessDate;
      if (attributedBranchId.trim()) opts.attributedBranchId = attributedBranchId.trim();
      onConfirm([payment], Object.keys(opts).length > 0 ? opts : undefined);
    } else {
      onConfirm([payment], undefined);
    }
  };

  const handleConfirmClick = () => {
    if (hasOverStockItems) {
      setShowOverStockConfirm(true);
      return;
    }
    proceedSubmit();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isNegative ? '門市退換貨處置' : '付款與收銀結帳'}
      widthClassName="max-w-2xl"
    >
      <div className="space-y-4 text-base">
        {/* 金額顯示卡片 */}
        <div
          className={`rounded-xl border py-4 px-4 text-center transition-all ${
            isNegative
              ? 'border-rose-600/80 bg-rose-950/50 shadow-lg shadow-rose-950/60 ring-1 ring-rose-500/40'
              : 'border-zinc-800 bg-zinc-950/70'
          }`}
        >
          <p className={`text-sm font-bold ${isNegative ? 'text-rose-300' : 'text-zinc-400'}`}>
            {isNegative ? '↩️ 門市應退款總額' : '應收結帳總金額'}
          </p>
          <p
            className={`font-mono text-4xl font-extrabold mt-1 tracking-tight ${
              isNegative ? 'text-rose-400 drop-shadow-md' : 'text-cyan-300'
            }`}
          >
            {isNegative ? `-${formatCurrency(Math.abs(totalAmount))}` : formatCurrency(totalAmount)}
          </p>
        </div>

        {askBusinessDate && (
          <div className="flex flex-wrap items-center gap-4">
            <div className="flex items-center gap-2.5">
              <label htmlFor="payment-business-date" className="w-16 shrink-0 text-sm font-bold text-zinc-300">
                營業日
              </label>
              <YmdDateInput
                id="payment-business-date"
                value={businessDate}
                disabled={isSubmitting}
                onChange={(event) => setBusinessDate(event.target.value)}
                className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 font-mono text-sm text-zinc-100 focus:border-cyan-500 focus:outline-none disabled:opacity-50"
                data-testid="payment-business-date"
              />
            </div>
            <div className="flex items-center gap-2.5">
              <label htmlFor="payment-attributed-store" className="w-16 shrink-0 text-sm font-bold text-zinc-300">
                歸屬門市
              </label>
              <select
                id="payment-attributed-store"
                value={attributedBranchId}
                disabled={isSubmitting}
                onChange={(event) => setAttributedBranchId(event.target.value)}
                className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-cyan-500 focus:outline-none disabled:opacity-50"
                data-testid="payment-attributed-store"
              >
                {storeOptions.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}

        {mixedOriginalDates && (
          <div
            role="alert"
            data-testid="payment-mixed-original-dates-warning"
            className="rounded-lg border border-rose-500/50 bg-rose-950/60 px-3 py-2 text-sm font-bold text-rose-200"
          >
            原單跨不同營業日，請依原單日期分開退貨
          </div>
        )}

        {/* 支付方式選擇 (上下兩排：門市 / 官網) */}
        <div className="space-y-3">
          <label className="block text-xs font-bold text-zinc-400">請選擇結帳支付方式</label>

          {/* 門市付款方式 */}
          <div className="flex items-center gap-2.5">
            <span className="w-12 shrink-0 text-sm font-bold text-zinc-300">門市:</span>
            <div className="grid flex-1 grid-cols-5 gap-2">
              {STORE_PAYMENT_METHODS.map((m) => {
                const isSelected = method === m.type;
                return (
                  <button
                    key={m.type}
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => setMethod(m.type)}
                    className={`flex items-center justify-center rounded-xl border py-3 px-1 text-sm font-bold transition-all disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap ${
                      isSelected
                        ? isNegative
                          ? 'border-rose-500 bg-rose-500/20 text-rose-200 shadow-md shadow-rose-950/50 ring-2 ring-rose-500/60'
                          : 'border-cyan-400 bg-cyan-500/20 text-cyan-300 shadow-md shadow-cyan-950/50 ring-2 ring-cyan-500/60'
                        : 'border-zinc-800 bg-zinc-900/80 text-zinc-300 hover:bg-zinc-800 hover:text-white'
                    }`}
                  >
                    <span>{isNegative ? `${m.label}退款` : m.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 官網付款方式 */}
          <div className="flex items-center gap-2.5">
            <span className="w-12 shrink-0 text-sm font-bold text-zinc-300">官網:</span>
            <div className="grid flex-1 grid-cols-5 gap-2">
              {ONLINE_PAYMENT_METHODS.map((m) => {
                const isSelected = method === m.type;
                return (
                  <button
                    key={m.type}
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => setMethod(m.type)}
                    className={`flex items-center justify-center rounded-xl border py-3 px-1 text-sm font-bold transition-all disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap ${
                      isSelected
                        ? isNegative
                          ? 'border-rose-500 bg-rose-500/20 text-rose-200 shadow-md shadow-rose-950/50 ring-2 ring-rose-500/60'
                          : 'border-cyan-400 bg-cyan-500/20 text-cyan-300 shadow-md shadow-cyan-950/50 ring-2 ring-cyan-500/60'
                        : 'border-zinc-800 bg-zinc-900/80 text-zinc-300 hover:bg-zinc-800 hover:text-white'
                    }`}
                  >
                    <span>{isNegative ? `${m.label}退款` : m.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* 底部按鈕 */}
        <div className="flex justify-end gap-3 pt-3 border-t border-zinc-800">
          <Button variant="ghost" size="lg" onClick={onClose} disabled={isSubmitting}>
            取消
          </Button>
          <Button
            variant={isNegative ? 'danger' : 'primary'}
            size="lg"
            onClick={handleConfirmClick}
            loading={isSubmitting}
            disabled={isSubmitting || mixedOriginalDates}
            className="px-8 text-base font-bold shadow-lg"
          >
            {isSubmitting
              ? '結帳處理中...'
              : isNegative
              ? `確認以【${selectedMethodObj.label}】完成退款`
              : `確認【${selectedMethodObj.label}】完成結帳 (${formatCurrency(totalAmount)})`}
          </Button>
        </div>
      </div>

      {/* 現貨不足二次確認 Modal */}
      {showOverStockConfirm && (
        <Modal
          open={showOverStockConfirm}
          onClose={() => setShowOverStockConfirm(false)}
          title="⚠️ 本門市可售數量不足確認"
          widthClassName="max-w-2xl"
        >
          <div className="space-y-4 text-base text-zinc-300">
            <p className="text-amber-300 font-semibold">
              以下商品結帳數量超過本門市可售數量。仍可結帳，該正常貨庫存點可能變成負數：
            </p>
            <div className="space-y-2.5 rounded-lg border border-zinc-800 bg-zinc-950/60 p-3.5 font-mono text-sm">
              {overStockItemsList.map((item, idx) => (
                <div
                  key={idx}
                  className="flex items-center justify-between gap-3 border-b border-zinc-800/60 pb-2 last:border-0 last:pb-0"
                >
                  <span className="font-semibold text-zinc-100 truncate max-w-[280px]">
                    {item.name}
                  </span>
                  <div className="text-right shrink-0">
                    <span className="text-cyan-300 font-semibold">結帳 {item.quantity} 台</span>
                    <span className="text-zinc-400 ml-2">
                      (本門市可售: {formatLoginStoreQuantity(item.loginStoreQuantity)} / 退貨庫存: {formatLoginStoreQuantity(item.loginStoreReturnedQuantity)})
                    </span>
                  </div>
                </div>
              ))}
            </div>
            <div className="flex justify-end gap-3 pt-2">
              <Button variant="ghost" onClick={() => setShowOverStockConfirm(false)} disabled={isSubmitting}>
                返回修改
              </Button>
              <Button variant="primary" onClick={proceedSubmit} loading={isSubmitting}>
                {isSubmitting ? '結帳處理中...' : '確認繼續結帳'}
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </Modal>
  );
}

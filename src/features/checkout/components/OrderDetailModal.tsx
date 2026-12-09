import { Fragment } from 'react';
import { Modal } from '@/components/common/Modal';
import { Button } from '@/components/common/Button';
import { Badge } from '@/components/common/Badge';
import type { CheckoutOrder } from '@/types/checkout';
import { paymentMethodLabel } from '@/types/report';
import type { CartItem } from '@/store/cartStore';
import { useUiStore } from '@/store/uiStore';
import { formatCurrency, formatSignedCurrency } from '@/utils/currency';
import { orderAmountBreakdown } from '@/utils/orderBreakdown';
import { formatDateTime, formatReceiptDateTime } from '@/utils/date';
import type { PaymentChange } from '@/types/checkout';
import { receiptMoneyRows } from './ReceiptDocument';

interface OrderDetailModalProps {
  open: boolean;
  order: CheckoutOrder | null;
  onClose: () => void;
  currentReturnItem?: CartItem | null;
  onSelectAnotherOrder?: () => void;
  onViewReceipt?: (order: CheckoutOrder) => void;
  /** 要顯示的門市名稱（呼叫端對過現有門市）；空白或不帶就不顯示門市。 */
  storeName?: string;
  /** 日報表才傳：顯示「更改付款方式」按鈕。沒有權限時呼叫端不要傳。 */
  onEditPayments?: () => void;
  /** 日報表裡沒有權限改付款方式時（店員看別家門市的單）傳 true：按鈕位置改顯示提示膠囊。 */
  paymentEditLocked?: boolean;
  /**
   * 日報／月報的「查看明細」傳 true：品項改用收據「結帳明細」的寫法，
   * 改價或點數折抵的列先列原價單價，下一列縮排列出「價格調整」或「點數折抵」（減價為負、加價為正）。
   */
  receiptLineBreakdown?: boolean;
}

/** 一次變更裡有換方式的那幾筆：「現金 → 信用卡」。多筆付款時前面加金額區分。 */
function changedLines(change: PaymentChange): { key: number; amount: number; from: string; to: string }[] {
  return change.after
    .map((after) => {
      const before = change.before.find((line) => line.lineNo === after.lineNo);
      return {
        key: after.lineNo,
        amount: after.amount,
        from: before ? paymentMethodLabel(before.type, before.name) : '—',
        to: paymentMethodLabel(after.type, after.name),
        same: before?.type === after.type,
      };
    })
    .filter((line) => !line.same)
    .map(({ key, amount, from, to }) => ({ key, amount, from, to }));
}

export function OrderDetailModal({
  open,
  order,
  onClose,
  currentReturnItem,
  onSelectAnotherOrder,
  onViewReceipt,
  storeName,
  onEditPayments,
  paymentEditLocked = false,
  receiptLineBreakdown = false,
}: OrderDetailModalProps) {
  const navigateToCustomer = useUiStore((s) => s.navigateToCustomer);

  if (!order) return null;

  const totalQty = order.items.reduce((sum, item) => sum + item.quantity, 0);
  // 與收據相同：商品原價 + 價格調整 − 點數折抵（+ 運費）= 實收總金額。點數列的差額只算點數折抵。
  const breakdown = orderAmountBreakdown(order.items);

  const renderStatusBadge = (status: CheckoutOrder['status']) => {
    switch (status) {
      case 'refunded':
        return <Badge color="rose">已全額退款</Badge>;
      case 'partially_refunded':
        return <Badge color="amber">部分已退款</Badge>;
      case 'completed':
      default:
        return <Badge color="emerald">正常完成</Badge>;
    }
  };



  return (
    <Modal
      open={open}
      onClose={onClose}
      title="原始銷售單據完整明細"
      widthClassName="max-w-3xl"
      footer={
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            {onSelectAnotherOrder && (
              <Button
                variant="secondary"
                size="md"
                onClick={onSelectAnotherOrder}
                className="text-xs font-semibold border-rose-800 bg-rose-950/40 text-rose-300 hover:bg-rose-900"
              >
                重新挑選其他原單
              </Button>
            )}
            {onEditPayments && (
              <Button
                variant="secondary"
                size="md"
                onClick={onEditPayments}
                className="text-xs font-semibold"
              >
                更改付款方式
              </Button>
            )}
            {!onEditPayments && paymentEditLocked && (
              <span data-testid="payment-edit-locked">
                <Badge color="zinc">僅可修改登入門市付款紀錄</Badge>
              </span>
            )}
            {onViewReceipt && (
              <Button
                variant="secondary"
                size="md"
                onClick={() => onViewReceipt(order)}
                className="text-xs font-semibold"
              >
                預覽結帳明細
              </Button>
            )}
          </div>

          <Button variant="primary" size="md" onClick={onClose}>
            關閉明細
          </Button>
        </div>
      }
    >
      <div className="space-y-4 text-sm">
        {/* 單據頂部總覽區塊 */}
        <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800/80 pb-3">
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="font-mono text-xl font-bold text-cyan-300 select-text">
                  {order.orderNumber}
                </span>
                {renderStatusBadge(order.status)}
              </div>
              <p className="mt-1 font-mono text-xs text-zinc-400">
                銷售時間：{formatDateTime(order.createdAt)} · 收銀員：
                <span className="text-zinc-200 font-medium">{order.cashierName || '店長 Fred'}</span>
                {storeName && (
                  <>
                    {' · 門市：'}
                    <span className="text-zinc-200 font-medium" data-testid="order-detail-store">
                      {storeName}
                    </span>
                  </>
                )}
              </p>
            </div>

            <div className="text-right">
              <span className="text-xs text-zinc-400 block font-mono">實收總金額</span>
              <span className="font-mono text-xl font-bold text-cyan-300">
                {formatCurrency(order.totalAmount)}
              </span>
            </div>
          </div>

          {/* 會員資訊 */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs bg-zinc-900/60 rounded-lg p-2.5 border border-zinc-800/60">
            <div className="flex items-center gap-3">
              <span className="text-zinc-400">購買會員：</span>
              {order.customerId ? (
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-zinc-100 text-sm">{order.customerName}</span>
                  <span className="font-mono text-zinc-400">({order.customerPhone || order.customerId})</span>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      navigateToCustomer(order.customerId!);
                    }}
                    className="ml-2 rounded bg-zinc-800 hover:bg-zinc-700 text-cyan-300 px-2 py-0.5 font-bold transition-colors text-[11px]"
                  >
                    前往會員專頁 ➔
                  </button>
                </div>
              ) : (
                <span className="text-zinc-400 font-medium">現場非會員 (散客)</span>
              )}
            </div>
          </div>

          {order.note && (
            <div
              className="flex items-start gap-3 text-xs bg-zinc-900/60 rounded-lg p-2.5 border border-zinc-800/60"
              data-testid="order-note"
            >
              <span className="text-zinc-400 shrink-0">訂單備註：</span>
              <span className="text-amber-300 whitespace-pre-wrap break-words">{order.note}</span>
            </div>
          )}
        </div>

        {/* 當前退貨品項提示橫幅 (若從退貨列表點入) */}
        {currentReturnItem && (
          <div className="rounded-xl border border-rose-500/60 bg-rose-950/40 p-3.5 space-y-1.5 shadow-sm">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="flex h-5 w-5 items-center justify-center rounded-full bg-rose-500 text-white text-xs font-bold">
                  ↩️
                </span>
                <span className="font-bold text-rose-200 text-sm">
                  正在購物車中辦理退貨：【{currentReturnItem.name}】
                </span>
              </div>
              <span className="font-mono text-sm font-bold text-rose-300">
                折抵金額 {formatCurrency(Math.abs(currentReturnItem.unitPrice * currentReturnItem.quantity))}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-rose-200/80 font-mono pl-7">
              <span>退貨數量：{Math.abs(currentReturnItem.quantity)} 件</span>
              <span>退貨成交單價：{formatCurrency(currentReturnItem.unitPrice)}</span>
              <span>退貨原因：{currentReturnItem.returnReason || '未填寫'}</span>
              <span>
                庫存處理：
                {currentReturnItem.restock === false ? (
                  <span className="text-amber-400 font-bold">→ 退至退貨庫存點</span>
                ) : (
                  <span className="text-emerald-400 font-bold">✓ 回補至門市現貨</span>
                )}
              </span>
            </div>
          </div>
        )}

        {/* 原始銷售商品清單 */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs font-mono text-zinc-400 px-1 font-medium">
            <span>原單銷售品項 (共 {order.items.length} 項 / {totalQty} 件)</span>
            <span>單價 × 數量 = 小計</span>
          </div>

          <div className="space-y-2">
            {order.items.map((item, idx) => {
              const isCurrentReturn = currentReturnItem?.productId === item.productId;
              const returned = item.returnedQuantity ?? 0;
              const remaining = item.quantity - returned;

              return (
                <div
                  key={`${item.productId}-${idx}`}
                  className={`flex items-center justify-between rounded-xl px-4 py-3 text-sm border transition-all ${isCurrentReturn
                      ? 'border-rose-500 bg-rose-950/30 ring-1 ring-rose-500/50 shadow-md'
                      : 'border-zinc-800 bg-zinc-950/60'
                    }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0 pr-3">
                    <span className="font-mono text-xs font-bold text-cyan-400 shrink-0 select-text">
                      {item.sku}
                    </span>
                    <span className="truncate font-semibold text-zinc-100 text-sm select-text">
                      {item.name}
                    </span>
                    {item.scale && (
                      <span className="shrink-0 font-mono text-xs text-zinc-500">
                        ({item.scale})
                      </span>
                    )}
                    {isCurrentReturn && (
                      <span className="shrink-0 rounded bg-rose-500 text-white px-2 py-0.5 text-xs font-bold shadow-sm select-none">
                        本次退貨品項
                      </span>
                    )}
                    {returned > 0 && (
                      <span className="shrink-0 rounded bg-rose-950 px-1.5 py-0.5 text-[11px] font-mono font-bold text-rose-300 border border-rose-800 select-none">
                        已退 {returned} 件 {remaining > 0 ? `(可退: ${remaining})` : '(已退清)'}
                      </span>
                    )}
                    {/* 只標示這一列用點數折抵；實際少收的金額已反映在單價（最低 0）。 */}
                    {item.pointsDiscountApplied && (
                      <span className="shrink-0 rounded border border-violet-500/50 bg-violet-500/15 px-2 py-0.5 text-xs font-bold text-violet-200 select-none">
                        點數折抵
                      </span>
                    )}
                    {item.preorderPickup && item.quantity > 0 && (
                      <span className="shrink-0 rounded border border-sky-500/50 bg-sky-500/15 px-2 py-0.5 text-xs font-bold text-sky-200 select-none">
                        預購取貨
                      </span>
                    )}
                    {item.quantity < 0 ? (
                      <span className={`shrink-0 rounded px-2 py-0.5 text-xs font-bold ${item.restock === false ? 'bg-amber-950 text-amber-300' : 'bg-emerald-950 text-emerald-300'}`}>
                        {item.restock === false ? '→ 退至退貨庫存點' : '✓ 回補至門市現貨'}
                      </span>
                    ) : item.inventoryLocationName ? (
                      <span className="shrink-0 rounded bg-zinc-800/80 px-2 py-0.5 text-xs text-zinc-300 font-mono">
                        庫存點 {item.inventoryLocationName}
                      </span>
                    ) : null}
                    {item.note && (
                      <span className="shrink-0 rounded bg-zinc-800/80 px-2 py-0.5 text-xs text-amber-300/90 font-mono">
                        {item.note}
                      </span>
                    )}
                  </div>

                  {receiptLineBreakdown ? (
                    <ReceiptStyleLineAmounts item={item} />
                  ) : (
                    <div className="font-mono text-right shrink-0 text-sm">
                      <span className="text-zinc-400 select-none">
                        {formatCurrency(item.unitPrice)} × {item.quantity} ={' '}
                      </span>
                      <span className="font-bold text-cyan-200 select-text">
                        {formatCurrency(item.subtotal)}
                      </span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* 金額結算彙整 */}
        <div className="pt-1">
          <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-3.5 space-y-2 text-xs font-mono">
            <p className="text-zinc-400 font-bold border-b border-zinc-800/80 pb-1">金額結算彙整</p>
            <div className="space-y-1.5 text-zinc-300">
              <div className="flex justify-between">
                <span className="text-zinc-400">商品原價</span>
                <span>{formatCurrency(breakdown.originalTotal)}</span>
              </div>
              {order.shippingFee > 0 && (
                <div className="flex justify-between text-cyan-300">
                  <span>門市運費</span>
                  <span>+{formatCurrency(order.shippingFee)}</span>
                </div>
              )}
              {breakdown.pointsDiscount !== 0 && (
                <div className="flex justify-between text-violet-300">
                  <span>點數折抵</span>
                  <span>{formatSignedCurrency(-breakdown.pointsDiscount)}</span>
                </div>
              )}
              {breakdown.priceAdjustment !== 0 && (
                <div className="flex justify-between text-rose-400">
                  <span>價格調整</span>
                  <span>{formatSignedCurrency(breakdown.priceAdjustment)}</span>
                </div>
              )}
              <div className="flex justify-between text-sm font-bold text-cyan-300 pt-2 border-t border-zinc-800">
                <span>實收總金額</span>
                <span>{formatCurrency(order.totalAmount)}</span>
              </div>
              {/* 付款方式寫在實收總金額下方。結帳只會有一筆付款；舊資料若有多筆，逐筆列出金額。 */}
              <div className="flex justify-between text-zinc-300" data-testid="order-payment-methods">
                <span className="text-zinc-400">付款方式</span>
                {order.payments.length > 1 ? (
                  <span className="text-right space-y-0.5">
                    {order.payments.map((p, i) => (
                      <span key={i} className="block">
                        {paymentMethodLabel(p.type, p.name)} {formatCurrency(p.amount)}
                      </span>
                    ))}
                  </span>
                ) : (
                  <span className="font-bold text-zinc-100">
                    {order.payments[0] ? paymentMethodLabel(order.payments[0].type, order.payments[0].name) : '未標示'}
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* 付款方式變更紀錄 */}
        {(order.paymentChanges?.length ?? 0) > 0 && (
          <div
            className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-3.5 space-y-2 text-xs"
            data-testid="payment-change-history"
          >
            <p className="text-zinc-400 font-bold border-b border-zinc-800/80 pb-1">付款方式變更紀錄</p>
            <ul className="space-y-2">
              {order.paymentChanges!.map((change) => (
                <li key={change.id} className="space-y-0.5">
                  <div className="font-mono text-zinc-400">
                    {formatReceiptDateTime(change.changedAt)} · {change.changedBy}
                  </div>
                  {changedLines(change).map((line) => (
                    <div key={line.key} className="text-zinc-200">
                      {change.after.length > 1 && (
                        <span className="font-mono text-zinc-400 mr-2">{formatCurrency(line.amount)}</span>
                      )}
                      {line.from} <span className="text-zinc-500">→</span>{' '}
                      <span className="font-bold text-cyan-300">{line.to}</span>
                    </div>
                  ))}
                  {change.reason && <div className="text-amber-300">原因：{change.reason}</div>}
                </li>
              ))}
            </ul>
          </div>
        )}

      </div>
    </Modal>
  );
}

/**
 * 與收據「結帳明細」相同的品項金額：沒有差額時一列「成交單價 × 數量 = 小計」；
 * 有改價或點數折抵時，第一列是原價單價 × 數量 = 原價小計，第二列縮排是「價格調整」或「點數折抵」（帶正負號）。
 */
function ReceiptStyleLineAmounts({ item }: { item: CheckoutOrder['items'][number] }) {
  const rows = receiptMoneyRows(item);
  return (
    <div
      className="grid shrink-0 grid-cols-[max-content_max-content_max-content_max-content_max-content] items-baseline gap-y-0.5 font-mono text-sm"
      data-testid="order-detail-line-amounts"
    >
      {rows.map((row) => {
        const tone = row.indent ? 'text-xs text-amber-300' : '';
        return (
          <Fragment key={row.key}>
            <span className={row.indent ? 'whitespace-nowrap pl-4 pr-3 text-right text-xs text-amber-300' : 'whitespace-nowrap pr-3'}>
              {row.indent ? row.label : ''}
            </span>
            <span className={`whitespace-nowrap text-right ${tone || 'text-zinc-400'}`}>{row.unitLabel}</span>
            <span className={`whitespace-nowrap px-1 text-center ${tone || 'text-zinc-400'}`}>×</span>
            <span className={`whitespace-nowrap pr-2 text-left ${tone || 'text-zinc-300'}`}>{row.quantity}</span>
            <span className={`whitespace-nowrap text-right font-bold ${tone || 'text-cyan-200'}`}>{row.amountLabel}</span>
          </Fragment>
        );
      })}
    </div>
  );
}

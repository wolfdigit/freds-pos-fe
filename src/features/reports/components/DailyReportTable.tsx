import { useState } from 'react';
import { AutoLoadSentinel, AUTO_LOAD_ROOT_ATTR, supportsAutoLoad } from '@/components/common/AutoLoadSentinel';
import type { CheckoutOrder } from '@/types/checkout';
import { orderKind } from '@/types/checkout';
import { orderBusinessDate, orderProcessedDate } from '@/utils/orderDates';
import type { DailyReportSummary } from '@/types/report';
import { paymentMethodLabel } from '@/types/report';
import { Badge } from '@/components/common/Badge';
import { Button } from '@/components/common/Button';
import { Spinner } from '@/components/feedback/Spinner';
import { formatCurrency } from '@/utils/currency';
import { formatDateTime } from '@/utils/date';
import { reportDiscountSplit } from '../hooks/useDailyReport';
import { OrderDetailModal } from '@/features/checkout/components/OrderDetailModal';
import { orderStoreName } from '../orderStore';
import { EditOrderPaymentsModal } from './EditOrderPaymentsModal';
import { canEditOrderPayments } from '@/auth/permissions';
import { useSessionStore } from '@/store/sessionStore';

interface DailyReportTableProps {
  orders: CheckoutOrder[];
  summary: DailyReportSummary;
  selectedDate: string;
  /** 日報顯示「日期／當日」，月報顯示「月份／當月」。 */
  periodKind?: 'day' | 'month';
  selectedPaymentMethod: string;
  availableDates: string[];
  onSelectDate: (date: string) => void;
  /** 所有門市，或選了不只一間門市時，多一欄「門市」。 */
  showStoreColumn?: boolean;
  /** 現有門市名稱；訂單 branchId 對不到時門市留空。 */
  storeNames?: ReadonlySet<string>;
  /** 收銀員帳號 id 對應篩選按鈕上的名稱；對不到時沿用訂單上的 cashierName。 */
  cashierLabels?: ReadonlyMap<string, string>;
  /** 更改付款方式後重新載入報表（已載入的明細會保留）。 */
  onOrderUpdated?: () => void | Promise<void>;
  pageTotal?: number;
  hasMore?: boolean;
  isLoadingMore?: boolean;
  loadMoreFailed?: boolean;
  onLoadMore?: () => void;
  /** 點數折抵金額連到同一日期或月份的點數兌換報表。 */
  onOpenPoints?: () => void;
}

const NO_STORES: ReadonlySet<string> = new Set();
const NO_CASHIERS: ReadonlyMap<string, string> = new Map();

/**
 * 日報表的實收金額已含折抵／折讓，所以用正向表示：
 * 減價顯示 NT$ 40，加價（負折讓）顯示 −NT$ 40，讓 原價 = 實收 + 點數折抵 + 折讓 成立。
 */
export function reportAddonAmount(amount: number): string {
  if (Math.round(amount) < 0) return `−${formatCurrency(Math.abs(amount))}`;
  return formatCurrency(amount);
}

/**
 * 計算每一列是否視覺上附掛在正上方的原售貨單下。
 * 只有緊跟在原單（或同原單的連續退貨單）之後的有綁原單退貨才標為 true。
 */
export function computeAttachedReturns(orders: readonly CheckoutOrder[]): boolean[] {
  const result: boolean[] = [];
  let currentRootId: string | null = null;
  for (const order of orders) {
    const kind = orderKind(order);
    if (kind === 'return' && currentRootId !== null) {
      const matchesRoot = order.items.some(
        (item) => item.quantity < 0 && item.originalOrderId === currentRootId,
      );
      if (matchesRoot) {
        result.push(true);
        continue;
      }
    }
    result.push(false);
    currentRootId = kind === 'return' ? null : order.id;
  }
  return result;
}

export function DailyReportTable({
  orders,
  summary,
  selectedDate,
  periodKind = 'day',
  selectedPaymentMethod,
  availableDates,
  onSelectDate,
  showStoreColumn = false,
  storeNames = NO_STORES,
  cashierLabels = NO_CASHIERS,
  onOrderUpdated,
  pageTotal = 0,
  hasMore = false,
  isLoadingMore = false,
  loadMoreFailed = false,
  onLoadMore,
  onOpenPoints,
}: DailyReportTableProps) {
  const [selectedOrder, setSelectedOrder] = useState<CheckoutOrder | null>(null);
  const [editingPayments, setEditingPayments] = useState(false);
  const userRole = useSessionStore((state) => state.userRole);
  const loginStoreName = useSessionStore((state) => state.storeName);
  const canEditSelected =
    selectedOrder !== null && canEditOrderPayments(userRole, loginStoreName, selectedOrder.branchId);

  const renderStatusBadge = (status: CheckoutOrder['status']) => {
    switch (status) {
      case 'refunded':
        return <Badge color="rose" className="px-1.5 py-0 text-[11px] leading-4">已全額退款</Badge>;
      case 'partially_refunded':
        return <Badge color="amber" className="px-1.5 py-0 text-[11px] leading-4">部分已退款</Badge>;
      case 'completed':
        return null;
      default:
        return <Badge color="emerald" className="px-1.5 py-0 text-[11px] leading-4">正常完成</Badge>;
    }
  };

  const renderPaymentBadges = (payments: CheckoutOrder['payments']) => {
    if (!payments || payments.length === 0) {
      return <Badge color="zinc" className="px-1.5 py-0 text-[11px] leading-4">未標示</Badge>;
    }
    return (
      <div className="flex flex-wrap gap-1">
        {payments.map((p, idx) => {
          let badgeColor: 'emerald' | 'purple' | 'cyan' | 'amber' | 'zinc' = 'zinc';
          if (p.type === 'cash') badgeColor = 'emerald';
          else if (p.type.startsWith('bank_transfer')) badgeColor = 'purple';
          else if (p.type.startsWith('credit_card')) badgeColor = 'cyan';
          else if (p.type === 'line_pay') badgeColor = 'amber';

          return (
            <Badge key={idx} color={badgeColor} className="whitespace-nowrap px-1.5 py-0 font-mono text-[11px] leading-4">
              <span>{paymentMethodLabel(p.type, p.name)}</span>
              <span className="ml-1 font-bold">{formatCurrency(p.amount)}</span>
            </Badge>
          );
        })}
      </div>
    );
  };

  const orderCount = summary.totalOrdersCount;
  const saleCount = orderCount - summary.totalReturnOrdersCount;
  const returnCount = orderCount - saleCount;

  return (
    <div className="flex min-h-[20rem] min-w-0 flex-1 basis-0 flex-col overflow-hidden">
      <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 border-b border-zinc-800/80 bg-zinc-950/40 px-3 py-1" data-testid="report-list-heading">
        <span className="text-sm font-bold text-zinc-100">明細清單</span>
        <span className="whitespace-nowrap font-mono text-sm text-zinc-300">
          訂單共 <span className="font-bold text-cyan-300">{orderCount}</span> 筆
        </span>
        <span className="whitespace-nowrap font-mono text-sm text-zinc-300">
          銷售 <span className="font-bold text-amber-400">{saleCount}</span> 筆
        </span>
        <span className="whitespace-nowrap font-mono text-sm text-zinc-300">
          退貨 <span className="font-bold text-rose-400">{returnCount}</span> 筆
        </span>
        {/* 分段載入指示：還沒載完時顯示進度，載完就只留上面的總筆數。 */}
        {pageTotal > 0 && orders.length < pageTotal && (
          <span className="ml-auto whitespace-nowrap font-mono text-xs text-zinc-400" data-testid="report-load-progress">
            已載入 {orders.length} / {pageTotal} 筆
          </span>
        )}
      </div>

      {orders.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center py-12 text-center px-4">
          <h3 className="text-base font-semibold text-zinc-300">
            在 {selectedDate} 查無符合條件的結帳紀錄
          </h3>
          <p className="mt-1 text-sm text-zinc-500">
            {selectedPaymentMethod !== 'all'
              ? `請嘗試切換至「所有付款方式」或選擇其他有營業資料的${periodKind === 'month' ? '月份' : '日期'}`
              : periodKind === 'month'
                ? '該月份尚無任何銷售或退貨交易'
                : '該日期尚無任何銷售或退貨交易'}
          </p>

          {periodKind !== 'month' && availableDates.length > 0 && (
            <div className="mt-4 flex flex-wrap items-center justify-center gap-1.5">
              <span className="text-sm text-zinc-400">快速切換日期：</span>
              {availableDates.slice(0, 4).map((d) => (
                <button
                  key={d}
                  onClick={() => onSelectDate(d)}
                  className="rounded-md border border-zinc-700 bg-zinc-800/80 px-2.5 py-1 text-sm font-mono text-cyan-300 hover:border-cyan-500 hover:bg-cyan-950/40 transition-colors"
                >
                  {d}
                </button>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 overflow-auto" data-testid="daily-report-scroll" {...{ [AUTO_LOAD_ROOT_ATTR]: '' }}>
          <table className="w-full table-fixed border-collapse text-left text-sm">
            <thead className="sticky top-0 z-10 border-b border-zinc-800 bg-zinc-950 text-xs font-semibold uppercase text-zinc-400 shadow-sm">
              <tr>
                <th className={`${showStoreColumn ? 'w-[12%]' : 'w-[14%]'} whitespace-nowrap px-2.5 py-1`}>單號 / 狀態</th>
                {showStoreColumn && <th className="w-[8%] whitespace-nowrap px-2 py-1">門市</th>}
                <th className={`${showStoreColumn ? 'w-[10%]' : 'w-[11%]'} whitespace-nowrap px-2 py-1`}>時間 / 收銀員</th>
                <th className={`${showStoreColumn ? 'w-[11%]' : 'w-[12%]'} whitespace-nowrap px-2 py-1`}>顧客 / 會員</th>
                <th className={`${showStoreColumn ? 'w-[26%]' : 'w-[28%]'} whitespace-nowrap px-2 py-1`}>品項摘要</th>
                <th className={`${showStoreColumn ? 'w-[13%]' : 'w-[15%]'} whitespace-nowrap px-2 py-1`}>付款方式與金額</th>
                <th className="w-[10%] whitespace-nowrap px-2 py-1 text-right">訂單總額</th>
                <th className="w-[10%] px-2 py-1 text-center">查看明細</th>
              </tr>
            </thead>
            <tbody className="font-sans">
              {(() => {
                const attachedFlags = computeAttachedReturns(orders);
                return orders.map((order, orderIndex) => {
                const isAttachedReturn = attachedFlags[orderIndex] ?? false;
                const createdLabel = formatDateTime(order.createdAt);
                const [orderDate, orderClock] = createdLabel.split(' ');
                // 跨日退貨列在原單那天：辦理日不是這天時顯示完整日期。
                const processedElsewhere = periodKind === 'day' && orderProcessedDate(order) !== orderBusinessDate(order);
                const showOrderDate = (periodKind === 'month' || processedElsewhere) && Boolean(orderClock);
                const kind = orderKind(order);
                const { discount, points } = reportDiscountSplit(order);

                return (
                  <tr
                    key={order.id}
                    data-attached-return={isAttachedReturn ? 'true' : undefined}
                    className={
                      isAttachedReturn
                        ? 'border-t border-dashed border-rose-500/20 bg-rose-500/[0.04] hover:bg-rose-500/[0.08] transition-colors group'
                        : 'border-t border-zinc-800/60 first:border-t-0 hover:bg-zinc-800/40 transition-colors group'
                    }
                  >
                    {/* 單號與狀態 */}
                    <td className={isAttachedReturn ? 'border-l-2 border-rose-500/60 pl-4 pr-2.5 py-1' : 'px-2.5 py-1'}>
                      <div className={isAttachedReturn ? 'flex items-start gap-1.5' : ''}>
                        {isAttachedReturn && (
                          <span aria-hidden="true" className="shrink-0 select-none font-mono text-sm leading-tight text-rose-400/80">
                            └
                          </span>
                        )}
                        <div className="flex min-w-0 flex-wrap items-center gap-1">
                          <span className="font-mono text-sm font-bold leading-tight text-zinc-100">{order.orderNumber}</span>
                          {renderStatusBadge(order.status)}
                          {kind === 'return' && (
                            <Badge color="rose" className="px-1.5 py-0 text-[11px] leading-4">退貨</Badge>
                          )}
                          {kind === 'exchange' && (
                            <Badge color="amber" className="px-1.5 py-0 text-[11px] leading-4">換貨</Badge>
                          )}
                        </div>
                      </div>
                    </td>

                    {showStoreColumn && (
                      <td className="whitespace-nowrap px-2 py-1 text-sm font-medium text-zinc-200" data-testid="report-order-store">
                        {orderStoreName(order, storeNames)}
                      </td>
                    )}

                    {/* 時間與收銀員 */}
                    <td className="px-2 py-1">
                      <div className="whitespace-nowrap font-mono text-sm font-semibold leading-tight text-zinc-200">
                        {showOrderDate ? `${orderDate.slice(5)} ${orderClock}` : (orderClock || createdLabel)}
                      </div>
                      <div className="text-xs leading-tight text-zinc-400">{cashierLabels.get(order.cashierId) || order.cashierName}</div>
                    </td>

                    {/* 顧客 */}
                    <td className="px-2 py-1">
                      {order.customerId ? (
                        <div>
                          <span className="text-sm font-semibold leading-tight text-cyan-300 hover:underline">
                            {order.customerName}
                          </span>
                          {order.customerPhone && (
                            <div className="font-mono text-xs leading-tight text-zinc-400">
                              {order.customerPhone}
                            </div>
                          )}
                        </div>
                      ) : (
                        <span className="text-sm text-zinc-400">散客</span>
                      )}
                    </td>

                    {/* 品項摘要 */}
                    <td className="px-2 py-1">
                      <div className="space-y-0.5">
                        {(order.items.length > 3 ? order.items.slice(0, 2) : order.items).map((item, idx) => (
                          <div
                            key={idx}
                            className="flex items-center justify-between gap-2 truncate text-xs leading-tight"
                          >
                            <span
                              className={`truncate ${
                                item.quantity < 0 ? 'text-rose-300 font-semibold' : 'text-zinc-200'
                              }`}
                              title={item.name}
                            >
                              {item.name}
                            </span>
                            <span
                              className={`font-mono shrink-0 ${
                                item.quantity < 0 ? 'text-rose-400 font-bold' : 'text-zinc-300'
                              }`}
                            >
                              x {item.quantity}
                            </span>
                          </div>
                        ))}
                        {order.items.length > 3 && (
                          <div className="text-xs italic leading-tight text-zinc-400">
                            …等共 {order.items.length} 項品項
                          </div>
                        )}
                      </div>
                    </td>

                    {/* 付款方式與金額 */}
                    <td className="px-2 py-1">
                      {renderPaymentBadges(order.payments)}
                    </td>

                    {/* 訂單總額 */}
                    <td className="px-2 py-1 text-right font-mono">
                      <div
                        className={`text-sm font-bold leading-tight ${
                          order.totalAmount < 0 ? 'text-rose-400' : 'text-zinc-100'
                        }`}
                      >
                        {formatCurrency(order.totalAmount)}
                      </div>
                      {points !== 0 && (
                        <div className="font-mono text-xs leading-tight">
                          <span className="text-zinc-400">點數折抵 </span>
                          <span className="text-cyan-300">{reportAddonAmount(points)}</span>
                        </div>
                      )}
                      {discount !== 0 && (
                        <div className="font-mono text-xs leading-tight">
                          <span className="text-zinc-400">折讓 </span>
                          <span className="text-cyan-300">{reportAddonAmount(discount)}</span>
                        </div>
                      )}
                    </td>

                    <td className="whitespace-nowrap px-2 py-1 text-center">
                      <Button
                        size="sm"
                        variant="secondary"
                        aria-label="查看明細"
                        title="查看明細"
                        onClick={() => setSelectedOrder(order)}
                        className="whitespace-nowrap px-2 py-1 text-sm leading-none"
                      >
                        🔍︎
                      </Button>
                    </td>
                  </tr>
                );
              });
              })()}
            </tbody>
          </table>
          {hasMore && isLoadingMore && (
            <div className="flex items-center justify-center gap-1.5 py-2 text-xs text-zinc-400" role="status" data-testid="auto-load-status">
              <Spinner size="sm" />
              載入中…
            </div>
          )}
          {hasMore && loadMoreFailed && !isLoadingMore && (
            <div className="flex items-center justify-center gap-2 py-2 text-xs text-rose-300" role="alert">
              載入失敗
              <Button
                variant="secondary"
                size="sm"
                className="px-2 py-0.5 text-xs"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => onLoadMore?.()}
              >
                重試
              </Button>
            </div>
          )}
          {hasMore && !supportsAutoLoad() && !isLoadingMore && !loadMoreFailed && (
            <div className="flex items-center justify-center py-2">
              <Button variant="secondary" size="sm" className="px-2 py-0.5 text-xs" onClick={() => onLoadMore?.()}>
                載入更多
              </Button>
            </div>
          )}
          {onLoadMore && (
            <AutoLoadSentinel
              enabled={hasMore && !isLoadingMore && !loadMoreFailed}
              onReach={onLoadMore}
              watchKey={orders.length}
            />
          )}
        </div>
        </div>
      )}

      {/* 付款統計與當日結算貼在內容區底部；沒有明細時也留著，點數折抵仍可從這裡打開。 */}
      <div className="shrink-0 bg-zinc-950 shadow-[0_-2px_4px_rgba(0,0,0,0.45)]">
        <table className="w-full border-collapse font-sans">
          <tbody>
            {summary.paymentStats.length > 0 && (
              <tr className="bg-zinc-900 [&>td]:bg-zinc-900 [&>td]:shadow-[inset_0_-1px_0_theme(colors.zinc.800)]">
                <td className="px-2 py-0.5">
                    <div className="flex w-full min-w-0 items-stretch gap-1">
                      {summary.paymentStats.map((stat) => {
                        let accent = 'border-l-zinc-500';
                        let amountClass = 'text-zinc-400';
                        if (stat.type === 'cash') {
                          accent = 'border-l-emerald-400';
                          amountClass = 'text-emerald-400';
                        } else if (stat.type.startsWith('bank_transfer')) {
                          accent = 'border-l-purple-400';
                          amountClass = 'text-purple-400';
                        } else if (stat.type.startsWith('credit_card')) {
                          accent = 'border-l-cyan-400';
                          amountClass = 'text-cyan-400';
                        } else if (stat.type === 'line_pay') {
                          accent = 'border-l-amber-400';
                          amountClass = 'text-amber-400';
                        }
                        return (
                          <div key={stat.type} className={`min-w-0 flex-1 rounded-md border border-zinc-800 border-l-2 bg-zinc-950/80 px-1.5 py-0.5 ${accent}`}>
                            <div className="truncate text-[11px] font-bold leading-tight text-zinc-200">
                              {stat.label}
                              <span className="ml-1 font-mono text-[10px] font-medium text-zinc-400">共 {stat.count} 筆</span>
                            </div>
                            <div className={`mt-0.5 font-mono text-sm font-extrabold leading-tight ${amountClass}`}>
                              {formatCurrency(stat.totalAmount)}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </td>
                </tr>
              )}

              <tr className="bg-zinc-950 font-bold [&>td]:bg-zinc-950 [&>td]:shadow-[inset_0_1px_0_theme(colors.zinc.700)]">
                <td className="px-3 py-1.5">
                  <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1" data-testid="report-settlement">
                    <span className="whitespace-nowrap font-mono text-sm font-semibold text-zinc-300">
                      <span>{selectedDate}</span> <span>總營業額</span>{' '}
                      <span className="text-xl font-black leading-none text-cyan-300">{formatCurrency(summary.totalRevenue)}</span>
                    </span>
                    {onOpenPoints ? (
                      <button
                        type="button"
                        data-testid="points-discount-footer-link"
                        onClick={onOpenPoints}
                        className="cursor-pointer whitespace-nowrap border-0 bg-transparent p-0 font-mono text-sm font-semibold text-zinc-300 hover:underline underline-offset-2"
                      >
                        <span>點數折抵</span> <span className="text-amber-400">{reportAddonAmount(summary.totalPointsDiscountAmount)}</span>
                      </button>
                    ) : (
                      <span className="whitespace-nowrap font-mono text-sm font-semibold text-zinc-300">
                        <span>點數折抵</span> <span className="text-amber-400">{reportAddonAmount(summary.totalPointsDiscountAmount)}</span>
                      </span>
                    )}
                    <span className="whitespace-nowrap font-mono text-sm font-semibold text-zinc-300">
                      <span>折讓</span> <span className="text-amber-400">{reportAddonAmount(summary.totalDiscountAmount)}</span>
                    </span>
                    <span className="whitespace-nowrap font-mono text-sm font-semibold text-zinc-300">
                      <span>退款:</span> <span className="text-rose-400">{formatCurrency(summary.cashOutflow)}</span>
                    </span>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
      </div>

      {/* 原始單據明細彈窗 */}
      <OrderDetailModal
        open={selectedOrder !== null}
        order={selectedOrder}
        storeName={selectedOrder ? orderStoreName(selectedOrder, storeNames) : undefined}
        onClose={() => setSelectedOrder(null)}
        onEditPayments={canEditSelected ? () => setEditingPayments(true) : undefined}
        paymentEditLocked={selectedOrder !== null && !canEditSelected}
      />
      <EditOrderPaymentsModal
        open={editingPayments && selectedOrder !== null}
        order={selectedOrder}
        onClose={() => setEditingPayments(false)}
        onSaved={(updated) => {
          setEditingPayments(false);
          setSelectedOrder(updated);
          void onOrderUpdated?.();
        }}
      />
    </div>
  );
}

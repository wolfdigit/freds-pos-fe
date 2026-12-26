import { useState } from 'react';
import { AutoLoadSentinel, AUTO_LOAD_ROOT_ATTR, supportsAutoLoad } from '@/components/common/AutoLoadSentinel';
import { Badge } from '@/components/common/Badge';
import { Button } from '@/components/common/Button';
import { Spinner } from '@/components/feedback/Spinner';
import type { CheckoutOrder } from '@/types/checkout';
import type { CrossPeriodRefunds } from '@/types/report';
import { paymentMethodLabel } from '@/types/report';
import { formatCurrency } from '@/utils/currency';
import { formatDateTime } from '@/utils/date';
import { orderBusinessDate } from '@/utils/orderDates';
import { OrderDetailModal } from '@/features/checkout/components/OrderDetailModal';
import { canEditOrderPayments } from '@/auth/permissions';
import { useSessionStore } from '@/store/sessionStore';
import { reportDiscountSplit } from '../hooks/useDailyReport';
import { orderStoreName } from '../orderStore';
import { EditOrderPaymentsModal } from './EditOrderPaymentsModal';
import { reportAddonAmount } from './DailyReportTable';

interface CrossPeriodRefundsPanelProps {
  periodKind: 'day' | 'month';
  summary: CrossPeriodRefunds;
  expanded: boolean;
  onToggle: () => void;
  orders: CheckoutOrder[];
  total: number;
  isLoading: boolean;
  loadFailed: boolean;
  hasMore: boolean;
  isLoadingMore: boolean;
  loadMoreFailed: boolean;
  onLoadMore: () => void;
  onRetry: () => void;
  showStoreColumn?: boolean;
  storeNames?: ReadonlySet<string>;
  onOrderUpdated?: () => void | Promise<void>;
}

const NO_STORES: ReadonlySet<string> = new Set();

/** 負數金額顯示 −NT$ x。 */
function signedAmount(amount: number): string {
  if (Math.round(amount) < 0) return `−${formatCurrency(Math.abs(amount))}`;
  return formatCurrency(amount);
}

/**
 * 跨日（日報）／跨月（月報）退款：本期辦理、歸屬營業日在本期外的退貨單。
 * 不計入本期加總，另外列示並依付款方式拆開；明細捲到底自動載入。
 */
export function CrossPeriodRefundsPanel({
  periodKind,
  summary,
  expanded,
  onToggle,
  orders,
  total,
  isLoading,
  loadFailed,
  hasMore,
  isLoadingMore,
  loadMoreFailed,
  onLoadMore,
  onRetry,
  showStoreColumn = false,
  storeNames = NO_STORES,
  onOrderUpdated,
}: CrossPeriodRefundsPanelProps) {
  const title = periodKind === 'month' ? '跨月退款' : '跨日退款';
  const [selectedOrder, setSelectedOrder] = useState<CheckoutOrder | null>(null);
  const [editingPayments, setEditingPayments] = useState(false);
  const userRole = useSessionStore((state) => state.userRole);
  const loginStoreName = useSessionStore((state) => state.storeName);
  const canEditSelected =
    selectedOrder !== null && canEditOrderPayments(userRole, loginStoreName, selectedOrder.branchId);

  return (
    <div className="flex shrink-0 flex-col rounded-lg border border-rose-500/30 bg-zinc-950/60" data-testid="cross-period-refunds">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-1">
        <span className="text-sm font-bold text-rose-200">{title}</span>
        <span className="whitespace-nowrap rounded-full border border-rose-500/30 bg-rose-500/10 px-2 py-0.5 font-mono text-xs font-semibold text-rose-300">
          {summary.count} 單 / {summary.returnedQuantity} 件
        </span>
        {expanded && !isLoading && !loadFailed && total > 0 && orders.length < total && (
          <span className="font-mono text-xs text-zinc-400" data-testid="cross-period-load-progress">
            已載入 {orders.length} / {total} 筆
          </span>
        )}
        <span className="whitespace-nowrap font-mono text-sm font-bold text-rose-300" data-testid="cross-period-refund-amount">
          退款 {formatCurrency(summary.refundAmount)}
        </span>
        <div className="flex flex-wrap items-center gap-1" data-testid="cross-period-payments">
          {summary.paymentStats.map((stat) => (
            <span
              key={stat.type}
              className="whitespace-nowrap rounded-md border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 font-mono text-xs text-zinc-200"
            >
              {stat.label} <strong className={stat.totalAmount < 0 ? 'text-rose-300' : 'text-zinc-100'}>{signedAmount(stat.totalAmount)}</strong>
            </span>
          ))}
        </div>
        <Button
          variant="secondary"
          size="sm"
          className="ml-auto px-2 py-0.5 text-xs"
          onClick={onToggle}
          aria-expanded={expanded}
          data-testid="cross-period-toggle"
        >
          {expanded ? '收合明細' : '展開明細'}
        </Button>
      </div>

      {expanded && (
        <div className="max-h-64 min-h-0 overflow-auto border-t border-zinc-800" data-testid="cross-period-scroll" {...{ [AUTO_LOAD_ROOT_ATTR]: '' }}>
          {isLoading ? (
            <div className="flex items-center justify-center gap-1.5 py-3 text-xs text-zinc-400" role="status">
              <Spinner size="sm" />
              載入中…
            </div>
          ) : loadFailed ? (
            <div className="flex items-center justify-center gap-2 py-3 text-xs text-rose-300" role="alert">
              載入失敗
              <Button variant="secondary" size="sm" className="px-2 py-0.5 text-xs" onClick={onRetry}>
                重試
              </Button>
            </div>
          ) : (
            <>
              <table className="w-full table-fixed border-collapse text-left text-sm">
                <thead className="sticky top-0 z-10 border-b border-zinc-800 bg-zinc-950 text-xs font-semibold text-zinc-400">
                  <tr>
                    <th className="w-[14%] whitespace-nowrap px-2.5 py-1">單號</th>
                    {showStoreColumn && <th className="w-[8%] whitespace-nowrap px-2 py-1">門市</th>}
                    <th className="w-[13%] whitespace-nowrap px-2 py-1">辦理時間 / 收銀員</th>
                    <th className="w-[10%] whitespace-nowrap px-2 py-1">歸屬營業日</th>
                    <th className="w-[11%] whitespace-nowrap px-2 py-1">顧客 / 會員</th>
                    <th className="w-[18%] whitespace-nowrap px-2 py-1">品項摘要</th>
                    <th className="w-[14%] whitespace-nowrap px-2 py-1">付款方式與金額</th>
                    <th className="w-[10%] whitespace-nowrap px-2 py-1 text-right">退款金額</th>
                    <th className="w-[8%] whitespace-nowrap px-2 py-1 text-center">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/60">
                  {orders.map((order) => {
                    const { discount, points } = reportDiscountSplit(order);
                    return (
                      <tr key={order.id} className="hover:bg-zinc-800/40" data-testid="cross-period-row">
                        <td className="px-2.5 py-1 font-mono text-sm font-bold text-zinc-100">{order.orderNumber}</td>
                        {showStoreColumn && (
                          <td className="whitespace-nowrap px-2 py-1 text-sm text-zinc-200">{orderStoreName(order, storeNames)}</td>
                        )}
                        <td className="px-2 py-1">
                          <div className="font-mono text-sm leading-tight text-zinc-200">{formatDateTime(order.createdAt)}</div>
                          <div className="text-xs leading-tight text-zinc-400">{order.cashierName}</div>
                        </td>
                        <td className="whitespace-nowrap px-2 py-1 font-mono text-sm text-zinc-200" data-testid="cross-period-business-date">
                          {orderBusinessDate(order)}
                        </td>
                        <td className="px-2 py-1 text-sm">
                          {order.customerId ? (
                            <span className="font-semibold text-cyan-300">{order.customerName}</span>
                          ) : (
                            <span className="text-zinc-400">散客</span>
                          )}
                        </td>
                        <td className="px-2 py-1">
                          <div className="space-y-0.5">
                            {order.items.slice(0, 2).map((item, idx) => (
                              <div key={idx} className="flex items-center justify-between gap-2 truncate text-xs leading-tight">
                                <span className="truncate text-rose-300" title={item.name}>{item.name}</span>
                                <span className="shrink-0 font-mono text-rose-400">x {item.quantity}</span>
                              </div>
                            ))}
                            {order.items.length > 2 && (
                              <div className="text-xs italic leading-tight text-zinc-400">...等共 {order.items.length} 項品項</div>
                            )}
                          </div>
                        </td>
                        <td className="px-2 py-1">
                          <div className="flex flex-wrap gap-1">
                            {order.payments.map((p, idx) => (
                              <Badge key={idx} color="zinc" className="whitespace-nowrap px-1.5 py-0 font-mono text-[11px] leading-4">
                                <span>{paymentMethodLabel(p.type, p.name)}</span>
                                <span className="ml-1 font-bold">{formatCurrency(p.amount)}</span>
                              </Badge>
                            ))}
                          </div>
                        </td>
                        <td className="px-2 py-1 text-right font-mono">
                          <div className="text-sm font-bold text-rose-400">{formatCurrency(order.totalAmount)}</div>
                          {points !== 0 && (
                            <div className="text-xs leading-tight text-amber-400">點數折抵 {reportAddonAmount(points)}</div>
                          )}
                          {discount !== 0 && (
                            <div className="text-xs leading-tight text-amber-400">折讓 {reportAddonAmount(discount)}</div>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-2 py-1 text-center">
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => setSelectedOrder(order)}
                            className="whitespace-nowrap px-2.5 py-1 text-xs font-semibold"
                          >
                            查看明細
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {hasMore && isLoadingMore && (
                <div className="flex items-center justify-center gap-1.5 py-2 text-xs text-zinc-400" role="status">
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
                    onClick={onLoadMore}
                  >
                    重試
                  </Button>
                </div>
              )}
              {hasMore && !supportsAutoLoad() && !isLoadingMore && !loadMoreFailed && (
                <div className="flex items-center justify-center py-2">
                  <Button variant="secondary" size="sm" className="px-2 py-0.5 text-xs" onClick={onLoadMore}>
                    載入更多
                  </Button>
                </div>
              )}
              <AutoLoadSentinel
                enabled={hasMore && !isLoadingMore && !loadMoreFailed}
                onReach={onLoadMore}
                watchKey={orders.length}
              />
            </>
          )}
        </div>
      )}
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

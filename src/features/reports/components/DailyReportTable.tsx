import { useState } from 'react';
import { AutoLoadSentinel, AUTO_LOAD_ROOT_ATTR, supportsAutoLoad } from '@/components/common/AutoLoadSentinel';
import type { CheckoutOrder } from '@/types/checkout';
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
function reportAddonAmount(amount: number): string {
  if (Math.round(amount) < 0) return `−${formatCurrency(Math.abs(amount))}`;
  return formatCurrency(amount);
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
  // 底部加總列的說明欄跨到「品項摘要」為止；多一欄門市時多跨一欄。
  const labelSpan = showStoreColumn ? 5 : 4;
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

  return (
    <div className="flex min-h-[20rem] min-w-0 flex-1 basis-0 flex-col overflow-hidden">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-zinc-800/80 bg-zinc-950/40 px-3 py-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-bold text-zinc-100">結帳與退換貨明細清單</span>
          <span className="rounded-full border border-cyan-500/20 bg-cyan-500/10 px-2 py-0.5 font-mono text-xs font-semibold text-cyan-300">
            共 {pageTotal} 筆紀錄
          </span>
          {pageTotal > 0 && orders.length < pageTotal && (
            <span className="font-mono text-xs text-zinc-400" data-testid="report-load-progress">
              已載入 {orders.length} / {pageTotal} 筆
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <div className="font-mono text-xs text-zinc-400">
            {periodKind === 'month' ? '報表月份：' : '報表日期：'}<span className="font-semibold text-zinc-200">{selectedDate}</span>
          </div>
        </div>
      </div>

      <ReportSummaryStrip
        summary={summary}
        filtered={selectedPaymentMethod !== 'all'}
        periodKind={periodKind}
        onOpenPoints={onOpenPoints}
      />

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
                <th className={`${showStoreColumn ? 'w-[16%]' : 'w-[20%]'} whitespace-nowrap px-2 py-1`}>品項摘要</th>
                <th className={`${showStoreColumn ? 'w-[14%]' : 'w-[16%]'} whitespace-nowrap px-2 py-1`}>付款方式與金額</th>
                <th className="w-[8%] whitespace-nowrap px-2 py-1 text-center">退貨件數</th>
                <th className="w-[11%] whitespace-nowrap px-2 py-1 text-right">訂單總額</th>
                <th className={`${showStoreColumn ? 'w-[10%]' : 'w-[8%]'} whitespace-nowrap px-2 py-1 text-center`}>操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/60 font-sans">
              {orders.map((order) => {
                const timeStr = formatDateTime(order.createdAt).split(' ')[1] || order.createdAt;
                const returnItems = order.items.filter((i) => i.quantity < 0);
                const returnQtyTotal = returnItems.reduce((s, i) => s + Math.abs(i.quantity), 0);
                const isReturnOrder = returnItems.length > 0;
                const { discount, points } = reportDiscountSplit(order);

                return (
                  <tr
                    key={order.id}
                    className="hover:bg-zinc-800/40 transition-colors group"
                  >
                    {/* 單號與狀態 */}
                    <td className="px-2.5 py-1">
                      <div className="flex flex-wrap items-center gap-1">
                        <span className="font-mono text-sm font-bold leading-tight text-zinc-100">{order.orderNumber}</span>
                        {renderStatusBadge(order.status)}
                        {isReturnOrder && (
                          <Badge color="rose" className="px-1.5 py-0 text-[11px] leading-4">含退換貨</Badge>
                        )}
                      </div>
                    </td>

                    {showStoreColumn && (
                      <td className="whitespace-nowrap px-2 py-1 text-sm font-medium text-zinc-200" data-testid="report-order-store">
                        {orderStoreName(order, storeNames)}
                      </td>
                    )}

                    {/* 時間與收銀員 */}
                    <td className="px-2 py-1">
                      <div className="font-mono text-sm font-semibold leading-tight text-zinc-200">{timeStr}</div>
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
                    <td className="max-w-[16rem] px-2 py-1">
                      <div className="space-y-0.5">
                        {order.items.slice(0, 2).map((item, idx) => (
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
                              {item.quantity < 0 && '🔄 [退貨] '}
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
                        {order.items.length > 2 && (
                          <div className="text-xs italic leading-tight text-zinc-400">
                            ...等共 {order.items.length} 項品項
                          </div>
                        )}
                      </div>
                    </td>

                    {/* 付款方式與金額 */}
                    <td className="px-2 py-1">
                      {renderPaymentBadges(order.payments)}
                    </td>

                    {/* 退貨件數 */}
                    <td className="px-2 py-1 text-center">
                      {returnQtyTotal > 0 ? (
                        <span className="inline-flex items-center justify-center rounded-full border border-rose-500/30 bg-rose-500/20 px-1.5 py-0 font-mono text-[11px] font-bold leading-4 text-rose-300">
                          -{returnQtyTotal} 件
                        </span>
                      ) : (
                        <span className="font-mono text-xs text-zinc-500">0</span>
                      )}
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
                        <div className="font-mono text-xs leading-tight text-amber-400">
                          點數折抵 {reportAddonAmount(points)}
                        </div>
                      )}
                      {discount !== 0 && (
                        <div className="font-mono text-xs leading-tight text-amber-400">
                          折讓 {reportAddonAmount(discount)}
                        </div>
                      )}
                    </td>

                    {/* 操作按鈕 */}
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
        {/* 付款加總與當日結算貼在內容區底部；明細不夠高時，空白留在最後一列和這裡之間。 */}
        <div className="shrink-0 bg-zinc-950 shadow-[0_-2px_4px_rgba(0,0,0,0.45)]">
          <table className="w-full border-collapse font-sans">
            <tbody>
              {/* 各付款方式加總收成一列，避免每種付款各佔一列把明細擠掉。 */}
              {summary.paymentStats.length > 0 && (
                <tr className="bg-zinc-900 [&>td]:bg-zinc-900 [&>td]:shadow-[inset_0_-1px_0_theme(colors.zinc.800)]">
                  <td colSpan={labelSpan + 4} className="px-2 py-0.5">
                    <div className="flex w-full min-w-0 items-stretch gap-1">
                      {summary.paymentStats.map((stat) => {
                        let accent = 'border-l-zinc-500';
                        if (stat.type === 'cash') accent = 'border-l-emerald-400';
                        else if (stat.type.startsWith('bank_transfer')) accent = 'border-l-purple-400';
                        else if (stat.type.startsWith('credit_card')) accent = 'border-l-cyan-400';
                        else if (stat.type === 'line_pay') accent = 'border-l-amber-400';
                        const amountClass =
                          stat.type === 'cash'
                            ? 'text-emerald-300'
                            : stat.totalAmount < 0
                              ? 'text-rose-400'
                              : 'text-zinc-100';
                        return (
                          <div key={stat.type} className={`min-w-0 flex-1 rounded-md border border-zinc-800 border-l-2 bg-zinc-950/80 px-1.5 py-0.5 ${accent}`}>
                            <div className="flex items-baseline justify-between gap-1">
                              <span className="min-w-0 text-[11px] font-bold leading-tight text-zinc-200">
                                {stat.type === 'cash' ? '現金支付加總' : `${stat.label} 付款加總`}
                              </span>
                              <span className={`shrink-0 font-mono text-sm font-extrabold leading-tight ${amountClass}`}>
                                {formatCurrency(stat.totalAmount)}
                              </span>
                            </div>
                            <div className="mt-0.5 whitespace-nowrap font-mono text-[10px] leading-4 text-zinc-400">
                              共 {stat.count} 筆 · 佔 {stat.percentage.toFixed(1)}%
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </td>
                </tr>
              )}

              {/* 當日結算總計列 */}
              <tr className="bg-zinc-950 font-bold [&>td]:bg-zinc-950 [&>td]:shadow-[inset_0_1px_0_theme(colors.zinc.700)]">
                <td colSpan={labelSpan + 4} className="px-3 py-1.5">
                  {/* 1536 維持單列；更窄時才換行，避免總計被切出畫面。 */}
                  <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 min-[1536px]:flex-nowrap">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-base font-extrabold tracking-wide text-zinc-100">{periodKind === 'month' ? '當月結算總計' : '當日結算總計'}</span>
                      <span className="whitespace-nowrap rounded-md border border-zinc-700 bg-zinc-800 px-2 py-0.5 font-mono text-sm leading-5 text-zinc-200">
                        訂單共 <strong className="text-zinc-100">{summary.totalOrdersCount}</strong> 筆
                      </span>
                      <span className="whitespace-nowrap rounded-md border border-zinc-700 bg-zinc-800 px-2 py-0.5 font-mono text-sm leading-5 text-zinc-300">
                        正數銷售: <strong className="text-zinc-100">{summary.totalSoldQuantity}</strong> 件
                      </span>
                      <span className="whitespace-nowrap font-mono text-sm font-medium text-zinc-300">
                        共 {summary.paymentStats.length} 種付款管道
                      </span>
                      <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-rose-500/40 bg-rose-950/40 px-2 py-0.5 font-mono text-sm font-extrabold leading-5 text-rose-300">
                        退貨: {summary.totalReturnedQuantity > 0 ? `-${summary.totalReturnedQuantity} 件` : '0 件'}
                      </span>
                      {(summary.cashInflow > 0 || summary.cashOutflow > 0) && (
                        <span className="whitespace-nowrap font-mono text-sm font-medium text-zinc-300">
                          (收現 <span className="text-emerald-400">+{formatCurrency(summary.cashInflow)}</span>
                          {' / '}
                          退款 <span className="text-rose-400">-{formatCurrency(summary.cashOutflow)}</span>)
                        </span>
                      )}
                    </div>
                    <div className="ml-auto flex flex-wrap items-baseline justify-end gap-x-2.5">
                      <span className="whitespace-nowrap text-sm font-medium text-zinc-300">總營業額 (實收淨額)</span>
                      <span className="whitespace-nowrap font-mono text-xl font-black leading-none text-cyan-300">
                        {formatCurrency(summary.totalRevenue)}
                      </span>
                      {onOpenPoints ? (
                        <button
                          type="button"
                          data-testid="points-discount-footer-link"
                          onClick={onOpenPoints}
                          className={`cursor-pointer whitespace-nowrap border-0 bg-transparent p-0 font-mono text-sm font-semibold hover:underline underline-offset-2 ${
                            summary.totalPointsDiscountAmount !== 0 ? 'text-amber-400' : 'text-zinc-300'
                          }`}
                        >
                          點數折抵 {reportAddonAmount(summary.totalPointsDiscountAmount)}
                        </button>
                      ) : summary.totalPointsDiscountAmount !== 0 ? (
                        <span className="whitespace-nowrap font-mono text-sm font-semibold text-amber-400">點數折抵 {reportAddonAmount(summary.totalPointsDiscountAmount)}</span>
                      ) : null}
                      {summary.totalDiscountAmount !== 0 && (
                        <span className="whitespace-nowrap font-mono text-sm font-semibold text-amber-400">折讓 {reportAddonAmount(summary.totalDiscountAmount)}</span>
                      )}
                    </div>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        </div>
      )}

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

interface ReportSummaryStripProps {
  summary: DailyReportSummary;
  /** 有選付款方式時，退貨與現金仍是全天數字，要標示出來。 */
  filtered: boolean;
}

function SummaryCell({
  label,
  value,
  sub,
  valueClassName,
  onClick,
  testId,
}: {
  label: string;
  value: string;
  sub?: string;
  valueClassName?: string;
  onClick?: () => void;
  testId?: string;
}) {
  const inner = (
    <>
      <div className="whitespace-nowrap text-[10px] font-medium leading-none text-zinc-400">{label}</div>
      <div className={`mt-0.5 whitespace-nowrap font-mono text-sm font-bold leading-none ${valueClassName ?? 'text-zinc-100'}`}>{value}</div>
      {sub && <div className="mt-0.5 truncate whitespace-nowrap font-mono text-[10px] leading-none text-zinc-400" title={sub}>{sub}</div>}
    </>
  );
  if (!onClick) {
    return <div className="min-w-0 px-2 py-0.5">{inner}</div>;
  }
  return (
    <button
      type="button"
      data-testid={testId}
      onClick={onClick}
      className="min-w-0 cursor-pointer border-0 bg-transparent px-2 py-0.5 text-left hover:underline underline-offset-2"
    >
      {inner}
    </button>
  );
}

function ReportSummaryStrip({
  summary,
  filtered,
  periodKind = 'day',
  onOpenPoints,
}: ReportSummaryStripProps & { periodKind?: 'day' | 'month'; onOpenPoints?: () => void }) {
  const wholeDay = filtered ? (periodKind === 'month' ? '（全月）' : '（全天）') : '';
  return (
    <div className="grid shrink-0 grid-cols-7 divide-x divide-zinc-800 border-b border-zinc-800 bg-zinc-950/60 overflow-x-auto">
      <SummaryCell label="營業額" value={formatCurrency(summary.totalRevenue)} valueClassName="text-cyan-300" />
      <SummaryCell label="訂單數" value={`${summary.totalOrdersCount} 筆`} />
      <SummaryCell label="銷售件數" value={`${summary.totalSoldQuantity} 件`} />
      <SummaryCell
        label="點數折抵"
        value={
          summary.totalPointsDiscountAmount !== 0
            ? reportAddonAmount(summary.totalPointsDiscountAmount)
            : formatCurrency(0)
        }
        valueClassName={summary.totalPointsDiscountAmount !== 0 ? 'text-amber-300' : 'text-zinc-100'}
        onClick={onOpenPoints}
        testId="points-discount-strip-link"
      />
      <SummaryCell
        label="折讓"
        value={
          summary.totalDiscountAmount !== 0
            ? reportAddonAmount(summary.totalDiscountAmount)
            : formatCurrency(0)
        }
        valueClassName={summary.totalDiscountAmount !== 0 ? 'text-amber-300' : 'text-zinc-100'}
      />
      <SummaryCell
        label={`退貨${wholeDay}`}
        value={`${summary.totalReturnedQuantity} 件 / ${summary.totalReturnOrdersCount} 單`}
        sub={`退款 ${formatCurrency(summary.totalRefundAmount)}`}
        valueClassName={summary.totalReturnedQuantity > 0 ? 'text-rose-300' : 'text-zinc-100'}
      />
      <SummaryCell
        label={`現金淨額${wholeDay}`}
        value={formatCurrency(summary.totalCashAmount)}
        sub={`流入 +${formatCurrency(summary.cashInflow)} / 流出 -${formatCurrency(summary.cashOutflow)}`}
        valueClassName="text-emerald-300"
      />
    </div>
  );
}

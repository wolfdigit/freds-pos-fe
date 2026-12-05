import { useState } from 'react';
import type { CheckoutOrder } from '@/types/checkout';
import type { DailyReportSummary } from '@/types/report';
import { paymentMethodLabel } from '@/types/report';
import { Badge } from '@/components/common/Badge';
import { Button } from '@/components/common/Button';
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
  selectedPaymentMethod: string;
  availableDates: string[];
  onSelectDate: (date: string) => void;
  /** 所有門市總計時多一欄「門市」。 */
  showStoreColumn?: boolean;
  /** 現有門市名稱；訂單 branchId 對不到時門市留空。 */
  storeNames?: ReadonlySet<string>;
  /** 更改付款方式後重新載入報表。 */
  onOrderUpdated?: () => void | Promise<void>;
  page?: number;
  pageCount?: number;
  pageTotal?: number;
  onPageChange?: (page: number) => void;
}

const NO_STORES: ReadonlySet<string> = new Set();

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
  selectedPaymentMethod,
  availableDates,
  onSelectDate,
  showStoreColumn = false,
  storeNames = NO_STORES,
  onOrderUpdated,
  page = 1,
  pageCount = 1,
  pageTotal = 0,
  onPageChange,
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
        return <Badge color="rose" className="text-sm px-2.5 py-0.5">已全額退款</Badge>;
      case 'partially_refunded':
        return <Badge color="amber" className="text-sm px-2.5 py-0.5">部分已退款</Badge>;
      case 'completed':
      default:
        return <Badge color="emerald" className="text-sm px-2.5 py-0.5">正常完成</Badge>;
    }
  };

  const renderPaymentBadges = (payments: CheckoutOrder['payments']) => {
    if (!payments || payments.length === 0) {
      return <Badge color="zinc" className="text-sm px-2.5 py-0.5">未標示</Badge>;
    }
    return (
      <div className="flex flex-wrap gap-1.5">
        {payments.map((p, idx) => {
          let badgeColor: 'emerald' | 'purple' | 'cyan' | 'amber' | 'zinc' = 'zinc';
          if (p.type === 'cash') badgeColor = 'emerald';
          else if (p.type.startsWith('bank_transfer')) badgeColor = 'purple';
          else if (p.type.startsWith('credit_card')) badgeColor = 'cyan';
          else if (p.type === 'line_pay') badgeColor = 'amber';

          return (
            <Badge key={idx} color={badgeColor} className="text-sm font-mono px-2.5 py-1">
              <span>{paymentMethodLabel(p.type, p.name)}</span>
              <span className="ml-1 font-bold">{formatCurrency(p.amount)}</span>
            </Badge>
          );
        })}
      </div>
    );
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col rounded-xl border border-zinc-800 bg-zinc-900/70 overflow-hidden shadow-xl backdrop-blur-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/80 px-3.5 py-1.5 bg-zinc-950/40 shrink-0">
        <div className="flex items-center gap-2">
          <span className="text-base font-bold text-zinc-100">結帳與退換貨明細清單</span>
          <span className="rounded-full bg-cyan-500/10 px-2 py-0.5 text-xs font-mono font-semibold text-cyan-300 border border-cyan-500/20">
            {orders.length} 筆紀錄
          </span>
        </div>
        <div className="text-xs text-zinc-400 font-mono">
          報表日期：<span className="text-zinc-200 font-semibold">{selectedDate}</span>
        </div>
      </div>

      <ReportSummaryStrip summary={summary} filtered={selectedPaymentMethod !== 'all'} />

      {orders.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center py-12 text-center px-4">
          <h3 className="text-base font-semibold text-zinc-300">
            在 {selectedDate} 查無符合條件的結帳紀錄
          </h3>
          <p className="mt-1 text-sm text-zinc-500">
            {selectedPaymentMethod !== 'all'
              ? '請嘗試切換至「全部付款方式」或選擇其他有營業資料的日期'
              : '該日期尚無任何銷售或退貨交易'}
          </p>

          {availableDates.length > 0 && (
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
        <div className="flex-1 overflow-auto min-h-0">
          <table className="w-full text-left text-base border-collapse">
            <thead className="sticky top-0 z-10 border-b border-zinc-800 bg-zinc-950 text-xs font-semibold uppercase text-zinc-400 shadow-sm">
              <tr>
                <th className="min-w-[8rem] whitespace-nowrap py-1.5 px-3">單號 / 狀態</th>
                {showStoreColumn && <th className="min-w-[5.5rem] whitespace-nowrap py-1.5 px-2.5">門市</th>}
                <th className="min-w-[6.5rem] whitespace-nowrap py-1.5 px-2.5">時間 / 收銀員</th>
                <th className="min-w-[5.5rem] whitespace-nowrap py-1.5 px-2.5">顧客 / 會員</th>
                <th className="w-[22rem] whitespace-nowrap py-1.5 px-2.5">品項摘要</th>
                <th className="min-w-[8rem] whitespace-nowrap py-1.5 px-2.5">付款方式與金額</th>
                <th className="min-w-[5.5rem] whitespace-nowrap py-1.5 px-2.5 text-center">退貨件數</th>
                <th className="min-w-[6.5rem] whitespace-nowrap py-1.5 px-2.5 text-right">訂單總額</th>
                <th className="min-w-[7.5rem] whitespace-nowrap py-1.5 px-2.5 text-center">操作</th>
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
                    <td className="py-3.5 px-3.5">
                      <div className="font-mono text-base font-bold text-zinc-100 flex items-center gap-1.5">
                        <span>{order.orderNumber}</span>
                      </div>
                      <div className="mt-1.5 flex items-center gap-1.5">
                        {renderStatusBadge(order.status)}
                        {isReturnOrder && (
                          <Badge color="rose" className="text-sm px-2.5 py-0.5">含退換貨</Badge>
                        )}
                      </div>
                    </td>

                    {showStoreColumn && (
                      <td className="py-3.5 px-3 whitespace-nowrap text-base font-medium text-zinc-200" data-testid="report-order-store">
                        {orderStoreName(order, storeNames)}
                      </td>
                    )}

                    {/* 時間與收銀員 */}
                    <td className="py-3.5 px-3">
                      <div className="font-mono text-base font-semibold text-zinc-200">{timeStr}</div>
                      <div className="text-sm text-zinc-400">{order.cashierName}</div>
                    </td>

                    {/* 顧客 */}
                    <td className="py-3.5 px-3">
                      {order.customerId ? (
                        <div>
                          <span className="text-base font-semibold text-cyan-300 hover:underline">
                            {order.customerName}
                          </span>
                          {order.customerPhone && (
                            <div className="text-sm font-mono text-zinc-400">
                              {order.customerPhone}
                            </div>
                          )}
                        </div>
                      ) : (
                        <span className="text-base text-zinc-400">散客</span>
                      )}
                    </td>

                    {/* 品項摘要 */}
                    <td className="max-w-[24rem] py-3.5 px-3">
                      <div className="space-y-1">
                        {order.items.slice(0, 2).map((item, idx) => (
                          <div
                            key={idx}
                            className="flex items-center justify-between gap-2.5 text-base truncate"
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
                          <div className="text-sm text-zinc-400 italic">
                            ...等共 {order.items.length} 項品項
                          </div>
                        )}
                      </div>
                    </td>

                    {/* 付款方式與金額 */}
                    <td className="py-3.5 px-3">
                      {renderPaymentBadges(order.payments)}
                    </td>

                    {/* 退貨件數 */}
                    <td className="py-3.5 px-3 text-center">
                      {returnQtyTotal > 0 ? (
                        <span className="inline-flex items-center justify-center rounded-full bg-rose-500/20 px-2.5 py-0.5 text-sm font-mono font-bold text-rose-300 border border-rose-500/30">
                          -{returnQtyTotal} 件
                        </span>
                      ) : (
                        <span className="text-sm font-mono text-zinc-500">0</span>
                      )}
                    </td>

                    {/* 訂單總額 */}
                    <td className="py-3.5 px-3 text-right font-mono">
                      <div
                        className={`text-lg font-bold ${
                          order.totalAmount < 0 ? 'text-rose-400' : 'text-zinc-100'
                        }`}
                      >
                        {formatCurrency(order.totalAmount)}
                      </div>
                      {points !== 0 && (
                        <div className="text-sm text-amber-400 font-mono">
                          點數折抵 {reportAddonAmount(points)}
                        </div>
                      )}
                      {discount !== 0 && (
                        <div className="text-sm text-amber-400 font-mono">
                          折讓 {reportAddonAmount(discount)}
                        </div>
                      )}
                    </td>

                    {/* 操作按鈕 */}
                    <td className="min-w-[8rem] whitespace-nowrap py-3.5 px-3 text-center">
                      <Button
                        size="md"
                        variant="secondary"
                        onClick={() => setSelectedOrder(order)}
                        className="whitespace-nowrap px-4 py-2 text-base font-semibold"
                      >
                        查看明細
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>

            {/* 表格最末行總計 (Footer Summary Rows)
                border-collapse 表格的格線由表格本身繪製、不會跟著 sticky 的 tfoot 移動，
                捲動時格線位置會露出後方訂單文字。所以 tfoot 內一律不用 border，
                分隔線改用畫在儲存格底色內的 inset 陰影。 */}
            <tfoot className="sticky bottom-0 z-10 bg-zinc-900 font-sans shadow-[0_-6px_12px_rgba(0,0,0,0.45)]">
              {/* 1. 各付款方式獨立加總列 */}
              {summary.paymentStats.map((stat) => {
                let badgeColor: 'emerald' | 'purple' | 'cyan' | 'amber' | 'zinc' = 'zinc';
                if (stat.type === 'cash') badgeColor = 'emerald';
                else if (stat.type.startsWith('bank_transfer')) badgeColor = 'purple';
                else if (stat.type.startsWith('credit_card')) badgeColor = 'cyan';
                else if (stat.type === 'line_pay') badgeColor = 'amber';

                return (
                  <tr key={stat.type} className="bg-zinc-900 [&>td]:bg-zinc-900 [&>td]:shadow-[inset_0_-1px_0_theme(colors.zinc.800)]">
                    {/* 付款方式說明 (跨 4 欄) */}
                    <td colSpan={labelSpan} className="py-1.5 px-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-sm font-bold text-zinc-200">
                          {stat.type === 'cash' ? '現金支付加總' : `${stat.label} 付款加總`}
                        </span>
                        <span className="rounded bg-zinc-800/90 px-2 py-0.5 text-xs font-mono text-zinc-300 border border-zinc-700">
                          共 {stat.count} 筆交易
                        </span>
                        <span className="rounded bg-zinc-800/90 px-2 py-0.5 text-xs font-mono text-cyan-300 border border-zinc-700">
                          佔 {stat.percentage.toFixed(1)}%
                        </span>
                        {stat.type === 'cash' && (summary.cashInflow > 0 || summary.cashOutflow > 0) && (
                          <span className="text-xs font-mono text-zinc-400">
                            (收現: <span className="text-emerald-400">+{formatCurrency(summary.cashInflow)}</span> / 退款: <span className="text-rose-400">-{formatCurrency(summary.cashOutflow)}</span>)
                          </span>
                        )}
                      </div>
                    </td>

                    {/* 付款方式標籤 */}
                    <td className="py-1.5 px-2.5 whitespace-nowrap">
                      <Badge color={badgeColor} className="text-xs font-semibold px-2 py-0.5">
                        {stat.label}
                      </Badge>
                    </td>

                    {/* 退貨標記欄位空白 */}
                    <td className="py-1.5 px-2.5 text-center text-xs font-mono text-zinc-600">
                      -
                    </td>

                    {/* 該付款方式金額加總 */}
                    <td className="py-1.5 px-2.5 text-right font-mono whitespace-nowrap">
                      <div
                        className={`text-base font-extrabold leading-tight ${
                          stat.type === 'cash'
                            ? 'text-emerald-300'
                            : stat.totalAmount < 0
                            ? 'text-rose-400'
                            : 'text-zinc-100'
                        }`}
                      >
                        {formatCurrency(stat.totalAmount)}
                      </div>
                    </td>

                    {/* 操作空白 */}
                    <td className="py-1.5 px-2.5 text-center text-xs text-zinc-600">
                      -
                    </td>
                  </tr>
                );
              })}

              {/* 2. 當日結算總計列 (Grand Total) */}
              <tr className="bg-zinc-950 font-bold [&>td]:bg-zinc-950 [&>td]:shadow-[inset_0_1px_0_theme(colors.zinc.700)]">
                {/* 總計標籤與訂單筆數說明 (跨 4 欄) */}
                <td colSpan={labelSpan} className="py-1.5 px-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-extrabold text-zinc-100 tracking-wide flex items-center gap-1.5">
                      當日結算總計
                    </span>
                    <span className="rounded-md bg-zinc-800 px-2 py-0.5 text-xs font-mono text-zinc-200 border border-zinc-700">
                      訂單共 <strong className="text-zinc-100">{summary.totalOrdersCount}</strong> 筆
                    </span>
                    <span className="rounded-md bg-zinc-800 px-2 py-0.5 text-xs font-mono text-zinc-300 border border-zinc-700">
                      正數銷售: <strong className="text-zinc-100">{summary.totalSoldQuantity}</strong> 件
                    </span>
                  </div>
                </td>

                {/* 付款管道總覽 */}
                <td className="py-1.5 px-2.5 whitespace-nowrap">
                  <span className="text-xs font-mono text-zinc-400">
                    共 {summary.paymentStats.length} 種付款管道
                  </span>
                </td>

                {/* 當日退貨件數總計 */}
                <td className="py-1.5 px-2.5 text-center whitespace-nowrap">
                  <div className="inline-flex items-center justify-center gap-1 rounded-md border border-rose-500/40 bg-rose-950/40 px-2 py-0.5 text-xs font-mono font-extrabold text-rose-300 whitespace-nowrap">
                    <span>退貨:</span>
                    <span>{summary.totalReturnedQuantity > 0 ? `-${summary.totalReturnedQuantity} 件` : '0 件'}</span>
                  </div>
                </td>

                {/* 當日總營業額 (營收淨額) */}
                <td className="py-1.5 px-2.5 text-right whitespace-nowrap">
                  <div className="flex items-baseline justify-end gap-1.5 leading-tight">
                    <span className="text-xs text-zinc-400 font-normal">總營業額 (實收淨額)</span>
                    <span className="text-lg font-black font-mono text-cyan-300">
                      {formatCurrency(summary.totalRevenue)}
                    </span>
                  </div>
                  {(summary.totalPointsDiscountAmount !== 0 || summary.totalDiscountAmount !== 0) && (
                    <div className="flex items-center justify-end gap-2 text-xs font-mono font-normal leading-tight mt-0.5">
                      {summary.totalPointsDiscountAmount !== 0 && (
                        <span className="text-amber-400">點數折抵 {reportAddonAmount(summary.totalPointsDiscountAmount)}</span>
                      )}
                      {summary.totalDiscountAmount !== 0 && (
                        <span className="text-amber-400">折讓 {reportAddonAmount(summary.totalDiscountAmount)}</span>
                      )}
                    </div>
                  )}
                </td>

                {/* 操作空白欄 */}
                <td className="py-1.5 px-2.5 text-center text-xs text-zinc-600">
                  -
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      {onPageChange && pageTotal > 0 && (
        <div className="flex items-center justify-end gap-3 px-3 py-2 text-sm text-zinc-300" data-testid="daily-report-pager">
          <span className="font-mono text-xs text-zinc-400">
            共 {pageTotal} 筆 · 第 {page} / {pageCount} 頁
          </span>
          <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => onPageChange(page - 1)}>
            上一頁
          </Button>
          <Button size="sm" variant="secondary" disabled={page >= pageCount} onClick={() => onPageChange(page + 1)}>
            下一頁
          </Button>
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

function SummaryCell({ label, value, sub, valueClassName }: { label: string; value: string; sub?: string; valueClassName?: string }) {
  return (
    <div className="min-w-0 px-2.5 py-1">
      <div className="text-[11px] font-medium text-zinc-400 leading-tight whitespace-nowrap">{label}</div>
      <div className={`font-mono text-sm font-bold leading-tight whitespace-nowrap ${valueClassName ?? 'text-zinc-100'}`}>{value}</div>
      {sub && <div className="font-mono text-[10px] leading-tight text-zinc-400 whitespace-nowrap truncate" title={sub}>{sub}</div>}
    </div>
  );
}

function ReportSummaryStrip({ summary, filtered }: ReportSummaryStripProps) {
  const wholeDay = filtered ? '（全天）' : '';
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

import { POINTS_DISCOUNT_AMOUNT, type CheckoutOrder } from '@/types/checkout';
import type { PointsRedemptionReport } from '@/types/report';
import { normalizePointsRedemption, paymentMethodLabel } from '@/types/report';
import { formatReceiptDateTime } from '@/utils/date';
import { formatPointsQuantity } from './components/PointsRedemptionSection';

export interface PointsRedemptionExportMeta {
  periodKind: 'day' | 'month';
  periodLabel: string;
  storeLabel: string;
  paymentLabel: string;
  cashierLabel: string;
}

export interface PointsRedemptionDetailRow {
  createdAtLabel: string;
  orderNumber: string;
  storeName: string;
  paymentLabel: string;
  cashierName: string;
  kind: '兌換' | '退貨';
  name: string;
  sku: string;
  quantityLabel: string;
  originalPrice: number;
  pointsDiscount: number;
}

function csvCell(value: string | number): string {
  const text = String(value);
  if (/[",\n\r]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

function csvLine(cells: Array<string | number>): string {
  return cells.map(csvCell).join(',');
}

/** 點數折扣 = min(原價, 360) × 數量；退貨數量為負。 */
function pointsDiscountForLine(originalPrice: number, quantity: number): number {
  return Math.min(Math.max(0, originalPrice), POINTS_DISCOUNT_AMOUNT) * quantity;
}

function orderPaymentLabel(order: CheckoutOrder): string {
  const labels = (order.payments ?? []).map((payment) => paymentMethodLabel(payment.type, payment.name));
  return labels.length > 0 ? [...new Set(labels)].join('、') : '';
}

/** 檔名：點數兌換日報表_YYYY-MM-DD.csv / 點數兌換月報表_YYYY-MM.csv */
export function pointsRedemptionExportFilename(periodKind: 'day' | 'month', periodLabel: string): string {
  const title = periodKind === 'month' ? '點數兌換月報表' : '點數兌換日報表';
  return `${title}_${periodLabel}.csv`;
}

/** 檔名：點數兌換明細_YYYY-MM-DD.csv / 點數兌換明細_YYYY-MM.csv */
export function pointsRedemptionDetailFilename(_periodKind: 'day' | 'month', periodLabel: string): string {
  return `點數兌換明細_${periodLabel}.csv`;
}

/**
 * 從已篩選的訂單抽出點數兌換／退貨列。退貨算在退貨單的營業日與門市。
 * 只讀 orderNumber，不用內部 id。
 */
export function collectPointsRedemptionDetailRows(orders: CheckoutOrder[]): PointsRedemptionDetailRow[] {
  const rows: PointsRedemptionDetailRow[] = [];
  for (const order of orders) {
    for (const item of order.items ?? []) {
      if (!item?.pointsDiscountApplied) continue;
      const quantity = item.quantity || 0;
      const isReturn = quantity < 0;
      const originalPrice =
        typeof item.originalPrice === 'number' && Number.isFinite(item.originalPrice) ? item.originalPrice : 0;
      rows.push({
        createdAtLabel: formatReceiptDateTime(order.createdAt),
        orderNumber: order.orderNumber || '',
        storeName: order.branchName || order.branchId || '',
        paymentLabel: orderPaymentLabel(order),
        cashierName: order.cashierName || '',
        kind: isReturn ? '退貨' : '兌換',
        name: item.name || '未命名品項',
        sku: item.sku || '',
        quantityLabel: formatPointsQuantity(quantity),
        originalPrice,
        pointsDiscount: pointsDiscountForLine(originalPrice, quantity),
      });
    }
  }
  return rows;
}

/**
 * 點數兌換報表 CSV（含 BOM）。摘要與畫面上的兌換／退貨分列一致，數量退貨寫成「退N」。
 * 篩選條件寫在檔頭；品項列已是套用篩選後的結果。
 */
export function buildPointsRedemptionCsv(
  report: PointsRedemptionReport | undefined,
  meta: PointsRedemptionExportMeta,
): string {
  const data = normalizePointsRedemption(report);
  const title = meta.periodKind === 'month' ? '點數兌換月報表' : '點數兌換日報表';
  const periodKey = meta.periodKind === 'month' ? '月份' : '日期';
  const lines = [
    csvLine(['報表', title]),
    csvLine([periodKey, meta.periodLabel]),
    csvLine(['門市', meta.storeLabel]),
    csvLine(['付款方式', meta.paymentLabel]),
    csvLine(['收銀員', meta.cashierLabel]),
    csvLine(['兌換件數', formatPointsQuantity(data.redeemedQuantity)]),
    csvLine(['兌換折扣', data.redeemedDiscountAmount]),
    csvLine(['退貨件數', formatPointsQuantity(data.returnedQuantity)]),
    csvLine(['退貨折扣', data.returnedDiscountAmount]),
    csvLine(['淨件數', formatPointsQuantity(data.totalQuantity)]),
    csvLine(['淨折扣', data.totalDiscountAmount]),
    '',
    csvLine(['品名', '貨號', '數量', '折扣金額']),
    ...data.items.map((item) =>
      csvLine([
        item.name || '未命名品項',
        item.sku || '',
        formatPointsQuantity(item.quantity),
        item.discountAmount,
      ]),
    ),
  ];
  return `\uFEFF${lines.join('\n')}\n`;
}

function triggerCsvDownload(csv: string, filename: string): void {
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * 點數兌換明細 CSV（含 BOM）。一列一筆有點數旗標的訂單品項；兌換與退貨分列，數量退貨寫成「退N」。
 * 篩選條件寫在檔頭；品項列來自已套用篩選的訂單。
 */
export function buildPointsRedemptionDetailCsv(
  orders: CheckoutOrder[],
  meta: PointsRedemptionExportMeta,
): string {
  const rows = collectPointsRedemptionDetailRows(orders);
  const title = meta.periodKind === 'month' ? '點數兌換明細（月）' : '點數兌換明細（日）';
  const periodKey = meta.periodKind === 'month' ? '月份' : '日期';
  const lines = [
    csvLine(['報表', title]),
    csvLine([periodKey, meta.periodLabel]),
    csvLine(['門市', meta.storeLabel]),
    csvLine(['付款方式', meta.paymentLabel]),
    csvLine(['收銀員', meta.cashierLabel]),
    '',
    csvLine(['日期時間', '訂單編號', '門市', '付款方式', '收銀員', '類型', '品名', '貨號', '數量', '原價', '點數折抵金額']),
    ...rows.map((row) =>
      csvLine([
        row.createdAtLabel,
        row.orderNumber,
        row.storeName,
        row.paymentLabel,
        row.cashierName,
        row.kind,
        row.name,
        row.sku,
        row.quantityLabel,
        row.originalPrice,
        row.pointsDiscount,
      ]),
    ),
  ];
  return `\uFEFF${lines.join('\n')}\n`;
}

/** 下載目前畫面上的點數兌換報表（已套用門市／付款／收銀員篩選）。 */
export function downloadPointsRedemptionCsv(
  report: PointsRedemptionReport | undefined,
  meta: PointsRedemptionExportMeta,
): void {
  const filename = pointsRedemptionExportFilename(meta.periodKind, meta.periodLabel);
  triggerCsvDownload(buildPointsRedemptionCsv(report, meta), filename);
}

/** 下載點數兌換明細（一列一筆訂單品項）。orders 需已套用日期／門市／付款／收銀員篩選。 */
export function downloadPointsRedemptionDetailCsv(
  orders: CheckoutOrder[],
  meta: PointsRedemptionExportMeta,
): void {
  const filename = pointsRedemptionDetailFilename(meta.periodKind, meta.periodLabel);
  triggerCsvDownload(buildPointsRedemptionDetailCsv(orders, meta), filename);
}

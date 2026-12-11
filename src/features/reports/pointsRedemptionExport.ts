import type { PointsRedemptionReport } from '@/types/report';
import { normalizePointsRedemption } from '@/types/report';
import { formatPointsQuantity } from './components/PointsRedemptionSection';

export interface PointsRedemptionExportMeta {
  periodKind: 'day' | 'month';
  periodLabel: string;
  storeLabel: string;
  paymentLabel: string;
  cashierLabel: string;
}

function csvCell(value: string | number): string {
  const text = String(value);
  if (/[",\n\r]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

function csvLine(cells: Array<string | number>): string {
  return cells.map(csvCell).join(',');
}

/** 檔名：點數兌換日報表_YYYY-MM-DD.csv / 點數兌換月報表_YYYY-MM.csv */
export function pointsRedemptionExportFilename(periodKind: 'day' | 'month', periodLabel: string): string {
  const title = periodKind === 'month' ? '點數兌換月報表' : '點數兌換日報表';
  return `${title}_${periodLabel}.csv`;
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

/** 下載目前畫面上的點數兌換報表（已套用門市／付款／收銀員篩選）。 */
export function downloadPointsRedemptionCsv(
  report: PointsRedemptionReport | undefined,
  meta: PointsRedemptionExportMeta,
): void {
  const filename = pointsRedemptionExportFilename(meta.periodKind, meta.periodLabel);
  triggerCsvDownload(buildPointsRedemptionCsv(report, meta), filename);
}

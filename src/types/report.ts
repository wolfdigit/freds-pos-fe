import type { CheckoutOrder, PaymentMethodType } from './checkout';

export type ReportType = 'daily' | 'monthly';

export interface PaymentMethodOption {
  type: PaymentMethodType | 'all';
  label: string;
}

/** 付款方式顯示名稱的唯一來源。報表、篩選與單據明細都用這份，不用後端或舊資料帶來的 name。 */
export const PAYMENT_METHOD_LABELS: Record<PaymentMethodType, string> = {
  cash: '現金',
  bank_transfer_ctbc: '轉帳(中信)',
  bank_transfer_ubot: '轉帳(聯邦)',
  credit_card_physical: '信用卡',
  credit_card_online: '官網刷卡',
  line_pay: 'LINE Pay',
  cod: '貨到付款',
};

/** 依付款類型取顯示名稱；不認得的類型才退回原始 name 或 type。 */
export function paymentMethodLabel(type: string, fallbackName?: string): string {
  return (PAYMENT_METHOD_LABELS as Record<string, string>)[type] ?? (fallbackName || type);
}

/** 付款明細的 name：跟結帳畫面與後端相同，退款（負數）加「退款」字尾。 */
export function paymentTenderName(type: PaymentMethodType, amount: number): string {
  const label = PAYMENT_METHOD_LABELS[type];
  return amount < 0 ? `${label}退款` : label;
}

export const PAYMENT_METHOD_OPTIONS: PaymentMethodOption[] = [
  { type: 'all', label: '全部付款方式' },
  ...(Object.keys(PAYMENT_METHOD_LABELS) as PaymentMethodType[]).map((type) => ({
    type,
    label: PAYMENT_METHOD_LABELS[type],
  })),
];

export interface PaymentMethodStat {
  type: PaymentMethodType;
  label: string;
  count: number;
  totalAmount: number;
  percentage: number;
}

/**
 * 跨日（日報）／跨月（月報）退款：本期辦理、但歸屬營業日不在本期的退貨單。
 * 已從原單那天／那個月扣掉，不計入本期加總，只另外列示。門市篩選用辦理門市。
 */
export interface CrossPeriodRefunds {
  count: number;
  returnedQuantity: number;
  /** 退款金額（正數）。 */
  refundAmount: number;
  /** 依付款方式；totalAmount 為付款列加總（退款為負數）。 */
  paymentStats: PaymentMethodStat[];
}

export function emptyCrossPeriodRefunds(): CrossPeriodRefunds {
  return { count: 0, returnedQuantity: 0, refundAmount: 0, paymentStats: [] };
}

export interface DailyReportSummary {
  date: string;
  /** 當日現金總額加總 (包含現金收取與現金退款支出之淨額) */
  totalCashAmount: number;
  /** 現金收款總計 (正數銷售現金) */
  cashInflow: number;
  /** 現金退款總計 (退貨現金支出) */
  cashOutflow: number;
  /** 當日退貨件數總計 (所有品項 quantity < 0 之數量絕對值加總) */
  totalReturnedQuantity: number;
  /** 當日退貨訂單數 (含有退貨品項的單據總數) */
  totalReturnOrdersCount: number;
  /** 當日退款金額總計 (所有退貨品項金額加總) */
  totalRefundAmount: number;
  /** 符合篩選條件的訂單總數 */
  totalOrdersCount: number;
  /** 符合篩選條件的總營業額 (訂單 totalAmount 加總) */
  totalRevenue: number;
  /** 銷售品項總件數 (正數品項加總) */
  totalSoldQuantity: number;
  /** 折讓（手動改價）總額，不含點數折抵。減價為正。 */
  totalDiscountAmount: number;
  /** 點數折抵總額。有點數旗標的列 Σ min(原價, 360) × 數量（扣到 0 為止）；退貨為負。 */
  totalPointsDiscountAmount: number;
  /** 各付款方式統計分析 */
  paymentStats: PaymentMethodStat[];
  /** 跨日／跨月退款（不在上面的加總裡）。舊後端沒有這個欄位。 */
  crossPeriodRefunds?: CrossPeriodRefunds;
  /** 當日結帳訂單清單 (符合篩選)。畫面改為分頁後，這裡只放目前這一頁。 */
  orders: CheckoutOrder[];
}

/** GET /checkout/reports/daily 的加總，不含訂單明細。 */
export type DailyReportTotals = Omit<DailyReportSummary, 'orders'>;

/** GET /checkout/reports/daily 的查詢條件。 */
export interface DailyReportQuery {
  businessDate: string;
  storeName?: string;
  paymentMethod?: PaymentMethodType | 'all';
}


/** GET /checkout/reports/monthly 的加總，不含訂單明細。 */
export interface MonthlyReportTotals extends Omit<DailyReportTotals, 'date'> {
  month: string;
}

/** GET /checkout/reports/monthly 的查詢條件。 */
export interface MonthlyReportQuery {
  month: string;
  storeName?: string;
  paymentMethod?: PaymentMethodType | 'all';
}

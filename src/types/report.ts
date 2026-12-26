import type { CheckoutOrder, PaymentMethodType } from './checkout';

export type ReportType = 'daily' | 'monthly';

export interface PaymentMethodOption {
  type: PaymentMethodType | 'all';
  label: string;
}

/** 付款方式顯示名稱的唯一來源。報表、篩選與單據明細都用這份，不用後端或舊資料帶來的 name。
 * 鍵序就是顯示順序：門市付款（現金、轉帳、信用卡、LINE Pay）在前，網購（官網刷卡、貨到付款）在後。 */
export const PAYMENT_METHOD_LABELS: Record<PaymentMethodType, string> = {
  cash: '現金支付',
  bank_transfer_ctbc: '中信轉帳',
  bank_transfer_ubot: '聯邦轉帳',
  credit_card_physical: '信用卡付款',
  line_pay: 'LINE Pay',
  credit_card_online: '官網刷卡',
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

/** 點數兌換報表的一列。兌換與退貨分開列，不互相抵銷；退貨數量與折扣為負數。 */
export interface PointsRedemptionItem {
  productId: string;
  sku: string;
  name: string;
  quantity: number;
  discountAmount: number;
  /** 這一列是退貨。缺欄位時用 quantity < 0 判斷。 */
  isReturn: boolean;
}

/**
 * 該日／該月的點數兌換。兌換與退貨分列。
 * 淨額 totalQuantity／totalDiscountAmount 仍保留；拆開的件數與折扣在 redeemed*／returned*。
 * returnedQuantity、returnedDiscountAmount 為負數。
 */
export interface PointsRedemptionReport {
  items: PointsRedemptionItem[];
  redeemedQuantity: number;
  redeemedDiscountAmount: number;
  returnedQuantity: number;
  returnedDiscountAmount: number;
  totalQuantity: number;
  totalDiscountAmount: number;
}

export function emptyPointsRedemption(): PointsRedemptionReport {
  return {
    items: [],
    redeemedQuantity: 0,
    redeemedDiscountAmount: 0,
    returnedQuantity: 0,
    returnedDiscountAmount: 0,
    totalQuantity: 0,
    totalDiscountAmount: 0,
  };
}

function finiteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function comparePointsText(left: string, right: string): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

/** 兌換列在前、退貨列在後；同一邊再依貨號、品名、productId。 */
export function sortPointsRedemptionItems(items: PointsRedemptionItem[]): PointsRedemptionItem[] {
  return [...items].sort(
    (left, right) =>
      Number(left.isReturn) - Number(right.isReturn) ||
      comparePointsText(left.sku, right.sku) ||
      comparePointsText(left.name, right.name) ||
      comparePointsText(left.productId, right.productId),
  );
}

export function pointsRedemptionFromItems(items: PointsRedemptionItem[]): PointsRedemptionReport {
  const sorted = sortPointsRedemptionItems(items);
  const redeemed = sorted.filter((item) => !item.isReturn);
  const returned = sorted.filter((item) => item.isReturn);
  const redeemedQuantity = redeemed.reduce((sum, item) => sum + item.quantity, 0);
  const redeemedDiscountAmount = redeemed.reduce((sum, item) => sum + item.discountAmount, 0);
  const returnedQuantity = returned.reduce((sum, item) => sum + item.quantity, 0);
  const returnedDiscountAmount = returned.reduce((sum, item) => sum + item.discountAmount, 0);
  return {
    items: sorted,
    redeemedQuantity,
    redeemedDiscountAmount,
    returnedQuantity,
    returnedDiscountAmount,
    totalQuantity: redeemedQuantity + returnedQuantity,
    totalDiscountAmount: redeemedDiscountAmount + returnedDiscountAmount,
  };
}

/**
 * 舊版日／月報 API 還沒有 pointsRedemption 時當成空報表，避免畫面在後端上線前當掉。
 * 沒有 isReturn 時用數量正負判斷。沒有拆開的件數／折扣時，由品項加總。
 */
export function normalizePointsRedemption(value: unknown): PointsRedemptionReport {
  if (!value || typeof value !== 'object') return emptyPointsRedemption();
  const raw = value as {
    items?: unknown;
    redeemedQuantity?: unknown;
    redeemedDiscountAmount?: unknown;
    returnedQuantity?: unknown;
    returnedDiscountAmount?: unknown;
    totalQuantity?: unknown;
    totalDiscountAmount?: unknown;
  };
  if (!Array.isArray(raw.items)) return emptyPointsRedemption();
  const items: PointsRedemptionItem[] = [];
  for (const entry of raw.items) {
    if (!entry || typeof entry !== 'object') continue;
    const row = entry as Record<string, unknown>;
    const quantity = finiteNumber(row.quantity);
    const discountAmount = finiteNumber(row.discountAmount);
    if (quantity === null || discountAmount === null) continue;
    items.push({
      productId: typeof row.productId === 'string' ? row.productId : '',
      sku: typeof row.sku === 'string' ? row.sku : '',
      name: typeof row.name === 'string' ? row.name : '',
      quantity,
      discountAmount,
      isReturn: typeof row.isReturn === 'boolean' ? row.isReturn : quantity < 0,
    });
  }
  const derived = pointsRedemptionFromItems(items);
  return {
    ...derived,
    redeemedQuantity: finiteNumber(raw.redeemedQuantity) ?? derived.redeemedQuantity,
    redeemedDiscountAmount: finiteNumber(raw.redeemedDiscountAmount) ?? derived.redeemedDiscountAmount,
    returnedQuantity: finiteNumber(raw.returnedQuantity) ?? derived.returnedQuantity,
    returnedDiscountAmount: finiteNumber(raw.returnedDiscountAmount) ?? derived.returnedDiscountAmount,
    totalQuantity: finiteNumber(raw.totalQuantity) ?? derived.totalQuantity,
    totalDiscountAmount: finiteNumber(raw.totalDiscountAmount) ?? derived.totalDiscountAmount,
  };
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
  /** 點數兌換品項。兌換與退貨分列，不互相抵銷。 */
  pointsRedemption: PointsRedemptionReport;
  /** 當日結帳訂單清單 (符合篩選)。畫面改為分頁後，這裡只放目前這一頁。 */
  orders: CheckoutOrder[];
}

/** GET /checkout/reports/daily 的加總，不含訂單明細。 */
export type DailyReportTotals = Omit<DailyReportSummary, 'orders'>;

/** GET /checkout/reports/daily 的查詢條件。 */
export interface DailyReportQuery {
  businessDate: string;
  /** 不送 = 全部門市。陣列是 OR。['__none__'] = 沒有任何一筆。 */
  storeName?: string | string[];
  /** 不送或 all = 全部付款方式。陣列是 OR。 */
  paymentMethod?: PaymentMethodType | PaymentMethodType[] | 'all';
  /** oauth 帳號 id。不送 = 所有收銀員。陣列是 OR。 */
  cashierId?: string | string[];
}


/** GET /checkout/reports/monthly 的加總，不含訂單明細。 */
export interface MonthlyReportTotals extends Omit<DailyReportTotals, 'date'> {
  month: string;
}

/** GET /checkout/reports/monthly 的查詢條件。 */
export interface MonthlyReportQuery {
  month: string;
  storeName?: string | string[];
  paymentMethod?: PaymentMethodType | PaymentMethodType[] | 'all';
  /** oauth 帳號 id。不送 = 所有收銀員。陣列是 OR。 */
  cashierId?: string | string[];
}

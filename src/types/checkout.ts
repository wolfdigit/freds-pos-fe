import type { ModelScale } from './product';

export type PaymentMethodType =
  | 'cash'
  | 'bank_transfer_ctbc'
  | 'bank_transfer_ubot'
  | 'credit_card_physical'
  | 'credit_card_online'
  | 'line_pay'
  | 'cod';


export interface PaymentTender {
  type: PaymentMethodType;
  name: string;
  amount: number;
  transactionRef?: string;
}

/** 會員點數折抵：每個商品一張單只能折一次，1 件單價最多扣 NT$360（最低 0）。後端只存旗標。 */
export const POINTS_DISCOUNT_AMOUNT = 360;

export interface CheckoutOrderItem {
  /** 原單／歷史訂單品項列的唯一 ID；退貨 payload 對應 originalOrderItemId。舊資料可能沒有。 */
  id?: string;
  productId: string;
  sku: string;
  name: string;
  scale?: ModelScale | string;
  originalPrice: number;
  unitPrice: number;
  isManualPrice: boolean;
  priceDiffReason?: string;
  quantity: number;
  subtotal: number;
  /** 這一列用了會員點數折抵（單價已扣過，不會另外再從總額扣）。只存旗標，金額 = (originalPrice − unitPrice) × quantity。退貨列沿用原列旗標。 */
  pointsDiscountApplied?: boolean;
  note?: string;
  returnedQuantity?: number;
  originalOrderId?: string;
  originalOrderItemId?: string;
  restock?: boolean;
  returnReason?: string;
  /** 預購取貨：這一列從門市的預購保留地點扣庫存。只會出現在銷售列。 */
  preorderPickup?: boolean;
  /** 退貨入帳的地點。restock 不是 false 時是正常貨，false 時是退貨庫存點。 */
  inventoryLocationId?: string;
  inventoryLocationName?: string;
}

export type OrderStatus = 'completed' | 'partially_refunded' | 'refunded';

/** 依品項內容分類：全部負數量 = 退貨；有正數量又有負數量 = 換貨；其餘 = 銷售。 */
export type OrderKind = 'sale' | 'return' | 'exchange';

/** 單據類型。舊後端沒有 kind 時依品項數量推算（與後端相同規則）。 */
export function orderKind(order: Pick<CheckoutOrder, 'items'> & { kind?: OrderKind }): OrderKind {
  if (order.kind === 'sale' || order.kind === 'return' || order.kind === 'exchange') return order.kind;
  const quantities = order.items.map((item) => item.quantity);
  if (quantities.length > 0 && quantities.every((q) => q < 0)) return 'return';
  if (quantities.some((q) => q < 0)) return 'exchange';
  return 'sale';
}

export interface CheckoutOrder {
  id: string;
  orderNumber: string;
  cashierId: string;
  cashierName: string;
  status: OrderStatus;
  /** 單據類型（後端依品項內容分類）。舊後端沒有，請用 orderKind() 讀。 */
  kind?: OrderKind;
  /**
   * 歸屬營業日（台北，YYYY-MM-DD）。退貨單是原單的營業日（未綁原單時為店員填的日期），
   * 其他單是結帳當天。實際辦理日是 createdAt 的台北日期。舊後端沒有這個欄位。
   */
  businessDate?: string;
  customerId?: string;
  customerName?: string;
  customerPhone?: string;
  items: CheckoutOrderItem[];
  itemsSubtotal: number;
  discountAmount: number;
  /** 點數折抵：有點數旗標的列 Σ(originalPrice − unitPrice) × quantity（整個差額）。discountAmount 不含這些列。 */
  pointsDiscountAmount?: number;
  shippingFee: number;
  totalAmount: number;
  payments: PaymentTender[];
  note?: string;
  /**
   * 結帳門市（結帳當下的登入門市名稱）；退貨單是處理退貨的門市。
   * 舊資料可能是 branch-store / branch-online 或已刪除的門市。
   */
  branchId?: string;
  branchName?: string;
  /** 未綁原單退貨的手動歸屬門市（由店員在結帳時指定）；其他單據為 null/undefined。 */
  attributedBranchId?: string | null;
  createdAt: string;
  createdBy?: string;
  updatedAt: string;
  updatedBy?: string;
  /** 事後更改付款方式的紀錄，由舊到新。舊後端沒有這個欄位。 */
  paymentChanges?: PaymentChange[];
}

/** 付款變更紀錄裡的一筆付款（依 lineNo 對應原單付款順序）。 */
export interface PaymentChangeLine {
  lineNo: number;
  type: string;
  name: string;
  amount: number;
}

export interface PaymentChange {
  id: string;
  changedAt: string;
  changedBy: string;
  changedByAccountId: string;
  /** 修改當下的登入門市；管理員沒選門市時是 null。 */
  storeName?: string | null;
  reason?: string | null;
  before: PaymentChangeLine[];
  after: PaymentChangeLine[];
}

/** PATCH /checkout/orders/{orderId}/payments：依原單付款順序，每筆只給新的付款方式。 */
export interface UpdateOrderPaymentsPayload {
  payments: { type: PaymentMethodType }[];
  reason?: string;
}

export interface CreateOrderItemPayload {
  productId: string;
  quantity: number;
  unitPrice?: number;
  isManualPrice?: boolean;
  priceDiffReason?: string;
  /** 這個商品用點數折抵（每件 NT$360）。不需綁定會員、要帶 unitPrice；同一商品一張單只能一列（數量可大於 1）；退貨列不可用。 */
  pointsDiscountApplied?: boolean;
  /** 預購取貨：從登入門市的預購保留地點扣，不扣門市庫存。只能用在銷售列，可和點數折抵並用。 */
  preorderPickup?: boolean;
  originalOrderId?: string;
  originalOrderItemId?: string;
  /** 省略或 true：加回登入門市正常貨。false：加到登入門市退貨庫存點。都會改數量。 */
  restock?: boolean;
  returnReason?: string;
  note?: string;
}

export interface CreateOrderPayload {
  customerId?: string;
  items: CreateOrderItemPayload[];
  shippingFee: number;
  payments: PaymentTender[];
  note?: string;
  /**
   * 未綁原單的退貨（整張只有負數量列）由店員填的歸屬營業日（台北 YYYY-MM-DD），不送 = 今天。
   * 有綁原單的退貨一律用原單的營業日；銷售與換貨一律是今天，後端會忽略。
   */
  businessDate?: string;
  /** 未綁原單退貨的手動歸屬門市，不送 = 辦理門市。其他單據後端忽略。 */
  attributedBranchId?: string;
}

export interface OrderSearchParams {
  customerId?: string;
  orderNumber?: string;
  productId?: string;
  keyword?: string;
  productKeyword?: string;
  startDate?: string;
  endDate?: string;
  /** 歸屬營業日 YYYY-MM-DD（訂單的 businessDate；跨日退貨算原單那天）。 */
  businessDate?: string;
  /** 歸屬營業日起日（含），YYYY-MM-DD。 */
  businessDateFrom?: string;
  /** 歸屬營業日迄日（含），YYYY-MM-DD。 */
  businessDateTo?: string;
  /** 歸屬營業日的台北日曆月 YYYY-MM，等同該月的 businessDateFrom/To。 */
  month?: string;
  /** 實際辦理日 YYYY-MM-DD（createdAt 的台北日期）。 */
  processedDate?: string;
  /** 實際辦理月 YYYY-MM（createdAt 的台北月份）。 */
  processedMonth?: string;
  /**
   * 報表的跨日／跨月退款明細：只回辦理日在 processedDate／processedMonth 內、歸屬營業日在外的退貨單。
   * 必須搭配 processedDate 或 processedMonth（否則後端回 422）；此時 storeName 比對辦理門市。
   */
  crossPeriod?: boolean;
  /**
   * 查原單退貨用：true 時只回至少有一列正數量的銷售單或換貨單，排除整張都是負數量列的純退貨單。
   */
  returnableOnly?: boolean;
  minAmount?: number;
  maxAmount?: number;
  status?: OrderStatus | 'all';
  /**
   * 只看歸屬這些門市的訂單（可多個，OR）：有綁原單的退貨算原單門市，未綁原單退貨有指定歸屬門市算該門市，其他算辦理門市（crossPeriod 時是辦理門市）。
   * 不送或 all = 全部門市。['__none__'] = 沒有任何一筆。找不到門市時後端回 404 STORE_NOT_FOUND。
   */
  storeName?: string | string[];
  /** 只看含這些付款方式的訂單（OR）。不送或 all = 不限。['__none__'] = 沒有任何一筆。 */
  paymentMethod?: PaymentMethodType | PaymentMethodType[] | 'all';
  /**
   * 只看這些收銀員結的訂單（後端比對 cashierId，值是 oauth 帳號 id，可多個，OR）。
   * 不送或 all = 全部收銀員。['__none__'] = 沒有任何一筆。找不到帳號時後端回 404 CASHIER_NOT_FOUND。
   */
  cashierId?: string | string[];
}

/** getRecentOrders 的選項。不送 = 不限；陣列是 OR；['__none__'] = 沒有任何一筆。 */
export interface RecentOrdersOptions {
  storeName?: string | string[];
  cashierId?: string | string[];
}

/**
 * 會限縮結果的條件：status 不算（幾乎每張單都是 completed）。
 * 一次抓完所有頁的 getOrderHistory 至少要有其中一個，避免不小心把全部歷史訂單抓回來。
 */
export function hasOrderHistoryFilter(params: OrderSearchParams | undefined): boolean {
  if (!params) return false;
  const text = [
    params.customerId,
    params.orderNumber,
    params.productId,
    params.keyword,
    params.productKeyword,
    params.startDate,
    params.endDate,
    params.businessDate,
    params.businessDateFrom,
    params.businessDateTo,
    params.month,
    params.processedDate,
    params.processedMonth,
  ].some((value) => typeof value === 'string' && value.trim() !== '');
  const amount = [params.minAmount, params.maxAmount].some(
    (value) => typeof value === 'number' && Number.isFinite(value)
  );
  return text || amount;
}

export const ORDER_HISTORY_FILTER_REQUIRED = '查詢歷史訂單至少需要一個篩選條件（會員、日期、單號、商品或金額），不能一次抓全部訂單';

/** 分頁查詢歷史結帳單：page 從 1 開始，後端 pageSize 上限 100。 */
export interface OrderPageParams extends OrderSearchParams {
  page: number;
  pageSize: number;
}

/** GET /checkout/orders 的分頁回應，依建立時間新到舊。total 是符合條件的總筆數。 */
export interface CheckoutOrderPage {
  items: CheckoutOrder[];
  page: number;
  pageSize: number;
  total: number;
}


/** Recorded order. The client formats the slip from these fields. */
export interface CheckoutReceipt {
  order: CheckoutOrder;
}

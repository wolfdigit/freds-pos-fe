import type { CheckoutOrder, CheckoutOrderItem, PaymentMethodType } from '@/types/checkout';
import { POINTS_DISCOUNT_AMOUNT } from '@/types/checkout';
import { PAYMENT_METHOD_LABELS } from '@/types/report';
import { monthBounds, shiftYearMonth, shiftYmd, taipeiMonth, taipeiToday } from '@/utils/date';

/** 假資料專用會員，不是真實個人資料。 */
const DEMO_CUSTOMERS = [
  { name: '陳示範', phone: '0911000001' },
  { name: '林測試', phone: '0922000002' },
  { name: '黃試用', phone: '0933000003' },
  { name: '吳測資', phone: '0944000004' },
  { name: '趙範例', phone: '0955000005' },
] as const;

const FILL_PAYMENTS: PaymentMethodType[] = [
  'cash',
  'line_pay',
  'credit_card_physical',
  'credit_card_online',
  'bank_transfer_ctbc',
  'bank_transfer_ubot',
  'cod',
];

/** 每個門市在「今天」的補充筆數，預設門市篩選下日報也超過 3 頁（pageSize 50）。 */
export const REPORT_DEMO_TODAY_PER_STORE = 130;
/** 每個門市在上月的補充筆數，預設門市篩選下上月月報也超過 3 頁。 */
export const REPORT_DEMO_PREVIOUS_MONTH_PER_STORE = 130;

const STORES = [
  { branchId: '奇可門市', branchName: '奇可門市' },
  { branchId: '線上網購', branchName: '線上網購' },
] as const;

const PRODUCTS = [
  { productId: 'prod-1856801cl16', sku: '18-56801CL16', name: 'Ferrari SF-25 CL16', originalPrice: 350 },
  { productId: 'prod-mgt01100l', sku: 'MGT01100-L', name: 'Lamborghini Countach LB-WORKS Red LHD', originalPrice: 370 },
  { productId: 'prod-mgt00895r', sku: 'MGT00895-R', name: 'Nissan LB-Super Silhouette S15 SILVIA #555 2023 Formula Drift Japan RHD', originalPrice: 470 },
] as const;

function taipeiIso(ymd: string, hour = 12, minute = 0): string {
  const [year, month, day] = ymd.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day, hour, minute, 0) - 8 * 60 * 60 * 1000).toISOString();
}

/** 該月可放入示範單的營業日：當月只到今天，上月則整月。 */
export function reportDemoDays(month: string, today: string): string[] {
  const bounds = monthBounds(month);
  if (!bounds) return [];
  const end = today < bounds.to ? (today < bounds.from ? '' : today) : bounds.to;
  if (!end) return [];
  const days: string[] = [];
  for (let ymd = bounds.from; ymd && ymd <= end; ymd = shiftYmd(ymd, 1)) {
    days.push(ymd);
  }
  return days;
}

function pickDay(days: string[], index: number): string {
  if (days.length === 0) return '';
  return days[Math.min(Math.max(index, 0), days.length - 1)] ?? days[0];
}

function saleItem(
  product: (typeof PRODUCTS)[number],
  extra: Partial<CheckoutOrderItem> = {},
): CheckoutOrderItem {
  const unitPrice = extra.unitPrice ?? product.originalPrice;
  const quantity = extra.quantity ?? 1;
  const { unitPrice: _u, quantity: _q, subtotal: _s, ...rest } = extra;
  return {
    productId: product.productId,
    sku: product.sku,
    name: product.name,
    scale: '1:64',
    originalPrice: product.originalPrice,
    isManualPrice: false,
    ...rest,
    unitPrice,
    quantity,
    subtotal: extra.subtotal ?? unitPrice * quantity,
  };
}

function order(params: {
  id: string;
  ymd: string;
  hour?: number;
  minute?: number;
  store: (typeof STORES)[number];
  items: CheckoutOrderItem[];
  paymentType: PaymentMethodType;
  cashierName?: string;
  customer?: { name: string; phone: string } | 'retail';
  note?: string;
  status?: CheckoutOrder['status'];
}): CheckoutOrder {
  const createdAt = taipeiIso(params.ymd, params.hour ?? 12, params.minute ?? 0);
  const itemsSubtotal = params.items.reduce((sum, item) => sum + item.subtotal, 0);
  const pointsDiscountAmount = params.items.reduce((sum, item) => {
    if (!item.pointsDiscountApplied) return sum;
    const perUnit = Math.min(Math.max(0, item.originalPrice), POINTS_DISCOUNT_AMOUNT);
    return sum + perUnit * item.quantity;
  }, 0);
  const discountAmount = params.items.reduce((sum, item) => {
    if (item.pointsDiscountApplied) return sum;
    return sum + (item.originalPrice - item.unitPrice) * item.quantity;
  }, 0);
  const totalAmount = itemsSubtotal;
  const customer =
    params.customer === 'retail' || params.customer === undefined
      ? { customerName: 'Retail' as const }
      : { customerName: params.customer.name, customerPhone: params.customer.phone };
  return {
    id: params.id,
    orderNumber: params.id.replace(/^so-/, '').toUpperCase(),
    cashierId: 'staff-001',
    cashierName: params.cashierName ?? 'Fay',
    status: params.status ?? 'completed',
    ...customer,
    items: params.items,
    itemsSubtotal,
    discountAmount,
    pointsDiscountAmount,
    shippingFee: 0,
    totalAmount,
    payments: [
      {
        type: params.paymentType,
        name: params.paymentType === 'cash' && totalAmount < 0 ? '現金退款' : PAYMENT_METHOD_LABELS[params.paymentType],
        amount: totalAmount,
      },
    ],
    note: params.note,
    branchId: params.store.branchId,
    branchName: params.store.branchName,
    createdAt,
    createdBy: params.cashierName ?? 'Fay',
    updatedAt: createdAt,
    updatedBy: params.cashierName ?? 'Fay',
  };
}

const STORE_CODE: Record<(typeof STORES)[number]['branchId'], string> = {
  奇可門市: 'qk',
  線上網購: 'web',
};

/**
 * 依台北「現在」動態產生當月與上月示範訂單，讓 mock 模式的月報有資料可看。
 * 跨門市、七種付款，並包含點數折抵、加價、退貨。
 * 當月點數兌換在 3 號賣 2 件、7 號退 1 件（還沒到 7 號就退在最新一天）；上月另有一筆原價未滿 360 的兌換。
 * 今天與上月每個門市都補足至少 130 筆，讓預設門市篩選下日報、當月與上月月報都能捲動載入多頁。
 */
export function buildReportDemoOrders(now: Date = new Date()): CheckoutOrder[] {
  const today = taipeiToday(now);
  const current = taipeiMonth(now);
  const previous = shiftYearMonth(current, -1);
  const currentDays = reportDemoDays(current, today);
  const previousDays = reportDemoDays(previous, today);
  const orders: CheckoutOrder[] = [];

  const add = (ymd: string, built: CheckoutOrder) => {
    if (ymd) orders.push(built);
  };

  if (currentDays.length > 0) {
    const d = (index: number) => pickDay(currentDays, index);
    add(
      d(0),
      order({
        id: `so-demo-${d(0)}-cash`,
        ymd: d(0),
        hour: 10,
        store: STORES[0],
        items: [saleItem(PRODUCTS[0])],
        paymentType: 'cash',
        customer: DEMO_CUSTOMERS[0],
      }),
    );
    add(
      d(1),
      order({
        id: `so-demo-${d(1)}-line`,
        ymd: d(1),
        hour: 14,
        store: STORES[1],
        items: [saleItem(PRODUCTS[1]), saleItem(PRODUCTS[0])],
        paymentType: 'line_pay',
        customer: 'retail',
      }),
    );
    const pointsProduct = PRODUCTS[2];
    const pointsUnit = Math.max(0, pointsProduct.originalPrice - POINTS_DISCOUNT_AMOUNT);
    const pointsSaleDay = d(2);
    add(
      pointsSaleDay,
      order({
        id: `so-demo-${pointsSaleDay}-points`,
        ymd: pointsSaleDay,
        hour: 16,
        store: STORES[0],
        items: [
          saleItem(pointsProduct, {
            unitPrice: pointsUnit,
            quantity: 2,
            pointsDiscountApplied: true,
            subtotal: pointsUnit * 2,
          }),
        ],
        paymentType: 'cash',
        customer: DEMO_CUSTOMERS[1],
        note: '示範點數折抵',
      }),
    );
    add(
      d(3),
      order({
        id: `so-demo-${d(3)}-markup`,
        ymd: d(3),
        hour: 11,
        store: STORES[0],
        items: [
          saleItem(PRODUCTS[0], {
            unitPrice: 420,
            isManualPrice: true,
            priceDiffReason: '加價',
            subtotal: 420,
          }),
        ],
        paymentType: 'credit_card_physical',
        cashierName: 'Martin',
        customer: 'retail',
        note: '示範加價',
      }),
    );
    add(
      d(4),
      order({
        id: `so-demo-${d(4)}-online`,
        ymd: d(4),
        hour: 13,
        store: STORES[1],
        items: [saleItem(PRODUCTS[2])],
        paymentType: 'credit_card_online',
        customer: DEMO_CUSTOMERS[0],
      }),
    );
    add(
      d(5),
      order({
        id: `so-demo-${d(5)}-ctbc`,
        ymd: d(5),
        hour: 15,
        store: STORES[0],
        items: [saleItem(PRODUCTS[1], { quantity: 2, subtotal: PRODUCTS[1].originalPrice * 2 })],
        paymentType: 'bank_transfer_ctbc',
        customer: DEMO_CUSTOMERS[1],
      }),
    );
    const returnDay = d(currentDays.length - 1);
    // 7 號已過就固定退在 7 號，不跟著「今天」往後移。還沒到 7 號時退在目前最後一天。
    const pointsReturnDay = currentDays.find((day) => day.endsWith('-07')) ?? returnDay;
    add(
      returnDay,
      order({
        id: `so-demo-${returnDay}-return`,
        ymd: returnDay,
        hour: 18,
        store: STORES[0],
        items: [
          saleItem(PRODUCTS[0], {
            quantity: -1,
            subtotal: -PRODUCTS[0].originalPrice,
            originalOrderId: `so-demo-${d(0)}-cash`,
            returnReason: '示範退貨',
            restock: true,
          }),
        ],
        paymentType: 'cash',
        cashierName: 'Martin',
        customer: DEMO_CUSTOMERS[0],
        status: 'refunded',
        note: '示範退貨',
      }),
    );
    add(
      pointsReturnDay,
      order({
        id: `so-demo-${pointsReturnDay}-points-return`,
        ymd: pointsReturnDay,
        hour: 19,
        store: STORES[0],
        items: [
          saleItem(pointsProduct, {
            unitPrice: pointsUnit,
            quantity: -1,
            pointsDiscountApplied: true,
            subtotal: -pointsUnit,
            originalOrderId: `so-demo-${pointsSaleDay}-points`,
            returnReason: '示範點數兌換退貨',
            restock: true,
          }),
        ],
        paymentType: 'cash',
        cashierName: 'Martin',
        customer: DEMO_CUSTOMERS[1],
        status: 'refunded',
        note: '示範點數兌換退貨',
      }),
    );

    const todayYmd = currentDays[currentDays.length - 1] ?? '';
    addVolumeOrders(add, {
      tag: 'today',
      days: todayYmd ? [todayYmd] : [],
      perStore: REPORT_DEMO_TODAY_PER_STORE,
    });
    const earlierDays = currentDays.slice(0, -1);
    // 把部分當月單分散到今天以外的營業日，月報不會全部擠在同一天。
    addVolumeOrders(add, {
      tag: 'cur',
      days: earlierDays,
      perStore: earlierDays.length > 0 ? Math.max(70, earlierDays.length * 12) : 0,
    });
  }

  if (previousDays.length > 0) {
    const d = (index: number) => pickDay(previousDays, index);
    add(
      d(0),
      order({
        id: `so-demo-${d(0)}-cash`,
        ymd: d(0),
        hour: 11,
        store: STORES[0],
        items: [saleItem(PRODUCTS[1])],
        paymentType: 'cash',
        customer: DEMO_CUSTOMERS[0],
      }),
    );
    add(
      d(1),
      order({
        id: `so-demo-${d(1)}-ubot`,
        ymd: d(1),
        hour: 17,
        store: STORES[1],
        items: [saleItem(PRODUCTS[0], { quantity: 2, subtotal: PRODUCTS[0].originalPrice * 2 })],
        paymentType: 'bank_transfer_ubot',
        customer: 'retail',
      }),
    );
    add(
      d(2),
      order({
        id: `so-demo-${d(2)}-cod`,
        ymd: d(2),
        hour: 12,
        store: STORES[1],
        items: [saleItem(PRODUCTS[2])],
        paymentType: 'cod',
        customer: DEMO_CUSTOMERS[1],
      }),
    );
    add(
      d(3),
      order({
        id: `so-demo-${d(3)}-line`,
        ymd: d(3),
        hour: 19,
        store: STORES[0],
        items: [saleItem(PRODUCTS[0]), saleItem(PRODUCTS[1])],
        paymentType: 'line_pay',
        cashierName: 'Martin',
        customer: 'retail',
      }),
    );
    add(
      d(4),
      order({
        id: `so-demo-${d(4)}-card`,
        ymd: d(4),
        hour: 10,
        store: STORES[0],
        items: [saleItem(PRODUCTS[2])],
        paymentType: 'credit_card_physical',
        customer: DEMO_CUSTOMERS[0],
      }),
    );
    const cheapPoints = PRODUCTS[0];
    const cheapUnit = Math.max(0, cheapPoints.originalPrice - POINTS_DISCOUNT_AMOUNT);
    const cheapDay = d(Math.min(5, previousDays.length - 1));
    add(
      cheapDay,
      order({
        id: `so-demo-${cheapDay}-points`,
        ymd: cheapDay,
        hour: 15,
        minute: 30,
        store: STORES[0],
        items: [
          saleItem(cheapPoints, {
            unitPrice: cheapUnit,
            pointsDiscountApplied: true,
            subtotal: cheapUnit,
          }),
        ],
        paymentType: 'line_pay',
        customer: DEMO_CUSTOMERS[2],
        note: '示範點數折抵（原價未滿 360）',
      }),
    );
  }

  if (previousDays.length > 0) {
    addVolumeOrders(add, {
      tag: 'prev',
      days: previousDays,
      perStore: REPORT_DEMO_PREVIOUS_MONTH_PER_STORE,
    });
  }

  return orders;
}

function addVolumeOrders(
  add: (ymd: string, built: CheckoutOrder) => void,
  params: { tag: string; days: string[]; perStore: number },
): void {
  if (params.days.length === 0 || params.perStore <= 0) return;
  for (const store of STORES) {
    const code = STORE_CODE[store.branchId];
    for (let i = 0; i < params.perStore; i += 1) {
      const ymd = params.days[i % params.days.length] ?? params.days[0];
      add(
        ymd,
        order({
          id: `so-demo-${params.tag}-${code}-${String(i + 1).padStart(3, '0')}`,
          ymd,
          hour: 9 + (i % 10),
          minute: (i * 3) % 60,
          store,
          items: [saleItem(PRODUCTS[i % PRODUCTS.length])],
          paymentType: FILL_PAYMENTS[i % FILL_PAYMENTS.length],
          customer: i % 6 === 0 ? DEMO_CUSTOMERS[i % DEMO_CUSTOMERS.length] : 'retail',
        }),
      );
    }
  }
}

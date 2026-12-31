import type { CheckoutOrder, CheckoutOrderItem, PaymentMethodType } from '@/types/checkout';
import { POINTS_DISCOUNT_AMOUNT, orderKind } from '@/types/checkout';
import { paymentTenderName } from '@/types/report';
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

type DemoProduct = { productId: string; sku: string; name: string; originalPrice: number };

function saleItem(
  product: DemoProduct,
  extra: Partial<CheckoutOrderItem> = {},
): CheckoutOrderItem {
  const unitPrice = extra.unitPrice ?? product.originalPrice;
  const quantity = extra.quantity ?? 1;
  const { unitPrice: _u, quantity: _q, subtotal: _s, ...rest } = extra;
  return {
    id: rest.id ?? `oi-${product.productId}`,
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


function afterPointsPrice(originalPrice: number): number {
  return Math.max(0, originalPrice - POINTS_DISCOUNT_AMOUNT);
}

/** 點數折抵列。單價預設為 max(0, 原價 − 360)。 */
function pointsItem(
  product: DemoProduct,
  extra: Partial<CheckoutOrderItem> = {},
): CheckoutOrderItem {
  const originalPrice = extra.originalPrice ?? product.originalPrice;
  const unitPrice = extra.unitPrice ?? afterPointsPrice(originalPrice);
  const quantity = extra.quantity ?? 1;
  return saleItem(product, {
    ...extra,
    originalPrice,
    unitPrice,
    pointsDiscountApplied: true,
    subtotal: extra.subtotal ?? unitPrice * quantity,
  });
}

/** 不列入大量填充的示範商品，避免改變分頁筆數。 */
const EXPENSIVE_POINTS_PRODUCT = {
  productId: 'prod-demo-points-hi',
  sku: 'DEMO-HI800',
  name: '示範高價點數折抵商品',
  originalPrice: 800,
} as const;

/** 跨日示範用的原單日：優先本月今天之前，月初則用上月。 */
export function earlierDemoDay(currentDays: string[], previousDays: string[], today: string): string {
  const earlier = currentDays.filter((ymd) => ymd < today);
  if (earlier.length > 0) return earlier[Math.min(2, earlier.length - 1)] ?? earlier[0];
  return previousDays[Math.min(9, Math.max(0, previousDays.length - 1))] ?? previousDays[0] ?? '';
}

function markReturned(orders: CheckoutOrder[], orderId: string): void {
  const target = orders.find((row) => row.id === orderId);
  if (!target) return;
  target.items = target.items.map((item) => ({
    ...item,
    returnedQuantity: item.quantity,
  }));
  target.status = 'refunded';
}

function pointsUnit(originalPrice: number): number {
  return Math.max(0, originalPrice - POINTS_DISCOUNT_AMOUNT);
}

function pointsLine(
  product: (typeof PRODUCTS)[number],
  quantity: number,
  extra: Partial<CheckoutOrderItem> = {},
): CheckoutOrderItem {
  const unitPrice = pointsUnit(product.originalPrice);
  return saleItem(product, {
    ...extra,
    unitPrice,
    quantity,
    pointsDiscountApplied: true,
    subtotal: unitPrice * quantity,
  });
}

function order(params: {
  id: string;
  ymd: string;
  hour?: number;
  minute?: number;
  store: (typeof STORES)[number];
  items: CheckoutOrderItem[];
  paymentType: PaymentMethodType;
  cashierId?: string;
  cashierName?: string;
  customer?: { name: string; phone: string } | 'retail';
  note?: string;
  status?: CheckoutOrder['status'];
  /** 歸屬營業日；不給 = ymd（辦理當天）。跨日退貨是原單那天或店員填的日期。 */
  businessDate?: string;
}): CheckoutOrder {
  const createdAt = taipeiIso(params.ymd, params.hour ?? 12, params.minute ?? 0);
  const itemsSubtotal = params.items.reduce((sum, item) => sum + item.subtotal, 0);
  const pointsDiscountAmount = params.items.reduce((sum, item) => {
    if (!item.pointsDiscountApplied) return sum;
    // 與後端相同：min(原價, 360) × 數量（退貨為負），不用成交單價差、也不取絕對值。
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
    cashierId: params.cashierId ?? 'staff-001',
    cashierName: params.cashierName ?? 'Fay',
    status: params.status ?? 'completed',
    kind: orderKind({ items: params.items }),
    businessDate: params.businessDate ?? params.ymd,
    ...customer,
    items: params.items.map((item, index) => ({
      ...item,
      id: `oi-${params.id}-${index}`,
    })),
    itemsSubtotal,
    discountAmount,
    pointsDiscountAmount,
    shippingFee: 0,
    totalAmount,
    payments: [
      {
        type: params.paymentType,
        name: paymentTenderName(params.paymentType, totalAmount),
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
 * 當月點數兌換在 3 號賣 2 件、7 號退 1 件（還沒到 7 號就退在最新一天）。
 * 另外還有今天的多品項兌換、同日兌換加退貨、線上與門市、不同付款與收銀員，以及上月的兌換。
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

  const pointsOriginalDay = earlierDemoDay(currentDays, previousDays, today);
  const pointsReturnOriginalId = `so-demo-${pointsOriginalDay}-points-original`;
  const exchangeOriginalId = `so-demo-${pointsOriginalDay}-points-exchange-src`;
  if (pointsOriginalDay) {
    add(
      pointsOriginalDay,
      order({
        id: pointsReturnOriginalId,
        ymd: pointsOriginalDay,
        hour: 11,
        store: STORES[0],
        items: [pointsItem(PRODUCTS[2])],
        paymentType: 'cash',
        customer: DEMO_CUSTOMERS[0],
        note: '示範點數折抵（跨日退貨原單）',
      }),
    );
    add(
      pointsOriginalDay,
      order({
        id: exchangeOriginalId,
        ymd: pointsOriginalDay,
        hour: 11,
        minute: 30,
        store: STORES[0],
        items: [pointsItem(EXPENSIVE_POINTS_PRODUCT)],
        paymentType: 'bank_transfer_ctbc',
        customer: DEMO_CUSTOMERS[1],
        note: '示範點數折抵（換貨原單）',
      }),
    );
  }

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
    const pointsSaleDay = d(2);
    add(
      pointsSaleDay,
      order({
        id: `so-demo-${pointsSaleDay}-points`,
        ymd: pointsSaleDay,
        hour: 16,
        store: STORES[0],
        items: [pointsItem(PRODUCTS[2])],
        paymentType: 'cash',
        cashierId: 'staff-fay',
        cashierName: 'Fay',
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
        note: '示範跨日退貨',
        // 綁原單的退貨歸屬原單營業日：今天辦理、記在原單那天，日報另列「跨日退款」。
        businessDate: d(0),
      }),
    );
    markReturned(orders, `so-demo-${d(0)}-cash`);
    // 跨日退回點數折抵列：今天辦理，歸屬原單日；退款 |小計| = 110，點數 −360 記在原單那天。
    if (pointsOriginalDay) {
      add(
        d(currentDays.length - 1),
        order({
          id: `so-demo-${d(currentDays.length - 1)}-points-return`,
          ymd: d(currentDays.length - 1),
          hour: 18,
          minute: 15,
          store: STORES[0],
          items: [
            pointsItem(PRODUCTS[2], {
              quantity: -1,
              originalOrderId: pointsReturnOriginalId,
              returnReason: '示範跨日退貨（點數折抵）',
              restock: true,
            }),
          ],
          paymentType: 'cash',
          cashierName: 'Martin',
          customer: DEMO_CUSTOMERS[0],
          note: '示範跨日退貨（點數折抵）',
          businessDate: pointsOriginalDay,
        }),
      );
      markReturned(orders, pointsReturnOriginalId);
    }
    // 換貨淨額為負：換回點數折抵後 800→440 的原貨（|小計| 記為折讓，點數不扣），換購 350，退客人 90，走原單付款方式。
    add(
      d(currentDays.length - 1),
      order({
        id: `so-demo-${d(currentDays.length - 1)}-exchange`,
        ymd: d(currentDays.length - 1),
        hour: 18,
        minute: 30,
        store: STORES[0],
        items: [
          ...(pointsOriginalDay
            ? [
                pointsItem(EXPENSIVE_POINTS_PRODUCT, {
                  quantity: -1,
                  originalOrderId: exchangeOriginalId,
                  returnReason: '示範換貨',
                  restock: true,
                }),
              ]
            : [
                saleItem(PRODUCTS[1], {
                  quantity: -1,
                  subtotal: -PRODUCTS[1].originalPrice,
                  originalOrderId: `so-demo-${d(5)}-ctbc`,
                  returnReason: '示範換貨',
                  restock: true,
                }),
              ]),
          saleItem(PRODUCTS[0]),
        ],
        paymentType: 'bank_transfer_ctbc',
        cashierName: 'Martin',
        customer: DEMO_CUSTOMERS[1],
        note: '示範換貨（淨額為負，原貨有點數折抵）',
      }),
    );
    if (pointsOriginalDay) markReturned(orders, exchangeOriginalId);

    // 今天幾筆一般銷售使用點數折抵（晚上，預設日報第一頁就看得到）。
    const todaySalesDay = d(currentDays.length - 1);
    (
      [
        { tag: 'a', product: PRODUCTS[0], minute: 0, paymentType: 'cash' as const, customer: DEMO_CUSTOMERS[0] },
        { tag: 'b', product: PRODUCTS[1], minute: 10, paymentType: 'line_pay' as const, customer: DEMO_CUSTOMERS[1] },
        { tag: 'c', product: PRODUCTS[2], minute: 20, paymentType: 'credit_card_physical' as const, customer: 'retail' as const },
      ] as const
    ).forEach((row) => {
      add(
        todaySalesDay,
        order({
          id: `so-demo-${todaySalesDay}-points-${row.tag}`,
          ymd: todaySalesDay,
          hour: 20,
          minute: row.minute,
          store: STORES[0],
          items: [pointsItem(row.product)],
          paymentType: row.paymentType,
          customer: row.customer,
          note: '示範點數折抵（今日）',
        }),
      );
    });

    const todayYmd = currentDays[currentDays.length - 1] ?? '';
    const reservedDays = new Set([pointsSaleDay, pointsReturnDay, todayYmd]);
    const sameDay =
      currentDays.find((day) => day.endsWith('-05') && !reservedDays.has(day))
      ?? currentDays.find((day) => !reservedDays.has(day))
      ?? todayYmd;
    const countach = PRODUCTS[1];
    const ferrari = PRODUCTS[0];
    add(
      todayYmd,
      order({
        id: `so-demo-${todayYmd}-points-store`,
        ymd: todayYmd,
        hour: 11,
        minute: 20,
        store: STORES[0],
        items: [pointsLine(countach, 1)],
        paymentType: 'cash',
        cashierId: 'staff-fay',
        cashierName: 'Fay',
        customer: DEMO_CUSTOMERS[2],
        note: '示範今日點數折抵（門市）',
      }),
    );
    add(
      todayYmd,
      order({
        id: `so-demo-${todayYmd}-points-web`,
        ymd: todayYmd,
        hour: 11,
        minute: 40,
        store: STORES[1],
        items: [pointsLine(ferrari, 1)],
        paymentType: 'line_pay',
        cashierId: 'staff-martin',
        cashierName: 'Martin',
        customer: DEMO_CUSTOMERS[3],
        note: '示範今日點數折抵（原價未滿 360）',
      }),
    );
    add(
      sameDay,
      order({
        id: `so-demo-${sameDay}-points-pair`,
        ymd: sameDay,
        hour: 15,
        minute: 10,
        store: STORES[0],
        items: [pointsLine(countach, 2)],
        paymentType: 'credit_card_physical',
        cashierId: 'staff-fay',
        cashierName: 'Fay',
        customer: DEMO_CUSTOMERS[4],
        note: '示範同日點數兌換',
      }),
    );
    add(
      sameDay,
      order({
        id: `so-demo-${sameDay}-points-pair-return`,
        ymd: sameDay,
        hour: 17,
        minute: 25,
        store: STORES[0],
        items: [
          pointsLine(countach, -1, {
            originalOrderId: `so-demo-${sameDay}-points-pair`,
            returnReason: '示範同日點數兌換退貨',
            restock: true,
          }),
        ],
        paymentType: 'cash',
        cashierId: 'staff-martin',
        cashierName: 'Martin',
        customer: DEMO_CUSTOMERS[4],
        note: '示範同日點數兌換退貨',
      }),
    );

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
    const cheapDay = d(Math.min(5, previousDays.length - 1));
    add(
      cheapDay,
      order({
        id: `so-demo-${cheapDay}-points`,
        ymd: cheapDay,
        hour: 15,
        minute: 30,
        store: STORES[0],
        items: [pointsLine(cheapPoints, 1)],
        paymentType: 'line_pay',
        cashierId: 'staff-fay',
        cashierName: 'Fay',
        customer: DEMO_CUSTOMERS[2],
        note: '示範點數折抵（原價未滿 360）',
      }),
    );
    const previousWebDay = d(Math.min(10, previousDays.length - 1));
    add(
      previousWebDay,
      order({
        id: `so-demo-${previousWebDay}-points-web`,
        ymd: previousWebDay,
        hour: 13,
        minute: 15,
        store: STORES[1],
        items: [pointsLine(PRODUCTS[1], 1)],
        paymentType: 'credit_card_online',
        cashierId: 'staff-martin',
        cashierName: 'Martin',
        customer: DEMO_CUSTOMERS[3],
        note: '示範上月點數折抵（線上）',
      }),
    );
  }

  // 未綁原單的退貨，店員把營業日填在上個月：今天的日報另列「跨日退款」、本月月報另列「跨月退款」。
  if (previousDays.length > 0 && currentDays.length > 0) {
    add(
      today,
      order({
        id: `so-demo-${today}-backdated-return`,
        ymd: today,
        hour: 19,
        minute: 10,
        store: STORES[0],
        items: [
          saleItem(PRODUCTS[2], {
            quantity: -1,
            subtotal: -PRODUCTS[2].originalPrice,
            returnReason: '示範補登退貨（無原單）',
            restock: true,
          }),
        ],
        paymentType: 'cash',
        customer: 'retail',
        note: '示範補登退貨',
        businessDate: pickDay(previousDays, 9),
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

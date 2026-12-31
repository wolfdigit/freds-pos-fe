import { beforeEach, describe, expect, it } from 'vitest';
import type { CheckoutOrder, CheckoutOrderItem } from '@/types/checkout';
import type { Product } from '@/types/product';
import { MockCheckoutService } from './mockCheckoutService';
import { buildReportDemoOrders } from './reportDemoOrders';
import { setOrders, setProducts, setStoredStores } from './storageHelper';
import { defaultLocationRows, LOCATIONS_STORAGE_KEY } from './inventoryCatalog';
import { reportDiscountSplit } from '@/features/reports/hooks/useDailyReport';
import { taipeiToday } from '@/utils/date';

const NOW = new Date('2026-12-07T12:00:00+08:00');

describe('mock 跨日／跨月退款（示範資料）', () => {
  beforeEach(() => {
    localStorage.clear();
    setStoredStores([
      { name: '奇可門市', isDefault: true } as never,
      { name: '線上網購', isDefault: false } as never,
    ]);
    setProducts([]);
    setOrders(buildReportDemoOrders(NOW));
  });

  it('日報另列今天辦理的跨日退貨（綁原單與補登），不進當天加總', async () => {
    const service = new MockCheckoutService();
    const daily = await service.getDailyReport({ businessDate: '2026-12-07', storeName: '奇可門市' });
    expect(daily.crossPeriodRefunds?.count).toBe(3);
    // 一般退貨 350 + 補登 470 + 點數折抵列退貨 |小計| 110。
    expect(daily.crossPeriodRefunds?.refundAmount).toBe(350 + 470 + 110);
    expect(daily.crossPeriodRefunds?.paymentStats).toEqual([
      expect.objectContaining({ type: 'cash', totalAmount: -930, count: 3 }),
    ]);

    const list = await service.searchOrderPage({
      processedDate: '2026-12-07',
      crossPeriod: true,
      storeName: '奇可門市',
      page: 1,
      pageSize: 50,
    });
    expect(list.total).toBe(3);
    expect(list.items.map((o) => o.businessDate).sort()).toEqual(['2026-11-10', '2026-12-01', '2026-12-03']);
    expect(list.items.every((o) => o.kind === 'return')).toBe(true);
    const pointsReturn = list.items.find((o) => o.id === 'so-demo-2026-12-07-points-return') as CheckoutOrder;
    expect(pointsReturn.businessDate).toBe('2026-12-03');
    expect(reportDiscountSplit(pointsReturn)).toEqual({ discount: 0, points: -360 });

    // 綁原單的退貨歸屬原單那天
    const original = await service.searchOrderPage({ businessDate: '2026-12-01', storeName: '奇可門市', page: 1, pageSize: 100 });
    expect(original.items.some((o) => o.id === 'so-demo-2026-12-07-return')).toBe(true);
    const today = await service.searchOrderPage({ businessDate: '2026-12-07', storeName: '奇可門市', page: 1, pageSize: 100 });
    expect(today.items.some((o) => o.id === 'so-demo-2026-12-07-return')).toBe(false);
  });

  it('月報只另列歸屬上個月的補登退貨', async () => {
    const service = new MockCheckoutService();
    const monthly = await service.getMonthlyReport({ month: '2026-12', storeName: '奇可門市' });
    expect(monthly.crossPeriodRefunds?.count).toBe(1);
    expect(monthly.crossPeriodRefunds?.refundAmount).toBe(470);
    const list = await service.searchOrderPage({ processedMonth: '2026-12', crossPeriod: true, page: 1, pageSize: 50 });
    expect(list.items.map((o) => o.id)).toEqual(['so-demo-2026-12-07-backdated-return']);
  });

  it('crossPeriod 沒有辦理日期時報錯', async () => {
    const service = new MockCheckoutService();
    await expect(service.searchOrderPage({ crossPeriod: true, page: 1, pageSize: 50 })).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
    });
  });

  it('淨額為負的換貨：換回的原貨價算折讓，不算退貨', async () => {
    const service = new MockCheckoutService();
    const page = await service.searchOrderPage({ businessDate: '2026-12-07', storeName: '奇可門市', page: 1, pageSize: 100 });
    const exchange = page.items.find((o) => o.id === 'so-demo-2026-12-07-exchange') as CheckoutOrder;
    expect(exchange.kind).toBe('exchange');
    expect(exchange.totalAmount).toBe(-90);
    expect(exchange.payments[0]?.type).toBe('bank_transfer_ctbc');
    expect(exchange.items.some((item) => item.quantity < 0 && item.pointsDiscountApplied)).toBe(true);
    // 換回列有點數旗標，但報表點數不扣；折讓 = |小計| 440。
    expect(reportDiscountSplit(exchange)).toEqual({ discount: 440, points: 0 });

    const daily = await service.getDailyReport({ businessDate: '2026-12-07', storeName: '奇可門市' });
    // 今天沒有歸屬今天的退貨單：換貨的負數量列不算退貨
    expect(daily.totalReturnOrdersCount).toBe(0);
    expect(daily.totalReturnedQuantity).toBe(0);
  });

  it('預設門市的今天與本月報表都有點數折抵，跨日退貨的負點數歸屬原單日', async () => {
    const service = new MockCheckoutService();
    const daily = await service.getDailyReport({ businessDate: '2026-12-07', storeName: '奇可門市' });
    // 今天銷售的點數折抵（含跨日退貨的 −360 不進今天加總，換貨負數列也不扣點數）。
    expect(daily.totalPointsDiscountAmount).toBe(1430);
    expect(daily.pointsRedemption.totalDiscountAmount).toBe(daily.totalPointsDiscountAmount);

    const todayPage = await service.searchOrderPage({
      businessDate: '2026-12-07',
      storeName: '奇可門市',
      page: 1,
      pageSize: 50,
    });
    const todayPointsSales = todayPage.items.filter(
      (o) => o.kind === 'sale' && o.items.some((item) => item.pointsDiscountApplied),
    );
    expect(todayPointsSales.length).toBeGreaterThanOrEqual(3);
    expect(todayPointsSales.every((o) => reportDiscountSplit(o).points > 0)).toBe(true);

    const originalDay = await service.getDailyReport({ businessDate: '2026-12-03', storeName: '奇可門市' });
    // 原單 +360（示範）+360（跨日退貨原單）+360（換貨原單）−360（跨日退回）= 720。
    expect(originalDay.totalPointsDiscountAmount).toBe(720);

    const monthly = await service.getMonthlyReport({ month: '2026-12', storeName: '奇可門市' });
    expect(monthly.totalPointsDiscountAmount).toBeGreaterThan(0);
    expect(monthly.pointsRedemption.totalDiscountAmount).toBe(monthly.totalPointsDiscountAmount);
  });
});

const NORMAL = 'e1a10001-0000-4000-8000-000000000001';
const RETURNED = 'e1a10005-0000-4000-8000-000000000005';

function product(id: string): Product {
  return {
    id,
    sku: `SKU-${id}`,
    normalizedSku: `SKU${id}`,
    barcode: id,
    brand: 'B',
    name: '模型',
    listPrice: 100,
    inventories: [{ location: NORMAL, locationName: '門市現貨', quantity: 5 }],
    totalInventory: 5,
    loginStoreQuantity: 5,
    loginStoreReturnedQuantity: 0,
  };
}

function soldOrder(id: string, businessDate: string, productId: string): CheckoutOrder {
  const item: CheckoutOrderItem = {
    id: `oi-${id}-0`,
    productId,
    sku: `SKU-${productId}`,
    name: '模型',
    originalPrice: 100,
    unitPrice: 100,
    isManualPrice: false,
    quantity: 2,
    subtotal: 200,
  };
  const createdAt = `${businessDate}T12:00:00+08:00`;
  return {
    id,
    orderNumber: id,
    cashierId: 's',
    cashierName: 's',
    status: 'completed',
    businessDate,
    items: [item],
    itemsSubtotal: 200,
    discountAmount: 0,
    shippingFee: 0,
    totalAmount: 200,
    payments: [{ type: 'line_pay', name: 'LINE Pay', amount: 200 }],
    branchId: '奇可門市',
    createdAt,
    updatedAt: createdAt,
  };
}

describe('mock 結帳的歸屬營業日', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem(LOCATIONS_STORAGE_KEY, JSON.stringify(defaultLocationRows()));
    localStorage.setItem('FREDS_POS_SESSION', JSON.stringify({ state: { storeName: '奇可門市' }, version: 4 }));
    setStoredStores([
      {
        name: '奇可門市',
        inventoryLocationId: NORMAL,
        inventoryLocationName: '門市現貨',
        returnedInventoryLocationId: RETURNED,
        returnedInventoryLocationName: '退貨品',
      } as never,
    ]);
    setProducts([product('p1'), product('p2')]);
    setOrders([soldOrder('o1', '2026-10-01', 'p1'), soldOrder('o2', '2026-10-02', 'p2')]);
  });

  it('綁原單的退貨用原單營業日，並忽略手填日期', async () => {
    const service = new MockCheckoutService();
    const { order } = await service.createCheckoutOrder({
      items: [{ productId: 'p1', quantity: -1, originalOrderId: 'o1' }],
      shippingFee: 0,
      payments: [{ type: 'line_pay', name: 'LINE Pay退款', amount: -100 }],
      businessDate: '2020-01-01',
    });
    expect(order.kind).toBe('return');
    expect(order.businessDate).toBe('2026-10-01');
  });

  it('未綁原單的退貨用手填日期（不檢查），沒填是今天', async () => {
    const service = new MockCheckoutService();
    const filled = await service.createCheckoutOrder({
      items: [{ productId: 'p1', quantity: -1 }],
      shippingFee: 0,
      payments: [{ type: 'cash', name: '現金退款', amount: -100 }],
      businessDate: '1999-02-03',
    });
    expect(filled.order.businessDate).toBe('1999-02-03');
    const blank = await service.createCheckoutOrder({
      items: [{ productId: 'p1', quantity: -1 }],
      shippingFee: 0,
      payments: [{ type: 'cash', name: '現金退款', amount: -100 }],
    });
    expect(blank.order.businessDate).toBe(taipeiToday());
  });

  it('換貨一律記今天', async () => {
    const service = new MockCheckoutService();
    const { order } = await service.createCheckoutOrder({
      items: [
        { productId: 'p1', quantity: -1, originalOrderId: 'o1' },
        { productId: 'p2', quantity: 1 },
      ],
      shippingFee: 0,
      payments: [{ type: 'cash', name: '現金', amount: 0 }],
      businessDate: '1999-02-03',
    });
    expect(order.kind).toBe('exchange');
    expect(order.businessDate).toBe(taipeiToday());
  });

  it('原單不同天時回 RETURN_ORIGINAL_DATES_MIXED，不建單', async () => {
    const service = new MockCheckoutService();
    await expect(
      service.createCheckoutOrder({
        items: [
          { productId: 'p1', quantity: -1, originalOrderId: 'o1' },
          { productId: 'p2', quantity: -1, originalOrderId: 'o2' },
        ],
        shippingFee: 0,
        payments: [{ type: 'cash', name: '現金退款', amount: -200 }],
      }),
    ).rejects.toMatchObject({ code: 'RETURN_ORIGINAL_DATES_MIXED' });
  });
});


describe('mock 未綁原單退貨手動歸屬門市', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem(LOCATIONS_STORAGE_KEY, JSON.stringify(defaultLocationRows()));
    localStorage.setItem('FREDS_POS_SESSION', JSON.stringify({ state: { storeName: '奇可門市' }, version: 4 }));
    setStoredStores([
      {
        name: '奇可門市',
        inventoryLocationId: NORMAL,
        inventoryLocationName: '門市現貨',
        returnedInventoryLocationId: RETURNED,
        returnedInventoryLocationName: '退貨品',
      } as never,
      {
        name: '線上網購',
        inventoryLocationId: NORMAL,
        inventoryLocationName: '門市現貨',
        returnedInventoryLocationId: RETURNED,
        returnedInventoryLocationName: '退貨品',
      } as never,
    ]);
    setProducts([product('p1')]);
    setOrders([]);
  });

  it('主報表與一般訂單列表歸屬在 attributedBranchId，跨期退款歸屬在辦理門市 branchId', async () => {
    const service = new MockCheckoutService();
    const receipt = await service.createCheckoutOrder({
      businessDate: '2026-10-05',
      attributedBranchId: '線上網購',
      items: [{ productId: 'p1', quantity: -1, unitPrice: 100, restock: true }],
      shippingFee: 0,
      payments: [{ type: 'cash', name: '現金支付退款', amount: -100 }],
    });
    expect(receipt.order.branchId).toBe('奇可門市');
    expect(receipt.order.attributedBranchId).toBe('線上網購');
    expect(receipt.order.status).toBe('completed');

    const webPast = await service.getDailyReport({ businessDate: '2026-10-05', storeName: '線上網購' });
    expect(webPast.totalReturnOrdersCount).toBe(1);
    expect(webPast.totalRefundAmount).toBe(100);

    const storePast = await service.getDailyReport({ businessDate: '2026-10-05', storeName: '奇可門市' });
    expect(storePast.totalReturnOrdersCount).toBe(0);

    const storeToday = await service.getDailyReport({ businessDate: taipeiToday(), storeName: '奇可門市' });
    expect(storeToday.crossPeriodRefunds?.count).toBe(1);
    expect(storeToday.crossPeriodRefunds?.refundAmount).toBe(100);

    const webToday = await service.getDailyReport({ businessDate: taipeiToday(), storeName: '線上網購' });
    expect(webToday.crossPeriodRefunds?.count).toBe(0);
  });
});


describe('mock 訂單列表排序：退貨單緊跟原售貨單下一條', () => {
  beforeEach(() => {
    localStorage.clear();
    setStoredStores([{ name: '奇可門市', isDefault: true } as never]);
    setProducts([]);
  });

  it('同日與跨日有綁原單退貨都排在原售貨單正下方，多筆退貨按時間正序，未綁原單退貨與換貨維持自身時間倒序', async () => {
    const mk = (
      id: string,
      businessDate: string,
      createdAt: string,
      items: CheckoutOrderItem[],
    ): CheckoutOrder => ({
      id,
      orderNumber: id,
      cashierId: 'staff-001',
      cashierName: '店長 Fred',
      status: 'completed',
      businessDate,
      items: items.map((item, index) => ({ ...item, id: `oi-${id}-${index}` })),
      itemsSubtotal: items.reduce((s, i) => s + i.subtotal, 0),
      discountAmount: 0,
      shippingFee: 0,
      totalAmount: items.reduce((s, i) => s + i.subtotal, 0),
      payments: [{ type: 'cash', name: '現金支付', amount: items.reduce((s, i) => s + i.subtotal, 0) }],
      branchId: '奇可門市',
      createdAt,
      updatedAt: createdAt,
    });
    const line = (qty: number, originalOrderId?: string): CheckoutOrderItem => ({
      id: originalOrderId ? `oi-${originalOrderId}-${qty}` : `oi-p1-${qty}`,
      productId: 'p1',
      sku: 'SKU-1',
      name: '模型',
      originalPrice: 500,
      unitPrice: 500,
      isManualPrice: false,
      quantity: qty,
      subtotal: 500 * qty,
      ...(originalOrderId ? { originalOrderId } : {}),
    });

    setOrders([
      // 同日
      mk('sale-a', '2026-12-26', '2026-12-26T10:00:00+08:00', [line(3)]),
      mk('sale-b', '2026-12-26', '2026-12-26T14:00:00+08:00', [line(1)]),
      mk('ret-a1', '2026-12-26', '2026-12-26T16:00:00+08:00', [line(-1, 'sale-a')]),
      mk('ret-a2', '2026-12-26', '2026-12-26T18:00:00+08:00', [line(-1, 'sale-a')]),
      mk('unlinked', '2026-12-26', '2026-12-26T19:00:00+08:00', [line(-1)]),
      mk('exchange', '2026-12-26', '2026-12-26T20:00:00+08:00', [line(-1, 'sale-a'), line(1)]),
      // 跨日歸屬 2026-12-01
      mk('old-a', '2026-12-01', '2026-12-01T10:00:00+08:00', [line(1)]),
      mk('old-b', '2026-12-01', '2026-12-01T14:00:00+08:00', [line(1)]),
      mk('cross-ret', '2026-12-01', '2026-12-26T18:00:00+08:00', [line(-1, 'old-a')]),
    ]);

    const service = new MockCheckoutService();
    const todayPage = await service.searchOrderPage({ businessDate: '2026-12-26', page: 1, pageSize: 50 });
    expect(todayPage.items.map((o) => o.id)).toEqual([
      'exchange',
      'unlinked',
      'sale-b',
      'sale-a',
      'ret-a1',
      'ret-a2',
    ]);

    const oldPage = await service.searchOrderPage({ businessDate: '2026-12-01', page: 1, pageSize: 50 });
    expect(oldPage.items.map((o) => o.id)).toEqual(['old-b', 'old-a', 'cross-ret']);
  });
});

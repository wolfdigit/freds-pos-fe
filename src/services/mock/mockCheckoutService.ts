import type { ICheckoutService } from '@/services/interfaces/ICheckoutService';
import type {
  CheckoutOrder,
  CheckoutOrderItem,
  CheckoutOrderPage,
  CreateOrderPayload,
  CheckoutReceipt,
  OrderPageParams,
  OrderSearchParams,
  OrderStatus,
  PaymentChangeLine,
  PaymentTender,
  RecentOrdersOptions,
  UpdateOrderPaymentsPayload,
} from '@/types/checkout';
import { hasOrderHistoryFilter, orderKind, ORDER_HISTORY_FILTER_REQUIRED } from '@/types/checkout';
import { orderBusinessDate } from '@/utils/orderDates';
import { getProducts, setProducts, getOrders, setOrders, getStoredStores, simulateDelay, simulateOrderPageDelay } from './storageHelper';
import {
  MOVEMENTS_STORAGE_KEY,
  addQuantity,
  defaultLocationRows,
  LOCATIONS_STORAGE_KEY,
  loginStoreFrom,
  quantityAt,
  readPersistedStoreName,
} from './inventoryCatalog';
import type { InventoryMovement } from '@/types/inventory';
import { safeAdd } from '@/utils/currency';
import { isYearMonth, monthBounds, nowIso, taipeiDate, taipeiToday } from '@/utils/date';
import { BusinessError } from '@/utils/errors';
import { matchesAny, matchesMulti, normalizeMultiQuery } from '@/features/reports/reportMultiFilter';
import { canEditOrderPayments } from '@/auth/permissions';
import { PAYMENT_METHOD_LABELS, paymentTenderName } from '@/types/report';
import { MockCustomerService } from './mockCustomerService';
import { soldInStore } from './storeProductCatalog';

const customerService = new MockCustomerService();

function buildOrderNumber(existingCount: number): string {
  // 跟後端一樣用台北日期。
  const datePart = taipeiToday().replace(/-/g, '');
  const seq = String(existingCount + 1).padStart(4, '0');
  return `SO-${datePart}-${seq}`;
}

/** 跟後端一樣：storeName 不是現有門市時回 404 STORE_NOT_FOUND。 */
function assertStoreExists(storeName: string): void {
  if (!getStoredStores().some((store) => store.name === storeName)) {
    throw new BusinessError('STORE_NOT_FOUND', `找不到門市「${storeName}」`);
  }
}

/** 跟後端一樣補上 kind 與 businessDate（舊的假資料沒有這兩個欄位）。 */
function decorateOrder(order: CheckoutOrder): CheckoutOrder {
  return { ...order, kind: orderKind(order), businessDate: orderBusinessDate(order) };
}

/**
 * 跟後端一樣的歸屬門市：有手動歸屬門市的未綁原單退貨算該門市，
 * 有綁原單的退貨單算原單門市（多間取名稱最小的），其餘算結帳（辦理）門市。
 */
function attributedStore(order: CheckoutOrder, byId: Map<string, CheckoutOrder>): string | undefined {
  if (orderKind(order) !== 'return') return order.branchId;
  const manual = order.attributedBranchId?.trim();
  if (manual) return manual;
  const stores = order.items
    .map((item) => (item.originalOrderId ? byId.get(item.originalOrderId)?.branchId : undefined))
    .filter((name): name is string => Boolean(name))
    .sort();
  return stores[0] ?? order.branchId;
}

function linkedReturnAnchorMs(order: CheckoutOrder, byId: Map<string, CheckoutOrder>): number | null {
  if (orderKind(order) !== 'return') return null;
  let maxMs: number | null = null;
  for (const item of order.items) {
    if (item.quantity >= 0 || !item.originalOrderId) continue;
    const orig = byId.get(item.originalOrderId);
    if (!orig) continue;
    const ms = Date.parse(orig.createdAt);
    if (Number.isFinite(ms) && (maxMs === null || ms > maxMs)) {
      maxMs = ms;
    }
  }
  return maxMs;
}

function compareReportOrders(a: CheckoutOrder, b: CheckoutOrder, byId: Map<string, CheckoutOrder>, crossPeriod?: boolean): number {
  const aCreated = Date.parse(a.createdAt);
  const bCreated = Date.parse(b.createdAt);
  if (crossPeriod) {
    if (aCreated !== bCreated) return bCreated - aCreated;
    return b.id.localeCompare(a.id);
  }
  const aLink = linkedReturnAnchorMs(a, byId);
  const bLink = linkedReturnAnchorMs(b, byId);
  const aAnchor = aLink ?? aCreated;
  const bAnchor = bLink ?? bCreated;
  if (aAnchor !== bAnchor) return bAnchor - aAnchor;
  const aIsLinked = aLink !== null ? 1 : 0;
  const bIsLinked = bLink !== null ? 1 : 0;
  if (aIsLinked !== bIsLinked) return aIsLinked - bIsLinked;
  if (aCreated !== bCreated) return aCreated - bCreated;
  return a.id.localeCompare(b.id);
}

function monthRange(month: string | undefined): { from: string; to: string } | null {
  return month && isYearMonth(month) ? monthBounds(month) : null;
}

function assertStores(value: string | readonly string[] | undefined): void {
  const names = normalizeMultiQuery(value);
  if (!names) return;
  for (const name of names) assertStoreExists(name);
}

export class MockCheckoutService implements ICheckoutService {
  async createCheckoutOrder(payload: CreateOrderPayload, _idempotencyKey?: string): Promise<CheckoutReceipt> {
    await simulateDelay();

    const products = getProducts();
    const orders = getOrders();
    const productMap = new Map(products.map((p) => [p.id, p]));

    let customer = null;
    if (payload.customerId) {
      customer = await customerService.getCustomerById(payload.customerId);
      if (!customer) {
        throw new BusinessError('CUSTOMER_NOT_FOUND', '找不到指定的會員');
      }
    }

    // --- 1. 逐項運算與業務前置驗證 ---
    const calculatedItems: CheckoutOrderItem[] = [];
    let itemsSubtotal = 0;
    let discountAmount = 0;
    let pointsDiscountAmount = 0;
    const redeemedProducts = new Set<string>();

    for (const item of payload.items) {
      const product = productMap.get(item.productId);
      if (!product) {
        throw new BusinessError('PRODUCT_NOT_FOUND', `找不到商品 (ID: ${item.productId})`);
      }
      // 跟後端一樣：list 門市只能賣清單商品，退貨不檢查。
      if (
        item.quantity > 0 &&
        soldInStore(loginStoreFrom(getStoredStores(), readPersistedStoreName()), product.id) === false
      ) {
        throw new BusinessError(
          'PRODUCT_NOT_IN_STORE',
          `本門市未販售此商品：${product.sku} (ID: ${product.id})`
        );
      }

      // 決定單價與原價
      let originalPrice = product.listPrice;
      let unitPrice = item.unitPrice ?? product.listPrice;
      let isManualPrice = !!item.isManualPrice;

      // 與後端相同的點數折抵規則：不需會員、需單價（不可負）、數量可大於 1、同商品一列、退貨列不可送旗標。
      // 預購取貨只能用在銷售列（跟後端一樣回 422）。
      if (item.preorderPickup && item.quantity < 0) {
        throw new BusinessError('INVALID_PAYMENT', '退貨品項不能標記預購取貨');
      }
      let pointsApplied = Boolean(item.pointsDiscountApplied);
      if (pointsApplied) {
        if (item.quantity < 0) {
          throw new BusinessError('INVALID_PAYMENT', '退貨品項不能使用點數折抵');
        }
        if (redeemedProducts.has(item.productId)) {
          throw new BusinessError('INVALID_PAYMENT', '同一商品只能折抵一次');
        }
        if (item.unitPrice === undefined || item.unitPrice === null) {
          throw new BusinessError('INVALID_PAYMENT', '點數折抵必須提供單價');
        }
        if (item.unitPrice < 0) {
          throw new BusinessError('INVALID_PAYMENT', '點數折抵後單價不能為負數');
        }
        redeemedProducts.add(item.productId);
        unitPrice = item.unitPrice;
      } else if (!item.isManualPrice) {
        unitPrice = product.listPrice;
      }


      // 若為負數退換貨品項
      if (item.quantity < 0) {
        if (item.originalOrderId) {
          const originalOrder = orders.find((o) => o.id === item.originalOrderId);
          if (originalOrder) {
            // 跨會員檢查：原單若屬於特定會員，不可在其他會員交易中辦理退貨 (但散客原單可退至當前會員)
            if (payload.customerId && originalOrder.customerId && originalOrder.customerId !== payload.customerId) {
              throw new BusinessError(
                'INVALID_RETURN_CUSTOMER',
                `原單屬於會員【${originalOrder.customerName || originalOrder.customerId}】，不可在當前會員【${customer?.name || payload.customerId}】之交易中退貨`
              );
            }

            const originalItem =
              originalOrder.items.find((i) => i.id === item.originalOrderItemId) ??
              originalOrder.items.find((i) => i.productId === item.productId);
            if (originalItem) {
              const returnedSoFar = originalItem.returnedQuantity ?? 0;
              const remainingReturnable = originalItem.quantity - returnedSoFar;
              if (Math.abs(item.quantity) > remainingReturnable) {
                throw new BusinessError('RETURN_QTY_EXCEEDED', `退貨數量超過原單剩餘可退上限 (${remainingReturnable} 件)`);
              }
              // 與後端相同：退貨列沿用原單那一列的價格與點數旗標，退回的差額記在點數折抵。
              originalPrice = originalItem.originalPrice;
              unitPrice = originalItem.unitPrice;
              isManualPrice = originalItem.isManualPrice;
              pointsApplied = Boolean(originalItem.pointsDiscountApplied);
            }
          }
        }
      }

      const lineSubtotal = safeAdd(unitPrice * item.quantity);
      itemsSubtotal = safeAdd(itemsSubtotal, lineSubtotal);
      // 點數折抵最多扣到 0（min(原價, 360)），折抵後若有手動改價則分開計入折讓（與後端相同）。
      if (pointsApplied) {
        const expectedAfterPoints = Math.max(0, originalPrice - 360);
        const linePoints = (originalPrice - expectedAfterPoints) * item.quantity;
        const lineManual = (expectedAfterPoints - unitPrice) * item.quantity;
        pointsDiscountAmount = safeAdd(pointsDiscountAmount, linePoints);
        if (lineManual !== 0) {
          discountAmount = safeAdd(discountAmount, lineManual);
        }
      } else if (isManualPrice) {
        discountAmount = safeAdd(discountAmount, (originalPrice - unitPrice) * item.quantity);
      }

      calculatedItems.push({
        id: `oi-pending-${calculatedItems.length}`,
        productId: product.id,
        sku: product.sku,
        name: product.name,
        scale: product.scale,
        originalPrice,
        unitPrice,
        isManualPrice,
        priceDiffReason: item.priceDiffReason,
        quantity: item.quantity,
        subtotal: lineSubtotal,
        pointsDiscountApplied: pointsApplied,
        preorderPickup: item.quantity > 0 && Boolean(item.preorderPickup),
        note: item.note,
        returnedQuantity: 0,
        originalOrderId: item.originalOrderId,
        originalOrderItemId: item.originalOrderItemId,
        restock: item.restock ?? true,
        returnReason: item.returnReason,
      });
    }

    // 歸屬營業日（與後端相同）：退貨單有綁原單用原單營業日，原單不同天回 422；
    // 未綁原單用店員填的日期（不檢查），沒填 = 今天。銷售與換貨一律今天。
    const today = taipeiToday();
    let businessDate = today;
    let attributedBranchId: string | undefined;
    if (calculatedItems.length > 0 && calculatedItems.every((item) => item.quantity < 0)) {
      const originalDates = new Set(
        calculatedItems
          .map((item) => (item.originalOrderId ? orders.find((o) => o.id === item.originalOrderId) : undefined))
          .filter((o): o is CheckoutOrder => Boolean(o))
          .map((o) => orderBusinessDate(o)),
      );
      if (originalDates.size > 1) {
        throw new BusinessError(
          'RETURN_ORIGINAL_DATES_MIXED',
          '一張退貨單只能退同一個營業日的原單，請依原單日期分開退貨',
        );
      }
      businessDate = originalDates.size === 1 ? [...originalDates][0] : payload.businessDate || today;
      const originalBranches = calculatedItems
        .map((item) => (item.originalOrderId ? orders.find((o) => o.id === item.originalOrderId)?.branchId : undefined))
        .filter((name): name is string => Boolean(name))
        .sort();
      if (originalBranches.length > 0) {
        attributedBranchId = originalBranches[0];
      } else if (payload.attributedBranchId?.trim()) {
        attributedBranchId = payload.attributedBranchId.trim();
      }
    }

    const shippingFee = payload.shippingFee ?? 0;
    const totalAmount = safeAdd(itemsSubtotal, shippingFee);
    const paymentsTotal = safeAdd(...payload.payments.map((p) => p.amount));

    // 純退款時 paymentsTotal 需等於 totalAmount (例如皆為 -650)；購買時 paymentsTotal 需大於等於 totalAmount
    if (totalAmount >= 0) {
      if (paymentsTotal < totalAmount) {
        throw new BusinessError('PAYMENT_INSUFFICIENT', '支付總額不足');
      }
    }

    // --- 3. 原子寫入異動階段 ---
    // 3.1 銷售扣登入門市的正常貨地點（可以變負數）；預購取貨的列改扣預購保留地點。
    // 退貨：restock 不是 false 時加回正常貨（可售）；false 時加到退貨庫存點。
    const loginStore = loginStoreFrom(getStoredStores(), readPersistedStoreName());
    if (!loginStore) throw new BusinessError('STORE_NOT_FOUND', '找不到門市');
    const locationRaw = localStorage.getItem(LOCATIONS_STORAGE_KEY);
    const locations = locationRaw ? (JSON.parse(locationRaw) as Array<{ id: string; name: string }>) : defaultLocationRows();
    let nextProducts = products.map((product) => ({ ...product, inventories: product.inventories.map((row) => ({ ...row })) }));
    const orderId = `so-${Date.now()}`;
    const orderCreatedAt = nowIso();
    const orderMovements: InventoryMovement[] = [];
    let movSeq = 0;
    for (const item of calculatedItems) {
      const idx = nextProducts.findIndex((product) => product.id === item.productId);
      if (idx === -1) continue;
      if (item.quantity > 0) {
        const fromPreorder = Boolean(item.preorderPickup) && Boolean(loginStore.preorderInventoryLocationId);
        const locationId = fromPreorder ? loginStore.preorderInventoryLocationId : loginStore.inventoryLocationId;
        const locationName = fromPreorder ? loginStore.preorderInventoryLocationName : loginStore.inventoryLocationName;
        nextProducts[idx] = addQuantity(nextProducts[idx], locationId, -item.quantity, locations);
        item.inventoryLocationId = locationId;
        item.inventoryLocationName = locationName;
        orderMovements.push({
          id: `mov-${orderId}-${movSeq}`,
          type: 'sale',
          productId: item.productId,
          sku: item.sku,
          name: item.name,
          locationId,
          locationName,
          quantityDelta: -item.quantity,
          quantityAfter: quantityAt(nextProducts[idx], locationId),
          sourceType: 'checkout_order',
          sourceId: orderId,
          seq: movSeq++,
          operatorName: '店長 Fred',
          createdAt: orderCreatedAt,
        });
      } else if (item.quantity < 0) {
        const toNormal = item.restock !== false;
        const locationId = toNormal ? loginStore.inventoryLocationId : loginStore.returnedInventoryLocationId;
        const locationName = toNormal ? loginStore.inventoryLocationName : loginStore.returnedInventoryLocationName;
        const returned = Math.abs(item.quantity);
        nextProducts[idx] = addQuantity(nextProducts[idx], locationId, returned, locations);
        item.inventoryLocationId = locationId;
        item.inventoryLocationName = locationName;
        orderMovements.push({
          id: `mov-${orderId}-${movSeq}`,
          type: 'return_restock',
          productId: item.productId,
          sku: item.sku,
          name: item.name,
          locationId,
          locationName,
          quantityDelta: returned,
          quantityAfter: quantityAt(nextProducts[idx], locationId),
          reason: item.returnReason,
          sourceType: 'checkout_order',
          sourceId: orderId,
          seq: movSeq++,
          operatorName: '店長 Fred',
          createdAt: orderCreatedAt,
        });
      }
    }
    setProducts(nextProducts);
    if (orderMovements.length > 0) {
      const existingMovsRaw = localStorage.getItem(MOVEMENTS_STORAGE_KEY);
      const existingMovs = existingMovsRaw ? (JSON.parse(existingMovsRaw) as InventoryMovement[]) : [];
      localStorage.setItem(MOVEMENTS_STORAGE_KEY, JSON.stringify([...orderMovements, ...existingMovs]));
    }

    // 3.2 若為退貨，更新原訂單之 returnedQuantity 與狀態
    let nextOrders = [...orders];
    for (const item of calculatedItems) {
      if (item.quantity < 0 && item.originalOrderId) {
        nextOrders = nextOrders.map((ord) => {
          if (ord.id !== item.originalOrderId) return ord;
          const updatedItems = ord.items.map((oi) => {
            const matchesReturnLine = item.originalOrderItemId
              ? oi.id === item.originalOrderItemId
              : oi.productId === item.productId;
            if (matchesReturnLine) {
              const currentReturned = oi.returnedQuantity ?? 0;
              return { ...oi, returnedQuantity: currentReturned + Math.abs(item.quantity) };
            }
            return oi;
          });
          const allReturned = updatedItems.every((oi) => (oi.returnedQuantity ?? 0) >= oi.quantity);
          const someReturned = updatedItems.some((oi) => (oi.returnedQuantity ?? 0) > 0);
          const newStatus: OrderStatus = allReturned ? 'refunded' : someReturned ? 'partially_refunded' : ord.status;
          return { ...ord, items: updatedItems, status: newStatus };
        });
      }
    }

    // 3.4 建立並儲存本次新訂單
    const newOrder: CheckoutOrder = {
      id: orderId,
      orderNumber: buildOrderNumber(orders.length),
      cashierId: 'staff-001',
      cashierName: '店長 Fred',
      // 跟後端一樣記下結帳當下的登入門市（退貨單 = 處理退貨的門市）。
      branchId: loginStore?.name,
      branchName: loginStore?.name,
      ...(attributedBranchId ? { attributedBranchId } : {}),
      status: 'completed',
      businessDate,
      customerId: payload.customerId,
      customerName: customer?.name || 'Retail',
      customerPhone: customer?.phone,
      items: calculatedItems.map((line, index) => ({
        ...line,
        id: `oi-${orderId}-${index}`,
      })),
      itemsSubtotal,
      discountAmount,
      pointsDiscountAmount,
      shippingFee,
      totalAmount,
      payments: payload.payments,
      note: payload.note,
      createdAt: orderCreatedAt,
      createdBy: '店長 Fred',
      updatedAt: orderCreatedAt,
      updatedBy: '店長 Fred',
    };

    // 3.5 更新會員消費額
    if (payload.customerId && customer) {
      await customerService.updateCustomerSpending(payload.customerId, totalAmount);
    }

    const savedOrder = decorateOrder(newOrder);
    setOrders([...nextOrders, savedOrder]);

    return { order: savedOrder };
  }

  async getRecentOrders(limit: number, options?: RecentOrdersOptions): Promise<CheckoutOrder[]> {
    await simulateDelay();
    assertStores(options?.storeName);
    return getOrders()
      .filter((o) => matchesMulti(o.branchId, options?.storeName))
      .filter((o) => matchesMulti(o.cashierId, options?.cashierId))
      .slice()
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
      .slice(0, Math.max(0, limit))
      .map(decorateOrder);
  }

  async searchOrderPage(params: OrderPageParams): Promise<CheckoutOrderPage> {
    const { page, pageSize, ...filters } = params;
    await simulateOrderPageDelay();
    assertStores(filters.storeName);
    const byId = new Map(getOrders().map((o) => [o.id, o]));
    const matched = this.filterOrders(filters)
      .slice()
      .sort((a, b) => compareReportOrders(a, b, byId, filters.crossPeriod));
    const start = (Math.max(1, page) - 1) * pageSize;
    return { items: matched.slice(start, start + pageSize).map(decorateOrder), page, pageSize, total: matched.length };
  }

  async getOrderHistory(params?: OrderSearchParams | string): Promise<CheckoutOrder[]> {
    await simulateDelay();
    // 與 HTTP 版相同：沒有限縮條件就拒絕，避免畫面在 mock 下正常、上線後抓全部歷史。
    if (!hasOrderHistoryFilter(typeof params === 'string' ? { customerId: params } : params)) {
      throw new Error(ORDER_HISTORY_FILTER_REQUIRED);
    }
    if (typeof params === 'object') assertStores(params.storeName);
    return this.filterOrders(params).map(decorateOrder);
  }

  private filterOrders(params?: OrderSearchParams | string): CheckoutOrder[] {
    const orders = getOrders();

    if (typeof params === 'string') {
      return orders.filter((o) => o.customerId === params);
    }

    if (!params) {
      return orders;
    }

    const products = getProducts();
    const productBarcodeMap = new Map(products.map((p) => [p.id, p.barcode]));
    const byId = new Map(orders.map((o) => [o.id, o]));

    // 辦理日區間（createdAt 的台北日期）：processedDate 與 processedMonth 取交集。
    const processedMonth = monthRange(params.processedMonth);
    let processedFrom: string | null = processedMonth?.from ?? null;
    let processedTo: string | null = processedMonth?.to ?? null;
    if (params.processedDate) {
      processedFrom = processedFrom && processedFrom > params.processedDate ? processedFrom : params.processedDate;
      processedTo = processedTo && processedTo < params.processedDate ? processedTo : params.processedDate;
    }
    if (params.crossPeriod && (!processedFrom || !processedTo)) {
      throw new BusinessError('VALIDATION_ERROR', 'crossPeriod requires processedDate or processedMonth');
    }

    return orders.filter((o) => {
      if (params.customerId && o.customerId !== params.customerId) return false;
      // 與後端相同：查原單退貨排除純退貨單（沒有任何正數量列的單）。
      if (params.returnableOnly && !o.items.some((i) => i.quantity > 0)) return false;
      if (params.orderNumber && !o.orderNumber.toLowerCase().includes(params.orderNumber.toLowerCase())) return false;
      if (params.productId && !o.items.some((i) => i.productId === params.productId)) return false;
      if (params.status && params.status !== 'all' && o.status !== params.status) return false;
      // 跨期退款看辦理門市；其他看歸屬門市（手動歸屬門市 / 原單門市 / 辦理門市）。
      const effectiveStore = params.crossPeriod ? o.branchId : attributedStore(o, byId);
      if (!matchesMulti(effectiveStore, params.storeName)) return false;
      if (!matchesMulti(o.cashierId, params.cashierId)) return false;
      // 歸屬營業日（跨日退貨算原單那天）。
      const day = orderBusinessDate(o);
      if (params.businessDate && day !== params.businessDate) return false;
      if (params.month && isYearMonth(params.month)) {
        const bounds = monthBounds(params.month);
        if (!bounds || day < bounds.from || day > bounds.to) return false;
      }
      if (params.businessDateFrom && day < params.businessDateFrom) return false;
      if (params.businessDateTo && day > params.businessDateTo) return false;
      const processed = taipeiDate(o.createdAt);
      if (processedFrom && processed < processedFrom) return false;
      if (processedTo && processed > processedTo) return false;
      if (params.crossPeriod) {
        if (orderKind(o) !== 'return') return false;
        if (processedFrom && processedTo && day >= processedFrom && day <= processedTo) return false;
      }
      if (!matchesAny(o.payments.map((payment) => payment.type), params.paymentMethod)) return false;
      if (params.startDate && o.createdAt < params.startDate) return false;
      if (params.endDate) {
        // If endDate has time (e.g. YYYY-MM-DDTHH:mm), compare directly, otherwise append end of day
        const endCompare = params.endDate.includes('T') ? params.endDate : `${params.endDate}T23:59:59.999Z`;
        if (o.createdAt > endCompare) return false;
      }
      if (params.minAmount !== undefined && !isNaN(params.minAmount) && o.totalAmount < params.minAmount) return false;
      if (params.maxAmount !== undefined && !isNaN(params.maxAmount) && o.totalAmount > params.maxAmount) return false;
      if (params.productKeyword) {
        const pkw = params.productKeyword.toLowerCase().trim();
        const hasProduct = o.items.some((i) => {
          const barcode = productBarcodeMap.get(i.productId) || '';
          return (
            i.name.toLowerCase().includes(pkw) ||
            i.sku.toLowerCase().includes(pkw) ||
            barcode.toLowerCase().includes(pkw)
          );
        });
        if (!hasProduct) return false;
      }
      if (params.keyword) {
        const kw = params.keyword.toLowerCase().trim();
        const matchNumber = o.orderNumber.toLowerCase().includes(kw);
        const matchCustomer =
          (o.customerName && o.customerName.toLowerCase().includes(kw)) ||
          (o.customerPhone && o.customerPhone.includes(kw));
        const matchProduct = o.items.some((i) => {
          const barcode = productBarcodeMap.get(i.productId) || '';
          return (
            i.name.toLowerCase().includes(kw) ||
            i.sku.toLowerCase().includes(kw) ||
            barcode.toLowerCase().includes(kw)
          );
        });
        if (!matchNumber && !matchCustomer && !matchProduct) return false;
      }
      return true;
    });


  }

  async getDailyReport(params: import('@/types/report').DailyReportQuery): Promise<import('@/types/report').DailyReportTotals> {
    await simulateDelay();
    assertStores(params.storeName);
    const dayOrders = this.filterOrders({
      businessDate: params.businessDate,
      storeName: params.storeName,
      cashierId: params.cashierId,
    });
    // 動態載入，避免 mock 結帳服務在模組初始化時拉回 services（isMockService 還沒賦值）。
    const crossOrders = this.filterOrders({
      processedDate: params.businessDate,
      crossPeriod: true,
      storeName: params.storeName,
      cashierId: params.cashierId,
    });
    const { buildDailyReportSummary, buildCrossPeriodRefunds } = await import('@/features/reports/hooks/useDailyReport');
    const { orders: _orders, ...totals } = buildDailyReportSummary(
      dayOrders,
      params.businessDate,
      params.paymentMethod ?? 'all',
    );
    return { ...totals, crossPeriodRefunds: buildCrossPeriodRefunds(crossOrders, params.paymentMethod ?? 'all') };
  }

  async getMonthlyReport(params: import('@/types/report').MonthlyReportQuery): Promise<import('@/types/report').MonthlyReportTotals> {
    await simulateDelay();
    assertStores(params.storeName);
    const monthOrders = this.filterOrders({
      month: params.month,
      storeName: params.storeName,
      cashierId: params.cashierId,
    });
    const crossOrders = this.filterOrders({
      processedMonth: params.month,
      crossPeriod: true,
      storeName: params.storeName,
      cashierId: params.cashierId,
    });
    const { buildDailyReportSummary, buildCrossPeriodRefunds } = await import('@/features/reports/hooks/useDailyReport');
    const { orders: _orders, date: _date, ...totals } = buildDailyReportSummary(
      monthOrders,
      params.month,
      params.paymentMethod ?? 'all',
    );
    return {
      ...totals,
      month: params.month,
      crossPeriodRefunds: buildCrossPeriodRefunds(crossOrders, params.paymentMethod ?? 'all'),
    };
  }

  async getOrderById(orderId: string): Promise<CheckoutOrder | null> {
    await simulateDelay();
    const found = getOrders().find((o) => o.id === orderId);
    return found ? decorateOrder(found) : null;
  }

  async updateOrderPayments(orderId: string, payload: UpdateOrderPaymentsPayload): Promise<CheckoutOrder> {
    await simulateDelay();
    const { useSessionStore } = await import('@/store/sessionStore');
    const session = useSessionStore.getState();
    const orders = getOrders();
    const index = orders.findIndex((o) => o.id === orderId);
    if (index < 0) throw new BusinessError('ORDER_NOT_FOUND', '找不到銷售單據');
    const order = orders[index];
    // 跟後端相同：管理員可改任何門市；店員只能改目前登入門市的單。
    if (!canEditOrderPayments(session.userRole, session.storeName, order.branchId)) {
      throw new BusinessError('PAYMENT_EDIT_FORBIDDEN', '只能更改目前登入門市的單據付款方式');
    }
    const current = order.payments ?? [];
    if (current.length === 0) throw new BusinessError('INVALID_PAYMENT', '這張單據沒有付款明細，無法更改');
    if (payload.payments.length !== current.length) {
      throw new BusinessError('INVALID_PAYMENT', `付款筆數必須與原單相同（${current.length} 筆）`);
    }
    if (payload.payments.some((p) => !(p.type in PAYMENT_METHOD_LABELS))) {
      throw new BusinessError('VALIDATION_ERROR', '付款方式不正確');
    }
    if (current.every((p, i) => p.type === payload.payments[i].type)) return order;

    const snapshot = (payments: PaymentTender[]): PaymentChangeLine[] =>
      payments.map((p, i) => ({ lineNo: i + 1, type: p.type, name: p.name, amount: p.amount }));
    const nextPayments: PaymentTender[] = current.map((p, i) => {
      const type = payload.payments[i].type;
      if (p.type === type) return p;
      return { ...p, type, name: paymentTenderName(type, p.amount) };
    });
    const now = nowIso();
    const operator = session.cashierName || '店長 Fred';
    const reason = payload.reason?.trim() || null;
    const updated: CheckoutOrder = {
      ...order,
      payments: nextPayments,
      updatedAt: now,
      updatedBy: operator,
      paymentChanges: [
        ...(order.paymentChanges ?? []),
        {
          id: `pch-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          changedAt: now,
          changedBy: operator,
          changedByAccountId: session.cashierId || 'staff-001',
          storeName: session.storeName.trim() || null,
          reason,
          before: snapshot(current),
          after: snapshot(nextPayments),
        },
      ],
    };
    const saved = decorateOrder(updated);
    const nextOrders = orders.slice();
    nextOrders[index] = saved;
    setOrders(nextOrders);
    return saved;
  }
}

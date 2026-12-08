import { create } from 'zustand';
import { getBoundCartUserId } from '@/auth/cartOwner';
import type { Product, ModelScale } from '@/types/product';
import type { Customer } from '@/types/customer';
import { POINTS_DISCOUNT_AMOUNT, type CheckoutOrder, type CheckoutOrderItem, type PaymentMethodType } from '@/types/checkout';
import { PAYMENT_METHOD_LABELS } from '@/types/report';
import { orderBusinessDate } from '@/utils/orderDates';
import { safeAdd } from '@/utils/currency';

export interface CartItem {
  /** 購物車內每一列的唯一識別。舊版暫存的購物車沒有，讀取時補上。 */
  lineId?: string;
  productId: string;
  sku: string;
  barcode?: string;
  name: string;
  scale?: ModelScale | string;
  brand: string;
  spec?: string;
  originalPrice: number;
  unitPrice: number;
  isManualPrice: boolean;
  priceChangeReason?: string;
  quantity: number;
  loginStoreQuantity?: number | null;
  loginStoreReturnedQuantity?: number | null;
  totalInventory?: number;
  originalOrderId?: string;
  originalOrderNumber?: string;
  originalOrderItemId?: string;
  originalOrderCustomerId?: string;
  originalOrderCustomerName?: string;
  /** 原單的主要付款方式（金額最大的那筆）；退款預設用這個。 */
  originalOrderPaymentType?: PaymentMethodType;
  /** 原單的歸屬營業日；一張退貨單只能退同一個營業日的原單。 */
  originalOrderBusinessDate?: string;
  maxReturnableQty?: number;
  restock?: boolean;
  returnReason?: string;
  /** 這一列用了會員點數折抵（每件單價已扣 POINTS_DISCOUNT_AMOUNT），數量可改。 */
  pointsDiscountApplied?: boolean;
  /** 勾選點數折抵前的單價；取消勾選時還原成這個價格。 */
  pointsBasePrice?: number;
  /** 從同商品一般列手動分出來的細項（用來單獨改價）。掃描同商品不會併進這一列。 */
  splitLine?: boolean;
  /** 預購取貨：這一列從門市的預購保留地點扣庫存。只用在銷售列。 */
  preorderPickup?: boolean;
}

export { POINTS_DISCOUNT_AMOUNT };

/** 原單的主要付款方式：金額絕對值最大的那筆（同額取先出現的）。沒有付款或不認得的方式回 undefined。 */
export function mainPaymentType(order: Pick<CheckoutOrder, 'payments'>): PaymentMethodType | undefined {
  let best: { type: string; amount: number } | null = null;
  for (const payment of order.payments ?? []) {
    const amount = Math.abs(payment.amount);
    if (!best || amount > best.amount) best = { type: payment.type, amount };
  }
  return best && best.type in PAYMENT_METHOD_LABELS ? (best.type as PaymentMethodType) : undefined;
}

/** 付款預設方式：有原單的列用第一張原單的主要付款方式，否則現金。 */
export function defaultTenderType(items: readonly CartItem[]): PaymentMethodType {
  return items.find((i) => i.originalOrderId && i.originalOrderPaymentType)?.originalOrderPaymentType ?? 'cash';
}

/** 整張只有負數量列、而且都沒綁原單：結帳時要讓店員填歸屬營業日。 */
export function isUnlinkedReturnCart(items: readonly CartItem[]): boolean {
  return items.length > 0 && items.every((i) => i.quantity < 0 && !i.originalOrderId);
}

/** 整張是退貨（只有負數量列），且綁的原單分屬不同營業日。 */
export function hasMixedOriginalDates(items: readonly CartItem[]): boolean {
  if (items.length === 0 || !items.every((i) => i.quantity < 0)) return false;
  const dates = new Set(items.map((i) => i.originalOrderBusinessDate).filter((d): d is string => Boolean(d)));
  return dates.size > 1;
}

export function pointsDiscountedPrice(basePrice: number): number {
  return Math.max(0, basePrice - POINTS_DISCOUNT_AMOUNT);
}

let lineSeq = 0;
export function newLineId(): string {
  lineSeq += 1;
  return `ln-${Date.now().toString(36)}-${lineSeq}-${Math.random().toString(36).slice(2, 7)}`;
}

/** 補上缺少的 lineId（舊版暫存或測試直接塞進來的列）。沒有缺就回傳原陣列。 */
export function withLineIds(items: CartItem[]): CartItem[] {
  if (items.every((i) => i.lineId)) return items;
  return items.map((i) => (i.lineId ? i : { ...i, lineId: newLineId() }));
}

/** 一般銷售列（不是退貨、不是點數折抵列、不是手動分出的細項）。掃描同商品會併進這一列。 */
function isPlainSaleLine(item: CartItem): boolean {
  return item.quantity > 0 && !item.originalOrderId && !item.pointsDiscountApplied && !item.splitLine;
}

/** 取消點數折抵：同價的一般列就併回去；否則把這一列還原成勾選前的價格。回傳受影響列的 lineId。 */
function withoutPointsLine(
  items: CartItem[],
  pointsLine: CartItem
): { items: CartItem[]; targetLineId: string | null } {
  const basePrice = pointsLine.pointsBasePrice ?? pointsLine.originalPrice;
  const plain = items.find(
    (i) => i.productId === pointsLine.productId && isPlainSaleLine(i) && i.unitPrice === basePrice
  );
  if (plain) {
    return {
      items: items
        .filter((i) => i !== pointsLine)
        .map((i) => (i === plain ? { ...i, quantity: i.quantity + pointsLine.quantity } : i)),
      targetLineId: plain.lineId ?? null,
    };
  }
  const restored: CartItem = { ...pointsLine, unitPrice: basePrice };
  delete restored.pointsDiscountApplied;
  delete restored.pointsBasePrice;
  if (restored.priceChangeReason === '點數折抵' && !restored.isManualPrice) {
    delete restored.priceChangeReason;
  }
  // 同商品已經有一般列（價格不同）時，還原的這一列當作細項，避免掃描時併錯列。
  if (items.some((i) => i !== pointsLine && i.productId === pointsLine.productId && isPlainSaleLine(i))) {
    restored.splitLine = true;
  } else {
    delete restored.splitLine;
  }
  return {
    items: items.map((i) => (i === pointsLine ? restored : i)),
    targetLineId: restored.lineId ?? null,
  };
}

interface CartStore {
  items: CartItem[];
  attachedCustomer: Customer | null;
  shippingFee: number;
  orderNote: string;

  /** 記錄各商品最近一次自動合併的遞增序號（productId -> seq），支援多筆商品同時各自獨立倒數提醒。 */
  highlightTokens: Record<string, number>;
  clearHighlightedProduct: (id: string, token?: number) => void;
  /** 依 lineId 短暫高亮某一列（例如點擊「此商品已有點數折抵項」時標示點數列）。 */
  highlightLineTokens: Record<string, number>;
  highlightLine: (lineId: string) => void;
  clearHighlightedLine: (lineId: string, token?: number) => void;
  /** 最近一次新增或合併入待結清單的商品事件，供清單自動捲動至該商品列。 */
  scrollTarget: { productId: string; seq: number } | null;
  clearScrollTarget: (seq: number) => void;

  addItem: (product: Product, qty?: number) => void;
  switchItemSku: (lineId: string, newProduct: Product) => void;
  importReturnItem: (
    order: CheckoutOrder,
    item: CheckoutOrderItem,
    returnQty: number,
    reason?: string,
    restock?: boolean
  ) => void;
  /** 未關聯原單的退貨列（上線前的舊交易）。單價預設為定價，可再改。 */
  addUnlinkedReturnItem: (product: Product, qty: number, reason?: string, restock?: boolean) => void;
  updateItemQuantity: (lineId: string, newQty: number) => void;
  updateItemPrice: (lineId: string, newPrice: number, reason?: string) => void;
  /** 改價原因（只改原因，不動價格）。空字串會清掉。 */
  setItemPriceReason: (lineId: string, reason: string) => void;
  removeItem: (lineId: string) => void;
  /** 從銷售列分出 1 件成獨立細項，用來單獨改價；回傳新列的 lineId。 */
  splitItem: (lineId: string) => string | null;
  /**
   * 勾選或取消某一列的點數折抵。勾選時從該列拆出 1 件成獨立的點數列（數量與單價之後皆可改），
   * 單價 = max(0, 原單價 − 360)、預填改價原因為「點數折抵」；取消時還原。回傳新點數列的 lineId。
   */
  setPointsDiscount: (lineId: string, applied: boolean) => string | null;
  /** 勾選或取消某一銷售列的「預購取貨」。 */
  setPreorderPickup: (lineId: string, pickup: boolean) => void;
  attachCustomer: (customer: Customer | null) => void;
  setShippingFee: (fee: number) => void;
  setOrderNote: (note: string) => void;
  clearCart: () => void;

  getSubtotal: () => number;
  getTotalAmount: () => number;
  getTotalItemsCount: () => number;
  getSalesItemsCount: () => number;
  getReturnItemsCount: () => number;
}

function canOperateCart(): boolean {
  return getBoundCartUserId() !== null;
}

let highlightSeq = 0;
let scrollSeq = 0;

export const useCartStore = create<CartStore>()((set, get) => ({
      items: [],
      attachedCustomer: null,
      shippingFee: 0,
      orderNote: '',
      highlightTokens: {},
      highlightLineTokens: {},
      scrollTarget: null,

      clearHighlightedProduct: (id, token) =>
        set((state) => {
          const current = state.highlightTokens[id];
          if (current === undefined || (token !== undefined && current !== token)) return state;
          const next = { ...state.highlightTokens };
          delete next[id];
          return { highlightTokens: next };
        }),

      highlightLine: (lineId) => {
        if (!lineId) return;
        const nextToken = ++highlightSeq;
        set((state) => ({
          highlightLineTokens: { ...state.highlightLineTokens, [lineId]: nextToken },
        }));
      },

      clearHighlightedLine: (lineId, token) =>
        set((state) => {
          const current = state.highlightLineTokens[lineId];
          if (current === undefined || (token !== undefined && current !== token)) return state;
          const next = { ...state.highlightLineTokens };
          delete next[lineId];
          return { highlightLineTokens: next };
        }),

      clearScrollTarget: (seq) =>
        set((state) => (state.scrollTarget?.seq === seq ? { scrollTarget: null } : state)),

      addItem: (product, qty = 1) => {
        if (!canOperateCart()) return;
        const items = withLineIds(get().items);
        const isTargetReturn = qty < 0;
        const existing = items.find(
          (i) =>
            i.productId === product.id &&
            !i.originalOrderId &&
            !i.pointsDiscountApplied &&
            !i.splitLine &&
            (isTargetReturn ? i.quantity < 0 : i.quantity > 0)
        );
        if (existing) {
          const nextToken = ++highlightSeq;
          const nextScroll = ++scrollSeq;
          set((state) => ({
            items: items.map((i) => (i === existing ? { ...i, quantity: i.quantity + qty } : i)),
            highlightTokens: { ...state.highlightTokens, [existing.productId]: nextToken },
            scrollTarget: isTargetReturn ? state.scrollTarget : { productId: existing.productId, seq: nextScroll },
          }));
          return;
        }

        const newItem: CartItem = {
          lineId: newLineId(),
          productId: product.id,
          sku: product.sku,
          barcode: product.barcode,
          name: product.name,
          scale: product.scale,
          brand: product.brand,
          spec: product.spec,
          originalPrice: product.listPrice,
          unitPrice: product.listPrice,
          isManualPrice: false,
          quantity: qty,
          loginStoreQuantity: product.loginStoreQuantity,
          loginStoreReturnedQuantity: product.loginStoreReturnedQuantity,
          totalInventory: product.totalInventory,
        };
        const nextScroll = ++scrollSeq;
        set((state) => ({
          items: [...items, newItem],
          scrollTarget: isTargetReturn ? state.scrollTarget : { productId: product.id, seq: nextScroll },
        }));
      },

      switchItemSku: (lineId, newProduct) => {
        if (!canOperateCart()) return;
        const items = withLineIds(get().items);
        const currentItem = items.find(
          (i) => i.lineId === lineId && i.quantity > 0 && !i.originalOrderId && !i.pointsDiscountApplied
        );
        if (!currentItem) return;

        // 依需求 1：檢查購物車中是否已存在相同貨號的待結品項，若有則自動合併數量（細項不合併）
        const existingTarget = isPlainSaleLine(currentItem)
          ? items.find((i) => i.productId === newProduct.id && i !== currentItem && isPlainSaleLine(i))
          : undefined;

        if (existingTarget) {
          const mergedQty = existingTarget.quantity + currentItem.quantity;
          const nextToken = ++highlightSeq;
          const nextScroll = ++scrollSeq;
          set((state) => {
            const nextTokens = { ...state.highlightTokens, [existingTarget.productId]: nextToken };
            delete nextTokens[currentItem.productId];
            return {
              items: items
                .filter((i) => i !== currentItem)
                .map((i) => (i === existingTarget ? { ...i, quantity: mergedQty } : i)),
              highlightTokens: nextTokens,
              scrollTarget: { productId: existingTarget.productId, seq: nextScroll },
            };
          });
          return;
        }

        set({
          items: items.map((i) => {
            if (i !== currentItem) return i;
            return {
              ...i,
              productId: newProduct.id,
              sku: newProduct.sku,
              barcode: newProduct.barcode,
              name: newProduct.name,
              scale: newProduct.scale,
              brand: newProduct.brand,
              spec: newProduct.spec,
              originalPrice: newProduct.listPrice,
              unitPrice: i.isManualPrice ? i.unitPrice : newProduct.listPrice,
              loginStoreQuantity: newProduct.loginStoreQuantity,
              loginStoreReturnedQuantity: newProduct.loginStoreReturnedQuantity,
              totalInventory: newProduct.totalInventory,
            };
          }),
        });
      },

      importReturnItem: (order, item, returnQty, reason = '門市退換貨', restock = true) => {
        if (!canOperateCart()) return;
        const { attachedCustomer } = get();
        const items = withLineIds(get().items);

        // 綁定會員檢查：若已綁定會員，原單屬於「其他會員」（非當前會員且非散客）則不可帶入
        if (attachedCustomer && order.customerId && order.customerId !== attachedCustomer.id) {
          throw new Error(
            `原單屬於會員【${order.customerName || order.customerId}】，不可在當前會員【${attachedCustomer.name}】的結帳中辦理退貨`
          );
        }

        const maxReturnable = Math.max(0, item.quantity - (item.returnedQuantity ?? 0));
        const absQty = Math.min(Math.max(1, Math.abs(returnQty)), maxReturnable > 0 ? maxReturnable : Math.abs(returnQty));
        const existingIndex = items.findIndex(
          (i) => i.originalOrderId === order.id && (i.productId === item.productId || i.originalOrderItemId === (item as any).id)
        );

        if (existingIndex !== -1) {
          const updated = [...items];
          updated[existingIndex] = {
            ...updated[existingIndex],
            quantity: -absQty,
            originalOrderNumber: order.orderNumber,
            originalOrderCustomerId: order.customerId,
            originalOrderCustomerName: order.customerName,
            originalOrderPaymentType: mainPaymentType(order),
            originalOrderBusinessDate: orderBusinessDate(order),
            maxReturnableQty: maxReturnable,
            returnReason: reason,
            restock,
          };
          set({ items: updated });
          return;
        }

        const returnItem: CartItem = {
          lineId: newLineId(),
          productId: item.productId,
          sku: item.sku,
          name: item.name,
          scale: item.scale,
          brand: '',
          originalPrice: item.originalPrice,
          unitPrice: item.unitPrice,
          isManualPrice: item.isManualPrice,
          priceChangeReason: item.priceDiffReason,
          quantity: -absQty,
          originalOrderId: order.id,
          originalOrderNumber: order.orderNumber,
          originalOrderItemId: (item as any).id || item.productId,
          originalOrderCustomerId: order.customerId,
          originalOrderCustomerName: order.customerName,
          originalOrderPaymentType: mainPaymentType(order),
          originalOrderBusinessDate: orderBusinessDate(order),
          maxReturnableQty: maxReturnable,
          restock,
          returnReason: reason,
        };

        // 若購物車尚未綁定會員，自動帶入原單會員 (若原單為會員單)
        let nextCustomer = attachedCustomer;
        if (!attachedCustomer && order.customerId) {
          nextCustomer = {
            id: order.customerId,
            name: order.customerName || '會員',
            phone: order.customerPhone || '',
            email: null,
            vipTier: 'normal',
            vipTierName: '普通',
            totalSpent: 0,
            createdAt: order.createdAt,
            updatedAt: order.createdAt,
          };
        }

        set({ items: [...items, returnItem], attachedCustomer: nextCustomer });
      },

      addUnlinkedReturnItem: (product, qty, reason = '門市退換貨（無原單）', restock = true) => {
        if (!canOperateCart()) return;
        const items = withLineIds(get().items);
        const absQty = Math.max(1, Math.abs(Math.trunc(qty)) || 1);
        const existing = items.find(
          (i) =>
            i.productId === product.id &&
            i.quantity < 0 &&
            !i.originalOrderId &&
            !i.splitLine &&
            !i.isManualPrice &&
            i.unitPrice === product.listPrice &&
            (i.restock ?? true) === restock
        );
        if (existing) {
          set({
            items: items.map((i) =>
              i === existing ? { ...i, quantity: i.quantity - absQty, returnReason: reason || i.returnReason } : i
            ),
          });
          return;
        }
        const returnItem: CartItem = {
          lineId: newLineId(),
          productId: product.id,
          sku: product.sku,
          barcode: product.barcode,
          name: product.name,
          scale: product.scale,
          brand: product.brand,
          spec: product.spec,
          originalPrice: product.listPrice,
          unitPrice: product.listPrice,
          isManualPrice: false,
          quantity: -absQty,
          loginStoreQuantity: product.loginStoreQuantity,
          loginStoreReturnedQuantity: product.loginStoreReturnedQuantity,
          totalInventory: product.totalInventory,
          restock,
          returnReason: reason,
        };
        set({ items: [...items, returnItem] });
      },

      updateItemQuantity: (lineId, newQty) => {
        if (!canOperateCart()) return;
        set({
          items: withLineIds(get().items).map((i) => {
            if (i.lineId !== lineId) return i;
            if (newQty < 0 && i.maxReturnableQty !== undefined) {
              const clamped = Math.min(Math.abs(newQty), i.maxReturnableQty);
              return { ...i, quantity: -clamped };
            }
            return { ...i, quantity: newQty };
          }),
        });
      },

      updateItemPrice: (lineId, newPrice, reason) => {
        if (!canOperateCart()) return;
        set({
          // 有原單的退貨列依原單價格，其餘（含點數折抵列）皆可手動改價。
          items: withLineIds(get().items).map((i) => {
            if (i.lineId !== lineId || i.originalOrderId) return i;
            return {
              ...i,
              unitPrice: newPrice,
              isManualPrice: newPrice !== i.originalPrice,
              priceChangeReason: reason ?? i.priceChangeReason,
            };
          }),
        });
      },

      setItemPriceReason: (lineId, reason) => {
        if (!canOperateCart()) return;
        const trimmed = reason.trim();
        set({
          items: withLineIds(get().items).map((i) => {
            if (i.lineId !== lineId) return i;
            const next = { ...i };
            if (trimmed) next.priceChangeReason = trimmed;
            else delete next.priceChangeReason;
            return next;
          }),
        });
      },

      removeItem: (lineId) => {
        if (!canOperateCart()) return;
        set({ items: withLineIds(get().items).filter((i) => i.lineId !== lineId) });
      },

      splitItem: (lineId) => {
        if (!canOperateCart()) return null;
        const items = withLineIds(get().items);
        const source = items.find((i) => i.lineId === lineId);
        if (!source || source.quantity < 2 || source.originalOrderId) return null;
        const split: CartItem = { ...source, lineId: newLineId(), quantity: 1, splitLine: true };
        delete split.pointsDiscountApplied;
        delete split.pointsBasePrice;
        if (source.pointsDiscountApplied) {
          // 點數列分出的細項回到勾選前價格，之後可以自己改價。
          split.unitPrice = source.pointsBasePrice ?? source.originalPrice;
          split.isManualPrice = split.unitPrice !== split.originalPrice;
        }
        const next: CartItem[] = [];
        for (const i of items) {
          if (i === source) next.push({ ...i, quantity: i.quantity - 1 }, split);
          else next.push(i);
        }
        set({ items: next });
        return split.lineId ?? null;
      },

      setPointsDiscount: (lineId, applied) => {
        if (!canOperateCart()) return null;
        const items = withLineIds(get().items);
        const line = items.find((i) => i.lineId === lineId);
        if (!line) return null;
        if (!applied) {
          if (!line.pointsDiscountApplied) return null;
          const result = withoutPointsLine(items, line);
          set({ items: result.items });
          return result.targetLineId;
        }
        if (line.pointsDiscountApplied || line.quantity <= 0 || line.originalOrderId) return null;
        // 同一商品只能有一列點數列（數量可改）。
        if (items.some((i) => i.productId === line.productId && i.pointsDiscountApplied)) return null;
        const basePrice = line.unitPrice;
        const redeemed: CartItem = {
          ...line,
          quantity: 1,
          unitPrice: pointsDiscountedPrice(basePrice),
          pointsDiscountApplied: true,
          pointsBasePrice: basePrice,
          priceChangeReason: line.priceChangeReason || '點數折抵',
        };
        delete redeemed.splitLine;
        if (line.quantity <= 1) {
          set({ items: items.map((i) => (i === line ? redeemed : i)) });
          return redeemed.lineId ?? null;
        }
        // 多件時點數折抵留在原位置，其餘沒折抵的放在下一條。
        const remainder: CartItem = { ...line, lineId: newLineId(), quantity: line.quantity - 1 };
        const next: CartItem[] = [];
        for (const i of items) {
          if (i === line) next.push(redeemed, remainder);
          else next.push(i);
        }
        set({ items: next });
        return remainder.lineId ?? null;
      },

      setPreorderPickup: (lineId, pickup) => {
        if (!canOperateCart()) return;
        set({
          items: withLineIds(get().items).map((i) => {
            if (i.lineId !== lineId || i.quantity <= 0 || i.originalOrderId) return i;
            if (pickup) return { ...i, preorderPickup: true };
            const next = { ...i };
            delete next.preorderPickup;
            return next;
          }),
        });
      },

      attachCustomer: (customer) => {
        if (!canOperateCart()) return;
        // 點數折抵不綁定會員，解除會員不影響點數列。
        set({ attachedCustomer: customer });
      },

      setShippingFee: (fee) => {
        if (!canOperateCart()) return;
        set({ shippingFee: fee });
      },
      setOrderNote: (note) => {
        if (!canOperateCart()) return;
        set({ orderNote: note });
      },

      clearCart: () => {
        if (!canOperateCart()) return;
        set({ items: [], attachedCustomer: null, shippingFee: 0, orderNote: '', highlightTokens: {}, highlightLineTokens: {}, scrollTarget: null });
      },

      getSubtotal: () => safeAdd(...get().items.map((i) => i.unitPrice * i.quantity)),
      getTotalAmount: () => safeAdd(get().getSubtotal(), get().shippingFee),
      getTotalItemsCount: () => get().items.reduce((sum, i) => sum + i.quantity, 0),
      getSalesItemsCount: () => get().items.filter((i) => i.quantity > 0).reduce((sum, i) => sum + i.quantity, 0),
      getReturnItemsCount: () => get().items.filter((i) => i.quantity < 0).reduce((sum, i) => sum + Math.abs(i.quantity), 0),
    })
);


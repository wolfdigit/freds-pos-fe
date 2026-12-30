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

/**
 * 結帳購物車是否啟用自動合併／自動分裂。
 * - `false`（預設）：每次掃描／加入商品都新增一列；改數量、改價、點數折抵、預購取貨等不會自動合併或拆列。
 * - `true`：還原既有合併與分裂行為（掃描併入一般列、切 SKU 併列、點數／預購多件自動拆 1 件、取消旗標併回等）。
 *
 * 保留完整合併／分裂實作，僅以此旗標開關。正式環境請改此常數預設值；測試用 {@link setEnableCartAutoMergeSplit}。
 */
export let ENABLE_CART_AUTO_MERGE_SPLIT = false;

/** 覆寫 {@link ENABLE_CART_AUTO_MERGE_SPLIT}（測試或暫時切換用）。 */
export function setEnableCartAutoMergeSplit(enabled: boolean): void {
  ENABLE_CART_AUTO_MERGE_SPLIT = enabled;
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

/** 銷售列可以勾的兩個分裂選項：點數折抵、預購取貨。 */
export type LineFlag = 'points' | 'preorder';

function hasFlag(item: CartItem, flag: LineFlag): boolean {
  return flag === 'points' ? Boolean(item.pointsDiscountApplied) : Boolean(item.preorderPickup);
}

/** 同商品、同樣旗標組合（點數折抵 / 預購取貨各有或無）的銷售列。 */
function sameKind(a: CartItem, points: boolean, preorder: boolean): boolean {
  return Boolean(a.pointsDiscountApplied) === points && Boolean(a.preorderPickup) === preorder;
}

/**
 * 勾選 flag 之後，這一列會變成的旗標組合若同商品已經有別列是同組合，就回傳那一列（勾選會被擋下）。
 * 同商品每種旗標組合（一般、點數、預購、點數＋預購）各只能有一列。
 * 自動合併／分裂關閉時不做衝突檢查，同商品各列可各自勾選點數折抵／預購取貨。
 */
export function findConflictingFlagLine(items: CartItem[], line: CartItem, flag: LineFlag): CartItem | undefined {
  if (!ENABLE_CART_AUTO_MERGE_SPLIT) return undefined;
  if (hasFlag(line, flag)) return undefined;
  const points = flag === 'points' ? true : Boolean(line.pointsDiscountApplied);
  const preorder = flag === 'preorder' ? true : Boolean(line.preorderPickup);
  return items.find(
    (i) =>
      i !== line &&
      i.lineId !== line.lineId &&
      i.productId === line.productId &&
      i.quantity > 0 &&
      !i.originalOrderId &&
      sameKind(i, points, preorder)
  );
}

/** 取消其中一個旗標：同組合、同價的一般列就併回去；否則把這一列還原（點數列還原成勾選前價格）。回傳受影響列的 lineId。 */
function withoutFlagLine(
  items: CartItem[],
  line: CartItem,
  flag: LineFlag
): { items: CartItem[]; targetLineId: string | null } {
  const points = flag === 'points' ? false : Boolean(line.pointsDiscountApplied);
  const preorder = flag === 'preorder' ? false : Boolean(line.preorderPickup);
  const restored: CartItem = { ...line };
  if (flag === 'points') {
    restored.unitPrice = line.pointsBasePrice ?? line.originalPrice;
    delete restored.pointsDiscountApplied;
    delete restored.pointsBasePrice;
    if (restored.priceChangeReason === '點數折抵' && !restored.isManualPrice) {
      delete restored.priceChangeReason;
    }
  } else {
    delete restored.preorderPickup;
  }
  // 關閉自動合併時：只還原這一列，不併回同組合兄弟列、也不標成細項。
  if (!ENABLE_CART_AUTO_MERGE_SPLIT) {
    delete restored.splitLine;
    return {
      items: items.map((i) => (i === line ? restored : i)),
      targetLineId: restored.lineId ?? null,
    };
  }
  const isSibling = (i: CartItem) =>
    i !== line &&
    i.productId === line.productId &&
    i.quantity > 0 &&
    !i.originalOrderId &&
    !i.splitLine &&
    sameKind(i, points, preorder);
  const target = items.find((i) => isSibling(i) && i.unitPrice === restored.unitPrice);
  if (target) {
    return {
      items: items
        .filter((i) => i !== line)
        .map((i) => (i === target ? { ...i, quantity: i.quantity + line.quantity } : i)),
      targetLineId: target.lineId ?? null,
    };
  }
  // 同組合已經有別列（價格不同）時，還原的這一列當作細項，避免掃描時併錯列。
  if (items.some(isSibling)) {
    restored.splitLine = true;
  } else {
    delete restored.splitLine;
  }
  return {
    items: items.map((i) => (i === line ? restored : i)),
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
  /** 依 lineId 短暫高亮某一列（例如點擊「已有點數折抵項」時標示點數列）。 */
  highlightLineTokens: Record<string, number>;
  highlightLine: (lineId: string) => void;
  clearHighlightedLine: (lineId: string, token?: number) => void;
  /**
   * 最近一次新增或合併入待結清單的事件，供清單自動捲動。
   * 有 `lineId` 時精準捲到該列；否則退回以 `productId` 對應合併目標列（相容舊行為）。
   */
  scrollTarget: { productId: string; lineId?: string; seq: number } | null;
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
  /** 勾選預購取貨會分出 1 件成為預購列（同點數折抵）；回傳該標示的列 lineId。 */
  setPreorderPickup: (lineId: string, pickup: boolean) => string | null;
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
        // 自動合併開啟時：同商品一般銷售／退貨列併數量；關閉時每次都新增一列。
        if (ENABLE_CART_AUTO_MERGE_SPLIT) {
          const existing = items.find(
            (i) =>
              i.productId === product.id &&
              !i.originalOrderId &&
              !i.pointsDiscountApplied &&
              !i.preorderPickup &&
              !i.splitLine &&
              (isTargetReturn ? i.quantity < 0 : i.quantity > 0)
          );
          if (existing) {
            const nextToken = ++highlightSeq;
            const nextScroll = ++scrollSeq;
            set((state) => ({
              items: items.map((i) => (i === existing ? { ...i, quantity: i.quantity + qty } : i)),
              highlightTokens: { ...state.highlightTokens, [existing.productId]: nextToken },
              scrollTarget: isTargetReturn
                ? state.scrollTarget
                : { productId: existing.productId, lineId: existing.lineId, seq: nextScroll },
            }));
            return;
          }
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
          scrollTarget: isTargetReturn
            ? state.scrollTarget
            : { productId: product.id, lineId: newItem.lineId, seq: nextScroll },
        }));
      },

      switchItemSku: (lineId, newProduct) => {
        if (!canOperateCart()) return;
        const items = withLineIds(get().items);
        const currentItem = items.find(
          (i) => i.lineId === lineId && i.quantity > 0 && !i.originalOrderId && !i.pointsDiscountApplied
        );
        if (!currentItem) return;

        // 自動合併開啟時：已有相同貨號待結品項則併數量（細項不合併）
        if (ENABLE_CART_AUTO_MERGE_SPLIT) {
          const existingTarget = !currentItem.splitLine
            ? items.find(
                (i) =>
                  i.productId === newProduct.id &&
                  i !== currentItem &&
                  i.quantity > 0 &&
                  !i.originalOrderId &&
                  !i.splitLine &&
                  sameKind(i, false, Boolean(currentItem.preorderPickup))
              )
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
                scrollTarget: {
                  productId: existingTarget.productId,
                  lineId: existingTarget.lineId,
                  seq: nextScroll,
                },
              };
            });
            return;
          }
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
        const orderItemId = item.id;
        const existingIndex = items.findIndex((i) => {
          if (i.originalOrderId !== order.id) return false;
          if (orderItemId) {
            return i.originalOrderItemId === orderItemId;
          }
          return i.productId === item.productId;
        });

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
          originalOrderItemId: item.id || item.productId,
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
        // 自動合併開啟時：同價、同入庫設定的無原單退貨列併數量
        if (ENABLE_CART_AUTO_MERGE_SPLIT) {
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
        return toggleLineFlag(lineId, 'points', applied);
      },

      setPreorderPickup: (lineId, pickup) => {
        if (!canOperateCart()) return null;
        return toggleLineFlag(lineId, 'preorder', pickup);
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

/**
 * 勾選或取消「點數折抵」「預購取貨」。
 * 勾選：這一列分出 1 件帶上旗標（只有 1 件時整列轉換），其餘留在下一條；旗標可以疊在同一列上。
 * 取消：同組合同價的列併回去，否則還原這一列。回傳該標示的列 lineId。
 */
function toggleLineFlag(lineId: string, flag: LineFlag, apply: boolean): string | null {
  const items = withLineIds(useCartStore.getState().items);
  const line = items.find((i) => i.lineId === lineId);
  if (!line) return null;
  if (!apply) {
    if (!hasFlag(line, flag)) return null;
    const result = withoutFlagLine(items, line, flag);
    useCartStore.setState({ items: result.items });
    return result.targetLineId;
  }
  if (hasFlag(line, flag) || line.quantity <= 0 || line.originalOrderId) return null;
  // 同商品每種旗標組合只能有一列（數量可改）。
  if (findConflictingFlagLine(items, line, flag)) return null;
  const flagged: CartItem = { ...line, quantity: 1 };
  delete flagged.splitLine;
  if (flag === 'points') {
    const basePrice = line.unitPrice;
    flagged.unitPrice = pointsDiscountedPrice(basePrice);
    flagged.pointsDiscountApplied = true;
    flagged.pointsBasePrice = basePrice;
    flagged.priceChangeReason = line.priceChangeReason || '點數折抵';
  } else {
    flagged.preorderPickup = true;
  }
  // 關閉自動分裂時：整列套用旗標（數量不變），不拆出餘額列。
  if (!ENABLE_CART_AUTO_MERGE_SPLIT || line.quantity <= 1) {
    const whole = { ...flagged, quantity: line.quantity };
    useCartStore.setState({ items: items.map((i) => (i === line ? whole : i)) });
    return whole.lineId ?? null;
  }
  // 多件時帶旗標的 1 件留在原位置，其餘沒勾的放在下一條。
  const remainder: CartItem = { ...line, lineId: newLineId(), quantity: line.quantity - 1 };
  const next: CartItem[] = [];
  for (const i of items) {
    if (i === line) next.push(flagged, remainder);
    else next.push(i);
  }
  useCartStore.setState({ items: next });
  return remainder.lineId ?? null;
}

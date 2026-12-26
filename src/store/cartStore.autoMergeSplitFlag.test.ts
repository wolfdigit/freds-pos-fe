import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setBoundCartUserId } from '@/auth/cartOwner';
import type { Product } from '@/types/product';
import {
  ENABLE_CART_AUTO_MERGE_SPLIT,
  findConflictingFlagLine,
  setEnableCartAutoMergeSplit,
  useCartStore,
  type CartItem,
} from './cartStore';

function product(id: string, listPrice = 500): Product {
  return {
    id,
    sku: `SKU-${id}`,
    normalizedSku: `SKU${id}`,
    barcode: id,
    brand: 'B',
    name: `模型-${id}`,
    listPrice,
    inventories: [],
    totalInventory: 5,
    loginStoreQuantity: 5,
    loginStoreReturnedQuantity: 0,
  };
}

const cart = () => useCartStore.getState();
const lines = (productId: string): CartItem[] => cart().items.filter((i) => i.productId === productId);
const idOf = (item?: CartItem) => item?.lineId ?? '';

describe('ENABLE_CART_AUTO_MERGE_SPLIT default (off)', () => {
  beforeEach(() => {
    setEnableCartAutoMergeSplit(false);
    setBoundCartUserId('user-1');
    useCartStore.setState({
      items: [],
      attachedCustomer: null,
      shippingFee: 0,
      orderNote: '',
      highlightTokens: {},
      highlightLineTokens: {},
      scrollTarget: null,
    });
  });

  afterEach(() => {
    setEnableCartAutoMergeSplit(false);
  });

  it('defaults to false', () => {
    expect(ENABLE_CART_AUTO_MERGE_SPLIT).toBe(false);
  });

  it('creates a new cart row every time the same barcode/product is added', () => {
    const p = product('a');
    cart().addItem(p);
    cart().addItem(p);
    cart().addItem(p, 1);
    expect(lines('a')).toHaveLength(3);
    expect(lines('a').every((i) => i.quantity === 1)).toBe(true);
    expect(new Set(lines('a').map((i) => i.lineId)).size).toBe(3);
    expect(cart().getSubtotal()).toBe(1500);
    expect(Object.keys(cart().highlightTokens)).toHaveLength(0);
  });

  it('does not auto-split when toggling points on a multi-qty line', () => {
    cart().addItem(product('a'), 3);
    const lineId = idOf(cart().items[0]);
    cart().setPointsDiscount(lineId, true);
    expect(cart().items).toHaveLength(1);
    expect(cart().items[0]).toMatchObject({
      lineId,
      quantity: 3,
      unitPrice: 140,
      pointsDiscountApplied: true,
      pointsBasePrice: 500,
    });
  });

  it('does not auto-split when toggling preorder on a multi-qty line', () => {
    cart().addItem(product('a'), 3);
    const lineId = idOf(cart().items[0]);
    cart().setPreorderPickup(lineId, true);
    expect(cart().items).toHaveLength(1);
    expect(cart().items[0]).toMatchObject({
      lineId,
      quantity: 3,
      preorderPickup: true,
      unitPrice: 500,
    });
  });

  it('does not merge back when unchecking points, and editing qty/price does not merge rows', () => {
    const p = product('a');
    cart().addItem(p);
    cart().addItem(p);
    expect(lines('a')).toHaveLength(2);

    const [first, second] = lines('a');
    cart().setPointsDiscount(idOf(first), true);
    cart().setPointsDiscount(idOf(first), false);
    expect(lines('a')).toHaveLength(2);
    expect(lines('a')[0]).toMatchObject({ unitPrice: 500, quantity: 1 });
    expect(lines('a')[0].pointsDiscountApplied).toBeUndefined();
    expect(lines('a')[0].splitLine).toBeUndefined();

    cart().updateItemQuantity(idOf(first), 2);
    cart().updateItemPrice(idOf(second), 480, '現場改價');
    expect(lines('a')).toHaveLength(2);
    expect(lines('a')[0]).toMatchObject({ quantity: 2, unitPrice: 500 });
    expect(lines('a')[1]).toMatchObject({ quantity: 1, unitPrice: 480 });
    expect(cart().getSubtotal()).toBe(1000 + 480);
  });

  it('does not merge when switching SKU onto a product that already has a plain row', () => {
    const a = product('a', 500);
    const b = product('b', 600);
    cart().addItem(a);
    cart().addItem(b);
    const bLineId = idOf(lines('b')[0]);
    cart().switchItemSku(bLineId, a);
    expect(cart().items).toHaveLength(2);
    expect(cart().items.every((i) => i.productId === 'a')).toBe(true);
    expect(cart().items.map((i) => i.quantity)).toEqual([1, 1]);
  });

  it('adds separate unlinked return rows instead of merging', () => {
    const p = product('a');
    cart().addUnlinkedReturnItem(p, 1, '舊單', true);
    cart().addUnlinkedReturnItem(p, 2, '舊單2', true);
    expect(cart().items).toHaveLength(2);
    expect(cart().items.map((i) => i.quantity)).toEqual([-1, -2]);
    expect(cart().getSubtotal()).toBe(-1500);
  });

  it('still allows manual splitItem when the flag is off', () => {
    cart().addItem(product('a'), 3);
    const newId = cart().splitItem(idOf(cart().items[0]));
    expect(newId).toBeTruthy();
    expect(cart().items).toHaveLength(2);
    expect(cart().items[0]).toMatchObject({ quantity: 2 });
    expect(cart().items[1]).toMatchObject({ quantity: 1, splitLine: true, lineId: newId });
  });

  it('lets each duplicate product row toggle points and preorder independently', () => {
    const p = product('a');
    cart().addItem(p);
    cart().addItem(p);
    const [first, second] = lines('a');
    expect(findConflictingFlagLine(cart().items, first, 'points')).toBeUndefined();
    expect(findConflictingFlagLine(cart().items, second, 'points')).toBeUndefined();
    expect(findConflictingFlagLine(cart().items, first, 'preorder')).toBeUndefined();
    expect(findConflictingFlagLine(cart().items, second, 'preorder')).toBeUndefined();

    expect(cart().setPointsDiscount(idOf(first), true)).toBe(idOf(first));
    expect(cart().setPointsDiscount(idOf(second), true)).toBe(idOf(second));
    expect(lines('a').every((i) => i.pointsDiscountApplied)).toBe(true);
    expect(lines('a').map((i) => i.unitPrice)).toEqual([140, 140]);

    cart().setPointsDiscount(idOf(first), false);
    cart().setPointsDiscount(idOf(second), false);
    expect(cart().setPreorderPickup(idOf(first), true)).toBe(idOf(first));
    expect(cart().setPreorderPickup(idOf(second), true)).toBe(idOf(second));
    expect(lines('a').every((i) => i.preorderPickup)).toBe(true);
  });

  it('sets scrollTarget.lineId to the newly appended row', () => {
    const p = product('a');
    cart().addItem(p);
    const firstId = idOf(lines('a')[0]);
    expect(cart().scrollTarget).toMatchObject({ productId: 'a', lineId: firstId });

    cart().addItem(p);
    const secondId = idOf(lines('a')[1]);
    expect(secondId).not.toBe(firstId);
    expect(cart().scrollTarget).toMatchObject({ productId: 'a', lineId: secondId });
    expect(cart().scrollTarget?.lineId).not.toBe(firstId);
  });
});

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setBoundCartUserId } from '@/auth/cartOwner';
import type { Customer } from '@/types/customer';
import type { Product } from '@/types/product';
import {
  pointsDiscountedPrice,
  setEnableCartAutoMergeSplit,
  useCartStore,
  type CartItem,
} from './cartStore';

const member: Customer = {
  id: 'cust-1',
  name: '王小明',
  phone: '0900000000',
  email: null,
  vipTier: 'normal',
  vipTierName: '普通',
  totalSpent: 0,
  createdAt: '2026-11-01T00:00:00Z',
  updatedAt: '2026-11-01T00:00:00Z',
};

function product(id: string, listPrice: number): Product {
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
const pointsLine = (productId: string) => lines(productId).find((i) => i.pointsDiscountApplied);
const plainLine = (productId: string) => lines(productId).find((i) => !i.pointsDiscountApplied);

const idOf = (item?: CartItem) => item?.lineId ?? '';

describe('cart points discount (點數折抵 $360)', () => {
  beforeEach(() => {
    setEnableCartAutoMergeSplit(true);
    setBoundCartUserId('user-1');
    useCartStore.setState({ items: [], attachedCustomer: member, shippingFee: 0, orderNote: '', highlightTokens: {} });
  });

  afterEach(() => {
    setEnableCartAutoMergeSplit(false);
  });

  it('takes 360 off the unit price and floors it at 0', () => {
    expect(pointsDiscountedPrice(500)).toBe(140);
    expect(pointsDiscountedPrice(360)).toBe(0);
    expect(pointsDiscountedPrice(200)).toBe(0);

    cart().addItem(product('a', 500));
    cart().addItem(product('b', 200));
    cart().setPointsDiscount(idOf(plainLine('a')), true);
    cart().setPointsDiscount(idOf(plainLine('b')), true);
    expect(pointsLine('a')).toMatchObject({ unitPrice: 140, quantity: 1, pointsBasePrice: 500 });
    expect(pointsLine('b')).toMatchObject({ unitPrice: 0, quantity: 1, pointsBasePrice: 200 });
    expect(cart().getSubtotal()).toBe(140);
  });

  it('restores the price when unchecked', () => {
    cart().addItem(product('a', 500));
    cart().setPointsDiscount(idOf(plainLine('a')), true);
    cart().setPointsDiscount(idOf(pointsLine('a')), false);
    expect(lines('a')).toEqual([expect.objectContaining({ unitPrice: 500, quantity: 1 })]);
    expect(lines('a')[0].pointsDiscountApplied).toBeUndefined();
  });

  it('uses the current manual price as the base', () => {
    cart().addItem(product('a', 500));
    cart().updateItemPrice(idOf(plainLine('a')), 450, '現場改價');
    cart().setPointsDiscount(idOf(plainLine('a')), true);
    expect(pointsLine('a')).toMatchObject({ unitPrice: 90, isManualPrice: true, pointsBasePrice: 450 });
    cart().setPointsDiscount(idOf(pointsLine('a')), false);
    expect(lines('a')[0]).toMatchObject({ unitPrice: 450, isManualPrice: true });
  });

  it('splits one unit off, then the points line quantity can be changed', () => {
    cart().addItem(product('a', 500), 3);
    cart().setPointsDiscount(idOf(plainLine('a')), true);
    expect(plainLine('a')).toMatchObject({ quantity: 2, unitPrice: 500 });
    expect(pointsLine('a')).toMatchObject({ quantity: 1, unitPrice: 140 });

    cart().updateItemQuantity(idOf(pointsLine('a')), 2);
    expect(pointsLine('a')?.quantity).toBe(2);
    expect(cart().getSubtotal()).toBe(1000 + 280);

    // 再掃同商品進一般列。
    cart().addItem(product('a', 500));
    expect(plainLine('a')?.quantity).toBe(3);

    // 一般列改價不會動到折抵列。
    cart().updateItemPrice(idOf(plainLine('a')), 480, '現場改價');
    expect(pointsLine('a')?.unitPrice).toBe(140);

    // 取消勾選：價格跟一般列不同，原位置還原成獨立細項，一般列在下一條。
    cart().setPointsDiscount(idOf(pointsLine('a')), false);
    expect(lines('a')).toEqual([
      expect.objectContaining({ quantity: 2, unitPrice: 500, splitLine: true }),
      expect.objectContaining({ quantity: 3, unitPrice: 480 }),
    ]);
  });

  it('merges back into the plain line when the price matches', () => {
    cart().addItem(product('a', 500), 3);
    cart().setPointsDiscount(idOf(plainLine('a')), true);
    cart().updateItemQuantity(idOf(pointsLine('a')), 2);
    cart().setPointsDiscount(idOf(pointsLine('a')), false);
    expect(lines('a')).toEqual([expect.objectContaining({ quantity: 4, unitPrice: 500 })]);
  });

  it('allows only one points line per product', () => {
    cart().addItem(product('a', 500), 2);
    cart().setPointsDiscount(idOf(plainLine('a')), true);
    cart().setPointsDiscount(idOf(plainLine('a')), true);
    expect(lines('a').filter((i) => i.pointsDiscountApplied)).toHaveLength(1);
    expect(plainLine('a')?.quantity).toBe(1);
  });

  it('removes only the line that was asked for', () => {
    cart().addItem(product('a', 500), 2);
    cart().setPointsDiscount(idOf(plainLine('a')), true);
    cart().removeItem(idOf(pointsLine('a')));
    expect(lines('a')).toEqual([expect.objectContaining({ quantity: 1, unitPrice: 500 })]);
  });

  it('works without a member, and detaching the member keeps points lines', () => {
    useCartStore.setState({ attachedCustomer: null });
    cart().addItem(product('a', 500));
    cart().setPointsDiscount(idOf(plainLine('a')), true);
    expect(pointsLine('a')).toMatchObject({ unitPrice: 140 });

    cart().attachCustomer(member);
    cart().attachCustomer(null);
    expect(pointsLine('a')).toMatchObject({ unitPrice: 140 });
  });
});

describe('cart split line (分出細項改價)', () => {
  beforeEach(() => {
    setEnableCartAutoMergeSplit(true);
    setBoundCartUserId('user-1');
    useCartStore.setState({ items: [], attachedCustomer: null, shippingFee: 0, orderNote: '', highlightTokens: {} });
  });

  afterEach(() => {
    setEnableCartAutoMergeSplit(false);
  });

  it('splits one unit into its own line that can be repriced, with a reason', () => {
    cart().addItem(product('a', 500), 3);
    const newId = cart().splitItem(idOf(plainLine('a')));
    expect(newId).toBeTruthy();
    expect(plainLine('a')).toMatchObject({ quantity: 2 });
    const split = () => cart().items.find((i) => i.lineId === newId);
    expect(split()).toMatchObject({ quantity: 1, splitLine: true, unitPrice: 500 });

    cart().updateItemPrice(newId!, 420);
    cart().setItemPriceReason(newId!, '盒損');
    cart().updateItemQuantity(newId!, 2);
    expect(split()).toMatchObject({ unitPrice: 420, isManualPrice: true, priceChangeReason: '盒損', quantity: 2 });
    expect(plainLine('a')?.unitPrice).toBe(500);

    // 掃描同商品只會併到一般列。
    cart().addItem(product('a', 500));
    expect(cart().items.find((i) => !i.splitLine)?.quantity).toBe(3);
    expect(split()?.quantity).toBe(2);
  });

  it('does not split a single unit', () => {
    cart().addItem(product('a', 500));
    expect(cart().splitItem(idOf(plainLine('a')))).toBeNull();
    expect(lines('a')).toHaveLength(1);
  });
});

describe('cart unlinked return (無原單退貨)', () => {
  beforeEach(() => {
    setEnableCartAutoMergeSplit(true);
    setBoundCartUserId('user-1');
    useCartStore.setState({ items: [], attachedCustomer: null, shippingFee: 0, orderNote: '', highlightTokens: {} });
  });

  afterEach(() => {
    setEnableCartAutoMergeSplit(false);
  });

  it('adds a return line without an original order and allows repricing', () => {
    cart().addUnlinkedReturnItem(product('a', 500), 2, '舊單', false);
    const line = cart().items[0];
    expect(line).toMatchObject({ quantity: -2, unitPrice: 500, restock: false, returnReason: '舊單' });
    expect(line.originalOrderId).toBeUndefined();
    cart().updateItemPrice(idOf(line), 450);
    expect(cart().items[0]).toMatchObject({ unitPrice: 450, isManualPrice: true });
    expect(cart().getSubtotal()).toBe(-900);
  });

  it('merges same-price unlinked returns when auto-merge is on', () => {
    cart().addUnlinkedReturnItem(product('a', 500), 1, '舊單', true);
    cart().addUnlinkedReturnItem(product('a', 500), 2, '舊單2', true);
    expect(cart().items).toHaveLength(1);
    expect(cart().items[0]).toMatchObject({ quantity: -3, returnReason: '舊單2' });
  });
});

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setBoundCartUserId } from '@/auth/cartOwner';
import type { Customer } from '@/types/customer';
import type { Product } from '@/types/product';
import {
  findConflictingFlagLine,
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

const product: Product = {
  id: 'p',
  sku: 'SKU-P',
  normalizedSku: 'SKUP',
  barcode: 'p',
  brand: 'B',
  name: '模型',
  listPrice: 500,
  inventories: [],
  totalInventory: 5,
  loginStoreQuantity: 5,
  loginStoreReturnedQuantity: 0,
};

const cart = () => useCartStore.getState();

const lines = (): CartItem[] => cart().items;
const idOf = (item?: CartItem) => item?.lineId ?? '';
const kind = (item: CartItem) => `${item.pointsDiscountApplied ? 'P' : ''}${item.preorderPickup ? 'R' : ''}` || 'plain';

describe('cart 預購取貨（分裂成兩條細項）', () => {
  beforeEach(() => {
    setEnableCartAutoMergeSplit(true);
    setBoundCartUserId('user-1');
    useCartStore.setState({ items: [], attachedCustomer: member, shippingFee: 0, orderNote: '', highlightTokens: {} });
  });

  afterEach(() => {
    setEnableCartAutoMergeSplit(false);
  });

  it('splits 1 unit into a preorder line and leaves the rest on the plain line', () => {
    cart().addItem(product, 3);
    const remainderId = cart().setPreorderPickup(idOf(lines()[0]), true);
    expect(lines().map((i) => [kind(i), i.quantity])).toEqual([
      ['R', 1],
      ['plain', 2],
    ]);
    expect(remainderId).toBe(lines()[1].lineId);
    expect(lines()[0].unitPrice).toBe(500);
  });

  it('converts the whole line when only 1 unit is in the cart', () => {
    cart().addItem(product, 1);
    cart().setPreorderPickup(idOf(lines()[0]), true);
    expect(lines().map((i) => [kind(i), i.quantity])).toEqual([['R', 1]]);
  });

  it('lets the preorder line quantity be edited and scanning does not merge into it', () => {
    cart().addItem(product, 3);
    cart().setPreorderPickup(idOf(lines()[0]), true);
    cart().updateItemQuantity(idOf(lines()[0]), 2);
    cart().addItem(product, 1);
    expect(lines().map((i) => [kind(i), i.quantity])).toEqual([
      ['R', 2],
      ['plain', 3],
    ]);
  });

  it('only allows one preorder line per product', () => {
    cart().addItem(product, 3);
    cart().setPreorderPickup(idOf(lines()[0]), true);
    const plain = lines()[1];
    expect(findConflictingFlagLine(cart().items, plain, 'preorder')?.preorderPickup).toBe(true);
    expect(cart().setPreorderPickup(idOf(plain), true)).toBeNull();
    expect(lines().map((i) => [kind(i), i.quantity])).toEqual([
      ['R', 1],
      ['plain', 2],
    ]);
  });

  it('merges back into the plain line when unchecked', () => {
    cart().addItem(product, 3);
    cart().setPreorderPickup(idOf(lines()[0]), true);
    cart().updateItemQuantity(idOf(lines()[0]), 2);
    const targetId = cart().setPreorderPickup(idOf(lines()[0]), false);
    expect(lines().map((i) => [kind(i), i.quantity])).toEqual([['plain', 4]]);
    expect(targetId).toBe(lines()[0].lineId);
  });

  it('restores the line in place when unchecked and no same-price plain line exists', () => {
    cart().addItem(product, 1);
    cart().setPreorderPickup(idOf(lines()[0]), true);
    cart().setPreorderPickup(idOf(lines()[0]), false);
    expect(lines().map((i) => [kind(i), i.quantity])).toEqual([['plain', 1]]);
    expect(lines()[0].splitLine).toBeUndefined();
  });

  it('does not touch return lines', () => {
    cart().addItem(product, -1);
    expect(cart().setPreorderPickup(idOf(lines()[0]), true)).toBeNull();
    expect(lines()[0].preorderPickup).toBeUndefined();
  });

  describe('combined with 點數折抵 on one line', () => {
    it('checking preorder on a points line splits off a points+preorder line', () => {
      cart().addItem(product, 3);
      cart().setPointsDiscount(idOf(lines()[0]), true); // P(1) + plain(2)
      cart().updateItemQuantity(idOf(lines()[0]), 2); // P(2) + plain(2)
      cart().setPreorderPickup(idOf(lines()[0]), true);
      expect(lines().map((i) => [kind(i), i.quantity, i.unitPrice])).toEqual([
        ['PR', 1, 140],
        ['P', 1, 140],
        ['plain', 2, 500],
      ]);
      expect(lines()[0].pointsBasePrice).toBe(500);
    });

    it('checking points on a preorder line splits off a points+preorder line', () => {
      cart().addItem(product, 3);
      cart().setPreorderPickup(idOf(lines()[0]), true);
      cart().updateItemQuantity(idOf(lines()[0]), 2); // R(2) + plain(2)
      cart().setPointsDiscount(idOf(lines()[0]), true);
      expect(lines().map((i) => [kind(i), i.quantity, i.unitPrice])).toEqual([
        ['PR', 1, 140],
        ['R', 1, 500],
        ['plain', 2, 500],
      ]);
    });

    it('a product can have at most one line per flag combination', () => {
      cart().addItem(product, 4);
      cart().setPointsDiscount(idOf(lines()[0]), true);
      cart().setPreorderPickup(idOf(lines().find((i) => kind(i) === 'plain')), true);
      cart().setPreorderPickup(idOf(lines().find((i) => kind(i) === 'P')), true);
      // P(1)->PR(1), plain(2)->R(1)+plain(1)
      expect(lines().map(kind).sort()).toEqual(['PR', 'R', 'plain']);
      const plain = lines().find((i) => kind(i) === 'plain')!;
      const r = lines().find((i) => kind(i) === 'R')!;
      // 預購列再勾點數會變成已存在的「點數＋預購」列，被擋下。
      expect(findConflictingFlagLine(cart().items, r, 'points')).toBeDefined();
      expect(cart().setPointsDiscount(idOf(r), true)).toBeNull();
      // 一般列勾點數會變成點數列：目前沒有點數單獨列，所以可以。
      expect(findConflictingFlagLine(cart().items, plain, 'points')).toBeUndefined();
      expect(cart().setPointsDiscount(idOf(plain), true)).not.toBeNull();
      expect(lines().map(kind).sort()).toEqual(['P', 'PR', 'R', 'plain']);
    });

    it('unchecking preorder on a points+preorder line merges into the points line at the same price', () => {
      cart().addItem(product, 3);
      cart().setPointsDiscount(idOf(lines()[0]), true);
      cart().updateItemQuantity(idOf(lines()[0]), 2);
      cart().setPreorderPickup(idOf(lines()[0]), true); // PR(1) P(1) plain(2)
      cart().setPreorderPickup(idOf(lines()[0]), false);
      expect(lines().map((i) => [kind(i), i.quantity, i.unitPrice])).toEqual([
        ['P', 2, 140],
        ['plain', 2, 500],
      ]);
    });

    it('unchecking points on a points+preorder line restores the price and merges into the preorder line', () => {
      cart().addItem(product, 3);
      cart().setPreorderPickup(idOf(lines()[0]), true);
      cart().updateItemQuantity(idOf(lines()[0]), 2);
      cart().setPointsDiscount(idOf(lines()[0]), true); // PR(1) R(1) plain(2)
      cart().setPointsDiscount(idOf(lines()[0]), false);
      expect(lines().map((i) => [kind(i), i.quantity, i.unitPrice])).toEqual([
        ['R', 2, 500],
        ['plain', 2, 500],
      ]);
    });

    it('unchecking points on a lone points+preorder line keeps the preorder flag and the 500 price', () => {
      cart().addItem(product, 1);
      cart().setPointsDiscount(idOf(lines()[0]), true);
      cart().setPreorderPickup(idOf(lines()[0]), true);
      expect(lines().map((i) => [kind(i), i.quantity, i.unitPrice])).toEqual([['PR', 1, 140]]);
      cart().setPointsDiscount(idOf(lines()[0]), false);
      expect(lines().map((i) => [kind(i), i.quantity, i.unitPrice])).toEqual([['R', 1, 500]]);
      expect(lines()[0].pointsBasePrice).toBeUndefined();
    });
  });
});

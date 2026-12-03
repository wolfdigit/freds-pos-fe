import { describe, expect, it } from 'vitest';
import { orderAmountBreakdown } from './orderBreakdown';

describe('orderAmountBreakdown', () => {
  it('separates points discount from manual adjustment and sums back to the charged subtotal', () => {
    const lines = [
      { originalPrice: 500, unitPrice: 500, quantity: 2 },
      { originalPrice: 500, unitPrice: 450, quantity: 1 },
      { originalPrice: 400, unitPrice: 0, quantity: 1, pointsDiscountApplied: true },
    ];
    const result = orderAmountBreakdown(lines);
    expect(result).toEqual({ originalTotal: 1900, priceAdjustment: -90, pointsDiscount: 360, finalTotal: 1450 });
    expect(result.originalTotal + result.priceAdjustment - result.pointsDiscount).toBe(result.finalTotal);
  });

  it('counts the real gap, not 360, when the price floors at 0', () => {
    expect(orderAmountBreakdown([{ originalPrice: 80, unitPrice: 0, quantity: 1, pointsDiscountApplied: true }])).toEqual({
      originalTotal: 80,
      priceAdjustment: 0,
      pointsDiscount: 80,
      finalTotal: 0,
    });
  });

  it('makes 點數折抵 negative on a return of a points line', () => {
    const result = orderAmountBreakdown([{ originalPrice: 500, unitPrice: 140, quantity: -1, pointsDiscountApplied: true }]);
    expect(result).toEqual({ originalTotal: -500, priceAdjustment: 0, pointsDiscount: -360, finalTotal: -140 });
  });

  it('treats lines without an original price as unadjusted', () => {
    expect(orderAmountBreakdown([{ originalPrice: undefined, unitPrice: 280, quantity: 1 }])).toEqual({
      originalTotal: 280,
      priceAdjustment: 0,
      pointsDiscount: 0,
      finalTotal: 280,
    });
  });

  it('signs a markdown negative and a markup positive without involving points', () => {
    const lines = [
      { originalPrice: 350, unitPrice: 280, quantity: 1 },
      { originalPrice: 350, unitPrice: 400, quantity: 1 },
    ];
    const result = orderAmountBreakdown(lines);
    expect(result).toEqual({ originalTotal: 700, priceAdjustment: -20, pointsDiscount: 0, finalTotal: 680 });
    expect(result.originalTotal + result.priceAdjustment - result.pointsDiscount).toBe(result.finalTotal);
  });
});

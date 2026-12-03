import { POINTS_DISCOUNT_AMOUNT } from '@/types/checkout';
import { safeAdd } from './currency';

interface BreakdownLine {
  originalPrice?: number | null;
  unitPrice: number;
  quantity: number;
  pointsDiscountApplied?: boolean;
}

export interface OrderAmountBreakdown {
  /** 商品原價 = Σ 原價 × 數量（退貨列為負）。 */
  originalTotal: number;
  /**
   * 價格調整（手動改價）= 成交單價與基準價的差額 × 數量。
   * 一般列基準價為原價；點數折抵列基準價為 max(0, 原價 − 360)，不含點數折抵本身，
   * 但折抵後（或折抵前）若有手動改價則獨立計入。減價為負、加價為正。
   */
  priceAdjustment: number;
  /** 點數折抵 = 有點數旗標的列 Σ min(原價, 360) × 數量（扣到 0 為止）。退貨為負。 */
  pointsDiscount: number;
  /** 成交小計 = Σ 成交單價 × 數量 = originalTotal − pointsDiscount + priceAdjustment。 */
  finalTotal: number;
}

function lineSplit(line: BreakdownLine): { pointsDiscount: number; priceAdjustment: number } {
  // 沒有原價的列視為沒調整，不補造原價。
  if (typeof line.originalPrice !== 'number' || !Number.isFinite(line.originalPrice)) {
    return { pointsDiscount: 0, priceAdjustment: 0 };
  }
  if (!line.pointsDiscountApplied) {
    return { pointsDiscount: 0, priceAdjustment: (line.unitPrice - line.originalPrice) * line.quantity };
  }
  const expectedAfterPoints = Math.max(0, line.originalPrice - POINTS_DISCOUNT_AMOUNT);
  const pointsPerUnit = line.originalPrice - expectedAfterPoints;
  return {
    pointsDiscount: pointsPerUnit * line.quantity,
    priceAdjustment: (line.unitPrice - expectedAfterPoints) * line.quantity,
  };
}

/**
 * 訂單金額拆解：商品原價 − 點數折抵 + 價格調整 = 成交小計（itemsSubtotal）。
 * 點數折抵最多扣到 0（min(原價, 360)），若另有手動改價則分開計入價格調整。
 */
export function orderAmountBreakdown(lines: readonly BreakdownLine[]): OrderAmountBreakdown {
  const charged = safeAdd(...lines.map((line) => line.unitPrice * line.quantity));
  const parts = lines.map(lineSplit);
  const pointsDiscount = safeAdd(...parts.map((p) => p.pointsDiscount)) || 0;
  const priceAdjustment = safeAdd(...parts.map((p) => p.priceAdjustment)) || 0;
  return {
    originalTotal: safeAdd(charged, -priceAdjustment, pointsDiscount),
    priceAdjustment,
    pointsDiscount,
    finalTotal: charged,
  };
}

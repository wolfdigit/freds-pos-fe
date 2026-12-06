import type { CheckoutOrder } from '@/types/checkout';
import { taipeiDate } from './date';

/** 訂單的歸屬營業日；舊資料沒有 businessDate 時用 createdAt 的台北日期。 */
export function orderBusinessDate(order: Pick<CheckoutOrder, 'businessDate' | 'createdAt'>): string {
  return order.businessDate || taipeiDate(order.createdAt);
}

/** 實際辦理日（createdAt 的台北日期）。 */
export function orderProcessedDate(order: Pick<CheckoutOrder, 'createdAt'>): string {
  return taipeiDate(order.createdAt);
}

import { useCallback, useEffect, useRef, useState } from 'react';
import { checkoutService } from '@/services';
import type { CheckoutOrder, OrderSearchParams, PaymentMethodType } from '@/types/checkout';
import { isYearMonth, isYmd } from '@/utils/date';
import { DAILY_REPORT_PAGE_SIZE } from './useDailyReport';

interface CrossPeriodListOptions {
  /** false 時不查（例如區塊收合或本期沒有跨期退款）。 */
  enabled: boolean;
  isMonthly: boolean;
  /** 日報 YYYY-MM-DD／月報 YYYY-MM：辦理日或辦理月。 */
  period: string;
  storeName?: string | string[];
  paymentMethod?: PaymentMethodType | PaymentMethodType[] | 'all';
  cashierId?: string | string[];
}

/** 跨日／跨月退款明細的查詢條件：辦理日（月）在本期、歸屬營業日在本期外。期別無效時回 null。 */
export function crossPeriodQuery(
  isMonthly: boolean,
  period: string,
  storeName: string | string[] | undefined,
  paymentMethod: PaymentMethodType | PaymentMethodType[] | 'all' | undefined,
  cashierId?: string | string[],
): OrderSearchParams | null {
  const range = isMonthly
    ? isYearMonth(period)
      ? { processedMonth: period }
      : null
    : isYmd(period)
      ? { processedDate: period }
      : null;
  if (!range) return null;
  return {
    ...range,
    crossPeriod: true,
    ...(storeName ? { storeName } : {}),
    ...(paymentMethod && paymentMethod !== 'all' ? { paymentMethod } : {}),
    ...(cashierId ? { cashierId } : {}),
  };
}

/**
 * 報表的跨日／跨月退款明細：pageSize 50，捲到底自動載入下一頁（與主明細相同）。
 * 條件改變時從第一頁重新載入；舊請求的回應會被忽略。
 */
export function useCrossPeriodRefundList({ enabled, isMonthly, period, storeName, paymentMethod, cashierId }: CrossPeriodListOptions) {
  const [orders, setOrders] = useState<CheckoutOrder[]>([]);
  const [total, setTotal] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [loadMoreFailed, setLoadMoreFailed] = useState(false);
  const requestRef = useRef(0);
  const pageRef = useRef(1);
  const totalRef = useRef(0);
  const loadedRef = useRef(0);
  const loadingMoreRef = useRef(false);

  const filters = useCallback(
    () => crossPeriodQuery(isMonthly, period, storeName, paymentMethod, cashierId),
    [isMonthly, period, storeName, paymentMethod, cashierId],
  );

  const applyPage = (items: CheckoutOrder[], nextTotal: number, page: number) => {
    loadedRef.current = items.length;
    totalRef.current = nextTotal;
    pageRef.current = page;
    setOrders(items);
    setTotal(nextTotal);
  };

  const load = useCallback(async () => {
    const requestId = ++requestRef.current;
    loadingMoreRef.current = false;
    setIsLoadingMore(false);
    setLoadMoreFailed(false);
    setLoadFailed(false);
    const query = filters();
    if (!enabled || !query) {
      applyPage([], 0, 1);
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    try {
      const list = await checkoutService.searchOrderPage({ ...query, page: 1, pageSize: DAILY_REPORT_PAGE_SIZE });
      if (requestId !== requestRef.current) return;
      applyPage(list.items, list.total, list.page);
    } catch (err) {
      if (requestId !== requestRef.current) return;
      console.error('Failed to load cross-period refunds:', err);
      applyPage([], 0, 1);
      setLoadFailed(true);
    } finally {
      if (requestId === requestRef.current) setIsLoading(false);
    }
  }, [enabled, filters]);

  const loadMore = useCallback(async () => {
    if (loadingMoreRef.current) return;
    if (loadedRef.current >= totalRef.current) return;
    const query = filters();
    if (!enabled || !query) return;
    const requestId = requestRef.current;
    loadingMoreRef.current = true;
    setLoadMoreFailed(false);
    setIsLoadingMore(true);
    try {
      const list = await checkoutService.searchOrderPage({
        ...query,
        page: pageRef.current + 1,
        pageSize: DAILY_REPORT_PAGE_SIZE,
      });
      if (requestId !== requestRef.current) return;
      setOrders((prev) => {
        const merged = [...prev, ...list.items];
        loadedRef.current = merged.length;
        return merged;
      });
      totalRef.current = list.total;
      pageRef.current = list.page;
      setTotal(list.total);
    } catch (err) {
      if (requestId !== requestRef.current) return;
      console.error('Failed to load more cross-period refunds:', err);
      setLoadMoreFailed(true);
    } finally {
      if (requestId === requestRef.current) {
        loadingMoreRef.current = false;
        setIsLoadingMore(false);
      }
    }
  }, [enabled, filters]);

  /** 更改付款方式後重抓已載入的頁，保留捲動位置與筆數。 */
  const refresh = useCallback(async () => {
    const query = filters();
    if (!enabled || !query) return;
    const requestId = ++requestRef.current;
    loadingMoreRef.current = false;
    setIsLoadingMore(false);
    setLoadMoreFailed(false);
    const pages = Math.max(1, pageRef.current);
    try {
      const lists = await Promise.all(
        Array.from({ length: pages }, (_, index) =>
          checkoutService.searchOrderPage({ ...query, page: index + 1, pageSize: DAILY_REPORT_PAGE_SIZE }),
        ),
      );
      if (requestId !== requestRef.current) return;
      applyPage(lists.flatMap((list) => list.items), lists[0]?.total ?? 0, pages);
    } catch (err) {
      if (requestId !== requestRef.current) return;
      console.error('Failed to refresh cross-period refunds:', err);
    }
  }, [enabled, filters]);

  useEffect(() => {
    void load();
  }, [load]);

  return {
    orders,
    total,
    isLoading,
    isLoadingMore,
    loadFailed,
    loadMoreFailed,
    hasMore: orders.length < total,
    reload: load,
    loadMore,
    refresh,
  };
}

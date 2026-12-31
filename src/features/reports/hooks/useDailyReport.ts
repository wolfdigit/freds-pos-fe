import { useState, useEffect, useMemo, useCallback, useRef, type Dispatch, type SetStateAction } from 'react';
import { checkoutService, systemService } from '@/services';
import type { CheckoutOrder, PaymentMethodType } from '@/types/checkout';
import { orderKind, POINTS_DISCOUNT_AMOUNT } from '@/types/checkout';
import type {
  CrossPeriodRefunds,
  DailyReportSummary,
  DailyReportTotals,
  MonthlyReportTotals,
  PaymentMethodStat,
  PointsRedemptionItem,
  PointsRedemptionReport,
} from '@/types/report';
import {
  emptyCrossPeriodRefunds,
  emptyPointsRedemption,
  normalizePointsRedemption,
  PAYMENT_METHOD_OPTIONS,
  pointsRedemptionFromItems,
} from '@/types/report';
import { isYmd, isYearMonth, shiftYmd, shiftYearMonth, taipeiMonth, taipeiToday } from '@/utils/date';
import { safeAdd } from '@/utils/currency';
import { orderAmountBreakdown } from '@/utils/orderBreakdown';
import { orderBusinessDate } from '@/utils/orderDates';
import { useSessionStore } from '@/store/sessionStore';
import { useUiStore } from '@/store/uiStore';
import { ALL_SELECTED, defaultCashierSelection, defaultStoreSelection, pruneSelection, selectionQuery, type MultiSelection } from '../reportMultiFilter';

/** 「有紀錄」日期捷徑只看最近這麼多筆訂單，不再抓全部歷史。 */
const RECENT_ORDERS_FOR_DATE_CHIPS = 100;

/** 日報表明細每一頁的筆數。後端 pageSize 上限 100。 */
export const DAILY_REPORT_PAGE_SIZE = 50;

/**
 * 日報表以台北營業日為準：YYYY-MM-DD 直接當 businessDate 送給後端
 * （後端條件是 createdAt 落在台北當日 00:00 到隔日 00:00）。日期無效時回 null。
 */
export function businessDateQuery(date: string): { businessDate: string } | null {
  return isYmd(date) ? { businessDate: date } : null;
}

/** 月報表把 YYYY-MM 當 month 送給後端；格式無效時回 null。 */
export function monthQuery(month: string): { month: string } | null {
  return isYearMonth(month) ? { month } : null;
}

function multiParam(key: 'storeName' | 'paymentMethod' | 'cashierId', selection: MultiSelection) {
  const values = selectionQuery(selection);
  return values ? { [key]: values } : {};
}

type PaymentArgument = PaymentMethodType | readonly PaymentMethodType[] | 'all' | string | undefined;

/** all = 不限付款；none = 整張報表清空；陣列 = 含其中任一種。 */
function chosenPayments(method: PaymentArgument): PaymentMethodType[] | 'all' | 'none' {
  if (method == null || method === 'all') return 'all';
  const list = (Array.isArray(method) ? method : [method]).map(String);
  const names = list.filter((item) => item !== '' && item !== 'all' && item !== '__none__');
  if (names.length === 0) return list.includes('__none__') ? 'none' : 'all';
  return names as PaymentMethodType[];
}

/**
 * 日報表的折讓與點數折抵。有原價時用 orderAmountBreakdown 拆開，
 * 折讓不含點數折抵（與後端結帳寫入的 discountAmount 相同）。
 * 換貨單（有正數量列也有負數量列）：換回的原貨價（負數量列的 |小計|）算折讓，
 * 負數量列不算點數折抵，與後端報表相同。
 * 測試或舊資料沒有原價時，改用訂單上已算好的欄位。
 */
export function reportDiscountSplit(order: CheckoutOrder): { discount: number; points: number } {
  const isExchange = orderKind(order) === 'exchange';
  const lines = isExchange ? order.items.filter((item) => item.quantity > 0) : order.items;
  const exchangeReturned = isExchange
    ? safeAdd(...order.items.filter((item) => item.quantity < 0).map((item) => Math.abs(item.subtotal)))
    : 0;
  const breakdown = orderAmountBreakdown(lines);
  const canSplit = order.items.some(
    (item) => typeof item.originalPrice === 'number' && Number.isFinite(item.originalPrice),
  );
  if (canSplit) {
    // priceAdjustment 減價為負；報表折讓與 discountAmount 一樣用正數表示減價。
    return { discount: safeAdd(-breakdown.priceAdjustment, exchangeReturned), points: breakdown.pointsDiscount };
  }
  return { discount: safeAdd(order.discountAmount, exchangeReturned), points: order.pointsDiscountAmount ?? 0 };
}

/**
 * 跨日／跨月退款加總（mock 與測試用，規則與後端相同）：orders 是已篩好的跨期退貨單。
 * 有選付款方式時只看含該付款方式的單，付款統計也只算那種付款。
 */
export function buildCrossPeriodRefunds(
  orders: CheckoutOrder[],
  selectedPaymentMethod: PaymentMethodType | readonly PaymentMethodType[] | 'all' = 'all',
): CrossPeriodRefunds {
  const allowed: Set<string> | null =
    selectedPaymentMethod === 'all'
      ? null
      : new Set<string>(Array.isArray(selectedPaymentMethod) ? selectedPaymentMethod : [selectedPaymentMethod]);
  const matched = allowed === null ? orders : orders.filter((o) => o.payments.some((p) => allowed.has(p.type)));
  let returnedQuantity = 0;
  let refundAmount = 0;
  const paymentMap = new Map<PaymentMethodType, { count: number; totalAmount: number }>();
  for (const order of matched) {
    for (const item of order.items) {
      if (item.quantity < 0) {
        returnedQuantity += Math.abs(item.quantity);
        refundAmount = safeAdd(refundAmount, Math.abs(item.subtotal));
      }
    }
    for (const p of order.payments) {
      if (allowed !== null && !allowed.has(p.type)) continue;
      const current = paymentMap.get(p.type) || { count: 0, totalAmount: 0 };
      current.count += 1;
      current.totalAmount = safeAdd(current.totalAmount, p.amount);
      paymentMap.set(p.type, current);
    }
  }
  const refunded = safeAdd(...Array.from(paymentMap.values()).map((v) => Math.abs(Math.min(0, v.totalAmount))));
  const paymentStats: PaymentMethodStat[] = PAYMENT_METHOD_OPTIONS.filter((opt) => opt.type !== 'all')
    .map((opt) => {
      const stat = paymentMap.get(opt.type as PaymentMethodType) || { count: 0, totalAmount: 0 };
      return {
        type: opt.type as PaymentMethodType,
        label: opt.label,
        count: stat.count,
        totalAmount: stat.totalAmount,
        percentage: refunded > 0 ? (Math.abs(Math.min(0, stat.totalAmount)) / refunded) * 100 : 0,
      };
    })
    .filter((stat) => stat.count > 0 || stat.totalAmount !== 0);
  return { count: matched.length, returnedQuantity, refundAmount, paymentStats };
}

export function emptyDailyReportTotals(date: string): DailyReportTotals {
  return {
    date,
    totalCashAmount: 0,
    cashInflow: 0,
    cashOutflow: 0,
    totalReturnedQuantity: 0,
    totalReturnOrdersCount: 0,
    totalRefundAmount: 0,
    totalOrdersCount: 0,
    totalRevenue: 0,
    totalSoldQuantity: 0,
    totalDiscountAmount: 0,
    totalPointsDiscountAmount: 0,
    paymentStats: [],
    crossPeriodRefunds: emptyCrossPeriodRefunds(),
    pointsRedemption: emptyPointsRedemption(),
  };
}

/** 點數折扣 = min(原價, 360) × 數量。扣完 360 之後的手動改價不算點數；退貨數量為負。 */
function pointsDiscountForLine(originalPrice: number, quantity: number): number {
  const expectedAfterPoints = Math.max(0, originalPrice - POINTS_DISCOUNT_AMOUNT);
  return (originalPrice - expectedAfterPoints) * quantity;
}

/**
 * 從已篩選的訂單彙總點數兌換品項。只算 pointsDiscountApplied 的列。
 * 兌換與退貨分開，同一商品在同一邊才合併。某一邊件數與折扣都是 0 才不列出。
 */
export function buildPointsRedemption(orders: CheckoutOrder[]): PointsRedemptionReport {
  const groups = new Map<string, PointsRedemptionItem>();
  for (const order of orders) {
    const kind = orderKind(order);
    for (const item of order.items ?? []) {
      if (!item?.pointsDiscountApplied) continue;
      if ((item.quantity || 0) < 0 && kind === 'exchange') continue;
      const productId = item.productId ?? '';
      const sku = item.sku ?? '';
      const name = item.name ?? '';
      const quantity = item.quantity || 0;
      const isReturn = quantity < 0;
      const hasOriginal = typeof item.originalPrice === 'number' && Number.isFinite(item.originalPrice);
      const discount = hasOriginal ? pointsDiscountForLine(item.originalPrice, quantity) : 0;
      const key = `${isReturn ? 'r' : 's'}\0${productId}\0${sku}\0${name}`;
      const current = groups.get(key) ?? { productId, sku, name, quantity: 0, discountAmount: 0, isReturn };
      current.quantity += quantity;
      current.discountAmount = safeAdd(current.discountAmount, discount);
      groups.set(key, current);
    }
  }
  const items = [...groups.values()].filter((item) => item.quantity !== 0 || item.discountAmount !== 0);
  return pointsRedemptionFromItems(items);
}

/** 套上 API 加總，並把缺漏的 pointsRedemption 補成空報表。 */
function totalsFromReport(
  periodLabel: string,
  report: DailyReportTotals | MonthlyReportTotals,
  isMonthly: boolean,
): DailyReportTotals {
  const reportDate = isMonthly
    ? ('month' in report ? report.month : periodLabel)
    : ('date' in report ? report.date : periodLabel);
  return {
    ...emptyDailyReportTotals(periodLabel),
    ...report,
    date: reportDate || periodLabel,
    crossPeriodRefunds: report.crossPeriodRefunds ?? emptyCrossPeriodRefunds(),
    pointsRedemption: normalizePointsRedemption(report.pointsRedemption),
  };
}

/**
 * 從已載入的當日訂單計算日報加總（mock 與測試用，規則與畫面原本的前端加總相同）。
 */
export function buildDailyReportSummary(
  dayOrders: CheckoutOrder[],
  selectedDate: string,
  selectedPaymentMethod: PaymentArgument = 'all',
): DailyReportSummary {
  const chosen = chosenPayments(selectedPaymentMethod);
  if (chosen === 'none') dayOrders = [];
  const allowedPayments = chosen === 'all' || chosen === 'none' ? null : new Set(chosen);
  let cashInflow = 0;
  let cashOutflow = 0;
  for (const order of dayOrders) {
    for (const p of order.payments) {
      if (p.type === 'cash') {
        if (p.amount >= 0) {
          cashInflow = safeAdd(cashInflow, p.amount);
        } else {
          cashOutflow = safeAdd(cashOutflow, Math.abs(p.amount));
        }
      }
    }
  }
  const totalCashAmount = safeAdd(cashInflow, -cashOutflow);

  let totalReturnedQuantity = 0;
  let totalReturnOrdersCount = 0;
  let totalRefundAmount = 0;
  for (const order of dayOrders) {
    // 換貨單的負數量列不算退貨／退款（換回的原貨價記成折讓），與後端相同。
    if (orderKind(order) !== 'return') continue;
    let hasReturnInThisOrder = false;
    for (const item of order.items) {
      if (item.quantity < 0) {
        totalReturnedQuantity += Math.abs(item.quantity);
        totalRefundAmount = safeAdd(totalRefundAmount, Math.abs(item.subtotal));
        hasReturnInThisOrder = true;
      }
    }
    if (hasReturnInThisOrder) {
      totalReturnOrdersCount += 1;
    }
  }

  const filteredOrders = allowedPayments
    ? dayOrders.filter((o) => o.payments.some((p) => allowedPayments.has(p.type)))
    : dayOrders;

  let totalRevenue = 0;
  let totalSoldQuantity = 0;
  let totalDiscountAmount = 0;
  let totalPointsDiscountAmount = 0;
  for (const order of filteredOrders) {
    totalRevenue = safeAdd(totalRevenue, order.totalAmount);
    const { discount, points } = reportDiscountSplit(order);
    totalDiscountAmount = safeAdd(totalDiscountAmount, discount);
    totalPointsDiscountAmount = safeAdd(totalPointsDiscountAmount, points);
    for (const item of order.items) {
      if (item.quantity > 0) {
        totalSoldQuantity += item.quantity;
      }
    }
  }

  const paymentMap = new Map<PaymentMethodType, { count: number; totalAmount: number }>();
  let positivePaymentsSum = 0;
  for (const order of filteredOrders) {
    for (const p of order.payments) {
      if (allowedPayments && !allowedPayments.has(p.type)) {
        continue;
      }
      const current = paymentMap.get(p.type) || { count: 0, totalAmount: 0 };
      current.count += 1;
      current.totalAmount = safeAdd(current.totalAmount, p.amount);
      paymentMap.set(p.type, current);
      if (p.amount > 0) positivePaymentsSum = safeAdd(positivePaymentsSum, p.amount);
    }
  }

  const paymentStats: PaymentMethodStat[] = PAYMENT_METHOD_OPTIONS
    .filter((opt) => opt.type !== 'all')
    .map((opt) => {
      const stat = paymentMap.get(opt.type as PaymentMethodType) || { count: 0, totalAmount: 0 };
      const percentage =
        positivePaymentsSum > 0 ? (Math.max(0, stat.totalAmount) / positivePaymentsSum) * 100 : 0;
      return {
        type: opt.type as PaymentMethodType,
        label: opt.label,
        count: stat.count,
        totalAmount: stat.totalAmount,
        percentage,
      };
    })
    .filter((stat) => stat.count > 0 || stat.totalAmount !== 0);

  return {
    date: selectedDate,
    totalCashAmount,
    cashInflow,
    cashOutflow,
    totalReturnedQuantity,
    totalReturnOrdersCount,
    totalRefundAmount,
    totalOrdersCount: filteredOrders.length,
    totalRevenue,
    totalSoldQuantity,
    totalDiscountAmount,
    totalPointsDiscountAmount,
    paymentStats,
    pointsRedemption: buildPointsRedemption(filteredOrders),
    orders: filteredOrders,
  };
}

export function useDailyReport() {
  const loginStoreName = useSessionStore((state) => state.storeName).trim();
  const reportTab = useUiStore((state) => state.reportsSubTab);
  const setReportTab = useUiStore((state) => state.setReportsSubTab);
  const [selectedDate, setSelectedDate] = useState<string>(() => taipeiToday());
  const [selectedMonth, setSelectedMonth] = useState<string>(() => taipeiMonth());
  // 門市預設只選登入門市（沒選門市時全選）；開啟報表頁時決定一次，之後使用者改的選擇不會被蓋掉。
  const [storeSelection, setStoreSelection] = useState<MultiSelection>(() => defaultStoreSelection(loginStoreName));
  const [paymentSelection, setPaymentSelection] = useState<MultiSelection>(ALL_SELECTED);
  const [cashierSelection, setCashierSelectionState] = useState<MultiSelection>(ALL_SELECTED);
  // 收銀員預設要等收銀員清單讀完才知道自己在不在清單裡；決定前先不查報表，避免先閃出全部收銀員的資料。
  const [cashierDefaultPending, setCashierDefaultPending] = useState(true);
  const cashierTouched = useRef(false);
  const setCashierSelection = useCallback<Dispatch<SetStateAction<MultiSelection>>>((next) => {
    cashierTouched.current = true;
    setCashierSelectionState(next);
  }, []);

  /** 清單變動後拿掉已不存在的收銀員；不算使用者操作。 */
  const pruneCashierSelection = useCallback((ids: readonly string[]) => {
    setCashierSelectionState((current) => {
      const pruned = pruneSelection(current, ids);
      // 清單內容沒變時保留原本的選擇，避免報表與已展開的明細重新載入。
      if (
        current.kind === 'some' &&
        pruned.kind === 'some' &&
        current.ids.length === pruned.ids.length &&
        current.ids.every((id, index) => id === pruned.ids[index])
      ) {
        return current;
      }
      // 選到的收銀員都已不在清單時，回到全選，不讓篩選變成全空。
      return pruned.kind === 'none' && current.kind === 'some' ? ALL_SELECTED : pruned;
    });
  }, []);

  // 收銀員預設只選目前登入帳號（不在收銀員清單時全選）。清單第一次讀完時決定一次；
  // 決定前先不查報表，避免先閃出全部收銀員的資料。讀不到清單時視為不在清單，維持全選。
  useEffect(() => {
    let cancelled = false;
    const decide = (ids: string[]) => {
      if (cancelled) return;
      if (!cashierTouched.current) {
        setCashierSelectionState(defaultCashierSelection(useSessionStore.getState().cashierId, ids));
      }
      setCashierDefaultPending(false);
    };
    systemService
      .listCashierChoices()
      .then((rows) => decide(Array.isArray(rows) ? rows.map((row) => row.id) : []))
      .catch(() => decide([]));
    return () => {
      cancelled = true;
    };
  }, []);

  const [totals, setTotals] = useState<DailyReportTotals>(() => emptyDailyReportTotals(taipeiToday()));
  const [pageOrders, setPageOrders] = useState<CheckoutOrder[]>([]);
  const [page, setPage] = useState(1);
  const [pageTotal, setPageTotal] = useState(0);
  const [recentOrders, setRecentOrders] = useState<CheckoutOrder[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [loadMoreFailed, setLoadMoreFailed] = useState(false);
  const dayRequest = useRef(0);
  const recentRequest = useRef(0);
  const loadingMoreRef = useRef(false);
  const pageRef = useRef(1);
  const pageTotalRef = useRef(0);
  const loadedCountRef = useRef(0);
  const shownDayStore = useRef<string | undefined | null>(null);
  const shownRecentStore = useRef<string | undefined | null>(null);
  const reportScope = JSON.stringify({ store: storeSelection, pay: paymentSelection, cashier: cashierSelection });

  const rememberPage = (next: number) => {
    pageRef.current = next;
    setPage(next);
  };
  const rememberTotal = (next: number) => {
    pageTotalRef.current = next;
    setPageTotal(next);
  };
  const rememberOrders = (next: CheckoutOrder[]) => {
    loadedCountRef.current = next.length;
    setPageOrders(next);
  };

  const periodFilters = useCallback(() => {
    const isMonthly = reportTab === 'monthly' || reportTab === 'points-monthly';
    const range = isMonthly ? monthQuery(selectedMonth) : businessDateQuery(selectedDate);
    const periodLabel = isMonthly ? selectedMonth : selectedDate;
    const filters = range
      ? {
          ...range,
          ...multiParam('storeName', storeSelection),
          ...multiParam('paymentMethod', paymentSelection),
          ...multiParam('cashierId', cashierSelection),
        }
      : null;
    return { isMonthly, periodLabel, filters };
  }, [selectedDate, selectedMonth, reportTab, storeSelection, paymentSelection, cashierSelection]);

  const loadDay = useCallback(async (options?: { quiet?: boolean }) => {
    const requestId = ++dayRequest.current;
    loadingMoreRef.current = false;
    setLoadMoreFailed(false);
    setIsLoadingMore(false);
    if (!options?.quiet) setIsLoading(true);
    try {
      const { isMonthly, periodLabel, filters } = periodFilters();
      if (!filters) {
        if (requestId !== dayRequest.current) return;
        setTotals(emptyDailyReportTotals(periodLabel));
        rememberOrders([]);
        rememberTotal(0);
        rememberPage(1);
        shownDayStore.current = reportScope;
        return;
      }
      const [report, list] = await Promise.all([
        isMonthly
          ? checkoutService.getMonthlyReport(filters as { month: string })
          : checkoutService.getDailyReport(filters as { businessDate: string }),
        checkoutService.searchOrderPage({
          ...filters,
          page: 1,
          pageSize: DAILY_REPORT_PAGE_SIZE,
        }),
      ]);
      if (requestId !== dayRequest.current) return;
      setTotals(totalsFromReport(periodLabel, report, isMonthly));
      rememberOrders(list.items);
      rememberTotal(list.total);
      rememberPage(list.page);
      shownDayStore.current = reportScope;
    } catch (err) {
      if (requestId !== dayRequest.current) return;
      console.error('Failed to load daily report:', err);
      if (shownDayStore.current !== reportScope) {
        setTotals(emptyDailyReportTotals(periodFilters().periodLabel));
        rememberOrders([]);
        rememberTotal(0);
        rememberPage(1);
        shownDayStore.current = reportScope;
      }
    } finally {
      if (requestId === dayRequest.current) setIsLoading(false);
    }
  }, [periodFilters, reportScope]);

  const loadMore = useCallback(async () => {
    if (loadingMoreRef.current) return;
    if (loadedCountRef.current >= pageTotalRef.current) return;
    const requestId = dayRequest.current;
    const nextPage = pageRef.current + 1;
    loadingMoreRef.current = true;
    setLoadMoreFailed(false);
    setIsLoadingMore(true);
    try {
      const { filters } = periodFilters();
      if (!filters) return;
      const list = await checkoutService.searchOrderPage({
        ...filters,
        page: nextPage,
        pageSize: DAILY_REPORT_PAGE_SIZE,
      });
      if (requestId !== dayRequest.current) return;
      setPageOrders((prev) => {
        const merged = [...prev, ...list.items];
        loadedCountRef.current = merged.length;
        return merged;
      });
      rememberTotal(list.total);
      rememberPage(list.page);
    } catch (err) {
      if (requestId !== dayRequest.current) return;
      console.error('Failed to load more report orders:', err);
      setLoadMoreFailed(true);
    } finally {
      if (requestId === dayRequest.current) {
        loadingMoreRef.current = false;
        setIsLoadingMore(false);
      }
    }
  }, [periodFilters]);

  const loadRecentOrders = useCallback(async () => {
    const requestId = ++recentRequest.current;
    try {
      const recentOptions = { ...multiParam('storeName', storeSelection), ...multiParam('cashierId', cashierSelection) };
      const orders = Object.keys(recentOptions).length > 0
        ? await checkoutService.getRecentOrders(RECENT_ORDERS_FOR_DATE_CHIPS, recentOptions)
        : await checkoutService.getRecentOrders(RECENT_ORDERS_FOR_DATE_CHIPS);
      if (requestId !== recentRequest.current) return;
      setRecentOrders(orders);
      shownRecentStore.current = reportScope;
    } catch (err) {
      if (requestId !== recentRequest.current) return;
      console.error('Failed to load recent orders for report date shortcuts:', err);
      if (shownRecentStore.current !== reportScope) {
        setRecentOrders([]);
        shownRecentStore.current = reportScope;
      }
    }
  }, [reportScope, storeSelection, cashierSelection]);

  useEffect(() => {
    if (cashierDefaultPending) return;
    void loadDay();
  }, [loadDay, cashierDefaultPending]);

  useEffect(() => {
    if (cashierDefaultPending) return;
    void loadRecentOrders();
  }, [loadRecentOrders, cashierDefaultPending]);

  const reload = useCallback(async () => {
    await Promise.all([loadDay(), loadRecentOrders()]);
  }, [loadDay, loadRecentOrders]);

  /** 更改付款方式後重抓加總與已載入的明細頁，不回到第一頁、不切載入畫面。 */
  const refreshOrders = useCallback(async () => {
    const requestId = ++dayRequest.current;
    loadingMoreRef.current = false;
    setLoadMoreFailed(false);
    const loadedPages = Math.max(1, pageRef.current);
    try {
      const { isMonthly, periodLabel, filters } = periodFilters();
      if (!filters) return;
      const [report, ...lists] = await Promise.all([
        isMonthly
          ? checkoutService.getMonthlyReport(filters as { month: string })
          : checkoutService.getDailyReport(filters as { businessDate: string }),
        ...Array.from({ length: loadedPages }, (_, index) =>
          checkoutService.searchOrderPage({
            ...filters,
            page: index + 1,
            pageSize: DAILY_REPORT_PAGE_SIZE,
          }),
        ),
      ]);
      if (requestId !== dayRequest.current) return;
      setTotals(totalsFromReport(periodLabel, report, isMonthly));
      rememberOrders(lists.flatMap((list) => list.items));
      rememberTotal(lists[0]?.total ?? 0);
      rememberPage(loadedPages);
    } catch (err) {
      if (requestId !== dayRequest.current) return;
      console.error('Failed to refresh report orders:', err);
    }
  }, [periodFilters]);

  const periodLabel = reportTab === 'monthly' || reportTab === 'points-monthly' ? selectedMonth : selectedDate;
  const summary: DailyReportSummary = useMemo(
    () => ({ ...totals, date: periodLabel, orders: pageOrders }),
    [totals, periodLabel, pageOrders],
  );

  const setQuickDate = (preset: 'today' | 'yesterday' | 'beforeYesterday') => {
    const offset = preset === 'yesterday' ? -1 : preset === 'beforeYesterday' ? -2 : 0;
    setSelectedDate(shiftYmd(taipeiToday(), offset));
  };

  const setQuickMonth = (preset: 'current' | 'previous') => {
    setSelectedMonth(shiftYearMonth(taipeiMonth(), preset === 'previous' ? -1 : 0));
  };

  const availableDatesWithOrders = useMemo(() => {
    const dates = new Set<string>();
    for (const order of recentOrders) {
      dates.add(orderBusinessDate(order));
    }
    for (const order of pageOrders) {
      dates.add(orderBusinessDate(order));
    }
    return Array.from(dates).filter(Boolean).sort((a, b) => (a < b ? 1 : -1));
  }, [pageOrders, recentOrders]);

  return {
    storeSelection,
    setStoreSelection,
    paymentSelection,
    setPaymentSelection,
    cashierSelection,
    setCashierSelection,
    pruneCashierSelection,
    loginStoreName,
    reportTab,
    setReportTab,
    selectedDate,
    setSelectedDate,
    selectedMonth,
    setSelectedMonth,
    summary,
    isLoading,
    isLoadingMore,
    loadMoreFailed,
    hasMore: pageOrders.length < pageTotal,
    reload,
    refreshOrders,
    loadMore,
    setQuickDate,
    setQuickMonth,
    availableDatesWithOrders,
    periodLabel,
    page,
    pageTotal,
    pageSize: DAILY_REPORT_PAGE_SIZE,
  };
}

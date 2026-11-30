import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { productService } from '@/services';
import type { InventoryLocationDto, InventoryLog, InventoryLogCategoryFilter } from '@/types/inventory';
import type { StoreDto } from '@/types/system';
import { formatDate, nowIso } from '@/utils/date';
import { useSessionStore } from '@/store/sessionStore';
import { useUiStore } from '@/store/uiStore';
import { useToastStore } from '@/components/feedback/toastStore';
import { errorMessage } from '@/auth/businessError';

export type LogStoreFilter = { kind: 'store'; storeName: string } | { kind: 'all' };

export const ALL_LOCATIONS_LOG_FILTER: LogStoreFilter = { kind: 'all' };
const LOGS_PAGE_SIZE = 20;

export interface LogStoreButton {
  key: string;
  label: string;
  filter: LogStoreFilter;
}

/** 預設與商品頁、日報表一致：有登入門市時預設看該門市的綁定庫存點；未選門市（管理員）時看全部據點。 */
export function defaultLogStoreFilter(loginStoreName: string): LogStoreFilter {
  const name = loginStoreName.trim();
  return name ? { kind: 'store', storeName: name } : ALL_LOCATIONS_LOG_FILTER;
}

export function logStoreButtons(stores: readonly StoreDto[], loginStoreName: string): LogStoreButton[] {
  const login = loginStoreName.trim();
  const buttons: LogStoreButton[] = [];
  if (login) {
    buttons.push({ key: `store:${login}`, label: login, filter: { kind: 'store', storeName: login } });
  }
  buttons.push({ key: 'all', label: '全部據點', filter: ALL_LOCATIONS_LOG_FILTER });
  const others = [...new Set(stores.map((s) => s.name))]
    .filter((name) => name && name !== login)
    .sort((a, b) => a.localeCompare(b, 'zh-Hant'));
  for (const name of others) {
    buttons.push({ key: `store:${name}`, label: name, filter: { kind: 'store', storeName: name } });
  }
  return buttons;
}

export function logStoreKey(filter: LogStoreFilter): string {
  return filter.kind === 'all' ? 'all' : `store:${filter.storeName}`;
}

/**
 * 據點下拉選項：選單一門市時，只列該門市 3 個綁定庫存點（與後端 storeName 篩選同一組），
 * 順序為可售、預購保留、退貨；重複 id 只保留最先出現的。選「全部據點」時維持傳入順序（全部地點）。
 * 公司總倉等系統地點不會因為系統角色而自動列入，只有被該門市綁定才會出現。
 */
export function locationsForLogStoreFilter(
  locations: readonly InventoryLocationDto[],
  storeFilter: LogStoreFilter,
  stores: readonly StoreDto[]
): InventoryLocationDto[] {
  if (storeFilter.kind === 'all') {
    return [...locations];
  }
  const store = stores.find((row) => row.name === storeFilter.storeName);
  if (!store) return [];
  const ids = [
    store.inventoryLocationId,
    store.preorderInventoryLocationId,
    store.returnedInventoryLocationId,
  ];
  const byId = new Map(locations.map((loc) => [loc.id, loc]));
  const seen = new Set<string>();
  const ordered: InventoryLocationDto[] = [];
  for (const id of ids) {
    if (!id || seen.has(id)) continue;
    const loc = byId.get(id);
    if (!loc) continue;
    seen.add(id);
    ordered.push(loc);
  }
  return ordered;
}

/** 把 YYYY-MM-DD（本地日曆日）轉成後端 startDate / endDate（endDate 為隔天零點）。 */
export function localDateBounds(startDate: string, endDate: string): { startDate?: string; endDate?: string } {
  const parseStart = (ymd: string): Date | null => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd.trim());
    if (!m) return null;
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return Number.isNaN(d.getTime()) ? null : d;
  };
  const parseEndExclusive = (ymd: string): Date | null => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd.trim());
    if (!m) return null;
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + 1);
    return Number.isNaN(d.getTime()) ? null : d;
  };

  const s = startDate ? parseStart(startDate) : null;
  const e = endDate ? parseEndExclusive(endDate) : null;
  return {
    ...(s ? { startDate: s.toISOString() } : {}),
    ...(e ? { endDate: e.toISOString() } : {}),
  };
}

export function shiftLocalDays(daysOffset: number): string {
  const now = new Date();
  const target = new Date(now.getFullYear(), now.getMonth(), now.getDate() + daysOffset);
  return formatDate(target.toISOString());
}

export type DatePreset = 'all' | 'today' | '7d' | '30d' | 'custom';

export function useInventoryLogs(enabled: boolean) {
  const loginStoreName = useSessionStore((s) => s.storeName).trim();
  const targetProduct = useUiStore((s) => s.inventoryLogProduct);
  const clearTargetProduct = useUiStore((s) => s.clearInventoryLogProduct);
  const showToast = useToastStore((s) => s.showToast);

  const [storeFilter, setStoreFilter] = useState<LogStoreFilter>(() => defaultLogStoreFilter(loginStoreName));
  useEffect(() => {
    setStoreFilter(defaultLogStoreFilter(loginStoreName));
  }, [loginStoreName]);

  const [category, setCategory] = useState<InventoryLogCategoryFilter>('all');
  // 「全部類型」是否包含結帳銷售／退貨。預設不勾選（排除銷售／退貨）。
  const [includeCheckout, setIncludeCheckout] = useState<boolean>(false);
  const [locationId, setLocationId] = useState<string>('');
  const [keyword, setKeyword] = useState<string>('');
  const [debouncedKeyword, setDebouncedKeyword] = useState<string>('');
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');
  const [datePreset, setDatePreset] = useState<DatePreset>('all');

  // 從其他畫面帶入的篩選（例如匯入完成後看那張匯入單）：套用一次後清掉。
  const searchTarget = useUiStore((s) => s.inventoryLogSearch);
  const clearSearchTarget = useUiStore((s) => s.clearInventoryLogSearch);
  useEffect(() => {
    if (!searchTarget) return;
    setKeyword(searchTarget.keyword);
    setDebouncedKeyword(searchTarget.keyword);
    setCategory(searchTarget.category ?? 'all');
    setLocationId('');
    setStartDate('');
    setEndDate('');
    setDatePreset('all');
    if (searchTarget.storeName) setStoreFilter({ kind: 'store', storeName: searchTarget.storeName });
    clearSearchTarget();
  }, [searchTarget, clearSearchTarget]);

  const [logs, setLogs] = useState<InventoryLog[]>([]);
  const [total, setTotal] = useState<number>(0);
  const [page, setPage] = useState<number>(1);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isLoadingMore, setIsLoadingMore] = useState<boolean>(false);
  // 上一次載入下一頁失敗：停止捲到底自動載入，等使用者按「重試」。
  const [loadMoreFailed, setLoadMoreFailed] = useState<boolean>(false);
  const requestSeq = useRef(0);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedKeyword(keyword.trim()), 250);
    return () => clearTimeout(timer);
  }, [keyword]);

  const applyDatePreset = useCallback((preset: DatePreset) => {
    setDatePreset(preset);
    const today = formatDate(nowIso());
    if (preset === 'all') {
      setStartDate('');
      setEndDate('');
    } else if (preset === 'today') {
      setStartDate(today);
      setEndDate(today);
    } else if (preset === '7d') {
      setStartDate(shiftLocalDays(-6));
      setEndDate(today);
    } else if (preset === '30d') {
      setStartDate(shiftLocalDays(-29));
      setEndDate(today);
    }
  }, []);

  const updateStartDate = useCallback((val: string) => {
    setDatePreset('custom');
    setStartDate(val);
  }, []);

  const updateEndDate = useCallback((val: string) => {
    setDatePreset('custom');
    setEndDate(val);
  }, []);

  const queryParams = useMemo(() => {
    const bounds = localDateBounds(startDate, endDate);
    return {
      category,
      includeCheckout: category === 'all' ? includeCheckout : undefined,
      storeName: storeFilter.kind === 'store' ? storeFilter.storeName : undefined,
      locationId: locationId || undefined,
      productId: targetProduct?.id || undefined,
      keyword: debouncedKeyword || undefined,
      ...bounds,
    };
  }, [category, includeCheckout, storeFilter, locationId, targetProduct?.id, debouncedKeyword, startDate, endDate]);

  const fetchFirstPage = useCallback(async () => {
    if (!enabled) return;
    const seq = ++requestSeq.current;
    setIsLoading(true);
    setIsLoadingMore(false);
    setLoadMoreFailed(false);
    try {
      const res = await productService.searchInventoryLogs({
        ...queryParams,
        page: 1,
        pageSize: LOGS_PAGE_SIZE,
      });
      if (seq !== requestSeq.current) return;
      setLogs(res.items);
      setTotal(res.total);
      setPage(1);
    } catch (err) {
      if (seq !== requestSeq.current) return;
      setLogs([]);
      setTotal(0);
      showToast(errorMessage(err, '載入庫存異動紀錄失敗'), 'error');
    } finally {
      if (seq === requestSeq.current) setIsLoading(false);
    }
  }, [enabled, queryParams, showToast]);

  useEffect(() => {
    void fetchFirstPage();
  }, [fetchFirstPage]);

  const loadMore = useCallback(async () => {
    if (!enabled || isLoading || isLoadingMore || logs.length >= total) return;
    const nextPage = page + 1;
    const seq = requestSeq.current;
    setIsLoadingMore(true);
    setLoadMoreFailed(false);
    try {
      const res = await productService.searchInventoryLogs({
        ...queryParams,
        page: nextPage,
        pageSize: LOGS_PAGE_SIZE,
      });
      if (seq !== requestSeq.current) return;
      setLogs((prev) => {
        const seen = new Set(prev.map((r) => `${r.sourceType}:${r.id}`));
        const appended = res.items.filter((r) => !seen.has(`${r.sourceType}:${r.id}`));
        return [...prev, ...appended];
      });
      setTotal(res.total);
      setPage(nextPage);
    } catch (err) {
      if (seq !== requestSeq.current) return;
      setLoadMoreFailed(true);
      showToast(errorMessage(err, '載入更多異動紀錄失敗'), 'error');
    } finally {
      if (seq === requestSeq.current) setIsLoadingMore(false);
    }
  }, [enabled, isLoading, isLoadingMore, logs.length, total, page, queryParams, showToast]);

  const resetFilters = useCallback(() => {
    setCategory('all');
    setIncludeCheckout(false);
    setLocationId('');
    setKeyword('');
    setDebouncedKeyword('');
    applyDatePreset('all');
    clearTargetProduct();
  }, [applyDatePreset, clearTargetProduct]);

  return {
    loginStoreName,
    storeFilter,
    setStoreFilter,
    category,
    setCategory,
    includeCheckout,
    setIncludeCheckout,
    locationId,
    setLocationId,
    keyword,
    setKeyword,
    startDate,
    endDate,
    datePreset,
    applyDatePreset,
    updateStartDate,
    updateEndDate,
    targetProduct,
    clearTargetProduct,
    resetFilters,
    logs,
    total,
    hasMore: logs.length < total,
    isLoading,
    isLoadingMore,
    loadMoreFailed,
    loadMore,
    reload: fetchFirstPage,
  };
}

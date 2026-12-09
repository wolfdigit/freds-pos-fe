import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { productService } from '@/services';
import type { ExportParams } from '@/services/export/downloadExport';
import type { DualSearchMode } from '@/components/common/BarcodeTextSearchInput';
import type { InventoryLocationDto, InventoryLog, InventoryLogCategoryFilter } from '@/types/inventory';
import type { StoreDto } from '@/types/system';
import { isYmd, shiftYmd, taipeiToday } from '@/utils/date';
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

/** 預設與商品頁、日報表一致：有登入門市時預設看該門市的綁定庫存點；未選門市（管理員）時看所有門市。 */
export function defaultLogStoreFilter(loginStoreName: string): LogStoreFilter {
  const name = loginStoreName.trim();
  return name ? { kind: 'store', storeName: name } : ALL_LOCATIONS_LOG_FILTER;
}

export function logStoreButtons(stores: readonly StoreDto[], loginStoreName: string): LogStoreButton[] {
  const login = loginStoreName.trim();
  const buttons: LogStoreButton[] = [
    { key: 'all', label: '所有門市', filter: ALL_LOCATIONS_LOG_FILTER },
  ];
  if (login) {
    buttons.push({ key: `store:${login}`, label: login, filter: { kind: 'store', storeName: login } });
  }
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
 * 順序為可售、預購保留、退貨；重複 id 只保留最先出現的。選「所有門市」時維持傳入順序（全部地點）。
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

/**
 * 把日期篩選的 YYYY-MM-DD 當成台北營業日送給後端（startBusinessDate / endBusinessDate，皆含當日）。
 * 格式不對的那一端不送。
 */
export function businessDateBounds(
  startDate: string,
  endDate: string
): { startBusinessDate?: string; endBusinessDate?: string } {
  const start = startDate.trim();
  const end = endDate.trim();
  return {
    ...(isYmd(start) ? { startBusinessDate: start } : {}),
    ...(isYmd(end) ? { endBusinessDate: end } : {}),
  };
}

/** 今天（台北營業日）往前／往後幾天。 */
export function shiftTaipeiDays(daysOffset: number): string {
  return shiftYmd(taipeiToday(), daysOffset);
}

/**
 * 庫存異動匯出跟清單送出的查詢相同。
 * 只有「全部類型」且未勾選「含銷售 / 退貨」才送 includeCheckout=false。
 * 日期用 startBusinessDate / endBusinessDate，不改成 startDate/endDate。
 */
export function logExportParams(query: {
  category?: string;
  includeCheckout?: boolean;
  storeName?: string;
  locationId?: string;
  productId?: string;
  keyword?: string;
  startBusinessDate?: string;
  endBusinessDate?: string;
}): ExportParams {
  const allCategories = !query.category || query.category === 'all';
  return {
    category: allCategories ? undefined : query.category,
    includeCheckout: allCategories && query.includeCheckout === false ? false : undefined,
    storeName: query.storeName,
    locationId: query.locationId,
    productId: query.productId,
    keyword: query.keyword,
    startBusinessDate: query.startBusinessDate,
    endBusinessDate: query.endBusinessDate,
  };
}

export type DatePreset = 'all' | 'today' | '7d' | '30d' | 'custom';

/**
 * 異動紀錄搜尋框的關鍵字與模式。放在不會隨分頁卸載的父層，
 * 離開「庫存異動紀錄」再回來時兩者一起還原，不再依關鍵字內容推測模式。
 */
export interface PersistedLogSearch {
  keyword: string;
  mode: DualSearchMode;
  setKeyword: (keyword: string) => void;
  setMode: (mode: DualSearchMode) => void;
}

export function useInventoryLogs(enabled: boolean, persistedSearch?: PersistedLogSearch) {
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
  const [ownKeyword, setOwnKeyword] = useState<string>('');
  const [ownMode, setOwnMode] = useState<DualSearchMode>('barcode');
  const keyword = persistedSearch?.keyword ?? ownKeyword;
  const setKeyword = persistedSearch?.setKeyword ?? setOwnKeyword;
  const searchMode = persistedSearch?.mode ?? ownMode;
  const setSearchMode = persistedSearch?.setMode ?? setOwnMode;
  const [debouncedKeyword, setDebouncedKeyword] = useState<string>(() => keyword.trim());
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
    setSearchMode(searchTarget.mode);
    setCategory(searchTarget.category ?? 'all');
    setLocationId('');
    setStartDate('');
    setEndDate('');
    setDatePreset('all');
    if (searchTarget.storeName) setStoreFilter({ kind: 'store', storeName: searchTarget.storeName });
    clearSearchTarget();
  }, [searchTarget, clearSearchTarget, setKeyword, setSearchMode]);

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
    const today = taipeiToday();
    if (preset === 'all') {
      setStartDate('');
      setEndDate('');
    } else if (preset === 'today') {
      setStartDate(today);
      setEndDate(today);
    } else if (preset === '7d') {
      setStartDate(shiftTaipeiDays(-6));
      setEndDate(today);
    } else if (preset === '30d') {
      setStartDate(shiftTaipeiDays(-29));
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
    const bounds = businessDateBounds(startDate, endDate);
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
    setSearchMode('barcode');
    applyDatePreset('all');
    clearTargetProduct();
  }, [applyDatePreset, clearTargetProduct, setKeyword, setSearchMode]);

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
    searchMode,
    setSearchMode,
    startDate,
    endDate,
    datePreset,
    applyDatePreset,
    updateStartDate,
    updateEndDate,
    targetProduct,
    clearTargetProduct,
    /** 目前清單的篩選（不含分頁）。category 為 all 時仍留在這裡，呼叫端決定要不要送出。 */
    queryParams,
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

import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { hasPermission } from '@/auth/permissions';
import { storeSwitchNotice } from '@/auth/storeSwitch';
import { useSessionStore } from '@/store/sessionStore';
import { switchLoginStore } from '@/store/authStore';
import { Button } from '@/components/common/Button';
import { Input } from '@/components/common/Input';
import { Modal } from '@/components/common/Modal';
import { Spinner } from '@/components/feedback/Spinner';
import { useToastStore } from '@/components/feedback/toastStore';
import { useLocations } from '@/features/inventory/hooks/useLocations';
import { invalidateLocationCatalog } from '@/features/inventory/locationCatalog';
import { CreateLocationModal } from './components/CreateLocationModal';
import { EditLocationModal } from './components/EditLocationModal';
import { DeleteLocationModal } from './components/DeleteLocationModal';
import { WhitelistAccountsPanel } from './components/WhitelistAccountsPanel';
import type { InventoryLocationDto, LocationStockSummary } from '@/types/inventory';
import type { StoreDto } from '@/types/system';
import { locationService, systemService, isMockService } from '@/services';
import { errorMessage } from '@/auth/businessError';
import { StoreProductListPanel } from './components/StoreProductListPanel';
import { ExportsPage } from '@/features/exports/ExportsPage';
import { useUiStore } from '@/store/uiStore';
import { confirmDiscardUnsavedChanges } from '@/utils/unsavedChanges';
import { storeProductScope } from '@/types/system';

type SettingsSection = 'locations' | 'store_info' | 'store_products' | 'exports' | 'security';

interface SettingsTabConfig {
  id: SettingsSection;
  label: string;
  description: string;
}

const SETTINGS_TABS: SettingsTabConfig[] = [
  { id: 'locations', label: '庫存據點管理', description: '管理多門市、總倉與調度暫存據點' },
  { id: 'store_info', label: '門市清單管理', description: '維護門市清單與切換目前營業門市' },
  { id: 'store_products', label: '門市商品清單', description: '設定各門市販售的商品與販售範圍，所有店員都可以編輯' },
  { id: 'exports', label: '資料匯出', description: '匯出訂單、庫存、會員與門市商品清單。店員與管理員都可以使用' },
  { id: 'security', label: '使用者管理', description: '使用者管理，僅管理員可維護' },
];

export function SettingsPage() {
  const {
    userRole,
    setUserRole,
    storeName,
    stores,
    fetchStores,
    addStore,
    removeStore,
    oauthUser,
  } = useSessionStore();

  const showToast = useToastStore((s) => s.showToast);

  const canManageWhitelist = hasPermission(userRole, 'whitelist.manage');
  const canManageStores = hasPermission(userRole, 'store.manage');
  const canExport = hasPermission(userRole, 'business.access');
  const settingsSection = useUiStore((state) => state.settingsSection);
  const setSettingsSection = useUiStore((state) => state.setSettingsSection);
  const { locations, isLoading, error: locationError, reloadLocations } = useLocations();

  const [stockSummary, setStockSummary] = useState<LocationStockSummary[]>([]);
  const [productsLoading, setProductsLoading] = useState(true);
  const [productsFailed, setProductsFailed] = useState(false);
  const [storePending, setStorePending] = useState<string | null>(null);
  const [activeSection, setActiveSection] = useState<SettingsSection>('locations');
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [editingLocation, setEditingLocation] = useState<InventoryLocationDto | null>(null);
  const [deletingLocation, setDeletingLocation] = useState<InventoryLocationDto | null>(null);
  const [storeRecords, setStoreRecords] = useState<StoreDto[]>([]);
  const [newStoreInput, setNewStoreInput] = useState('');
  const [normalLocationId, setNormalLocationId] = useState('');
  const [returnedLocationId, setReturnedLocationId] = useState('');
  const [preorderLocationId, setPreorderLocationId] = useState('');
  const [editingStoreName, setEditingStoreName] = useState<string | null>(null);

  // 各據點合計由後端一次算好（GET /inventory/locations/summary），不再抓全部商品。
  const loadProducts = useCallback(async () => {
    setProductsLoading(true);
    setProductsFailed(false);
    try {
      setStockSummary(await locationService.getStockSummary());
    } catch {
      setProductsFailed(true);
    } finally {
      setProductsLoading(false);
    }
  }, []);

  // useLocations 掛載時已經讀過庫存點，這裡只補讀各據點的庫存合計。
  // 合計不擋住庫存點表格與門市清單的顯示。
  useEffect(() => {
    void loadProducts();
  }, [loadProducts]);

  useEffect(() => {
    if (settingsSection === 'exports' && canExport) {
      setActiveSection('exports');
    }
  }, [settingsSection, canExport]);

  useEffect(() => {
    if (
      (activeSection === 'security' && !canManageWhitelist) ||
      (activeSection === 'store_info' && !canManageStores) ||
      (activeSection === 'exports' && !canExport)
    ) {
      setActiveSection('locations');
    }
  }, [activeSection, canManageStores, canManageWhitelist, canExport]);

  // 各據點現有庫存統計
  const locationStockStats = useMemo(() => {
    const map: Record<string, { totalQty: number; productCount: number; hasNonZeroStock: boolean }> = {};
    stockSummary.forEach((row) => {
      map[row.locationId] = {
        totalQty: row.totalQuantity,
        productCount: row.productCount,
        hasNonZeroStock: row.hasNonZeroStock,
      };
    });
    return map;
  }, [stockSummary]);

  // 各據點依排序權重 (displayOrder) 遞增排序
  const sortedLocations = useMemo(() => {
    return [...locations].sort((a, b) => (a.displayOrder ?? 999) - (b.displayOrder ?? 999));
  }, [locations]);

  const refreshStoreRecords = useCallback(async (options?: { fresh?: boolean }) => {
    try {
      setStoreRecords(await systemService.getStores(options));
    } catch {
      setStoreRecords([]);
    }
  }, []);

  // 只有門市名單內容真的改變才重抓；同一份名單換了陣列參照不算。
  // 第一次載入（含名單從空變成有值）可以共用庫存頁剛抓過的結果；之後名單變動就直接重新查詢。
  const storeListKey = stores.join('\n');
  const previousStoreListKey = useRef<string | null>(null);
  useEffect(() => {
    const previous = previousStoreListKey.current;
    previousStoreListKey.current = storeListKey;
    void refreshStoreRecords({ fresh: Boolean(previous) });
  }, [refreshStoreRecords, storeListKey]);

  useEffect(() => {
    if (locations.length === 0) return;
    const firstId = locations[0].id;
    setNormalLocationId((current) => (locations.some((location) => location.id === current) ? current : firstId));
    // 退貨庫存點預設選系統地點「退貨品」，多數門市會共用它。
    const returnedDefault = locations.find((location) => location.systemRole === 'defective')?.id ?? firstId;
    setReturnedLocationId((current) => (locations.some((location) => location.id === current) ? current : returnedDefault));
    // 預購保留預設選系統地點「預購保留」，多數門市會共用它。
    const preorderDefault = locations.find((location) => location.systemRole === 'preorder')?.id ?? firstId;
    setPreorderLocationId((current) => (locations.some((location) => location.id === current) ? current : preorderDefault));
  }, [locations]);

  const handleDataRefresh = () => {
    reloadLocations();
    loadProducts();
    fetchStores({ fresh: true });
    void refreshStoreRecords({ fresh: true });
  };

  const refreshLocationView = useCallback(() => {
    void reloadLocations({ silent: true });
    void loadProducts();
  }, [reloadLocations, loadProducts]);

  // 門市新增處理
  const handleAddStoreSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageStores) {
      showToast('只有管理員可以使用門市清單管理', 'error');
      return;
    }
    const clean = newStoreInput.trim();
    if (!clean) {
      showToast('請輸入門市名稱', 'error');
      return;
    }
    if (!normalLocationId || !returnedLocationId || !preorderLocationId) {
      showToast('請選擇門市庫存、預購保留與退貨庫存點', 'error');
      return;
    }
    if (storePending) return;
    setStorePending('add');
    try {
      const success = await addStore({
        name: clean,
        inventoryLocationId: normalLocationId,
        returnedInventoryLocationId: returnedLocationId,
        preorderInventoryLocationId: preorderLocationId,
      });
      if (success) {
        showToast(`成功新增門市：「${clean}」`, 'success');
        setNewStoreInput('');
        invalidateLocationCatalog();
      } else {
        showToast(`門市「${clean}」已存在於清單中`, 'warning');
      }
    } finally {
      setStorePending(null);
    }
  };

  // 門市刪除處理
  const handleRemoveStore = async (name: string) => {
    if (!canManageStores) {
      showToast('只有管理員可以使用門市清單管理', 'error');
      return;
    }
    if (stores.length <= 1) {
      showToast('系統至少需保留一間門市，無法全數刪除', 'error');
      return;
    }
    if (storePending) return;
    setStorePending(`remove:${name}`);
    try {
      const success = await removeStore(name);
      if (success) {
        showToast(`已刪除門市：「${name}」`, 'info');
        invalidateLocationCatalog();
        if (!isMockService && storeName === name) {
          showToast('已刪除目前登入門市。請再選擇一間登入門市，訂單才會歸到新的門市。', 'warning', 8000);
        }
      }
    } finally {
      setStorePending(null);
    }
  };

  const visibleTabs = SETTINGS_TABS.filter((tab) => {
    if (tab.id === 'security') return canManageWhitelist;
    if (tab.id === 'store_info') return canManageStores;
    if (tab.id === 'exports') return canExport;
    return true;
  });
  const totalStockAllLocations = Object.values(locationStockStats).reduce((acc, curr) => acc + curr.totalQty, 0);
  const onlyLocation = locations.length <= 1;

  return (
    <div className="flex h-full flex-col overflow-hidden bg-zinc-950 select-none p-6 space-y-5">
      {/* 頂部功能與管理員狀態列 */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-800 pb-4">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-bold text-zinc-100 flex items-center gap-2">
              <span>系統設定</span>
            </h1>
            <span className="rounded-full bg-emerald-950 border border-emerald-700/60 px-3 py-0.5 text-xs font-semibold text-emerald-300 flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-emerald-400"></span>
              {canManageWhitelist ? '管理員' : '店員'}
            </span>
          </div>
          <p className="mt-1 text-sm text-zinc-400">
            {canManageStores
              ? '全域系統參數維護 • 庫存據點管理、門市清單與使用者管理'
              : '全域系統參數維護 • 庫存據點管理'}
          </p>
        </div>

        <div className="flex items-center gap-3">
          {isMockService && (
            <div className="flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-xs text-zinc-400">
              <span>測試角色:</span>
              <select
                value={userRole}
                onChange={(e) => setUserRole(e.target.value)}
                className="bg-transparent font-bold text-cyan-300 focus:outline-none cursor-pointer"
              >
                <option value="admin">admin (管理員)</option>
                <option value="staff">staff (一般店員)</option>
              </select>
            </div>
          )}

          <span className="text-xs text-zinc-400 font-mono">
            登入帳號: <strong className="text-cyan-300">{oauthUser?.email || '未設定'}</strong>
          </span>
        </div>
      </div>

      {/* 系統設定多模組分頁選單 (Sub-navigation Tabs) */}
      <div className="flex border-b border-zinc-800 gap-2">
        {visibleTabs.map((tab) => {
          const isCurrent = activeSection === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => {
                if (tab.id !== activeSection && !confirmDiscardUnsavedChanges()) return;
                setActiveSection(tab.id);
                setSettingsSection(tab.id === 'exports' ? 'exports' : null);
              }}
              className={`flex items-center gap-2 px-4 py-2.5 text-sm font-semibold rounded-t-xl border-t border-x transition-all ${
                isCurrent
                  ? 'border-zinc-700 bg-zinc-900 text-cyan-300 border-b-2 border-b-cyan-400 shadow-sm'
                  : 'border-transparent text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900/50'
              }`}
            >
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* 模組內容區域 */}
      <div className="flex-1 flex flex-col min-h-0">
        {/* 1. 庫存據點管理模組 (表格呈現) */}
        {activeSection === 'locations' && (
          <div className="flex-1 flex flex-col min-h-0 space-y-4">
            {/* 據點統計概況列 */}
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-4 text-sm text-zinc-400">
                <span>據點總數: {isLoading ? (
                  <span className="inline-flex items-center gap-1 align-middle text-zinc-400">
                    <Spinner size="sm" />
                    讀取中
                  </span>
                ) : locationError ? (
                  <strong className="text-rose-300">讀取失敗</strong>
                ) : (
                  <strong className="text-cyan-400 font-mono text-base font-bold">{locations.length}</strong>
                )}{isLoading || locationError ? '' : ' 個'}</span>
                <span>•</span>
                <span>全據點在庫總量: {productsLoading ? (
                  <span className="inline-flex items-center gap-1 align-middle text-zinc-400">
                    <Spinner size="sm" />
                    讀取中
                  </span>
                ) : productsFailed ? (
                  <strong className="text-rose-300">讀取失敗</strong>
                ) : (
                  <strong className="text-amber-400 font-mono text-base font-bold">{totalStockAllLocations}</strong>
                )}{productsLoading || productsFailed ? '' : ' 台'}</span>
              </div>

              <Button
                variant="primary"
                onClick={() => setIsCreateModalOpen(true)}
                className="bg-cyan-500 hover:bg-cyan-400 text-zinc-950 font-bold px-4 py-1.5 flex items-center gap-2 shadow-sm text-sm"
              >
                <span>新增庫存據點</span>
              </Button>
            </div>

            {/* 庫存據點表格 (Table View) */}
            <div className="flex-1 rounded-2xl border border-zinc-800 bg-zinc-900/50 overflow-hidden flex flex-col shadow-xl">
              {isLoading ? (
                <div className="flex h-64 items-center justify-center">
                  <Spinner />
                </div>
              ) : locationError ? (
                <div className="flex h-64 flex-col items-center justify-center gap-3 text-rose-200" role="alert">
                  <span>無法讀取庫存點。請再試一次。</span>
                  <span className="text-sm text-rose-300/80">{locationError}</span>
                  <Button size="sm" variant="secondary" onClick={() => void reloadLocations()}>
                    再試一次
                  </Button>
                </div>
              ) : locations.length === 0 ? (
                <div className="flex h-64 flex-col items-center justify-center text-zinc-500">
                  <span>目前尚未建立任何庫存據點</span>
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => setIsCreateModalOpen(true)}
                    className="mt-3 bg-cyan-500 text-zinc-950 font-bold"
                  >
                    + 建立第一個據點
                  </Button>
                </div>
              ) : (
                <div className="flex-1 overflow-y-auto">
                  <table className="w-full table-fixed text-left text-sm border-collapse">
                    <thead className="sticky top-0 z-10 border-b border-zinc-800 bg-zinc-950 text-zinc-400 font-semibold select-none">
                      <tr>
                        <th className="py-3 pl-4 pr-2 w-16 text-center">排序</th>
                        <th className="py-3 px-3">據點名稱</th>
                        <th className="py-3 px-3 w-36 text-right">現有數量</th>
                        <th className="py-3 px-3">正常商品門市</th>
                        <th className="py-3 px-3">預購保留門市</th>
                        <th className="py-3 px-3">退貨門市</th>
                        <th className="py-3 pl-3 pr-4 w-48 text-right whitespace-nowrap">管理操作</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-800/60 font-medium">
                      {sortedLocations.map((loc, index) => {
                        const stats = locationStockStats[loc.id] || { totalQty: 0, productCount: 0, hasNonZeroStock: false };
                        const hasQuantity = stats.totalQty !== 0 || stats.hasNonZeroStock;

                        return (
                          <tr
                            key={loc.id}
                            className="hover:bg-zinc-800/40 transition-colors group"
                          >
                            {/* 排序：列表中的位置。排序權重可以重複（例如兩個都設 1），所以不直接顯示權重。 */}
                            <td
                              className="py-3.5 pl-4 pr-2 text-center font-mono text-xs text-zinc-500 font-bold"
                              title={`排序權重 ${loc.displayOrder ?? 1}`}
                            >
                              #{index + 1}
                            </td>

                            {/* 據點名稱與圖示 */}
                            <td className="py-3.5 px-3">
                              <div className="flex items-center gap-3">
                                <span className="text-2xl p-1 bg-zinc-800 rounded-lg border border-zinc-700/80 min-w-[40px] text-center">
                                  {loc.icon || '📍'}
                                </span>
                                <div>
                                  <span className="font-bold text-base text-zinc-100 group-hover:text-cyan-300 transition-colors">
                                    {loc.name}
                                  </span>
                                  {loc.systemRole && (
                                    <span
                                      className="ml-2 inline-block text-[11px] font-bold bg-zinc-800 text-amber-200 border border-amber-700/60 px-1.5 rounded"
                                      title="系統庫存點：不能刪除，可以改名、改圖示"
                                    >
                                      🔒 系統
                                    </span>
                                  )}
                                  {loc.isDefault && (
                                    <span className="ml-2 inline-block text-[10px] font-bold bg-cyan-950 text-cyan-300 border border-cyan-800 px-1.5 py-0.2 rounded">
                                      預設
                                    </span>
                                  )}
                                  {loc.systemRole && (
                                    <p className="mt-0.5 text-xs text-zinc-500">不能刪除，可改名</p>
                                  )}
                                </div>
                              </div>
                            </td>

                            {/* 現有庫存數量 */}
                            <td className="py-3.5 px-3 text-right">
                              {productsLoading ? (
                                <span className="inline-flex items-center justify-end gap-2 text-zinc-400">
                                  <Spinner size="sm" />
                                  讀取中
                                </span>
                              ) : productsFailed ? (
                                <span className="text-rose-300">讀取失敗</span>
                              ) : (
                                <div className="flex flex-col items-end">
                                  <span
                                    className={`font-mono text-base font-bold ${
                                      stats.totalQty > 0 ? 'text-emerald-400' : 'text-zinc-500'
                                    }`}
                                  >
                                    {stats.totalQty} 台
                                  </span>
                                  <span className="text-xs text-zinc-500 font-mono">
                                    {stats.productCount} 項現貨商品
                                  </span>
                                </div>
                              )}
                            </td>

                            <td className="py-3.5 px-3 text-sm text-zinc-300">
                              {loc.storeNames.length > 0 ? loc.storeNames.join('、') : '—'}
                            </td>
                            <td className="py-3.5 px-3 text-sm text-zinc-300">
                              {(loc.preorderStoreNames ?? []).length > 0 ? loc.preorderStoreNames.join('、') : '—'}
                            </td>
                            <td className="py-3.5 px-3 text-sm text-zinc-300">
                              {loc.returnedStoreNames.length > 0 ? loc.returnedStoreNames.join('、') : '—'}
                            </td>
                            <td className="py-3.5 pl-3 pr-4 text-right">
                              <div className="flex items-center justify-end gap-2 whitespace-nowrap">
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  onClick={() => setEditingLocation(loc)}
                                  className="text-xs px-2.5 py-1 border-zinc-700 hover:border-cyan-500 hover:text-cyan-300 whitespace-nowrap"
                                >
                                  編輯
                                </Button>
                                <Button
                                  size="sm"
                                  variant="danger"
                                  onClick={() => setDeletingLocation(loc)}
                                  disabled={onlyLocation || Boolean(loc.systemRole)}
                                  className="text-xs px-2.5 py-1 bg-rose-950/60 hover:bg-rose-900 text-rose-300 border border-rose-800/60 whitespace-nowrap disabled:opacity-40"
                                  title={
                                    loc.systemRole
                                      ? '系統庫存點不能刪除（可以改名、改圖示）'
                                      : onlyLocation
                                        ? '至少要保留一個庫存點'
                                        : hasQuantity
                                          ? '還有數量，刪除時會被拒絕'
                                          : '刪除此庫存點'
                                  }
                                >
                                  刪除
                                </Button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {/* 2. 門市基本設定模組 (僅增刪門市清單) */}
        {activeSection === 'store_info' && canManageStores && (
          <div data-testid="store-info-scroll" className="flex-1 min-h-0 overflow-y-auto pr-1 pb-2">
            <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-6 space-y-6 max-w-2xl">
            <div>
              <h3 className="text-lg font-bold text-zinc-100 flex items-center gap-2">
                <span>門市清單管理</span>
              </h3>
              <p className="mt-1 text-xs text-zinc-400">
                新增門市時要指定既有的門市庫存、預購保留與退貨地點，可以選同一個。不會在這裡順便建立地點。
              </p>
            </div>

            <form onSubmit={handleAddStoreSubmit} className="space-y-3">
              <div>
                <label htmlFor="new-store-name" className="mb-1 block text-sm text-zinc-300">
                  門市名稱 <span className="text-rose-400">*</span>
                </label>
                <Input
                  id="new-store-name"
                  value={newStoreInput}
                  onChange={(e) => setNewStoreInput(e.target.value)}
                  placeholder="輸入新門市名稱 (例如: 台中公益店)"
                  className="font-semibold"
                  disabled={storePending !== null}
                />
              </div>
              {isLoading ? (
                <div className="flex justify-center py-4"><Spinner /></div>
              ) : locationError ? (
                <div className="rounded-xl border border-rose-900/60 bg-rose-950/30 p-4 text-sm text-rose-200" role="alert">
                  <p>無法讀取庫存點。請再試一次。</p>
                  <p className="mt-1 text-rose-300/80">{locationError}</p>
                  <Button type="button" size="sm" variant="secondary" className="mt-3" onClick={() => void reloadLocations()}>
                    再試一次
                  </Button>
                </div>
              ) : sortedLocations.length === 0 ? (
                <div className="rounded-xl border border-amber-700/50 bg-amber-950/30 p-4 text-sm text-amber-100" role="status">
                  <p>目前沒有庫存點，無法綁定門市。</p>
                  <Button type="button" size="sm" variant="secondary" className="mt-3" onClick={() => void reloadLocations()}>
                    再試一次
                  </Button>
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-3">
                  <label className="text-sm text-zinc-300">
                    門市庫存 <span className="text-rose-400">*</span>
                    <select
                      value={normalLocationId}
                      onChange={(e) => setNormalLocationId(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-zinc-100"
                    >
                      {sortedLocations.map((location) => (
                        <option key={location.id} value={location.id}>{location.name}</option>
                      ))}
                    </select>
                  </label>
                  <label className="text-sm text-zinc-300">
                    預購保留 <span className="text-rose-400">*</span>
                    <select
                      value={preorderLocationId}
                      onChange={(e) => setPreorderLocationId(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-zinc-100"
                    >
                      {sortedLocations.map((location) => (
                        <option key={`preorder-${location.id}`} value={location.id}>{location.name}</option>
                      ))}
                    </select>
                  </label>
                  <label className="text-sm text-zinc-300">
                    退貨庫存點 <span className="text-rose-400">*</span>
                    <select
                      value={returnedLocationId}
                      onChange={(e) => setReturnedLocationId(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-zinc-100"
                    >
                      {sortedLocations.map((location) => (
                        <option key={`returned-${location.id}`} value={location.id}>{location.name}</option>
                      ))}
                    </select>
                  </label>
                </div>
              )}
              <p className="text-xs text-zinc-500">可以選同一個庫存點。預購取貨的商品從「預購保留」扣。</p>
              <Button
                type="submit"
                variant="primary"
                loading={storePending === 'add'}
                disabled={storePending !== null || isLoading || !!locationError || sortedLocations.length === 0}
                className="bg-cyan-500 hover:bg-cyan-400 text-zinc-950 font-bold px-4"
              >
                {storePending === 'add' ? '新增中...' : '新增門市'}
              </Button>
            </form>

            {/* 門市清單列表 */}
            <div className="rounded-xl border border-zinc-800 bg-zinc-950 overflow-hidden divide-y divide-zinc-800/80">
              {(storeRecords.length > 0 ? storeRecords : stores.map((name) => ({ name }) as StoreDto)).map((store) => {
                const isCurrent = storeName === store.name;
                return (
                  <div
                    key={store.name}
                    className="flex items-center justify-between p-3.5 hover:bg-zinc-900/60 transition-colors"
                  >
                    <div className="flex items-center gap-3">
                      <div>
                        <span className="font-bold text-zinc-100 text-base">{store.name}</span>
                        {store.inventoryLocationName && (
                          <p className="mt-1 text-xs text-zinc-400">
                            門市庫存：{store.inventoryLocationName}　預購保留：{store.preorderInventoryLocationName ?? '—'}　退貨：{store.returnedInventoryLocationName}
                            　販售：{storeProductScope(store) === 'list' ? '只販售清單商品' : '全部商品'}
                          </p>
                        )}
                        {isCurrent && (
                          <span className="ml-2 inline-block text-[11px] font-bold bg-emerald-950 text-emerald-300 border border-emerald-800 px-2 py-0.5 rounded-full">
                            ● 目前登入門市
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {!isCurrent && (
                        <Button
                          size="sm"
                          variant="secondary"
                          loading={storePending === `switch:${store.name}`}
                          disabled={storePending !== null && storePending !== `switch:${store.name}`}
                          onClick={() => {
                            if (storePending) return;
                            setStorePending(`switch:${store.name}`);
                            void (async () => {
                              try {
                                const result = await switchLoginStore(store.name);
                                if (!result.ok) {
                                  showToast(result.message, 'error');
                                  return;
                                }
                                if (result.cartItemCount > 0) showToast(storeSwitchNotice(store.name), 'warning', 8000);
                                else showToast(`已切換目前登入門市為「${store.name}」`, 'info');
                              } finally {
                                setStorePending(null);
                              }
                            })();
                          }}
                          className="text-xs px-2.5 py-1 border-zinc-700 hover:border-emerald-500 hover:text-emerald-300"
                        >
                          {storePending === `switch:${store.name}` ? '切換中...' : '設為登入門市'}
                        </Button>
                      )}

                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => setEditingStoreName(editingStoreName === store.name ? null : store.name)}
                        className="text-xs px-2.5 py-1"
                      >
                        改綁
                      </Button>
                      <Button
                        size="sm"
                        variant="danger"
                        onClick={() => handleRemoveStore(store.name)}
                        loading={storePending === `remove:${store.name}`}
                        disabled={stores.length <= 1 || (storePending !== null && storePending !== `remove:${store.name}`)}
                        className="text-xs px-2.5 py-1 bg-rose-950/60 hover:bg-rose-900 text-rose-300 border border-rose-800/60"
                        title={stores.length <= 1 ? '至少需保留一間門市' : `刪除門市「${store.name}」`}
                      >
                        {storePending === `remove:${store.name}` ? '刪除中...' : '刪除'}
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
          </div>
        )}

        {activeSection === 'store_products' && (
          <div data-testid="store-products-scroll" className="flex-1 min-h-0 overflow-y-auto pr-1 pb-2">
            <StoreProductListPanel currentStoreName={storeName} />
          </div>
        )}

        {activeSection === 'exports' && canExport && (
          <div data-testid="settings-exports" className="flex-1 min-h-0 overflow-y-auto pr-1 pb-2">
            <ExportsPage />
          </div>
        )}

        {activeSection === 'security' && canManageWhitelist && (
          <div data-testid="security-accounts-scroll" className="flex-1 min-h-0 overflow-y-auto pr-1 pb-2">
            <WhitelistAccountsPanel actorEmail={oauthUser.email || ''} actorRole={userRole} />
          </div>
        )}
      </div>

      {/* 新增地點彈窗 */}
      <CreateLocationModal
        open={isCreateModalOpen}
        onClose={() => setIsCreateModalOpen(false)}
        onSuccess={handleDataRefresh}
        existingLocations={locations}
      />

      {/* 編輯地點彈窗 */}
      <EditLocationModal
        location={editingLocation}
        onClose={() => setEditingLocation(null)}
        onSuccess={handleDataRefresh}
      />

      {/* 刪除地點與庫存轉移彈窗 */}
      <DeleteLocationModal
        location={deletingLocation}
        onClose={() => setDeletingLocation(null)}
        onSuccess={handleDataRefresh}
        onRefresh={refreshLocationView}
      />
      {editingStoreName && (
        <StoreRebindForm
          storeName={editingStoreName}
          locations={sortedLocations}
          locationError={locationError}
          current={storeRecords.find((store) => store.name === editingStoreName)}
          onClose={() => setEditingStoreName(null)}
          onRetry={() => void reloadLocations()}
          onSaved={() => {
            setEditingStoreName(null);
            void refreshStoreRecords();
            invalidateLocationCatalog();
          }}
        />
      )}
    </div>
  );
}

function StoreRebindForm({
  storeName,
  locations,
  locationError,
  current,
  onClose,
  onSaved,
  onRetry,
}: {
  storeName: string;
  locations: InventoryLocationDto[];
  locationError: string | null;
  current?: StoreDto;
  onClose: () => void;
  onSaved: () => void;
  onRetry: () => void;
}) {
  const showToast = useToastStore((state) => state.showToast);
  const [normalId, setNormalId] = useState(current?.inventoryLocationId ?? locations[0]?.id ?? '');
  const [returnedId, setReturnedId] = useState(current?.returnedInventoryLocationId ?? current?.inventoryLocationId ?? locations[0]?.id ?? '');
  const [preorderId, setPreorderId] = useState(
    current?.preorderInventoryLocationId ?? locations.find((location) => location.systemRole === 'preorder')?.id ?? locations[0]?.id ?? ''
  );
  const [saving, setSaving] = useState(false);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    try {
      await systemService.rebindStore(storeName, {
        inventoryLocationId: normalId,
        returnedInventoryLocationId: returnedId,
        preorderInventoryLocationId: preorderId,
      });
      showToast(`已更新「${storeName}」的庫存點`, 'success');
      onSaved();
    } catch (err) {
      showToast(errorMessage(err, '改綁失敗'), 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open onClose={onClose} title={`改綁門市：${storeName}`}>
      <form onSubmit={(event) => void save(event)} className="space-y-3 text-sm text-zinc-200">
        <p>三個庫存點都必填，可以選同一個。不會移動已經入帳的數量。</p>
        {locations.length === 0 ? (
          <div className={`rounded-xl border p-4 ${locationError ? 'border-rose-900/60 bg-rose-950/30 text-rose-200' : 'border-amber-700/50 bg-amber-950/30 text-amber-100'}`} role={locationError ? 'alert' : 'status'}>
            <p>{locationError ? '無法讀取庫存點。請再試一次。' : '目前沒有庫存點，無法改綁。'}</p>
            {locationError && <p className="mt-1 text-sm text-rose-300/80">{locationError}</p>}
            <div className="mt-3 flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={onClose}>取消</Button>
              <Button type="button" variant="secondary" onClick={onRetry}>再試一次</Button>
            </div>
          </div>
        ) : (
        <>
        <label className="block">
          門市庫存 <span className="text-rose-400">*</span>
          <select value={normalId} onChange={(event) => setNormalId(event.target.value)} className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2">
            {locations.map((location) => (
              <option key={location.id} value={location.id}>{location.name}</option>
            ))}
          </select>
        </label>
        <label className="block">
          預購保留 <span className="text-rose-400">*</span>
          <select value={preorderId} onChange={(event) => setPreorderId(event.target.value)} className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2">
            {locations.map((location) => (
              <option key={`p-${location.id}`} value={location.id}>{location.name}</option>
            ))}
          </select>
        </label>
        <label className="block">
          退貨庫存點 <span className="text-rose-400">*</span>
          <select value={returnedId} onChange={(event) => setReturnedId(event.target.value)} className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2">
            {locations.map((location) => (
              <option key={`r-${location.id}`} value={location.id}>{location.name}</option>
            ))}
          </select>
        </label>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose} disabled={saving}>取消</Button>
          <Button type="submit" variant="primary" disabled={saving || locations.length === 0 || !normalId || !returnedId || !preorderId}>儲存綁定</Button>
        </div>
        </>
        )}
      </form>
    </Modal>
  );
}

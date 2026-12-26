import { create } from 'zustand';
import type { CartItem } from './cartStore';
import type { DualSearchMode } from '@/components/common/BarcodeTextSearchInput';
import { getHashFromState, type SettingsSectionRoute } from '@/utils/hashRouter';
import { confirmDiscardUnsavedChanges } from '@/utils/unsavedChanges';

export type ActiveTab = 'checkout' | 'inventory' | 'customers' | 'settings' | 'reports';
export type InventorySubTab = 'products' | 'logs';
export type ReportsSubTab = 'daily' | 'monthly' | 'points' | 'points-monthly';

export interface InventoryLogProductTarget {
  id: string;
  sku: string;
  name: string;
}

/** 從別的畫面跳到庫存異動紀錄並帶入篩選（例如匯入完成後看那張匯入單）。 */
export interface InventoryLogSearchTarget {
  keyword: string;
  /** 搜尋框模式。與 keyword 一起帶入，回到分頁時原樣還原，不依字元推測。 */
  mode: DualSearchMode;
  category?: 'import';
  storeName?: string;
}

interface UiStore {
  activeTab: ActiveTab | null;
  inventorySubTab: InventorySubTab;
  reportsSubTab: ReportsSubTab;
  settingsSection: SettingsSectionRoute;
  inventoryLogProduct: InventoryLogProductTarget | null;
  inventoryLogSearch: InventoryLogSearchTarget | null;
  isSidebarCollapsed: boolean;
  isManualPriceModalOpen: boolean;
  isPaymentModalOpen: boolean;
  isStockTransferModalOpen: boolean;
  isProductCreateModalOpen: boolean;
  productCreateKeyword: string;
  /** 結帳搜尋帶過來的模式。barcode 填國際條碼；text 沿用品名＋貨號。null 表示不是從搜尋帶入。 */
  productCreateMode: DualSearchMode | null;
  selectedCustomerId: string | null;
  currentEditingCartItem: CartItem | null;

  toggleSidebar: () => void;
  setActiveTab: (tab: ActiveTab | null) => void;
  setInventorySubTab: (subTab: InventorySubTab) => void;
  setReportsSubTab: (subTab: ReportsSubTab) => void;
  navigateToProductLogs: (product: InventoryLogProductTarget) => void;
  clearInventoryLogProduct: () => void;
  navigateToInventoryLog: (target: InventoryLogSearchTarget) => void;
  clearInventoryLogSearch: () => void;
  navigateToCustomer: (customerId: string) => void;
  setSelectedCustomerId: (id: string | null) => void;
  setSettingsSection: (section: SettingsSectionRoute) => void;
  syncStateFromHash: (
    tab: ActiveTab | null,
    customerId: string | null,
    inventorySubTab?: InventorySubTab,
    settingsSection?: SettingsSectionRoute,
    reportsSubTab?: ReportsSubTab
  ) => void;
  openManualPriceModal: (item: CartItem) => void;
  closeManualPriceModal: () => void;
  openPaymentModal: () => void;
  closePaymentModal: () => void;
  openStockTransferModal: () => void;
  closeStockTransferModal: () => void;
  openProductCreateModal: (keyword: string, mode: DualSearchMode) => void;
  closeProductCreateModal: () => void;
  closeAllOverlays: () => void;
}

function syncHashWithState(
  activeTab: ActiveTab | null,
  selectedCustomerId: string | null,
  inventorySubTab: InventorySubTab = 'products',
  settingsSection: SettingsSectionRoute = null,
  reportsSubTab: ReportsSubTab = 'daily'
) {
  if (typeof window === 'undefined') return;
  const targetHash = getHashFromState(activeTab, selectedCustomerId, inventorySubTab, settingsSection, reportsSubTab);
  if (window.location.hash !== targetHash) {
    window.location.hash = targetHash;
  }
}

export const useUiStore = create<UiStore>((set) => ({
  activeTab: null,
  inventorySubTab: 'products',
  reportsSubTab: 'daily',
  settingsSection: null,
  inventoryLogProduct: null,
  inventoryLogSearch: null,
  isSidebarCollapsed: false,
  isManualPriceModalOpen: false,
  isPaymentModalOpen: false,
  isStockTransferModalOpen: false,
  isProductCreateModalOpen: false,
  productCreateKeyword: '',
  productCreateMode: null,
  selectedCustomerId: null,
  currentEditingCartItem: null,

  toggleSidebar: () => set((state) => ({ isSidebarCollapsed: !state.isSidebarCollapsed })),
  setActiveTab: (tab) =>
    set((state) => {
      // 有未存檔變更時先確認；取消就留在原頁。
      if (tab !== state.activeTab && !confirmDiscardUnsavedChanges()) {
        return state;
      }
      const customerId = tab === 'customers' ? state.selectedCustomerId : null;
      const subTab = tab === 'inventory' ? state.inventorySubTab : 'products';
      const reportsSubTab = tab === 'reports' ? state.reportsSubTab : 'daily';
      syncHashWithState(tab, customerId, subTab, null, reportsSubTab);
      return {
        activeTab: tab,
        settingsSection: null,
        isSidebarCollapsed: tab !== null,
      };
    }),
  setInventorySubTab: (subTab) =>
    set((state) => {
      if (state.activeTab === 'inventory') {
        syncHashWithState('inventory', null, subTab, null, state.reportsSubTab);
      }
      return { inventorySubTab: subTab };
    }),
  setReportsSubTab: (subTab) =>
    set((state) => {
      if (state.activeTab === 'reports') {
        syncHashWithState('reports', null, 'products', null, subTab);
      }
      return { reportsSubTab: subTab };
    }),
  navigateToProductLogs: (product) =>
    set((state) => {
      if (state.activeTab !== 'inventory' && !confirmDiscardUnsavedChanges()) {
        return state;
      }
      syncHashWithState('inventory', null, 'logs');
      return {
        activeTab: 'inventory',
        inventorySubTab: 'logs',
        inventoryLogProduct: { id: product.id, sku: product.sku, name: product.name },
        isSidebarCollapsed: true,
      };
    }),
  clearInventoryLogProduct: () => set({ inventoryLogProduct: null }),
  navigateToInventoryLog: (target) =>
    set((state) => {
      if (state.activeTab !== 'inventory' && !confirmDiscardUnsavedChanges()) {
        return state;
      }
      syncHashWithState('inventory', null, 'logs');
      return {
        activeTab: 'inventory',
        inventorySubTab: 'logs',
        inventoryLogProduct: null,
        inventoryLogSearch: { ...target },
        isSidebarCollapsed: true,
      };
    }),
  clearInventoryLogSearch: () => set({ inventoryLogSearch: null }),
  navigateToCustomer: (customerId) =>
    set((state) => {
      if (state.activeTab !== 'customers' && !confirmDiscardUnsavedChanges()) {
        return state;
      }
      syncHashWithState('customers', customerId);
      return {
        activeTab: 'customers',
        selectedCustomerId: customerId,
        isSidebarCollapsed: true,
      };
    }),
  setSelectedCustomerId: (id) =>
    set((state) => {
      if (state.activeTab === 'customers') {
        syncHashWithState('customers', id);
      }
      return { selectedCustomerId: id };
    }),
  setSettingsSection: (section) =>
    set(() => {
      syncHashWithState('settings', null, 'products', section);
      return { activeTab: 'settings', settingsSection: section };
    }),
  syncStateFromHash: (tab, customerId, inventorySubTab = 'products', settingsSection = null, reportsSubTab = 'daily') =>
    set((state) => {
      const nextSection = tab === 'settings' ? settingsSection : null;
      const nextReports = tab === 'reports' ? reportsSubTab : state.reportsSubTab;
      if (
        state.activeTab === tab &&
        state.selectedCustomerId === customerId &&
        state.inventorySubTab === inventorySubTab &&
        state.settingsSection === nextSection &&
        state.reportsSubTab === nextReports
      ) {
        return state;
      }
      // 瀏覽器返回 / 手動改網址：有未存檔變更且使用者取消時，把網址改回目前頁面。
      if (tab !== state.activeTab && !confirmDiscardUnsavedChanges()) {
        syncHashWithState(state.activeTab, state.selectedCustomerId, state.inventorySubTab, state.settingsSection, state.reportsSubTab);
        return state;
      }
      return {
        activeTab: tab,
        selectedCustomerId: customerId,
        inventorySubTab,
        settingsSection: nextSection,
        reportsSubTab: nextReports,
        isSidebarCollapsed: tab !== null,
      };
    }),
  openManualPriceModal: (item) => set({ isManualPriceModalOpen: true, currentEditingCartItem: item }),
  closeManualPriceModal: () => set({ isManualPriceModalOpen: false, currentEditingCartItem: null }),
  openPaymentModal: () => set({ isPaymentModalOpen: true }),
  closePaymentModal: () => set({ isPaymentModalOpen: false }),
  openStockTransferModal: () => set({ isStockTransferModalOpen: true }),
  closeStockTransferModal: () => set({ isStockTransferModalOpen: false }),
  openProductCreateModal: (keyword: string, mode: DualSearchMode) =>
    set({
      isProductCreateModalOpen: true,
      productCreateKeyword: keyword.trim(),
      productCreateMode: mode,
    }),
  closeProductCreateModal: () =>
    set({ isProductCreateModalOpen: false, productCreateKeyword: '', productCreateMode: null }),
  closeAllOverlays: () =>
    set({
      isManualPriceModalOpen: false,
      isPaymentModalOpen: false,
      isStockTransferModalOpen: false,
      isProductCreateModalOpen: false,
      productCreateKeyword: '',
      productCreateMode: null,
      currentEditingCartItem: null,
    }),
}));

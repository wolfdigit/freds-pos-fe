import type { Permission } from '@/auth/permissions';
import { hasPermission } from '@/auth/permissions';
import { businessDateBounds, logExportParams } from '@/features/inventory/hooks/useInventoryLogs';
import type { ExportParams } from '@/services/export/downloadExport';
import type { PaymentMethodType } from '@/types/checkout';
import type { VipTier } from '@/types/customer';
import type { InventoryLogCategoryFilter } from '@/types/inventory';
import { isYmd } from '@/utils/date';

/** 資料匯出頁的篩選。各卡片各自一份，對應清單 API 已有的查詢參數。 */
export interface ExportFilterState {
  /** 空白 = 全部門市（訂單、日報、庫存異動不送 storeName）。 */
  storeName: string;
  /** 銷售訂單／訂單明細／每日報表：單一台北營業日，空白不送。 */
  businessDate: string;
  /** 庫存異動：含起迄的台北營業日。 */
  startDate: string;
  endDate: string;
  /** login = 登入門市（不送參數）；all = 全部商品；其餘是門市名稱。 */
  productScope: string;
  storeProductName: string;
  logCategory: InventoryLogCategoryFilter;
  includeCheckout: boolean;
  paymentMethod: PaymentMethodType | 'all';
  vipTier: VipTier | 'ALL';
  keyword: string;
}

export interface ExportDefinition {
  id: string;
  title: string;
  description: string;
  /** 跟該清單同一支 API 的權限。目前這些清單都是業務帳號（店員與管理員）。 */
  permission: Permission;
  fallbackFilename: string;
  path: (state: ExportFilterState) => string;
  params: (state: ExportFilterState) => ExportParams;
  filters: Array<
    | 'store'
    | 'businessDate'
    | 'dateRange'
    | 'productStore'
    | 'storeProduct'
    | 'logType'
    | 'includeCheckout'
    | 'keyword'
    | 'paymentMethod'
    | 'vipTier'
  >;
}

export function defaultExportFilters(loginStoreName: string): ExportFilterState {
  const login = loginStoreName.trim();
  return {
    storeName: login,
    businessDate: '',
    startDate: '',
    endDate: '',
    productScope: login ? 'login' : 'all',
    storeProductName: login,
    logCategory: 'all',
    includeCheckout: false,
    paymentMethod: 'all',
    vipTier: 'ALL',
    keyword: '',
  };
}

function orderParams(state: ExportFilterState, detail: boolean): ExportParams {
  return {
    ...(isYmd(state.businessDate) ? { businessDate: state.businessDate } : {}),
    storeName: state.storeName.trim() || undefined,
    detail: detail ? true : undefined,
  };
}

/** 每日報表跟日報頁同一組日期：單一 businessDate，另帶 paymentMethod。 */
function dailyReportParams(state: ExportFilterState): ExportParams {
  return {
    ...(isYmd(state.businessDate) ? { businessDate: state.businessDate } : {}),
    storeName: state.storeName.trim() || undefined,
    paymentMethod: state.paymentMethod,
  };
}

function productParams(state: ExportFilterState): ExportParams {
  if (state.productScope === 'all') return { allProducts: true };
  if (state.productScope === 'login' || !state.productScope.trim()) return {};
  return { storeName: state.productScope.trim() };
}

function logParams(state: ExportFilterState): ExportParams {
  return logExportParams({
    category: state.logCategory,
    includeCheckout: state.includeCheckout,
    storeName: state.storeName.trim() || undefined,
    ...businessDateBounds(state.startDate, state.endDate),
  });
}

export const EXPORT_DEFINITIONS: ExportDefinition[] = [
  {
    id: 'orders',
    title: '銷售訂單',
    description: '一列一張結帳訂單。可選門市與日期。',
    permission: 'business.access',
    fallbackFilename: 'orders.csv',
    path: () => '/checkout/orders/export',
    params: (state) => orderParams(state, false),
    filters: ['store', 'businessDate'],
  },
  {
    id: 'order-details',
    title: '訂單明細',
    description: '一列一個品項。門市與日期跟銷售訂單相同。',
    permission: 'business.access',
    fallbackFilename: 'order-details.csv',
    path: () => '/checkout/orders/export',
    params: (state) => orderParams(state, true),
    filters: ['store', 'businessDate'],
  },
  {
    id: 'products',
    title: '商品庫存',
    description: '登入門市、其他門市，或全部商品。',
    permission: 'business.access',
    fallbackFilename: 'products.csv',
    path: () => '/products/export',
    params: productParams,
    filters: ['productStore'],
  },
  {
    id: 'inventory-logs',
    title: '庫存異動紀錄',
    description: '可選異動類型、是否含銷售／退貨、門市與日期。',
    permission: 'business.access',
    fallbackFilename: 'inventory-logs.csv',
    path: () => '/inventory/logs/export',
    params: logParams,
    filters: ['store', 'dateRange', 'logType', 'includeCheckout'],
  },
  {
    id: 'daily-report',
    title: '每日報表',
    description: '跟日報頁相同：一個台北營業日、門市，以及付款方式。',
    permission: 'business.access',
    fallbackFilename: 'daily-report.csv',
    path: () => '/checkout/reports/daily/export',
    params: dailyReportParams,
    filters: ['store', 'businessDate', 'paymentMethod'],
  },
  {
    id: 'customers',
    title: '會員清單',
    description: '可依電話、姓名或信箱搜尋，也可選會員等級。空白代表全部。',
    permission: 'business.access',
    fallbackFilename: 'customers.csv',
    path: () => '/customers/export',
    params: (state) => ({
      keyword: state.keyword.trim() || undefined,
      vipTier: state.vipTier !== 'ALL' ? state.vipTier : undefined,
    }),
    filters: ['keyword', 'vipTier'],
  },
  {
    id: 'store-products',
    title: '門市商品清單',
    description: '匯出所選門市的商品清單。',
    permission: 'business.access',
    fallbackFilename: 'store-products.csv',
    path: (state) => `/system/stores/${encodeURIComponent(state.storeProductName)}/products/export`,
    params: () => ({}),
    filters: ['storeProduct'],
  },
];

export function exportsForRole(role: string | null | undefined): ExportDefinition[] {
  return EXPORT_DEFINITIONS.filter((item) => hasPermission(role, item.permission));
}

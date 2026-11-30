/** 匯入門市商品清單（POST /system/stores/{storeName}/products/import）。 */

export type ImportCell = number | string | null;

export interface StoreProductImportRow {
  /** Excel 原始列號（表頭是第 1 列）。 */
  rowNumber: number;
  sku: ImportCell;
  name: ImportCell;
  listPrice: ImportCell;
  barcode: ImportCell;
  /** 類別對照後的最終品牌。 */
  brand: ImportCell;
  /** 1 / 0；空白視為 1。 */
  isInventory: ImportCell;
  quantity: ImportCell;
  overwrite?: boolean | null;
  /** 前端解析問題（查無商品「X」、公式沒有計算結果），後端一律當這一列的錯誤。 */
  parseErrors?: string[];
}

export interface StoreProductImportRequest {
  dryRun: boolean;
  fileName?: string;
  overwriteExisting?: boolean;
  rows: StoreProductImportRow[];
}

export type StoreProductImportAction = 'create' | 'update' | 'unchanged' | 'skip' | 'error';
export type StoreProductImportDiffField = 'name' | 'listPrice' | 'brand' | 'barcode';

export interface StoreProductImportExisting {
  productId: string;
  sku: string;
  name: string;
  listPrice: number;
  brand: string;
  barcode: string;
}

export interface StoreProductImportRowResult {
  rowNumber: number;
  sku?: string | null;
  name?: string | null;
  brand?: string | null;
  barcode?: string | null;
  listPrice?: number | null;
  action: StoreProductImportAction;
  productId?: string | null;
  existing?: StoreProductImportExisting | null;
  diffs: StoreProductImportDiffField[];
  overwrite: boolean;
  inListBefore: boolean;
  isInventory: boolean;
  quantity: number;
  oldQty?: number | null;
  newQty?: number | null;
  errors: string[];
  warnings: string[];
}

export interface StoreProductImportSummary {
  totalRows: number;
  created: number;
  updated: number;
  unchanged: number;
  skipped: number;
  errorRows: number;
  warningRows: number;
  listAdded: number;
  stockRows: number;
  totalQuantity: number;
}

export interface StoreProductImportBrand {
  brand: string;
  exists: boolean;
  /** 寫法相近（不分大小寫、忽略空白符號、互相包含）的既有品牌。 */
  suggestions: string[];
}

export interface StoreProductImportResult {
  storeName: string;
  locationId: string;
  locationName: string;
  dryRun: boolean;
  committed: boolean;
  fileName?: string | null;
  overwriteExisting: boolean;
  productScopeBefore: 'all' | 'list';
  productScopeAfter: 'all' | 'list';
  logId?: string | null;
  summary: StoreProductImportSummary;
  brands: StoreProductImportBrand[];
  rows: StoreProductImportRowResult[];
}

export const STORE_PRODUCT_IMPORT_MAX_ROWS = 5000;

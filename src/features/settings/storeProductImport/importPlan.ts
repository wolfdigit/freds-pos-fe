import type {
  StoreProductImportRow,
  StoreProductImportRowResult,
} from '@/types/storeProductImport';
import type { ParsedProductRow } from './workbookParser';
import { compareCategoryIds } from './workbookParser';

export interface CategoryMappingRow {
  categoryId: string;
  /** 類別檔裡的名稱（沒有類別檔或沒填時為空字串）。 */
  fileName: string;
  /** 最終品牌（可編輯，預設 = 類別名稱）。 */
  brand: string;
  /** 檔案裡用到這個類別的商品列數。 */
  rowCount: number;
}

/** 依商品列用到的類別編號建立對照表；品牌預設 = 類別名稱，保留使用者已改過的值。 */
export function buildCategoryMapping(
  rows: ParsedProductRow[],
  categories: Map<string, string>,
  previous: CategoryMappingRow[] = []
): CategoryMappingRow[] {
  const counts = new Map<string, number>();
  rows.forEach((row) => {
    if (row.categoryId) counts.set(row.categoryId, (counts.get(row.categoryId) ?? 0) + 1);
  });
  const prev = new Map(previous.map((row) => [row.categoryId, row]));
  return [...counts.keys()].sort(compareCategoryIds).map((categoryId) => {
    const fileName = categories.get(categoryId) ?? '';
    const old = prev.get(categoryId);
    const keepOld = old && old.brand !== old.fileName;
    return {
      categoryId,
      fileName,
      brand: keepOld ? old.brand : fileName,
      rowCount: counts.get(categoryId) ?? 0,
    };
  });
}

/**
 * 還沒填品牌的類別。
 * 若傳入 `requiredCategoryIds`（例如有新建商品用到的類別集合），則只列出其中尚未填品牌的類別；
 * 僅既有商品用到的類別允許留空（後端會沿用既有商品原本的品牌）。
 */
export function unmappedCategories(
  mapping: CategoryMappingRow[],
  requiredCategoryIds?: ReadonlySet<string>
): string[] {
  return mapping
    .filter((row) => !row.brand.trim() && (!requiredCategoryIds || requiredCategoryIds.has(row.categoryId)))
    .map((row) => row.categoryId);
}

export function toImportRows(rows: ParsedProductRow[], mapping: CategoryMappingRow[]): StoreProductImportRow[] {
  const brands = new Map(mapping.map((row) => [row.categoryId, row.brand.trim()]));
  return rows.map((row) => ({
    rowNumber: row.rowNumber,
    sku: row.sku,
    name: row.name,
    listPrice: row.listPrice,
    barcode: row.barcode,
    brand: row.brand?.trim() || (row.categoryId && brands.get(row.categoryId)) || null,
    isInventory: row.isInventory,
    quantity: row.quantity,
    parseErrors: row.parseErrors.length ? row.parseErrors : undefined,
  }));
}

const ACTION_LABEL: Record<StoreProductImportRowResult['action'], string> = {
  create: '新建',
  update: '更新',
  unchanged: '既有（不覆蓋）',
  skip: '略過',
  error: '錯誤',
};

export function actionLabel(row: StoreProductImportRowResult): string {
  if (row.action === 'unchanged' && row.diffs.length === 0) return '既有';
  return ACTION_LABEL[row.action];
}

function csvCell(value: unknown): string {
  const text = value === null || value === undefined ? '' : String(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** 錯誤報告 CSV（有 BOM，Excel 直接開不會亂碼）：只列有錯誤或警告的列。 */
export function importIssuesCsv(rows: StoreProductImportRowResult[]): string {
  const lines = [['列號', '商品編號', '商品名稱', '狀態', '錯誤', '警告'].join(',')];
  rows
    .filter((row) => row.errors.length || row.warnings.length)
    .forEach((row) => {
      lines.push(
        [row.rowNumber, row.sku, row.name, actionLabel(row), row.errors.join('；'), row.warnings.join('；')]
          .map(csvCell)
          .join(',')
      );
    });
  return '\ufeff' + lines.join('\r\n') + '\r\n';
}

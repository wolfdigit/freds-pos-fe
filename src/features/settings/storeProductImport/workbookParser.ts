/**
 * 解析 POS 廠商的商品建檔 Excel（例：商品資料-台南.xlsx 的「建檔」工作表）與類別對照檔（「data」工作表）。
 * 一律依表頭名稱找欄位，不看欄位字母；隱藏欄、售價2–6、成本、稅等欄位都忽略。
 * 這裡只處理已讀出的儲存格（SheetGrid），讀檔用 readWorkbook.ts（延遲載入 SheetJS）。
 */

/** 一個儲存格：v 是值（公式為快取的計算結果），f 是公式，w 是 Excel 顯示文字。 */
export interface GridCell {
  /** SheetJS 型別：'e' 是錯誤值（#N/A 等）。 */
  t?: string;
  v?: unknown;
  f?: string;
  w?: string;
}

export interface SheetGrid {
  name: string;
  /** rows[0] 是 Excel 第 1 列。 */
  rows: Array<Array<GridCell | null | undefined>>;
}

export interface ParsedProductRow {
  rowNumber: number;
  categoryId: string | null;
  sku: string | null;
  name: string | null;
  listPrice: number | string | null;
  barcode: string | null;
  /** 商品列上的品牌。沒有這個欄位時為 null，改由類別對照決定。 */
  brand: string | null;
  isInventory: number | string | null;
  quantity: number | string | null;
  parseErrors: string[];
}

export interface ParsedProductSheet {
  sheetName: string;
  rows: ParsedProductRow[];
  /** 沒有商品編號、也沒有其他內容的範本列（只預填類別、稅、是否庫存）。 */
  skippedTemplateRows: number;
  missingHeaders: string[];
  /** 找到的欄位：key → 表頭文字。 */
  columns: Partial<Record<ProductColumnKey, string>>;
}

export type ProductColumnKey =
  | 'category'
  | 'sku'
  | 'name'
  | 'listPrice'
  | 'barcode'
  | 'brand'
  | 'isInventory'
  | 'quantity';

/** 表頭比對時去掉空白、全形括號轉半形。 */
export function normalizeHeader(value: unknown): string {
  return String(value ?? '')
    .replace(/[\s\u3000]+/g, '')
    .replace(/（/g, '(')
    .replace(/）/g, ')')
    .trim();
}

interface ColumnRule {
  label: string;
  exact: string[];
  prefix: string[];
  exclude?: string[];
  required: boolean;
}

const COLUMN_RULES: Record<ProductColumnKey, ColumnRule> = {
  category: { label: '類別編號', exact: ['類別編號'], prefix: ['類別編號', '類別'], required: false },
  sku: { label: '商品編號', exact: ['商品編號'], prefix: ['商品編號', '貨號'], exclude: ['主商品編號'], required: true },
  name: { label: '商品名稱', exact: ['商品名稱'], prefix: ['商品名稱', '品名'], required: true },
  // 廠商範本是「售價1」，售價2–6 忽略。
  listPrice: { label: '售價1', exact: ['售價1', '售價'], prefix: ['售價1', '零售價'], required: true },
  barcode: { label: '條碼', exact: ['條碼', '國際條碼'], prefix: [], exclude: ['條碼2', '條碼3', '廠商條碼'], required: true },
  brand: { label: '品牌', exact: ['品牌', '廠牌'], prefix: [], required: false },
  isInventory: { label: '是否庫存', exact: ['是否庫存'], prefix: ['是否庫存'], required: false },
  quantity: { label: '庫存量', exact: ['庫存量'], prefix: ['庫存量', '庫存數量'], exclude: ['會員庫存'], required: false },
};

export function findColumn(headers: string[], key: ProductColumnKey): number {
  const rule = COLUMN_RULES[key];
  const normalized = headers.map(normalizeHeader);
  const allowed = (h: string) => !(rule.exclude ?? []).some((ex) => h.startsWith(ex));
  for (const name of rule.exact) {
    const idx = normalized.findIndex((h) => h === name && allowed(h));
    if (idx >= 0) return idx;
  }
  for (const name of rule.prefix) {
    const idx = normalized.findIndex((h) => h.startsWith(name) && allowed(h));
    if (idx >= 0) return idx;
  }
  return -1;
}

function headerRow(sheet: SheetGrid): string[] {
  return (sheet.rows[0] ?? []).map((cell) => (cell ? String(cell.v ?? cell.w ?? '') : ''));
}

export function isProductSheet(sheet: SheetGrid): boolean {
  return findColumn(headerRow(sheet), 'sku') >= 0;
}

export function isCategorySheet(sheet: SheetGrid): boolean {
  const headers = headerRow(sheet).map(normalizeHeader);
  return headers.includes('類別編號') && headers.includes('類別名稱');
}

/** 工作表「建檔」優先，否則第一個表頭有「商品編號」的工作表。 */
export function pickProductSheet(sheets: SheetGrid[]): SheetGrid | null {
  return (
    sheets.find((sheet) => normalizeHeader(sheet.name) === '建檔' && isProductSheet(sheet)) ??
    sheets.find((sheet) => isProductSheet(sheet) && !isCategorySheet(sheet)) ??
    null
  );
}

/** 數字 810152149287 / 3.0 轉成 "810152149287" / "3"；空白回 null。 */
export function cellText(cell: GridCell | null | undefined): string | null {
  if (!cell || cell.t === 'e') return null;
  const value = cell.v;
  if (value === undefined || value === null) return null;
  if (typeof value === 'number') {
    if (Number.isInteger(value)) return String(value);
    return cell.w?.trim() || String(value);
  }
  if (typeof value === 'boolean') return value ? '1' : '0';
  const text = String(value).trim();
  return text || null;
}

/** 數字欄位：數字原樣送後端（由後端檢查是否整數），文字去空白。 */
function cellNumber(cell: GridCell | null | undefined): number | string | null {
  if (!cell || cell.t === 'e' || cell.v === undefined || cell.v === null) return null;
  if (typeof cell.v === 'number') return cell.v;
  return cellText(cell);
}

/** 公式儲存格但沒有快取的計算結果（例如用程式產生、沒在 Excel 存過檔）。 */
function formulaWithoutValue(cell: GridCell | null | undefined): boolean {
  return Boolean(cell?.f) && (cell?.v === undefined || cell?.v === null);
}

/** 公式算出錯誤值（#N/A、#REF! 等），w 是 Excel 顯示的錯誤文字。 */
function formulaError(cell: GridCell | null | undefined): string | null {
  if (cell?.t !== 'e' || cell.v === undefined || cell.v === null) return null;
  return cell.w?.trim() || '#錯誤';
}

/** 查價公式 IFERROR(VLOOKUP(...),"X") 查不到時顯示「X」。 */
function isLookupMiss(text: string | null): boolean {
  return text !== null && text.trim().toUpperCase() === 'X';
}

export function parseProductSheet(sheet: SheetGrid): ParsedProductSheet {
  const headers = headerRow(sheet);
  const index = {} as Record<ProductColumnKey, number>;
  const columns: ParsedProductSheet['columns'] = {};
  const missingHeaders: string[] = [];
  (Object.keys(COLUMN_RULES) as ProductColumnKey[]).forEach((key) => {
    index[key] = findColumn(headers, key);
    if (index[key] >= 0) columns[key] = headers[index[key]];
    else if (COLUMN_RULES[key].required) missingHeaders.push(COLUMN_RULES[key].label);
  });

  const rows: ParsedProductRow[] = [];
  let skippedTemplateRows = 0;
  if (missingHeaders.length > 0) {
    return { sheetName: sheet.name, rows, skippedTemplateRows, missingHeaders, columns };
  }
  const cellAt = (row: Array<GridCell | null | undefined>, key: ProductColumnKey) =>
    index[key] >= 0 ? row[index[key]] : undefined;

  for (let r = 1; r < sheet.rows.length; r++) {
    const raw = sheet.rows[r] ?? [];
    const rowNumber = r + 1;
    const sku = cellText(cellAt(raw, 'sku'));
    const name = cellText(cellAt(raw, 'name'));
    const priceText = cellText(cellAt(raw, 'listPrice'));
    const barcode = cellText(cellAt(raw, 'barcode'));
    const quantity = cellNumber(cellAt(raw, 'quantity'));
    const content = [sku, name, priceText, barcode, quantity === null ? null : String(quantity)];
    if (content.every((value) => value === null || value === '')) {
      // 沒填商品編號的範本列（只預填類別、稅、是否庫存，公式算出空字串）略過。
      if (raw.some((cell) => cellText(cell) !== null)) skippedTemplateRows += 1;
      continue;
    }

    const parseErrors: string[] = [];
    const missing = (['name', 'listPrice', 'barcode'] as const).filter((key) => formulaWithoutValue(cellAt(raw, key)));
    if (missing.length > 0) {
      parseErrors.push(
        `${missing.map((key) => COLUMN_RULES[key].label).join('、')}是公式但沒有計算結果，請用 Excel 開啟、存檔後再匯入`
      );
    }
    const broken = (['name', 'listPrice', 'barcode'] as const)
      .map((key) => [key, formulaError(cellAt(raw, key))] as const)
      .filter(([, err]) => err !== null);
    if (broken.length > 0) {
      parseErrors.push(
        `公式結果錯誤：${broken.map(([key, err]) => `${COLUMN_RULES[key].label} ${err}`).join('、')}`
      );
    }
    const misses = (
      [
        ['name', name],
        ['listPrice', priceText],
        ['barcode', barcode],
      ] as const
    ).filter(([, value]) => isLookupMiss(value));
    if (misses.length > 0) {
      parseErrors.push(`查無商品資料（${misses.map(([key]) => COLUMN_RULES[key].label).join('、')}為 X）`);
    }
    const missed = new Set(misses.map(([key]) => key));

    rows.push({
      rowNumber,
      categoryId: cellText(cellAt(raw, 'category')),
      sku,
      name: missed.has('name') ? null : name,
      listPrice: missed.has('listPrice') ? null : cellNumber(cellAt(raw, 'listPrice')),
      barcode: missed.has('barcode') ? null : barcode,
      brand: cellText(cellAt(raw, 'brand')),
      isInventory: cellNumber(cellAt(raw, 'isInventory')),
      quantity,
      parseErrors,
    });
  }
  return { sheetName: sheet.name, rows, skippedTemplateRows, missingHeaders, columns };
}

/** 類別對照：類別編號 → 類別名稱（沒填名稱為空字串）。 */
export function parseCategorySheets(sheets: SheetGrid[]): Map<string, string> {
  const result = new Map<string, string>();
  for (const sheet of sheets) {
    if (!isCategorySheet(sheet)) continue;
    const headers = headerRow(sheet).map(normalizeHeader);
    const idCol = headers.indexOf('類別編號');
    const nameCol = headers.indexOf('類別名稱');
    for (let r = 1; r < sheet.rows.length; r++) {
      const row = sheet.rows[r] ?? [];
      const id = cellText(row[idCol]);
      if (!id) continue;
      if (!result.has(id) || !result.get(id)) result.set(id, cellText(row[nameCol]) ?? '');
    }
  }
  return result;
}

/** 類別編號排序：數字依大小，其他依字串。 */
export function compareCategoryIds(a: string, b: string): number {
  const na = Number(a);
  const nb = Number(b);
  if (Number.isFinite(na) && Number.isFinite(nb)) return na - nb;
  return a.localeCompare(b, 'zh-Hant');
}

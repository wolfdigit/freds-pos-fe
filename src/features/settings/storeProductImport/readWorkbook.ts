import type { GridCell, SheetGrid } from './workbookParser';
import { isCategorySheet, isProductSheet } from './workbookParser';

/** 最多讀幾列，避免誤選超大檔把瀏覽器卡住。 */
const MAX_SHEET_ROWS = 20_000;

/**
 * 讀 .xlsx / .xls，只轉換「商品建檔」與「類別對照」兩種工作表（例如「Data (2)」價目表不轉）。
 * SheetJS 約 400KB，延遲載入：只有打開匯入畫面選檔時才下載。
 */
export async function readWorkbook(file: File | Blob): Promise<SheetGrid[]> {
  const XLSX = await import('xlsx');
  const data = await file.arrayBuffer();
  const workbook = XLSX.read(data, { type: 'array', cellFormula: true, cellDates: false });
  const grids: SheetGrid[] = [];
  for (const name of workbook.SheetNames) {
    const sheet = workbook.Sheets[name];
    if (!sheet || !sheet['!ref']) continue;
    const range = XLSX.utils.decode_range(sheet['!ref']);
    const lastRow = Math.min(range.e.r, range.s.r + MAX_SHEET_ROWS);
    const readRow = (r: number): Array<GridCell | null> => {
      const row: Array<GridCell | null> = [];
      for (let c = 0; c <= range.e.c; c++) {
        const cell = sheet[XLSX.utils.encode_cell({ r, c })] as GridCell | undefined;
        row.push(cell ? { t: cell.t, v: cell.v, f: cell.f, w: cell.w } : null);
      }
      return row;
    };
    // 先只看表頭決定要不要轉整張。
    const header: SheetGrid = { name, rows: [readRow(0)] };
    if (!isProductSheet(header) && !isCategorySheet(header)) continue;
    const rows: SheetGrid['rows'] = [];
    for (let r = 0; r <= lastRow; r++) rows.push(readRow(r));
    grids.push({ name, rows });
  }
  return grids;
}

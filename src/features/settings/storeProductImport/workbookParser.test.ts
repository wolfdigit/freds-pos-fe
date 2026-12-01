import { describe, expect, it } from 'vitest';
import { readWorkbook } from './readWorkbook';
import {
  findColumn,
  parseCategorySheets,
  parseProductSheet,
  pickProductSheet,
  type SheetGrid,
} from './workbookParser';
import { fixtureFile } from './__fixtures__/fixtureFile';
import { buildCategoryMapping, importIssuesCsv, toImportRows, unmappedCategories } from './importPlan';


describe('vendor workbook parsing', () => {
  it('matches the vendor template headers by name', () => {
    const headers = ['類別編號', '商品編號', '商品名稱', '售價1', '售價2', '成本', '條碼', '是否庫存(0否 1是)', '庫存量',
      '廠商條碼', '條碼2', '會員庫存(0否1是)', '主商品編號'];
    expect(findColumn(headers, 'sku')).toBe(1);
    expect(findColumn(headers, 'listPrice')).toBe(3);
    expect(findColumn(headers, 'barcode')).toBe(6);
    expect(findColumn(headers, 'isInventory')).toBe(7);
    expect(findColumn(headers, 'quantity')).toBe(8);
    expect(findColumn(['主商品編號', '商品編號'], 'sku')).toBe(1);
    expect(findColumn(['品號', '售價'], 'listPrice')).toBe(1);
    expect(findColumn(['售價2', '條碼2', '會員庫存'], 'listPrice')).toBe(-1);
    expect(findColumn(['售價2', '條碼2', '會員庫存'], 'barcode')).toBe(-1);
    expect(findColumn(['售價2', '條碼2', '會員庫存'], 'quantity')).toBe(-1);
  });

  it('reads the 建檔 sheet, skips template rows, keeps cached formula values and flags misses', async () => {
    const sheets = await readWorkbook(fixtureFile('商品資料-台南-sample.xlsx'));
    // Data (2) 價目表的表頭沒有商品編號，不轉換。
    expect(sheets.map((s) => s.name)).toEqual(['建檔']);
    const sheet = pickProductSheet(sheets)!;
    const parsed = parseProductSheet(sheet);
    expect(parsed.missingHeaders).toEqual([]);
    expect(parsed.columns.listPrice).toBe('售價1');
    expect(parsed.skippedTemplateRows).toBe(12);
    expect(parsed.rows.map((r) => r.rowNumber)).toEqual([2, 3, 4, 5, 6, 7]);
    const [first, second, third, miss, noCache] = parsed.rows;
    expect(first).toMatchObject({
      categoryId: '3',
      sku: 'MGT00858-R',
      name: 'Nissan LB-Super Silhouette S15 SILVIA LBWK 2024 Fausto Racing RHD',
      listPrice: 560,
      barcode: '810152149287',
      isInventory: 1,
      quantity: null,
      parseErrors: [],
    });
    // 數字條碼轉成字串，不會變成 8.10152E+11。
    expect(second).toMatchObject({ barcode: '810152149300', quantity: 2, categoryId: '2' });
    expect(third).toMatchObject({ isInventory: 0, quantity: 3 });
    expect(miss.parseErrors).toEqual(['查無商品資料（商品名稱、售價1、條碼為 X）']);
    expect(miss.name).toBeNull();
    expect(noCache.parseErrors[0]).toContain('公式但沒有計算結果');
  });

  it('reads the separate category workbook including unnamed ids', async () => {
    const categories = parseCategorySheets(await readWorkbook(fixtureFile('類別.xlsx')));
    expect(categories.get('1')).toBe('MINI GT');
    expect(categories.get('4')).toBe('Kaido');
    expect(categories.get('5')).toBe('');
    expect(categories.size).toBe(9);
  });

  it('keeps the seven import columns and ignores the extra columns on an exported store list', () => {
    const headers = [
      '商品編號', '商品名稱', '售價1', '條碼', '品牌', '是否庫存', '庫存量',
      '比例', '規格', '材質', '顏色', 'VIP價', '門市現有庫存', '總庫存', '狀態', '備註', '建檔時間', '更新時間',
    ];
    expect(findColumn(headers, 'sku')).toBe(0);
    expect(findColumn(headers, 'quantity')).toBe(6);
    expect(findColumn(headers, 'brand')).toBe(4);
    const cell = (v: string | number) => ({ v });
    const parsed = parseProductSheet({
      name: '門市商品清單',
      rows: [
        headers.map((v) => cell(v)),
        ['SKU-1', '模型車', 100, '471', 'Mini GT', 1, 0, '1:64', '跑車', '合金', '紅', 90, 4, 12, '上架', '熱銷', '2026-11-01', '2026-11-30'].map((v) => cell(v)),
      ],
    });
    expect(parsed.missingHeaders).toEqual([]);
    expect(parsed.rows[0]).toMatchObject({
      sku: 'SKU-1',
      name: '模型車',
      listPrice: 100,
      barcode: '471',
      brand: 'Mini GT',
      isInventory: 1,
      quantity: 0,
    });
    const imported = toImportRows(parsed.rows, []);
    expect(imported[0]).toMatchObject({ brand: 'Mini GT', quantity: 0, listPrice: 100 });
  });

  it('picks a sheet with 商品編號 when there is no 建檔 sheet', () => {
    const grid: SheetGrid = { name: '工作表1', rows: [[{ v: '商品編號' }, { v: '商品名稱' }, { v: '售價' }, { v: '條碼' }]] };
    expect(pickProductSheet([{ name: 'data', rows: [[{ v: '類別編號' }, { v: '類別名稱' }]] }, grid])).toBe(grid);
    expect(parseProductSheet({ name: 'x', rows: [[{ v: '商品編號' }]] }).missingHeaders).toEqual(['商品名稱', '售價1', '條碼']);
  });
});

describe('import plan', () => {
  it('maps categories to brands, keeps edits and lists unmapped ids', async () => {
    const parsed = parseProductSheet(pickProductSheet(await readWorkbook(fixtureFile('商品資料-台南-sample.xlsx')))!);
    const categories = parseCategorySheets(await readWorkbook(fixtureFile('類別.xlsx')));
    let mapping = buildCategoryMapping(parsed.rows, categories);
    expect(mapping.map((m) => [m.categoryId, m.brand, m.rowCount])).toEqual([
      ['2', 'MINI GT BL', 1],
      ['3', 'MGT OM', 3],
      ['4', 'Kaido', 1],
      ['5', '', 1],
    ]);
    expect(unmappedCategories(mapping)).toEqual(['5']);
    mapping = mapping.map((m) => (m.categoryId === '4' ? { ...m, brand: 'KAIDO HOUSE' } : m));
    mapping = buildCategoryMapping(parsed.rows, categories, mapping);
    expect(mapping.find((m) => m.categoryId === '4')?.brand).toBe('KAIDO HOUSE');
    const rows = toImportRows(parsed.rows, mapping);
    expect(rows[0]).toMatchObject({ rowNumber: 2, sku: 'MGT00858-R', brand: 'MGT OM', listPrice: 560 });
    expect(rows[2].brand).toBe('KAIDO HOUSE');
    expect(rows[5].brand).toBeNull();
    expect(rows[3].parseErrors).toHaveLength(1);
    expect(rows[0].parseErrors).toBeUndefined();
  });

  it('builds an issues CSV with BOM and quoted cells', () => {
    const csv = importIssuesCsv([
      {
        rowNumber: 5, sku: 'A,1', name: '車 "R"', action: 'error', diffs: [], overwrite: false, inListBefore: false,
        isInventory: true, quantity: 0, errors: ['商品編號空白'], warnings: [],
      },
      {
        rowNumber: 6, sku: 'B', name: 'ok', action: 'create', diffs: [], overwrite: false, inListBefore: false,
        isInventory: true, quantity: 0, errors: [], warnings: [],
      },
    ]);
    expect(csv.startsWith('\ufeff列號,商品編號')).toBe(true);
    expect(csv).toContain('5,"A,1","車 ""R""",錯誤,商品編號空白,');
    expect(csv).not.toContain('\r\n6,');
  });
});

// 產生匯入測試與截圖用的 Excel 範例檔（模仿 POS 廠商的「商品資料-台南.xlsx」與類別檔）。
// 用法：node scripts/make-import-fixtures.mjs
import * as XLSX from 'xlsx';
import { mkdirSync, writeFileSync } from 'node:fs';

const OUT = 'src/features/settings/storeProductImport/__fixtures__';
mkdirSync(OUT, { recursive: true });

const HEADERS = [
  '類別編號', '商品編號', '商品名稱', '名稱2', '售價1', '售價2', '售價3', '售價4', '售價5', '售價6', '成本', '條碼', '單位',
  '稅(0不開發票 1應稅 2零稅 3免稅)', '不可折扣(0否1是)', '字體大小', '文字顏色', '背景顏色', '是否庫存(0否 1是)',
  '是否秤重(0否 1是)', '庫存量', '備註2', '備註3', '成分', '保存方式', '來源', '廠商編號', '停售(0否1是)',
  '存貨別(0商品  1組合品)', '無服務費(0否1是)', '廠商條碼', '圖片路徑', '條碼2', '條碼3', '不可改價(0否1是)',
  '會員庫存(0否1是)', '採購數量', '採購商品', '獲得積點', '兌換積點', '熱量', '咖啡因', '糖量',
  '備註4', '備註5', '備註6', '備註7', '備註8', '備註9', '啟用批號(0關閉  1開啟)', '介紹', '簡述',
  '可加價購(0不可  1可)', '主商品編號', '規格1(顏色)', '規格2(尺寸)', '規格3(其他)',
];
const col = (header) => HEADERS.indexOf(header);

const DATA = [
  ['品號', '品名', '國際條碼', '零售價', '批發價'],
  ['MGT00858-R', 'Nissan LB-Super Silhouette S15 SILVIA LBWK 2024 Fausto Racing RHD', '810152149287', 560, 400],
  ['MGT00800-L', 'Porsche 911 GT3 RS Python Green LHD', 810152149300, 650, 460],
  ['KHMG001', 'Datsun 510 Pro Street Kaido House V1', '810152140001', 720, 520],
  ['MGT00900-R', 'Toyota GR86 Track Day RHD', '810152149999', 580, 410],
  ['MGT00901-L', 'Honda NSX Type R LHD', '810152140901', 600, 420],
];
const lookup = (sku, idx) => {
  const row = DATA.find((r) => r[0] === sku);
  return row ? row[idx] : 'X';
};
const formula = (r, n) => `IF($B${r}="","",IFERROR(VLOOKUP($B${r},'Data (2)'!$B:$F,${n},0),"X"))`;

function buildProductBook(products, templateRows = 12) {
  const ws = {};
  const set = (r, c, cell) => {
    ws[XLSX.utils.encode_cell({ r: r - 1, c })] = cell;
  };
  HEADERS.forEach((h, c) => set(1, c, { t: 's', v: h }));
  let r = 2;
  for (const p of products) {
    set(r, col('類別編號'), { t: 'n', v: p.category });
    set(r, col('商品編號'), { t: 's', v: p.sku });
    const cached = (n) => (p.noCache ? undefined : lookup(p.sku, n - 1));
    const fcell = (n) => {
      const v = cached(n);
      if (v === undefined) return { t: 'n', f: formula(r, n) };
      return typeof v === 'number' ? { t: 'n', v, f: formula(r, n) } : { t: 's', v, f: formula(r, n) };
    };
    set(r, col('商品名稱'), fcell(2));
    set(r, col('售價1'), fcell(4));
    // 廠商範本的售價2–6、成本公式欄位錯，實際是品名；匯入會忽略。
    for (const h of ['售價2', '售價3', '售價4', '售價5', '售價6', '成本']) set(r, col(h), fcell(2));
    set(r, col('條碼'), fcell(3));
    set(r, col('稅(0不開發票 1應稅 2零稅 3免稅)'), { t: 'n', v: 1 });
    set(r, col('是否庫存(0否 1是)'), { t: 'n', v: p.isInventory ?? 1 });
    if (p.quantity !== undefined) set(r, col('庫存量'), { t: 'n', v: p.quantity });
    r++;
  }
  // 廠商範本預填的空白列：只有類別編號、稅、是否庫存，公式算出空字串。
  for (let i = 0; i < templateRows; i++, r++) {
    set(r, col('類別編號'), { t: 'n', v: 3 });
    set(r, col('商品名稱'), { t: 's', v: '', f: formula(r, 2) });
    set(r, col('售價1'), { t: 's', v: '', f: formula(r, 4) });
    set(r, col('條碼'), { t: 's', v: '', f: formula(r, 3) });
    set(r, col('稅(0不開發票 1應稅 2零稅 3免稅)'), { t: 'n', v: 1 });
    set(r, col('是否庫存(0否 1是)'), { t: 'n', v: 1 });
  }
  ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: r - 2, c: HEADERS.length - 1 } });
  ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: 0, c: HEADERS.length - 1 } }) };
  ws['!cols'] = HEADERS.map((_, c) => ({ hidden: ![0, 1, 2, 4, 11, 13, 18, 20].includes(c) }));
  const data = XLSX.utils.aoa_to_sheet(DATA.map((row) => ['', ...row]));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, '建檔');
  XLSX.utils.book_append_sheet(wb, data, 'Data (2)');
  return wb;
}

const sample = buildProductBook([
  { category: 3, sku: 'MGT00858-R' },
  { category: 2, sku: 'MGT00800-L', quantity: 2 },
  { category: 4, sku: 'KHMG001', quantity: 3, isInventory: 0 },
  { category: 3, sku: 'MGT00859-L' }, // 查無商品 → X
  { category: 3, sku: 'MGT00900-R', noCache: true }, // 公式沒有計算結果
  { category: 5, sku: 'MGT00901-L', quantity: 1 }, // 類別 5 沒有名稱
]);
writeFileSync(`${OUT}/商品資料-台南-sample.xlsx`, XLSX.write(sample, { type: 'buffer', bookType: 'xlsx' }));

const fixed = buildProductBook([
  { category: 3, sku: 'MGT00858-R' },
  { category: 2, sku: 'MGT00800-L', quantity: 2 },
  { category: 4, sku: 'KHMG001', quantity: 3, isInventory: 0 },
  { category: 1, sku: 'MGT00901-L', quantity: 1 },
]);
writeFileSync(`${OUT}/商品資料-台南-fixed.xlsx`, XLSX.write(fixed, { type: 'buffer', bookType: 'xlsx' }));

const categories = XLSX.utils.aoa_to_sheet([
  ['類別編號', '類別名稱', '字體大小', '文字顏色', '背景顏色', '大類編號'],
  [1, 'MINI GT', 12, 0, 16777215, 1],
  [2, 'MINI GT BL', 12, 0, 16777215, 1],
  [3, 'MGT OM', 12, 0, 16777215, 1],
  [4, 'Kaido', 12, 0, 16777215, 1],
  [5, '', 12, 0, 16777215, 1],
  [6, '', 12, 0, 16777215, 1],
  [7, '', 12, 0, 16777215, 1],
  [8, '', 12, 0, 16777215, 1],
  [9, '', 12, 0, 16777215, 1],
]);
const cwb = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(cwb, categories, 'data');
writeFileSync(`${OUT}/類別.xlsx`, XLSX.write(cwb, { type: 'buffer', bookType: 'xlsx' }));
console.log('fixtures written to', OUT);

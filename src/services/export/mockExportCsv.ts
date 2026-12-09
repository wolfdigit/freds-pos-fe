import { isYearMonth, taipeiMonth } from '@/utils/date';
/**
 * 假資料模式的匯出內容。每一條 export 路徑都回一小段 CSV（含 BOM），欄位用單號不用內部 id。
 * 表頭跟後端 freds-pos-be src/services/csv_exports.py 相同。銷售訂單一列一個品項，訂單欄位在同一張單的每一列重複。
 * 商品庫存的據點欄位依實際據點名稱產生，這裡用「後方倉庫」一欄當範例。
 */
export const MOCK_EXPORT_HEADERS = {
  orders: [
    '訂單編號', '建立時間', '更新時間', '門市', '收銀員', '建檔人員', '更新人員', '訂單狀態',
    '會員姓名', '會員電話', '會員等級', '商品小計(改價後)', '手動改價折讓', '點數折抵總額', '運費', '實收總額',
    '付款方式', '現金', '轉帳(中信)', '轉帳(聯邦)', '信用卡', '官網刷卡', 'LINE Pay', '貨到付款',
    '付款交易參考碼', '曾更改付款方式', '訂單退貨總件數', '訂單備註',
    'SKU', '條碼', '廠牌', '比例', '品名', '數量', '定價(改價前)', '成交單價(改價後)', '是否手動改價', '改價原因',
    '品項小計(改價後)', '是否點數折抵', '品項點數折抵金額', '預購取貨', '是否退貨列', '已退貨數量', '退貨回補庫存',
    '退貨原因', '原訂單編號', '扣庫地點', '品項備註',
  ],
  daily: [
    '日期', '門市', '營業額', '訂單數', '銷售件數', '價格調整', '點數折抵', '運費總計', '毛銷售額(改價前)', '淨銷售件數',
    '客單價', '退貨件數', '退貨單數', '退貨金額', '現金淨額', '現金流入', '現金流出',
    '現金', '轉帳(中信)', '轉帳(聯邦)', '信用卡', '官網刷卡', 'LINE Pay', '貨到付款',
  ],
  products: [
    'SKU', '條碼', '品名', '廠牌', '比例', '規格', '材質', '顏色', '門市定價', 'VIP價', '狀態', '備註',
    '後方倉庫',
    '總庫存', '建檔時間', '建檔人員', '更新時間', '更新人員',
  ],
  inventoryLogs: [
    '單據類型', '來源類型', '時間', '單號/訂單編號', '門市', '供應商', '來源地點', '目的地點', 'SKU', '條碼', '廠牌',
    '品名', '異動前數量', '異動後數量', '數量變化', '整單總異動量', '異動摘要', '原因/備註', '操作人',
  ],
  customers: [
    '姓名', '電話', '信箱', '會員等級', '累積消費', '備註', '建檔時間', '建檔人員', '更新時間', '更新人員',
    '訂單數', '退貨單數', '最近消費時間', '最後消費門市',
  ],
  storeProducts: [
    '商品編號', '商品名稱', '售價1', '條碼', '品牌', '是否庫存', '庫存量',
    '比例', '規格', '材質', '顏色', 'VIP價', '門市現有庫存', '總庫存', '狀態', '備註', '建檔時間', '更新時間',
  ],
} as const;

type Cell = string | number;

const ORDER_FIELDS: Cell[] = [
  'SO-20261130-0001', '2026-11-30 14:05:00', '2026-11-30 14:05:00', '奇可門市', '店員甲', '店員甲', '店員甲', '正常完成',
  '王小明', '0912000000', '普通', 300, 0, 0, 0, 300,
  '現金 200、LINE Pay 100', 200, 0, 0, 0, 0, 100, 0,
  '', '否', 0, '',
];

const MOCK_ROWS: Record<keyof typeof MOCK_EXPORT_HEADERS, Cell[][]> = {
  orders: [
    [...ORDER_FIELDS, 'SKU-1', '4710001', 'Mini GT', '1:64', '模型車', 1, 100, 100, '否', '', 100, '否', 0, '否', '否', 0, '', '', '', '後方倉庫', ''],
    [...ORDER_FIELDS, 'SKU-2', '4710002', 'Tarmac', '1:64', '展示盒', 2, 100, 100, '否', '', 200, '否', 0, '否', '否', 0, '', '', '', '後方倉庫', ''],
  ],
  daily: [
    ['2026-11-30', '奇可門市', 300, 1, 3, 0, 0, 0, 300, 3, 300, 0, 0, 0, 200, 200, 0, 200, 0, 0, 0, 0, 100, 0],
  ],
  products: [
    ['SKU-1', '4710001', '模型車', 'Mini GT', '1:64', '跑車', '合金', '紅', 100, 90, '上架', '', 2, 2, '2026-11-01 09:00:00', '店員甲', '2026-11-30 14:05:00', '店員甲'],
  ],
  inventoryLogs: [
    ['進貨入庫', '進貨', '2026-11-30 10:00:00', '', '奇可門市', '模型批發商', '', '後方倉庫', 'SKU-1', '4710001', 'Mini GT', '模型車', 0, 2, 2, 2, '後方倉庫 0 → 2', '進貨', '店員甲'],
  ],
  customers: [
    ['王小明', '0912000000', 'wang@example.com', '普通', 300, '', '2026-11-01 09:00:00', '店員甲', '2026-11-30 14:05:00', '店員甲', 1, 0, '2026-11-30 14:05:00', '奇可門市'],
  ],
  storeProducts: [
    ['SKU-1', '模型車', 100, '4710001', 'Mini GT', 1, 0, '1:64', '跑車', '合金', '紅', 90, 4, 12, '上架', '熱銷', '2026-11-01 09:00:00', '2026-11-30 14:05:00'],
  ],
};

function csv(kind: keyof typeof MOCK_EXPORT_HEADERS): string {
  const lines = [MOCK_EXPORT_HEADERS[kind].join(','), ...MOCK_ROWS[kind].map((row) => row.join(','))];
  return `\uFEFF${lines.join('\n')}\n`;
}

export function mockExportCsv(path: string): string {
  const pathname = path.split('?')[0];

  if (pathname === '/checkout/orders/export') return csv('orders');
  if (pathname === '/checkout/reports/daily/export') return csv('daily');
  if (pathname === '/checkout/reports/monthly/export') {
    const params = new URLSearchParams(path.split('?')[1] ?? '');
    const monthParam = params.get('month') ?? '';
    const month = isYearMonth(monthParam) ? monthParam : taipeiMonth();
    const row = [...MOCK_ROWS.daily[0]];
    row[0] = month;
    const storeName = params.get('storeName');
    if (storeName) row[1] = storeName;
    return `\uFEFF${[MOCK_EXPORT_HEADERS.daily.join(','), row.join(',')].join('\n')}\n`;
  }
  if (pathname === '/products/export') return csv('products');
  if (pathname === '/inventory/logs/export') return csv('inventoryLogs');
  if (pathname === '/customers/export') return csv('customers');
  if (/^\/system\/stores\/[^/]+\/products\/export$/.test(pathname)) return csv('storeProducts');
  return '\uFEFFvalue\nok\n';
}

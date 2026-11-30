/**
 * 假資料模式的匯出內容。每一條 export 路徑都回一小段 CSV（含 BOM），欄位用單號不用內部 id。
 */
export function mockExportCsv(path: string): string {
  const bom = '\uFEFF';
  const pathname = path.split('?')[0];
  const params = new URLSearchParams(path.split('?')[1] ?? '');

  if (pathname === '/checkout/orders/export') {
    if (params.get('detail') === 'true') {
      return `${bom}orderNumber,sku,name,quantity,unitPrice\nSO-1001,SKU-1,模型車,1,100\n`;
    }
    return `${bom}orderNumber,totalAmount,status\nSO-1001,100,completed\n`;
  }
  if (pathname === '/checkout/reports/daily/export') {
    return `${bom}businessDate,storeName\n2026-11-30,奇可門市\n`;
  }
  if (pathname === '/products/export') {
    return `${bom}sku,name,totalInventory\nSKU-1,模型車,2\n`;
  }
  if (pathname === '/inventory/logs/export') {
    return `${bom}category,orderNumber,operatorName\nreceipt,,店員甲\n`;
  }
  if (pathname === '/customers/export') {
    return `${bom}name,phone\n王小明,0912000000\n`;
  }
  if (/^\/system\/stores\/[^/]+\/products\/export$/.test(pathname)) {
    return `${bom}sku,name,inList\nSKU-1,模型車,true\n`;
  }
  return `${bom}value\nok\n`;
}

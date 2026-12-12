import type { InventoryMovement, InventoryReceipt } from '@/types/inventory';
import { shiftYmd, taipeiToday } from '@/utils/date';

const SHELF = 'e1a10001-0000-4000-8000-000000000001';
const WAREHOUSE = 'e1a10002-0000-4000-8000-000000000002';
const COMPANY = 'e1a10003-0000-4000-8000-000000000003';
const RETURNED = 'e1a10005-0000-4000-8000-000000000005';
const PREORDER = 'e1a10006-0000-4000-8000-000000000006';

const PRODUCTS = [
  { id: 'prod-1856801cl16', sku: '18-56801CL16', name: 'Ferrari SF-25 CL16' },
  { id: 'prod-1856801lh44', sku: '18-56801LH44', name: 'Ferrari SF-25 LH44' },
  { id: 'prod-1858001ln4', sku: '18-58001LN4', name: 'McLaren MCL39 LN4' },
  { id: 'prod-1858002ka12', sku: '18-58002KA12', name: 'Mercedes AMG W16 KA12' },
] as const;

/** 今天、近 7 天、近 30 天、以及更早，各留幾筆。 */
const DAY_OFFSETS = [0, -1, -3, -6, -10, -18, -29, -45] as const;

function taipeiIso(ymd: string, hour: number): string {
  const [year, month, day] = ymd.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day, hour - 8, 10, 0)).toISOString();
}

function at(offset: number, hour: number): string {
  return taipeiIso(shiftYmd(taipeiToday(), offset), hour);
}

function storeLabel(index: number): '奇可門市' | '線上網購' {
  return index % 2 === 0 ? '奇可門市' : '線上網購';
}

/** 只在 mock 種子使用。真實 API 模式不會讀這份資料。 */
export function buildInventoryDemoRecords(): { movements: InventoryMovement[]; receipts: InventoryReceipt[] } {
  const movements: InventoryMovement[] = [];
  const receipts: InventoryReceipt[] = [];
  const push = (movement: InventoryMovement) => movements.push(movement);

  DAY_OFFSETS.forEach((offset, index) => {
    const product = PRODUCTS[index % PRODUCTS.length];
    const createdAt = at(offset, 9 + (index % 8));
    const store = storeLabel(index);
    const operator = store === '奇可門市' ? '店長 Fred' : '線上倉管';
    const qty = 2 + (index % 3);

    const receiptId = `demo-rcp-${index}`;
    push({
      id: `${receiptId}-m`,
      type: 'receipt',
      productId: product.id,
      sku: product.sku,
      name: product.name,
      locationId: SHELF,
      locationName: '門市現貨',
      quantityDelta: qty,
      quantityAfter: 8 + qty,
      reason: `${store}補貨`,
      sourceType: 'receipt',
      sourceId: receiptId,
      seq: 1,
      operatorName: operator,
      createdAt,
    });
    receipts.push({
      id: receiptId,
      locationId: SHELF,
      locationName: '門市現貨',
      supplier: store === '奇可門市' ? '甲商模型' : '線上批發',
      note: `${store}補貨`,
      operatorName: operator,
      createdAt,
      items: [{ productId: product.id, sku: product.sku, name: product.name, quantity: qty }],
      totalQuantity: qty,
    });

    const companyId = `demo-rcp-co-${index}`;
    push({
      id: `${companyId}-m`,
      type: 'receipt',
      productId: product.id,
      sku: product.sku,
      name: product.name,
      locationId: COMPANY,
      locationName: '公司總倉',
      quantityDelta: qty + 4,
      quantityAfter: 20 + qty,
      reason: '公司總倉進貨',
      sourceType: 'receipt',
      sourceId: companyId,
      seq: 1,
      operatorName: '倉管甲',
      createdAt,
    });

    const transferId = `demo-trf-store-${index}`;
    push({
      id: `${transferId}-out`,
      type: 'transfer_out',
      productId: product.id,
      sku: product.sku,
      name: product.name,
      locationId: WAREHOUSE,
      locationName: '後方倉庫',
      quantityDelta: -qty,
      quantityAfter: 12,
      reason: `${store}調撥上架`,
      sourceType: 'transfer',
      sourceId: transferId,
      seq: 1,
      operatorName: operator,
      createdAt,
    });
    push({
      id: `${transferId}-in`,
      type: 'transfer_in',
      productId: product.id,
      sku: product.sku,
      name: product.name,
      locationId: SHELF,
      locationName: '門市現貨',
      quantityDelta: qty,
      quantityAfter: 6,
      reason: `${store}調撥上架`,
      sourceType: 'transfer',
      sourceId: transferId,
      seq: 2,
      operatorName: operator,
      createdAt,
    });

    const warehouseId = `demo-trf-wh-${index}`;
    push({
      id: `${warehouseId}-out`,
      type: 'transfer_out',
      productId: product.id,
      sku: product.sku,
      name: product.name,
      locationId: COMPANY,
      locationName: '公司總倉',
      quantityDelta: -1,
      quantityAfter: 15,
      reason: '倉庫間調撥',
      sourceType: 'transfer',
      sourceId: warehouseId,
      seq: 1,
      operatorName: '倉管甲',
      createdAt,
    });
    push({
      id: `${warehouseId}-in`,
      type: 'transfer_in',
      productId: product.id,
      sku: product.sku,
      name: product.name,
      locationId: WAREHOUSE,
      locationName: '後方倉庫',
      quantityDelta: 1,
      quantityAfter: 9,
      reason: '倉庫間調撥',
      sourceType: 'transfer',
      sourceId: warehouseId,
      seq: 2,
      operatorName: '倉管甲',
      createdAt,
    });

    const adjustLoc = index % 2 === 0 ? RETURNED : PREORDER;
    const adjustName = adjustLoc === RETURNED ? '退貨品' : '預購保留';
    const adjustId = `demo-adj-${index}`;
    push({
      id: `${adjustId}-m`,
      type: 'adjust',
      productId: product.id,
      sku: product.sku,
      name: product.name,
      locationId: adjustLoc,
      locationName: adjustName,
      quantityDelta: index % 2 === 0 ? -1 : 1,
      quantityAfter: 3,
      reason: `${store}盤點調整`,
      sourceType: 'adjustment',
      sourceId: adjustId,
      seq: 1,
      operatorName: operator,
      createdAt,
    });

    const saleId = `demo-sale-${index}`;
    push({
      id: `${saleId}-m`,
      type: 'sale',
      productId: product.id,
      sku: product.sku,
      name: product.name,
      locationId: SHELF,
      locationName: '門市現貨',
      quantityDelta: -1,
      quantityAfter: 5,
      reason: `${store}結帳銷售`,
      sourceType: 'checkout_order',
      sourceId: saleId,
      seq: 1,
      operatorName: operator,
      createdAt,
    });

    if (index % 2 === 0) {
      const returnId = `demo-ret-${index}`;
      push({
        id: `${returnId}-m`,
        type: 'return_restock',
        productId: product.id,
        sku: product.sku,
        name: product.name,
        locationId: RETURNED,
        locationName: '退貨品',
        quantityDelta: 1,
        quantityAfter: 2,
        reason: `${store}結帳退貨`,
        sourceType: 'checkout_order',
        sourceId: returnId,
        seq: 1,
        operatorName: operator,
        createdAt,
      });
    }

    const importId = `demo-imp-${index}`;
    push({
      id: `${importId}-m`,
      type: 'import',
      productId: product.id,
      sku: product.sku,
      name: product.name,
      locationId: SHELF,
      locationName: '門市現貨',
      quantityDelta: qty,
      quantityAfter: 4,
      reason: `${store}匯入商品清單`,
      sourceType: 'import',
      sourceId: importId,
      seq: 1,
      operatorName: operator,
      createdAt,
    });
  });

  return { movements, receipts };
}

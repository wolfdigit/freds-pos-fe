import type { Product, LocationInventory } from '@/types/product';
import type { InventoryItemAdjustment, InventoryLocationChange } from '@/types/inventory';
import { resolveLocationDisplayName } from '@/utils/locationName';

/** 庫存數量輸入：空值與非數字當 0，小數無條件捨去，不可為負。 */
export function parseNonNegativeInt(value: string): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return 0;
  return Math.max(0, Math.trunc(parsed));
}

export type LiveNetTone = 'increase' | 'decrease' | 'transfer';

/** 編輯中的即時淨額。兩地一增一減用調撥句；其餘淨額 0 視為單純調撥。 */
export function formatLiveNetSummary(
  changes: InventoryLocationChange[]
): { text: string; tone: LiveNetTone } | null {
  if (changes.length === 0) return null;
  const totalDiff = changes.reduce((sum, change) => sum + change.diff, 0);
  if (totalDiff > 0) return { text: `淨異動：增加 +${totalDiff} 台`, tone: 'increase' };
  if (totalDiff < 0) return { text: `淨異動：減少 ${totalDiff} 台`, tone: 'decrease' };
  if (changes.length === 2) {
    const fromLoc = changes.find((change) => change.diff < 0);
    const toLoc = changes.find((change) => change.diff > 0);
    if (fromLoc && toLoc && fromLoc.diff + toLoc.diff === 0) {
      return {
        text: `${fromLoc.locationName} ➔ ${toLoc.locationName} 調撥 ${toLoc.diff} 台`,
        tone: 'transfer',
      };
    }
  }
  return { text: '單純跨據點調撥（淨異動 0 台）', tone: 'transfer' };
}

export function summarizeLocationChanges(changes: InventoryLocationChange[]): string {
  const totalDiff = changes.reduce((sum, change) => sum + change.diff, 0);
  if (changes.length === 2 && changes[0].diff + changes[1].diff === 0) {
    const fromLoc = changes.find((change) => change.diff < 0);
    const toLoc = changes.find((change) => change.diff > 0);
    if (fromLoc && toLoc) {
      return `${fromLoc.locationName} ➔ ${toLoc.locationName} 調撥 ${toLoc.diff} 台`;
    }
    return `跨據點調撥 ${Math.abs(changes[0].diff)} 台`;
  }
  if (totalDiff > 0) return `庫存增加 (進貨) +${totalDiff} 台`;
  if (totalDiff < 0) return `庫存減少 (盤虧/調整) ${totalDiff} 台`;
  return `跨據點調撥 ${Math.abs(changes[0]?.diff ?? 0)} 台`;
}

/**
 * 單一商品的庫存異動。只包含數量有變的地點，形狀與批量確認視窗送出的
 * `InventoryItemAdjustment` 相同（再包進 `{ adjustments, note? }`）。
 */
export function buildInventoryAdjustment(
  product: Pick<Product, 'id' | 'sku' | 'barcode' | 'name' | 'brand' | 'inventories'>,
  drafts: Record<string, number>,
  locations: ReadonlyArray<{ id: string; name: string }>
): InventoryItemAdjustment | null {
  const changes: InventoryLocationChange[] = [];
  for (const [location, newQty] of Object.entries(drafts)) {
    if (!Number.isFinite(newQty)) continue;
    const origStock = product.inventories.find((row) => row.location === location);
    const oldQty = origStock?.quantity ?? 0;
    const diff = newQty - oldQty;
    if (diff === 0) continue;
    changes.push({
      location,
      locationName: resolveLocationDisplayName(location, locations, origStock?.locationName),
      oldQty,
      newQty,
      diff,
    });
  }
  if (changes.length === 0) return null;
  return {
    productId: product.id,
    sku: product.sku,
    barcode: product.barcode,
    name: product.name,
    brand: product.brand,
    changes,
    summaryText: summarizeLocationChanges(changes),
  };
}

/** 把剛存檔的數量寫回商品，讓詳情視窗立刻顯示新的庫存。 */
export function applySavedQuantities(
  product: Product,
  drafts: Record<string, number>,
  locations: ReadonlyArray<{ id: string; name: string }>
): Product {
  const byLocation = new Map<string, LocationInventory>(
    product.inventories.map((row) => [row.location, { ...row }])
  );
  for (const [location, quantity] of Object.entries(drafts)) {
    if (!Number.isFinite(quantity)) continue;
    const existing = byLocation.get(location);
    if (existing) {
      existing.quantity = quantity;
    } else {
      byLocation.set(location, {
        location,
        locationName: resolveLocationDisplayName(location, locations),
        quantity,
      });
    }
  }
  const inventories = Array.from(byLocation.values());
  return {
    ...product,
    inventories,
    totalInventory: inventories.reduce((sum, row) => sum + row.quantity, 0),
  };
}

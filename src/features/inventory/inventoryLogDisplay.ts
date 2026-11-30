import type { InventoryItemAdjustment, InventoryLocationDto, InventoryLog } from '@/types/inventory';
import { resolveLocationDisplayName } from '@/utils/locationName';

/** 展開大單據時先呈現的品項列數，其餘需按「顯示更多」。 */
export const LOG_ITEM_PAGE_SIZE = 20;

export interface InventoryLogLocationColumn {
  id: string;
  name: string;
  icon?: string | null;
}

export function isTransferItem(item: InventoryItemAdjustment): boolean {
  return (
    item.changes.length === 2 &&
    item.changes[0].diff + item.changes[1].diff === 0 &&
    item.changes[0].diff !== 0
  );
}

export function itemNetQty(item: InventoryItemAdjustment): number {
  return item.changes.reduce((sum, change) => sum + change.diff, 0);
}

/** 列上短標：不再重複據點名稱（據點與數量已在右側分欄）。 */
export function compactItemSummary(item: InventoryItemAdjustment): string {
  if (isTransferItem(item)) {
    return `調撥 ${Math.abs(item.changes[0].diff)} 台`;
  }
  const net = itemNetQty(item);
  if (net > 0) return `+${net} 台`;
  if (net < 0) return `${net} 台`;
  return '淨變動 0';
}

export function itemSummaryBadgeClass(item: InventoryItemAdjustment): string {
  if (isTransferItem(item)) {
    return 'bg-cyan-950/80 border-cyan-500/50 text-cyan-200';
  }
  const net = itemNetQty(item);
  if (net > 0) return 'bg-emerald-950/80 border-emerald-500/50 text-emerald-200';
  if (net < 0) return 'bg-rose-950/80 border-rose-500/50 text-rose-200';
  return 'bg-amber-950/80 border-amber-500/50 text-amber-200';
}

/**
 * 若整張單的品項都是同一組據點之間的調撥，回傳「A → B」供單頭顯示。
 * 否則回傳 null（避免把不同路徑或一般調整誤標成一條調撥路線）。
 */
export function logTransferRouteLabel(
  log: InventoryLog,
  locations: ReadonlyArray<{ id: string; name: string }>
): string | null {
  if (log.items.length === 0 || !log.items.every(isTransferItem)) return null;

  const routes = new Set<string>();
  let label: string | null = null;
  for (const item of log.items) {
    const from = item.changes.find((change) => change.diff < 0);
    const to = item.changes.find((change) => change.diff > 0);
    if (!from || !to) return null;
    const key = `${from.location}→${to.location}`;
    routes.add(key);
    if (routes.size > 1) return null;
    const fromName = resolveLocationDisplayName(from.location, locations, from.locationName);
    const toName = resolveLocationDisplayName(to.location, locations, to.locationName);
    label = `${fromName} → ${toName}`;
  }
  return label;
}

export function matchesLogItemQuery(item: InventoryItemAdjustment, rawQuery: string): boolean {
  const query = rawQuery.trim().toLowerCase();
  if (!query) return true;
  const compact = query.replace(/[-\s]/g, '');
  const fields = [item.sku, item.barcode ?? '', item.name, item.brand ?? ''];
  return fields.some((text) => {
    const lower = text.toLowerCase();
    return lower.includes(query) || lower.replace(/[-\s]/g, '').includes(compact);
  });
}

export function buildLogLocationColumns(
  items: InventoryItemAdjustment[],
  locations: InventoryLocationDto[],
  orderedLocations: InventoryLocationDto[]
): InventoryLogLocationColumn[] {
  const orderRank = new Map(orderedLocations.map((location, index) => [location.id, index]));
  const iconById = new Map(locations.map((location) => [location.id, location.icon]));
  const colMap = new Map<string, string>();
  for (const item of items) {
    for (const change of item.changes) {
      if (!colMap.has(change.location)) {
        colMap.set(
          change.location,
          resolveLocationDisplayName(change.location, locations, change.locationName)
        );
      }
    }
  }
  return Array.from(colMap.entries())
    .sort((a, b) => {
      const rankA = orderRank.get(a[0]) ?? 9999;
      const rankB = orderRank.get(b[0]) ?? 9999;
      return rankA - rankB || a[1].localeCompare(b[1], 'zh-Hant');
    })
    .map(([id, name]) => ({ id, name, icon: iconById.get(id) }));
}

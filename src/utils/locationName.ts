import {
  DEFAULT_INVENTORY_LOCATIONS,
  LEGACY_LOCATION_IDS,
  LOCATION_NAME_MAX_LENGTH,
} from '@/types/inventory';

export { LOCATION_NAME_MAX_LENGTH };

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UUID_GLOBAL_PATTERN = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

const DEFAULT_NAME_BY_ID: Record<string, string> = Object.fromEntries(
  DEFAULT_INVENTORY_LOCATIONS.flatMap((loc) => [
    [loc.id.toLowerCase(), loc.name],
    [loc.legacyKey.toLowerCase(), loc.name],
  ])
);

export function isUuidLike(value: string): boolean {
  return UUID_PATTERN.test(value.trim());
}

/**
 * 解析據點顯示名稱，確保畫面絕不直接露出原始 UUID：
 * 1. 目前據點清單（API / Mock）中的最新名稱
 * 2. 快照名稱（若非空白且不是 UUID／id 本身）
 * 3. 預設／系統據點對照表（門市現貨、後方倉庫、公司總倉、調度暫存、退貨品、預購保留）
 * 4. 若為已刪除的自訂據點且無快照名稱，顯示「已刪除據點」
 */
export function resolveLocationDisplayName(
  locationId: string,
  locations?: ReadonlyArray<{ id: string; name: string }>,
  candidateName?: string | null
): string {
  const rawId = (locationId ?? '').trim();
  const canonicalId = LEGACY_LOCATION_IDS[rawId] ?? rawId;

  if (locations && locations.length > 0) {
    const matched = locations.find((loc) => loc.id === canonicalId || loc.id === rawId);
    if (matched?.name?.trim() && !isUuidLike(matched.name)) {
      return matched.name.trim();
    }
  }

  const trimmedCandidate = (candidateName ?? '').trim();
  if (
    trimmedCandidate &&
    trimmedCandidate !== rawId &&
    trimmedCandidate !== canonicalId &&
    !isUuidLike(trimmedCandidate)
  ) {
    return trimmedCandidate;
  }

  const preset =
    DEFAULT_NAME_BY_ID[canonicalId.toLowerCase()] ?? DEFAULT_NAME_BY_ID[rawId.toLowerCase()];
  if (preset) return preset;

  if (!rawId || isUuidLike(rawId)) {
    return '已刪除據點';
  }
  return rawId;
}

/** 將摘要文字中可能殘留的據點 UUID 替換為人類可讀據點名稱。 */
export function sanitizeSummaryText(
  summaryText: string,
  locations?: ReadonlyArray<{ id: string; name: string }>
): string {
  if (!summaryText) return summaryText;
  return summaryText.replace(UUID_GLOBAL_PATTERN, (uuid) =>
    resolveLocationDisplayName(uuid, locations)
  );
}

/** Empty, or longer than the backend limit, after trim. */
export function validateLocationName(name: string): string | null {
  const trimmed = name.trim();
  if (!trimmed) return '請輸入地點名稱';
  if (trimmed.length > LOCATION_NAME_MAX_LENGTH) {
    return `據點名稱最多 ${LOCATION_NAME_MAX_LENGTH} 個字`;
  }
  return null;
}

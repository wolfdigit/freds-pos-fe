/** 報表篩選的空結果記號。不送參數仍代表全部，跟既有 API 相容。 */
export const NONE_FILTER = '__none__';

export type MultiSelection = { kind: 'all' } | { kind: 'none' } | { kind: 'some'; ids: string[] };

export const ALL_SELECTED: MultiSelection = { kind: 'all' };

/** 第一個選項亮起：全部都選，或每一個已知選項都在 some 裡。 */
export function isAllOn(selection: MultiSelection, ids: readonly string[]): boolean {
  if (selection.kind === 'all') return true;
  if (selection.kind === 'none' || ids.length === 0) return false;
  return ids.every((id) => selection.ids.includes(id));
}

export function isItemOn(selection: MultiSelection, id: string, ids: readonly string[]): boolean {
  if (!ids.includes(id)) return false;
  if (selection.kind === 'all') return true;
  if (selection.kind === 'none') return false;
  return selection.ids.includes(id);
}

/** 全亮時改成全關；否則全部亮起。 */
export function toggleAll(selection: MultiSelection, ids: readonly string[]): MultiSelection {
  return isAllOn(selection, ids) ? { kind: 'none' } : { kind: 'all' };
}

/** 個別開關。選滿已知選項時回到 all，一個都不剩時是 none。 */
export function toggleOne(selection: MultiSelection, id: string, ids: readonly string[]): MultiSelection {
  const current = selection.kind === 'all' ? [...ids] : selection.kind === 'none' ? [] : [...selection.ids];
  const without = current.filter((item) => item !== id);
  const next = current.includes(id) ? without : [...without, id];
  return normalizeSome(next, ids);
}

/** 清單變了之後，拿掉已經不存在的 id。all / none 不動。 */
export function pruneSelection(selection: MultiSelection, ids: readonly string[]): MultiSelection {
  if (selection.kind !== 'some') return selection;
  return normalizeSome(selection.ids, ids);
}

function normalizeSome(chosen: readonly string[], ids: readonly string[]): MultiSelection {
  const known = ids.filter((id) => chosen.includes(id));
  if (known.length === 0) return { kind: 'none' };
  if (ids.length > 0 && known.length === ids.length) return { kind: 'all' };
  return { kind: 'some', ids: known };
}

/** all 不送；none 送 __none__；其餘送選到的 id。 */
export function selectionQuery(selection: MultiSelection): string[] | undefined {
  if (selection.kind === 'all') return undefined;
  if (selection.kind === 'none' || selection.ids.length === 0) return [NONE_FILTER];
  return selection.ids;
}

/**
 * 查詢參數正規化。undefined = 不限；[] = 沒有任何一筆；其餘是 OR。
 * 空白與 all 忽略。只有 __none__ 時是空結果。
 */
export function normalizeMultiQuery(value: string | readonly string[] | null | undefined): string[] | undefined {
  if (value == null) return undefined;
  const raw = typeof value === 'string' ? [value] : [...value];
  const names = raw.map((item) => item.trim()).filter((item) => item !== '' && item !== 'all');
  if (names.length === 0) return undefined;
  if (names.every((item) => item === NONE_FILTER)) return [];
  return names.filter((item) => item !== NONE_FILTER);
}

export function matchesMulti(actual: string | null | undefined, value: string | readonly string[] | null | undefined): boolean {
  const names = normalizeMultiQuery(value);
  if (names === undefined) return true;
  if (names.length === 0) return false;
  return names.includes(actual ?? '');
}

export function matchesAny(actuals: readonly string[], value: string | readonly string[] | null | undefined): boolean {
  const names = normalizeMultiQuery(value);
  if (names === undefined) return true;
  if (names.length === 0) return false;
  return actuals.some((item) => names.includes(item));
}

/** 全部，或選了不只一間時，表格才顯示門市欄。 */
export function showsStoreColumn(selection: MultiSelection): boolean {
  if (selection.kind === 'all') return true;
  if (selection.kind === 'none') return false;
  return selection.ids.length !== 1;
}

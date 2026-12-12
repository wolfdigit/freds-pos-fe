import type { StoreDto } from '@/types/system';

export const ALL_STORES_LABEL = '所有門市';

/**
 * 門市按鈕（不含「所有門市」，那個由複選列另外畫在最前面）。
 * 順序：目前登入門市、其他門市依名稱。已刪除的門市沒有按鈕，訂單只在「所有門市」亮起時出現。
 */
export function reportStoreNames(stores: readonly StoreDto[], loginStoreName: string): string[] {
  const login = loginStoreName.trim();
  const names = [...new Set(stores.map((store) => store.name.trim()).filter(Boolean))];
  const others = names.filter((name) => name !== login).sort((a, b) => a.localeCompare(b, 'zh-Hant'));
  return login ? [login, ...others] : others;
}

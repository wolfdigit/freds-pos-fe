import { describe, expect, it } from 'vitest';
import {
  ALL_SELECTED,
  defaultCashierSelection,
  defaultStoreSelection,
  isAllOn,
  isItemOn,
  matchesMulti,
  normalizeMultiQuery,
  pruneSelection,
  selectionQuery,
  toggleAll,
  toggleOne,
} from './reportMultiFilter';

const ids = ['奇可門市', '台南快閃店', '台北旗艦店'];

describe('report multi filter', () => {
  it('only selects all with the first button, and does nothing when everything is already on', () => {
    expect(toggleAll(ALL_SELECTED, ids)).toEqual({ kind: 'all' });
    const restored = toggleAll({ kind: 'some', ids: ['奇可門市'] }, ids);
    expect(restored).toEqual({ kind: 'all' });
    expect(isItemOn(restored, '台南快閃店', ids)).toBe(true);
    expect(selectionQuery(restored)).toBeUndefined();
    expect(toggleAll({ kind: 'none' }, ids)).toEqual({ kind: 'all' });
  });

  it('selects only the clicked option when every option is on', () => {
    const only = toggleOne(ALL_SELECTED, '奇可門市', ids);
    expect(only).toEqual({ kind: 'some', ids: ['奇可門市'] });
    expect(isAllOn(only, ids)).toBe(false);
    expect(selectionQuery(only)).toEqual(['奇可門市']);
    // 每一個已知選項都在 some 裡也算全選。
    expect(toggleOne({ kind: 'some', ids: [...ids] }, '台南快閃店', ids)).toEqual({ kind: 'some', ids: ['台南快閃店'] });
  });

  it('toggles individual options in a partial selection and never leaves the row empty', () => {
    const two = toggleOne({ kind: 'some', ids: ['奇可門市'] }, '台南快閃店', ids);
    expect(two).toEqual({ kind: 'some', ids: ['奇可門市', '台南快閃店'] });

    const one = toggleOne(two, '台南快閃店', ids);
    expect(one).toEqual({ kind: 'some', ids: ['奇可門市'] });

    // 取消最後一個時回到全選。
    expect(toggleOne(one, '奇可門市', ids)).toEqual({ kind: 'all' });

    const all = toggleOne(two, '台北旗艦店', ids);
    expect(all).toEqual({ kind: 'all' });

    expect(toggleOne({ kind: 'none' }, '奇可門市', ids)).toEqual({ kind: 'some', ids: ['奇可門市'] });
  });

  it('keeps the only option on when the row has a single option', () => {
    expect(toggleOne(ALL_SELECTED, '奇可門市', ['奇可門市'])).toEqual({ kind: 'all' });
  });

  it('drops ids that are no longer in the list', () => {
    expect(pruneSelection({ kind: 'some', ids: ['gone', '奇可門市'] }, ids)).toEqual({
      kind: 'some',
      ids: ['奇可門市'],
    });
    expect(pruneSelection({ kind: 'some', ids: ['gone'] }, ids)).toEqual({ kind: 'none' });
    expect(pruneSelection(ALL_SELECTED, ids)).toEqual(ALL_SELECTED);
  });

  it('defaults the store filter to the login store, or all stores without one', () => {
    expect(defaultStoreSelection('奇可門市')).toEqual({ kind: 'some', ids: ['奇可門市'] });
    expect(defaultStoreSelection('  ')).toEqual({ kind: 'all' });
    expect(defaultStoreSelection('')).toEqual({ kind: 'all' });
  });

  it('defaults the cashier filter to the current user only when they are in the list', () => {
    expect(defaultCashierSelection('acct-a', ['acct-a', 'acct-b'])).toEqual({ kind: 'some', ids: ['acct-a'] });
    expect(defaultCashierSelection('acct-z', ['acct-a', 'acct-b'])).toEqual({ kind: 'all' });
    expect(defaultCashierSelection('', ['acct-a'])).toEqual({ kind: 'all' });
    expect(defaultCashierSelection('acct-a', [])).toEqual({ kind: 'all' });
  });

  it('treats a blank or all query as unrestricted and __none__ as no rows', () => {
    expect(normalizeMultiQuery(undefined)).toBeUndefined();
    expect(normalizeMultiQuery('all')).toBeUndefined();
    expect(normalizeMultiQuery(['', 'all'])).toBeUndefined();
    expect(normalizeMultiQuery('__none__')).toEqual([]);
    expect(normalizeMultiQuery(['現金', '__none__'])).toEqual(['現金']);
    expect(matchesMulti('奇可門市', ['奇可門市', '台南快閃店'])).toBe(true);
    expect(matchesMulti('台北旗艦店', ['奇可門市'])).toBe(false);
    expect(matchesMulti('奇可門市', '__none__')).toBe(false);
    expect(matchesMulti('奇可門市', undefined)).toBe(true);
  });
});

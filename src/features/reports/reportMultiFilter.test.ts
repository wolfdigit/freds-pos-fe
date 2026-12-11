import { describe, expect, it } from 'vitest';
import {
  ALL_SELECTED,
  isAllOn,
  isItemOn,
  matchesMulti,
  normalizeMultiQuery,
  pruneSelection,
  selectionQuery,
  toggleAll,
  toggleOne,
} from './reportMultiFilter';

const ids = ['奇可門市', '台南快閃店'];

describe('report multi filter', () => {
  it('turns every option on with the first button, and off again with the same button', () => {
    const cleared = toggleAll(ALL_SELECTED, ids);
    expect(cleared).toEqual({ kind: 'none' });
    expect(isAllOn(cleared, ids)).toBe(false);
    expect(isItemOn(cleared, '奇可門市', ids)).toBe(false);

    const restored = toggleAll(cleared, ids);
    expect(restored).toEqual({ kind: 'all' });
    expect(isItemOn(restored, '台南快閃店', ids)).toBe(true);
    expect(selectionQuery(restored)).toBeUndefined();
    expect(selectionQuery(cleared)).toEqual(['__none__']);
  });

  it('toggles one option and returns to all only when every option is on', () => {
    const oneOff = toggleOne(ALL_SELECTED, '奇可門市', ids);
    expect(oneOff).toEqual({ kind: 'some', ids: ['台南快閃店'] });
    expect(isAllOn(oneOff, ids)).toBe(false);
    expect(selectionQuery(oneOff)).toEqual(['台南快閃店']);

    const both = toggleOne(oneOff, '奇可門市', ids);
    expect(both).toEqual({ kind: 'all' });

    const onlyOne = toggleOne({ kind: 'none' }, '奇可門市', ids);
    expect(onlyOne).toEqual({ kind: 'some', ids: ['奇可門市'] });
    expect(toggleOne(onlyOne, '奇可門市', ids)).toEqual({ kind: 'none' });
  });

  it('drops ids that are no longer in the list', () => {
    expect(pruneSelection({ kind: 'some', ids: ['gone', '奇可門市'] }, ids)).toEqual({
      kind: 'some',
      ids: ['奇可門市'],
    });
    expect(pruneSelection({ kind: 'some', ids: ['gone'] }, ids)).toEqual({ kind: 'none' });
    expect(pruneSelection(ALL_SELECTED, ids)).toEqual(ALL_SELECTED);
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

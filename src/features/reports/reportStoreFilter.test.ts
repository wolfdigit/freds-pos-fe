import { describe, expect, it } from 'vitest';
import type { StoreDto } from '@/types/system';
import { reportStoreNames } from './reportStoreFilter';

const store = (name: string) => ({ name }) as StoreDto;

describe('reportStoreNames', () => {
  it('orders the login store first and the other stores by name', () => {
    expect(reportStoreNames([store('台南快閃店'), store('奇可門市'), store('台北旗艦店'), store('奇可門市')], '奇可門市')).toEqual([
      '奇可門市',
      '台北旗艦店',
      '台南快閃店',
    ]);
  });

  it('keeps the login store before the store list loads, and lists stores when there is no login store', () => {
    expect(reportStoreNames([], ' 奇可門市 ')).toEqual(['奇可門市']);
    expect(reportStoreNames([store('奇可門市')], '')).toEqual(['奇可門市']);
  });
});

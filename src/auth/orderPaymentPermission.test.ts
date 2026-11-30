import { describe, expect, it } from 'vitest';
import { canEditOrderPayments } from './permissions';

describe('canEditOrderPayments', () => {
  it('admin edits any store, even without a login store', () => {
    expect(canEditOrderPayments('admin', '', '台南門市')).toBe(true);
    expect(canEditOrderPayments('admin', '奇可門市', '台南門市')).toBe(true);
  });

  it('staff edits only orders checked out at the login store', () => {
    expect(canEditOrderPayments('staff', '奇可門市', '奇可門市')).toBe(true);
    expect(canEditOrderPayments('staff', '奇可門市', '台南門市')).toBe(false);
    expect(canEditOrderPayments('staff', '', '')).toBe(false);
    expect(canEditOrderPayments('staff', '奇可門市', undefined)).toBe(false);
  });

  it('unknown roles cannot edit', () => {
    expect(canEditOrderPayments('', '奇可門市', '奇可門市')).toBe(false);
  });
});

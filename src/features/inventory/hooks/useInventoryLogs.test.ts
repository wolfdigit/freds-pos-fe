import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { productService } from '@/services';
import { businessDateBounds, shiftTaipeiDays, useInventoryLogs } from './useInventoryLogs';

describe('inventory log date filters use Taipei business days', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('sends picked dates as startBusinessDate / endBusinessDate and drops invalid ends', () => {
    expect(businessDateBounds('2026-11-25', '2026-12-01')).toEqual({
      startBusinessDate: '2026-11-25',
      endBusinessDate: '2026-12-01',
    });
    expect(businessDateBounds('', '2026-12-01')).toEqual({ endBusinessDate: '2026-12-01' });
    expect(businessDateBounds('bad', '')).toEqual({});
  });

  it('computes today / 7 / 30 day presets on the Taipei calendar while the browser is elsewhere', async () => {
    // 洛杉磯 11/30 09:30 = 台北 12/01 01:30。
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-30T17:30:00Z'));
    expect(shiftTaipeiDays(0)).toBe('2026-12-01');
    expect(shiftTaipeiDays(-6)).toBe('2026-11-25');

    const search = vi
      .spyOn(productService, 'searchInventoryLogs')
      .mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 20 } as never);
    const { result } = renderHook(() => useInventoryLogs(true));
    await waitFor(() => expect(search).toHaveBeenCalled());
    expect(search.mock.lastCall![0]).not.toHaveProperty('startBusinessDate');

    act(() => result.current.applyDatePreset('today'));
    await waitFor(() =>
      expect(search.mock.lastCall![0]).toMatchObject({ startBusinessDate: '2026-12-01', endBusinessDate: '2026-12-01' })
    );
    act(() => result.current.applyDatePreset('7d'));
    await waitFor(() =>
      expect(search.mock.lastCall![0]).toMatchObject({ startBusinessDate: '2026-11-25', endBusinessDate: '2026-12-01' })
    );
    act(() => result.current.applyDatePreset('30d'));
    await waitFor(() =>
      expect(search.mock.lastCall![0]).toMatchObject({ startBusinessDate: '2026-11-02', endBusinessDate: '2026-12-01' })
    );
    expect(search.mock.lastCall![0]).not.toHaveProperty('startDate');
  });
});

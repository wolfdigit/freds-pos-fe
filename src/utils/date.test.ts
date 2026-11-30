import { describe, expect, it } from 'vitest';
import { formatDate, formatDateTime, formatReceiptDateTime, isYmd, shiftYmd, taipeiDate, taipeiToday } from './date';

// 測試的瀏覽器時區是 America/Los_Angeles（見 vitest.config.ts）。
describe('display follows the browser time zone', () => {
  it('formats absolute instants in the browser zone', () => {
    expect(formatDateTime('2026-11-30T16:30:00Z')).toBe('2026-11-30 08:30');
    expect(formatDate('2026-11-30T16:30:00Z')).toBe('2026-11-30');
    expect(formatReceiptDateTime('2026-11-30T16:30:05Z')).toBe('2026-11-30 08:30:05');
    expect(formatReceiptDateTime('2026-12-01T00:30:05+08:00')).toBe('2026-11-30 08:30:05');
  });

  it('keeps naive wall clocks and bad values as they are', () => {
    expect(formatReceiptDateTime('2026-11-30 10:05')).toBe('2026-11-30 10:05');
    expect(formatReceiptDateTime('2026-11-30T10:05:09')).toBe('2026-11-30 10:05:09');
    expect(formatReceiptDateTime('not a date')).toBe('not a date');
    expect(formatReceiptDateTime(null)).toBe('');
  });
});

describe('business day is fixed to Asia/Taipei', () => {
  it('maps instants to the Taipei calendar day', () => {
    expect(taipeiDate('2026-11-30T15:59:59Z')).toBe('2026-11-30');
    expect(taipeiDate('2026-11-30T16:00:00Z')).toBe('2026-12-01');
    expect(taipeiDate(new Date('2026-12-31T16:00:00Z'))).toBe('2027-01-01');
    expect(taipeiDate('nope')).toBe('');
    expect(taipeiToday(new Date('2026-11-30T17:30:00Z'))).toBe('2026-12-01');
  });

  it('shifts and validates YYYY-MM-DD as plain calendar days', () => {
    expect(shiftYmd('2026-12-01', -1)).toBe('2026-11-30');
    expect(shiftYmd('2026-03-01', -1)).toBe('2026-02-28');
    expect(shiftYmd('2026-12-31', 1)).toBe('2027-01-01');
    expect(shiftYmd('2026-12-01', -29)).toBe('2026-11-02');
    expect(shiftYmd('bad', 1)).toBe('');
    expect(isYmd('2026-02-29')).toBe(false);
    expect(isYmd('2028-02-29')).toBe(true);
    expect(isYmd('2026-1-01')).toBe(false);
  });
});

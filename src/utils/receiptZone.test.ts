import { afterEach, describe, expect, it } from 'vitest';
import { formatReceiptDateTimeWithZone, gmtOffsetLabel } from './date';

const ORIGINAL_TZ = process.env.TZ;

function inZone<T>(tz: string, run: () => T): T {
  process.env.TZ = tz;
  return run();
}

describe('receipt time adds a GMT offset only outside +08:00', () => {
  afterEach(() => {
    process.env.TZ = ORIGINAL_TZ;
  });

  it('has no suffix in Taipei', () => {
    inZone('Asia/Taipei', () => {
      expect(formatReceiptDateTimeWithZone('2026-11-30T16:30:15Z')).toBe('2026-12-01 00:30:15');
    });
  });

  it('shows the Los Angeles offset at the receipt instant (PST and PDT)', () => {
    inZone('America/Los_Angeles', () => {
      expect(formatReceiptDateTimeWithZone('2026-11-30T16:30:15Z')).toBe('2026-11-30 08:30:15 (GMT-8)');
      expect(formatReceiptDateTimeWithZone('2026-07-01T16:30:15Z')).toBe('2026-07-01 09:30:15 (GMT-7)');
    });
  });

  it('shows half-hour offsets', () => {
    inZone('Asia/Kolkata', () => {
      expect(formatReceiptDateTimeWithZone('2026-11-30T16:30:15Z')).toBe('2026-11-30 22:00:15 (GMT+5:30)');
    });
  });

  it('treats other +08:00 zones like Taipei and never suffixes naive strings', () => {
    inZone('Asia/Singapore', () => {
      expect(formatReceiptDateTimeWithZone('2026-11-30T16:30:15Z')).toBe('2026-12-01 00:30:15');
    });
    inZone('America/Los_Angeles', () => {
      expect(formatReceiptDateTimeWithZone('2026-11-30 10:05:09')).toBe('2026-11-30 10:05:09');
      expect(formatReceiptDateTimeWithZone('not a date')).toBe('not a date');
      expect(formatReceiptDateTimeWithZone(undefined)).toBe('');
    });
  });

  it('formats offsets', () => {
    expect(gmtOffsetLabel(-480)).toBe('GMT-8');
    expect(gmtOffsetLabel(330)).toBe('GMT+5:30');
    expect(gmtOffsetLabel(-210)).toBe('GMT-3:30');
    expect(gmtOffsetLabel(0)).toBe('GMT+0');
  });
});

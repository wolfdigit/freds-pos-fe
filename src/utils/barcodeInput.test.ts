import { describe, expect, it } from 'vitest';
import { hasBlockedBarcodeChars, isBarcodeImeEvent, sanitizeBarcodeInput } from './barcodeInput';

describe('sanitizeBarcodeInput', () => {
  it('keeps digits, both letter cases, symbols, and internal spaces', () => {
    expect(sanitizeBarcodeInput('AbC-12/3 .#')).toBe('AbC-12/3 .#');
    expect(sanitizeBarcodeInput('Custom Wheels 300')).toBe('Custom Wheels 300');
    expect(sanitizeBarcodeInput('PR640194')).toBe('PR640194');
  });

  it('strips Chinese, full-width characters, and controls without changing case', () => {
    expect(sanitizeBarcodeInput('PR640194中文')).toBe('PR640194');
    expect(sanitizeBarcodeInput('ＡＢＣ１２３')).toBe('');
    expect(sanitizeBarcodeInput('471abcㄅㄆ123')).toBe('471abc123');
    expect(sanitizeBarcodeInput('ABC\n\t\u007f')).toBe('ABC');
    expect(sanitizeBarcodeInput('  AbC  ')).toBe('  AbC  ');
  });
});

describe('hasBlockedBarcodeChars', () => {
  it('flags only non-ASCII and controls', () => {
    expect(hasBlockedBarcodeChars('AbC-12/3 ')).toBe(false);
    expect(hasBlockedBarcodeChars('中')).toBe(true);
    expect(hasBlockedBarcodeChars('Ａ')).toBe(true);
    expect(hasBlockedBarcodeChars('1\n')).toBe(true);
  });
});

describe('isBarcodeImeEvent', () => {
  const event = (overrides: Partial<{ key: string; keyCode: number; isComposing: boolean }>) =>
    isBarcodeImeEvent({
      key: overrides.key ?? 'a',
      keyCode: overrides.keyCode ?? 65,
      nativeEvent: { isComposing: overrides.isComposing ?? false, keyCode: overrides.keyCode ?? 65 },
    });

  it('detects composition, Process, and keyCode 229', () => {
    expect(event({ isComposing: true })).toBe(true);
    expect(event({ key: 'Process', keyCode: 229 })).toBe(true);
    expect(event({ key: 'Enter', keyCode: 229 })).toBe(true);
    expect(event({ key: 'Enter', keyCode: 13 })).toBe(false);
    expect(event({ key: 'A', keyCode: 65 })).toBe(false);
  });
});

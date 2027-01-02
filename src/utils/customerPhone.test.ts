import { describe, expect, it } from 'vitest';
import { normalizeCustomerPhone, validateCustomerPhone } from './customerPhone';

describe('validateCustomerPhone', () => {
  it('允許常見台灣與國際格式', () => {
    expect(validateCustomerPhone('0912-111-222')).toBeNull();
    expect(validateCustomerPhone('+886912111222')).toBeNull();
    expect(validateCustomerPhone('+886 (0) 912-111-222')).toBeNull();
    expect(validateCustomerPhone('(02)1234-5678')).toBeNull();
    expect(validateCustomerPhone('+81 90 1234 5678')).toBeNull();
  });

  it('允許全形數字', () => {
    expect(validateCustomerPhone('０９１２１１１２２２')).toBeNull();
    expect(validateCustomerPhone('０９１２－１１１－２２２')).toBeNull();
  });

  it('允許開頭全形＋', () => {
    expect(validateCustomerPhone('＋８８６９１２１１１２２２')).toBeNull();
  });

  it('允許 NBSP 等 Unicode 空白', () => {
    expect(validateCustomerPhone('0912\u00A0111\u00A0222')).toBeNull();
    expect(validateCustomerPhone('0912\u3000111 222')).toBeNull();
  });

  it('擋字母與中間的 +', () => {
    expect(validateCustomerPhone('0912abc')).not.toBeNull();
    expect(validateCustomerPhone('０９１２abc')).not.toBeNull();
    expect(validateCustomerPhone('09+12')).not.toBeNull();
    expect(validateCustomerPhone('＋９１＋２')).not.toBeNull();
    expect(validateCustomerPhone('0912\uFEFF111')).not.toBeNull();
  });
});

describe('normalizeCustomerPhone', () => {
  it('+886 轉國內 0 開頭', () => {
    expect(normalizeCustomerPhone('+886912111222')).toBe('0912111222');
    expect(normalizeCustomerPhone('+886(0)912-111-222')).toBe('0912111222');
  });

  it('全形與 NBSP 正規化成同一鍵', () => {
    expect(normalizeCustomerPhone('０９１２－１１１－２２２')).toBe('0912111222');
    expect(normalizeCustomerPhone('＋８８６９１２１１１２２２')).toBe('0912111222');
    expect(normalizeCustomerPhone('0912\u00A0111222')).toBe('0912111222');
  });

  it('其他國碼保留 +', () => {
    expect(normalizeCustomerPhone('+81 90-1234-5678')).toBe('+819012345678');
  });
});

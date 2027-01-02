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

  it('擋字母與中間的 +', () => {
    expect(validateCustomerPhone('0912abc')).not.toBeNull();
    expect(validateCustomerPhone('09+12')).not.toBeNull();
  });
});

describe('normalizeCustomerPhone', () => {
  it('+886 轉國內 0 開頭', () => {
    expect(normalizeCustomerPhone('+886912111222')).toBe('0912111222');
    expect(normalizeCustomerPhone('+886(0)912-111-222')).toBe('0912111222');
  });

  it('其他國碼保留 +', () => {
    expect(normalizeCustomerPhone('+81 90-1234-5678')).toBe('+819012345678');
  });
});
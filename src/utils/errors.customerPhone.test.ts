import { describe, expect, it } from 'vitest';
import { ApiError } from '@/services/api/httpClient';
import {
  CustomerPhoneDuplicateError,
  extractCustomerPhoneDuplicate,
  readCustomerPhoneDuplicate,
} from './errors';

describe('readCustomerPhoneDuplicate', () => {
  it('讀取慣例 BusinessError 形狀的 409 body', () => {
    expect(
      readCustomerPhoneDuplicate({
        code: 'CUSTOMER_PHONE_DUPLICATE',
        message: '重複',
        exactMatch: false,
        existingCustomers: [{ id: '1', name: '甲', phone: '0912' }],
      })
    ).toEqual({
      exactMatch: false,
      existingCustomers: [{ id: '1', name: '甲', phone: '0912' }],
    });
  });
});

describe('extractCustomerPhoneDuplicate', () => {
  it('從 CustomerPhoneDuplicateError 與 ApiError 解析', () => {
    const fromMock = new CustomerPhoneDuplicateError('dup', true, [
      { id: 'a', name: 'A', phone: '09' },
    ]);
    expect(extractCustomerPhoneDuplicate(fromMock)?.exactMatch).toBe(true);

    const fromApi = new ApiError('dup', 409, 'Conflict', '/customers', {
      code: 'CUSTOMER_PHONE_DUPLICATE',
      exactMatch: false,
      existingCustomers: [{ id: 'b', name: 'B', phone: '08' }],
    }, 'CUSTOMER_PHONE_DUPLICATE');
    expect(extractCustomerPhoneDuplicate(fromApi)?.existingCustomers[0].name).toBe('B');
  });
});
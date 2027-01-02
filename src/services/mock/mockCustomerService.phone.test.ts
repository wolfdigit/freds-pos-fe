import { beforeEach, describe, expect, it } from 'vitest';
import { MockCustomerService } from './mockCustomerService';
import { setCustomers } from './storageHelper';
import { BusinessError } from '@/utils/errors';

describe('MockCustomerService phone validation', () => {
  const service = new MockCustomerService();

  beforeEach(() => {
    localStorage.clear();
    setCustomers([]);
  });

  it('接受全形數字、開頭全形＋與 NBSP', async () => {
    const fullwidth = await service.createCustomer({
      name: '全形甲',
      phone: '０９１２３４５６７８',
    });
    expect(fullwidth.phone).toBe('０９１２３４５６７８');

    const plus = await service.createCustomer({
      name: '全形乙',
      phone: '＋８８６９８７６５４３２１',
      confirmDuplicatePhone: true,
    });
    expect(plus.phone).toBe('＋８８６９８７６５４３２１');

    const nbsp = await service.createCustomer({
      name: '空白丙',
      phone: '0911\u00A0222333',
    });
    expect(nbsp.phone).toBe('0911\u00A0222333');
  });

  it('拒絕含字母的電話', async () => {
    await expect(
      service.createCustomer({ name: '字母丁', phone: '0912abc' })
    ).rejects.toMatchObject({ code: 'CUSTOMER_PHONE_INVALID' } satisfies Partial<BusinessError>);
  });
});

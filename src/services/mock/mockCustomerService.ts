import type { ICustomerService } from '@/services/interfaces/ICustomerService';
import type {
  Customer,
  CreateCustomerRequest,
  UpdateCustomerRequest,
  CustomerSearchParams,
  CustomerSearchResponse,
} from '@/types/customer';
import { getVipTierName } from '@/types/customer';
import { getCustomers, setCustomers, simulateDelay } from './storageHelper';
import { nowIso } from '@/utils/date';
import { normalizeCustomerPhone, validateCustomerPhone } from '@/utils/customerPhone';
import { BusinessError, CustomerPhoneDuplicateError, type ExistingCustomerBrief } from '@/utils/errors';

function toBrief(customers: Customer[]): ExistingCustomerBrief[] {
  return customers.map((c) => ({ id: c.id, name: c.name, phone: c.phone }));
}

function throwPhoneDuplicate(exactMatch: boolean, matches: Customer[]): never {
  const message = exactMatch ? '此電話與既有會員的電話格式完全相同' : '電話號碼與其他會員重複';
  throw new CustomerPhoneDuplicateError(message, exactMatch, toBrief(matches));
}

function assertPhoneAvailable(
  customers: Customer[],
  phone: string,
  normalized: string,
  confirmDuplicatePhone: boolean | undefined,
  excludeId?: string
): void {
  const others = excludeId ? customers.filter((c) => c.id !== excludeId) : customers;

  const exactMatches = others.filter((c) => c.phone === phone);
  if (exactMatches.length > 0) throwPhoneDuplicate(true, exactMatches);

  const normMatches = others.filter((c) => normalizeCustomerPhone(c.phone) === normalized);
  if (normMatches.length > 0 && !confirmDuplicatePhone) {
    throwPhoneDuplicate(false, normMatches);
  }
}

export class MockCustomerService implements ICustomerService {
  async searchCustomers(params?: CustomerSearchParams | string): Promise<CustomerSearchResponse> {
    await simulateDelay();
    const customers = getCustomers();

    let keyword = '';
    let vipTier: CustomerSearchParams['vipTier'] = 'ALL';
    let page = 1;
    let pageSize = 20;

    if (typeof params === 'string') {
      keyword = params.trim();
    } else if (params) {
      keyword = params.keyword?.trim() || '';
      vipTier = params.vipTier || 'ALL';
      page = Math.max(1, params.page || 1);
      pageSize = Math.min(100, Math.max(1, params.pageSize || 20));
    }

    let filtered = [...customers];

    if (keyword) {
      const q = keyword.toLowerCase();
      const normalizedKeyword = normalizeCustomerPhone(keyword);
      filtered = filtered.filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          normalizeCustomerPhone(c.phone).includes(normalizedKeyword) ||
          (c.email && c.email.toLowerCase().includes(q))
      );
    }

    if (vipTier && vipTier !== 'ALL') {
      filtered = filtered.filter((c) => c.vipTier === vipTier);
    }

    filtered.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant'));

    const total = filtered.length;
    const startIndex = (page - 1) * pageSize;
    const items = filtered.slice(startIndex, startIndex + pageSize);

    return {
      items,
      page,
      pageSize,
      total,
    };
  }

  async getCustomerById(id: string): Promise<Customer | null> {
    await simulateDelay();
    return getCustomers().find((c) => c.id === id) ?? null;
  }

  async createCustomer(request: CreateCustomerRequest): Promise<Customer> {
    await simulateDelay();
    const customers = getCustomers();

    const phone = request.phone.trim();
    const invalid = validateCustomerPhone(phone);
    if (invalid) throw new BusinessError('CUSTOMER_PHONE_INVALID', invalid);

    const normalized = normalizeCustomerPhone(phone);
    assertPhoneAvailable(customers, phone, normalized, request.confirmDuplicatePhone);

    const email = request.email ? request.email.trim() : null;
    if (email && customers.some((c) => c.email && c.email.toLowerCase() === email.toLowerCase())) {
      throw new BusinessError('CUSTOMER_EMAIL_DUPLICATE', '電子信箱已存在');
    }

    const tier = request.vipTier || 'normal';
    const newCustomer: Customer = {
      id: `cust-${Date.now()}`,
      name: request.name.trim(),
      phone,
      email,
      vipTier: tier,
      vipTierName: getVipTierName(tier),
      totalSpent: 0,
      note: request.note?.trim() || undefined,
      createdAt: nowIso(),
      createdBy: '系統管理員',
      updatedAt: nowIso(),
      updatedBy: '系統管理員',
    };

    setCustomers([...customers, newCustomer]);
    return newCustomer;
  }

  async updateCustomer(id: string, request: UpdateCustomerRequest): Promise<Customer | null> {
    await simulateDelay();
    const customers = getCustomers();
    const idx = customers.findIndex((c) => c.id === id);
    if (idx === -1) return null;

    const current = customers[idx];

    if (request.phone !== undefined) {
      const phone = request.phone.trim();
      if (phone !== current.phone) {
        const invalid = validateCustomerPhone(phone);
        if (invalid) throw new BusinessError('CUSTOMER_PHONE_INVALID', invalid);

        const normalized = normalizeCustomerPhone(phone);
        assertPhoneAvailable(customers, phone, normalized, request.confirmDuplicatePhone, id);
      }
    }

    if (request.email !== undefined && request.email !== null) {
      const email = request.email.trim();
      if (
        email &&
        email.toLowerCase() !== current.email?.toLowerCase() &&
        customers.some((c) => c.id !== id && c.email && c.email.toLowerCase() === email.toLowerCase())
      ) {
        throw new BusinessError('CUSTOMER_EMAIL_DUPLICATE', '電子信箱已存在');
      }
    }

    const nextTier = request.vipTier ?? current.vipTier;
    const updatedCustomer: Customer = {
      ...current,
      name: request.name !== undefined ? request.name.trim() : current.name,
      phone: request.phone !== undefined ? request.phone.trim() : current.phone,
      email:
        request.email === null
          ? null
          : request.email !== undefined
            ? request.email.trim() || null
            : current.email,
      vipTier: nextTier,
      vipTierName: getVipTierName(nextTier),
      note: request.note !== undefined ? request.note.trim() || undefined : current.note,
      createdAt: current.createdAt,
      createdBy: current.createdBy,
      updatedAt: nowIso(),
      updatedBy: '系統管理員',
    };

    const nextCustomers = [...customers];
    nextCustomers[idx] = updatedCustomer;
    setCustomers(nextCustomers);
    return updatedCustomer;
  }

  async deleteCustomer(id: string): Promise<void> {
    await simulateDelay();
    const customers = getCustomers();
    setCustomers(customers.filter((c) => c.id !== id));
  }

  async updateCustomerSpending(customerId: string, amount: number): Promise<boolean> {
    await simulateDelay();
    const customers = getCustomers();
    const idx = customers.findIndex((c) => c.id === customerId);
    if (idx === -1) return false;

    const nextCustomers = [...customers];
    nextCustomers[idx] = {
      ...nextCustomers[idx],
      totalSpent: nextCustomers[idx].totalSpent + amount,
      updatedAt: nowIso(),
    };
    setCustomers(nextCustomers);
    return true;
  }
}
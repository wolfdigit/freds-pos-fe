export type BusinessErrorCode =
  | 'INSUFFICIENT_STORE_STOCK'
  | 'INSUFFICIENT_INVENTORY'
  | 'LOCATION_NOT_EMPTY'
  | 'LAST_LOCATION'
  | 'SYSTEM_LOCATION'
  | 'LOCATION_NAME_TAKEN'
  | 'LOCATION_NAME_TOO_LONG'
  | 'INVENTORY_LOCATION_IN_USE'
  | 'RETURN_QTY_EXCEEDED'
  | 'INVALID_RETURN_CUSTOMER'
  | 'RETURN_ORIGINAL_DATES_MIXED'
  | 'PAYMENT_INSUFFICIENT'
  | 'INVALID_PAYMENT'
  | 'PAYMENT_EDIT_FORBIDDEN'
  | 'PRODUCT_NOT_FOUND'
  | 'PRODUCT_SKU_DUPLICATE'
  | 'PRODUCT_NOT_IN_STORE'
  | 'CUSTOMER_NOT_FOUND'
  | 'CUSTOMER_PHONE_INVALID'
  | 'CUSTOMER_PHONE_DUPLICATE'
  | 'CUSTOMER_EMAIL_DUPLICATE'
  | 'ORDER_NOT_FOUND'
  | 'LOCATION_NOT_FOUND'
  | 'INVALID_LOCATION_TRANSFER'
  | 'TARGET_LOCATION_NOT_FOUND'
  | 'INVALID_STORE_NAME'
  | 'DUPLICATE_STORE_NAME'
  | 'CANNOT_DELETE_LAST_STORE'
  | 'STORE_NOT_FOUND'
  | 'CASHIER_NOT_FOUND'
  | 'STORAGE_CORRUPTED'
  | 'AUTH_FORBIDDEN'
  | 'ACCOUNT_ROLE_INVALID'
  | 'ACCOUNT_LAST_ADMIN'
  | 'ACCOUNT_SELF_PROTECTED'
  | 'ACCOUNT_NAME_REQUIRED'
  /** Mock 用：對應後端 422 請求格式錯誤。 */
  | 'VALIDATION_ERROR';

export class BusinessError extends Error {
  constructor(
    public code: BusinessErrorCode,
    message: string
  ) {
    super(message);
    this.name = 'BusinessError';
  }
}

export interface ExistingCustomerBrief {
  id: string;
  name: string;
  phone: string;
}

export interface CustomerPhoneDuplicatePayload {
  exactMatch: boolean;
  existingCustomers: ExistingCustomerBrief[];
}

function parseExistingCustomers(value: unknown): ExistingCustomerBrief[] {
  if (!Array.isArray(value)) return [];
  const items: ExistingCustomerBrief[] = [];
  for (const row of value) {
    if (!row || typeof row !== 'object') continue;
    const record = row as Record<string, unknown>;
    const id = typeof record.id === 'string' ? record.id : '';
    const name = typeof record.name === 'string' ? record.name : '';
    const phone = typeof record.phone === 'string' ? record.phone : '';
    if (id && name && phone) items.push({ id, name, phone });
  }
  return items;
}

function businessErrorCodeFromBody(body: Record<string, unknown>): string | null {
  if (typeof body.code === 'string' && body.code.trim()) return body.code.trim();
  if (typeof body.error === 'string' && body.error.trim()) return body.error.trim();
  return null;
}

/** 從 409 回應 body 解析電話重複細節（慣例：`{ code, message, exactMatch?, existingCustomers? }`）。 */
export function readCustomerPhoneDuplicate(body: unknown): CustomerPhoneDuplicatePayload | null {
  if (!body || typeof body !== 'object') return null;
  const record = body as Record<string, unknown>;
  const code = businessErrorCodeFromBody(record);
  if (code !== 'CUSTOMER_PHONE_DUPLICATE') return null;
  return {
    exactMatch: record.exactMatch === true,
    existingCustomers: parseExistingCustomers(record.existingCustomers),
  };
}

export class CustomerPhoneDuplicateError extends BusinessError {
  constructor(
    message: string,
    public exactMatch: boolean,
    public existingCustomers: ExistingCustomerBrief[]
  ) {
    super('CUSTOMER_PHONE_DUPLICATE', message);
    this.name = 'CustomerPhoneDuplicateError';
  }
}

export function extractCustomerPhoneDuplicate(err: unknown): CustomerPhoneDuplicatePayload | null {
  if (err instanceof CustomerPhoneDuplicateError) {
    return { exactMatch: err.exactMatch, existingCustomers: err.existingCustomers };
  }
  if (!err || typeof err !== 'object') return null;
  const record = err as {
    name?: string;
    code?: string | null;
    status?: number;
    responseBody?: unknown;
  };
  const code = typeof record.code === 'string' ? record.code : null;
  if (code === 'CUSTOMER_PHONE_DUPLICATE' && record.name === 'BusinessError') {
    return readCustomerPhoneDuplicate({ code, ...(record as Record<string, unknown>) }) ?? {
      exactMatch: false,
      existingCustomers: [],
    };
  }
  if (record.name === 'ApiError' && record.status === 409 && code === 'CUSTOMER_PHONE_DUPLICATE') {
    return (
      readCustomerPhoneDuplicate(record.responseBody) ?? {
        exactMatch: false,
        existingCustomers: [],
      }
    );
  }
  return null;
}

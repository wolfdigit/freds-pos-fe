/** 與後端 CUSTOMER_PHONE_INVALID 對應的欄位提示。 */
export const CUSTOMER_PHONE_INVALID_MESSAGE =
  '電話格式不正確：僅允許數字、開頭的 +、空白、-、括號；不可含字母或其他符號';

const FULLWIDTH_DIGIT_START = 0xff10;
const ASCII_ZERO = 0x30;

function toHalfWidthChar(ch: string): string {
  const code = ch.charCodeAt(0);
  if (code >= FULLWIDTH_DIGIT_START && code <= FULLWIDTH_DIGIT_START + 9) {
    return String.fromCharCode(code - FULLWIDTH_DIGIT_START + ASCII_ZERO);
  }
  if (ch === '（') return '(';
  if (ch === '）') return ')';
  if (ch === '＋') return '+';
  if (ch === '－') return '-';
  return ch;
}

export function toHalfWidthPhone(input: string): string {
  return Array.from(input, toHalfWidthChar).join('');
}

const ALLOWED_PHONE_PATTERN = /^[\d\s+\-()（）]+$/;

/** 驗證 trim 後的電話；通過回傳 null，失敗回傳錯誤訊息。 */
export function validateCustomerPhone(phone: string): string | null {
  const trimmed = phone.trim();
  if (!trimmed) return '請填寫手機號碼';
  if (!ALLOWED_PHONE_PATTERN.test(trimmed)) return CUSTOMER_PHONE_INVALID_MESSAGE;
  const plusCount = (trimmed.match(/\+/g) ?? []).length;
  if (plusCount > 1) return CUSTOMER_PHONE_INVALID_MESSAGE;
  if (plusCount === 1 && trimmed[0] !== '+') return CUSTOMER_PHONE_INVALID_MESSAGE;
  return null;
}

/** 搜尋/查重用正規化鍵（與後端 phone_normalized 邏輯對齊）。 */
export function normalizeCustomerPhone(phone: string): string {
  let s = toHalfWidthPhone(phone.trim());
  s = s.replace(/[\s\-()（）]/g, '');

  if (s.startsWith('+886')) {
    let rest = s.slice(4);
    if (rest.startsWith('0')) rest = rest.slice(1);
    return `0${rest}`;
  }

  return s;
}
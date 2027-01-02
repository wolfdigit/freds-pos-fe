/** 與後端 CUSTOMER_PHONE_INVALID 對應的欄位提示。 */
export const CUSTOMER_PHONE_INVALID_MESSAGE =
  '電話格式不正確：僅允許數字、開頭的 +、空白、-、括號；不可含字母或其他符號';

/**
 * 與後端 `src/services/phone.py` `_FULLWIDTH_TO_HALFWIDTH` 同一張轉換表。
 * ０-９ → 0-9、＋ → +、－ → -、（ → (、） → )、U+3000 → 半形空白。
 */
const FULLWIDTH_TO_HALFWIDTH: Record<string, string> = {
  '０': '0',
  '１': '1',
  '２': '2',
  '３': '3',
  '４': '4',
  '５': '5',
  '６': '6',
  '７': '7',
  '８': '8',
  '９': '9',
  '＋': '+',
  '－': '-',
  '（': '(',
  '）': ')',
  '\u3000': ' ',
};

/**
 * 對齊 Python `str.isspace()` / `str.strip()` / regex `\s`（Unicode）。
 * 含 NBSP U+00A0；不含 BOM U+FEFF。
 */
const PYTHON_SPACE =
  /[\u0009-\u000D\u001C-\u001F\u0020\u0085\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000]/;

function isPythonSpace(ch: string): boolean {
  return PYTHON_SPACE.test(ch);
}

function pythonStrip(value: string): string {
  const chars = Array.from(value);
  let start = 0;
  let end = chars.length;
  while (start < end && isPythonSpace(chars[start]!)) start += 1;
  while (end > start && isPythonSpace(chars[end - 1]!)) end -= 1;
  return chars.slice(start, end).join('');
}

/** 與後端 `to_halfwidth_phone` 相同：只做轉換表對應，不改其他字元。 */
export function toHalfWidthPhone(input: string): string {
  return Array.from(input, (ch) => FULLWIDTH_TO_HALFWIDTH[ch] ?? ch).join('');
}

/** 驗證電話；通過回傳 null，失敗回傳錯誤訊息。先轉半形再檢查。 */
export function validateCustomerPhone(phone: string): string | null {
  if (!phone || !pythonStrip(phone)) return '請填寫手機號碼';
  const text = pythonStrip(toHalfWidthPhone(phone));
  if (!text) return '請填寫手機號碼';

  for (let index = 0; index < text.length; index += 1) {
    const ch = text[index]!;
    if (ch === '+') {
      if (index !== 0) return CUSTOMER_PHONE_INVALID_MESSAGE;
      continue;
    }
    if (isPythonSpace(ch) || ch === '-' || ch === '(' || ch === ')') continue;
    if (ch >= '0' && ch <= '9') continue;
    return CUSTOMER_PHONE_INVALID_MESSAGE;
  }
  return null;
}

/** 搜尋/查重用正規化鍵（與後端 `normalize_phone` 對齊）。 */
export function normalizeCustomerPhone(phone: string): string {
  const text = toHalfWidthPhone(pythonStrip(phone));
  const compact = Array.from(text)
    .filter((ch) => !(isPythonSpace(ch) || ch === '-' || ch === '(' || ch === ')'))
    .join('');

  if (compact.startsWith('+886')) {
    let rest = compact.slice(4);
    if (rest.startsWith('0')) rest = rest.slice(1);
    return `0${rest}`;
  }

  return compact;
}

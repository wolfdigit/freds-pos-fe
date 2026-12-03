/**
 * 將全形數字（０-９）轉為半形數字（0-9），並移除所有非數字字元。
 */
export function sanitizeDigitsOnly(raw: string): string {
  return raw
    .replace(/[\uFF10-\uFF19]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/[^0-9]/g, '');
}

/**
 * 判斷輸入字串是否包含非半形數字（例如中文、注音符號、英文字母、全形字元等，忽略純空白）。
 */
export function hasNonHalfWidthDigits(raw: string): boolean {
  return /[^0-9\s]/.test(raw);
}

/**
 * 條碼欄位允許的字元：可列印 ASCII（0x20–0x7E）。
 * 含空白（0x20）。既有商品已有中間空白的條碼（例如 "Custom Wheels 300"），
 * 所以輸入過程保留空白；查詢與儲存仍沿用既有的頭尾 trim，不會把中間空白吃掉。
 * 不轉換大小寫。全形、中文與控制字元一律剔除。
 */
function isPrintableAscii(char: string): boolean {
  const code = char.codePointAt(0) ?? 0;
  return code >= 0x20 && code <= 0x7e;
}

/** 留下可列印 ASCII，其餘（中文、全形、控制字元）剔除。不改大小寫、不 trim。 */
export function sanitizeBarcodeInput(raw: string): string {
  let out = '';
  for (const ch of raw) {
    if (isPrintableAscii(ch)) out += ch;
  }
  return out;
}

/** 字串裡有條碼欄位不接受的字元（非 ASCII、全形、控制字元）。 */
export function hasBlockedBarcodeChars(raw: string): boolean {
  for (const ch of raw) {
    if (!isPrintableAscii(ch)) return true;
  }
  return false;
}

/** 輸入法組字中：composition 的 isComposing、Process，或 keyCode 229。 */
export function isBarcodeImeEvent(event: {
  key: string;
  keyCode: number;
  nativeEvent: { isComposing?: boolean; keyCode?: number };
}): boolean {
  const keyCode = event.keyCode || event.nativeEvent.keyCode || 0;
  return Boolean(event.nativeEvent.isComposing) || event.key === 'Process' || keyCode === 229;
}

/** 掃描槍欄位：不要跳出數字鍵盤，也不要自動改大小寫或拼字。 */
export const barcodeScannerProps = {
  inputMode: 'text' as const,
  autoComplete: 'off',
  autoCapitalize: 'off',
  autoCorrect: 'off',
  spellCheck: false as const,
};

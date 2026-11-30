/**
 * 格式化為新台幣整數顯示，例如: NT$ 7,200
 */
export function formatCurrency(amount: number): string {
  if (isNaN(amount)) return 'NT$ 0';
  return `NT$ ${Math.round(amount).toLocaleString('zh-TW')}`;
}

/**
 * 安全金額累加，防止浮點數誤差
 */
export function safeAdd(...numbers: number[]): number {
  return Math.round(numbers.reduce((acc, cur) => acc + (cur || 0), 0));
}

/**
 * 帶正負號的金額：減價顯示 -NT$ 70，加價顯示 +NT$ 50，0 不加符號。
 * 與收據「價格調整」列相同的寫法。
 */
export function formatSignedCurrency(amount: number): string {
  const label = formatCurrency(Math.abs(amount));
  if (Math.round(amount) > 0) return `+${label}`;
  if (Math.round(amount) < 0) return `-${label}`;
  return label;
}

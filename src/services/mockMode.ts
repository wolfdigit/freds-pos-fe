/**
 * Mock / live 開關必須獨立成葉模組，不可放在 services/index.ts。
 * sessionStore 在模組載入時就要讀 isMockService，而 mock 服務又會動態載入
 * sessionStore；兩者若透過同一個 barrel 形成循環，正式打包可能把 isMockService
 * 的 const 排在 sessionStore 初始化之後，瀏覽器會丟出
 * "can't access lexical declaration before initialization"。
 */

function resolveUseMock(): boolean {
  if (typeof window === 'undefined') return true;
  const configValue = window.__APP_CONFIG__?.USE_MOCK;
  if (configValue === false) return false;
  const stored = localStorage.getItem('USE_MOCK');
  if (stored !== null) return stored === 'true';
  return configValue ?? true;
}

export const isMockService = resolveUseMock();

/** Live config cannot be switched into the local demo. */
export const canToggleMockMode =
  typeof window === 'undefined' || window.__APP_CONFIG__?.USE_MOCK !== false;

/**
 * 即時切換 Mock / API 連線模式並重新載入頁面。
 * 若切換後的模式與 public/config.js 預設值一致，則主動清除 localStorage，以確保後續修改 config.js 直接生效。
 */
export const toggleMockMode = (): void => {
  if (!canToggleMockMode) return;
  if (typeof window !== 'undefined') {
    const nextMode = !isMockService;
    const configDefault = window.__APP_CONFIG__?.USE_MOCK ?? true;

    if (nextMode === configDefault) {
      localStorage.removeItem('USE_MOCK');
    } else {
      localStorage.setItem('USE_MOCK', String(nextMode));
    }

    window.location.reload();
  }
};

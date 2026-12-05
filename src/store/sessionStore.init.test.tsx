import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { App } from '@/App';
import { useSessionStore } from '@/store/sessionStore';

/**
 * sessionStore 在模組載入時會讀 isMockService。若改回從 services/index 取這個
 * const，正式打包可能在初始化前就讀到它（TDZ），整個 App 第一幀就會掛掉。
 */
describe('sessionStore initialization', () => {
  it('does not import isMockService from the services barrel', () => {
    const source = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'sessionStore.ts'), 'utf8');
    expect(source).toMatch(/import\s*\{[^}]*\bisMockService\b[^}]*\}\s*from\s*'@\/services\/mockMode'/);
    expect(source).not.toMatch(/import\s*\{[^}]*\bisMockService\b[^}]*\}\s*from\s*'@\/services'/);
  });

  it('can initialize the store and render the app shell', () => {
    expect(typeof useSessionStore.getState().fetchStores).toBe('function');
    expect(() => render(<App />)).not.toThrow();
    // AuthGate / 主畫面至少會畫出應用標題或登入區，確認第一幀有走到 React tree。
    expect(screen.getByRole('button', { name: '出單 / 結帳櫃檯' })).toBeInTheDocument();
  });
});

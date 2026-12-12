import { httpClient } from '@/services/api/httpClient';
import { mockExportCsv } from './mockExportCsv';

export type ExportParamValue = string | number | boolean | null | undefined;
/** 清單篩選物件也可以直接傳進來（例如 ProductSearchParams）。 */
export type ExportParams = object;

const PAGINATION_KEYS = new Set(['page', 'pageSize']);

/** 與 services/index.ts 的 resolveUseMock 相同，但在呼叫當下讀取，方便測試切換。 */
export function mockExportsEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  const configValue = window.__APP_CONFIG__?.USE_MOCK;
  if (configValue === false) return false;
  const stored = localStorage.getItem('USE_MOCK');
  if (stored !== null) return stored === 'true';
  return configValue ?? true;
}

/** 組出 `<list path>/export` 的 query。略過空白、page、pageSize。0 與 false 會保留。 */
export function buildExportPath(path: string, params?: ExportParams): string {
  const [pathname, existing = ''] = path.split('?');
  const query = new URLSearchParams(existing);
  query.delete('page');
  query.delete('pageSize');
  for (const [key, value] of Object.entries(params ?? {})) {
    if (PAGINATION_KEYS.has(key)) continue;
    if (value === undefined || value === null || value === '') continue;
    if (Array.isArray(value)) {
      for (const item of value) {
        if (item === undefined || item === null || item === '') continue;
        query.append(key, String(item));
      }
      continue;
    }
    if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') continue;
    query.set(key, String(value));
  }
  const normalized = pathname.startsWith('/') ? pathname : `/${pathname}`;
  const qs = query.toString();
  return `${normalized}${qs ? `?${qs}` : ''}`;
}

/**
 * 從 Content-Disposition 取出檔名。優先 filename*（UTF-8'' 百分號編碼），其次 filename=。
 */
export function filenameFromContentDisposition(header: string | null | undefined, fallback: string): string {
  if (!header) return fallback;

  const extended = /filename\*\s*=\s*([^;]+)/i.exec(header);
  if (extended) {
    const raw = extended[1].trim().replace(/^"(.*)"$/, '$1');
    const encoded = raw.includes("''") ? raw.slice(raw.indexOf("''") + 2) : raw;
    const value = encoded.trim();
    if (value) {
      try {
        const decoded = decodeURIComponent(value);
        if (decoded) return decoded;
      } catch {
        return value;
      }
    }
  }

  const quoted = /(?:^|;)\s*filename\s*=\s*"([^"]+)"/i.exec(header);
  if (quoted?.[1]) return quoted[1];

  const plain = /(?:^|;)\s*filename\s*=\s*([^;]+)/i.exec(header);
  if (plain?.[1]) {
    const value = plain[1].trim().replace(/^"(.*)"$/, '$1');
    if (value) return value;
  }

  return fallback;
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * GET `<path>`（呼叫端傳入的就是 list path + `/export`），帶與 API client 相同的 Authorization。
 * 用 Blob 與 object URL 觸發下載，不走 `<a href>`（授權在 header）。
 * 檔名取 Content-Disposition 的 filename*，沒有則用 fallbackFilename。
 * 失敗時由 HttpClient 跳出既有的錯誤 toast（toast 本身不取走焦點）。
 */
export async function downloadExport(
  path: string,
  params?: ExportParams,
  fallbackFilename = 'export.csv'
): Promise<void> {
  const endpoint = buildExportPath(path, params);
  if (mockExportsEnabled()) {
    const csv = mockExportCsv(endpoint);
    triggerBlobDownload(new Blob([csv], { type: 'text/csv;charset=utf-8' }), fallbackFilename);
    return;
  }

  const { blob, contentDisposition } = await httpClient.getBlob(endpoint);
  triggerBlobDownload(blob, filenameFromContentDisposition(contentDisposition, fallbackFilename));
}

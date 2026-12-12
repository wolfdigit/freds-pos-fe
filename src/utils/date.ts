/**
 * 時間規則：
 * - 顯示一律跟隨瀏覽器時區（formatDateTime / formatDate / formatReceiptDateTime）。
 * - 營業日固定 Asia/Taipei（taipeiDate / taipeiToday / shiftYmd），送給後端的日期都是台北營業日。
 */
const TAIPEI_TIME_ZONE = 'Asia/Taipei';

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * 收據、付款修改紀錄、庫存紀錄的時間（含秒）。帶 Z 或數字時區的時間是絕對時刻，依瀏覽器時區顯示。
 * 沒有時區的字串視為已寫好的鐘面，不再平移。無法解析或缺少的值原樣退回，不補造日期。
 */
export function formatReceiptDateTime(value: string | null | undefined): string {
  if (value == null) return '';
  const raw = value.trim();
  if (!raw) return raw;

  if (hasExplicitTimeZone(raw)) {
    const parsed = new Date(raw);
    if (Number.isNaN(parsed.getTime())) return raw;
    return `${localYmd(parsed)} ${pad(parsed.getHours())}:${pad(parsed.getMinutes())}:${pad(parsed.getSeconds())}`;
  }

  return formatNaiveWallClock(raw);
}

/** 台北固定 UTC+8（無日光節約）。 */
const TAIPEI_OFFSET_MINUTES = 8 * 60;

/**
 * 收據時間：跟 formatReceiptDateTime 一樣依瀏覽器時區顯示；只有當瀏覽器在「這張收據那個時刻」的
 * 時區差不是 +08:00 時，才在後面加上 (GMT±H[:MM])。沒有時區的字串不加。
 */
export function formatReceiptDateTimeWithZone(value: string | null | undefined): string {
  const label = formatReceiptDateTime(value);
  const raw = value?.trim() ?? '';
  if (!raw || !hasExplicitTimeZone(raw)) return label;
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return label;
  const offset = -parsed.getTimezoneOffset();
  if (offset === TAIPEI_OFFSET_MINUTES) return label;
  return `${label} (${gmtOffsetLabel(offset)})`;
}

/** 分鐘時差轉成 GMT-8、GMT+5:30、GMT+0。 */
export function gmtOffsetLabel(offsetMinutes: number): string {
  const sign = offsetMinutes < 0 ? '-' : '+';
  const abs = Math.abs(offsetMinutes);
  const hours = Math.floor(abs / 60);
  const minutes = abs % 60;
  return `GMT${sign}${hours}${minutes ? `:${pad(minutes)}` : ''}`;
}

function hasExplicitTimeZone(value: string): boolean {
  return /(?:Z|[+-]\d{2}:\d{2})$/i.test(value);
}

function formatNaiveWallClock(value: string): string {
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?/);
  if (!match) return value;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = match[6] === undefined ? null : Number(match[6]);
  if (!isValidWallClock(year, month, day, hour, minute, second)) return value;
  const clock = second === null ? `${pad(hour)}:${pad(minute)}` : `${pad(hour)}:${pad(minute)}:${pad(second)}`;
  return `${match[1]}-${match[2]}-${match[3]} ${clock}`;
}

function isValidWallClock(year: number, month: number, day: number, hour: number, minute: number, second: number | null): boolean {
  if (month < 1 || month > 12 || day < 1 || hour > 23 || minute > 59 || (second !== null && second > 59)) return false;
  return isValidCalendarDay(year, month, day);
}

function isValidCalendarDay(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1) return false;
  const probe = new Date(Date.UTC(year, month - 1, day));
  return probe.getUTCFullYear() === year && probe.getUTCMonth() === month - 1 && probe.getUTCDate() === day;
}

function localYmd(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * 格式化 ISO 字串為 "YYYY-MM-DD HH:mm" 顯示（瀏覽器時區）
 */
export function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  return `${localYmd(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * 格式化為 "YYYY-MM-DD" 顯示（瀏覽器時區）
 */
export function formatDate(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  return localYmd(d);
}

export function nowIso(): string {
  return new Date().toISOString();
}

const taipeiYmdFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: TAIPEI_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** 時刻落在哪個台北營業日（YYYY-MM-DD）；無法解析回空字串。 */
export function taipeiDate(value: string | number | Date): string {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  const parts = taipeiYmdFormat.formatToParts(d);
  const read = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? '';
  return `${read('year')}-${read('month')}-${read('day')}`;
}

/** 現在的台北營業日（YYYY-MM-DD）。 */
export function taipeiToday(now: Date = new Date()): string {
  return taipeiDate(now);
}

/** 是否為有效的 YYYY-MM-DD 日曆日。 */
export function isYmd(value: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return Boolean(m && isValidCalendarDay(Number(m[1]), Number(m[2]), Number(m[3])));
}

/** YYYY-MM-DD 加減天數（純日曆運算，與時區無關）；格式不對回空字串。 */
export function shiftYmd(ymd: string, days: number): string {
  if (!isYmd(ymd)) return '';
  const [y, m, d] = ymd.split('-').map(Number);
  const probe = new Date(Date.UTC(y, m - 1, d + days));
  return `${probe.getUTCFullYear()}-${pad(probe.getUTCMonth() + 1)}-${pad(probe.getUTCDate())}`;
}


/** 現在的台北營業月份（YYYY-MM）。 */
export function taipeiMonth(now: Date = new Date()): string {
  return taipeiToday(now).slice(0, 7);
}

/** 是否為有效的 YYYY-MM 日曆月。 */
export function isYearMonth(value: string): boolean {
  const m = /^(\d{4})-(\d{2})$/.exec(value);
  if (!m) return false;
  const month = Number(m[2]);
  return month >= 1 && month <= 12;
}

/** YYYY-MM 加減月數（純日曆運算）；格式不對回空字串。 */
export function shiftYearMonth(yearMonth: string, months: number): string {
  if (!isYearMonth(yearMonth)) return '';
  const [year, month] = yearMonth.split('-').map(Number);
  const probe = new Date(Date.UTC(year, month - 1 + months, 1));
  return `${probe.getUTCFullYear()}-${pad(probe.getUTCMonth() + 1)}`;
}

/** 該月第一天與最後一天（含），皆為 YYYY-MM-DD。格式不對回 null。 */
export function monthBounds(yearMonth: string): { from: string; to: string } | null {
  if (!isYearMonth(yearMonth)) return null;
  const [year, month] = yearMonth.split('-').map(Number);
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return {
    from: `${year}-${pad(month)}-01`,
    to: `${year}-${pad(month)}-${pad(last)}`,
  };
}

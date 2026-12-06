import { useEffect, useRef, useState } from 'react';
import { isYearMonth, shiftYearMonth, taipeiMonth } from '@/utils/date';

const MONTH_LABELS = ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月'] as const;

const iconBtnClass =
  'inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-zinc-700 bg-zinc-950 text-sm font-semibold text-zinc-200 hover:border-zinc-500 hover:bg-zinc-800 hover:text-zinc-50 focus:border-cyan-500 focus:outline-none focus:ring-1 focus:ring-cyan-500';

interface MonthPickerProps {
  value: string;
  onChange: (month: string) => void;
  id?: string;
}

/**
 * 自訂月份選擇（年標題 + 十二月格 + 左右切月）。
 * 不用 `<input type="month">`，Firefox / Safari 也能點選，不必只靠鍵盤輸入。
 * 不限制未來月份：日報的 type=date 也沒有 max，行為對齊。
 */
export function MonthPicker({ value, onChange, id }: MonthPickerProps) {
  const [open, setOpen] = useState(false);
  const selectedYear = isYearMonth(value) ? Number(value.slice(0, 4)) : new Date().getFullYear();
  const [viewYear, setViewYear] = useState(selectedYear);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const pendingFocusMonthRef = useRef<string | null>(null);

  useEffect(() => {
    if (open) setViewYear(isYearMonth(value) ? Number(value.slice(0, 4)) : selectedYear);
  }, [open, value, selectedYear]);

  useEffect(() => {
    const month = pendingFocusMonthRef.current;
    if (!month || !open) return;
    pendingFocusMonthRef.current = null;
    rootRef.current?.querySelector<HTMLButtonElement>(`[data-month="${month}"]`)?.focus();
  }, [viewYear, open]);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const setMonth = (month: string) => {
    if (!isYearMonth(month) || month === value) return;
    onChange(month);
  };

  return (
    <div ref={rootRef} className="relative flex items-center gap-1">
      <button
        type="button"
        aria-label="上個月"
        className={iconBtnClass}
        onClick={() => {
          const next = shiftYearMonth(value, -1);
          if (next) setMonth(next);
        }}
      >
        ‹
      </button>
      <button
        ref={buttonRef}
        type="button"
        id={id}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label="選擇結算月份"
        onClick={() => setOpen((current) => !current)}
        className="min-w-[6.5rem] rounded-lg border border-zinc-700 bg-zinc-950 px-2 py-0.5 text-xs font-mono text-zinc-100 hover:border-zinc-500 focus:border-cyan-500 focus:outline-none focus:ring-1 focus:ring-cyan-500"
      >
        {isYearMonth(value) ? value : '選擇月份'}
      </button>
      <button
        type="button"
        aria-label="下個月"
        className={iconBtnClass}
        onClick={() => {
          const next = shiftYearMonth(value, 1);
          if (next) setMonth(next);
        }}
      >
        ›
      </button>
      {open && (
        <div
          role="dialog"
          aria-label="選擇月份"
          className="absolute left-0 top-full z-30 mt-1 w-64 rounded-xl border border-zinc-700 bg-zinc-900 p-3 shadow-xl shadow-black/40"
        >
          <div className="mb-2 flex items-center justify-between gap-2">
            <button type="button" aria-label="上一年" className={iconBtnClass} onClick={() => setViewYear((year) => year - 1)}>
              ‹
            </button>
            <span className="text-sm font-semibold text-zinc-100">{viewYear} 年</span>
            <button type="button" aria-label="下一年" className={iconBtnClass} onClick={() => setViewYear((year) => year + 1)}>
              ›
            </button>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {MONTH_LABELS.map((label, index) => {
              const month = `${viewYear}-${String(index + 1).padStart(2, '0')}`;
              const selected = value === month;
              const isCurrent = month === taipeiMonth();
              return (
                <button
                  key={month}
                  type="button"
                  data-month={month}
                  aria-pressed={selected}
                  aria-current={isCurrent ? 'date' : undefined}
                  aria-label={month}
                  onClick={() => {
                    setMonth(month);
                    setOpen(false);
                  }}
                  className={
                    selected
                      ? 'rounded-lg bg-cyan-500 px-2 py-1.5 text-sm font-bold text-zinc-950'
                      : isCurrent
                      ? 'rounded-lg border border-cyan-500/70 bg-cyan-950/40 px-2 py-1.5 text-sm font-semibold text-cyan-200 ring-1 ring-cyan-500/40 hover:bg-cyan-950/60'
                      : 'rounded-lg border border-zinc-800 bg-zinc-950 px-2 py-1.5 text-sm font-medium text-zinc-300 hover:border-cyan-500/50 hover:bg-cyan-950/40 hover:text-cyan-200'
                  }
                >
                  {label}
                </button>
              );
            })}
          </div>
          <div className="mt-2 border-t border-zinc-700 pt-2">
            <button
              type="button"
              aria-label="顯示本月"
              onClick={() => {
                const current = taipeiMonth();
                const year = Number(current.slice(0, 4));
                pendingFocusMonthRef.current = current;
                if (viewYear !== year) {
                  setViewYear(year);
                } else {
                  pendingFocusMonthRef.current = null;
                  rootRef.current?.querySelector<HTMLButtonElement>(`[data-month="${current}"]`)?.focus();
                }
              }}
              className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-sm font-medium text-zinc-300 hover:border-cyan-500/50 hover:bg-cyan-950/40 hover:text-cyan-200"
            >
              本月
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

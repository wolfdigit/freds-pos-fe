import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Input } from '@/components/common/Input';
import { cn } from '@/utils/cn';
import { hasNonHalfWidthDigits, sanitizeDigitsOnly } from '@/utils/barcodeInput';

export type DualSearchMode = 'barcode' | 'text';

export interface BarcodeTextSearchInputProps {
  id?: string;
  ariaLabel?: string;
  value: string;
  onChange: (value: string) => void;
  onEnter?: () => void;
  /** 受控模式（選填）；未傳入時由元件內部自動依值與按鈕管理。 */
  mode?: DualSearchMode;
  onModeChange?: (mode: DualSearchMode) => void;
  /** 按下「取消」切回條碼模式時的額外回呼（預設已會呼叫 onChange('')）。 */
  onCancelTextMode?: () => void;
  barcodePlaceholder?: string;
  textPlaceholder?: string;
  inputClassName?: string;
  /** 文字搜尋輸入框的額外樣式 */
  expandedInputClassName?: string;
  /** 「文字搜尋／取消」按鈕的額外樣式。用來對齊較矮的篩選列，不改預設高度。 */
  actionClassName?: string;
  className?: string;
}

const SLIDE_DURATION_MS = 380;

/**
 * 條碼（純數字）與文字搜尋（中英數）雙輸入框水平推擠動畫元件：
 * - 兩個真實實體邊框輸入框在軌道內全程保持不透明（不套淡出 opacity），切換時保留被推走那一方的殘影文字直到收合完畢。
 * - 點擊「文字搜尋」：右側「文字搜尋框」從按鈕側（右）往左撐開（0% -> 100%），把左側「條碼框」一路往左擠壓縮小至 0%。
 * - 點擊「取消」：左側「條碼框」從左往右撐開（0% -> 100%），把右側「文字搜尋框」一路往右推回按鈕處縮小至 0%。
 */
export const BarcodeTextSearchInput = forwardRef<HTMLInputElement, BarcodeTextSearchInputProps>(
  function BarcodeTextSearchInput(
    {
      id,
      ariaLabel,
      value,
      onChange,
      onEnter,
      mode: controlledMode,
      onModeChange,
      onCancelTextMode,
      barcodePlaceholder = '掃描或輸入數字條碼...',
      textPlaceholder = '輸入品名或貨號搜尋...',
      inputClassName,
      expandedInputClassName,
      actionClassName,
      className,
    },
    ref
  ) {
    const barcodeRef = useRef<HTMLInputElement>(null);
    const textRef = useRef<HTMLInputElement>(null);

    const [uncontrolledMode, setUncontrolledMode] = useState<DualSearchMode>(() =>
      value && /[^0-9]/.test(value) ? 'text' : 'barcode'
    );
    const mode = controlledMode ?? uncontrolledMode;
    const isTextMode = mode === 'text';

    // 保留切換瞬間被擠走那個框的文字殘影，避免點擊瞬間文字與 placeholder 消失像「瞬移不見」
    const [ghostBarcodeValue, setGhostBarcodeValue] = useState('');
    const [ghostTextValue, setGhostTextValue] = useState('');
    const ghostTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    useEffect(
      () => () => {
        if (ghostTimerRef.current !== null) clearTimeout(ghostTimerRef.current);
      },
      []
    );

    // 對外暴露當前啟用中的 input ref（讓父層 focusBarcode() 永遠聚焦在可見的輸入框上）
    useImperativeHandle(
      ref,
      () => (isTextMode ? textRef.current : barcodeRef.current) as HTMLInputElement,
      [isTextMode]
    );

    const setMode = (next: DualSearchMode) => {
      if (controlledMode === undefined) {
        setUncontrolledMode(next);
      }
      onModeChange?.(next);
    };

    const [imeWarning, setImeWarning] = useState(false);
    const [barcodeCompositionDraft, setBarcodeCompositionDraft] = useState<string | null>(null);
    const lastEmittedValueRef = useRef(value);

    // 若外部主動帶入含非數字的關鍵字（例如從匯入完成跳轉 `imp-abc123` 或退貨預填 `AA-100`，而非本元件內部輸入造成），自動展開為文字模式；外部清空時亦支援受控同步。
    useEffect(() => {
      if (value !== lastEmittedValueRef.current) {
        lastEmittedValueRef.current = value;
        if (value && /[^0-9]/.test(value) && mode === 'barcode') {
          if (controlledMode === undefined) {
            setUncontrolledMode('text');
          }
          onModeChange?.('text');
        }
      }
    }, [value, mode, controlledMode, onModeChange]);

    const emitChange = (nextVal: string) => {
      lastEmittedValueRef.current = nextVal;
      onChange(nextVal);
    };

    const [isTransitioning, setIsTransitioning] = useState(false);

    const startSlideTransition = (targetMode: DualSearchMode) => {
      setIsTransitioning(true);
      if (ghostTimerRef.current !== null) clearTimeout(ghostTimerRef.current);
      ghostTimerRef.current = setTimeout(() => {
        ghostTimerRef.current = null;
        setGhostBarcodeValue('');
        setGhostTextValue('');
        setIsTransitioning(false);
        const targetInput = targetMode === 'text' ? textRef.current : barcodeRef.current;
        targetInput?.focus({ preventScroll: true });
      }, SLIDE_DURATION_MS);
    };

    const handleSwitchToText = () => {
      setImeWarning(false);
      setBarcodeCompositionDraft(null);
      setGhostBarcodeValue(value);
      barcodeRef.current?.blur();
      startSlideTransition('text');
      if (value) {
        emitChange('');
      }
      setMode('text');
    };

    const handleCancelText = () => {
      setImeWarning(false);
      setBarcodeCompositionDraft(null);
      setGhostTextValue(value);
      textRef.current?.blur();
      startSlideTransition('barcode');
      emitChange('');
      setMode('barcode');
      onCancelTextMode?.();
    };

    return (
      <div className={cn('space-y-1', className)}>
        <div className="flex items-stretch gap-2">
          {/* 雙輸入框水平推擠軌道：兩框全程保持實體邊框與文字不淡出，純靠 flex-grow 1 <-> 0 搭配 8px 間距物理推走 */}
          <div data-testid="dual-search-track" className="flex flex-1 min-w-0 items-stretch overflow-hidden rounded-lg">
            {/* 左側：純數字條碼輸入框（文字模式時被右側文字框一路往左擠壓至 0） */}
            <div
              aria-hidden={isTextMode || undefined}
              style={{
                flexGrow: isTextMode ? 0 : 1,
                flexShrink: 1,
                flexBasis: '0px',
                marginRight: isTransitioning ? '8px' : '0px',
                transition: `flex-grow ${SLIDE_DURATION_MS}ms cubic-bezier(0.25, 1, 0.5, 1), margin-right 200ms ease`,
              }}
              className={cn(
                'relative min-w-0 overflow-hidden',
                isTextMode && 'pointer-events-none'
              )}
            >
              <Input
                ref={barcodeRef}
                id={!isTextMode ? id : undefined}
                aria-label={!isTextMode ? ariaLabel : undefined}
                tabIndex={isTextMode ? -1 : 0}
                monospace
                inputMode="numeric"
                pattern="[0-9]*"
                placeholder={isTextMode ? undefined : barcodePlaceholder}
                value={isTextMode ? ghostBarcodeValue : (barcodeCompositionDraft ?? value)}
                onCompositionStart={(e) => {
                  setBarcodeCompositionDraft(e.currentTarget.value);
                  setImeWarning(true);
                }}
                onCompositionEnd={(e) => {
                  setBarcodeCompositionDraft(null);
                  const cleaned = sanitizeDigitsOnly(e.currentTarget.value);
                  if (cleaned !== value) {
                    emitChange(cleaned);
                  }
                }}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing || e.key === 'Process' || e.keyCode === 229) {
                    setImeWarning(true);
                  } else if (/^[0-9]$/.test(e.key)) {
                    setImeWarning(false);
                  }
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    onEnter?.();
                  }
                }}
                onChange={(e) => {
                  const raw = e.target.value;
                  if (barcodeCompositionDraft !== null) {
                    // 組字期間絕不把注音/中文傳給外部搜尋，僅暫存在內部直到組字結束後清除非數字
                    setBarcodeCompositionDraft(raw);
                    return;
                  }
                  if (hasNonHalfWidthDigits(raw)) {
                    setImeWarning(true);
                  } else if (raw.length > value.length) {
                    setImeWarning(false);
                  }
                  emitChange(sanitizeDigitsOnly(raw));
                }}
                onBlur={() => {
                  setBarcodeCompositionDraft(null);
                  setImeWarning(false);
                }}
                className={cn(
                  'w-full min-w-0 whitespace-nowrap focus:ring-inset',
                  value && !isTextMode && 'pr-9',
                  inputClassName
                )}
              />
              {!isTextMode && value && (
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    setImeWarning(false);
                    emitChange('');
                    barcodeRef.current?.focus();
                  }}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 text-sm"
                  title="清空條碼"
                >
                  ✕
                </button>
              )}
              {isTextMode && isTransitioning && !ghostBarcodeValue && (
                <span
                  aria-hidden
                  className="pointer-events-none absolute inset-y-0 left-3 flex items-center whitespace-nowrap font-mono text-zinc-500 select-none"
                >
                  {barcodePlaceholder}
                </span>
              )}
            </div>

            {/* 右側：中英文文字搜尋輸入框（緊鄰右側按鈕，點擊後從右往左撐開並把條碼框往左推走） */}
            <div
              aria-hidden={!isTextMode || undefined}
              style={{
                flexGrow: isTextMode ? 1 : 0,
                flexShrink: 1,
                flexBasis: '0px',
                transition: `flex-grow ${SLIDE_DURATION_MS}ms cubic-bezier(0.25, 1, 0.5, 1)`,
              }}
              className={cn(
                'relative min-w-0 overflow-hidden',
                !isTextMode && 'pointer-events-none'
              )}
            >
              <Input
                ref={textRef}
                id={isTextMode ? id : undefined}
                aria-label={isTextMode ? ariaLabel : undefined}
                tabIndex={isTextMode ? 0 : -1}
                inputMode="text"
                placeholder={isTextMode ? textPlaceholder : undefined}
                value={isTextMode ? value : ghostTextValue}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    onEnter?.();
                  }
                }}
                onChange={(e) => emitChange(e.target.value)}
                className={cn(
                  'w-full min-w-0 whitespace-nowrap font-sans focus:ring-inset',
                  inputClassName,
                  expandedInputClassName
                )}
              />
                {!isTextMode && isTransitioning && !ghostTextValue && (
                  <span
                    aria-hidden
                    className="pointer-events-none absolute inset-y-0 left-3 flex items-center whitespace-nowrap font-sans text-zinc-500 select-none"
                  >
                    {textPlaceholder}
                  </span>
                )}
            </div>
          </div>

          {isTextMode ? (
            <button
              type="button"
              data-testid="cancel-text-search"
              title="取消文字搜尋並切回條碼模式"
              onClick={handleCancelText}
              className={cn(
                'shrink-0 whitespace-nowrap rounded-lg border border-rose-700/70 bg-rose-950/50 px-3.5 py-2 text-sm font-bold text-rose-200 transition-colors hover:bg-rose-900/60 hover:text-white',
                actionClassName
              )}
            >
              取消
            </button>
          ) : (
            <button
              type="button"
              data-testid="enable-text-search"
              onClick={handleSwitchToText}
              className={cn(
                'shrink-0 whitespace-nowrap rounded-lg border border-cyan-700/60 bg-cyan-950/40 px-3.5 py-2 text-sm font-semibold text-cyan-300 transition-colors hover:bg-cyan-900/50 hover:text-cyan-100',
                actionClassName
              )}
            >
              文字搜尋
            </button>
          )}
        </div>

        {!isTextMode && imeWarning && (
          <p role="status" className="text-xs font-medium text-amber-300">
            條碼框僅限數字，請切換至英數輸入法；若要搜品名或貨號請點右側「文字搜尋」
          </p>
        )}
      </div>
    );
  }
);

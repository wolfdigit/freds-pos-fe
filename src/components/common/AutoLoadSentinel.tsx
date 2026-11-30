import { useEffect, useRef } from 'react';

/** 標記清單的捲動容器（自動載入以它為觀察範圍）。 */
export const AUTO_LOAD_ROOT_ATTR = 'data-autoload-root';

/** 瀏覽器支援 IntersectionObserver 時才自動載入；不支援時清單底部改顯示「載入更多」按鈕。 */
export function supportsAutoLoad(): boolean {
  return typeof IntersectionObserver !== 'undefined';
}

/** 找哨兵所在的捲動容器：優先用標記的容器，其次是最近一層可垂直捲動的祖先；都沒有就用視窗。 */
export function findScrollRoot(element: Element): Element | null {
  const marked = element.parentElement?.closest(`[${AUTO_LOAD_ROOT_ATTR}]`);
  if (marked) return marked;
  for (let node = element.parentElement; node; node = node.parentElement) {
    const overflowY = getComputedStyle(node).overflowY;
    if (overflowY === 'auto' || overflowY === 'scroll') return node;
  }
  return null;
}

interface AutoLoadSentinelProps {
  /** false 時不觀察（沒有下一頁、載入中或上次失敗）。 */
  enabled: boolean;
  /** 捲到清單底部附近時呼叫。 */
  onReach: () => void;
  /** 清單筆數等：改變時重新觀察，載入一頁後畫面仍沒填滿會再觸發。 */
  watchKey?: unknown;
  /** 提前多少開始載入（捲動容器底部往下延伸）。 */
  rootMargin?: string;
  className?: string;
}

/**
 * 清單最後面的隱形哨兵：進入捲動容器的可視範圍時呼叫 onReach（捲到底自動載入）。
 * 只觀察捲動位置，不會移動焦點。
 */
export function AutoLoadSentinel({
  enabled,
  onReach,
  watchKey,
  rootMargin = '0px 0px 400px 0px',
  className = 'h-px w-full shrink-0',
}: AutoLoadSentinelProps) {
  const ref = useRef<HTMLDivElement>(null);
  const onReachRef = useRef(onReach);
  useEffect(() => {
    onReachRef.current = onReach;
  }, [onReach]);

  useEffect(() => {
    const sentinel = ref.current;
    if (!enabled || !sentinel || !supportsAutoLoad()) return;
    // 同一輪觀察只觸發一次：清單在 state 更新前不會因為連續的回呼重複送出請求。
    // 載入開始（enabled 變 false）或筆數改變時重新觀察，才會再觸發。
    let fired = false;
    const observer = new IntersectionObserver(
      (entries) => {
        if (fired || !entries.some((entry) => entry.isIntersecting)) return;
        fired = true;
        onReachRef.current();
      },
      { root: findScrollRoot(sentinel), rootMargin },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [enabled, watchKey, rootMargin]);

  return <div ref={ref} aria-hidden="true" className={className} data-testid="auto-load-sentinel" />;
}

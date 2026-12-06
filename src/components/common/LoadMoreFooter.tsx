import { Button } from './Button';
import { Spinner } from '@/components/feedback/Spinner';
import { AutoLoadSentinel, supportsAutoLoad } from './AutoLoadSentinel';

interface LoadMoreFooterProps {
  shown: number;
  total: number;
  hasMore: boolean;
  isLoadingMore: boolean;
  onLoadMore: () => void;
  /** 量詞，例如「項」。 */
  unit?: string;
  /**
   * 捲到底自動載入（預設：瀏覽器支援時開啟）：不顯示「載入更多」按鈕，
   * 載入中顯示「載入中…」，失敗時顯示「重試」。false 時退回「載入更多」按鈕。
   */
  autoLoad?: boolean;
  /**
   * 自動載入的哨兵放在這個 footer 裡（footer 在清單捲動容器內時用，預設）。
   * footer 在捲動容器外面時傳 false，改在清單最後面自己放 AutoLoadSentinel。
   */
  sentinel?: boolean;
  /** 上一次載入下一頁失敗：停止自動載入，顯示「重試」。 */
  loadMoreFailed?: boolean;
  /** 較矮的一列。只有庫存商品頁使用，其他清單維持原本高度。 */
  compact?: boolean;
}

/** 分頁清單底部：顯示已載入筆數；還有下一頁時捲到底自動載入（或「載入更多」按鈕）。 */
export function LoadMoreFooter({
  shown,
  total,
  hasMore,
  isLoadingMore,
  onLoadMore,
  unit = '項',
  autoLoad = supportsAutoLoad(),
  sentinel = true,
  loadMoreFailed = false,
  compact = false,
}: LoadMoreFooterProps) {
  if (total === 0) return null;
  return (
    <div
      className={`relative flex items-center justify-center text-zinc-500 ${
        compact ? 'shrink-0 gap-2 py-0.5 text-[11px] leading-tight' : 'gap-3 py-2 text-xs'
      }`}
      data-testid="load-more-footer"
    >
      {autoLoad && sentinel && (
        <AutoLoadSentinel
          enabled={hasMore && !isLoadingMore && !loadMoreFailed}
          onReach={onLoadMore}
          watchKey={shown}
          className="pointer-events-none absolute inset-x-0 top-0 h-px"
        />
      )}
      <span>
        已顯示 {Math.min(shown, total)} / 共 {total} {unit}
      </span>
      {hasMore && !autoLoad && (
        <Button variant="secondary" size="sm" loading={isLoadingMore} onClick={onLoadMore}>
          載入更多
        </Button>
      )}
      {hasMore && autoLoad && isLoadingMore && (
        <div className="flex items-center gap-1.5 text-zinc-400" role="status" data-testid="auto-load-status">
          <Spinner size="sm" />
          載入中…
        </div>
      )}
      {hasMore && autoLoad && !isLoadingMore && loadMoreFailed && (
        <span className="flex items-center gap-2 text-rose-300" role="alert">
          載入失敗
          {/* 按重試不搶焦點（結帳頁的條碼欄、進貨搜尋欄要保持焦點）。 */}
          <Button variant="secondary" size="sm" onMouseDown={(e) => e.preventDefault()} onClick={onLoadMore}>
            重試
          </Button>
        </span>
      )}
    </div>
  );
}

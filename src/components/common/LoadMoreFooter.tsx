import { Button } from './Button';
import { Spinner } from '@/components/feedback/Spinner';

interface LoadMoreFooterProps {
  shown: number;
  total: number;
  hasMore: boolean;
  isLoadingMore: boolean;
  onLoadMore: () => void;
  /** 量詞，例如「項」。 */
  unit?: string;
  /**
   * 捲到底自動載入（清單自己偵測捲動位置並呼叫載入）：不顯示「載入更多」按鈕，
   * 載入中顯示「載入中…」，失敗時顯示「重試」。
   */
  autoLoad?: boolean;
  /** autoLoad 時上一次載入失敗。 */
  loadMoreFailed?: boolean;
}

/** 分頁清單底部：顯示已載入筆數，還有下一頁時提供「載入更多」（或自動載入的狀態）。 */
export function LoadMoreFooter({
  shown,
  total,
  hasMore,
  isLoadingMore,
  onLoadMore,
  unit = '項',
  autoLoad = false,
  loadMoreFailed = false,
}: LoadMoreFooterProps) {
  if (total === 0) return null;
  return (
    <div className="flex items-center justify-center gap-3 py-2 text-xs text-zinc-500" data-testid="load-more-footer">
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
          <Button variant="secondary" size="sm" onClick={onLoadMore}>
            重試
          </Button>
        </span>
      )}
    </div>
  );
}

import { Input } from '@/components/common/Input';
import { ExportCsvButton } from '@/components/common/ExportCsvButton';
import { Badge } from '@/components/common/Badge';
import { Button } from '@/components/common/Button';
import { Spinner } from '@/components/feedback/Spinner';
import { getVipTierBadgeClassName, getVipTierBadgeColor, type Customer } from '@/types/customer';
import { cn } from '@/utils/cn';

interface CustomerListPanelProps {
  keyword: string;
  /** 清單已套用的搜尋字。沒給時用輸入框的值。 */
  appliedKeyword?: string;
  onKeywordChange: (value: string) => void;
  customers: Customer[];
  isLoading?: boolean;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onAddClick: () => void;
  page: number;
  totalPages: number;
  total: number;
  onPageChange: (page: number) => void;
}

export function CustomerListPanel({
  keyword,
  appliedKeyword,
  onKeywordChange,
  customers,
  isLoading = false,
  selectedId,
  onSelect,
  onAddClick,
  page,
  totalPages,
  total,
  onPageChange,
}: CustomerListPanelProps) {

  return (
    <div className="flex h-full w-80 flex-col border-r border-zinc-800 pr-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 className="text-base font-bold text-zinc-100 flex items-center gap-2">
          <span>會員列表</span>
          <span className="rounded-full bg-zinc-800 px-2 py-0.5 font-mono text-xs font-semibold text-cyan-400">
            {total}
          </span>
        </h3>
        <div className="flex items-center gap-2">
          <ExportCsvButton
            path="/customers/export"
            params={{ keyword: (appliedKeyword ?? keyword).trim() || undefined }}
            fallbackFilename="customers.csv"
            label="匯出"
            testId="export-customers"
            className="px-3 py-1.5 text-sm"
          />
          <Button size="md" variant="primary" onClick={onAddClick} className="px-3.5 py-1.5 text-sm font-bold shadow-sm">
            新增會員
          </Button>
        </div>
      </div>

      <div className="relative">
        <Input
          monospace
          placeholder="電話、姓名或信箱..."
          value={keyword}
          onChange={(e) => onKeywordChange(e.target.value)}
          className="pr-8 text-sm"
        />
        {keyword && (
          <button
            onClick={() => onKeywordChange('')}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-200 text-xs rounded-full w-4 h-4 flex items-center justify-center bg-zinc-800"
            title="清空搜尋"
          >
            ✕
          </button>
        )}
      </div>

      <div className="mt-3 flex-1 space-y-1.5 overflow-y-auto pr-1" aria-busy={isLoading || undefined}>
        {isLoading ? (
          <div className="flex flex-col items-center justify-center gap-2 py-12 text-xs text-zinc-400">
            <Spinner />
            <p>載入會員中...</p>
          </div>
        ) : customers.length === 0 ? (
          <div className="py-12 text-center text-xs text-zinc-500">
            <p>未找到符合「{keyword}」的會員</p>
          </div>
        ) : (
          customers.map((c) => {
            const isSelected = selectedId === c.id;
            const isWatch = c.vipTier === 'watch';
            const isBlocked = c.vipTier === 'blocked';
            return (
              <button
                key={c.id}
                onClick={() => onSelect(c.id)}
                className={cn(
                  'w-full rounded-xl border p-3 text-left transition-all duration-150',
                  isBlocked
                    ? isSelected
                      ? 'border-rose-400 bg-rose-950/75 ring-1 ring-rose-400/60 shadow-md shadow-rose-950/50 [html.light_&]:border-[#e11d48] [html.light_&]:bg-[#fecdd3]/90 [html.light_&]:ring-2 [html.light_&]:ring-[#e11d48]/45 [html.light_&]:shadow-rose-500/20'
                      : 'border-rose-700/70 bg-rose-950/45 hover:border-rose-500/80 hover:bg-rose-950/65 [html.light_&]:border-[#fb7185] [html.light_&]:bg-[#ffe4e6] [html.light_&]:hover:border-[#e11d48] [html.light_&]:hover:bg-[#fecdd3]/85'
                    : isWatch
                    ? isSelected
                      ? 'border-amber-400 bg-amber-950/75 ring-1 ring-amber-400/60 shadow-md shadow-amber-950/50 [html.light_&]:border-[#d97706] [html.light_&]:bg-[#fde68a]/90 [html.light_&]:ring-2 [html.light_&]:ring-[#d97706]/45 [html.light_&]:shadow-amber-500/20'
                      : 'border-amber-700/70 bg-amber-950/40 hover:border-amber-500/80 hover:bg-amber-950/60 [html.light_&]:border-[#f59e0b] [html.light_&]:bg-[#fef3c7] [html.light_&]:hover:border-[#d97706] [html.light_&]:hover:bg-[#fde68a]/85'
                    : isSelected
                    ? 'border-cyan-500/80 bg-cyan-950/30 shadow-md shadow-cyan-950/30'
                    : 'border-zinc-800/80 bg-zinc-900/40 hover:border-zinc-700 hover:bg-zinc-800/50'
                )}
              >
                <div className="flex items-center justify-between">
                  <p
                    className={cn(
                      'text-base font-semibold',
                      isBlocked
                        ? cn(
                            isSelected ? 'text-rose-200' : 'text-rose-100',
                            '[html.light_&]:text-[#881337]'
                          )
                        : isWatch
                        ? cn(
                            isSelected ? 'text-amber-200' : 'text-amber-100',
                            '[html.light_&]:text-[#78350f]'
                          )
                        : isSelected
                        ? 'text-cyan-300'
                        : 'text-zinc-100'
                    )}
                  >
                    {c.name}
                  </p>
                  <Badge
                    color={getVipTierBadgeColor(c.vipTier)}
                    className={getVipTierBadgeClassName(c.vipTier)}
                  >
                    {c.vipTierName}
                  </Badge>
                </div>
                <div className="mt-1.5 flex items-center justify-between font-mono text-xs">
                  <span
                    className={cn(
                      'flex items-center',
                      isBlocked
                        ? 'text-rose-200/80 [html.light_&]:text-[#9f1239] [html.light_&]:font-medium'
                        : isWatch
                        ? 'text-amber-200/80 [html.light_&]:text-[#92400e] [html.light_&]:font-medium'
                        : 'text-zinc-400'
                    )}
                  >
                    <span className="select-text">{c.phone || '無電話'}</span>
                  </span>
                  {c.email && (
                    <span
                      className={cn(
                        'truncate max-w-[120px]',
                        isBlocked
                          ? 'text-rose-300/65 [html.light_&]:text-[#9f1239]/90'
                          : isWatch
                          ? 'text-amber-300/65 [html.light_&]:text-[#92400e]/90'
                          : 'text-zinc-500'
                      )}
                      title={c.email}
                    >
                      {c.email}
                    </span>
                  )}
                </div>
              </button>
            );
          })
        )}
      </div>

      {/* 分頁控制區 */}
      {totalPages > 1 && (
        <div className="mt-2 flex items-center justify-between border-t border-zinc-800/60 pt-2 text-xs font-mono text-zinc-400">
          <button
            type="button"
            disabled={isLoading || page <= 1}
            onClick={() => onPageChange(page - 1)}
            className="rounded px-2.5 py-1 bg-zinc-900 border border-zinc-700 hover:bg-zinc-800 disabled:opacity-30 disabled:cursor-not-allowed text-zinc-200"
          >
            ◀ 上頁
          </button>
          <span>
            第 <strong className="text-cyan-400 font-bold">{page}</strong> / {totalPages} 頁
          </span>
          <button
            type="button"
            disabled={isLoading || page >= totalPages}
            onClick={() => onPageChange(page + 1)}
            className="rounded px-2.5 py-1 bg-zinc-900 border border-zinc-700 hover:bg-zinc-800 disabled:opacity-30 disabled:cursor-not-allowed text-zinc-200"
          >
            下頁 ▶
          </button>
        </div>
      )}
    </div>
  );
}

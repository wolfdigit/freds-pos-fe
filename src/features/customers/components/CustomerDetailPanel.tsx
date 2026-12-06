import { useState } from 'react';
import { getVipTierBadgeClassName, getVipTierBadgeColor, type Customer } from '@/types/customer';
import { Badge } from '@/components/common/Badge';
import { Button } from '@/components/common/Button';
import { SpoilerText } from '@/components/common/SpoilerText';
import { cn } from '@/utils/cn';
import { formatCurrency } from '@/utils/currency';
import { formatDateTime } from '@/utils/date';
import { CustomerHistoryTab } from './CustomerHistoryTab';
import { CustomerDeleteModal } from './CustomerDeleteModal';

interface CustomerDetailPanelProps {
  customer: Customer;
  onEditClick: () => void;
  onDeleted: () => void;
}

export function CustomerDetailPanel({ customer, onEditClick, onDeleted }: CustomerDetailPanelProps) {
  const [deleteOpen, setDeleteOpen] = useState(false);
  const isWatch = customer.vipTier === 'watch';
  const isBlocked = customer.vipTier === 'blocked';

  return (
    <div className="flex-1 flex flex-col h-full pl-6 overflow-hidden">
      {/* 會員概況頂部卡片 */}
      <div
        className={cn(
          'rounded-xl border p-5 shadow-lg shrink-0',
          isBlocked
            ? 'border-rose-600/75 bg-rose-950/45 shadow-rose-950/30 [html.light_&]:border-[#f43f5e] [html.light_&]:bg-[#ffe4e6]/90 [html.light_&]:shadow-rose-500/15'
            : isWatch
            ? 'border-amber-600/75 bg-amber-950/40 shadow-amber-950/30 [html.light_&]:border-[#f59e0b] [html.light_&]:bg-[#fef3c7]/90 [html.light_&]:shadow-amber-500/15'
            : 'border-zinc-800 bg-zinc-900/60 shadow-black/30'
        )}
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-4">
            <div
              className={cn(
                'flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br font-mono text-xl font-bold text-white shadow-md',
                isBlocked
                  ? 'from-rose-600 to-red-700 shadow-rose-900/40'
                  : isWatch
                  ? 'from-amber-500 to-orange-600 shadow-amber-900/40'
                  : 'from-cyan-600 to-emerald-600 shadow-cyan-900/30'
              )}
            >
              {customer.name.slice(0, 2)}
            </div>
            <div>
              <div className="flex items-center gap-3">
                <h2
                  className={cn(
                    'text-xl font-bold',
                    isBlocked
                      ? 'text-rose-100 [html.light_&]:text-[#881337]'
                      : isWatch
                      ? 'text-amber-100 [html.light_&]:text-[#78350f]'
                      : 'text-zinc-100'
                  )}
                >
                  {customer.name}
                </h2>
                <Badge
                  color={getVipTierBadgeColor(customer.vipTier)}
                  className={getVipTierBadgeClassName(customer.vipTier)}
                >
                  {customer.vipTierName}
                </Badge>
              </div>
              <p className="mt-1 font-mono text-sm text-zinc-400 flex flex-wrap items-center gap-3">
                <span className="flex items-center">
                  <span className="select-text">{customer.phone}</span>
                </span>
                {customer.email && (
                  <span className="flex items-center text-zinc-500">
                    <span className="select-text text-zinc-400">{customer.email}</span>
                  </span>
                )}
                {customer.createdBy && (
                  <span className="text-zinc-500 flex items-center">
                    <span className="select-none mr-1">建檔人：</span>
                    <span className="select-text text-zinc-400">{customer.createdBy}</span>
                  </span>
                )}
                <span className="text-zinc-600 flex items-center">
                  <span className="select-none mr-1">· 加入：</span>
                  <span className="select-text">{formatDateTime(customer.createdAt)}</span>
                </span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Button size="sm" variant="secondary" onClick={onEditClick} className="px-3 py-1.5 text-xs font-semibold">
              編輯會員資料
            </Button>
            <Button size="sm" variant="danger" onClick={() => setDeleteOpen(true)} className="px-3 py-1.5 text-xs font-semibold">
              刪除會員
            </Button>
          </div>
        </div>

        {/* 核心數據統計條 */}
        <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="rounded-lg border border-zinc-800/80 bg-zinc-950/50 p-3">
            <p className="text-xs font-medium text-zinc-400 flex items-center">
              <span>累計消費總額</span>
            </p>
            <p className="mt-1 font-mono text-xl font-bold text-cyan-300 select-text">
              {formatCurrency(customer.totalSpent)}
            </p>
          </div>

          <div className="sm:col-span-2 rounded-lg border border-zinc-800/80 bg-zinc-950/50 p-3">
            <p className="text-xs font-medium text-zinc-400 flex items-center">
              <span>偏好與備註</span>
            </p>
            <div className="mt-1 text-xs">
              {customer.note ? (
                <SpoilerText
                  resetKey={customer.id}
                  text={customer.note}
                  className="text-zinc-200 [&>span]:line-clamp-2"
                />
              ) : (
                <p className="text-zinc-500 select-text">暫無備註資訊</p>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* 標題欄 */}
      <div className="mt-5 flex items-center justify-between border-b border-zinc-800/80 pb-2 shrink-0">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-zinc-200">
          <span>歷史結帳紀錄</span>
        </h3>
      </div>

      {/* 歷史紀錄內容區 */}
      <div className="mt-4 flex-1 overflow-y-auto pr-2 pb-6" data-autoload-root>
        <CustomerHistoryTab customerId={customer.id} />
      </div>

      <CustomerDeleteModal
        customer={deleteOpen ? customer : null}
        onClose={() => setDeleteOpen(false)}
        onSuccess={onDeleted}
      />
    </div>
  );
}

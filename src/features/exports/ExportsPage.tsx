import { useState } from 'react';
import { ExportCsvButton } from '@/components/common/ExportCsvButton';
import { YmdDateInput } from '@/components/common/YmdDateInput';
import { useStoreChoices } from '@/hooks/useStoreChoices';
import { PAYMENT_METHOD_OPTIONS } from '@/types/report';
import type { VipTier } from '@/types/customer';
import type { InventoryLogCategoryFilter } from '@/types/inventory';
import { useSessionStore } from '@/store/sessionStore';
import {
  defaultExportFilters,
  exportsForRole,
  type ExportDefinition,
  type ExportFilterState,
} from './exportCatalog';

const VIP_TIER_OPTIONS: { value: VipTier | 'ALL'; label: string }[] = [
  { value: 'ALL', label: '全部等級' },
  { value: 'normal', label: '普通' },
  { value: 'watch', label: '待觀察' },
  { value: 'blocked', label: '封鎖' },
];

const LOG_TYPES: { value: InventoryLogCategoryFilter; label: string }[] = [
  { value: 'all', label: '全部類型' },
  { value: 'receipt', label: '進貨單' },
  { value: 'adjustment', label: '庫存調整 / 調撥' },
  { value: 'checkout', label: '銷售 / 退貨' },
  { value: 'import', label: '匯入' },
];

const fieldClass =
  'mt-1 block min-h-10 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-cyan-400 focus:outline-none';

function ExportCard({
  definition,
  loginStoreName,
  storeNames,
}: {
  definition: ExportDefinition;
  loginStoreName: string;
  storeNames: string[];
}) {
  const [filters, setFilters] = useState<ExportFilterState>(() => defaultExportFilters(loginStoreName));
  const patch = (partial: Partial<ExportFilterState>) => setFilters((current) => ({ ...current, ...partial }));
  const names = [...new Set([loginStoreName, ...storeNames].filter(Boolean))];
  const needsStore = definition.filters.includes('storeProduct');
  const disabled = needsStore && !filters.storeProductName.trim();

  return (
    <section
      className="flex flex-col gap-3 rounded-xl border border-zinc-800 bg-zinc-900/60 p-4"
      data-testid={`export-card-${definition.id}`}
    >
      <div>
        <h2 className="text-base font-bold text-zinc-100">{definition.title}</h2>
        <p className="mt-1 text-xs leading-relaxed text-zinc-400">{definition.description}</p>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        {definition.filters.includes('store') && (
          <label className="text-sm text-zinc-300">
            門市
            <select
              aria-label={`${definition.title} 門市`}
              className={fieldClass}
              value={filters.storeName}
              onChange={(event) => patch({ storeName: event.target.value })}
            >
              <option value="">全部門市</option>
              {names.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        )}
        {definition.filters.includes('productStore') && (
          <label className="text-sm text-zinc-300">
            門市
            <select
              aria-label="商品庫存 門市"
              className={fieldClass}
              value={filters.productScope}
              onChange={(event) => patch({ productScope: event.target.value })}
            >
              {loginStoreName && <option value="login">{loginStoreName}（登入門市）</option>}
              <option value="all">全部商品</option>
              {names
                .filter((name) => name !== loginStoreName)
                .map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
            </select>
          </label>
        )}
        {definition.filters.includes('storeProduct') && (
          <label className="text-sm text-zinc-300">
            門市
            <select
              aria-label="門市商品清單 門市"
              className={fieldClass}
              value={filters.storeProductName}
              onChange={(event) => patch({ storeProductName: event.target.value })}
            >
              <option value="">選擇門市</option>
              {names.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        )}
        {definition.filters.includes('businessDate') && (
          <label className="text-sm text-zinc-300">
            營業日
            <YmdDateInput
              aria-label={`${definition.title} 營業日`}
              className={fieldClass}
              value={filters.businessDate}
              onChange={(event) => patch({ businessDate: event.target.value })}
            />
          </label>
        )}
        {definition.filters.includes('dateRange') && (
          <div className="flex items-end gap-2 text-sm text-zinc-300">
            <label>
              起始日期
              <YmdDateInput
                aria-label={`${definition.title} 起始日期`}
                className={fieldClass}
                value={filters.startDate}
                onChange={(event) => patch({ startDate: event.target.value })}
              />
            </label>
            <span className="pb-2 text-zinc-500">~</span>
            <label>
              結束日期
              <YmdDateInput
                aria-label={`${definition.title} 結束日期`}
                className={fieldClass}
                value={filters.endDate}
                onChange={(event) => patch({ endDate: event.target.value })}
              />
            </label>
          </div>
        )}
        {definition.filters.includes('logType') && (
          <label className="text-sm text-zinc-300">
            異動類型
            <select
              aria-label="異動類型"
              className={fieldClass}
              value={filters.logCategory}
              onChange={(event) => patch({ logCategory: event.target.value as InventoryLogCategoryFilter })}
            >
              {LOG_TYPES.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        )}
        {definition.filters.includes('includeCheckout') && filters.logCategory === 'all' && (
          <label className="flex items-center gap-2 pb-2 text-sm text-zinc-300">
            <input
              type="checkbox"
              aria-label="含銷售 / 退貨"
              checked={filters.includeCheckout}
              onChange={(event) => patch({ includeCheckout: event.target.checked })}
            />
            含銷售 / 退貨
          </label>
        )}
        {definition.filters.includes('paymentMethod') && (
          <label className="text-sm text-zinc-300">
            付款方式
            <select
              aria-label={`${definition.title} 付款方式`}
              className={fieldClass}
              value={filters.paymentMethod}
              onChange={(event) => patch({ paymentMethod: event.target.value as ExportFilterState['paymentMethod'] })}
            >
              {PAYMENT_METHOD_OPTIONS.map((option) => (
                <option key={option.type} value={option.type}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        )}
        {definition.filters.includes('vipTier') && (
          <label className="text-sm text-zinc-300">
            會員等級
            <select
              aria-label="會員等級"
              className={fieldClass}
              value={filters.vipTier}
              onChange={(event) => patch({ vipTier: event.target.value as ExportFilterState['vipTier'] })}
            >
              {VIP_TIER_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        )}
        {definition.filters.includes('keyword') && (
          <label className="min-w-[220px] flex-1 text-sm text-zinc-300">
            搜尋
            <input
              type="search"
              aria-label="會員搜尋"
              placeholder="電話、姓名或信箱"
              className={fieldClass}
              value={filters.keyword}
              onChange={(event) => patch({ keyword: event.target.value })}
            />
          </label>
        )}
        <ExportCsvButton
          label="匯出 CSV"
          path={definition.path(filters)}
          params={definition.params(filters)}
          fallbackFilename={definition.fallbackFilename}
          testId={`export-hub-${definition.id}`}
          disabled={disabled}
          className="px-3 py-2 text-sm"
        />
      </div>
    </section>
  );
}

export function ExportsPage() {
  const userRole = useSessionStore((state) => state.userRole);
  const loginStoreName = useSessionStore((state) => state.storeName).trim();
  const { stores } = useStoreChoices();
  const storeNames = [...new Set(stores.map((store) => store.name).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b, 'zh-Hant')
  );
  const visible = exportsForRole(userRole);

  return (
    <div className="flex h-full min-h-0 flex-col gap-4 overflow-y-auto pr-1" data-testid="exports-page">
      <div className="shrink-0 border-b border-zinc-800/80 pb-3">
        <h1 className="text-xl font-bold tracking-tight text-zinc-100">資料匯出</h1>
        <p className="mt-0.5 text-xs text-zinc-400">依清單的篩選條件下載 CSV。沒有權限的項目不會出現。</p>
      </div>
      {visible.length === 0 ? (
        <p className="text-sm text-zinc-400" role="status">
          目前的帳號不能匯出這些資料。
        </p>
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          {visible.map((definition) => (
            <ExportCard
              key={definition.id}
              definition={definition}
              loginStoreName={loginStoreName}
              storeNames={storeNames}
            />
          ))}
        </div>
      )}
    </div>
  );
}

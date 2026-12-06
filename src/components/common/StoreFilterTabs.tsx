export interface StoreFilterTab {
  key: string;
  label: string;
}

interface StoreFilterTabsProps {
  tabs: readonly StoreFilterTab[];
  activeKey: string;
  onSelect: (key: string) => void;
  /** 按鈕前的標題，例如「門市篩選：」。 */
  title?: string;
  testId?: string;
  /** sm：精簡篩選列。md：庫存頁（預設）。lg：較大點擊範圍（最小高度 40px）。 */
  size?: 'sm' | 'md' | 'lg';
  /** 報表頁用：門市多時改換行，不橫向捲動。庫存頁維持預設橫向捲動。 */
  wrap?: boolean;
}

/** 一排門市按鈕（庫存頁、日報表共用）。預設門市多時橫向捲動，不換行。 */
export function StoreFilterTabs({ tabs, activeKey, onSelect, title = '門市篩選：', testId, size = 'md', wrap = false }: StoreFilterTabsProps) {
  const sizing =
    size === 'lg'
      ? 'min-h-10 px-4 py-2 text-base'
      : size === 'sm'
      ? 'px-2.5 py-1 text-xs'
      : 'px-3.5 py-1.5 text-sm';
  const titleSizing = size === 'lg' ? 'text-sm' : 'text-xs';
  return (
    <div className={wrap ? "flex flex-wrap items-center gap-2 pb-1" : "flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none"} data-testid={testId}>
      <span className={`${titleSizing} font-semibold text-zinc-500 uppercase tracking-wider whitespace-nowrap mr-1 shrink-0`}>
        {title}
      </span>
      {tabs.map((tab) => {
        const active = tab.key === activeKey;
        return (
          <button
            key={tab.key}
            type="button"
            aria-pressed={active}
            onClick={() => onSelect(tab.key)}
            className={`shrink-0 rounded-lg ${sizing} font-semibold transition-all whitespace-nowrap ${
              active
                ? 'bg-cyan-500 text-zinc-950 shadow-sm font-bold scale-[1.02]'
                : 'bg-zinc-900 text-zinc-400 border border-zinc-800 hover:bg-zinc-800 hover:text-zinc-200'
            }`}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}

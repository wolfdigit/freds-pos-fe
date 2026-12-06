export interface StoreFilterTab {
  key: string;
  label: string;
}

export interface StoreFilterTabGroup {
  label: string;
  tabs: readonly StoreFilterTab[];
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
  /**
   * 有傳時，`tabs`（例如「全部商品」）排在前面，接著各組的小標與按鈕。
   * 沒有按鈕的組不顯示標籤。沒傳則維持一排按鈕（日報表、庫存異動紀錄）。
   */
  groups?: readonly StoreFilterTabGroup[];
  /** 較小的按鈕內距。只有庫存商品頁使用，其他頁維持原本大小。 */
  compact?: boolean;
  /** 報表頁用：門市多時改換行，不橫向捲動。庫存頁維持預設橫向捲動。 */
  wrap?: boolean;
}

/** 一排門市按鈕（庫存頁、日報表共用）。預設門市多時橫向捲動，不換行。 */
export function StoreFilterTabs({
  tabs,
  activeKey,
  onSelect,
  title = '門市篩選：',
  testId,
  size = 'md',
  groups,
  compact = false,
  wrap = false,
}: StoreFilterTabsProps) {
  const sizing =
    size === 'lg'
      ? 'min-h-10 px-4 py-2 text-base'
      : size === 'sm'
      ? 'px-2.5 py-1 text-xs'
      : compact
        ? 'px-2 py-0.5 text-sm'
        : 'px-3.5 py-1.5 text-sm';
  const titleSizing = size === 'lg' ? 'text-sm' : 'text-xs';

  const renderTab = (tab: StoreFilterTab) => {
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
  };

  return (
    // overflow-x-auto 會把這列在直向 flex 的最小高度算成 0。短視窗時表格的 min-height 會把按鈕壓成一條線，所以不縮小。橫向捲動與隱藏捲軸維持不變；報表頁改傳 wrap。
    <div
      className={
        wrap
          ? 'flex shrink-0 flex-wrap items-center gap-2 pb-1'
          : 'flex shrink-0 items-center gap-2 overflow-x-auto pb-1 scrollbar-none'
      }
      data-testid={testId}
    >
      <span className={`${titleSizing} font-semibold text-zinc-500 uppercase tracking-wider whitespace-nowrap mr-1 shrink-0`}>
        {title}
      </span>
      {tabs.map(renderTab)}
      {groups?.map((group) =>
        group.tabs.length === 0 ? null : (
          <div key={group.label} className="flex shrink-0 items-center gap-1.5 border-l border-zinc-700 pl-2">
            <span className="shrink-0 whitespace-nowrap text-[11px] font-medium leading-none text-zinc-500">
              {group.label}
            </span>
            {group.tabs.map(renderTab)}
          </div>
        )
      )}
    </div>
  );
}

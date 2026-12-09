import { useEffect, useMemo } from 'react';
import { businessDateQuery, monthQuery, useDailyReport } from './hooks/useDailyReport';
import { DailyReportTable } from './components/DailyReportTable';
import { PAYMENT_METHOD_OPTIONS } from '@/types/report';
import { Button } from '@/components/common/Button';
import { ExportCsvButton } from '@/components/common/ExportCsvButton';
import { Spinner } from '@/components/feedback/Spinner';
import { taipeiMonth, taipeiToday } from '@/utils/date';
import { StoreFilterTabs } from '@/components/common/StoreFilterTabs';
import { MonthPicker } from './MonthPicker';
import { useStoreChoices } from '@/hooks/useStoreChoices';
import { useCashierChoices } from '@/hooks/useCashierChoices';
import { reportStoreButtons, reportStoreKey, reportStoreName } from './reportStoreFilter';

export function ReportsPage() {
  const {
    storeFilter,
    setStoreFilter,
    loginStoreName,
    reportTab,
    setReportTab,
    selectedDate,
    setSelectedDate,
    selectedMonth,
    setSelectedMonth,
    selectedPaymentMethod,
    setSelectedPaymentMethod,
    selectedCashierId,
    setSelectedCashierId,
    summary,
    isLoading,
    reload,
    refreshOrders,
    setQuickDate,
    setQuickMonth,
    availableDatesWithOrders,
    periodLabel,
    pageTotal,
    hasMore,
    isLoadingMore,
    loadMoreFailed,
    loadMore,
  } = useDailyReport();

  const isMonthly = reportTab === 'monthly';
  const isToday = selectedDate === taipeiToday();
  const isCurrentMonth = selectedMonth === taipeiMonth();
  const { stores } = useStoreChoices();
  const { cashiers, loaded: cashiersLoaded } = useCashierChoices();
  const storeNames = useMemo(() => new Set(stores.map((store) => store.name)), [stores]);
  const storeButtons = useMemo(() => reportStoreButtons(stores, loginStoreName), [stores, loginStoreName]);
  const cashierButtons = useMemo(
    () => [...cashiers].sort((a, b) => a.email.localeCompare(b.email)),
    [cashiers],
  );
  const allStores = storeFilter.kind === 'all';
  useEffect(() => {
    if (!cashiersLoaded || selectedCashierId === 'all') return;
    if (!cashiers.some((cashier) => cashier.id === selectedCashierId)) setSelectedCashierId('all');
  }, [cashiers, cashiersLoaded, selectedCashierId, setSelectedCashierId]);
  const orderExportParams = useMemo(
    () => ({
      ...(isMonthly ? (monthQuery(selectedMonth) ?? {}) : (businessDateQuery(selectedDate) ?? {})),
      storeName: reportStoreName(storeFilter),
      ...(selectedCashierId === 'all' ? {} : { cashierId: selectedCashierId }),
    }),
    [isMonthly, selectedDate, selectedMonth, storeFilter, selectedCashierId]
  );

  return (
    <div className="flex h-full min-h-0 w-full flex-col gap-1.5">
      {/* 頂部功能列與重新整理按鈕 */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-1.5 border-b border-zinc-800/80 pb-1">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-lg font-bold tracking-tight text-zinc-100 flex items-center gap-2">
            {isMonthly ? '營運月報表' : '營運日報表'}
          </h1>
          <div className="flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-950 p-0.5" data-testid="report-period-tabs">
            <button
              type="button"
              onClick={() => setReportTab('daily')}
              className={`rounded-md px-2 py-0.5 text-xs font-medium transition-colors ${
                !isMonthly ? 'bg-cyan-500 text-zinc-950 font-bold' : 'text-zinc-300 hover:text-zinc-100'
              }`}
            >
              日報表
            </button>
            <button
              type="button"
              onClick={() => setReportTab('monthly')}
              className={`rounded-md px-2 py-0.5 text-xs font-medium transition-colors ${
                isMonthly ? 'bg-cyan-500 text-zinc-950 font-bold' : 'text-zinc-300 hover:text-zinc-100'
              }`}
            >
              月報表
            </button>
          </div>
        </div>

        {/* 重新整理按鈕 */}
        <div className="flex items-center gap-1.5">
          <ExportCsvButton
            label="匯出明細"
            path="/checkout/orders/export"
            params={orderExportParams}
            fallbackFilename="orders.csv"
            testId="export-orders"
            className="flex items-center gap-1 text-xs px-2.5 py-1"
          />
          {isMonthly ? (
            <ExportCsvButton
              label="匯出月報"
              path="/checkout/reports/monthly/export"
              params={{ ...orderExportParams, paymentMethod: selectedPaymentMethod }}
              fallbackFilename="monthly-report.csv"
              testId="export-monthly-report"
              className="flex items-center gap-1 text-xs px-2.5 py-1"
            />
          ) : (
            <ExportCsvButton
              label="匯出日報"
              path="/checkout/reports/daily/export"
              params={{ ...orderExportParams, paymentMethod: selectedPaymentMethod }}
              fallbackFilename="daily-report.csv"
              testId="export-daily-report"
              className="flex items-center gap-1 text-xs px-2.5 py-1"
            />
          )}
          <Button
            variant="secondary"
            size="sm"
            onClick={reload}
            loading={isLoading}
            className="flex items-center gap-1 text-xs px-2.5 py-1"
            title="重新整理訂單數據"
          >
            <span>{isLoading ? '重新整理中...' : '重新整理'}</span>
          </Button>
        </div>
      </div>

      {/* 篩選：門市、付款、收銀員各一列，選項換行，不用橫向捲動。 */}
      <div className="shrink-0 space-y-1 rounded-lg border border-zinc-800 bg-zinc-900/60 px-2 py-1 shadow-md">
        <div className="grid grid-cols-1 items-stretch gap-y-1.5 lg:grid-cols-[minmax(0,1fr)_auto]" data-testid="report-store-period-filters">
          <div className="min-w-0 max-w-full" data-testid="report-store-filter-group">
            <StoreFilterTabs
              testId="report-store-tabs"
              size="sm"
              wrap
              tabs={storeButtons}
              activeKey={reportStoreKey(storeFilter)}
              onSelect={(key) => {
                const button = storeButtons.find((row) => row.key === key);
                if (button) setStoreFilter(button.filter);
              }}
            />
          </div>
          {isMonthly ? (
            <div className="flex min-w-0 flex-wrap items-center gap-1.5" data-testid="report-period-filter-group">
              <span className="flex items-center gap-1 whitespace-nowrap text-xs font-semibold text-zinc-400">
                結算月份：
              </span>
              <MonthPicker value={selectedMonth} onChange={setSelectedMonth} />
              <div className="flex items-center gap-1">
                <button
                  onClick={() => setQuickMonth('current')}
                  className={`rounded-lg px-2 py-0.5 text-xs font-medium transition-colors ${
                    isCurrentMonth
                      ? 'bg-cyan-500 text-zinc-950 font-bold'
                      : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
                  }`}
                >
                  本月
                </button>
                <button
                  onClick={() => setQuickMonth('previous')}
                  className="rounded-lg bg-zinc-800 px-2 py-0.5 text-xs font-medium text-zinc-300 hover:bg-zinc-700 transition-colors"
                >
                  上月
                </button>
              </div>
            </div>
          ) : (
            <div className="flex min-w-0 flex-wrap items-center gap-1.5" data-testid="report-period-filter-group">
              <span className="flex items-center gap-1 whitespace-nowrap text-xs font-semibold text-zinc-400">
                結算日期：
              </span>
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => e.target.value && setSelectedDate(e.target.value)}
                className="rounded-lg border border-zinc-700 bg-zinc-950 px-2 py-0.5 text-xs font-mono text-zinc-100 focus:border-cyan-500 focus:outline-none focus:ring-1 focus:ring-cyan-500"
              />
              <div className="flex items-center gap-1">
                <button
                  onClick={() => setQuickDate('today')}
                  className={`rounded-lg px-2 py-0.5 text-xs font-medium transition-colors ${
                    isToday
                      ? 'bg-cyan-500 text-zinc-950 font-bold'
                      : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
                  }`}
                >
                  今天
                </button>
                <button
                  onClick={() => setQuickDate('yesterday')}
                  className="rounded-lg bg-zinc-800 px-2 py-0.5 text-xs font-medium text-zinc-300 hover:bg-zinc-700 transition-colors"
                >
                  昨天
                </button>
                <button
                  onClick={() => setQuickDate('beforeYesterday')}
                  className="rounded-lg bg-zinc-800 px-2 py-0.5 text-xs font-medium text-zinc-300 hover:bg-zinc-700 transition-colors"
                >
                  前天
                </button>
              </div>
              {availableDatesWithOrders.length > 0 && (
                <div className="flex min-w-0 items-center gap-1.5 text-xs text-zinc-400">
                  <span className="shrink-0 whitespace-nowrap">有紀錄：</span>
                  <div className="flex gap-1 overflow-x-auto scrollbar-none">
                    {availableDatesWithOrders.slice(0, 3).map((d) => (
                      <button
                        key={d}
                        onClick={() => setSelectedDate(d)}
                        className={`shrink-0 whitespace-nowrap rounded-md px-2 py-0.5 font-mono text-xs transition-colors ${
                          selectedDate === d
                            ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 font-bold'
                            : 'bg-zinc-800/80 text-zinc-400 hover:text-zinc-200 border border-zinc-700/60'
                        }`}
                      >
                        {d}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2" data-testid="report-payment-tabs">
          <span className="text-xs font-semibold text-zinc-400 shrink-0 whitespace-nowrap flex items-center gap-1">
            付款篩選：
          </span>
          <div className="flex flex-wrap gap-1.5">
            {PAYMENT_METHOD_OPTIONS.map((option) => {
              const isSelected = selectedPaymentMethod === option.type;
              return (
                <button
                  key={option.type}
                  onClick={() => setSelectedPaymentMethod(option.type)}
                  className={`flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-2 py-0.5 text-xs font-medium transition-all ${
                    isSelected
                      ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/50 shadow-sm font-semibold'
                      : 'bg-zinc-950/80 text-zinc-400 border border-zinc-800 hover:border-zinc-700 hover:text-zinc-200'
                  }`}
                >
                  <span>{option.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2" data-testid="report-cashier-tabs">
          <span className="text-xs font-semibold text-zinc-400 shrink-0 whitespace-nowrap flex items-center gap-1">
            收銀員篩選：
          </span>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setSelectedCashierId('all')}
              aria-pressed={selectedCashierId === 'all'}
              className={`flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-2 py-0.5 text-xs font-medium transition-all ${
                selectedCashierId === 'all'
                  ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/50 shadow-sm font-semibold'
                  : 'bg-zinc-950/80 text-zinc-400 border border-zinc-800 hover:border-zinc-700 hover:text-zinc-200'
              }`}
            >
              <span>全部收銀員</span>
            </button>
            {cashierButtons.map((cashier) => {
              const isSelected = selectedCashierId === cashier.id;
              return (
                <button
                  key={cashier.id}
                  type="button"
                  onClick={() => setSelectedCashierId(cashier.id)}
                  aria-pressed={isSelected}
                  className={`flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-2 py-0.5 text-xs font-medium transition-all ${
                    isSelected
                      ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/50 shadow-sm font-semibold'
                      : 'bg-zinc-950/80 text-zinc-400 border border-zinc-800 hover:border-zinc-700 hover:text-zinc-200'
                  }`}
                >
                  <span>{cashier.email}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* 載入中狀態 */}
      {isLoading ? (
        <div className="flex flex-col items-center justify-center py-16 text-zinc-400">
          <Spinner size="lg" />
          <p className="mt-3 text-xs font-medium">載入結帳數據與報表中...</p>
        </div>
      ) : (
        /* 結帳明細表格與最末行總計 */
        <div className="flex min-h-0 flex-1 flex-col">
          <DailyReportTable
            orders={summary.orders}
            summary={summary}
            selectedDate={periodLabel}
            periodKind={isMonthly ? 'month' : 'day'}
            selectedPaymentMethod={selectedPaymentMethod}
            availableDates={availableDatesWithOrders}
            onSelectDate={setSelectedDate}
            showStoreColumn={allStores}
            storeNames={storeNames}
            onOrderUpdated={refreshOrders}
            pageTotal={pageTotal}
            hasMore={hasMore}
            isLoadingMore={isLoadingMore}
            loadMoreFailed={loadMoreFailed}
            onLoadMore={loadMore}
          />
        </div>
      )}
    </div>
  );
}

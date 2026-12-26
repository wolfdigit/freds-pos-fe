import { useCallback, useEffect, useMemo, useState } from 'react';
import { checkoutService } from '@/services';
import { businessDateQuery, monthQuery, useDailyReport } from './hooks/useDailyReport';
import { DailyReportTable } from './components/DailyReportTable';
import { CrossPeriodRefundsPanel } from './components/CrossPeriodRefundsPanel';
import { useCrossPeriodRefundList } from './hooks/useCrossPeriodRefundList';
import { PointsRedemptionScreen } from './components/PointsRedemptionSection';
import type { OrderSearchParams, PaymentMethodType } from '@/types/checkout';
import { PAYMENT_METHOD_OPTIONS } from '@/types/report';
import { Button } from '@/components/common/Button';
import { YmdDateInput } from '@/components/common/YmdDateInput';
import { ExportCsvButton } from '@/components/common/ExportCsvButton';
import { Spinner } from '@/components/feedback/Spinner';
import { taipeiMonth, taipeiToday } from '@/utils/date';
import { MonthPicker } from './MonthPicker';
import { useStoreChoices } from '@/hooks/useStoreChoices';
import { useCashierChoices } from '@/hooks/useCashierChoices';
import { displayAccountName } from '@/auth/displayName';
import { ReportMultiFilter } from './ReportMultiFilter';
import { selectionQuery, showsStoreColumn, type MultiSelection } from './reportMultiFilter';
import { reportStoreNames } from './reportStoreFilter';
import {
  downloadPointsRedemptionCsv,
  downloadPointsRedemptionDetailCsv,
  pointsRedemptionDetailFilename,
  pointsRedemptionExportFilename,
} from './pointsRedemptionExport';

function exportFilterLabel(
  selection: MultiSelection,
  options: ReadonlyArray<{ id: string; label: string }>,
  allLabel: string,
): string {
  if (selection.kind === 'all') return allLabel;
  if (selection.kind === 'none' || selection.ids.length === 0) return '無';
  return selection.ids.map((id) => options.find((option) => option.id === id)?.label ?? id).join('、');
}

export function ReportsPage() {
  const {
    storeSelection,
    setStoreSelection,
    paymentSelection,
    setPaymentSelection,
    cashierSelection,
    setCashierSelection,
    pruneCashierSelection,
    loginStoreName,
    reportTab,
    setReportTab,
    selectedDate,
    setSelectedDate,
    selectedMonth,
    setSelectedMonth,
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

  const isPointsMonthly = reportTab === 'points-monthly';
  const isPoints = reportTab === 'points' || isPointsMonthly;
  const isMonthly = reportTab === 'monthly' || isPointsMonthly;
  const isToday = selectedDate === taipeiToday();
  const isCurrentMonth = selectedMonth === taipeiMonth();
  const { stores } = useStoreChoices();
  const { cashiers, loaded: cashiersLoaded } = useCashierChoices();
  const storeNames = useMemo(() => new Set(stores.map((store) => store.name)), [stores]);
  const storeOptions = useMemo(
    () => reportStoreNames(stores, loginStoreName).map((name) => ({ id: name, label: name })),
    [stores, loginStoreName],
  );
  const paymentOptions = useMemo(
    () => PAYMENT_METHOD_OPTIONS.filter((option) => option.type !== 'all').map((option) => ({ id: option.type, label: option.label })),
    [],
  );
  const cashierOptions = useMemo(
    () =>
      [...cashiers]
        .sort((a, b) => a.email.localeCompare(b.email))
        .map((cashier) => ({ id: cashier.id, label: displayAccountName(cashier.name, cashier.email) })),
    [cashiers],
  );
  // 訂單列表的收銀員欄用和篩選按鈕相同的名稱（依帳號 id 對應）。
  const cashierLabels = useMemo(() => new Map(cashierOptions.map((option) => [option.id, option.label])), [cashierOptions]);
  const cashierIds = useMemo(() => cashierOptions.map((option) => option.id), [cashierOptions]);
  useEffect(() => {
    if (!cashiersLoaded) return;
    pruneCashierSelection(cashierIds);
  }, [cashiersLoaded, cashierIds, pruneCashierSelection]);
  const crossSummary = summary.crossPeriodRefunds;
  const hasCrossRefunds = (crossSummary?.count ?? 0) > 0;
  const [crossExpanded, setCrossExpanded] = useState(false);
  const crossStoreQuery = useMemo(() => selectionQuery(storeSelection), [storeSelection]);
  const crossPaymentQuery = useMemo(
    () => selectionQuery(paymentSelection) as PaymentMethodType[] | undefined,
    [paymentSelection],
  );
  const crossCashierQuery = useMemo(() => selectionQuery(cashierSelection), [cashierSelection]);
  const crossList = useCrossPeriodRefundList({
    enabled: !isPoints && crossExpanded && hasCrossRefunds,
    isMonthly,
    period: periodLabel,
    storeName: crossStoreQuery,
    paymentMethod: crossPaymentQuery,
    cashierId: crossCashierQuery,
  });
  const { refresh: refreshCross, reload: reloadCross } = crossList;
  // 換日期／月份或日報、月報時收合跨期退款明細。
  useEffect(() => {
    setCrossExpanded(false);
  }, [isMonthly, periodLabel]);
  const handleOrderUpdated = useCallback(async () => {
    await Promise.all([refreshOrders(), refreshCross()]);
  }, [refreshOrders, refreshCross]);
  const handleReload = useCallback(async () => {
    await Promise.all([reload(), reloadCross()]);
  }, [reload, reloadCross]);
  const orderExportParams = useMemo((): OrderSearchParams => {
    const storeName = selectionQuery(storeSelection);
    const paymentMethod = selectionQuery(paymentSelection) as PaymentMethodType[] | undefined;
    const cashierId = selectionQuery(cashierSelection);
    return {
      ...(isMonthly ? (monthQuery(selectedMonth) ?? {}) : (businessDateQuery(selectedDate) ?? {})),
      ...(storeName ? { storeName } : {}),
      ...(paymentMethod ? { paymentMethod } : {}),
      ...(cashierId ? { cashierId } : {}),
    };
  }, [isMonthly, selectedDate, selectedMonth, storeSelection, paymentSelection, cashierSelection]);

  const pointsExportMeta = useMemo(
    () => ({
      periodKind: (isPointsMonthly ? 'month' : 'day') as 'day' | 'month',
      periodLabel,
      storeLabel: exportFilterLabel(storeSelection, storeOptions, '所有門市'),
      paymentLabel: exportFilterLabel(paymentSelection, paymentOptions, '所有付款方式'),
      cashierLabel: exportFilterLabel(cashierSelection, cashierOptions, '所有收銀員'),
    }),
    [
      isPointsMonthly,
      periodLabel,
      storeSelection,
      storeOptions,
      paymentSelection,
      paymentOptions,
      cashierSelection,
      cashierOptions,
    ],
  );

  return (
    <div className="flex h-full min-h-0 w-full flex-col gap-1.5">
      {/* 頂部功能列與重新整理按鈕 */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-1.5 border-b border-zinc-800/80 pb-1">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-lg font-bold tracking-tight text-zinc-100 flex items-center gap-2">
            營運報表
          </h1>
          <div className="flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-950 p-0.5" data-testid="report-period-tabs">
            <button
              type="button"
              onClick={() => setReportTab('daily')}
              className={`rounded-md px-2 py-0.5 text-xs font-medium transition-colors ${
                reportTab === 'daily' ? 'bg-cyan-500 text-zinc-950 font-bold' : 'text-zinc-300 hover:text-zinc-100'
              }`}
            >
              日報表
            </button>
            <button
              type="button"
              onClick={() => setReportTab('monthly')}
              className={`rounded-md px-2 py-0.5 text-xs font-medium transition-colors ${
                reportTab === 'monthly' ? 'bg-cyan-500 text-zinc-950 font-bold' : 'text-zinc-300 hover:text-zinc-100'
              }`}
            >
              月報表
            </button>
            <button
              type="button"
              onClick={() => setReportTab('points')}
              className={`rounded-md px-2 py-0.5 text-xs font-medium transition-colors ${
                reportTab === 'points' ? 'bg-cyan-500 text-zinc-950 font-bold' : 'text-zinc-300 hover:text-zinc-100'
              }`}
            >
              點數兌換日報表
            </button>
            <button
              type="button"
              onClick={() => setReportTab('points-monthly')}
              className={`rounded-md px-2 py-0.5 text-xs font-medium transition-colors ${
                reportTab === 'points-monthly' ? 'bg-cyan-500 text-zinc-950 font-bold' : 'text-zinc-300 hover:text-zinc-100'
              }`}
            >
              點數兌換月報表
            </button>
          </div>
        </div>

        {/* 重新整理按鈕 */}
        <div className="flex items-center gap-1.5">
          {isPoints ? (
            <ExportCsvButton
              label="匯出明細"
              fallbackFilename={pointsRedemptionDetailFilename(
                pointsExportMeta.periodKind,
                pointsExportMeta.periodLabel,
              )}
              onExport={async () => {
                const orders = await checkoutService.getOrderHistory(orderExportParams);
                downloadPointsRedemptionDetailCsv(orders, pointsExportMeta);
              }}
              testId="export-points-detail"
              className="flex items-center gap-1 text-xs px-2.5 py-1"
            />
          ) : (
            <ExportCsvButton
              label="匯出明細"
              path="/checkout/orders/export"
              params={orderExportParams}
              fallbackFilename="orders.csv"
              testId="export-orders"
              className="flex items-center gap-1 text-xs px-2.5 py-1"
            />
          )}
          {isPoints ? (
            <ExportCsvButton
              label={isPointsMonthly ? '匯出月報' : '匯出日報'}
              fallbackFilename={pointsRedemptionExportFilename(
                pointsExportMeta.periodKind,
                pointsExportMeta.periodLabel,
              )}
              onExport={() => downloadPointsRedemptionCsv(summary.pointsRedemption, pointsExportMeta)}
              testId={isPointsMonthly ? 'export-points-monthly-report' : 'export-points-daily-report'}
              className="flex items-center gap-1 text-xs px-2.5 py-1"
            />
          ) : isMonthly ? (
            <ExportCsvButton
              label="匯出月報"
              path="/checkout/reports/monthly/export"
              params={orderExportParams}
              fallbackFilename="monthly-report.csv"
              testId="export-monthly-report"
              className="flex items-center gap-1 text-xs px-2.5 py-1"
            />
          ) : (
            <ExportCsvButton
              label="匯出日報"
              path="/checkout/reports/daily/export"
              params={orderExportParams}
              fallbackFilename="daily-report.csv"
              testId="export-daily-report"
              className="flex items-center gap-1 text-xs px-2.5 py-1"
            />
          )}
          <Button
            variant="secondary"
            size="sm"
            onClick={handleReload}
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
            <ReportMultiFilter
              testId="report-store-tabs"
              title="門市篩選："
              allLabel="所有門市"
              options={storeOptions}
              selection={storeSelection}
              onChange={setStoreSelection}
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
              <YmdDateInput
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

        <ReportMultiFilter
          testId="report-payment-tabs"
          title="付款篩選："
          allLabel="所有付款方式"
          options={paymentOptions}
          selection={paymentSelection}
          onChange={setPaymentSelection}
        />

        <ReportMultiFilter
          testId="report-cashier-tabs"
          title="收銀員篩選："
          allLabel="所有收銀員"
          options={cashierOptions}
          selection={cashierSelection}
          onChange={setCashierSelection}
        />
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
          {isPoints ? (
            <PointsRedemptionScreen
              report={summary.pointsRedemption}
              periodKind={isPointsMonthly ? 'month' : 'day'}
              periodLabel={periodLabel}
            />
          ) : (
            <DailyReportTable
              orders={summary.orders}
              summary={summary}
              selectedDate={periodLabel}
              periodKind={isMonthly ? 'month' : 'day'}
              selectedPaymentMethod={paymentSelection.kind === 'all' ? 'all' : 'filtered'}
              availableDates={availableDatesWithOrders}
              onSelectDate={setSelectedDate}
              showStoreColumn={showsStoreColumn(storeSelection)}
              cashierLabels={cashierLabels}
              storeNames={storeNames}
              onOrderUpdated={handleOrderUpdated}
              onOpenPoints={() => setReportTab(reportTab === 'monthly' ? 'points-monthly' : 'points')}
              pageTotal={pageTotal}
              hasMore={hasMore}
              isLoadingMore={isLoadingMore}
              loadMoreFailed={loadMoreFailed}
              onLoadMore={loadMore}
            />
          )}
        </div>
      )}

      {!isLoading && !isPoints && hasCrossRefunds && crossSummary && (
        <CrossPeriodRefundsPanel
          periodKind={isMonthly ? 'month' : 'day'}
          summary={crossSummary}
          expanded={crossExpanded}
          onToggle={() => setCrossExpanded((value) => !value)}
          orders={crossList.orders}
          total={crossList.total}
          isLoading={crossList.isLoading}
          loadFailed={crossList.loadFailed}
          hasMore={crossList.hasMore}
          isLoadingMore={crossList.isLoadingMore}
          loadMoreFailed={crossList.loadMoreFailed}
          onLoadMore={crossList.loadMore}
          onRetry={reloadCross}
          showStoreColumn={showsStoreColumn(storeSelection)}
          storeNames={storeNames}
          onOrderUpdated={handleOrderUpdated}
        />
      )}
    </div>
  );
}

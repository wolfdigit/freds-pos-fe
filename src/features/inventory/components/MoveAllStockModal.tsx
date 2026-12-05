import { useEffect, useMemo, useState } from 'react';
import { Modal } from '@/components/common/Modal';
import { Button } from '@/components/common/Button';
import { Input } from '@/components/common/Input';
import { locationService, productService } from '@/services';
import { useToastStore } from '@/components/feedback/toastStore';
import { errorMessage } from '@/auth/businessError';
import type { LocationStockSummary } from '@/types/inventory';
import { useLocations } from '../hooks/useLocations';

interface MoveAllStockModalProps {
  open: boolean;
  onClose: () => void;
  onMoved: () => void;
}

function formatSummaryBadge(summary: LocationStockSummary | undefined): string {
  if (!summary) return '';
  if (!summary.hasNonZeroStock) return '無庫存';
  if (summary.productCount === 0) return '僅已下架庫存';
  return `${summary.productCount} 項 / ${summary.totalQuantity} 台`;
}

export function MoveAllStockModal({ open, onClose, onMoved }: MoveAllStockModalProps) {
  const showToast = useToastStore((s) => s.showToast);
  const { locations, isLoading: locationsLoading } = useLocations({ enabled: open });

  const [fromLocation, setFromLocation] = useState('');
  const [toLocation, setToLocation] = useState('');
  const [reason, setReason] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [summaries, setSummaries] = useState<Record<string, LocationStockSummary> | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [summaryError, setSummaryError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setFromLocation('');
      setToLocation('');
      setReason('');
      setConfirming(false);
      setSubmitting(false);
      setSummaries(null);
      setSummaryLoading(false);
      setSummaryError(null);
      return;
    }

    let cancelled = false;
    setSummaryLoading(true);
    setSummaryError(null);
    void locationService
      .getStockSummary()
      .then((rows) => {
        if (cancelled) return;
        const map: Record<string, LocationStockSummary> = {};
        for (const row of rows) {
          map[row.locationId] = row;
        }
        setSummaries(map);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setSummaries(null);
        setSummaryError(errorMessage(err, '無法讀取各據點庫存摘要，仍可進行全商品轉移'));
      })
      .finally(() => {
        if (!cancelled) setSummaryLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open]);

  useEffect(() => {
    if (!open || locations.length === 0) return;
    const validFrom = locations.some((loc) => loc.id === fromLocation)
      ? fromLocation
      : (locations[0]?.id ?? '');
    const validTo =
      toLocation && toLocation !== validFrom && locations.some((loc) => loc.id === toLocation)
        ? toLocation
        : (locations.find((loc) => loc.id !== validFrom)?.id ?? validFrom);
    if (validFrom !== fromLocation) setFromLocation(validFrom);
    if (validTo !== toLocation) setToLocation(validTo);
  }, [open, locations, fromLocation, toLocation]);

  const fromObj = useMemo(
    () => locations.find((loc) => loc.id === fromLocation) ?? null,
    [locations, fromLocation]
  );
  const toObj = useMemo(
    () => locations.find((loc) => loc.id === toLocation) ?? null,
    [locations, toLocation]
  );

  if (!open) return null;

  const fromSummary = fromLocation && summaries ? summaries[fromLocation] : undefined;
  const toSummary = toLocation && summaries ? summaries[toLocation] : undefined;
  const sourceKnownEmpty = Boolean(fromSummary && !fromSummary.hasNonZeroStock);
  const notEnoughLocations = !locationsLoading && locations.length < 2;
  const canProceed =
    !locationsLoading &&
    !summaryLoading &&
    !notEnoughLocations &&
    Boolean(fromLocation) &&
    Boolean(toLocation) &&
    fromLocation !== toLocation &&
    !sourceKnownEmpty;

  const handleClose = () => {
    if (submitting) return;
    onClose();
  };

  const handleConfirmMoveAll = async () => {
    if (!canProceed) return;
    const trimmedReason = reason.trim();
    setSubmitting(true);
    try {
      await productService.moveAllStock({
        fromLocation,
        toLocation,
        ...(trimmedReason ? { reason: trimmedReason } : {}),
      });
      showToast(
        `已將「${fromObj?.name ?? fromLocation}」所有庫存轉移至「${toObj?.name ?? toLocation}」`,
        'success'
      );
      onMoved();
    } catch (err) {
      showToast(errorMessage(err, '全商品轉移失敗，兩邊數量都沒有改變'), 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal open={open} onClose={handleClose} title="⇄ 全商品轉移" widthClassName="max-w-xl">
      <div className="space-y-4 text-base">
        <div className="rounded-lg border border-amber-500/40 bg-amber-950/30 p-3 text-sm text-amber-200">
          會將來源據點<strong>所有非零庫存商品（含已下架與負數庫存）</strong>一次全數轉移至目標據點，來源據點將歸零，並自動寫入庫存異動紀錄。
        </div>

        {summaryError ? (
          <p className="text-xs text-amber-400" role="status">
            {summaryError}
          </p>
        ) : null}

        {notEnoughLocations ? (
          <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-4 text-sm text-zinc-400">
            至少需要 2 個庫存據點才能進行全商品轉移。
          </div>
        ) : confirming ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-4 space-y-3">
              <div className="text-sm font-semibold text-zinc-400">請再次確認全商品轉移內容</div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div className="rounded-lg border border-amber-500/40 bg-amber-950/20 p-3">
                  <div className="text-xs text-amber-400">來源據點（將歸零）</div>
                  <div className="mt-1 font-bold text-zinc-100">
                    {fromObj?.icon || '📍'} {fromObj?.name}
                  </div>
                  {fromSummary ? (
                    <div className="mt-1 text-xs font-mono text-amber-300">
                      {formatSummaryBadge(fromSummary)}
                    </div>
                  ) : null}
                </div>
                <div className="rounded-lg border border-cyan-500/40 bg-cyan-950/20 p-3">
                  <div className="text-xs text-cyan-400">目標據點（併入庫存）</div>
                  <div className="mt-1 font-bold text-zinc-100">
                    {toObj?.icon || '📍'} {toObj?.name}
                  </div>
                  {toSummary ? (
                    <div className="mt-1 text-xs font-mono text-cyan-300">
                      目前：{formatSummaryBadge(toSummary)}
                    </div>
                  ) : null}
                </div>
              </div>
              {reason.trim() ? (
                <div className="text-sm text-zinc-300">
                  <span className="text-zinc-500">轉移原因：</span>
                  {reason.trim()}
                </div>
              ) : null}
            </div>

            <div className="flex flex-wrap justify-end gap-3 pt-2">
              <Button variant="ghost" onClick={() => setConfirming(false)} disabled={submitting}>
                返回修改
              </Button>
              <Button
                variant="primary"
                onClick={() => void handleConfirmMoveAll()}
                disabled={submitting}
              >
                {submitting ? '轉移中...' : '確認全部轉移'}
              </Button>
            </div>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="mb-2 block text-sm font-semibold text-amber-400">
                  1. 來源據點 <span className="text-rose-400">*</span>
                </label>
                <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                  {locations.map((location) => {
                    const isSelected = fromLocation === location.id;
                    const summary = summaries?.[location.id];
                    const badge = formatSummaryBadge(summary);
                    return (
                      <button
                        type="button"
                        key={`move-all-from-${location.id}`}
                        onClick={() => setFromLocation(location.id)}
                        className={`w-full cursor-pointer rounded-xl border p-3 flex items-center justify-between gap-2 text-left transition-all ${
                          isSelected
                            ? 'border-amber-400 bg-amber-950/40 text-amber-300 ring-1 ring-amber-400'
                            : 'border-zinc-800 bg-zinc-900/80 text-zinc-300 hover:border-zinc-700'
                        }`}
                      >
                        <span className="font-medium truncate">
                          {location.icon || '📍'} {location.name}
                        </span>
                        {badge ? (
                          <span
                            className={`shrink-0 text-xs font-mono font-semibold ${
                              summary?.hasNonZeroStock ? 'text-emerald-400' : 'text-zinc-500'
                            }`}
                          >
                            {badge}
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="mb-2 block text-sm font-semibold text-cyan-400">
                  2. 目標據點 <span className="text-rose-400">*</span>
                </label>
                <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                  {locations.map((location) => {
                    const isSelected = toLocation === location.id;
                    const isSame = fromLocation === location.id;
                    const summary = summaries?.[location.id];
                    const badge = formatSummaryBadge(summary);
                    return (
                      <button
                        type="button"
                        key={`move-all-to-${location.id}`}
                        disabled={isSame}
                        onClick={() => setToLocation(location.id)}
                        className={`w-full rounded-xl border p-3 flex items-center justify-between gap-2 text-left transition-all ${
                          isSame
                            ? 'cursor-not-allowed border-zinc-800 bg-zinc-950 text-zinc-600 opacity-40'
                            : isSelected
                              ? 'border-cyan-400 bg-cyan-950/40 text-cyan-300 ring-1 ring-cyan-400'
                              : 'border-zinc-800 bg-zinc-900/80 text-zinc-300 hover:border-zinc-700'
                        }`}
                      >
                        <span className="font-medium truncate">
                          {location.icon || '📍'} {location.name}
                        </span>
                        {badge ? (
                          <span className="shrink-0 text-xs font-mono text-zinc-400">{badge}</span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {sourceKnownEmpty ? (
              <p className="text-sm text-zinc-400" role="status">
                來源據點「{fromObj?.name}」目前沒有任何非零庫存商品，無需轉移。
              </p>
            ) : null}

            <div>
              <label htmlFor="move-all-stock-reason" className="mb-1 block text-sm font-medium text-zinc-300">
                3. 轉移原因
              </label>
              <Input
                id="move-all-stock-reason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="例如：門市遷移、盤點整併、據點關閉前清空..."
                disabled={submitting}
              />
            </div>

            <div className="flex flex-wrap justify-end gap-3 pt-2">
              <Button variant="ghost" onClick={handleClose} disabled={submitting}>
                取消
              </Button>
              <Button
                variant="primary"
                onClick={() => setConfirming(true)}
                disabled={!canProceed}
              >
                {summaryLoading ? '讀取庫存摘要...' : '下一步：確認轉移'}
              </Button>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}

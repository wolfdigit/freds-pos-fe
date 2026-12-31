import { useState, useEffect, useRef } from 'react';
import type { CartItem } from '@/store/cartStore';
import { useCartStore } from '@/store/cartStore';
import type { Product } from '@/types/product';
import { formatCurrency, formatSignedCurrency } from '@/utils/currency';
import { checkoutService } from '@/services';
import { Spinner } from '@/components/feedback/Spinner';

function useOriginalOrderNumber(item: CartItem): { orderNumber: string; loading: boolean } {
  const [resolved, setResolved] = useState(item.originalOrderNumber ?? '');
  const [loading, setLoading] = useState(!item.originalOrderNumber && Boolean(item.originalOrderId));

  useEffect(() => {
    if (item.originalOrderNumber) {
      setResolved(item.originalOrderNumber);
      setLoading(false);
      return;
    }
    if (!item.originalOrderId) {
      setResolved('');
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    checkoutService
      .getOrderById(item.originalOrderId)
      .then((order) => {
        if (!cancelled) setResolved(order?.orderNumber ?? '');
      })
      .catch(() => {
        if (!cancelled) setResolved('');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [item.originalOrderId, item.originalOrderNumber]);

  return { orderNumber: resolved, loading };
}

/** 改價原因：小圖示，點開才出現輸入框。 */
export function PriceReasonEditor({
  reason,
  onChange,
  tone = 'amber',
}: {
  reason?: string;
  onChange: (reason: string) => void;
  tone?: 'amber' | 'rose';
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(reason ?? '');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) setDraft(reason ?? '');
  }, [reason, open]);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  const commit = () => {
    if (draft.trim() !== (reason ?? '')) onChange(draft);
    setOpen(false);
  };

  const hasReason = Boolean(reason);
  const btnTone =
    tone === 'rose'
      ? hasReason
        ? 'border-rose-500 bg-rose-500/20 text-rose-300 hover:bg-rose-500/30'
        : 'border-rose-600/80 bg-rose-500/10 text-rose-400 hover:bg-rose-500/20'
      : hasReason
        ? 'border-amber-500 bg-amber-500/20 text-amber-300 hover:bg-amber-500/30'
        : 'border-amber-600/80 bg-amber-500/10 text-amber-400 hover:bg-amber-500/20';
  return (
    <span className="relative inline-flex items-center" onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        aria-label={hasReason ? `改價原因：${reason}` : '加註改價原因'}
        title={hasReason ? `改價原因：${reason}（點擊修改）` : '加註改價原因'}
        onClick={() => (open ? commit() : setOpen(true))}
        className={`inline-flex h-5 w-5 items-center justify-center rounded border transition-colors ${btnTone}`}
      >
        <svg className="h-3 w-3" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M11.5 2.5a1.5 1.5 0 0 1 2.1 2.1L6 12.2l-3 .8.8-3 7.7-7.5Z" />
        </svg>
      </button>
      {open && (
        <input
          ref={inputRef}
          type="text"
          aria-label="改價原因"
          placeholder="改價原因"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commit();
            if (e.key === 'Escape') {
              setDraft(reason ?? '');
              setOpen(false);
            }
          }}
          className="absolute right-0 top-5 z-20 w-44 rounded border border-amber-600/80 bg-zinc-950 px-2 py-1 text-xs text-zinc-100 shadow-lg focus:outline-none"
        />
      )}
    </span>
  );
}

interface CartItemRowProps {
  item: CartItem;
  index: number;
  onUpdateQuantity: (quantity: number) => void;
  onUpdatePrice: (price: number) => void;
  /** 改價原因（有改價時顯示小圖示，點開輸入）。 */
  onUpdatePriceReason?: (reason: string) => void;
  /** 從這一列分出 1 件細項，用來單獨改價。 */
  onSplit?: () => void;
  onRemove: () => void;
  onViewDetail?: () => void;
  busy?: boolean;
  siblingProducts?: Product[];
  onSwitchSku?: (newProduct: Product) => void;
  /** 銷售列的「點數折抵 $360」勾選框。退貨列不傳。 */
  pointsDiscount?: {
    applied: boolean;
    /** 有值時勾選框停用，並顯示這個原因（例如「已有點數折抵項」）。 */
    disabledReason?: string;
    /** 停用狀態下點擊時呼叫（例如高亮該商品的點數折抵列）。 */
    onDisabledClick?: () => void;
    onToggle: (applied: boolean) => void;
  };
  /** 銷售列的「預購取貨」勾選框：勾選後分出 1 件，這一列從門市的預購保留地點扣庫存。退貨列不傳。 */
  preorderPickup?: {
    checked: boolean;
    /** 有值時勾選框停用，並顯示這個原因（例如「已有預購取貨項」）。 */
    disabledReason?: string;
    /** 停用狀態下點擊時呼叫（例如高亮該商品的預購取貨列）。 */
    onDisabledClick?: () => void;
    onToggle: (checked: boolean) => void;
  };
}

export function CartItemRow({
  item,
  index,
  onUpdateQuantity,
  onUpdatePrice,
  onRemove,
  onViewDetail,
  busy = false,
  siblingProducts = [],
  onSwitchSku,
  pointsDiscount,
  preorderPickup,
  onUpdatePriceReason,
  onSplit,
}: CartItemRowProps) {
  // 點數折抵列單價由勾選決定，不能直接改價或換貨號；數量可以改。
  const isPointsLine = Boolean(item.pointsDiscountApplied);
  // 合併提示與捲動只給掃描會併入的那一列（不是點數列、預購列，也不是手動分出的細項）。
  const isMergeTarget = !isPointsLine && !item.preorderPickup && !item.splitLine;
  const rowRef = useRef<HTMLDivElement>(null);
  const [priceInput, setPriceInput] = useState(String(item.unitPrice));
  const [qtyInput, setQtyInput] = useState(String(item.quantity));
  const highlightToken = useCartStore((s) => (isMergeTarget ? s.highlightTokens[item.productId] : undefined));
  const clearHighlightedProduct = useCartStore((s) => s.clearHighlightedProduct);
  const lineHighlightToken = useCartStore((s) => (item.lineId ? s.highlightLineTokens[item.lineId] : undefined));
  const clearHighlightedLine = useCartStore((s) => s.clearHighlightedLine);
  const scrollSeq = useCartStore((s) => {
    const target = s.scrollTarget;
    if (!target) return undefined;
    // 優先依 lineId 精準對到新列；沒有 lineId 時退回 productId（合併目標列）。
    if (target.lineId) {
      return item.lineId && item.lineId === target.lineId ? target.seq : undefined;
    }
    return isMergeTarget && target.productId === item.productId ? target.seq : undefined;
  });
  const clearScrollTarget = useCartStore((s) => s.clearScrollTarget);
  const isHighlighted = highlightToken !== undefined;
  const isLineHighlighted = lineHighlightToken !== undefined;

  useEffect(() => {
    if (scrollSeq === undefined) return;
    if (typeof rowRef.current?.scrollIntoView === 'function') {
      rowRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
    clearScrollTarget(scrollSeq);
  }, [scrollSeq, clearScrollTarget]);

  useEffect(() => {
    if (highlightToken === undefined) return;
    const timer = setTimeout(() => {
      clearHighlightedProduct(item.productId, highlightToken);
    }, 1000);
    return () => clearTimeout(timer);
  }, [highlightToken, item.productId, clearHighlightedProduct]);

  useEffect(() => {
    if (lineHighlightToken === undefined || !item.lineId) return;
    if (typeof rowRef.current?.scrollIntoView === 'function') {
      rowRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
    const lineId = item.lineId;
    const timer = setTimeout(() => {
      clearHighlightedLine(lineId, lineHighlightToken);
    }, 1000);
    return () => clearTimeout(timer);
  }, [lineHighlightToken, item.lineId, clearHighlightedLine]);

  useEffect(() => {
    setPriceInput(String(item.unitPrice));
  }, [item.unitPrice]);

  useEffect(() => {
    setQtyInput(String(item.quantity));
  }, [item.quantity]);

  const handleQtyChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const valStr = e.target.value;
    setQtyInput(valStr);
    const val = parseInt(valStr, 10);
    if (!isNaN(val) && val > 0 && val !== item.quantity) {
      onUpdateQuantity(val);
    }
  };

  const handlePriceBlur = () => {
    const val = Number(priceInput);
    if (!isNaN(val) && val >= 0 && val !== item.unitPrice) {
      onUpdatePrice(val);
    } else {
      setPriceInput(String(item.unitPrice));
    }
  };

  const handleQtyBlur = () => {
    const val = parseInt(qtyInput, 10);
    if (!isNaN(val) && val > 0) {
      if (val !== item.quantity) onUpdateQuantity(val);
    } else {
      setQtyInput(String(item.quantity));
    }
  };

  const parsedQty = parseInt(qtyInput, 10);
  const currentQuantity = !isNaN(parsedQty) && parsedQty > 0 ? parsedQty : item.quantity;
  const subtotal = item.unitPrice * currentQuantity;

  const isModifiedPrice = item.unitPrice !== item.originalPrice;
  const sellable = item.loginStoreQuantity;
  const isOverStock = typeof sellable === 'number' && currentQuantity > sellable;

  const hasMultipleSkus = siblingProducts.length > 1 && !isPointsLine;

  return (
    <div
      ref={rowRef}
      data-cart-item-row
      className={`group flex items-center justify-between gap-2.5 border-b py-2 text-base transition-all duration-300 px-2 rounded ${
        isHighlighted
          ? 'border-amber-400 bg-amber-500/20 ring-2 ring-amber-400/80 shadow-lg shadow-amber-500/25 animate-pulse'
          : isLineHighlighted
          ? 'border-violet-400 bg-violet-500/20 ring-2 ring-violet-400/80 shadow-lg shadow-violet-500/25 animate-pulse'
          : isOverStock
          ? 'border-amber-700/60 bg-amber-950/15 hover:bg-amber-950/25'
          : 'border-zinc-800/70 hover:bg-zinc-800/30'
      }`}
    >
      {/* 品名與貨號：點擊跳出商品詳情 */}
      <div
        onClick={() => {
          if (!busy) onViewDetail?.();
        }}
        aria-busy={busy || undefined}
        className={`min-w-0 flex-1 select-none rounded p-1 -m-1 transition-colors ${
          busy ? 'cursor-progress' : 'cursor-pointer hover:bg-zinc-800/50'
        }`}
        title="點擊查看此商品詳細資訊與庫存分佈"
      >
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="font-mono text-zinc-500 text-sm shrink-0">{index}.</span>
          {busy && <Spinner size="sm" />}

          {/* 合併高亮標籤 (持續 1 秒) */}
          {isHighlighted && (
            <span className="inline-flex items-center gap-0.5 rounded bg-amber-400 text-zinc-950 px-1.5 py-0.2 text-xs font-black shadow-md shrink-0">
              ✨ 數量已合併
            </span>
          )}

          {/* 簡化為圖示的庫存警示標記 (點入詳情才看數量) */}
          {isOverStock ? (
            <span
              className="inline-flex items-center justify-center rounded bg-amber-500/20 border border-amber-500/60 text-xs px-1 text-amber-300 shrink-0"
              title="⚠️ 超過本門市可售數量，結帳後庫存可能為負數"
            >
              ⚠️
            </span>
          ) : null}

          <p className="font-semibold text-zinc-100 text-base group-hover:text-cyan-300 transition-colors truncate">
            {item.name}
          </p>
        </div>

        {/* 貨號、多貨號切換下拉與標籤資訊 */}
        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-zinc-400">
          {hasMultipleSkus ? (
            <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
              <select
                value={item.productId}
                onChange={(e) => {
                  const target = siblingProducts.find((p) => p.id === e.target.value);
                  if (target && onSwitchSku) onSwitchSku(target);
                }}
                className="rounded border border-cyan-800/80 bg-zinc-900 px-1.5 py-0.5 text-xs font-mono font-semibold text-cyan-200 focus:border-cyan-400 focus:outline-none"
                title="同條碼切換不同貨號"
              >
                {siblingProducts.map((p) => (
                  <option key={p.id} value={p.id}>
                    [{p.sku}] {p.spec ? `${p.spec} - ` : ''}
                    {formatCurrency(p.listPrice)}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <span className="font-mono text-zinc-400 font-medium">{item.sku}</span>
          )}

          {item.brand && <span>· {item.brand}</span>}
          {item.spec && !hasMultipleSkus && <span className="text-zinc-500">({item.spec})</span>}
          {isPointsLine && !pointsDiscount?.applied && (
            <span className="rounded border border-violet-500/50 bg-violet-500/15 px-1 text-[11px] font-bold text-violet-200 shrink-0">
              點數折抵
            </span>
          )}
          {pointsDiscount &&
            (pointsDiscount.disabledReason ? (
              <label
                onClick={(e) => {
                  e.stopPropagation();
                  pointsDiscount.onDisabledClick?.();
                }}
                className={`inline-flex items-center gap-1 rounded px-1 text-xs font-medium shrink-0 text-violet-500 ${
                  pointsDiscount.onDisabledClick ? 'cursor-pointer hover:bg-violet-500/10' : 'cursor-not-allowed'
                }`}
                title={
                  pointsDiscount.onDisabledClick
                    ? `${pointsDiscount.disabledReason}（點擊標示該點數折抵項）`
                    : pointsDiscount.disabledReason
                }
              >
                <input
                  type="checkbox"
                  checked={false}
                  disabled
                  className="h-3.5 w-3.5 accent-violet-500 pointer-events-none"
                />
                <span>（{pointsDiscount.disabledReason}）</span>
              </label>
            ) : (
              <label
                onClick={(e) => e.stopPropagation()}
                className="inline-flex items-center gap-1 rounded px-1 text-xs font-medium shrink-0 cursor-pointer text-violet-500 hover:bg-violet-500/10"
                title="勾選後分出 1 件、每件單價扣 NT$360（最低 0），之後可改點數列的數量"
              >
                <input
                  type="checkbox"
                  checked={pointsDiscount.applied}
                  onChange={(e) => pointsDiscount.onToggle(e.target.checked)}
                  className="h-3.5 w-3.5 accent-violet-500"
                />
                <span>點數折抵 $360</span>
              </label>
            ))}
          {preorderPickup &&
            (preorderPickup.disabledReason ? (
              <label
                onClick={(e) => {
                  e.stopPropagation();
                  preorderPickup.onDisabledClick?.();
                }}
                className={`inline-flex items-center gap-1 rounded px-1 text-xs font-medium shrink-0 text-sky-500 ${
                  preorderPickup.onDisabledClick ? 'cursor-pointer hover:bg-sky-500/10' : 'cursor-not-allowed'
                }`}
                title={
                  preorderPickup.onDisabledClick
                    ? `${preorderPickup.disabledReason}（點擊標示該預購取貨項）`
                    : preorderPickup.disabledReason
                }
              >
                <input
                  type="checkbox"
                  checked={false}
                  disabled
                  className="h-3.5 w-3.5 accent-sky-500 pointer-events-none"
                />
                <span>（{preorderPickup.disabledReason}）</span>
              </label>
            ) : (
              <label
                onClick={(e) => e.stopPropagation()}
                className="inline-flex items-center gap-1 rounded px-1 text-xs font-medium shrink-0 cursor-pointer text-sky-500 hover:bg-sky-500/10"
                title="勾選後分出 1 件從門市的預購保留地點扣庫存，不扣門市庫存，之後可改預購列的數量"
              >
                <input
                  type="checkbox"
                  checked={preorderPickup.checked}
                  onChange={(e) => preorderPickup.onToggle(e.target.checked)}
                  className="h-3.5 w-3.5 accent-sky-500"
                />
                <span>預購取貨</span>
              </label>
            ))}
        </div>
      </div>

      {/* 單價輸入框（含原價與價格調整） */}
      <div className="flex flex-col items-end shrink-0" data-testid="unit-price-cell">
        {isModifiedPrice && (
          <span className="mb-0.5 whitespace-nowrap text-[11px] leading-tight text-zinc-500 line-through">
            原價 {formatCurrency(item.originalPrice)}
          </span>
        )}
        <div className="flex items-center gap-1">
          <span className="text-xs text-zinc-400">$</span>
          <input
            type="text"
            inputMode="numeric"
            title="直接修改單價"
            value={priceInput}
            onChange={(e) => setPriceInput(e.target.value.replace(/[^0-9]/g, ''))}
            onBlur={handlePriceBlur}
            onKeyDown={(e) => e.key === 'Enter' && handlePriceBlur()}
            className={`w-20 rounded-lg border bg-zinc-950 px-1.5 py-1 text-right font-mono text-sm font-bold transition-colors focus:border-cyan-500 focus:outline-none ${
              isModifiedPrice || isPointsLine ? 'border-amber-600/80 text-amber-300' : 'border-zinc-700 text-zinc-100'
            }`}
          />
        </div>
        {(isModifiedPrice || isPointsLine) && (
          <span className="mt-0.5 flex items-center gap-1">
            <span
              className="max-w-[9rem] truncate whitespace-nowrap font-mono text-[11px] leading-tight font-semibold text-amber-400"
              title={
                item.priceChangeReason
                  ? `改價原因：${item.priceChangeReason}（價格調整 ${formatSignedCurrency(item.unitPrice - item.originalPrice)}）`
                  : '成交單價減原價'
              }
            >
              {item.priceChangeReason || `價格調整 ${formatSignedCurrency(item.unitPrice - item.originalPrice)}`}
            </span>
            {onUpdatePriceReason && (
              <PriceReasonEditor reason={item.priceChangeReason} onChange={onUpdatePriceReason} />
            )}
          </span>
        )}
      </div>

      {/* 乘號 */}
      <span className="text-zinc-500 text-xs font-bold shrink-0">×</span>

      {/* 數量輸入框與微調 + 分出細項按鈕 */}
      <div className="flex items-center gap-1.5 shrink-0">
        <div className="flex items-center rounded-lg border border-zinc-700 bg-zinc-950 overflow-hidden">
          <input
            type="number"
            step="1"
            min="1"
            title={isPointsLine ? '修改點數折抵的件數' : '修改數量'}
            value={qtyInput}
            onChange={handleQtyChange}
            onBlur={handleQtyBlur}
            onKeyDown={(e) => e.key === 'Enter' && handleQtyBlur()}
            className="w-14 bg-transparent px-1.5 py-1 text-center font-mono text-sm font-bold text-zinc-100 transition-colors focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
          />
          <div className="flex flex-col border-l border-zinc-800 bg-zinc-900/80 shrink-0">
            <button
              type="button"
              onClick={() => {
                const next = item.quantity + 1;
                onUpdateQuantity(next);
                setQtyInput(String(next));
              }}
              className="flex h-5 w-8 items-center justify-center text-xs text-zinc-300 transition-colors hover:bg-cyan-900 hover:text-cyan-200"
              title="增加數量 (+1)"
            >
              ▲
            </button>
            <button
              type="button"
              onClick={() => {
                if (item.quantity > 1) {
                  const next = item.quantity - 1;
                  onUpdateQuantity(next);
                  setQtyInput(String(next));
                }
              }}
              className="flex h-5 w-8 items-center justify-center border-t border-zinc-800 text-xs text-zinc-300 transition-colors hover:bg-zinc-800"
              title="減少數量 (-1)"
            >
              ▼
            </button>
          </div>
        </div>

        {/* 分出細項（單獨改價其中一台） */}
        {onSplit && (
          <button
            type="button"
            onClick={onSplit}
            disabled={item.quantity < 2}
            className="inline-flex h-9 w-8 items-center justify-center rounded-lg border border-zinc-700 bg-zinc-900/80 text-lg leading-none transition-colors hover:border-amber-500/80 hover:bg-amber-500/15 shrink-0 disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:border-zinc-700 disabled:hover:bg-zinc-900/80"
            title={item.quantity < 2 ? '數量 2 件以上才能分出細項' : '分出 1 件成獨立細項（可單獨改價或改數量）'}
            aria-label="分出細項"
          >
            ⤵️
          </button>
        )}
      </div>

      {/* 小計 */}
      <div className="w-20 text-right font-mono text-base font-bold text-cyan-300 shrink-0">
        {formatCurrency(subtotal)}
      </div>

      {/* 刪除按鈕 */}
      <button
        onClick={onRemove}
        className="text-zinc-500 hover:text-rose-400 p-1 text-base transition-colors shrink-0"
        title="移除商品"
      >
        ✕
      </button>
    </div>
  );
}

export function ReturnCartItemRow({
  item,
  index,
  onUpdateQuantity,
  onUpdatePrice,
  onUpdatePriceReason,
  onRemove,
  onViewDetail,
  busy = false,
}: CartItemRowProps) {
  const [qtyInput, setQtyInput] = useState(String(Math.abs(item.quantity)));
  // 無原單退貨可以改單價（沒有原單價格可依）；有原單的依原單價格。
  const isUnlinked = !item.originalOrderId;
  const [priceInput, setPriceInput] = useState(String(item.unitPrice));
  useEffect(() => {
    setPriceInput(String(item.unitPrice));
  }, [item.unitPrice]);
  const handlePriceBlur = () => {
    const val = Number(priceInput);
    if (priceInput !== '' && !isNaN(val) && val >= 0 && val !== item.unitPrice) onUpdatePrice(val);
    else setPriceInput(String(item.unitPrice));
  };
  const isModifiedPrice = item.unitPrice !== item.originalPrice;

  useEffect(() => {
    setQtyInput(String(Math.abs(item.quantity)));
  }, [item.quantity]);

  const handleQtyChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const valStr = e.target.value;
    setQtyInput(valStr);
    const val = parseInt(valStr, 10);
    if (!isNaN(val) && val > 0) {
      if (item.maxReturnableQty !== undefined && val > item.maxReturnableQty) {
        onUpdateQuantity(-item.maxReturnableQty);
      } else {
        onUpdateQuantity(-val);
      }
    }
  };

  const handleQtyBlur = () => {
    const val = parseInt(qtyInput, 10);
    if (!isNaN(val) && val > 0) {
      if (item.maxReturnableQty !== undefined && val > item.maxReturnableQty) {
        onUpdateQuantity(-item.maxReturnableQty);
        setQtyInput(String(item.maxReturnableQty));
      } else {
        onUpdateQuantity(-val);
      }
    } else {
      setQtyInput(String(Math.abs(item.quantity)));
    }
  };

  const absQty = Math.abs(item.quantity);
  const refundSubtotal = item.unitPrice * item.quantity; // 負數金額
  const { orderNumber: originalOrderNumber, loading: orderNumberLoading } = useOriginalOrderNumber(item);
  const originalOrderLabel = originalOrderNumber ? `原單: ${originalOrderNumber}` : '原單';
  const isMaxReturnReached = item.maxReturnableQty !== undefined && absQty >= item.maxReturnableQty;

  return (
    <div
      data-cart-item-row
      className="group flex items-center justify-between gap-2.5 border-b border-rose-900/40 py-1.5 px-2 text-base transition-colors rounded bg-rose-950/40 hover:bg-rose-950/60"
    >
      {/* 品名與貨號：點擊跳出原單收據或關聯原單 */}
      <div
        onClick={() => {
          if (!busy) onViewDetail?.();
        }}
        aria-busy={busy || orderNumberLoading || undefined}
        className={`min-w-0 flex-1 select-none rounded p-1 -m-1 transition-colors ${
          busy ? 'cursor-progress' : 'cursor-pointer hover:bg-rose-900/30'
        }`}
        title={
          item.originalOrderId
            ? originalOrderNumber
              ? `點擊查看原始售出單據明細（${originalOrderNumber}）`
              : '點擊查看原始售出單據明細'
            : '點擊查詢並關聯原始售出單據'
        }
      >
        <div className="flex items-center gap-1.5">
          <span className="font-mono text-rose-400/80 text-xs shrink-0">{index}.</span>
          {busy && <Spinner size="sm" />}
          {item.originalOrderId ? (
            <span
              className="rounded bg-rose-900/50 border border-rose-700/60 px-1.5 py-0.5 text-xs font-mono text-rose-200 shrink-0 flex items-center gap-1 hover:bg-rose-800 transition-colors"
              title={originalOrderNumber ? `原始銷售單據: ${originalOrderNumber}（點擊查看原單明細）` : '原始銷售單據（點擊查看原單明細）'}
            >
              {orderNumberLoading ? (
                <span className="inline-flex items-center gap-1">
                  <Spinner size="sm" />
                  <span>讀取單號</span>
                </span>
              ) : (
                <span>{originalOrderLabel}</span>
              )}
            </span>
          ) : (
            <span
              className="rounded bg-amber-900/50 border border-amber-700/60 px-1.5 py-0.5 text-xs font-bold text-amber-300 shrink-0"
              title="未關聯原單，點擊查詢關聯"
            >
              ⚠️ 未關聯原單
            </span>
          )}
          <p className="font-semibold text-rose-100 text-sm group-hover:text-rose-200 transition-colors truncate">
            {item.name}
          </p>
        </div>
        <div className="mt-0.5 flex items-center gap-1.5 text-xs text-rose-300/70">
          <span className="font-mono font-medium">{item.sku}</span>
          {item.brand && <span>· {item.brand}</span>}
          {item.maxReturnableQty !== undefined && (
            <span className="rounded bg-zinc-800/80 px-1.5 py-0.2 text-xs font-mono text-zinc-300">
              原單可退: {item.maxReturnableQty} 件
            </span>
          )}
          {item.returnReason && <span className="text-rose-400">({item.returnReason})</span>}
        </div>
      </div>

      {/* 退貨單價：有原單依原購買單價格（唯讀）；無原單可手動輸入 */}
      <div className="flex flex-col items-end shrink-0 px-2">
        {isUnlinked && isModifiedPrice && (
          <span className="whitespace-nowrap text-[11px] leading-tight text-zinc-500 line-through">
            定價 {formatCurrency(item.originalPrice)}
          </span>
        )}
        <div className="flex items-center gap-1">
          <span className="text-xs text-rose-400/80">$</span>
          {isUnlinked ? (
            <input
              type="text"
              inputMode="numeric"
              title="無原單退貨：可修改退貨單價"
              aria-label="退貨單價"
              value={priceInput}
              onChange={(e) => setPriceInput(e.target.value.replace(/[^0-9]/g, ''))}
              onBlur={handlePriceBlur}
              onKeyDown={(e) => e.key === 'Enter' && handlePriceBlur()}
              className={`w-20 rounded-lg border bg-rose-950 px-1.5 py-1 text-right font-mono text-sm font-bold focus:border-rose-400 focus:outline-none ${
                isModifiedPrice ? 'border-amber-600/80 text-amber-300' : 'border-rose-800 text-rose-200'
              }`}
            />
          ) : (
            <span
              className="w-16 text-right font-mono text-sm font-bold text-rose-200 select-all"
              title="退貨單價依照原購買單價格（不可編輯）"
            >
              {item.unitPrice}
            </span>
          )}
        </div>
        {isUnlinked && isModifiedPrice && (
          <span className="mt-0.5 flex items-center gap-1">
            <span
              className="max-w-[9rem] truncate whitespace-nowrap font-mono text-[11px] leading-tight font-semibold text-rose-300"
              title={
                item.priceChangeReason
                  ? `改價原因：${item.priceChangeReason}（價格調整 ${formatSignedCurrency(item.unitPrice - item.originalPrice)}）`
                  : '退貨單價減定價'
              }
            >
              {item.priceChangeReason || `價格調整 ${formatSignedCurrency(item.unitPrice - item.originalPrice)}`}
            </span>
            {onUpdatePriceReason && (
              <PriceReasonEditor reason={item.priceChangeReason} onChange={onUpdatePriceReason} tone="rose" />
            )}
          </span>
        )}
      </div>

      {/* 乘號 */}
      <span className="text-rose-400/70 text-xs font-bold shrink-0">×</span>

      {/* 數量控制 */}
      <div className="flex items-center gap-1 shrink-0">
        <div className="flex items-center rounded-lg border border-rose-800 bg-rose-950 overflow-hidden">
          <span className="pl-1.5 font-mono text-xs font-bold text-rose-400">-</span>
          <input
            type="number"
            step="1"
            min="1"
            max={item.maxReturnableQty}
            title={
              item.maxReturnableQty !== undefined
                ? `修改退貨數量 (上限 ${item.maxReturnableQty} 件)`
                : '修改退貨數量'
            }
            value={qtyInput}
            onChange={handleQtyChange}
            onBlur={handleQtyBlur}
            onKeyDown={(e) => e.key === 'Enter' && handleQtyBlur()}
            className="w-12 bg-transparent px-1 py-1 text-center font-mono text-sm font-bold text-rose-200 focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
          />
          <div className="flex flex-col border-l border-rose-900 bg-rose-900/60 shrink-0">
            <button
              type="button"
              disabled={isMaxReturnReached}
              onClick={() => {
                if (isMaxReturnReached) return;
                const nextAbs = absQty + 1;
                onUpdateQuantity(-nextAbs);
                setQtyInput(String(nextAbs));
              }}
              className={`flex h-5 w-8 items-center justify-center text-xs transition-colors ${
                isMaxReturnReached
                  ? 'text-zinc-600 bg-zinc-900/80 cursor-not-allowed'
                  : 'text-rose-300 hover:bg-rose-800'
              }`}
              title={
                isMaxReturnReached
                  ? `已達原單剩餘可退上限 (${item.maxReturnableQty} 件)`
                  : '增加退貨數量 (+1)'
              }
            >
              ▲
            </button>
            <button
              type="button"
              onClick={() => {
                if (absQty > 1) {
                  const nextAbs = absQty - 1;
                  onUpdateQuantity(-nextAbs);
                  setQtyInput(String(nextAbs));
                }
              }}
              className="flex h-5 w-8 items-center justify-center border-t border-rose-900 text-xs text-rose-300 transition-colors hover:bg-rose-800"
              title="減少退貨數量 (-1)"
            >
              ▼
            </button>
          </div>
        </div>
      </div>

      {/* 退貨折抵小計 */}
      <div className="w-20 text-right font-mono text-base font-bold text-rose-400 shrink-0">
        {formatCurrency(refundSubtotal)}
      </div>

      {/* 刪除按鈕 */}
      <button
        onClick={onRemove}
        className="text-rose-400/60 hover:text-rose-300 p-1 text-base transition-colors shrink-0"
        title="移除退貨品項"
      >
        ✕
      </button>
    </div>
  );
}

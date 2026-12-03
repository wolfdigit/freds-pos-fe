import { useState, useEffect, useRef } from 'react';
import { Badge } from '@/components/common/Badge';
import { Spinner } from '@/components/feedback/Spinner';
import { useCartStore } from '@/store/cartStore';
import { useUiStore } from '@/store/uiStore';
import { customerService } from '@/services';
import { useToastStore } from '@/components/feedback/toastStore';
import { getVipTierBadgeClassName, getVipTierBadgeColor, type Customer } from '@/types/customer';
import { cn } from '@/utils/cn';

interface CustomerBindCardProps {
  dropdownPosition?: 'top' | 'bottom';
}

export function CustomerBindCard({ dropdownPosition = 'bottom' }: CustomerBindCardProps = {}) {
  const { attachedCustomer, attachCustomer, items } = useCartStore();
  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState<Customer[]>([]);
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const showToast = useToastStore((s) => s.showToast);

  const dropdownPlacementClass = dropdownPosition === 'bottom' ? 'bottom-full mb-1' : 'top-full mt-1';

  // 自動依輸入內容即時搜尋會員下拉選單
  useEffect(() => {
    let cancelled = false;
    const trimmed = query.trim();
    if (!trimmed) {
      setSuggestions([]);
      setIsDropdownOpen(false);
      setIsSearching(false);
      return;
    }

    setIsSearching(true);
    const timer = setTimeout(() => {
      customerService
        .searchCustomers({ keyword: trimmed })
        .then((results) => {
          if (!cancelled) {
            setSuggestions(results.items);
            setIsDropdownOpen(results.items.length > 0);
          }
        })
        .catch((err) => {
          console.error(err);
          if (!cancelled) {
            setSuggestions([]);
            setIsDropdownOpen(false);
          }
        })
        .finally(() => {
          if (!cancelled) setIsSearching(false);
        });
    }, 150);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query]);

  // 點擊外部關閉下拉選單
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleSelectCustomer = (customer: Customer) => {
    const conflictingReturn = items.find(
      (i) => i.quantity < 0 && i.originalOrderCustomerId && i.originalOrderCustomerId !== customer.id
    );
    if (conflictingReturn) {
      showToast(
        `購物車內含有會員【${conflictingReturn.originalOrderCustomerName || '其他會員'}】的原單退貨品項，請先移除該退貨品項後再更換會員`,
        'error'
      );
      return;
    }
    attachCustomer(customer);
    setQuery('');
    setIsDropdownOpen(false);
    showToast(`已綁定會員：${customer.name}`, 'success');
  };

  const navigateToCustomer = useUiStore((s) => s.navigateToCustomer);

  if (attachedCustomer) {
    const isWatch = attachedCustomer.vipTier === 'watch';
    const isBlocked = attachedCustomer.vipTier === 'blocked';
    return (
      <div
        className={cn(
          'space-y-3 rounded-lg border p-3.5',
          isBlocked
            ? 'border-rose-600/80 bg-rose-950/55 [html.light_&]:border-[#f43f5e] [html.light_&]:bg-[#ffe4e6]'
            : isWatch
            ? 'border-amber-600/80 bg-amber-950/50 [html.light_&]:border-[#f59e0b] [html.light_&]:bg-[#fef3c7]'
            : 'border-cyan-800/80 bg-cyan-950/30'
        )}
      >
        <div className="flex items-center justify-between">
          <div>
            <div className="flex items-center gap-2.5">
              <button
                onClick={() => navigateToCustomer(attachedCustomer.id)}
                className={cn(
                  'text-lg font-bold hover:underline flex items-center gap-1.5 transition-colors text-left',
                  isBlocked
                    ? 'text-rose-100 hover:text-rose-200 [html.light_&]:text-[#881337] [html.light_&]:hover:text-[#be123c]'
                    : isWatch
                    ? 'text-amber-100 hover:text-amber-200 [html.light_&]:text-[#78350f] [html.light_&]:hover:text-[#b45309]'
                    : 'text-cyan-200 hover:text-cyan-400'
                )}
                title="點擊前往客戶會員頁面"
              >
                <span>{attachedCustomer.name}</span>
                <span
                  className={cn(
                    'text-xs font-normal',
                    isBlocked
                      ? 'text-rose-300/85 [html.light_&]:text-[#9f1239]'
                      : isWatch
                      ? 'text-amber-300/85 [html.light_&]:text-[#92400e]'
                      : 'text-cyan-400/80'
                  )}
                >
                  查看會員 →
                </span>
              </button>
              <Badge
                color={getVipTierBadgeColor(attachedCustomer.vipTier)}
                className={getVipTierBadgeClassName(attachedCustomer.vipTier)}
              >
                {attachedCustomer.vipTierName}
              </Badge>
            </div>
            <p
              className={cn(
                'font-mono text-base mt-0.5',
                isBlocked
                  ? 'text-rose-200/90 [html.light_&]:text-[#9f1239]'
                  : isWatch
                  ? 'text-amber-200/90 [html.light_&]:text-[#92400e]'
                  : 'text-zinc-300'
              )}
            >
              {attachedCustomer.phone}
            </p>
          </div>
          <button
            onClick={() => attachCustomer(null)}
            className="text-sm font-medium text-zinc-300 hover:text-rose-300 transition-colors px-2 py-1 rounded hover:bg-zinc-900/70"
          >
            解除綁定
          </button>
        </div>
      </div>
    );
  }

  return (
    <div ref={containerRef} className="relative">
      <div className="flex items-center gap-2.5">
        <label
          htmlFor="customer-search-input"
          className="shrink-0 text-sm font-semibold text-zinc-300 select-none"
        >
          綁定會員
        </label>
        <div className="relative flex-1">
          <input
            id="customer-search-input"
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onFocus={() => query.trim() && suggestions.length > 0 && setIsDropdownOpen(true)}
            placeholder="輸入電話、姓名或信箱查詢會員 (即時自動展開清單)"
            className={`w-full rounded-lg border border-zinc-700 bg-zinc-900 px-4 py-2.5 font-mono text-base text-zinc-100 placeholder:text-zinc-500 focus:border-cyan-400 focus:outline-none focus:ring-2 focus:ring-cyan-400 ${
              isSearching ? 'pr-16' : 'pr-10'
            }`}
          />
          {isSearching && (
            <span className="absolute right-10 top-1/2 -translate-y-1/2">
              <Spinner size="sm" />
            </span>
          )}
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setIsDropdownOpen(false);
              }}
              className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 text-base"
              title="清空會員搜尋"
            >
              ✕
            </button>
          )}

          {isSearching && query.trim() && !isDropdownOpen && (
            <div className={`absolute left-0 right-0 ${dropdownPlacementClass} z-30 flex items-center gap-2 rounded-lg border border-zinc-700 bg-zinc-900 px-4 py-3 text-sm text-zinc-300 shadow-2xl`}>
              <Spinner size="sm" />
              <span>搜尋會員中...</span>
            </div>
          )}

          {/* 自動彈出會員下拉列表 */}
          {isDropdownOpen && suggestions.length > 0 && (
            <div className={`absolute left-0 right-0 ${dropdownPlacementClass} z-30 max-h-64 overflow-y-auto rounded-lg border border-zinc-700 bg-zinc-900 shadow-2xl backdrop-blur-md`}>
              {suggestions.map((cust) => {
                const isWatch = cust.vipTier === 'watch';
                const isBlocked = cust.vipTier === 'blocked';
                return (
                  <div
                    key={cust.id}
                    onClick={() => handleSelectCustomer(cust)}
                    className={cn(
                      'flex cursor-pointer items-center justify-between border-b px-4 py-3 text-base transition-colors',
                      isBlocked
                        ? 'border-rose-800/70 bg-rose-950/60 hover:bg-rose-900/70 [html.light_&]:border-[#fda4af] [html.light_&]:bg-[#ffe4e6] [html.light_&]:hover:bg-[#fecdd3]'
                        : isWatch
                        ? 'border-amber-800/70 bg-amber-950/55 hover:bg-amber-900/65 [html.light_&]:border-[#fcd34d] [html.light_&]:bg-[#fef3c7] [html.light_&]:hover:bg-[#fde68a]'
                        : 'border-zinc-800 hover:bg-cyan-950/40 hover:text-cyan-200'
                    )}
                  >
                    <div className="flex items-center gap-3">
                      <span
                        className={cn(
                          'font-bold',
                          isBlocked
                            ? 'text-rose-100 [html.light_&]:text-[#881337]'
                            : isWatch
                            ? 'text-amber-100 [html.light_&]:text-[#78350f]'
                            : 'text-zinc-100'
                        )}
                      >
                        {cust.name}
                      </span>
                      <span
                        className={cn(
                          'font-mono text-sm',
                          isBlocked
                            ? 'text-rose-200/85 [html.light_&]:text-[#9f1239]'
                            : isWatch
                            ? 'text-amber-200/85 [html.light_&]:text-[#92400e]'
                            : 'text-zinc-400'
                        )}
                      >
                        {cust.phone}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge
                        color={getVipTierBadgeColor(cust.vipTier)}
                        className={getVipTierBadgeClassName(cust.vipTier)}
                      >
                        {cust.vipTierName}
                      </Badge>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

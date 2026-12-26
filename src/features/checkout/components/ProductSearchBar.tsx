import { forwardRef } from 'react';
import { BarcodeTextSearchInput, type DualSearchMode } from '@/components/common/BarcodeTextSearchInput';
import { cn } from '@/utils/cn';

const BRAND_TABS: string[] = [
  'ALL',
  'AutoArt',
  'Spark',
  'Inno64',
  'Mini GT',
  'Tomica Limited Vintage',
  'Kyosho',
  'Minichamps',
  'Ignition Model',
  'Hot Wheels',
  "Fred's 周邊",
];

interface ProductSearchBarProps {
  keyword: string;
  onKeywordChange: (value: string) => void;
  /** 結帳搜尋目前是條碼還是文字。由父層保存，Enter 預填退貨／建檔時才知道要帶哪一種。 */
  mode: DualSearchMode;
  onModeChange: (mode: DualSearchMode) => void;
  brand: string | 'ALL';
  onBrandChange: (brand: string | 'ALL') => void;
  onEnter?: () => void;
}

export const ProductSearchBar = forwardRef<HTMLInputElement, ProductSearchBarProps>(function ProductSearchBar(
  { keyword, onKeywordChange, mode, onModeChange, brand, onBrandChange, onEnter },
  ref
) {
  return (
    <div className="space-y-2.5">
      <BarcodeTextSearchInput
        ref={ref}
        mode={mode}
        onModeChange={onModeChange}
        value={keyword}
        onChange={onKeywordChange}
        onEnter={onEnter}
        barcodePlaceholder="掃描或輸入條碼..."
        textPlaceholder="輸入品名或貨號搜尋..."
        inputClassName="text-base py-2"
      />
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-thin">
        {BRAND_TABS.map((b) => (
          <button
            key={b}
            onClick={() => onBrandChange(b)}
            className={cn(
              'min-h-10 whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium transition-colors',
              brand === b
                ? 'bg-cyan-500 text-zinc-950 font-bold'
                : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700 hover:text-white'
            )}
          >
            {b === 'ALL' ? '全部廠牌' : b === 'Tomica Limited Vintage' ? 'TLV' : b}
          </button>
        ))}
      </div>
    </div>
  );
});

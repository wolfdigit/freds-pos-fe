import { useEffect, useMemo, useRef, useState } from 'react';
import { productService } from '@/services';

interface BrandComboboxProps {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}

/**
 * 廠牌欄：下拉選單列出系統裡已有的廠牌，也可以直接輸入新的廠牌。
 * 打字時依輸入過濾；輸入的內容不在清單裡會標示「新增廠牌」。
 */
export function BrandCombobox({ id, value, onChange, placeholder }: BrandComboboxProps) {
  const [brands, setBrands] = useState<string[]>([]);
  const [open, setOpen] = useState(false);
  const [filterText, setFilterText] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState(-1);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    productService
      .listBrands()
      .then((list) => {
        if (!cancelled) setBrands(list);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  // 剛打開時（還沒打字）列出全部；打字後才依輸入過濾。
  const options = useMemo(() => {
    const q = (filterText ?? '').trim().toLowerCase();
    return q ? brands.filter((b) => b.toLowerCase().includes(q)) : brands;
  }, [brands, filterText]);

  const trimmed = value.trim();
  const isNewBrand = trimmed.length > 0 && !brands.some((b) => b.toLowerCase() === trimmed.toLowerCase());

  const choose = (brand: string) => {
    onChange(brand);
    setOpen(false);
    setFilterText(null);
    setActiveIndex(-1);
  };

  return (
    <div ref={rootRef} className="relative">
      <div className="flex items-stretch">
        <input
          id={id}
          role="combobox"
          aria-expanded={open}
          aria-autocomplete="list"
          aria-controls={id ? `${id}-listbox` : undefined}
          autoComplete="off"
          value={value}
          placeholder={placeholder}
          onChange={(e) => {
            onChange(e.target.value);
            setFilterText(e.target.value);
            setOpen(true);
            setActiveIndex(-1);
          }}
          onFocus={() => {
            setFilterText(null);
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setOpen(true);
              setActiveIndex((i) => Math.min(options.length - 1, i + 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActiveIndex((i) => Math.max(-1, i - 1));
            } else if (e.key === 'Enter' && open && activeIndex >= 0 && options[activeIndex]) {
              e.preventDefault();
              choose(options[activeIndex]);
            } else if (e.key === 'Escape' || e.key === 'Tab') {
              setOpen(false);
            }
          }}
          className="w-full rounded-l-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-cyan-400 focus:outline-none"
        />
        <button
          type="button"
          tabIndex={-1}
          aria-label="顯示廠牌清單"
          onClick={() => {
            setFilterText(null);
            setOpen((o) => !o);
          }}
          className="rounded-r-lg border border-l-0 border-zinc-700 bg-zinc-800 px-2 text-xs text-zinc-300 hover:bg-zinc-700"
        >
          ▾
        </button>
      </div>
      {isNewBrand && (
        <p className="mt-1 text-xs text-emerald-300">將新增廠牌「{trimmed}」</p>
      )}
      {open && (options.length > 0 || brands.length === 0) && (
        <ul
          id={id ? `${id}-listbox` : undefined}
          role="listbox"
          className="absolute z-30 mt-1 max-h-56 w-full overflow-y-auto rounded-lg border border-zinc-700 bg-zinc-950 py-1 text-sm shadow-xl"
        >
          {brands.length === 0 ? (
            <li className="px-3 py-1.5 text-xs text-zinc-500">系統內尚無廠牌，直接輸入即可新增</li>
          ) : (
            options.map((b, idx) => (
              <li
                key={b}
                role="option"
                aria-selected={b === value}
                onMouseDown={(e) => {
                  e.preventDefault();
                  choose(b);
                }}
                onMouseEnter={() => setActiveIndex(idx)}
                className={`cursor-pointer px-3 py-1.5 ${
                  idx === activeIndex ? 'bg-cyan-900/60 text-cyan-100' : b === value ? 'text-cyan-300' : 'text-zinc-200'
                } hover:bg-cyan-900/60`}
              >
                {b}
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}

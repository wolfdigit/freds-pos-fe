import { useState, useEffect, useMemo } from 'react';
import { Modal } from '@/components/common/Modal';
import { Button } from '@/components/common/Button';
import { Input } from '@/components/common/Input';
import type { ModelScale, Product, CreateProductRequest } from '@/types/product';
import { useLocations } from '../hooks/useLocations';
import { BrandCombobox } from './BrandCombobox';
import {
  CREATE_PRODUCT_LOCATION_ROLES,
  formatFeaturedLocationRoles,
  resolveFeaturedLocations,
  type FeaturedLocationRole,
} from '../featuredLocations';
import { buildInventoryAdjustment, parseNonNegativeInt } from '../stockAdjustment';
import { productService } from '@/services';
import { useSessionStore } from '@/store/sessionStore';
import { useToastStore } from '@/components/feedback/toastStore';
import { BusinessError } from '@/utils/errors';
import { ApiError } from '@/services/api/httpClient';
import type { DualSearchMode } from '@/components/common/BarcodeTextSearchInput';
import {
  barcodeScannerProps,
  hasBlockedBarcodeChars,
  isBarcodeImeEvent,
  sanitizeBarcodeInput,
} from '@/utils/barcodeInput';

interface CreateProductModalProps {
  open: boolean;
  onClose: () => void;
  onSuccess: (product: Product) => void;
  initialKeyword?: string;
  /**
   * 結帳搜尋帶入時的模式。barcode 只填國際條碼（經 sanitizeBarcodeInput）；
   * text 或未指定則維持品名＋貨號啟發式。
   */
  initialMode?: DualSearchMode;
}

const SCALE_OPTIONS: ModelScale[] = ['1:18', '1:43', '1:64', '1:24', '1:12', '配件周邊'];

const CREATE_ROLE_LABELS: Record<FeaturedLocationRole, string> = {
  storeSale: '門市出貨',
  storePreorder: '門市預購保留',
  storeReturned: '門市退貨',
  systemCompany: '系統總倉',
  systemPreorder: '系統預購保留',
  systemReturned: '系統退貨',
};

export function CreateProductModal({ open, onClose, onSuccess, initialKeyword = '', initialMode }: CreateProductModalProps) {
  const showToast = useToastStore((s) => s.showToast);
  const storeName = useSessionStore((s) => s.storeName);
  const { locations, isLoading: locationsLoading } = useLocations();

  const featuredLocations = useMemo(
    () => resolveFeaturedLocations(locations, storeName, CREATE_PRODUCT_LOCATION_ROLES),
    [locations, storeName]
  );

  const [brand, setBrand] = useState('');
  const [sku, setSku] = useState('');
  const [barcode, setBarcode] = useState('');
  const [barcodeImeWarning, setBarcodeImeWarning] = useState(false);
  const [isBarcodeComposing, setIsBarcodeComposing] = useState(false);
  const [name, setName] = useState('');
  const [scale, setScale] = useState<string>('');
  const [spec, setSpec] = useState('');
  const [listPrice, setListPrice] = useState('');
  const [note, setNote] = useState('');

  // Initial stock quantities keyed by location id
  const [initialStocks, setInitialStocks] = useState<Record<string, string>>({});

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  // 每次進入彈窗時重置欄位，並帶入結帳搜尋關鍵字。模式由呼叫端指定。
  useEffect(() => {
    if (open) {
      const seed = initialKeyword.trim();
      const barcodeSeed = initialMode === 'barcode';
      const looksLikeSku = seed.length > 0 && !/\s/.test(seed);
      setBrand('');
      setSku(barcodeSeed ? '' : looksLikeSku ? seed : '');
      setBarcode(barcodeSeed ? sanitizeBarcodeInput(seed).trim() : '');
      setBarcodeImeWarning(false);
      setIsBarcodeComposing(false);
      setName(barcodeSeed ? '' : seed);
      setScale('');
      setSpec('');
      setListPrice('');
      setNote('');
      setInitialStocks({});
      setErrors({});
    }
  }, [open, initialKeyword, initialMode]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const next: Record<string, string> = {};
    const cleanBarcode = sanitizeBarcodeInput(barcode).trim();
    if (!brand.trim()) next.brand = '請填寫商品廠牌';
    if (!sku.trim()) next.sku = '請填寫商品貨號';
    if (!cleanBarcode) next.barcode = '請填寫國際條碼';
    if (!name.trim()) next.name = '請填寫商品品名';
    const price = Number(listPrice);
    if (listPrice.trim() === '' || Number.isNaN(price) || price < 0) next.listPrice = '請填寫正確的建議售價';
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    setIsSubmitting(true);
    try {
      const payload: CreateProductRequest = {
        sku: sku.trim(),
        barcode: cleanBarcode,
        brand: brand.trim(),
        name: name.trim(),
        scale: scale || undefined,
        spec: spec.trim() || undefined,
        listPrice: price,
        note: note.trim() || undefined,
      };

      const created = await productService.createProduct(payload);

      const initialDrafts: Record<string, number> = {};
      for (const entry of featuredLocations) {
        const qty = parseNonNegativeInt(initialStocks[entry.location.id] ?? '0');
        if (qty > 0) initialDrafts[entry.location.id] = qty;
      }
      const hasInitialStocks = Object.keys(initialDrafts).length > 0;

      if (hasInitialStocks) {
        try {
          const adjustment = buildInventoryAdjustment(
            { ...created, inventories: [] },
            initialDrafts,
            featuredLocations.map((entry) => entry.location)
          );
          if (!adjustment) {
            showToast('商品已建立，但初始庫存儲存失敗，請在商品詳情中調整庫存。', 'error');
          } else {
            await productService.batchAdjustStock({
              adjustments: [adjustment],
              note: '新增商品初始庫存',
            });
            showToast('新商品建檔成功，初始庫存已存檔', 'success');
          }
        } catch (stockErr) {
          console.error(stockErr);
          showToast('商品已建立，但初始庫存儲存失敗，請在商品詳情中調整庫存。', 'error');
        }
      } else {
        showToast('新商品建檔成功！', 'success');
      }
      onSuccess(created);
      onClose();
    } catch (err: any) {
      console.error(err);
      if (err instanceof BusinessError) {
        showToast(err.message, 'error');
      } else if (err instanceof ApiError && (err.responseBody as any)?.message) {
        showToast((err.responseBody as any).message, 'error');
      } else if (err instanceof ApiError) {
        showToast(err.message, 'error');
      } else {
        showToast('建立商品失敗，請檢查資料', 'error');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="新增模型商品建檔" widthClassName="max-w-2xl">
      <form onSubmit={handleSubmit} className="space-y-4 text-left">
        {/* 1. 廠牌與比例 */}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="create-product-brand" className="mb-1 block text-sm font-medium text-zinc-300">
              商品廠牌 (Brand) <span className="text-rose-400">*</span>
            </label>
            <BrandCombobox
              id="create-product-brand"
              value={brand}
              onChange={setBrand}
              placeholder="從清單選擇或輸入新廠牌"
            />
            {errors.brand && <p className="mt-1 text-xs font-medium text-rose-300">{errors.brand}</p>}
          </div>
          <div>
            <label htmlFor="create-product-scale" className="mb-1 block text-sm font-medium text-zinc-300">模型比例</label>
            <select
              id="create-product-scale"
              value={scale}
              onChange={(e) => setScale(e.target.value)}
              className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-zinc-100 focus:border-cyan-400 focus:outline-none"
            >
              <option value="">-- 無 / 未指定比例 --</option>
              {SCALE_OPTIONS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* 2. 貨號與國際條碼 */}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="create-product-sku" className="mb-1 block text-sm font-medium text-zinc-300">
              商品貨號 (SKU) <span className="text-rose-400">*</span>
            </label>
            <Input
              id="create-product-sku"
              monospace
              value={sku}
              onChange={(e) => setSku(e.target.value)}
              placeholder="例如: AA-79122"
            />
            {errors.sku && <p className="mt-1 text-xs font-medium text-rose-300">{errors.sku}</p>}
          </div>
          <div>
            <label htmlFor="create-product-barcode" className="mb-1 block text-sm font-medium text-zinc-300">
              國際條碼 (Barcode) <span className="text-rose-400">*</span>
            </label>
            <Input
              id="create-product-barcode"
              monospace
              {...barcodeScannerProps}
              value={barcode}
              onCompositionStart={() => {
                setIsBarcodeComposing(true);
                setBarcodeImeWarning(true);
              }}
              onCompositionEnd={(e) => {
                setIsBarcodeComposing(false);
                setBarcode(sanitizeBarcodeInput(e.currentTarget.value));
              }}
              onKeyDown={(e) => {
                if (isBarcodeImeEvent(e)) {
                  setBarcodeImeWarning(true);
                } else if (e.key.length === 1 && e.key.charCodeAt(0) >= 0x20 && e.key.charCodeAt(0) <= 0x7e) {
                  setBarcodeImeWarning(false);
                }
              }}
              onChange={(e) => {
                const raw = e.target.value;
                if (isBarcodeComposing) {
                  setBarcode(raw);
                  return;
                }
                setBarcodeImeWarning(hasBlockedBarcodeChars(raw));
                setBarcode(sanitizeBarcodeInput(raw));
              }}
              onBlur={() => setBarcodeImeWarning(false)}
              placeholder="掃描或手動輸入條碼"
            />
            {barcodeImeWarning && (
              <p role="status" className="mt-1 text-xs font-medium text-amber-300">
                僅接受英數與符號，中文與全形字不會寫入，請切換至英數輸入法後輸入或重新掃描
              </p>
            )}
            {errors.barcode && <p className="mt-1 text-xs font-medium text-rose-300">{errors.barcode}</p>}
          </div>
        </div>

        {/* 3. 商品品名 */}
        <div>
          <label htmlFor="create-product-name" className="mb-1 block text-sm font-medium text-zinc-300">
            商品品名 <span className="text-rose-400">*</span>
          </label>
          <Input
            id="create-product-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="例如: Nissan Skyline GT-R R34 V-Spec II"
          />
          {errors.name && <p className="mt-1 text-xs font-medium text-rose-300">{errors.name}</p>}
        </div>

        {/* 4. 定價與規格 */}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="create-product-price" className="mb-1 block text-sm font-medium text-zinc-300">
              建議售價 (MSRP / 門市定價) <span className="text-rose-400">*</span>
            </label>
            <Input
              id="create-product-price"
              monospace
              type="number"
              min={0}
              value={listPrice}
              onChange={(e) => setListPrice(e.target.value)}
              placeholder="例如 630"
            />
            {errors.listPrice && <p className="mt-1 text-xs font-medium text-rose-300">{errors.listPrice}</p>}
          </div>
          <div>
            <label htmlFor="create-product-spec" className="mb-1 block text-sm font-medium text-zinc-300">規格說明</label>
            <Input
              id="create-product-spec"
              value={spec}
              onChange={(e) => setSpec(e.target.value)}
              placeholder="例如: 吊卡版 / 盒裝版 / Chase"
            />
          </div>
        </div>

        {/* 5. 備註說明 */}
        <div>
          <label htmlFor="create-product-note" className="mb-1 block text-xs text-zinc-400">備註說明</label>
          <Input
            id="create-product-note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="例如: 現貨6、美國限定..."
          />
        </div>

        {/* 6. 初始各地點進貨庫存數量 */}
        <div>
          <label className="mb-2 block text-sm font-medium text-cyan-400">
            初始各地點進貨庫存數量 (建檔時直接存檔)
          </label>
          {featuredLocations.length > 0 ? (
            <div
              className={`grid gap-3 ${
                featuredLocations.length === 3
                  ? 'grid-cols-3'
                  : featuredLocations.length === 1
                    ? 'grid-cols-1'
                    : 'grid-cols-2'
              }`}
            >
              {featuredLocations.map((entry) => {
                const isStoreSale = entry.roles.includes('storeSale');
                const roleLabel = formatFeaturedLocationRoles(entry.roles, CREATE_ROLE_LABELS);
                const inputId = `create-product-stock-${entry.location.id}`;
                return (
                  <div key={entry.location.id} className="min-w-0 rounded-lg border border-zinc-800 bg-zinc-900 p-2.5">
                    <label
                      htmlFor={inputId}
                      className="mb-1.5 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5"
                    >
                      <span
                        className={`min-w-0 max-w-full truncate text-base font-bold ${isStoreSale ? 'text-emerald-300' : 'text-zinc-100'}`}
                        title={entry.location.name}
                      >
                        {entry.location.name}
                      </span>
                      <span
                        className={`min-w-0 max-w-full truncate text-sm ${isStoreSale ? 'text-emerald-300/90' : 'text-zinc-400'}`}
                        title={roleLabel}
                      >
                        {roleLabel}
                      </span>
                    </label>
                    <Input
                      id={inputId}
                      monospace
                      type="number"
                      min={0}
                      value={initialStocks[entry.location.id] ?? '0'}
                      onChange={(e) =>
                        setInitialStocks((prev) => ({
                          ...prev,
                          [entry.location.id]: e.target.value,
                        }))
                      }
                    />
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-zinc-500">
              {locationsLoading ? '載入庫存地點中...' : '尚無可用的庫存地點'}
            </p>
          )}
        </div>

        <div className="flex justify-end gap-3 pt-2">
          <Button type="button" variant="ghost" onClick={onClose} disabled={isSubmitting}>
            取消
          </Button>
          <Button type="submit" variant="primary" loading={isSubmitting}>
            {isSubmitting ? '建檔中...' : '確認建檔'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

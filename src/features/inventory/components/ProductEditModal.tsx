import { useState, useEffect, useRef, useCallback } from 'react';
import { Modal } from '@/components/common/Modal';
import { Button } from '@/components/common/Button';
import { Input } from '@/components/common/Input';
import { BrandCombobox } from './BrandCombobox';
import { isDelistedProduct, type ModelScale, type Product, type UpdateProductRequest } from '@/types/product';
import { productService } from '@/services';
import { useToastStore } from '@/components/feedback/toastStore';
import { BusinessError } from '@/utils/errors';
import { ApiError } from '@/services/api/httpClient';
import { hasNonHalfWidthDigits, sanitizeDigitsOnly } from '@/utils/barcodeInput';
import { ProductDelistModal, setProductListed } from './ProductListingModal';

interface ProductEditModalProps {
  product: Product | null;
  onClose: () => void;
  onSuccess: () => void;
}

const SCALE_OPTIONS: ModelScale[] = ['1:18', '1:43', '1:64', '1:24', '1:12', '配件周邊'];

export function ProductEditModal({ product, onClose, onSuccess }: ProductEditModalProps) {
  const showToast = useToastStore((s) => s.showToast);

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

  const [isSubmitting, setIsSubmitting] = useState(false);
  // null 代表跟著商品目前的狀態；下架／重新上架成功後改寫，視窗不必關掉就能看到新狀態。
  const [listingOverride, setListingOverride] = useState<boolean | null>(null);
  const [confirmingDelist, setConfirmingDelist] = useState(false);
  const [isRelisting, setIsRelisting] = useState(false);
  const relistLock = useRef(false);
  // 確認下架的視窗也聽 Esc。這段為 true 時，編輯視窗自己的關閉要讓給確認視窗。
  const delistGuard = useRef(false);

  const requestClose = useCallback(() => {
    if (delistGuard.current) return;
    onClose();
  }, [onClose]);

  useEffect(() => {
    if (product) {
      setBrand(product.brand || '');
      setSku(product.sku || '');
      setBarcode(sanitizeDigitsOnly(product.barcode || ''));
      setBarcodeImeWarning(false);
      setIsBarcodeComposing(false);
      setName(product.name || '');
      setScale(product.scale || '');
      setSpec(product.spec || '');
      setListPrice(String(product.listPrice ?? ''));
      setNote(product.note || '');
    }
  }, [product]);

  useEffect(() => {
    setListingOverride(null);
    setConfirmingDelist(false);
    delistGuard.current = false;
  }, [product?.id, product?.status, product?.deleted]);

  const listed = listingOverride ?? (product ? !isDelistedProduct(product) : true);

  const handleRelist = async () => {
    if (!product || relistLock.current) return;
    relistLock.current = true;
    setIsRelisting(true);
    try {
      if (await setProductListed(product, true, showToast)) {
        setListingOverride(true);
        onSuccess();
      }
    } finally {
      relistLock.current = false;
      setIsRelisting(false);
    }
  };

  const handleListingClick = () => {
    if (listed) {
      delistGuard.current = true;
      setConfirmingDelist(true);
      return;
    }
    void handleRelist();
  };

  const closeDelistConfirm = () => {
    setConfirmingDelist(false);
    // 同一個 Esc 還會輪到編輯視窗的監聽；等這輪結束再放開，避免兩個視窗一起關。
    queueMicrotask(() => {
      delistGuard.current = false;
    });
  };

  if (!product) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sku.trim() || !name.trim() || !brand.trim()) {
      showToast('請填寫廠牌、貨號與商品品名', 'error');
      return;
    }

    const cleanBarcode = sanitizeDigitsOnly(barcode);
    if (!cleanBarcode) {
      showToast('請填寫純數字的國際條碼 (Barcode)', 'error');
      return;
    }

    const price = Number(listPrice);
    if (isNaN(price) || price < 0) {
      showToast('請輸入正確的門市定價', 'error');
      return;
    }

    setIsSubmitting(true);
    try {
      const updates: UpdateProductRequest = {
        sku: sku.trim(),
        barcode: cleanBarcode,
        brand: brand.trim(),
        name: name.trim(),
        scale: scale || undefined,
        spec: spec.trim() || undefined,
        listPrice: price,
        note: note.trim() || undefined,
      };

      await productService.updateProduct(product.id, updates);

      showToast('商品資訊已成功更新！', 'success');
      onSuccess();
      onClose();
    } catch (err) {
      if (err instanceof BusinessError) {
        showToast(err.message, 'error');
      } else if (err instanceof ApiError && (err.responseBody as any)?.message) {
        showToast((err.responseBody as any).message, 'error');
      } else {
        showToast('編輯儲存失敗，請重試', 'error');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const busy = isSubmitting || isRelisting;

  return (
    <>
    <Modal
      open={!!product}
      onClose={requestClose}
      title={`編輯商品資訊：${product.sku}`}
      footer={
        <div className="flex items-center justify-between gap-3">
          <Button
            type="button"
            variant={listed ? 'danger' : 'secondary'}
            onClick={handleListingClick}
            disabled={busy}
            loading={isRelisting}
            className={
              listed
                ? 'font-semibold'
                : 'font-semibold text-emerald-300 border-emerald-700/60 hover:bg-emerald-950/40'
            }
          >
            {listed ? '下架' : '重新上架'}
          </Button>
          <div className="flex gap-3">
            <Button type="button" variant="ghost" onClick={requestClose} disabled={busy}>
              取消
            </Button>
            <Button type="submit" form="edit-product-form" variant="primary" loading={isSubmitting} disabled={isRelisting}>
              {isSubmitting ? '儲存中...' : '確認更新'}
            </Button>
          </div>
        </div>
      }
    >
      <form id="edit-product-form" onSubmit={handleSubmit} className="space-y-4 text-base">
        {/* 廠牌與比例 */}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="edit-product-brand" className="mb-1 block text-sm font-medium text-zinc-300">
              廠牌 / 品牌 <span className="text-rose-400">*</span>
            </label>
            <BrandCombobox
              id="edit-product-brand"
              value={brand}
              onChange={setBrand}
              placeholder="從清單選擇或輸入新廠牌"
            />
          </div>
          <div>
            <label htmlFor="edit-product-scale" className="mb-1 block text-sm font-medium text-zinc-300">模型比例</label>
            <select
              id="edit-product-scale"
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

        {/* 貨號與條碼 */}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="edit-product-sku" className="mb-1 block text-sm font-medium text-zinc-300">
              貨號 (SKU) <span className="text-rose-400">*</span>
            </label>
            <Input
              id="edit-product-sku"
              monospace
              value={sku}
              onChange={(e) => setSku(e.target.value)}
              placeholder="例如: AA-79121"
              required
            />
          </div>
          <div>
            <label htmlFor="edit-product-barcode" className="mb-1 block text-sm font-medium text-zinc-300">
              國際條碼 (Barcode) <span className="text-rose-400">*</span>
            </label>
            <Input
              id="edit-product-barcode"
              monospace
              inputMode="numeric"
              pattern="[0-9]*"
              value={barcode}
              onCompositionStart={() => {
                setIsBarcodeComposing(true);
                setBarcodeImeWarning(true);
              }}
              onCompositionEnd={(e) => {
                setIsBarcodeComposing(false);
                setBarcode(sanitizeDigitsOnly(e.currentTarget.value));
              }}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || e.key === 'Process' || e.keyCode === 229) {
                  setBarcodeImeWarning(true);
                } else if (/^[0-9]$/.test(e.key)) {
                  setBarcodeImeWarning(false);
                }
              }}
              onChange={(e) => {
                const raw = e.target.value;
                if (isBarcodeComposing) {
                  setBarcode(raw);
                  return;
                }
                if (hasNonHalfWidthDigits(raw)) {
                  setBarcodeImeWarning(true);
                } else if (raw.length > barcode.length) {
                  setBarcodeImeWarning(false);
                }
                setBarcode(sanitizeDigitsOnly(raw));
              }}
              onBlur={() => setBarcodeImeWarning(false)}
              placeholder="掃描或手動輸入數字條碼"
              required
            />
            {barcodeImeWarning && (
              <p role="status" className="mt-1 text-xs font-medium text-amber-300">
                僅允許輸入數字，請切換至英數輸入法後輸入或重新掃描
              </p>
            )}
          </div>
        </div>

        {/* 商品品名 */}
        <div>
          <label htmlFor="edit-product-name" className="mb-1 block text-sm font-medium text-zinc-300">
            商品品名 <span className="text-rose-400">*</span>
          </label>
          <Input
            id="edit-product-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="商品品名"
            required
          />
        </div>

        {/* 定價與規格 */}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="edit-product-price" className="mb-1 block text-sm font-medium text-zinc-300">
              建議售價 (MSRP / 門市定價) <span className="text-rose-400">*</span>
            </label>
            <Input
              id="edit-product-price"
              monospace
              type="number"
              min={0}
              value={listPrice}
              onChange={(e) => setListPrice(e.target.value)}
              placeholder="例如 630"
              required
            />
          </div>
          <div>
            <label htmlFor="edit-product-spec" className="mb-1 block text-sm font-medium text-zinc-300">規格說明</label>
            <Input
              id="edit-product-spec"
              value={spec}
              onChange={(e) => setSpec(e.target.value)}
              placeholder="例如: 灣岸藍 / 合金全開 / 吊卡版"
            />
          </div>
        </div>
        <div>
          <label htmlFor="edit-product-note" className="mb-1 block text-xs text-zinc-400">備註說明 (Note)</label>
          <Input
            id="edit-product-note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="例如: 現貨6、美國限定..."
          />
        </div>

      </form>
    </Modal>
    <ProductDelistModal
      product={confirmingDelist ? product : null}
      zIndexClassName="z-[60]"
      onClose={closeDelistConfirm}
      onSuccess={() => {
        setListingOverride(false);
        onSuccess();
      }}
    />
    </>
  );
}

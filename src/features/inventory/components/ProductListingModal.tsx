import { useRef, useState } from 'react';
import { Modal } from '@/components/common/Modal';
import { Button } from '@/components/common/Button';
import type { Product } from '@/types/product';
import { productService } from '@/services';
import { useToastStore } from '@/components/feedback/toastStore';
import { BusinessError } from '@/utils/errors';
import { ApiError } from '@/services/api/httpClient';

/** 下架或重新上架一個商品：送出後端更新，成功與失敗都跳 Toast。成功回 true。 */
export async function setProductListed(
  product: Pick<Product, 'id' | 'sku'>,
  listed: boolean,
  showToast: (message: string, type: 'success' | 'error') => void
): Promise<boolean> {
  try {
    await productService.updateProduct(product.id, { status: listed ? 'active' : 'deleted' });
    showToast(listed ? `已重新上架 ${product.sku}` : `已下架 ${product.sku}`, 'success');
    return true;
  } catch (err) {
    if (err instanceof BusinessError) {
      showToast(err.message, 'error');
    } else if (err instanceof ApiError && (err.responseBody as { message?: string } | undefined)?.message) {
      showToast((err.responseBody as { message: string }).message, 'error');
    } else {
      showToast(listed ? '重新上架失敗，請重試' : '下架失敗，請重試', 'error');
    }
    return false;
  }
}

interface ProductDelistModalProps {
  product: Product | null;
  onClose: () => void;
  onSuccess: () => void;
  /** 疊在編輯商品視窗上時要高過它。 */
  zIndexClassName?: string;
}

/** 下架前的確認視窗。 */
export function ProductDelistModal({ product, onClose, onSuccess, zIndexClassName }: ProductDelistModalProps) {
  const showToast = useToastStore((s) => s.showToast);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const inFlight = useRef(false);

  if (!product) return null;

  const handleConfirm = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setIsSubmitting(true);
    try {
      if (await setProductListed(product, false, showToast)) {
        onSuccess();
        onClose();
      }
    } finally {
      inFlight.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <Modal open onClose={onClose} title="下架商品" zIndexClassName={zIndexClassName}>
      <div className="space-y-4 text-base text-zinc-200">
        <p>
          確定要下架 <span className="font-mono font-bold text-cyan-300">{product.sku}</span> {product.name}？
        </p>
        <div className="flex justify-end gap-3">
          <Button type="button" variant="ghost" onClick={onClose} disabled={isSubmitting}>
            取消
          </Button>
          <Button type="button" variant="danger" onClick={() => void handleConfirm()} loading={isSubmitting}>
            確認下架
          </Button>
        </div>
      </div>
    </Modal>
  );
}

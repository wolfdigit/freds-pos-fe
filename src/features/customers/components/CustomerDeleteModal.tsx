import { useRef, useState } from 'react';
import { Modal } from '@/components/common/Modal';
import { Button } from '@/components/common/Button';
import type { Customer } from '@/types/customer';
import { customerService } from '@/services';
import { useToastStore } from '@/components/feedback/toastStore';
import { BusinessError } from '@/utils/errors';
import { ApiError } from '@/services/api/httpClient';

interface CustomerDeleteModalProps {
  customer: Customer | null;
  onClose: () => void;
  onSuccess: () => void;
  /** 疊在編輯會員視窗上時要高過它。 */
  zIndexClassName?: string;
}

/** 刪除會員前的確認視窗。 */
export function CustomerDeleteModal({ customer, onClose, onSuccess, zIndexClassName }: CustomerDeleteModalProps) {
  const showToast = useToastStore((s) => s.showToast);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const inFlight = useRef(false);

  if (!customer) return null;

  const handleConfirm = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setIsSubmitting(true);
    try {
      await customerService.deleteCustomer(customer.id);
      showToast(`已刪除會員 ${customer.name}`, 'success');
      onSuccess();
      onClose();
    } catch (err) {
      if (err instanceof BusinessError) {
        showToast(err.message, 'error');
      } else if (err instanceof ApiError && (err.responseBody as { message?: string } | undefined)?.message) {
        showToast((err.responseBody as { message: string }).message, 'error');
      } else {
        showToast('刪除會員失敗，請重試', 'error');
      }
    } finally {
      inFlight.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <Modal open onClose={onClose} title="刪除會員" zIndexClassName={zIndexClassName}>
      <div className="space-y-4 text-base text-zinc-200">
        <p>
          確定要刪除會員 <span className="font-bold text-cyan-300">{customer.name}</span>？
        </p>
        <div className="flex justify-end gap-3">
          <Button type="button" variant="ghost" onClick={onClose} disabled={isSubmitting}>
            取消
          </Button>
          <Button type="button" variant="danger" onClick={() => void handleConfirm()} loading={isSubmitting}>
            確認刪除
          </Button>
        </div>
      </div>
    </Modal>
  );
}

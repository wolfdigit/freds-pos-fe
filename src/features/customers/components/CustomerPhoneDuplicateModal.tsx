import { Modal } from '@/components/common/Modal';
import { Button } from '@/components/common/Button';
import type { ExistingCustomerBrief } from '@/utils/errors';

interface CustomerPhoneDuplicateModalProps {
  open: boolean;
  exactMatch: boolean;
  existingCustomers: ExistingCustomerBrief[];
  isEdit: boolean;
  onBack: () => void;
  onCancel: () => void;
  onConfirmDuplicate: () => void;
  submitting?: boolean;
}

export function CustomerPhoneDuplicateModal({
  open,
  exactMatch,
  existingCustomers,
  isEdit,
  onBack,
  onCancel,
  onConfirmDuplicate,
  submitting = false,
}: CustomerPhoneDuplicateModalProps) {
  if (!open) return null;

  const title = exactMatch ? '電話無法重複' : '電話號碼重複確認';
  const intro = exactMatch
    ? '此電話與既有會員的電話格式完全相同，無法重複建立，請改用既有會員或修改電話格式'
    : '下列會員已登錄相同電話號碼（格式不同）。若仍要繼續，請確認後再送出。';

  return (
    <Modal
      open
      onClose={exactMatch ? onBack : onCancel}
      title={title}
      zIndexClassName="z-[60]"
      footer={
        exactMatch ? (
          <Button type="button" variant="primary" onClick={onBack} disabled={submitting}>
            返回修改
          </Button>
        ) : (
          <div className="flex w-full justify-end gap-3">
            <Button type="button" variant="secondary" onClick={onCancel} disabled={submitting}>
              取消
            </Button>
            <Button type="button" variant="danger" onClick={onConfirmDuplicate} loading={submitting}>
              {isEdit ? '仍要更新' : '仍要建立'}
            </Button>
          </div>
        )
      }
    >
      <p className="text-sm text-zinc-300">{intro}</p>
      {existingCustomers.length > 0 ? (
        <ul className="mt-3 max-h-48 space-y-2 overflow-y-auto rounded-lg border border-zinc-700 bg-zinc-900/60 p-3 text-sm">
          {existingCustomers.map((c) => (
            <li key={c.id} className="flex flex-col gap-0.5 border-b border-zinc-800 pb-2 last:border-0 last:pb-0">
              <span className="font-medium text-zinc-100">{c.name}</span>
              <span className="font-mono text-xs text-zinc-400">{c.phone}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </Modal>
  );
}
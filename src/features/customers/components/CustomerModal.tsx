import { useCallback, useEffect, useRef, useState } from 'react';
import { Modal } from '@/components/common/Modal';
import { Input } from '@/components/common/Input';
import { Button } from '@/components/common/Button';
import { customerService } from '@/services';
import { useToastStore } from '@/components/feedback/toastStore';
import type { Customer, CreateCustomerRequest, UpdateCustomerRequest, VipTier } from '@/types/customer';
import { validateCustomerPhone } from '@/utils/customerPhone';
import {
  BusinessError,
  extractCustomerPhoneDuplicate,
  type CustomerPhoneDuplicatePayload,
} from '@/utils/errors';
import { ApiError } from '@/services/api/httpClient';
import { cn } from '@/utils/cn';
import { CustomerDeleteModal } from './CustomerDeleteModal';
import { CustomerPhoneDuplicateModal } from './CustomerPhoneDuplicateModal';

interface CustomerModalProps {
  open: boolean;
  onClose: () => void;
  customer?: Customer | null;
  onSaved: (customer: Customer) => void;
  /** 刪除成功後通知上層重新整理清單。新增會員時不會用到。 */
  onDeleted?: () => void;
}

const EXACT_DUPLICATE_PHONE_HINT =
  '此電話與既有會員的電話格式完全相同，無法重複建立，請改用既有會員或修改電話格式';

export function CustomerModal({ open, onClose, customer, onSaved, onDeleted }: CustomerModalProps) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [vipTier, setVipTier] = useState<VipTier>('normal');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [errors, setErrors] = useState<{ name?: string; phone?: string }>({});
  const [phoneDuplicate, setPhoneDuplicate] = useState<CustomerPhoneDuplicatePayload | null>(null);
  const showToast = useToastStore((s) => s.showToast);
  // 確認刪除的視窗也聽 Esc。這段為 true 時，編輯視窗自己的關閉要讓給確認視窗。
  const deleteGuard = useRef(false);

  const isEdit = !!customer;

  const requestClose = useCallback(() => {
    if (deleteGuard.current || submitting || phoneDuplicate) return;
    onClose();
  }, [onClose, submitting, phoneDuplicate]);

  useEffect(() => {
    setConfirmingDelete(false);
    deleteGuard.current = false;
    setPhoneDuplicate(null);
    if (open) {
      if (customer) {
        setName(customer.name);
        setPhone(customer.phone);
        setEmail(customer.email ?? '');
        setVipTier(customer.vipTier);
        setNote(customer.note ?? '');
      } else {
        setName('');
        setPhone('');
        setEmail('');
        setVipTier('normal');
        setNote('');
      }
      setErrors({});
    }
  }, [open, customer]);

  const openDeleteConfirm = () => {
    if (submitting) return;
    deleteGuard.current = true;
    setConfirmingDelete(true);
  };

  const closeDeleteConfirm = () => {
    setConfirmingDelete(false);
    // 同一個 Esc 還會輪到編輯視窗的監聽；等這輪結束再放開，避免兩個視窗一起關。
    queueMicrotask(() => {
      deleteGuard.current = false;
    });
  };

  const buildPayload = (confirmDuplicatePhone?: boolean): CreateCustomerRequest | UpdateCustomerRequest => {
    const emailValue = email.trim() ? email.trim() : isEdit ? null : undefined;
    const base = {
      name: name.trim(),
      phone: phone.trim(),
      email: emailValue,
      vipTier,
      note: note.trim() || undefined,
      ...(confirmDuplicatePhone ? { confirmDuplicatePhone: true } : {}),
    };
    return base;
  };

  const applyPhoneDuplicateUi = (detail: CustomerPhoneDuplicatePayload) => {
    setPhoneDuplicate(detail);
    if (detail.exactMatch) {
      setErrors((prev) => ({ ...prev, phone: EXACT_DUPLICATE_PHONE_HINT }));
    }
  };

  const persistCustomer = async (confirmDuplicatePhone?: boolean) => {
    const payload = buildPayload(confirmDuplicatePhone);
    if (isEdit && customer) {
      const updated = await customerService.updateCustomer(customer.id, payload);
      if (updated) {
        showToast(`已成功更新會員「${updated.name}」資料`, 'success');
        onSaved(updated);
        onClose();
      }
    } else {
      const created = await customerService.createCustomer(payload as CreateCustomerRequest);
      showToast(`已成功建立新會員「${created.name}」`, 'success');
      onSaved(created);
      onClose();
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (deleteGuard.current || submitting) return;

    const next: { name?: string; phone?: string } = {};
    if (!name.trim()) next.name = '請填寫客戶姓名';
    const phoneError = validateCustomerPhone(phone);
    if (phoneError) next.phone = phoneError;
    setErrors(next);
    setPhoneDuplicate(null);
    if (next.name || next.phone) return;

    setSubmitting(true);
    try {
      await persistCustomer();
    } catch (err: unknown) {
      console.error(err);
      const duplicate = extractCustomerPhoneDuplicate(err);
      if (duplicate) {
        applyPhoneDuplicateUi(duplicate);
        return;
      }
      if (err instanceof BusinessError && err.code === 'CUSTOMER_PHONE_INVALID') {
        setErrors((prev) => ({ ...prev, phone: err.message }));
      } else if (err instanceof ApiError && err.code === 'CUSTOMER_PHONE_INVALID') {
        const bodyMsg = (err.responseBody as { message?: string } | undefined)?.message;
        setErrors((prev) => ({ ...prev, phone: bodyMsg?.trim() || err.message }));
      } else if (
        (err && typeof err === 'object' && (err as { code?: string }).code === 'CUSTOMER_EMAIL_DUPLICATE') ||
        (err instanceof Error &&
          (err.message.includes('CUSTOMER_EMAIL_DUPLICATE') || err.message.includes('電子信箱已存在')))
      ) {
        showToast('電子信箱已存在', 'error');
      } else if (
        (err && typeof err === 'object' && (err as { code?: string }).code === 'CUSTOMER_NOT_FOUND') ||
        (err instanceof Error && err.message.includes('CUSTOMER_NOT_FOUND'))
      ) {
        showToast('找不到該會員資料', 'error');
      } else {
        showToast('儲存會員資料時發生錯誤', 'error');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDuplicatePhone = async () => {
    if (submitting) return;
    setPhoneDuplicate(null);
    setSubmitting(true);
    try {
      await persistCustomer(true);
    } catch (err: unknown) {
      console.error(err);
      const duplicate = extractCustomerPhoneDuplicate(err);
      if (duplicate) {
        applyPhoneDuplicateUi(duplicate);
        return;
      }
      showToast('儲存會員資料時發生錯誤', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const clearPhoneDuplicate = () => {
    setPhoneDuplicate(null);
    setErrors((prev) => {
      if (prev.phone === EXACT_DUPLICATE_PHONE_HINT) return { ...prev, phone: undefined };
      return prev;
    });
  };

  const duplicateModalOpen = phoneDuplicate !== null && !phoneDuplicate.exactMatch;
  const exactDuplicateOpen = phoneDuplicate?.exactMatch === true;

  return (
    <>
      <Modal
        open={open}
        onClose={requestClose}
        title={isEdit ? '編輯客戶會員資料' : '新增客戶會員'}
        footer={
          <div className="flex items-center gap-3">
            {isEdit ? (
              <Button
                type="button"
                variant="danger"
                onClick={openDeleteConfirm}
                disabled={submitting}
                className="font-semibold"
              >
                刪除會員
              </Button>
            ) : null}
            <div className="ml-auto flex gap-3">
              <Button type="button" variant="secondary" onClick={requestClose} disabled={submitting}>
                取消
              </Button>
              <Button type="submit" form="edit-customer-form" variant="primary" loading={submitting}>
                {submitting ? '儲存中...' : isEdit ? '更新資料' : '建立會員'}
              </Button>
            </div>
          </div>
        }
      >
        <form id="edit-customer-form" onSubmit={handleSubmit} className="space-y-4 text-sm text-zinc-200">
          <div>
            <label htmlFor="customer-name" className="mb-1 block text-xs font-medium text-zinc-400">
              客戶姓名 / 店家名稱 <span className="text-rose-400">*</span>
            </label>
            <Input
              id="customer-name"
              placeholder="例如：陳冠宇 或 Max Gear 或 創Q本館"
              value={name}
              onChange={(e) => setName(e.target.value)}
              disabled={submitting}
            />
            {errors.name && <p className="mt-1 text-xs font-medium text-rose-300">{errors.name}</p>}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="customer-phone" className="mb-1 block text-xs font-medium text-zinc-400">
                手機號碼 / 聯絡電話 <span className="text-rose-400">*</span>
              </label>
              <Input
                id="customer-phone"
                monospace
                placeholder="0912345678"
                value={phone}
                onChange={(e) => {
                  setPhone(e.target.value);
                  if (phoneDuplicate) clearPhoneDuplicate();
                  if (errors.phone) setErrors((prev) => ({ ...prev, phone: undefined }));
                }}
                disabled={submitting}
                className={cn(errors.phone && 'border-rose-500 focus:border-rose-500 focus:ring-rose-500/40')}
              />
              {errors.phone && <p className="mt-1 text-xs font-medium text-rose-300">{errors.phone}</p>}
            </div>
            <div>
              <label htmlFor="customer-email" className="mb-1 block text-xs font-medium text-zinc-400">
                電子信箱
              </label>
              <Input
                id="customer-email"
                type="email"
                placeholder="user@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={submitting}
              />
            </div>
          </div>

          <div>
            <label htmlFor="customer-tier" className="mb-1 block text-xs font-medium text-zinc-400">
              會員等級
            </label>
            <select
              id="customer-tier"
              value={vipTier}
              onChange={(e) => setVipTier(e.target.value as VipTier)}
              disabled={submitting}
              className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-zinc-100 focus:border-cyan-400 focus:outline-none disabled:opacity-50"
            >
              <option value="normal">普通</option>
              <option value="watch">待觀察</option>
              <option value="blocked">封鎖</option>
            </select>
          </div>

          <div>
            <label htmlFor="customer-note" className="mb-1 block text-xs font-medium text-zinc-400">
              偏好與備註事項
            </label>
            <textarea
              id="customer-note"
              rows={3}
              placeholder="例如：主力收藏 1:18 日系 JDM、開統編 83521409..."
              value={note}
              onChange={(e) => setNote(e.target.value)}
              disabled={submitting}
              className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-zinc-100 placeholder:text-zinc-500 focus:border-cyan-400 focus:outline-none disabled:opacity-50"
            />
          </div>
        </form>
      </Modal>
      <CustomerPhoneDuplicateModal
        open={duplicateModalOpen}
        exactMatch={false}
        existingCustomers={phoneDuplicate?.existingCustomers ?? []}
        isEdit={isEdit}
        onCancel={clearPhoneDuplicate}
        onBack={clearPhoneDuplicate}
        onConfirmDuplicate={handleConfirmDuplicatePhone}
        submitting={submitting}
      />
      <CustomerPhoneDuplicateModal
        open={exactDuplicateOpen}
        exactMatch
        existingCustomers={phoneDuplicate?.existingCustomers ?? []}
        isEdit={isEdit}
        onCancel={clearPhoneDuplicate}
        onBack={clearPhoneDuplicate}
        onConfirmDuplicate={() => undefined}
        submitting={submitting}
      />
      {isEdit ? (
        <CustomerDeleteModal
          customer={confirmingDelete && customer ? customer : null}
          zIndexClassName="z-[60]"
          onClose={closeDeleteConfirm}
          onSuccess={() => {
            onDeleted?.();
            onClose();
          }}
        />
      ) : null}
    </>
  );
}
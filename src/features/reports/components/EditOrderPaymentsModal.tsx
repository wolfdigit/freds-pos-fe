import { useEffect, useState } from 'react';
import { Modal } from '@/components/common/Modal';
import { Button } from '@/components/common/Button';
import { checkoutService } from '@/services';
import type { CheckoutOrder, PaymentMethodType } from '@/types/checkout';
import { PAYMENT_METHOD_LABELS, paymentMethodLabel } from '@/types/report';
import { formatCurrency } from '@/utils/currency';
import { errorMessage } from '@/auth/businessError';

interface EditOrderPaymentsModalProps {
  open: boolean;
  order: CheckoutOrder | null;
  onClose: () => void;
  /** 儲存成功（或沒有變動）後回傳最新的單。 */
  onSaved: (order: CheckoutOrder) => void;
}

const METHOD_TYPES = Object.keys(PAYMENT_METHOD_LABELS) as PaymentMethodType[];

function isKnownType(type: string): type is PaymentMethodType {
  return type in PAYMENT_METHOD_LABELS;
}

/** 事後更改付款方式：每筆付款只能換方式，金額與筆數不變。原因選填。 */
export function EditOrderPaymentsModal({ open, order, onClose, onSaved }: EditOrderPaymentsModalProps) {
  const [types, setTypes] = useState<PaymentMethodType[]>([]);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !order) return;
    setTypes(order.payments.map((p) => (isKnownType(p.type) ? p.type : 'cash')));
    setReason('');
    setError(null);
    setSaving(false);
  }, [open, order]);

  if (!order) return null;

  const changed = order.payments.some((p, i) => types[i] !== undefined && types[i] !== p.type);

  const handleSave = async () => {
    if (!changed) {
      onClose();
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const trimmed = reason.trim();
      const updated = await checkoutService.updateOrderPayments(order.id, {
        payments: types.map((type) => ({ type })),
        ...(trimmed ? { reason: trimmed } : {}),
      });
      onSaved(updated);
    } catch (err) {
      setError(errorMessage(err, '更改付款方式失敗'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={saving ? () => undefined : onClose}
      title="更改付款方式"
      widthClassName="max-w-lg"
      zIndexClassName="z-[60]"
    >
      <div className="space-y-4 text-sm" data-testid="edit-payments-modal">
        <p className="font-mono text-xs text-zinc-400">
          {order.orderNumber} · 實收 {formatCurrency(order.totalAmount)}
        </p>

        <div className="space-y-2">
          {order.payments.map((payment, index) => (
            <div
              key={index}
              className="flex items-center gap-3 rounded-lg border border-zinc-800 bg-zinc-950/60 px-3 py-2"
            >
              <span className="w-28 shrink-0 text-zinc-400">
                {paymentMethodLabel(payment.type, payment.name)}
              </span>
              <span className="w-24 shrink-0 text-right font-mono font-bold text-zinc-100">
                {formatCurrency(payment.amount)}
              </span>
              <span className="text-zinc-500">→</span>
              <select
                aria-label={`第 ${index + 1} 筆付款方式`}
                value={types[index] ?? 'cash'}
                disabled={saving}
                onChange={(e) => {
                  const next = types.slice();
                  next[index] = e.target.value as PaymentMethodType;
                  setTypes(next);
                }}
                className="flex-1 rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1.5 text-zinc-100 focus:border-cyan-500 focus:outline-none"
              >
                {METHOD_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {PAYMENT_METHOD_LABELS[type]}
                  </option>
                ))}
              </select>
            </div>
          ))}
        </div>

        <label className="block space-y-1">
          <span className="text-xs text-zinc-400">原因（選填）</span>
          <input
            type="text"
            value={reason}
            maxLength={500}
            disabled={saving}
            onChange={(e) => setReason(e.target.value)}
            className="w-full rounded-md border border-zinc-700 bg-zinc-900 px-3 py-2 text-zinc-100 focus:border-cyan-500 focus:outline-none"
          />
        </label>

        {error && (
          <p role="alert" className="rounded-md border border-rose-800 bg-rose-950/40 px-3 py-2 text-rose-300">
            {error}
          </p>
        )}

        <div className="flex justify-end gap-3 border-t border-zinc-800 pt-3">
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            取消
          </Button>
          <Button variant="primary" onClick={handleSave} loading={saving} disabled={!changed}>
            儲存
          </Button>
        </div>
      </div>
    </Modal>
  );
}

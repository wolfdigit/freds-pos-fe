import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Customer } from '@/types/customer';
import { customerService } from '@/services';
import { useToastStore } from '@/components/feedback/toastStore';
import { BusinessError } from '@/utils/errors';
import { CustomerDeleteModal } from './CustomerDeleteModal';

function makeCustomer(overrides: Partial<Customer> = {}): Customer {
  return {
    id: 'cust-qa-1',
    name: 'QA-測試會員',
    phone: '0911000099',
    email: null,
    vipTier: 'normal',
    vipTierName: '普通',
    totalSpent: 0,
    createdAt: '2026-03-05T11:20:00.000Z',
    updatedAt: '2026-03-05T11:20:00.000Z',
    ...overrides,
  };
}

describe('CustomerDeleteModal', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    useToastStore.setState({ toasts: [] });
  });

  it('確認後刪除會員，成功時關閉並通知上層', async () => {
    const user = userEvent.setup();
    const deleteSpy = vi.spyOn(customerService, 'deleteCustomer').mockResolvedValue();
    const onClose = vi.fn();
    const onSuccess = vi.fn();

    render(<CustomerDeleteModal customer={makeCustomer()} onClose={onClose} onSuccess={onSuccess} />);

    expect(screen.getByRole('dialog', { name: '刪除會員' })).toBeInTheDocument();
    expect(screen.getByText(/確定要刪除會員/)).toHaveTextContent('確定要刪除會員 QA-測試會員？');

    await user.click(screen.getByRole('button', { name: '確認刪除' }));

    await waitFor(() => expect(deleteSpy).toHaveBeenCalledWith('cust-qa-1'));
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(useToastStore.getState().toasts.some((t) => t.message === '已刪除會員 QA-測試會員' && t.variant === 'success')).toBe(
      true
    );
  });

  it('取消時不呼叫刪除', async () => {
    const user = userEvent.setup();
    const deleteSpy = vi.spyOn(customerService, 'deleteCustomer').mockResolvedValue();
    const onClose = vi.fn();
    const onSuccess = vi.fn();

    render(<CustomerDeleteModal customer={makeCustomer()} onClose={onClose} onSuccess={onSuccess} />);
    await user.click(screen.getByRole('button', { name: '取消' }));

    expect(deleteSpy).not.toHaveBeenCalled();
    expect(onSuccess).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('後端錯誤時顯示錯誤訊息且不關閉', async () => {
    const user = userEvent.setup();
    vi.spyOn(customerService, 'deleteCustomer').mockRejectedValue(new BusinessError('CUSTOMER_NOT_FOUND', '找不到指定的會員'));
    const onClose = vi.fn();
    const onSuccess = vi.fn();

    render(<CustomerDeleteModal customer={makeCustomer()} onClose={onClose} onSuccess={onSuccess} />);
    await user.click(screen.getByRole('button', { name: '確認刪除' }));

    await waitFor(() =>
      expect(useToastStore.getState().toasts.some((t) => t.message === '找不到指定的會員' && t.variant === 'error')).toBe(true)
    );
    expect(onSuccess).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });
});

import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Customer } from '@/types/customer';
import { customerService } from '@/services';
import { useToastStore } from '@/components/feedback/toastStore';
import { BusinessError } from '@/utils/errors';
import { CustomerModal } from './CustomerModal';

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

describe('CustomerModal - 刪除會員', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    useToastStore.setState({ toasts: [] });
  });

  it('只有編輯既有會員時，在頁尾左下角顯示紅色刪除按鈕', () => {
    const { rerender } = render(
      <CustomerModal open customer={makeCustomer()} onClose={vi.fn()} onSaved={vi.fn()} onDeleted={vi.fn()} />
    );

    const edit = screen.getByRole('dialog', { name: '編輯客戶會員資料' });
    const deleteButton = within(edit).getByRole('button', { name: '刪除會員' });
    expect(deleteButton).toHaveClass('bg-rose-600');
    expect(within(edit).getByRole('button', { name: '取消' })).toBeInTheDocument();
    expect(within(edit).getByRole('button', { name: '更新資料' })).toBeInTheDocument();

    rerender(<CustomerModal open customer={null} onClose={vi.fn()} onSaved={vi.fn()} onDeleted={vi.fn()} />);

    const create = screen.getByRole('dialog', { name: '新增客戶會員' });
    expect(within(create).queryByRole('button', { name: '刪除會員' })).not.toBeInTheDocument();
    expect(within(create).getByRole('button', { name: '建立會員' })).toBeInTheDocument();
  });

  it('確認後立刻刪除，不跟著表單儲存，並關閉編輯視窗', async () => {
    const user = userEvent.setup();
    const deleteSpy = vi.spyOn(customerService, 'deleteCustomer').mockResolvedValue();
    const updateSpy = vi.spyOn(customerService, 'updateCustomer');
    const onClose = vi.fn();
    const onSaved = vi.fn();
    const onDeleted = vi.fn();

    render(
      <CustomerModal
        open
        customer={makeCustomer()}
        onClose={onClose}
        onSaved={onSaved}
        onDeleted={onDeleted}
      />
    );

    const edit = screen.getByRole('dialog', { name: '編輯客戶會員資料' });
    await user.click(within(edit).getByRole('button', { name: '刪除會員' }));
    expect(deleteSpy).not.toHaveBeenCalled();

    const confirm = await screen.findByRole('dialog', { name: '刪除會員' });
    expect(within(confirm).getByText(/確定要刪除會員/)).toHaveTextContent('確定要刪除會員 QA-測試會員？');

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: '刪除會員' })).not.toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: '編輯客戶會員資料' })).toBeInTheDocument();
    expect(deleteSpy).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();

    await user.click(within(screen.getByRole('dialog', { name: '編輯客戶會員資料' })).getByRole('button', { name: '刪除會員' }));
    await user.click(within(await screen.findByRole('dialog', { name: '刪除會員' })).getByRole('button', { name: '取消' }));
    expect(deleteSpy).not.toHaveBeenCalled();
    expect(onDeleted).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: '編輯客戶會員資料' })).toBeInTheDocument();

    await user.click(within(screen.getByRole('dialog', { name: '編輯客戶會員資料' })).getByRole('button', { name: '刪除會員' }));
    await user.click(within(await screen.findByRole('dialog', { name: '刪除會員' })).getByRole('button', { name: '確認刪除' }));

    await waitFor(() => expect(deleteSpy).toHaveBeenCalledWith('cust-qa-1'));
    expect(updateSpy).not.toHaveBeenCalled();
    expect(onSaved).not.toHaveBeenCalled();
    expect(onDeleted).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog', { name: '刪除會員' })).not.toBeInTheDocument();
  });

  it('刪除失敗時編輯視窗與確認視窗都留著', async () => {
    const user = userEvent.setup();
    vi.spyOn(customerService, 'deleteCustomer').mockRejectedValue(new BusinessError('CUSTOMER_NOT_FOUND', '找不到指定的會員'));
    const onClose = vi.fn();
    const onDeleted = vi.fn();

    render(
      <CustomerModal open customer={makeCustomer()} onClose={onClose} onSaved={vi.fn()} onDeleted={onDeleted} />
    );

    await user.click(screen.getByRole('button', { name: '刪除會員' }));
    await user.click(within(screen.getByRole('dialog', { name: '刪除會員' })).getByRole('button', { name: '確認刪除' }));

    await waitFor(() =>
      expect(useToastStore.getState().toasts.some((t) => t.message === '找不到指定的會員' && t.variant === 'error')).toBe(true)
    );
    expect(onDeleted).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: '編輯客戶會員資料' })).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: '刪除會員' })).toBeInTheDocument();
  });

  it('頁尾的更新資料仍只儲存表單，不會刪除會員', async () => {
    const user = userEvent.setup();
    const updated = makeCustomer({ name: 'QA-已更新' });
    const updateSpy = vi.spyOn(customerService, 'updateCustomer').mockResolvedValue(updated);
    const deleteSpy = vi.spyOn(customerService, 'deleteCustomer').mockResolvedValue();
    const onSaved = vi.fn();
    const onClose = vi.fn();
    const onDeleted = vi.fn();

    render(
      <CustomerModal open customer={makeCustomer()} onClose={onClose} onSaved={onSaved} onDeleted={onDeleted} />
    );

    await user.click(screen.getByRole('button', { name: '更新資料' }));

    await waitFor(() => expect(updateSpy).toHaveBeenCalledTimes(1));
    expect(updateSpy).toHaveBeenCalledWith(
      'cust-qa-1',
      expect.objectContaining({ name: 'QA-測試會員', phone: '0911000099' })
    );
    expect(deleteSpy).not.toHaveBeenCalled();
    expect(onDeleted).not.toHaveBeenCalled();
    expect(onSaved).toHaveBeenCalledWith(updated);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Customer } from '@/types/customer';
import { customerService } from '@/services';
import { useUiStore } from '@/store/uiStore';
import { useToastStore } from '@/components/feedback/toastStore';
import { CustomersPage } from './CustomersPage';

vi.mock('./components/CustomerHistoryTab', () => ({
  CustomerHistoryTab: ({ customerId }: { customerId: string }) => (
    <div data-testid="customer-history-stub">{customerId}</div>
  ),
}));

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

const other = makeCustomer({
  id: 'cust-qa-2',
  name: 'QA-另一位會員',
  phone: '0911000088',
});
const target = makeCustomer();

describe('CustomersPage - 刪除會員', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    useToastStore.setState({ toasts: [] });
    useUiStore.setState({ selectedCustomerId: null, activeTab: 'customers' });
  });

  it('從編輯會員資料確認刪除後關閉視窗、回到會員列表並重新整理', async () => {
    const user = userEvent.setup();
    const searchSpy = vi
      .spyOn(customerService, 'searchCustomers')
      .mockResolvedValueOnce({ items: [other, target], total: 2, page: 1, pageSize: 20 })
      .mockResolvedValue({ items: [other], total: 1, page: 1, pageSize: 20 });
    const deleteSpy = vi.spyOn(customerService, 'deleteCustomer').mockResolvedValue();
    const updateSpy = vi.spyOn(customerService, 'updateCustomer');
    useUiStore.setState({ selectedCustomerId: target.id, activeTab: 'customers' });

    render(<CustomersPage />);

    expect(await screen.findByRole('button', { name: '編輯會員資料' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '刪除會員' })).not.toBeInTheDocument();
    expect(screen.getAllByText('QA-測試會員').length).toBeGreaterThan(0);

    await user.click(screen.getByRole('button', { name: '編輯會員資料' }));
    const edit = screen.getByRole('dialog', { name: '編輯客戶會員資料' });
    const deleteButton = within(edit).getByRole('button', { name: '刪除會員' });
    expect(deleteButton).toHaveClass('bg-rose-600');

    await user.click(deleteButton);
    const dialog = screen.getByRole('dialog', { name: '刪除會員' });
    expect(within(dialog).getByText(/確定要刪除會員/)).toHaveTextContent('確定要刪除會員 QA-測試會員？');
    await user.click(within(dialog).getByRole('button', { name: '確認刪除' }));

    await waitFor(() => expect(deleteSpy).toHaveBeenCalledWith('cust-qa-1'));
    expect(updateSpy).not.toHaveBeenCalled();
    await waitFor(() => expect(searchSpy).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => expect(screen.queryByText('QA-測試會員')).not.toBeInTheDocument());
    expect(screen.getAllByText('QA-另一位會員').length).toBeGreaterThan(0);
    expect(useUiStore.getState().selectedCustomerId).toBeNull();
  });

  it('新增會員視窗沒有刪除按鈕', async () => {
    const user = userEvent.setup();
    vi.spyOn(customerService, 'searchCustomers').mockResolvedValue({
      items: [other, target],
      total: 2,
      page: 1,
      pageSize: 20,
    });

    render(<CustomersPage />);
    await screen.findByRole('button', { name: '新增會員' });
    await user.click(screen.getByRole('button', { name: '新增會員' }));

    const create = screen.getByRole('dialog', { name: '新增客戶會員' });
    expect(within(create).queryByRole('button', { name: '刪除會員' })).not.toBeInTheDocument();
    expect(within(create).getByRole('button', { name: '建立會員' })).toBeInTheDocument();
  });
});

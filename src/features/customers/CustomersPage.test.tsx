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

  it('確認刪除後回到會員列表並重新整理', async () => {
    const user = userEvent.setup();
    const searchSpy = vi
      .spyOn(customerService, 'searchCustomers')
      .mockResolvedValueOnce({ items: [other, target], total: 2, page: 1, pageSize: 20 })
      .mockResolvedValue({ items: [other], total: 1, page: 1, pageSize: 20 });
    const deleteSpy = vi.spyOn(customerService, 'deleteCustomer').mockResolvedValue();
    useUiStore.setState({ selectedCustomerId: target.id, activeTab: 'customers' });

    render(<CustomersPage />);

    expect(await screen.findByRole('button', { name: '刪除會員' })).toBeInTheDocument();
    expect(screen.getAllByText('QA-測試會員').length).toBeGreaterThan(0);

    await user.click(screen.getByRole('button', { name: '刪除會員' }));
    const dialog = screen.getByRole('dialog', { name: '刪除會員' });
    await user.click(within(dialog).getByRole('button', { name: '確認刪除' }));

    await waitFor(() => expect(deleteSpy).toHaveBeenCalledWith('cust-qa-1'));
    await waitFor(() => expect(searchSpy).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByText('QA-測試會員')).not.toBeInTheDocument());
    expect(screen.getAllByText('QA-另一位會員').length).toBeGreaterThan(0);
    expect(useUiStore.getState().selectedCustomerId).toBeNull();
  });
});

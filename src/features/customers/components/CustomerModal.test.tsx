import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Customer } from '@/types/customer';
import { customerService } from '@/services';
import { useToastStore } from '@/components/feedback/toastStore';
import { ApiError } from '@/services/api/httpClient';
import { CustomerPhoneDuplicateError, BusinessError } from '@/utils/errors';
import { CUSTOMER_PHONE_INVALID_MESSAGE } from '@/utils/customerPhone';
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

describe('CustomerModal - 電話驗證與重複', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    useToastStore.setState({ toasts: [] });
  });

  it('表單含字母時顯示 CUSTOMER_PHONE_INVALID 對應訊息', async () => {
    const user = userEvent.setup();
    const createSpy = vi.spyOn(customerService, 'createCustomer');

    render(<CustomerModal open customer={null} onClose={vi.fn()} onSaved={vi.fn()} />);

    await user.type(screen.getByLabelText(/手機號碼/), '0912abc');
    await user.type(screen.getByLabelText(/客戶姓名/), '測試');
    await user.click(screen.getByRole('button', { name: '建立會員' }));

    expect(createSpy).not.toHaveBeenCalled();
    expect(screen.getByText(CUSTOMER_PHONE_INVALID_MESSAGE)).toBeInTheDocument();
  });

  it('全形數字與開頭全形＋可通過驗證並送出', async () => {
    const user = userEvent.setup();
    const createSpy = vi.spyOn(customerService, 'createCustomer').mockResolvedValue(
      makeCustomer({ id: 'new-fw', name: '全形會員', phone: '０９１２３４５６７８' })
    );

    render(<CustomerModal open customer={null} onClose={vi.fn()} onSaved={vi.fn()} />);

    await user.type(screen.getByLabelText(/客戶姓名/), '全形會員');
    await user.type(screen.getByLabelText(/手機號碼/), '０９１２３４５６７８');
    await user.click(screen.getByRole('button', { name: '建立會員' }));

    await waitFor(() => expect(createSpy).toHaveBeenCalledTimes(1));
    expect(createSpy.mock.calls[0][0]).toMatchObject({ phone: '０９１２３４５６７８' });
  });

  it('電話含 NBSP 可通過驗證並送出', async () => {
    const user = userEvent.setup();
    const createSpy = vi.spyOn(customerService, 'createCustomer').mockResolvedValue(
      makeCustomer({ id: 'new-nbsp', name: '空白會員', phone: '0912\u00A0345678' })
    );

    render(<CustomerModal open customer={null} onClose={vi.fn()} onSaved={vi.fn()} />);

    await user.type(screen.getByLabelText(/客戶姓名/), '空白會員');
    await user.type(screen.getByLabelText(/手機號碼/), '0912\u00A0345678');
    await user.click(screen.getByRole('button', { name: '建立會員' }));

    await waitFor(() => expect(createSpy).toHaveBeenCalledTimes(1));
    expect(createSpy.mock.calls[0][0]).toMatchObject({ phone: '0912\u00A0345678' });
  });

  it('exactMatch true 時顯示不可放行 UI，無仍要建立', async () => {
    const user = userEvent.setup();
    vi.spyOn(customerService, 'createCustomer').mockRejectedValue(
      new CustomerPhoneDuplicateError('dup', true, [{ id: 'x1', name: '既有甲', phone: '0912000111' }])
    );

    render(<CustomerModal open customer={null} onClose={vi.fn()} onSaved={vi.fn()} />);

    await user.type(screen.getByLabelText(/客戶姓名/), '新會員');
    await user.type(screen.getByLabelText(/手機號碼/), '0912000111');
    await user.click(screen.getByRole('button', { name: '建立會員' }));

    const block = await screen.findByRole('dialog', { name: '電話無法重複' });
    expect(within(block).getByText('既有甲')).toBeInTheDocument();
    expect(within(block).queryByRole('button', { name: '仍要建立' })).not.toBeInTheDocument();
    expect(within(block).getByText(/電話格式完全相同/)).toBeInTheDocument();
    expect(useToastStore.getState().toasts.some((t) => t.message.includes('手機'))).toBe(false);
  });

  it('exactMatch false 確認後以 confirmDuplicatePhone 重送', async () => {
    const user = userEvent.setup();
    const existing = { id: 'x1', name: '既有乙', phone: '0912-000-111' };
    const createSpy = vi
      .spyOn(customerService, 'createCustomer')
      .mockRejectedValueOnce(new CustomerPhoneDuplicateError('dup', false, [existing]))
      .mockResolvedValueOnce({
        ...makeCustomer({ id: 'new-1', name: '新會員', phone: '+886912000111' }),
      });

    const onSaved = vi.fn();
    render(<CustomerModal open customer={null} onClose={vi.fn()} onSaved={onSaved} />);

    await user.type(screen.getByLabelText(/客戶姓名/), '新會員');
    await user.type(screen.getByLabelText(/手機號碼/), '+886912000111');
    await user.click(screen.getByRole('button', { name: '建立會員' }));

    const confirm = await screen.findByRole('dialog', { name: '電話號碼重複確認' });
    await user.click(within(confirm).getByRole('button', { name: '仍要建立' }));

    await waitFor(() => expect(createSpy).toHaveBeenCalledTimes(2));
    expect(createSpy.mock.calls[1][0]).toMatchObject({
      confirmDuplicatePhone: true,
      phone: '+886912000111',
    });
    expect(onSaved).toHaveBeenCalled();
  });

  it('確認重送若變 exactMatch 則改顯示不可放行', async () => {
    const user = userEvent.setup();
    vi.spyOn(customerService, 'createCustomer')
      .mockRejectedValueOnce(
        new CustomerPhoneDuplicateError('dup', false, [{ id: 'x1', name: '既有', phone: '0911' }])
      )
      .mockRejectedValueOnce(
        new CustomerPhoneDuplicateError('dup', true, [{ id: 'x1', name: '既有', phone: '0911000099' }])
      );

    render(<CustomerModal open customer={null} onClose={vi.fn()} onSaved={vi.fn()} />);

    await user.type(screen.getByLabelText(/客戶姓名/), '新會員');
    await user.type(screen.getByLabelText(/手機號碼/), '0911000099');
    await user.click(screen.getByRole('button', { name: '建立會員' }));
    await user.click(within(await screen.findByRole('dialog', { name: '電話號碼重複確認' })).getByRole('button', { name: '仍要建立' }));

    expect(await screen.findByRole('dialog', { name: '電話無法重複' })).toBeInTheDocument();
  });

  it('儲存中禁用主要按鈕', async () => {
    const user = userEvent.setup();
    let resolve!: (value: Customer) => void;
    const pending = new Promise<Customer>((res) => {
      resolve = res;
    });
    vi.spyOn(customerService, 'createCustomer').mockReturnValue(pending);

    render(<CustomerModal open customer={null} onClose={vi.fn()} onSaved={vi.fn()} />);

    await user.type(screen.getByLabelText(/客戶姓名/), '新會員');
    await user.type(screen.getByLabelText(/手機號碼/), '0912345678');
    await user.click(screen.getByRole('button', { name: '建立會員' }));

    const dialog = screen.getByRole('dialog', { name: '新增客戶會員' });
    // 主要按鈕 loading 時內嵌 Spinner 的 aria-label 會併入可存取名稱，故用部分比對
    const primary = await within(dialog).findByRole('button', { name: /儲存中/ });
    expect(primary).toBeDisabled();
    expect(within(dialog).getByRole('button', { name: '取消' })).toBeDisabled();
    resolve(makeCustomer({ name: '新會員' }));
    await pending;
  });

  it('ApiError 409 解析 exactMatch false', async () => {
    const user = userEvent.setup();
    vi.spyOn(customerService, 'createCustomer').mockRejectedValue(
      new ApiError(
        '重複',
        409,
        'Conflict',
        '/customers',
        {
          code: 'CUSTOMER_PHONE_DUPLICATE',
          message: '重複',
          exactMatch: false,
          existingCustomers: [{ id: 'z', name: 'Z', phone: '09' }],
        },
        'CUSTOMER_PHONE_DUPLICATE'
      )
    );

    render(<CustomerModal open customer={null} onClose={vi.fn()} onSaved={vi.fn()} />);
    await user.type(screen.getByLabelText(/客戶姓名/), '新會員');
    await user.type(screen.getByLabelText(/手機號碼/), '0911111222');
    await user.click(screen.getByRole('button', { name: '建立會員' }));

    expect(await screen.findByRole('dialog', { name: '電話號碼重複確認' })).toBeInTheDocument();
    expect(screen.getByText('Z')).toBeInTheDocument();
  });
});

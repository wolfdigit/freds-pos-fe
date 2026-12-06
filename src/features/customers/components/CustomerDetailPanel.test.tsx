import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { Customer } from '@/types/customer';
import { CustomerDetailPanel } from './CustomerDetailPanel';

vi.mock('./CustomerHistoryTab', () => ({
  CustomerHistoryTab: ({ customerId }: { customerId: string }) => (
    <div data-testid="customer-history-stub">{customerId}</div>
  ),
}));

function makeCustomer(overrides: Partial<Customer> = {}): Customer {
  return {
    id: 'cust-1',
    name: '丁冠廷',
    phone: '0918204101',
    email: 'ding.gt@example.com',
    vipTier: 'watch',
    vipTierName: '待觀察',
    totalSpent: 3200,
    note: '多次預訂逾期未取，結帳前請再次確認品項',
    createdBy: 'Fay',
    createdAt: '2026-03-05T11:20:00.000Z',
    updatedAt: '2026-03-05T11:20:00.000Z',
    ...overrides,
  };
}

describe('CustomerDetailPanel - 偏好與備註防劇透效果', () => {
  it('預設將會員備註以防劇透星塵遮蔽，點擊後揭示並可再次點擊隱藏', () => {
    render(<CustomerDetailPanel customer={makeCustomer()} onEditClick={vi.fn()} onDeleted={vi.fn()} />);

    const spoilerTrigger = screen.getByRole('button', {
      name: /防劇透隱藏內容，點擊顯示偏好與備註/,
    });
    expect(spoilerTrigger).toHaveAttribute('aria-expanded', 'false');
    expect(spoilerTrigger).toHaveAttribute('data-spoiler-revealed', 'false');
    expect(screen.getByTestId('spoiler-star-canvas')).toBeInTheDocument();

    // 點擊揭示文字
    fireEvent.click(spoilerTrigger);
    expect(spoilerTrigger).toHaveAttribute('aria-expanded', 'true');
    expect(spoilerTrigger).toHaveAttribute('data-spoiler-revealed', 'true');
    expect(screen.queryByTestId('spoiler-star-canvas')).not.toBeInTheDocument();
    expect(screen.getByText('多次預訂逾期未取，結帳前請再次確認品項')).toBeVisible();

    // 再次點擊重新遮蔽
    fireEvent.click(spoilerTrigger);
    expect(spoilerTrigger).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByTestId('spoiler-star-canvas')).toBeInTheDocument();
  });

  it('支援鍵盤 Enter / Space 切換揭示，且切換至另一位會員時自動重置回隱藏狀態', () => {
    const first = makeCustomer({ id: 'cust-1', note: '備註相同內容' });
    const second = makeCustomer({ id: 'cust-2', name: '王小明', note: '備註相同內容' });

    const { rerender } = render(<CustomerDetailPanel customer={first} onEditClick={vi.fn()} onDeleted={vi.fn()} />);

    const spoilerTrigger = screen.getByRole('button', { name: /防劇透隱藏內容/ });
    fireEvent.keyDown(spoilerTrigger, { key: 'Enter' });
    expect(spoilerTrigger).toHaveAttribute('data-spoiler-revealed', 'true');

    rerender(<CustomerDetailPanel customer={second} onEditClick={vi.fn()} onDeleted={vi.fn()} />);
    expect(
      screen.getByRole('button', { name: /防劇透隱藏內容/ })
    ).toHaveAttribute('data-spoiler-revealed', 'false');
  });

  it('無備註時直接顯示「暫無備註資訊」，不套用防劇透遮罩', () => {
    render(<CustomerDetailPanel customer={makeCustomer({ note: undefined })} onEditClick={vi.fn()} onDeleted={vi.fn()} />);

    expect(screen.getByText('暫無備註資訊')).toBeInTheDocument();
    expect(screen.queryByTestId('spoiler-star-canvas')).not.toBeInTheDocument();
  });
});

describe('CustomerDetailPanel - 刪除會員', () => {
  it('顯示刪除按鈕，點擊後開啟確認視窗', async () => {
    const user = userEvent.setup();
    render(<CustomerDetailPanel customer={makeCustomer({ name: 'QA-測試會員' })} onEditClick={vi.fn()} onDeleted={vi.fn()} />);

    expect(screen.getByRole('button', { name: '刪除會員' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '刪除會員' }));
    expect(screen.getByRole('dialog', { name: '刪除會員' })).toBeInTheDocument();
    expect(screen.getByText(/確定要刪除會員/)).toHaveTextContent('確定要刪除會員 QA-測試會員？');
  });
});

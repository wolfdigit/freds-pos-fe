import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MonthPicker } from './MonthPicker';
import { shiftYearMonth, taipeiMonth } from '@/utils/date';

describe('MonthPicker', () => {
  it('shows the selected month as a clickable button, not a type=month input', () => {
    render(<MonthPicker value="2026-12" onChange={vi.fn()} />);
    expect(screen.queryByDisplayValue('2026-12')).toBeNull();
    expect(document.querySelector('input[type="month"]')).toBeNull();
    expect(screen.getByRole('button', { name: '選擇結算月份' })).toHaveTextContent('2026-12');
    expect(screen.getByRole('button', { name: '上個月' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '下個月' })).toBeInTheDocument();
  });

  it('opens a year header and 12-month grid, then selects a month', () => {
    const onChange = vi.fn();
    render(<MonthPicker value="2026-12" onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: '選擇結算月份' }));
    expect(screen.getByRole('dialog', { name: '選擇月份' })).toBeInTheDocument();
    expect(screen.getByText('2026 年')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /^\d{4}-\d{2}$/ })).toHaveLength(12);
    fireEvent.click(screen.getByRole('button', { name: '上一年' }));
    expect(screen.getByText('2025 年')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '2025-04' }));
    expect(onChange).toHaveBeenCalledWith('2025-04');
    expect(screen.queryByRole('dialog', { name: '選擇月份' })).toBeNull();
  });

  it('moves one month with the side arrows, including into a future month', () => {
    const onChange = vi.fn();
    const { rerender } = render(<MonthPicker value="2026-12" onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: '上個月' }));
    expect(onChange).toHaveBeenCalledWith('2026-11');
    fireEvent.click(screen.getByRole('button', { name: '下個月' }));
    expect(onChange).toHaveBeenCalledWith('2027-01');
    expect(onChange).toHaveBeenCalledWith(shiftYearMonth('2026-12', 1));

    rerender(<MonthPicker value="2026-12" onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: '選擇結算月份' }));
    fireEvent.click(screen.getByRole('button', { name: '下一年' }));
    fireEvent.click(screen.getByRole('button', { name: '2027-03' }));
    expect(onChange).toHaveBeenCalledWith('2027-03');
  });

  it('uses the 本月 footer to jump the calendar view to the current Taipei month without selecting or closing', async () => {
    const onChange = vi.fn();
    const previous = shiftYearMonth(taipeiMonth(), -1);
    render(<MonthPicker value={previous} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: '選擇結算月份' }));
    const dialog = screen.getByRole('dialog', { name: '選擇月份' });
    fireEvent.click(within(dialog).getByRole('button', { name: '上一年' }));
    expect(screen.getByText(`${Number(taipeiMonth().slice(0, 4)) - 1} 年`)).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: '顯示本月' }));
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: '選擇月份' })).toBeInTheDocument();
    expect(screen.getByText(`${Number(taipeiMonth().slice(0, 4))} 年`)).toBeInTheDocument();
    const currentCell = within(dialog).getByRole('button', { name: taipeiMonth() });
    expect(currentCell).toHaveAttribute('aria-current', 'date');
    await waitFor(() => expect(currentCell).toHaveFocus());
    expect(screen.getByRole('button', { name: '選擇結算月份' })).toHaveTextContent(previous);
  });
});

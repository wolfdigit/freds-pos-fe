import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { StoreFilterTabs } from './StoreFilterTabs';

function withinRowButtons(row: HTMLElement): string[] {
  return within(row).getAllByRole('button').map((button) => button.textContent ?? '');
}

const tabs = [
  { key: 'store:奇可門市', label: '奇可門市' },
  { key: 'all', label: '所有門市總計' },
];

describe('StoreFilterTabs', () => {
  it('keeps the default (inventory) size and marks the active tab', () => {
    const onSelect = vi.fn();
    render(<StoreFilterTabs tabs={tabs} activeKey="all" onSelect={onSelect} />);
    const button = screen.getByRole('button', { name: '奇可門市' });
    expect(button.className).toContain('px-3.5 py-1.5 text-sm');
    expect(button.className).toContain('border');
    expect(button.className).not.toContain('scale-[');
    expect(button.className).not.toContain('min-h-10');
    const active = screen.getByRole('button', { name: '所有門市總計' });
    expect(active.className).toContain('border');
    expect(active.className).not.toContain('scale-[');
    expect(active.className).not.toContain('font-bold');
    // 橫向捲動列在直向 flex 裡不能被壓扁，捲軸樣式維持隱藏。
    expect(button.parentElement?.className).toContain('shrink-0');
    expect(button.parentElement?.className).toContain('overflow-x-auto');
    expect(button.parentElement?.className).toContain('scrollbar-none');
    expect(screen.getByRole('button', { name: '所有門市總計' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(button);
    expect(onSelect).toHaveBeenCalledWith('store:奇可門市');
  });

  it('keeps the default padding unless compact is requested', () => {
    render(<StoreFilterTabs tabs={tabs} activeKey="all" onSelect={vi.fn()} compact />);
    expect(screen.getByRole('button', { name: '奇可門市' }).className).toContain('px-2 py-0.5 text-sm');
  });

  it('renders scope groups on one row and skips an empty group', () => {
    render(
      <StoreFilterTabs
        testId="grouped-tabs"
        tabs={[{ key: 'all', label: '全部商品' }]}
        groups={[
          { label: '全商品門市', tabs: [{ key: 'store:奇可門市', label: '奇可門市' }] },
          { label: '限定商品門市', tabs: [] },
        ]}
        activeKey="all"
        onSelect={vi.fn()}
      />
    );
    const row = screen.getByTestId('grouped-tabs');
    expect(row.className).toContain('shrink-0');
    expect(row.className).toContain('overflow-x-auto');
    expect(row.className).toContain('scrollbar-none');
    expect(row).toHaveTextContent('全商品門市');
    expect(row).not.toHaveTextContent('限定商品門市');
    expect(withinRowButtons(row)).toEqual(['全部商品', '奇可門市']);
  });

  it('uses larger, 40px-high tap targets for size lg (daily report)', () => {
    render(<StoreFilterTabs tabs={tabs} activeKey="all" onSelect={vi.fn()} size="lg" />);
    const button = screen.getByRole('button', { name: '奇可門市' });
    expect(button.className).toContain('min-h-10');
    expect(button.className).toContain('text-base');
  });

  it('wraps onto multiple lines when wrap is set, and keeps scrolling by default', () => {
    const { rerender } = render(
      <StoreFilterTabs tabs={tabs} activeKey="all" onSelect={vi.fn()} testId="store-tabs" />
    );
    expect(screen.getByTestId('store-tabs').className).toContain('overflow-x-auto');
    expect(screen.getByTestId('store-tabs').className).not.toContain('flex-wrap');

    rerender(<StoreFilterTabs tabs={tabs} activeKey="all" onSelect={vi.fn()} testId="store-tabs" wrap />);
    expect(screen.getByTestId('store-tabs').className).toContain('flex-wrap');
    expect(screen.getByTestId('store-tabs').className).not.toContain('overflow-x-auto');
  });
});

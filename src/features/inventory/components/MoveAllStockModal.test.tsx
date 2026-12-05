import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { LocationStockSummary } from '@/types/inventory';

const moveAllStock = vi.fn().mockResolvedValue(true);
const getStockSummary = vi.fn<() => Promise<LocationStockSummary[]>>();

vi.mock('@/services', () => ({
  productService: {
    moveAllStock: (...args: unknown[]) => moveAllStock(...args),
  },
  locationService: {
    getStockSummary: () => getStockSummary(),
  },
}));

const MOCK_LOCATIONS = [
  { id: 'loc-store', name: '門市現貨', icon: '🏪', storeNames: [], returnedStoreNames: [], preorderStoreNames: [] },
  { id: 'loc-wh', name: '後方倉庫', icon: '📦', storeNames: [], returnedStoreNames: [], preorderStoreNames: [] },
  { id: 'loc-empty', name: '暫存點', icon: '🚚', storeNames: [], returnedStoreNames: [], preorderStoreNames: [] },
];

vi.mock('../hooks/useLocations', () => ({
  useLocations: () => ({
    locations: MOCK_LOCATIONS,
    isLoading: false,
  }),
}));

import { MoveAllStockModal } from './MoveAllStockModal';

const defaultSummaries: LocationStockSummary[] = [
  { locationId: 'loc-store', locationName: '門市現貨', totalQuantity: 15, productCount: 4, hasNonZeroStock: true },
  { locationId: 'loc-wh', locationName: '後方倉庫', totalQuantity: 40, productCount: 10, hasNonZeroStock: true },
  { locationId: 'loc-empty', locationName: '暫存點', totalQuantity: 0, productCount: 0, hasNonZeroStock: false },
];

describe('MoveAllStockModal 全商品轉移', () => {
  beforeEach(() => {
    moveAllStock.mockClear();
    getStockSummary.mockReset();
    getStockSummary.mockResolvedValue(defaultSummaries);
  });

  it('does not fetch summary when closed', () => {
    render(<MoveAllStockModal open={false} onClose={vi.fn()} onMoved={vi.fn()} />);
    expect(getStockSummary).not.toHaveBeenCalled();
  });

  it('requires two-step confirmation and sends trimmed reason', async () => {
    const user = userEvent.setup();
    const onMoved = vi.fn();
    render(<MoveAllStockModal open onClose={vi.fn()} onMoved={onMoved} />);

    const nextBtn = await screen.findByRole('button', { name: '下一步：確認轉移' });
    await waitFor(() => expect(nextBtn).toBeEnabled());

    await user.type(screen.getByLabelText('3. 轉移原因'), '  門市整併  ');
    await user.click(nextBtn);

    expect(moveAllStock).not.toHaveBeenCalled();
    expect(screen.getByText('請再次確認全商品轉移內容')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '確認全部轉移' }));

    await waitFor(() => expect(onMoved).toHaveBeenCalled());
    expect(moveAllStock).toHaveBeenCalledWith({
      fromLocation: 'loc-store',
      toLocation: 'loc-wh',
      reason: '門市整併',
    });
  });

  it('omits reason when left blank', async () => {
    const user = userEvent.setup();
    const onMoved = vi.fn();
    render(<MoveAllStockModal open onClose={vi.fn()} onMoved={onMoved} />);

    const nextBtn = await screen.findByRole('button', { name: '下一步：確認轉移' });
    await waitFor(() => expect(nextBtn).toBeEnabled());

    await user.click(nextBtn);
    await user.click(screen.getByRole('button', { name: '確認全部轉移' }));

    await waitFor(() => expect(onMoved).toHaveBeenCalled());
    expect(moveAllStock).toHaveBeenCalledWith({
      fromLocation: 'loc-store',
      toLocation: 'loc-wh',
    });
  });

  it('blocks proceeding when source location has no non-zero stock', async () => {
    const user = userEvent.setup();
    render(<MoveAllStockModal open onClose={vi.fn()} onMoved={vi.fn()} />);

    const nextBtn = await screen.findByRole('button', { name: '下一步：確認轉移' });
    await waitFor(() => expect(nextBtn).toBeEnabled());

    // 切換來源至無庫存的「暫存點」
    const emptyButtons = screen.getAllByRole('button', { name: /暫存點/ });
    await user.click(emptyButtons[0]);

    expect(screen.getByText(/目前沒有任何非零庫存商品/)).toBeInTheDocument();
    expect(nextBtn).toBeDisabled();
  });

  it('still allows moving if stock summary fails to load', async () => {
    const user = userEvent.setup();
    const onMoved = vi.fn();
    getStockSummary.mockRejectedValueOnce(new Error('network error'));

    render(<MoveAllStockModal open onClose={vi.fn()} onMoved={onMoved} />);

    const nextBtn = await screen.findByRole('button', { name: '下一步：確認轉移' });
    await waitFor(() => expect(nextBtn).toBeEnabled());

    await user.click(nextBtn);
    await user.click(screen.getByRole('button', { name: '確認全部轉移' }));

    await waitFor(() => expect(onMoved).toHaveBeenCalled());
    expect(moveAllStock).toHaveBeenCalledWith({
      fromLocation: 'loc-store',
      toLocation: 'loc-wh',
    });
  });
});

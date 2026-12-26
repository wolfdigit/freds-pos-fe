import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { locationService } from '@/services';
import { useSessionStore } from '@/store/sessionStore';
import type { InventoryLocationDto } from '@/types/inventory';
import type { Product } from '@/types/product';
import { ProductTable } from './ProductTable';

const LOCATIONS: InventoryLocationDto[] = [
  {
    id: 'loc-store',
    name: '門市現貨',
    displayOrder: 1,
    storeNames: ['奇可門市'],
    returnedStoreNames: [],
    preorderStoreNames: [],
    systemRole: null,
  },
  {
    id: 'loc-wh',
    name: '後方倉庫',
    displayOrder: 2,
    storeNames: [],
    returnedStoreNames: [],
    preorderStoreNames: [],
    systemRole: null,
  },
];

const PRODUCT: Product = {
  id: 'p1',
  sku: 'AA-1',
  normalizedSku: 'AA1',
  barcode: '4710000000099',
  brand: 'AutoArt',
  name: 'Skyline',
  listPrice: 630,
  inventories: [
    { location: 'loc-store', locationName: '門市現貨', quantity: 4 },
    { location: 'loc-wh', locationName: '後方倉庫', quantity: 0 },
  ],
  totalInventory: 4,
  loginStoreQuantity: 4,
  loginStoreReturnedQuantity: 0,
};

describe('ProductTable read-only stock', () => {
  beforeEach(() => {
    useSessionStore.setState({ storeName: '奇可門市' });
    vi.spyOn(locationService, 'getLocations').mockResolvedValue(LOCATIONS);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders stock numbers as read-only text and opens the product on click', async () => {
    const onSelectProduct = vi.fn();
    const onTransfer = vi.fn();
    const { container } = render(
      <ProductTable
        products={[PRODUCT]}
        isLoading={false}
        onSelectProduct={onSelectProduct}
        onTransfer={onTransfer}
        focusStoreName="奇可門市"
      />
    );

    expect(await screen.findByRole('columnheader', { name: '門市現貨' })).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: '本門市可售' })).not.toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: '本門市退貨' })).not.toBeInTheDocument();
    const totalHeader = screen.getByRole('columnheader', { name: '全據點合計' });
    const totalCell = screen.getByTestId('product-stock-total');
    expect(totalHeader).toHaveClass('text-center');
    expect(totalHeader).not.toHaveClass('text-right');
    expect(totalCell).toHaveClass('text-center');
    expect(totalCell).not.toHaveClass('text-right');
    expect(totalCell).toHaveTextContent('4');
    const cells = screen.getAllByTestId('product-stock-qty');
    expect(cells.map((cell) => cell.textContent)).toEqual(['4', '0']);
    expect(cells[0]).toHaveClass('font-mono', 'tabular-nums', 'text-zinc-100', 'border', 'border-zinc-700');
    expect(cells[1]).toHaveClass('text-zinc-500', 'border');
    expect(container.querySelectorAll('input[type="number"]')).toHaveLength(0);
    expect(screen.queryByRole('spinbutton')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /調撥/ }));
    expect(onTransfer).toHaveBeenCalledWith(expect.objectContaining({ id: 'p1' }));
    expect(onSelectProduct).not.toHaveBeenCalled();

    fireEvent.click(screen.getAllByTestId('product-stock-qty')[0]);
    expect(onSelectProduct).toHaveBeenCalledWith(expect.objectContaining({ id: 'p1', sku: 'AA-1' }));
  });

  it('shows negative stock in red without a box', async () => {
    render(
      <ProductTable
        products={[{
          ...PRODUCT,
          inventories: [
            { location: 'loc-store', locationName: '門市現貨', quantity: -2 },
            { location: 'loc-wh', locationName: '後方倉庫', quantity: 0 },
          ],
          loginStoreQuantity: -2,
        }]}
        isLoading={false}
        onSelectProduct={vi.fn()}
        onTransfer={vi.fn()}
        focusStoreName="奇可門市"
      />
    );
    await screen.findByRole('columnheader', { name: '門市現貨' });
    const cells = screen.getAllByTestId('product-stock-qty');
    expect(cells[0]).toHaveTextContent('-2');
    expect(cells[0]).toHaveClass('text-rose-400', 'border', 'border-zinc-700');
    expect(cells[1]).toHaveClass('text-zinc-500', 'border');
  });

  it('marks only delisted products with 已下架', async () => {
    render(
      <ProductTable
        products={[
          PRODUCT,
          { ...PRODUCT, id: 'p2', sku: 'AA-2', status: 'deleted', deleted: true },
          { ...PRODUCT, id: 'p3', sku: 'AA-3', status: 'active', deleted: false },
        ]}
        isLoading={false}
        onSelectProduct={vi.fn()}
        onTransfer={vi.fn()}
        focusStoreName="奇可門市"
      />
    );
    await screen.findByRole('columnheader', { name: '門市現貨' });
    const rows = screen.getAllByRole('row').slice(1);
    expect(rows.map((row) => within(row).queryByText('已下架') !== null)).toEqual([false, true, false]);
    expect(screen.queryByRole('button', { name: '下架' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '重新上架' })).not.toBeInTheDocument();
    const badge = within(rows[1]).getByText('已下架');
    expect(badge).toHaveClass('bg-rose-950', 'text-rose-300');
    expect(badge.tagName).toBe('SPAN');
  });
});

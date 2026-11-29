import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { resolveLocationDisplayName, sanitizeSummaryText } from './locationName';
import { StockAdjustmentReceiptModal } from '@/features/inventory/components/StockAdjustmentReceiptModal';

describe('locationName display resolution (no UUID leak)', () => {
  it('resolves missing product inventory rows via locations list and default system locations', () => {
    const locations = [
      { id: 'e1a10001-0000-4000-8000-000000000001', name: '門市現貨' },
      { id: 'e1a10005-0000-4000-8000-000000000005', name: '退貨品' },
      { id: 'e1a10006-0000-4000-8000-000000000006', name: '預購保留' },
    ];

    expect(
      resolveLocationDisplayName('e1a10005-0000-4000-8000-000000000005', locations, undefined)
    ).toBe('退貨品');
    expect(
      resolveLocationDisplayName('e1a10006-0000-4000-8000-000000000006', [], 'e1a10006-0000-4000-8000-000000000006')
    ).toBe('預購保留');
    expect(
      resolveLocationDisplayName('f47ac10b-58cc-4372-a567-0e02b2c3d479', [], undefined)
    ).toBe('已刪除據點');
  });

  it('replaces leaked UUIDs in summaryText and StockAdjustmentReceiptModal', () => {
    expect(
      sanitizeSummaryText('門市現貨 ➔ e1a10005-0000-4000-8000-000000000005 調撥 1 台')
    ).toBe('門市現貨 ➔ 退貨品 調撥 1 台');

    render(
      <StockAdjustmentReceiptModal
        open
        onClose={() => {}}
        adjustments={[
          {
            productId: 'p-1',
            sku: '18-56801LH44',
            barcode: '6978974141767',
            name: 'Ferrari SF-25 LH44',
            brand: 'Burago',
            summaryText: '門市現貨 ➔ e1a10005-0000-4000-8000-000000000005 調撥 1 台',
            changes: [
              { location: 'e1a10001-0000-4000-8000-000000000001', locationName: '門市現貨', oldQty: 6, newQty: 5, diff: -1 },
              {
                location: 'e1a10005-0000-4000-8000-000000000005',
                locationName: 'e1a10005-0000-4000-8000-000000000005',
                oldQty: 0,
                newQty: 1,
                diff: 1,
              },
            ],
          },
          {
            productId: 'p-2',
            sku: '18-58001LN4',
            barcode: '6978974141774',
            name: 'McLaren MCL39 Australian GP 2025 LN4',
            brand: 'Burago',
            summaryText: '門市現貨 ➔ e1a10006-0000-4000-8000-000000000006 調撥 1 台',
            changes: [
              { location: 'e1a10001-0000-4000-8000-000000000001', locationName: '門市現貨', oldQty: 3, newQty: 2, diff: -1 },
              {
                location: 'e1a10006-0000-4000-8000-000000000006',
                locationName: 'e1a10006-0000-4000-8000-000000000006',
                oldQty: 0,
                newQty: 1,
                diff: 1,
              },
            ],
          },
        ]}
      />
    );

    expect(screen.getByText('門市現貨 ➔ 退貨品 調撥 1 台')).toBeInTheDocument();
    expect(screen.getByText('門市現貨 ➔ 預購保留 調撥 1 台')).toBeInTheDocument();
    expect(screen.getByText('退貨品:')).toBeInTheDocument();
    expect(screen.getByText('預購保留:')).toBeInTheDocument();
    expect(screen.queryByText(/e1a10005/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/e1a10006/i)).not.toBeInTheDocument();
  });
});

import { describe, expect, it } from 'vitest';
import { render, within } from '@testing-library/react';
import type { CheckoutOrder, CheckoutOrderItem } from '@/types/checkout';
import { emptyDailyReportTotals } from '../hooks/useDailyReport';
import { computeAttachedReturns, DailyReportTable } from './DailyReportTable';

function mkOrder(
  id: string,
  orderNumber: string,
  createdAt: string,
  items: CheckoutOrderItem[],
  status: CheckoutOrder['status'] = 'completed',
): CheckoutOrder {
  const total = items.reduce((sum, item) => sum + item.subtotal, 0);
  return {
    id,
    orderNumber,
    cashierId: 'staff-001',
    cashierName: '店長 Fred',
    status,
    businessDate: '2026-12-01',
    items: items.map((item, index) => ({ ...item, id: `oi-${id}-${index}` })),
    itemsSubtotal: total,
    discountAmount: 0,
    shippingFee: 0,
    totalAmount: total,
    payments: [{ type: 'cash', name: '現金支付', amount: total }],
    branchId: '奇可門市',
    createdAt,
    updatedAt: createdAt,
  };
}

function mkLine(qty: number, originalOrderId?: string): CheckoutOrderItem {
  return {
    id: originalOrderId ? `oi-${originalOrderId}-${qty}` : `oi-p1-${qty}`,
    productId: 'p1',
    sku: 'SKU-1',
    name: 'Ferrari SF-25 CL16',
    originalPrice: 350,
    unitPrice: 350,
    isManualPrice: false,
    quantity: qty,
    subtotal: 350 * qty,
    ...(originalOrderId ? { originalOrderId } : {}),
  };
}

describe('DailyReportTable 退貨單視覺連結', () => {
  it('原售貨單下方緊跟 1~2 筆退貨單時標記 data-attached-return="true" 並顯示 └ 連結符', () => {
    const orders = [
      mkOrder('sale-a', 'SO-SALE-A', '2026-12-01T10:00:00+08:00', [mkLine(2)], 'refunded'),
      mkOrder('ret-a1', 'SO-RET-A1', '2026-12-01T15:00:00+08:00', [mkLine(-1, 'sale-a')]),
      mkOrder('ret-a2', 'SO-RET-A2', '2026-12-26T18:00:00+08:00', [mkLine(-1, 'sale-a')]),
    ];

    expect(computeAttachedReturns(orders)).toEqual([false, true, true]);

    const { container } = render(
      <DailyReportTable
        orders={orders}
        summary={{ ...emptyDailyReportTotals('2026-12-01'), orders }}
        selectedDate="2026-12-01"
        selectedPaymentMethod="all"
        availableDates={[]}
        onSelectDate={() => {}}
      />,
    );

    const rows = Array.from(container.querySelectorAll('tbody tr')).filter((row) => row.querySelectorAll('td').length > 1);
    expect(rows).toHaveLength(3);
    expect(rows[0]).not.toHaveAttribute('data-attached-return');
    expect(rows[0].textContent).not.toContain('└');

    expect(rows[1]).toHaveAttribute('data-attached-return', 'true');
    expect(within(rows[1] as HTMLElement).getByText('└')).toBeInTheDocument();

    expect(rows[2]).toHaveAttribute('data-attached-return', 'true');
    expect(within(rows[2] as HTMLElement).getByText('└')).toBeInTheDocument();
  });

  it('原單不在正上方（例如被篩選掉或未綁原單）時以獨立列呈現，不顯示連結符', () => {
    const orders = [
      mkOrder('sale-other', 'SO-OTHER', '2026-12-01T14:00:00+08:00', [mkLine(1)]),
      mkOrder('ret-orphan', 'SO-RET-ORPHAN', '2026-12-26T18:00:00+08:00', [mkLine(-1, 'sale-filtered-out')]),
      mkOrder('ret-unlinked', 'SO-RET-UNLINKED', '2026-12-26T19:00:00+08:00', [mkLine(-1)]),
    ];

    expect(computeAttachedReturns(orders)).toEqual([false, false, false]);

    const { container } = render(
      <DailyReportTable
        orders={orders}
        summary={{ ...emptyDailyReportTotals('2026-12-01'), orders }}
        selectedDate="2026-12-01"
        selectedPaymentMethod="all"
        availableDates={[]}
        onSelectDate={() => {}}
      />,
    );

    const rows = Array.from(container.querySelectorAll('tbody tr')).filter((row) => row.querySelectorAll('td').length > 1);
    expect(rows).toHaveLength(3);
    for (const row of rows) {
      expect(row).not.toHaveAttribute('data-attached-return');
      expect(row.textContent).not.toContain('└');
    }
  });
});

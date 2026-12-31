import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { downloadExport } from '@/services/export/downloadExport';
import { checkoutService, customerService, locationService, productService, systemService } from '@/services';
import { useSessionStore } from '@/store/sessionStore';
import { useUiStore } from '@/store/uiStore';
import { taipeiToday } from '@/utils/date';
import { businessDateBounds } from '@/features/inventory/hooks/useInventoryLogs';
import { businessDateQuery } from '@/features/reports/hooks/useDailyReport';
import type { InventoryLocationDto } from '@/types/inventory';
import type { StoreDto } from '@/types/system';
import type { ISystemService } from '@/services/interfaces/ISystemService';
import type { StoreProductQuery } from '@/types/system';
import { ReportsPage } from '@/features/reports/ReportsPage';
import { InventoryPage } from '@/features/inventory/InventoryPage';
import { CustomersPage } from '@/features/customers/CustomersPage';
import { StoreProductListPanel } from '@/features/settings/components/StoreProductListPanel';
import {
  downloadPointsRedemptionCsv,
  downloadPointsRedemptionDetailCsv,
} from '@/features/reports/pointsRedemptionExport';
import type { CheckoutOrder } from '@/types/checkout';
import { stubDailyReportApis } from '@/features/reports/test/stubDailyReportApis';

vi.mock('@/services/export/downloadExport', () => ({
  downloadExport: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/features/reports/pointsRedemptionExport', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/reports/pointsRedemptionExport')>();
  return {
    ...actual,
    downloadPointsRedemptionCsv: vi.fn(),
    downloadPointsRedemptionDetailCsv: vi.fn(),
  };
});

const store = (name: string) => ({ name }) as StoreDto;

function lastParams(): Record<string, unknown> {
  const call = vi.mocked(downloadExport).mock.calls.at(-1);
  return (call?.[1] ?? {}) as Record<string, unknown>;
}

describe('per-page CSV export buttons', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.mocked(downloadExport).mockReset();
    vi.mocked(downloadExport).mockResolvedValue(undefined);
    useSessionStore.setState({ storeName: '', userRole: 'staff' });
    useUiStore.setState({ inventorySubTab: 'products', inventoryLogProduct: null, activeTab: 'inventory' });
  });

  it('exports the daily report orders and order lines for the current store and date', async () => {
    const user = userEvent.setup();
    useSessionStore.setState({ storeName: '奇可門市', userRole: 'staff' });
    vi.spyOn(systemService, 'listStoreChoices').mockResolvedValue([store('奇可門市'), store('台南快閃店')]);
    vi.spyOn(systemService, 'listCashierChoices').mockResolvedValue([
      { id: 'acct-clerk', email: 'clerk@example.com' },
      { id: 'acct-lead', email: 'lead@example.com' },
    ]);
    vi.spyOn(checkoutService, 'getOrderHistory').mockResolvedValue([]);
    vi.spyOn(checkoutService, 'getRecentOrders').mockResolvedValue([]);

    render(<ReportsPage />);
    expect(await screen.findByRole('button', { name: '匯出明細' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '匯出日報' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '匯出訂單' })).toBeNull();
    const day = businessDateQuery(taipeiToday());
    await user.click(screen.getByTestId('export-orders'));
    expect(downloadExport).toHaveBeenLastCalledWith(
      '/checkout/orders/export',
      { ...day, storeName: ['奇可門市'] },
      'orders.csv'
    );

    expect(screen.queryByTestId('export-order-details')).toBeNull();

    await user.click(screen.getByTestId('export-daily-report'));
    expect(downloadExport).toHaveBeenLastCalledWith(
      '/checkout/reports/daily/export',
      { ...day, storeName: ['奇可門市'] },
      'daily-report.csv'
    );
    await user.click(screen.getByRole('button', { name: '所有付款方式' }));
    await user.click(screen.getByRole('button', { name: '現金支付' }));
    await user.click(screen.getByTestId('export-daily-report'));
    expect(lastParams()).toMatchObject({ businessDate: day?.businessDate, paymentMethod: ['cash'] });
    expect(lastParams().startDate).toBeUndefined();

    // 預設只選登入門市；按「所有門市」改成全選，再按一次仍是全選，不會變成全空。
    await user.click(screen.getByRole('button', { name: '所有門市' }));
    await user.click(screen.getByTestId('export-orders'));
    expect(lastParams().storeName).toBeUndefined();
    expect(lastParams().detail).toBeUndefined();
    await user.click(screen.getByRole('button', { name: '所有門市' }));
    await user.click(screen.getByTestId('export-orders'));
    expect(lastParams().storeName).toBeUndefined();

    await user.click(screen.getByRole('button', { name: '所有收銀員' }));
    await user.click(await screen.findByRole('button', { name: 'clerk@example.com' }));
    await user.click(screen.getByTestId('export-orders'));
    expect(lastParams().cashierId).toEqual(['acct-clerk']);
    await user.click(screen.getByTestId('export-daily-report'));
    expect(lastParams().cashierId).toEqual(['acct-clerk']);

    await user.click(screen.getByRole('button', { name: '月報表' }));
    await user.click(screen.getByTestId('export-monthly-report'));
    expect(downloadExport).toHaveBeenLastCalledWith(
      '/checkout/reports/monthly/export',
      expect.objectContaining({ cashierId: ['acct-clerk'], month: expect.any(String) }),
      'monthly-report.csv',
    );
  });

  it('exports the points redemption report on the points tabs, not the sales report', async () => {
    const user = userEvent.setup();
    useSessionStore.setState({ storeName: '' });
    useUiStore.setState({ reportsSubTab: 'daily' });
    vi.spyOn(systemService, 'listStoreChoices').mockResolvedValue([store('奇可門市'), store('線上網購')]);
    vi.spyOn(systemService, 'listCashierChoices').mockResolvedValue([
      { id: 'staff-fay', email: 'fay@example.com', name: 'Fay' },
      { id: 'staff-martin', email: 'martin@example.com', name: 'Martin' },
    ]);
    const createdAt = new Date().toISOString();
    const pointsOrder = {
      id: 'sale',
      orderNumber: 'SO-sale',
      cashierId: 'staff-fay',
      cashierName: 'Fay',
      status: 'completed',
      items: [
        {
          id: 'oi-sale-0',
          productId: 'prd-a',
          sku: 'SKU-PTS-A',
          name: '車A',
          quantity: 2,
          originalPrice: 500,
          unitPrice: 140,
          subtotal: 280,
          isManualPrice: false,
          pointsDiscountApplied: true,
        },
      ],
      itemsSubtotal: 280,
      discountAmount: 0,
      shippingFee: 0,
      totalAmount: 280,
      payments: [{ type: 'cash', name: '現金', amount: 280 }],
      branchId: '奇可門市',
      branchName: '奇可門市',
      createdAt,
      updatedAt: createdAt,
    } as CheckoutOrder;
    const stubs = stubDailyReportApis([pointsOrder]);
    const history = vi.spyOn(checkoutService, 'getOrderHistory').mockResolvedValue([pointsOrder]);

    render(<ReportsPage />);
    await screen.findByText('SO-sale');
    await user.click(screen.getByRole('button', { name: '點數兌換日報表' }));
    expect(screen.getByRole('heading', { name: '營運報表' })).toBeInTheDocument();
    expect(screen.getByTestId('export-points-daily-report')).toBeInTheDocument();
    expect(screen.getByTestId('export-points-detail')).toBeInTheDocument();
    expect(screen.queryByTestId('export-daily-report')).toBeNull();
    expect(screen.queryByTestId('export-orders')).toBeNull();

    vi.mocked(downloadExport).mockClear();
    vi.mocked(downloadPointsRedemptionCsv).mockClear();
    vi.mocked(downloadPointsRedemptionDetailCsv).mockClear();
    await user.click(screen.getByTestId('export-points-detail'));
    await waitFor(() => expect(downloadPointsRedemptionDetailCsv).toHaveBeenCalledTimes(1));
    expect(downloadExport).not.toHaveBeenCalled();
    expect(history).toHaveBeenCalledWith(expect.objectContaining({ businessDate: taipeiToday() }));
    expect(downloadPointsRedemptionDetailCsv).toHaveBeenLastCalledWith(
      [pointsOrder],
      expect.objectContaining({
        periodKind: 'day',
        periodLabel: taipeiToday(),
      }),
    );

    await user.click(screen.getByTestId('export-points-daily-report'));
    expect(downloadExport).not.toHaveBeenCalled();
    expect(downloadPointsRedemptionCsv).toHaveBeenCalledTimes(1);
    expect(downloadPointsRedemptionCsv).toHaveBeenLastCalledWith(
      expect.objectContaining({
        redeemedQuantity: 2,
        redeemedDiscountAmount: 720,
        items: [expect.objectContaining({ sku: 'SKU-PTS-A', quantity: 2 })],
      }),
      expect.objectContaining({
        periodKind: 'day',
        periodLabel: taipeiToday(),
        storeLabel: '所有門市',
        paymentLabel: '所有付款方式',
        cashierLabel: '所有收銀員',
      }),
    );

    const paymentTabs = screen.getByTestId('report-payment-tabs');
    await user.click(within(paymentTabs).getByRole('button', { name: '所有付款方式' }));
    await user.click(within(paymentTabs).getByRole('button', { name: '現金支付' }));
    await waitFor(() =>
      expect(screen.getByTestId('points-redemption-redeemed-quantity')).toHaveTextContent('2'),
    );
    await user.click(screen.getByTestId('export-points-daily-report'));
    expect(downloadPointsRedemptionCsv).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ paymentLabel: '現金支付' }),
    );

    await user.click(screen.getByRole('button', { name: '點數兌換月報表' }));
    expect(screen.getByRole('heading', { name: '營運報表' })).toBeInTheDocument();
    expect(screen.getByTestId('export-points-monthly-report')).toBeInTheDocument();
    expect(screen.queryByTestId('export-monthly-report')).toBeNull();
    await user.click(screen.getByTestId('export-points-monthly-report'));
    expect(downloadExport).not.toHaveBeenCalled();
    expect(downloadPointsRedemptionCsv).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({
        periodKind: 'month',
        periodLabel: expect.any(String),
        paymentLabel: '現金支付',
      }),
    );
    await user.click(screen.getByTestId('export-points-detail'));
    await waitFor(() =>
      expect(history).toHaveBeenLastCalledWith(expect.objectContaining({ month: expect.any(String), paymentMethod: ['cash'] })),
    );
    expect(stubs.pages).toHaveBeenCalled();
    expect(downloadExport).not.toHaveBeenCalled();
  });

  it('exports product stock with the store scope, low-stock filter, and search', async () => {
    const user = userEvent.setup();
    useSessionStore.setState({ storeName: '奇可門市', userRole: 'staff' });
    vi.spyOn(productService, 'searchProductPage').mockResolvedValue({ items: [], page: 1, pageSize: 50, total: 0 });
    vi.spyOn(locationService, 'getLocations').mockResolvedValue([
      {
        id: 'wh',
        name: '後方倉庫',
        displayOrder: 2,
        storeNames: [],
        returnedStoreNames: [],
        preorderStoreNames: [],
      } as InventoryLocationDto,
    ]);
    vi.spyOn(systemService, 'listStoreChoices').mockResolvedValue([store('奇可門市'), store('台南快閃店')]);

    render(<InventoryPage />);
    await screen.findByPlaceholderText('掃描或輸入條碼...');
    await user.selectOptions(screen.getByRole('combobox', { name: '庫存狀況' }), 'STORE_LOW');
    await user.click(screen.getByRole('button', { name: '文字搜尋' }));
    const search = screen.getByPlaceholderText('搜尋貨號 / 車型品名 / 廠牌...');
    await user.type(search, 'GT');
    await waitFor(() => expect(productService.searchProductPage).toHaveBeenCalledWith(expect.objectContaining({ keyword: 'GT' })));

    await user.click(screen.getByTestId('export-products'));
    expect(downloadExport).toHaveBeenLastCalledWith(
      '/products/export',
      expect.objectContaining({ keyword: 'GT', loginStoreQuantityMax: 2 }),
      'products.csv'
    );
    expect(lastParams().storeName).toBeUndefined();
    expect(lastParams().allProducts).toBeUndefined();
    expect(lastParams().page).toBeUndefined();

    await user.click(screen.getByRole('button', { name: '全部商品' }));
    await user.click(screen.getByTestId('export-products'));
    expect(lastParams().allProducts).toBe(true);
  });

  it('exports inventory logs with type, includeCheckout, and the other filters', async () => {
    const user = userEvent.setup();
    useSessionStore.setState({ storeName: '奇可門市', userRole: 'staff' });
    vi.spyOn(productService, 'searchProductPage').mockResolvedValue({ items: [], page: 1, pageSize: 50, total: 0 });
    vi.spyOn(productService, 'searchInventoryLogs').mockResolvedValue({ items: [], page: 1, pageSize: 20, total: 0 });
    vi.spyOn(locationService, 'getLocations').mockResolvedValue([]);
    vi.spyOn(systemService, 'listStoreChoices').mockResolvedValue([store('奇可門市')]);

    render(<InventoryPage />);
    await user.click(screen.getByRole('button', { name: '庫存異動紀錄' }));
    await screen.findByRole('checkbox', { name: '含銷售 / 退貨' });
    await user.click(screen.getByTestId('export-inventory-logs'));
    expect(lastParams().includeCheckout).toBe(false);
    expect(lastParams().category).toBeUndefined();
    expect(lastParams().startBusinessDate).toBeUndefined();

    await user.click(screen.getByRole('checkbox', { name: '含銷售 / 退貨' }));
    await user.click(screen.getByRole('button', { name: '進貨單' }));
    await user.click(screen.getByRole('button', { name: '今天' }));
    await waitFor(() =>
      expect(productService.searchInventoryLogs).toHaveBeenCalledWith(
        expect.objectContaining({ category: 'receipt', storeName: '奇可門市' })
      )
    );

    await user.click(screen.getByTestId('export-inventory-logs'));
    const today = taipeiToday();
    expect(downloadExport).toHaveBeenLastCalledWith(
      '/inventory/logs/export',
      {
        category: 'receipt',
        includeCheckout: undefined,
        storeName: '奇可門市',
        locationId: undefined,
        productId: undefined,
        keyword: undefined,
        ...businessDateBounds(today, today),
      },
      'inventory-logs.csv'
    );
    expect(lastParams().startDate).toBeUndefined();
  });

  it('exports customers with the applied search', async () => {
    const user = userEvent.setup();
    vi.spyOn(customerService, 'searchCustomers').mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 20 });
    render(<CustomersPage />);
    await user.type(screen.getByPlaceholderText('電話、姓名或信箱...'), '王');
    await waitFor(() =>
      expect(customerService.searchCustomers).toHaveBeenCalledWith(expect.objectContaining({ keyword: '王' }))
    );
    await user.click(screen.getByTestId('export-customers'));
    expect(downloadExport).toHaveBeenLastCalledWith('/customers/export', { keyword: '王' }, 'customers.csv');
    expect(lastParams().vipTier).toBeUndefined();
  });

  it('exports the store product list next to import, with search and list filter', async () => {
    const user = userEvent.setup();
    const service = {
      listStoreChoices: vi.fn(async () => [store('台南快閃店')]),
      listStoreProducts: vi.fn(async (_name: string, _query: StoreProductQuery) => ({
        storeName: '台南快閃店',
        productScope: 'list' as const,
        listedTotal: 0,
        items: [],
        page: 1,
        pageSize: 50,
        total: 0,
      })),
    };
    render(
      <StoreProductListPanel currentStoreName="台南快閃店" service={service as unknown as ISystemService} />
    );
    await screen.findByRole('button', { name: '從 Excel 匯入' });
    await user.selectOptions(screen.getByLabelText('清單篩選'), 'in');
    await user.click(screen.getByRole('button', { name: '文字搜尋' }));
    await user.type(screen.getByLabelText('搜尋商品'), 'QA');
    await waitFor(() =>
      expect(service.listStoreProducts).toHaveBeenCalledWith(
        '台南快閃店',
        expect.objectContaining({ keyword: 'QA', inList: true })
      )
    );
    await user.click(screen.getByTestId('export-store-products'));
    expect(downloadExport).toHaveBeenLastCalledWith(
      `/system/stores/${encodeURIComponent('台南快閃店')}/products/export`,
      { keyword: 'QA', inList: true },
      'store-products.csv'
    );
  });
});

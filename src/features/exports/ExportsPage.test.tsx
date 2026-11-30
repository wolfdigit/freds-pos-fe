import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { downloadExport } from '@/services/export/downloadExport';
import { systemService } from '@/services';
import { useSessionStore } from '@/store/sessionStore';
import { businessDateBounds } from '@/features/inventory/hooks/useInventoryLogs';
import { SettingsPage } from '@/features/settings/SettingsPage';
import { locationService } from '@/services';
import { useUiStore } from '@/store/uiStore';
import { getHashFromState, getStateFromHash } from '@/utils/hashRouter';
import type { StoreDto } from '@/types/system';
import { ExportsPage } from './ExportsPage';

vi.mock('@/services/export/downloadExport', () => ({
  downloadExport: vi.fn().mockResolvedValue(undefined),
}));

const store = (name: string) => ({ name }) as StoreDto;

function lastCall() {
  const call = vi.mocked(downloadExport).mock.calls.at(-1);
  return { path: call?.[0], params: (call?.[1] ?? {}) as Record<string, unknown>, filename: call?.[2] };
}

describe('資料匯出 page', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.mocked(downloadExport).mockReset();
    vi.mocked(downloadExport).mockResolvedValue(undefined);
    useSessionStore.setState({ storeName: '', userRole: 'staff' });
  });

  it('lists every export for staff and calls the list export path with that card’s filters', async () => {
    const user = userEvent.setup();
    useSessionStore.setState({ storeName: '奇可門市', userRole: 'staff' });
    vi.spyOn(systemService, 'listStoreChoices').mockResolvedValue([store('奇可門市'), store('台南快閃店')]);

    render(<ExportsPage />);

    const titles = ['銷售訂單', '訂單明細', '商品庫存', '庫存異動紀錄', '每日報表', '會員清單', '門市商品清單'];
    for (const title of titles) {
      expect(screen.getByRole('heading', { name: title })).toBeInTheDocument();
    }

    await waitFor(() => expect(screen.getByLabelText('銷售訂單 門市')).toHaveTextContent('台南快閃店'));
    await user.selectOptions(screen.getByLabelText('銷售訂單 門市'), '台南快閃店');
    fireEvent.change(screen.getByLabelText('銷售訂單 營業日'), { target: { value: '2026-11-01' } });
    await user.click(screen.getByTestId('export-hub-orders'));
    expect(lastCall()).toMatchObject({
      path: '/checkout/orders/export',
      params: { storeName: '台南快閃店', businessDate: '2026-11-01' },
      filename: 'orders.csv',
    });
    expect(lastCall().params.detail).toBeUndefined();
    expect(lastCall().params.startDate).toBeUndefined();

    await user.click(screen.getByTestId('export-hub-order-details'));
    expect(lastCall().path).toBe('/checkout/orders/export');
    expect(lastCall().params.detail).toBe(true);
    expect(lastCall().params.storeName).toBe('奇可門市');

    await user.selectOptions(screen.getByLabelText('商品庫存 門市'), 'all');
    await user.click(screen.getByTestId('export-hub-products'));
    expect(lastCall()).toMatchObject({
      path: '/products/export',
      params: { allProducts: true },
      filename: 'products.csv',
    });

    await user.click(screen.getByTestId('export-hub-inventory-logs'));
    expect(lastCall().params.includeCheckout).toBe(false);

    fireEvent.change(screen.getByLabelText('庫存異動紀錄 起始日期'), { target: { value: '2026-11-01' } });
    fireEvent.change(screen.getByLabelText('庫存異動紀錄 結束日期'), { target: { value: '2026-11-02' } });
    await user.click(screen.getByLabelText('含銷售 / 退貨'));
    await user.selectOptions(screen.getByLabelText('異動類型'), 'adjustment');
    expect(screen.queryByLabelText('含銷售 / 退貨')).toBeNull();
    await user.selectOptions(screen.getByLabelText('庫存異動紀錄 門市'), '');
    await user.click(screen.getByTestId('export-hub-inventory-logs'));
    expect(lastCall().path).toBe('/inventory/logs/export');
    expect(lastCall().params).toMatchObject({
      category: 'adjustment',
      ...businessDateBounds('2026-11-01', '2026-11-02'),
    });
    expect(lastCall().params.includeCheckout).toBeUndefined();
    expect(lastCall().params.startDate).toBeUndefined();
    expect(lastCall().params.storeName).toBeUndefined();

    await user.selectOptions(screen.getByLabelText('每日報表 門市'), '');
    await user.selectOptions(screen.getByLabelText('每日報表 付款方式'), 'line_pay');
    fireEvent.change(screen.getByLabelText('每日報表 營業日'), { target: { value: '2026-11-30' } });
    await user.click(screen.getByTestId('export-hub-daily-report'));
    expect(lastCall()).toMatchObject({
      path: '/checkout/reports/daily/export',
      params: { businessDate: '2026-11-30', paymentMethod: 'line_pay' },
      filename: 'daily-report.csv',
    });
    expect(lastCall().params.storeName).toBeUndefined();

    await user.type(screen.getByLabelText('會員搜尋'), '0912');
    await user.selectOptions(screen.getByLabelText('會員等級'), 'watch');
    await user.click(screen.getByTestId('export-hub-customers'));
    expect(lastCall()).toMatchObject({
      path: '/customers/export',
      params: { keyword: '0912', vipTier: 'watch' },
      filename: 'customers.csv',
    });

    await user.selectOptions(screen.getByLabelText('門市商品清單 門市'), '台南快閃店');
    await user.click(screen.getByTestId('export-hub-store-products'));
    expect(lastCall().path).toBe(`/system/stores/${encodeURIComponent('台南快閃店')}/products/export`);
    expect(lastCall().filename).toBe('store-products.csv');
  });

  it('hides every export when the account cannot use business lists', () => {
    useSessionStore.setState({ storeName: '奇可門市', userRole: '' });
    render(<ExportsPage />);
    expect(screen.getByText('目前的帳號不能匯出這些資料。')).toBeInTheDocument();
    expect(screen.queryByTestId('export-hub-orders')).toBeNull();
  });

  it('puts 資料匯出 on the settings tabs for staff and redirects #/exports', async () => {
    const user = userEvent.setup();
    useSessionStore.setState({ storeName: '奇可門市', userRole: 'staff' });
    vi.spyOn(locationService, 'getLocations').mockResolvedValue([]);
    vi.spyOn(locationService, 'getStockSummary').mockResolvedValue([]);
    vi.spyOn(systemService, 'getStores').mockResolvedValue([]);
    vi.spyOn(systemService, 'listStoreChoices').mockResolvedValue([store('奇可門市')]);
    useUiStore.setState({ activeTab: 'settings', settingsSection: null });

    render(<SettingsPage />);
    const tab = screen.getByRole('button', { name: '資料匯出' });
    await user.click(tab);
    expect(await screen.findByTestId('settings-exports')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '銷售訂單' })).toBeInTheDocument();
    expect(useUiStore.getState().settingsSection).toBe('exports');

    useSessionStore.setState({ userRole: '' });
    await waitFor(() => expect(screen.queryByRole('button', { name: '資料匯出' })).toBeNull());

    expect(getStateFromHash('#/exports')).toMatchObject({ activeTab: 'settings', settingsSection: 'exports' });
    expect(getStateFromHash('#/settings/exports').settingsSection).toBe('exports');
    expect(getHashFromState('settings', null, 'products', 'exports')).toBe('#/settings/exports');
  });
});

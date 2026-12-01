import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { downloadExport } from '@/services/export/downloadExport';
import { ExportCsvButton } from './ExportCsvButton';

vi.mock('@/services/export/downloadExport', () => ({
  downloadExport: vi.fn().mockResolvedValue(undefined),
}));

describe('ExportCsvButton', () => {
  beforeEach(() => {
    vi.mocked(downloadExport).mockReset();
    vi.mocked(downloadExport).mockResolvedValue(undefined);
  });

  it('shows a spinner on the button while the download is in flight', async () => {
    let finish: () => void = () => undefined;
    vi.mocked(downloadExport).mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        })
    );
    const user = userEvent.setup();
    render(<ExportCsvButton path="/products/export" params={{ keyword: 'GT' }} fallbackFilename="products.csv" />);
    await user.click(screen.getByRole('button', { name: /匯出 CSV/ }));
    expect(screen.getByRole('status', { name: '載入中' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /匯出 CSV/ })).toBeDisabled();
    finish();
    await waitFor(() => expect(screen.getByRole('button', { name: /匯出 CSV/ })).toBeEnabled());
    expect(downloadExport).toHaveBeenCalledWith('/products/export', { keyword: 'GT' }, 'products.csv');
  });
});

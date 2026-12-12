import { useState } from 'react';
import { Button } from '@/components/common/Button';
import { downloadExport, type ExportParams } from '@/services/export/downloadExport';

interface ExportCsvButtonProps {
  /** Export path, already including `/export`. Required unless `onExport` is set. */
  path?: string;
  params?: ExportParams;
  fallbackFilename: string;
  /** 自訂匯出（例如畫面上已載入的點數兌換報表）。有給時就不打 API。 */
  onExport?: () => void | Promise<void>;
  label?: string;
  testId?: string;
  disabled?: boolean;
  className?: string;
  size?: 'sm' | 'md' | 'lg';
}

/** Toolbar button that downloads one CSV export. Spinner stays on the button until the file starts. */
export function ExportCsvButton({
  path,
  params,
  fallbackFilename,
  onExport,
  label = '匯出 CSV',
  testId,
  disabled,
  className,
  size = 'sm',
}: ExportCsvButtonProps) {
  const [loading, setLoading] = useState(false);

  const onClick = () => {
    if (loading || disabled) return;
    setLoading(true);
    const run = onExport
      ? Promise.resolve(onExport())
      : downloadExport(path ?? '/', params, fallbackFilename);
    void run.finally(() => setLoading(false));
  };

  return (
    <Button
      type="button"
      variant="secondary"
      size={size}
      className={className}
      loading={loading}
      disabled={disabled}
      onClick={onClick}
      data-testid={testId}
    >
      {label}
    </Button>
  );
}

import { useState } from 'react';
import { Button } from '@/components/common/Button';
import { downloadExport, type ExportParams } from '@/services/export/downloadExport';

interface ExportCsvButtonProps {
  /** Export path, already including `/export`. */
  path: string;
  params?: ExportParams;
  fallbackFilename: string;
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
    void downloadExport(path, params, fallbackFilename).finally(() => setLoading(false));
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

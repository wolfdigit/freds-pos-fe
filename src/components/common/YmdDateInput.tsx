import type { InputHTMLAttributes } from 'react';

type YmdDateInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'value'> & {
  value: string;
  /** datetime-local 仍以 yyyy-mm-dd 開頭，後面帶上時分。 */
  kind?: 'date' | 'datetime-local';
};

/** 原生日期框跟系統語系走，這裡把文字蓋成 yyyy-mm-dd，日曆按鈕維持可用。 */
export function YmdDateInput({ value, kind = 'date', className = '', ...props }: YmdDateInputProps) {
  const shown = kind === 'datetime-local' ? value.replace('T', ' ').slice(0, 16) : value;
  const stretch = className.includes('w-full');
  const textSize = className.includes('text-sm') ? 'text-sm' : 'text-xs';
  return (
    <span className={`relative inline-block align-middle ${stretch ? 'w-full' : ''}`}>
      <input
        {...props}
        type={kind === 'datetime-local' ? 'datetime-local' : 'date'}
        lang="en-CA"
        value={value}
        className={`ymd-date ${className}`}
      />
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute inset-y-0 left-2 right-7 flex items-center truncate font-mono ${textSize} ${shown ? 'text-zinc-100' : 'text-zinc-500'}`}
      >
        {shown || (kind === 'datetime-local' ? 'yyyy-mm-dd hh:mm' : 'yyyy-mm-dd')}
      </span>
    </span>
  );
}

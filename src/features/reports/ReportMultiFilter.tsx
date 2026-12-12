import { isAllOn, isItemOn, toggleAll, toggleOne, type MultiSelection } from './reportMultiFilter';

export interface ReportFilterOption {
  id: string;
  label: string;
}

interface ReportMultiFilterProps {
  testId: string;
  title: string;
  allLabel: string;
  options: readonly ReportFilterOption[];
  selection: MultiSelection;
  onChange: (next: MultiSelection) => void;
}

const chipClass = (on: boolean) =>
  `flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-2 py-0.5 text-xs font-medium transition-all ${
    on
      ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/50 shadow-sm font-semibold'
      : 'bg-zinc-950/80 text-zinc-400 border border-zinc-800 hover:border-zinc-700 hover:text-zinc-200'
  }`;

/** 報表的複選列。第一個按鈕全選，其餘按鈕各自開關；不會變成全空。 */
export function ReportMultiFilter({ testId, title, allLabel, options, selection, onChange }: ReportMultiFilterProps) {
  const ids = options.map((option) => option.id);
  const allOn = isAllOn(selection, ids);
  return (
    <div className="flex flex-wrap items-center gap-2" data-testid={testId}>
      <span className="flex shrink-0 items-center gap-1 whitespace-nowrap text-xs font-semibold text-zinc-400">
        {title}
      </span>
      <div className="flex flex-wrap gap-1.5">
        <button type="button" aria-pressed={allOn} onClick={() => onChange(toggleAll(selection, ids))} className={chipClass(allOn)}>
          <span>{allLabel}</span>
        </button>
        {options.map((option) => {
          const on = isItemOn(selection, option.id, ids);
          return (
            <button
              key={option.id}
              type="button"
              aria-pressed={on}
              onClick={() => onChange(toggleOne(selection, option.id, ids))}
              className={chipClass(on)}
            >
              <span>{option.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

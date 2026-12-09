import { useEffect, useState } from 'react';
import { Calendar, X } from 'lucide-react';
import {
  formatDateRangeLabel,
  getPresetDateBounds,
  inferDatePreset,
  type DateRangePreset,
} from '../lib/dateRange';

export interface DateRangeFilterToolbarProps {
  dateFrom: string;
  dateTo: string;
  onChange: (dateFrom: string, dateTo: string) => void;
  scopeLabel?: string;
  filteredCount?: number;
  totalCount?: number;
  disabled?: boolean;
  disabledReason?: string;
  compact?: boolean;
  className?: string;
}

const PRESET_OPTIONS: Array<{ key: DateRangePreset; label: string }> = [
  { key: 'all', label: 'All' },
  { key: 'today', label: 'Today' },
  { key: 'week', label: 'This Week' },
  { key: 'month', label: 'This Month' },
  { key: 'custom', label: 'Custom' },
];

export function DateRangeFilterToolbar({
  dateFrom,
  dateTo,
  onChange,
  scopeLabel,
  filteredCount,
  totalCount,
  disabled = false,
  disabledReason,
  compact = false,
  className = '',
}: DateRangeFilterToolbarProps) {
  const inferred = inferDatePreset(dateFrom, dateTo);
  const [customOpen, setCustomOpen] = useState(inferred === 'custom');

  useEffect(() => {
    if (inferred === 'custom') {
      setCustomOpen(true);
    } else if (inferred === 'today' || inferred === 'week' || inferred === 'month') {
      setCustomOpen(false);
    }
  }, [inferred]);

  const activePreset: DateRangePreset =
    customOpen && inferred === 'all' ? 'custom' : inferred;

  const isFiltered = Boolean(dateFrom || dateTo);

  const handlePresetClick = (preset: DateRangePreset) => {
    if (disabled) return;
    if (preset === 'custom') {
      setCustomOpen(true);
      return;
    }
    setCustomOpen(false);
    const bounds = getPresetDateBounds(preset);
    onChange(bounds.dateFrom, bounds.dateTo);
  };

  const handleFromChange = (nextFrom: string) => {
    setCustomOpen(true);
    if (dateTo && nextFrom && nextFrom > dateTo) {
      onChange(nextFrom, nextFrom);
      return;
    }
    onChange(nextFrom, dateTo);
  };

  const handleToChange = (nextTo: string) => {
    setCustomOpen(true);
    if (dateFrom && nextTo && nextTo < dateFrom) {
      onChange(nextTo, nextTo);
      return;
    }
    onChange(dateFrom, nextTo);
  };

  const handleClear = () => {
    setCustomOpen(false);
    onChange('', '');
  };

  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-2.5 ${
        compact
          ? ''
          : 'rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-3.5 py-2.5'
      } ${className}`}
    >
      <div className="flex flex-wrap items-center gap-2.5 min-w-0">
        <div className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-500 dark:text-zinc-400 whitespace-nowrap shrink-0">
          <Calendar className="w-3.5 h-3.5 text-orange-600 dark:text-orange-400 shrink-0" />
          <span>{scopeLabel ? `${scopeLabel}` : 'Date Range'}</span>
        </div>

        <div
          role="group"
          aria-label="Quick date range presets"
          className="inline-flex flex-wrap items-center gap-0.5 rounded-lg bg-zinc-100 dark:bg-zinc-950/70 border border-zinc-200 dark:border-zinc-800 p-0.5"
        >
          {PRESET_OPTIONS.map((option) => {
            const active = activePreset === option.key;
            return (
              <button
                key={option.key}
                type="button"
                disabled={disabled}
                onClick={() => handlePresetClick(option.key)}
                className={`px-2.5 py-1 rounded-md text-xs transition-colors whitespace-nowrap shrink-0 ${
                  disabled ? 'opacity-50 cursor-not-allowed' : ''
                } ${
                  active
                    ? 'bg-orange-600 text-white font-semibold shadow-xs'
                    : 'text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-white/70 dark:hover:bg-zinc-800/70 font-medium'
                }`}
              >
                {option.label}
              </button>
            );
          })}
        </div>

        {(customOpen || activePreset === 'custom') && !disabled && (
          <div className="flex flex-wrap items-center gap-1.5">
            <label className="inline-flex items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400 whitespace-nowrap">
              <span>From</span>
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => handleFromChange(e.target.value)}
                aria-label="Filter from date"
                className="px-2 py-1 text-xs font-mono tabular-nums rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-zinc-800 dark:text-zinc-200 focus:outline-none focus:ring-2 focus:ring-orange-500/30 focus:border-orange-500"
              />
            </label>
            <label className="inline-flex items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400 whitespace-nowrap">
              <span>To</span>
              <input
                type="date"
                value={dateTo}
                onChange={(e) => handleToChange(e.target.value)}
                aria-label="Filter to date"
                className="px-2 py-1 text-xs font-mono tabular-nums rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-zinc-800 dark:text-zinc-200 focus:outline-none focus:ring-2 focus:ring-orange-500/30 focus:border-orange-500"
              />
            </label>
          </div>
        )}
      </div>

      <div className="flex items-center gap-3 text-xs text-zinc-500 dark:text-zinc-400 tabular-nums whitespace-nowrap shrink-0">
        {disabled && disabledReason ? (
          <span className="text-zinc-400 dark:text-zinc-500">{disabledReason}</span>
        ) : (
          <>
            <span className="font-mono text-[11px] text-zinc-600 dark:text-zinc-300">
              {formatDateRangeLabel(dateFrom, dateTo)}
            </span>
            {typeof filteredCount === 'number' && typeof totalCount === 'number' && (
              <span>
                <span className="text-zinc-300 dark:text-zinc-700 mr-2">·</span>
                <span className="font-mono font-semibold text-zinc-800 dark:text-zinc-200">
                  {filteredCount}
                </span>
                <span> / {totalCount} records</span>
              </span>
            )}
            {isFiltered && (
              <button
                type="button"
                onClick={handleClear}
                className="inline-flex items-center gap-1 text-xs font-medium text-orange-700 dark:text-orange-400 hover:underline whitespace-nowrap shrink-0"
              >
                <X className="w-3.5 h-3.5" />
                <span>Clear</span>
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}

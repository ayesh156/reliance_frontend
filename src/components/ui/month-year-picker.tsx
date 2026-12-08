import React, { useState, useRef, useEffect } from 'react';
import { Calendar, ChevronLeft, ChevronRight, ChevronDown } from 'lucide-react';
import { cn } from '../../lib/utils';

const MONTH_SHORT = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

const MONTH_FULL = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export interface MonthYearPickerProps {
  month: number;
  year: number;
  onChange: (month: number, year: number) => void;
  minYear?: number;
  maxYear?: number;
  dark?: boolean;
  className?: string;
}

export const MonthYearPicker: React.FC<MonthYearPickerProps> = ({
  month,
  year,
  onChange,
  minYear = 2020,
  maxYear = 2035,
  dark = false,
  className,
}) => {
  const [open, setOpen] = useState(false);
  const [viewYear, setViewYear] = useState(year);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setViewYear(year);
  }, [year]);

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const label = `${MONTH_FULL[Math.max(0, Math.min(11, month - 1))]} ${year}`;

  return (
    <div ref={containerRef} className={cn('relative inline-block', className)}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={cn(
          'h-9 px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-2 transition-all shadow-2xs cursor-pointer select-none',
          dark
            ? 'bg-zinc-950 border-zinc-800 text-zinc-100 hover:border-zinc-700 hover:bg-zinc-900'
            : 'bg-white border-slate-200 text-slate-800 hover:border-slate-300 hover:bg-slate-50/70',
          open && 'ring-2 ring-indigo-500/40 border-indigo-500'
        )}
        aria-label="Select Month and Year"
      >
        <Calendar className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
        <span>{label}</span>
        <ChevronDown className={cn('w-3.5 h-3.5 text-slate-400 transition-transform duration-150', open && 'rotate-180')} />
      </button>

      {open && (
        <div
          className={cn(
            'absolute left-0 mt-1.5 z-50 w-64 rounded-2xl border p-3 shadow-xl animate-in fade-in-0 zoom-in-95 duration-150',
            dark ? 'bg-zinc-900 border-zinc-800 text-zinc-100' : 'bg-white border-slate-200 text-slate-900'
          )}
        >
          {/* Year Stepper */}
          <div className="flex items-center justify-between mb-2.5 px-1">
            <button
              type="button"
              disabled={viewYear <= minYear}
              onClick={() => setViewYear((y) => Math.max(minYear, y - 1))}
              className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-zinc-800 disabled:opacity-30 transition-colors cursor-pointer"
              aria-label="Previous Year"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="text-sm font-bold tracking-tight">{viewYear}</span>
            <button
              type="button"
              disabled={viewYear >= maxYear}
              onClick={() => setViewYear((y) => Math.min(maxYear, y + 1))}
              className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-zinc-800 disabled:opacity-30 transition-colors cursor-pointer"
              aria-label="Next Year"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {/* 3x4 Month Grid */}
          <div className="grid grid-cols-3 gap-1.5">
            {MONTH_SHORT.map((mName, idx) => {
              const mNum = idx + 1;
              const isSelected = mNum === month && viewYear === year;
              return (
                <button
                  key={mName}
                  type="button"
                  onClick={() => {
                    onChange(mNum, viewYear);
                    setOpen(false);
                  }}
                  className={cn(
                    'py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer',
                    isSelected
                      ? 'bg-indigo-600 text-white shadow-sm'
                      : dark
                        ? 'text-zinc-300 hover:bg-zinc-800 hover:text-white'
                        : 'text-slate-700 hover:bg-indigo-50 hover:text-indigo-700'
                  )}
                >
                  {mName}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

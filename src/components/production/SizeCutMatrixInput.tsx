import React, { useMemo, useState } from 'react';
import { Layers, RotateCcw, SplitSquareHorizontal } from 'lucide-react';
import { Input } from '../ui/input';
import { Button } from '../ui/button';
import {
  expandSizeRange,
  parseSizeStockJson,
  sortSizeLabels,
  splitTotalAcrossSizes,
  sumSizeBreakdown,
  type SizeBreakdownMap,
} from '../../utils/sizeMatrix';

export interface SizeCutMatrixInputProps {
  /** Variant metadata used to derive the ordered even-step size list */
  variant?: {
    size?: string | null;
    sizeStep?: number | null;
    sizeStockJson?: string | null;
  } | null;
  /** Current per-size cut quantities */
  value?: SizeBreakdownMap | null;
  /** Called whenever any size quantity changes, with cleaned map and computed total */
  onChange: (nextMap: SizeBreakdownMap, totalSum: number) => void;
  /** Optional className */
  className?: string;
}

/**
 * Compact, mobile-responsive Size-Wise Cut Quantities grid for Cutting creation & edit modals.
 * Automatically computes `Total Cut Pieces = sum(sizeBreakdown)` and provides
 * `Distribute Total [input] -> Split` and `Clear` quick controls.
 */
export const SizeCutMatrixInput: React.FC<SizeCutMatrixInputProps> = ({
  variant,
  value,
  onChange,
  className = '',
}) => {
  const [splitInput, setSplitInput] = useState<string>('');

  const sizeList = useMemo(() => {
    if (!variant) return [];
    const entries = parseSizeStockJson(variant.sizeStockJson);
    const base =
      entries.length > 0
        ? entries.map((e) => e.size)
        : variant.size
        ? expandSizeRange(variant.size, variant.sizeStep ?? 2)
        : [];
    const existingKeys = value ? Object.keys(value) : [];
    return sortSizeLabels(Array.from(new Set([...base, ...existingKeys])));
  }, [variant, value]);

  if (sizeList.length === 0) return null;

  const currentMap: SizeBreakdownMap = value || {};
  const totalSum = sumSizeBreakdown(currentMap);

  const handleSizeChange = (sz: string, rawVal: string) => {
    const num = rawVal === '' ? 0 : Math.max(0, parseInt(rawVal, 10) || 0);
    const next: SizeBreakdownMap = { ...currentMap };
    if (num > 0) {
      next[sz] = num;
    } else {
      delete next[sz];
    }
    onChange(next, sumSizeBreakdown(next));
  };

  const handleDistribute = () => {
    const target = Math.max(0, parseInt(splitInput, 10) || 0);
    if (target <= 0) return;
    const next = splitTotalAcrossSizes(sizeList, target);
    onChange(next, sumSizeBreakdown(next));
  };

  const handleClear = () => {
    setSplitInput('');
    onChange({}, 0);
  };

  return (
    <div
      className={`rounded-xl bg-slate-50/90 dark:bg-zinc-900/60 border border-slate-200/80 dark:border-zinc-800 p-3 space-y-2.5 ${className}`}
    >
      {/* Header + Quick Distribute Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-700 dark:text-zinc-200">
          <Layers className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
          <span>Size-Wise Cut Quantities</span>
          <span className="font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded bg-indigo-100/80 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300">
            {totalSum} Pcs
          </span>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          <div className="flex items-center gap-1 bg-white dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 rounded-lg px-1.5 py-0.5">
            <span className="text-[10px] font-semibold text-slate-500 dark:text-zinc-400 whitespace-nowrap">
              Distribute Total
            </span>
            <input
              type="number"
              min={0}
              step={1}
              value={splitInput}
              onChange={(e) => setSplitInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleDistribute();
                }
              }}
              placeholder="e.g. 250"
              className="w-16 h-6 text-center font-mono text-[11px] font-bold bg-transparent text-slate-900 dark:text-white focus:outline-none"
            />
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={handleDistribute}
              disabled={!splitInput || parseInt(splitInput, 10) <= 0}
              className="h-6 px-2 text-[10px] font-bold rounded-md gap-1 cursor-pointer"
            >
              <SplitSquareHorizontal className="w-3 h-3" />
              Split
            </Button>
          </div>

          {totalSum > 0 && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={handleClear}
              className="h-7 px-2 text-[10px] font-semibold text-slate-500 hover:text-rose-600 gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              Clear
            </Button>
          )}
        </div>
      </div>

      {/* Responsive Per-Size Numeric Grid */}
      <div className="grid grid-cols-3 sm:grid-cols-5 md:grid-cols-7 gap-2">
        {sizeList.map((sz) => (
          <div key={sz} className="space-y-1">
            <label className="text-[10px] font-mono font-bold text-slate-600 dark:text-zinc-300 block text-center">
              Size {sz}
            </label>
            <Input
              type="number"
              min={0}
              step={1}
              value={currentMap[sz] || ''}
              onChange={(e) => handleSizeChange(sz, e.target.value)}
              placeholder="0"
              className="h-8 text-center font-mono text-xs font-bold bg-white dark:bg-zinc-950 border-slate-200 dark:border-zinc-800"
            />
          </div>
        ))}
      </div>
    </div>
  );
};

export default SizeCutMatrixInput;

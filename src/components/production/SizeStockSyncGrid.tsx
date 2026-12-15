import React, { useMemo } from 'react';
import { Layers, PackageCheck } from 'lucide-react';
import {
  expandSizeRange,
  parseSizeStockJson,
  sortSizeLabels,
  sumSizeBreakdown,
  type SizeBreakdownMap,
} from '../../utils/sizeMatrix';

export interface SizeStockSyncGridProps {
  /** Target product variant (used to read current warehouse `In Stock: X` per size) */
  variant?: {
    size?: string | null;
    sizeStep?: number | null;
    sizeStockJson?: string | null;
    stock?: number | null;
  } | null;
  /** Cut size breakdown (if present) */
  cutSizeBreakdown?: SizeBreakdownMap | null;
  /** Remaining unsynced per-size quantities (cut - synced) */
  remainingSizeBreakdown?: SizeBreakdownMap | null;
  /** Current per-size quantities to add in this sync action */
  value: SizeBreakdownMap;
  /** Called whenever any size `+Add` input changes */
  onChange: (nextMap: SizeBreakdownMap, totalSum: number) => void;
  /** Optional accent color ('cyan' for Wash, 'emerald' for Finishing) */
  accent?: 'cyan' | 'emerald';
  /** Optional className */
  className?: string;
}

/**
 * Crisp, mobile-responsive Size-Wise Stock Addition grid for Wash & Finishing Stock Sync modals.
 * Displays each size's current warehouse stock (`In Stock: X`) alongside the `+Add` input
 * and live total verification (`Adding X Pcs across N sizes`).
 */
export const SizeStockSyncGrid: React.FC<SizeStockSyncGridProps> = ({
  variant,
  cutSizeBreakdown,
  remainingSizeBreakdown,
  value,
  onChange,
  accent = 'emerald',
  className = '',
}) => {
  const { sizeList, currentStockBySize } = useMemo(() => {
    const entries = variant ? parseSizeStockJson(variant.sizeStockJson) : [];
    const stockMap: Record<string, number> = {};
    entries.forEach((e) => {
      stockMap[e.size] = e.stock;
    });

    const variantSizes =
      entries.length > 0
        ? entries.map((e) => e.size)
        : variant?.size
        ? expandSizeRange(variant.size, variant.sizeStep ?? 2)
        : [];

    const cutKeys = cutSizeBreakdown ? Object.keys(cutSizeBreakdown) : [];
    const remKeys = remainingSizeBreakdown ? Object.keys(remainingSizeBreakdown) : [];
    const valKeys = value ? Object.keys(value) : [];

    const allSizes = sortSizeLabels(
      Array.from(new Set([...variantSizes, ...cutKeys, ...remKeys, ...valKeys]))
    );
    return { sizeList: allSizes, currentStockBySize: stockMap };
  }, [variant, cutSizeBreakdown, remainingSizeBreakdown, value]);

  if (sizeList.length === 0) return null;

  const activeCount = sizeList.filter((sz) => (value[sz] || 0) > 0).length;
  const totalAdding = sumSizeBreakdown(value);

  const badgeBg =
    accent === 'cyan'
      ? 'bg-cyan-50 dark:bg-cyan-950/40 border-cyan-200/80 dark:border-cyan-800/60 text-cyan-700 dark:text-cyan-300'
      : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200/80 dark:border-emerald-800/60 text-emerald-700 dark:text-emerald-300';

  const inputText =
    accent === 'cyan'
      ? 'text-cyan-700 dark:text-cyan-300'
      : 'text-emerald-700 dark:text-emerald-300';

  const handleSizeInput = (sz: string, rawVal: string) => {
    const num = rawVal === '' ? 0 : Math.max(0, parseInt(rawVal, 10) || 0);
    const next: SizeBreakdownMap = { ...value };
    if (num > 0) {
      next[sz] = num;
    } else {
      delete next[sz];
    }
    onChange(next, sumSizeBreakdown(next));
  };

  return (
    <div className={`pt-2 border-t border-slate-100 dark:border-zinc-800/70 space-y-2 ${className}`}>
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5">
        <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
          <Layers className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
          <span>Size-Wise Stock Addition (Updates ProductVariant.sizeStockJson)</span>
        </div>

        <div className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border text-[10px] font-mono font-bold ${badgeBg}`}>
          <PackageCheck className="w-3 h-3 shrink-0" />
          <span>
            Adding {totalAdding} Pcs across {activeCount} {activeCount === 1 ? 'size' : 'sizes'}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-3 sm:grid-cols-5 md:grid-cols-6 gap-1.5">
        {sizeList.map((sz) => {
          const inStock = currentStockBySize[sz] ?? 0;
          const remCut = remainingSizeBreakdown?.[sz];
          const addQty = value[sz] || 0;
          return (
            <div
              key={sz}
              className="rounded-lg bg-white dark:bg-zinc-950 border border-slate-200/90 dark:border-zinc-800 p-1.5 flex flex-col gap-1"
            >
              <div className="flex items-center justify-between text-[10px] font-mono">
                <span className="font-bold text-slate-800 dark:text-zinc-200">{sz}</span>
                <span className="text-[9px] text-slate-400 dark:text-zinc-500" title="Current Warehouse Stock">
                  In Stock: {inStock}
                </span>
              </div>
              <div className="flex items-center gap-1 bg-slate-50 dark:bg-zinc-900 rounded px-1 py-0.5 border border-slate-200/70 dark:border-zinc-800">
                <span className="text-[9px] font-mono text-slate-400">+</span>
                <input
                  type="number"
                  min={0}
                  step={1}
                  value={addQty > 0 ? addQty : ''}
                  placeholder="0"
                  onChange={(e) => handleSizeInput(sz, e.target.value)}
                  className={`w-full h-5 text-center font-mono text-[11px] font-bold bg-transparent focus:outline-none ${inputText}`}
                />
              </div>
              {remCut !== undefined && remCut > 0 && (
                <div className="text-[9px] font-mono text-center text-indigo-600 dark:text-indigo-400">
                  Rem: {remCut}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default SizeStockSyncGrid;

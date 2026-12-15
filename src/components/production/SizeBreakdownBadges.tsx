import React from 'react';
import { parseSizeBreakdownJson, sortSizeLabels, sumSizeBreakdown, type SizeBreakdownMap } from '../../utils/sizeMatrix';

export interface SizeBreakdownBadgesProps {
  /** Cut or synced size breakdown map (or JSON string) */
  sizeBreakdown?: SizeBreakdownMap | string | null;
  /** Optional prefix label, e.g. "Cut Sizes" */
  label?: string;
  /** Optional total override; defaults to sum(sizeBreakdown) */
  totalQty?: number;
  /** Compact mode for dense table cells */
  compact?: boolean;
  /** Optional extra className */
  className?: string;
}

/**
 * Lightweight, responsive size-breakdown badge strip for Production stages
 * (Cutting, Sewing Line, Wash Plant, Finishing, Reports).
 * Renders nothing for legacy batches without a sizeBreakdown.
 */
export const SizeBreakdownBadges: React.FC<SizeBreakdownBadgesProps> = ({
  sizeBreakdown,
  label = 'Cut Sizes',
  totalQty,
  compact = false,
  className = '',
}) => {
  const parsed = parseSizeBreakdownJson(sizeBreakdown);
  const keys = sortSizeLabels(Object.keys(parsed)).filter((k) => (parsed[k] || 0) > 0);
  if (keys.length === 0) return null;

  const computedTotal = totalQty !== undefined && totalQty > 0 ? totalQty : sumSizeBreakdown(parsed);

  if (compact) {
    return (
      <div className={`flex flex-wrap items-center gap-1 mt-0.5 ${className}`}>
        <span className="text-[10px] font-semibold text-slate-500 dark:text-zinc-400 mr-0.5">
          {label}:
        </span>
        {keys.map((sz) => (
          <span
            key={sz}
            className="inline-flex items-center px-1.5 py-0.5 rounded bg-indigo-50/90 dark:bg-indigo-950/50 border border-indigo-200/70 dark:border-indigo-800/60 text-[10px] font-mono font-semibold text-indigo-700 dark:text-indigo-300"
          >
            {sz}:{parsed[sz]}
          </span>
        ))}
        {computedTotal > 0 && (
          <span className="text-[10px] font-mono font-bold text-slate-600 dark:text-zinc-300 ml-0.5">
            | Total: {computedTotal} Pcs
          </span>
        )}
      </div>
    );
  }

  return (
    <div className={`flex flex-wrap items-center gap-1.5 mt-1 ${className}`}>
      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
        {label}:
      </span>
      <div className="flex flex-wrap items-center gap-1">
        {keys.map((sz) => (
          <span
            key={sz}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200/80 dark:border-indigo-800/60 text-[11px] font-mono font-bold text-indigo-700 dark:text-indigo-300"
          >
            <span>{sz}</span>
            <span className="text-indigo-400 dark:text-indigo-500">:</span>
            <span>{parsed[sz]}</span>
          </span>
        ))}
      </div>
      {computedTotal > 0 && (
        <span className="text-[11px] font-mono font-bold text-slate-600 dark:text-zinc-300">
          | Total: {computedTotal} Pcs
        </span>
      )}
    </div>
  );
};

export default SizeBreakdownBadges;

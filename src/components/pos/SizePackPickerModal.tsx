import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Layers, Package, Minus, Plus, RotateCcw, AlertTriangle, Check } from 'lucide-react';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import {
  type SizeStockEntry,
  type SizeBreakdownMap,
  expandSizeRange,
  parseSizeStockJson,
  resolveEffectiveSizePrice,
  buildPackBreakdown,
  distributeTotalAcrossSizes,
  sumSizeBreakdown,
  sumSizeStocks,
  sortSizeLabels,
  sortSizeStockEntries,
  getStandardPackSizeSet,
  STANDARD_PACK_SIZE_LIMIT,
  getUnsizedStock,
} from '../../utils/sizeMatrix';

export interface SizePackGroupedLine {
  unitPrice: number;
  quantity: number;
  sizeBreakdown: SizeBreakdownMap;
}

export interface SizePackApplyResult {
  groups: SizePackGroupedLine[];
  totalQty: number;
  totalAmount: number;
  combinedBreakdown: SizeBreakdownMap;
}

export interface SizePackPickerVariant {
  id: number;
  productName: string;
  size?: string | null;
  color?: string | null;
  retailPrice: number;
  wholesalePrice: number;
  stock: number;
  sizeStockJson?: string | null;
  sizeStep?: number | null;
}

interface SizePackPickerModalProps {
  isOpen: boolean;
  onClose: () => void;
  variant: SizePackPickerVariant | null;
  priceTier: 'WHOLESALE' | 'RETAIL';
  initialBreakdown?: SizeBreakdownMap | null;
  isReturnMode?: boolean;
  /** When true (Return Bills), bypasses warehouse stock capping. Defaults to `isReturnMode`. */
  allowExceedStock?: boolean;
  /** Quantity of this same variant already reserved in other cart lines. */
  reservedCartQty?: number;
  onApply: (result: SizePackApplyResult) => void;
}

interface PackAllocationShortfall {
  size: string;
  available: number;
  requested: number;
}

interface PackAllocationResult {
  breakdown: SizeBreakdownMap;
  totalAllocated: number;
  totalRequested: number;
  shortfalls: PackAllocationShortfall[];
}

/**
 * Touch-friendly, responsive Size & Pack (Full Set 5/size, Half Set 3/size, Custom)
 * Picker Modal for POS Quick Checkout, Presales Order Create, and Return Mode.
 */
export const SizePackPickerModal: React.FC<SizePackPickerModalProps> = ({
  isOpen,
  onClose,
  variant,
  priceTier,
  initialBreakdown,
  isReturnMode = false,
  allowExceedStock,
  reservedCartQty = 0,
  onApply,
}) => {
  const [quantities, setQuantities] = useState<SizeBreakdownMap>({});
  const [splitInput, setSplitInput] = useState<string>('');
  const [cappedWarning, setCappedWarning] = useState<string | null>(null);

  const enforceStockCap = !(allowExceedStock ?? isReturnMode);

  // Resolve effective size entries in ascending size order: prefer configured sizeStockJson, fallback to expanded size range
  const sizeEntries: SizeStockEntry[] = useMemo(() => {
    if (!variant) return [];
    const parsed = parseSizeStockJson(variant.sizeStockJson);
    if (parsed.length > 0) return sortSizeStockEntries(parsed);

    const expanded = expandSizeRange(variant.size || 'FREE', variant.sizeStep || 2);
    const labels = expanded.length > 0 ? expanded : ['FREE'];
    return sortSizeStockEntries(
      labels.map((sz) => ({
        size: sz,
        stock: Math.max(0, Number(variant.stock) || 0),
        wholesalePrice: null,
        retailPrice: null,
        costPrice: null,
      }))
    );
  }, [variant]);

  const hasExplicitSizeStock = useMemo(() => {
    return Boolean(variant?.sizeStockJson && parseSizeStockJson(variant.sizeStockJson).length > 0);
  }, [variant]);

  const totalStock = useMemo(() => {
    if (!variant) return 0;
    return Math.max(0, Number(variant.stock) || 0);
  }, [variant]);

  const effectiveTotalStock = useMemo(() => {
    return Math.max(0, totalStock - Math.max(0, Math.floor(Number(reservedCartQty) || 0)));
  }, [totalStock, reservedCartQty]);

  const sizedStock = useMemo(() => {
    return hasExplicitSizeStock ? sumSizeStocks(sizeEntries) : 0;
  }, [hasExplicitSizeStock, sizeEntries]);

  const unsizedStock = useMemo(() => {
    if (!variant) return 0;
    if (!hasExplicitSizeStock) return effectiveTotalStock;
    return getUnsizedStock(effectiveTotalStock, sizeEntries);
  }, [variant, hasExplicitSizeStock, effectiveTotalStock, sizeEntries]);

  useEffect(() => {
    if (!isOpen || !variant) return;
    setCappedWarning(null);
    setSplitInput('');
    if (initialBreakdown && Object.keys(initialBreakdown).length > 0) {
      setQuantities({ ...initialBreakdown });
    } else {
      setQuantities({});
    }
  }, [isOpen, variant, initialBreakdown]);

  // Standard wholesale Full Set (25) / Half Set (15) target only the first 5 smallest sizes;
  // larger sizes (e.g. 38, 40) default to 0 unless manually added or filled via All Sizes.
  const standardPackSizeCount = Math.min(STANDARD_PACK_SIZE_LIMIT, sizeEntries.length);
  const standardPackSizeSet = useMemo(
    () => getStandardPackSizeSet(sizeEntries, STANDARD_PACK_SIZE_LIMIT),
    [sizeEntries]
  );
  const fullSetTotal = standardPackSizeCount * 5;
  const halfSetTotal = standardPackSizeCount * 3;
  const allSizesTotal = sizeEntries.length * 5;

  const baseVariantPrice = useMemo(() => {
    if (!variant) return 0;
    return priceTier === 'WHOLESALE' ? Number(variant.wholesalePrice) || 0 : Number(variant.retailPrice) || 0;
  }, [variant, priceTier]);

  /**
   * Allocates a requested per-size map while strictly clamping to real-time available stock
   * (per-size for pure size-tracked variants, two-pass sized + unsized pool for hybrid variants,
   * and total stock cap for legacy unsized variants) whenever `enforceStockCap` is true.
   */
  const allocatePackWithStockCap = React.useCallback(
    (targetPerSizeMap: Record<string, number>): PackAllocationResult => {
      const breakdown: SizeBreakdownMap = {};
      const shortfalls: PackAllocationShortfall[] = [];
      let totalRequested = 0;

      for (const entry of sizeEntries) {
        const req = Math.max(0, Math.floor(Number(targetPerSizeMap[entry.size]) || 0));
        totalRequested += req;
      }

      if (!enforceStockCap) {
        for (const entry of sizeEntries) {
          const req = Math.max(0, Math.floor(Number(targetPerSizeMap[entry.size]) || 0));
          if (req > 0) breakdown[entry.size] = req;
        }
        return {
          breakdown,
          totalAllocated: sumSizeBreakdown(breakdown),
          totalRequested,
          shortfalls,
        };
      }

      if (hasExplicitSizeStock && unsizedStock === 0) {
        // Case A: Pure size-tracked variant — clamp each size strictly to entry.stock and total to effectiveTotalStock
        let remainingTotal = effectiveTotalStock;
        for (const entry of sizeEntries) {
          const req = Math.max(0, Math.floor(Number(targetPerSizeMap[entry.size]) || 0));
          if (req <= 0) continue;
          const cap = Math.min(Math.max(0, entry.stock), remainingTotal);
          const alloc = Math.min(req, cap);
          if (alloc > 0) {
            breakdown[entry.size] = alloc;
            remainingTotal -= alloc;
          }
          if (alloc < req) {
            shortfalls.push({ size: entry.size, available: alloc, requested: req });
          }
        }
      } else {
        // Case B (Hybrid: hasExplicitSizeStock && unsizedStock > 0) & Case C (Legacy Unsized: !hasExplicitSizeStock)
        // Pass 1: Allocate from each size's tracked stock (0 for legacy unsized)
        let remainingTotal = effectiveTotalStock;
        if (hasExplicitSizeStock) {
          for (const entry of sizeEntries) {
            const req = Math.max(0, Math.floor(Number(targetPerSizeMap[entry.size]) || 0));
            if (req <= 0) continue;
            const fromSized = Math.min(req, Math.max(0, entry.stock), remainingTotal);
            if (fromSized > 0) {
              breakdown[entry.size] = fromSized;
              remainingTotal -= fromSized;
            }
          }
        }

        // Pass 2: Evenly distribute remaining unsized pool across sizes that are still short of their target
        // (using water-filling / largest-remainder so 23 pcs across 5 sizes yields 5,5,5,4,4 instead of 5,5,5,5,3)
        let remainingPool = hasExplicitSizeStock ? Math.min(unsizedStock, remainingTotal) : remainingTotal;
        const needers = sizeEntries
          .map((entry) => {
            const req = Math.max(0, Math.floor(Number(targetPerSizeMap[entry.size]) || 0));
            const cur = breakdown[entry.size] || 0;
            return { size: entry.size, req, cur, need: Math.max(0, req - cur) };
          })
          .filter((n) => n.need > 0);

        while (remainingPool > 0 && needers.length > 0) {
          const active = needers.filter((n) => n.cur < n.req);
          if (active.length === 0) break;
          let progressed = false;
          if (remainingPool >= active.length) {
            const evenAdd = Math.floor(remainingPool / active.length);
            for (const item of active) {
              const add = Math.min(evenAdd, item.req - item.cur, remainingPool);
              if (add > 0) {
                item.cur += add;
                breakdown[item.size] = item.cur;
                remainingPool -= add;
                progressed = true;
              }
            }
          } else {
            for (const item of active) {
              if (remainingPool <= 0) break;
              if (item.cur < item.req) {
                item.cur += 1;
                breakdown[item.size] = item.cur;
                remainingPool -= 1;
                progressed = true;
              }
            }
          }
          if (!progressed) break;
        }

        for (const entry of sizeEntries) {
          const req = Math.max(0, Math.floor(Number(targetPerSizeMap[entry.size]) || 0));
          if (req <= 0) continue;
          const finalForSize = breakdown[entry.size] || 0;
          if (finalForSize < req) {
            shortfalls.push({ size: entry.size, available: finalForSize, requested: req });
          }
        }
      }

      return {
        breakdown,
        totalAllocated: sumSizeBreakdown(breakdown),
        totalRequested,
        shortfalls,
      };
    },
    [sizeEntries, enforceStockCap, hasExplicitSizeStock, unsizedStock, effectiveTotalStock]
  );

  const buildUniformTargetMap = React.useCallback(
    (perSizeQty: number, allowedSizes?: Set<string>): Record<string, number> => {
      const targetMap: Record<string, number> = {};
      const qty = Math.max(0, Math.floor(Number(perSizeQty) || 0));
      for (const entry of sizeEntries) {
        if (allowedSizes && !allowedSizes.has(entry.size)) continue;
        if (qty > 0) targetMap[entry.size] = qty;
      }
      return targetMap;
    },
    [sizeEntries]
  );

  const fullSetPreview = useMemo(
    () => allocatePackWithStockCap(buildUniformTargetMap(5, standardPackSizeSet)),
    [allocatePackWithStockCap, buildUniformTargetMap, standardPackSizeSet]
  );
  const halfSetPreview = useMemo(
    () => allocatePackWithStockCap(buildUniformTargetMap(3, standardPackSizeSet)),
    [allocatePackWithStockCap, buildUniformTargetMap, standardPackSizeSet]
  );
  const allSizesPreview = useMemo(
    () => allocatePackWithStockCap(buildUniformTargetMap(5)),
    [allocatePackWithStockCap, buildUniformTargetMap]
  );

  const formatShortfallBanner = (res: PackAllocationResult): string | null => {
    if (res.shortfalls.length === 0 && res.totalAllocated >= res.totalRequested) return null;
    const detail = res.shortfalls
      .map((s) => `${s.size}: ${s.available} avail`)
      .join(', ');
    return detail
      ? `Adjusted to available stock: ${res.totalAllocated} / ${res.totalRequested} pcs (${detail})`
      : `Adjusted to available stock: ${res.totalAllocated} / ${res.totalRequested} pcs`;
  };

  /**
   * Applies a uniform per-size pack preset (Full Set = 5/size on smallest 5, Half Set = 3/size on smallest 5,
   * or All Sizes / 2/size / 1/size across all entries), automatically clamping to real-time available stock.
   */
  const handlePackPreset = (perSizeQty: number, allowedSizes?: Set<string>) => {
    const targetMap = buildUniformTargetMap(perSizeQty, allowedSizes);
    const res = allocatePackWithStockCap(targetMap);
    setQuantities(res.breakdown);
    setCappedWarning(formatShortfallBanner(res));
  };

  /**
   * Evenly distributes a custom total quantity across all sizes while respecting
   * per-size and total warehouse stock caps.
   */
  const handleDistributeTotal = () => {
    const target = Math.max(0, parseInt(splitInput, 10) || 0);
    if (target <= 0) {
      setQuantities({});
      setCappedWarning(null);
      return;
    }
    const baseEntries = hasExplicitSizeStock && unsizedStock === 0
      ? sizeEntries
      : sizeEntries.map((e) => ({ ...e, stock: effectiveTotalStock }));
    const distributed = distributeTotalAcrossSizes(
      baseEntries,
      enforceStockCap ? Math.min(target, effectiveTotalStock) : target,
      !enforceStockCap
    );
    const res = allocatePackWithStockCap(distributed.breakdown);
    setQuantities(res.breakdown);
    if (enforceStockCap && res.totalAllocated < target) {
      setCappedWarning(`Adjusted to available stock: ${res.totalAllocated} / ${target} pcs`);
    } else {
      setCappedWarning(formatShortfallBanner(res));
    }
  };

  /**
   * Computes the maximum quantity allowed for a single size card given current selections
   * in the modal and real-time warehouse stock.
   */
  const getMaxAllowedForSize = (entry: SizeStockEntry, currentQuantities: SizeBreakdownMap): number => {
    if (!enforceStockCap) return Number.MAX_SAFE_INTEGER;
    let otherTotal = 0;
    for (const other of sizeEntries) {
      if (other.size === entry.size) continue;
      otherTotal += Math.floor(Number(currentQuantities[other.size]) || 0);
    }
    const remainingTotal = Math.max(0, effectiveTotalStock - otherTotal);

    if (!hasExplicitSizeStock) return remainingTotal;
    if (unsizedStock <= 0) return Math.min(Math.max(0, entry.stock), remainingTotal);

    // Hybrid mode: total overflow across all sizes cannot exceed unsizedStock
    let overflowUsedByOthers = 0;
    for (const other of sizeEntries) {
      if (other.size === entry.size) continue;
      const otherQty = Math.floor(Number(currentQuantities[other.size]) || 0);
      overflowUsedByOthers += Math.max(0, otherQty - other.stock);
    }
    const remainingPool = Math.max(0, unsizedStock - overflowUsedByOthers);
    return Math.min(Math.max(0, entry.stock) + remainingPool, remainingTotal);
  };

  const updateSizeQty = (entry: SizeStockEntry, nextVal: number) => {
    let safe = Math.max(0, Math.floor(Number(nextVal) || 0));
    const maxForEntry = getMaxAllowedForSize(entry, quantities);
    if (enforceStockCap && safe > maxForEntry) {
      safe = maxForEntry;
      setCappedWarning(
        hasExplicitSizeStock && unsizedStock > 0
          ? `Size ${entry.size} capped at ${maxForEntry} (Sized + remaining Unsized pool)`
          : `Size ${entry.size} capped at ${maxForEntry} (max available)`
      );
    } else {
      setCappedWarning(null);
    }
    setQuantities((prev) => {
      const next = { ...prev };
      if (safe <= 0) {
        delete next[entry.size];
      } else {
        next[entry.size] = safe;
      }
      return next;
    });
  };

  // Group selected sizes by effective unit price so multi-price variants split cleanly into exact invoice lines
  const groupedSummary = useMemo(() => {
    if (!variant) {
      return { groups: [] as SizePackGroupedLine[], totalQty: 0, totalAmount: 0 };
    }
    const byPrice = new Map<number, SizeBreakdownMap>();
    for (const entry of sizeEntries) {
      const qty = Math.floor(Number(quantities[entry.size]) || 0);
      if (qty <= 0) continue;
      const unitPrice = resolveEffectiveSizePrice(
        entry,
        { wholesalePrice: variant.wholesalePrice, retailPrice: variant.retailPrice },
        priceTier
      );
      const existing = byPrice.get(unitPrice) || {};
      existing[entry.size] = qty;
      byPrice.set(unitPrice, existing);
    }

    const groups: SizePackGroupedLine[] = [];
    let totalQty = 0;
    let totalAmount = 0;
    for (const [unitPrice, breakdown] of byPrice.entries()) {
      const qty = sumSizeBreakdown(breakdown);
      if (qty <= 0) continue;
      groups.push({ unitPrice, quantity: qty, sizeBreakdown: breakdown });
      totalQty += qty;
      totalAmount += qty * unitPrice;
    }

    return { groups, totalQty, totalAmount };
  }, [variant, sizeEntries, quantities, priceTier]);

  if (!isOpen || !variant) return null;

  const handleSafeClose = (e?: React.SyntheticEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    onClose();
  };

  const handleConfirm = (e?: React.SyntheticEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    if (groupedSummary.totalQty <= 0) return;
    const combined: SizeBreakdownMap = {};
    for (const sz of sortSizeLabels(Object.keys(quantities))) {
      const q = Math.floor(Number(quantities[sz]) || 0);
      if (q > 0) combined[sz] = q;
    }
    onApply({
      groups: groupedSummary.groups,
      totalQty: groupedSummary.totalQty,
      totalAmount: groupedSummary.totalAmount,
      combinedBreakdown: combined,
    });
    handleSafeClose();
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-xs p-0 sm:p-4 animate-in fade-in-0 duration-150"
      onClick={(e) => handleSafeClose(e)}
      onPointerDown={(e) => e.stopPropagation()}
      onTouchEnd={(e) => {
        if (e.target === e.currentTarget) {
          handleSafeClose(e);
        } else {
          e.stopPropagation();
        }
      }}
    >
      <div
        className="bg-white dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 rounded-t-2xl sm:rounded-2xl shadow-2xl w-full sm:max-w-2xl max-h-[92vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
        onTouchEnd={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="shrink-0 flex items-start justify-between gap-3 px-4 py-3.5 border-b border-slate-100 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900/60">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-zinc-100 truncate">
                {variant.productName}
              </h3>
              {isReturnMode && (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
                  RETURN MODE
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[11px] text-slate-500 dark:text-zinc-400">
              <span className="px-1.5 py-0.5 rounded bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 font-mono font-semibold text-slate-700 dark:text-zinc-200">
                {variant.size || 'FREE'}
              </span>
              {variant.color && (
                <span className="px-1.5 py-0.5 rounded bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 font-medium">
                  {variant.color}
                </span>
              )}
              <span className={`px-1.5 py-0.5 rounded font-bold ${
                priceTier === 'WHOLESALE'
                  ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300'
                  : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
              }`}>
                {priceTier}
              </span>
              <span className="font-mono font-semibold text-slate-700 dark:text-zinc-300">
                • {!enforceStockCap
                  ? 'Unlimited Return Qty'
                  : hasExplicitSizeStock && unsizedStock > 0
                  ? `Sized: ${sizedStock} • General/Unsized: ${unsizedStock} • Avail: ${effectiveTotalStock}`
                  : !hasExplicitSizeStock
                  ? `General/Unsized Stock: ${effectiveTotalStock} pcs`
                  : `Stock: ${effectiveTotalStock}`}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={(e) => handleSafeClose(e)}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200 hover:bg-slate-200/60 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
            aria-label="Close"
          >
            <X className="size-4" />
          </button>
        </div>

        {/* One-Tap Pack Presets & Custom Auto-Distributor */}
        <div className="px-4 py-3 border-b border-slate-100 dark:border-zinc-800 space-y-2.5 bg-white dark:bg-zinc-950">
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              type="button"
              size="sm"
              onClick={() => handlePackPreset(5, standardPackSizeSet)}
              disabled={enforceStockCap && effectiveTotalStock <= 0}
              className="min-h-[38px] text-xs font-bold gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer disabled:opacity-50"
            >
              <Package className="size-3.5" />
              Full Set ({enforceStockCap && fullSetPreview.totalAllocated < fullSetTotal ? `${fullSetPreview.totalAllocated}/${fullSetTotal}` : fullSetTotal})
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => handlePackPreset(3, standardPackSizeSet)}
              disabled={enforceStockCap && effectiveTotalStock <= 0}
              className="min-h-[38px] text-xs font-bold gap-1.5 bg-blue-600 hover:bg-blue-700 text-white cursor-pointer disabled:opacity-50"
            >
              <Layers className="size-3.5" />
              Half Set ({enforceStockCap && halfSetPreview.totalAllocated < halfSetTotal ? `${halfSetPreview.totalAllocated}/${halfSetTotal}` : halfSetTotal})
            </Button>
            {sizeEntries.length > STANDARD_PACK_SIZE_LIMIT && (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => handlePackPreset(5)}
                disabled={enforceStockCap && effectiveTotalStock <= 0}
                className="min-h-[38px] text-xs font-semibold rounded-full cursor-pointer disabled:opacity-50"
                title="Fill all sizes with 5 pcs each (capped to available stock)"
              >
                All Sizes ({enforceStockCap && allSizesPreview.totalAllocated < allSizesTotal ? `${allSizesPreview.totalAllocated}/${allSizesTotal}` : allSizesTotal})
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => handlePackPreset(2)}
              className="min-h-[38px] text-xs font-semibold cursor-pointer"
            >
              2 / Size
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => handlePackPreset(1)}
              className="min-h-[38px] text-xs font-semibold cursor-pointer"
            >
              1 / Size
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => {
                setQuantities({});
                setCappedWarning(null);
              }}
              className="min-h-[38px] text-xs text-slate-500 hover:text-rose-600 gap-1 ml-auto cursor-pointer"
            >
              <RotateCcw className="size-3.5" />
              Reset
            </Button>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400 shrink-0">
              Distribute Qty:
            </span>
            <Input
              type="number"
              min={0}
              value={splitInput}
              onChange={(e) => setSplitInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleDistributeTotal();
                }
              }}
              placeholder="e.g. 25 or 15"
              className="h-9 w-28 text-xs font-mono text-center"
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={handleDistributeTotal}
              className="h-9 text-xs font-semibold cursor-pointer"
            >
              Split Evenly
            </Button>
          </div>

          {cappedWarning && (
            <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-amber-800 dark:text-amber-200 text-[11px] font-medium">
              <AlertTriangle className="size-3.5 shrink-0 text-amber-600" />
              <span>{cappedWarning}</span>
            </div>
          )}
        </div>

        {/* Size-by-Size Interactive Grid */}
        <div className="p-4 overflow-y-auto overscroll-contain flex-1 min-h-0">
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
            {sizeEntries.map((entry) => {
              const qty = quantities[entry.size] || 0;
              const effectivePrice = resolveEffectiveSizePrice(
                entry,
                { wholesalePrice: variant.wholesalePrice, retailPrice: variant.retailPrice },
                priceTier
              );
              const isCustomPrice = effectivePrice !== baseVariantPrice;
              const maxAllowed = getMaxAllowedForSize(entry, quantities);
              const isOutOfStock = enforceStockCap && (
                hasExplicitSizeStock
                  ? (unsizedStock === 0 && entry.stock <= 0) || effectiveTotalStock <= 0
                  : effectiveTotalStock <= 0
              );

              return (
                <div
                  key={entry.size}
                  className={`rounded-xl border p-2.5 flex flex-col gap-2 transition-all ${
                    qty > 0
                      ? 'border-emerald-500 bg-emerald-50/40 dark:bg-emerald-950/20 shadow-xs'
                      : isOutOfStock
                      ? 'border-rose-200 dark:border-rose-900/50 bg-rose-50/30 dark:bg-rose-950/10 opacity-75'
                      : 'border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/60'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-zinc-800 font-mono text-xs font-bold text-slate-900 dark:text-zinc-100">
                      Size {entry.size}
                    </span>
                    {enforceStockCap && hasExplicitSizeStock && (
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold ${
                          isOutOfStock
                            ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                            : entry.stock < 5
                            ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                            : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                        }`}
                      >
                        {isOutOfStock
                          ? 'Out of Stock'
                          : unsizedStock > 0
                          ? `Sized: ${entry.stock}`
                          : `Avail: ${entry.stock}`}
                      </span>
                    )}
                    {enforceStockCap && !hasExplicitSizeStock && (
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold ${
                          isOutOfStock
                            ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                            : 'bg-slate-100 text-slate-600 dark:bg-zinc-800 dark:text-zinc-300'
                        }`}
                      >
                        {isOutOfStock ? 'Out of Stock' : 'Unsized Pool'}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-1">
                    <span className="font-mono text-[11px] font-semibold text-slate-700 dark:text-zinc-300">
                      Rs. {effectivePrice.toLocaleString()}
                    </span>
                    {isCustomPrice && (
                      <span className="px-1.5 py-0 rounded bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 text-[9px] font-bold">
                        Custom
                      </span>
                    )}
                  </div>

                  {/* Touch-friendly - [ input ] + stepper */}
                  <div className="flex items-center gap-1 mt-auto">
                    <button
                      type="button"
                      onClick={() => updateSizeQty(entry, qty - 1)}
                      disabled={qty <= 0}
                      className="min-w-[36px] min-h-[38px] flex items-center justify-center rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 disabled:opacity-40 cursor-pointer"
                    >
                      <Minus className="size-3.5" />
                    </button>
                    <Input
                      type="number"
                      min={0}
                      max={enforceStockCap ? maxAllowed : undefined}
                      value={qty === 0 ? '' : qty}
                      onChange={(e) => {
                        const raw = e.target.value;
                        updateSizeQty(entry, raw === '' ? 0 : parseInt(raw, 10) || 0);
                      }}
                      placeholder="0"
                      className="h-[38px] text-center font-mono text-xs font-bold px-1"
                    />
                    <button
                      type="button"
                      onClick={() => updateSizeQty(entry, qty + 1)}
                      disabled={isOutOfStock || (enforceStockCap && qty >= maxAllowed)}
                      className="min-w-[36px] min-h-[38px] flex items-center justify-center rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 disabled:opacity-40 cursor-pointer"
                    >
                      <Plus className="size-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Sticky Bottom Action Bar */}
        <div className="shrink-0 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] border-t border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-xs sm:text-sm font-bold text-slate-900 dark:text-zinc-100 font-mono">
              Total: {groupedSummary.totalQty} pcs • Rs. {groupedSummary.totalAmount.toLocaleString()}
            </div>
            {enforceStockCap && effectiveTotalStock <= 0 && (
              <div className="text-[11px] text-rose-600 dark:text-rose-400 font-semibold">
                Out of stock — 0 pcs available
              </div>
            )}
            {groupedSummary.groups.length > 1 && (
              <div className="text-[11px] text-amber-700 dark:text-amber-300 font-medium">
                {groupedSummary.groups.length} price tiers selected — will create {groupedSummary.groups.length} exact invoice lines
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 ml-auto">
            <Button type="button" variant="outline" onClick={(e) => handleSafeClose(e)} className="min-h-[44px] px-4 text-xs cursor-pointer">
              Cancel
            </Button>
            <Button
              type="button"
              onClick={(e) => handleConfirm(e)}
              disabled={groupedSummary.totalQty <= 0}
              className="min-h-[44px] px-4 text-xs font-bold gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer"
            >
              <Check className="size-4" />
              Apply Selection
            </Button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};

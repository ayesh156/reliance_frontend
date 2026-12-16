import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Layers, Package, Clock, Shirt } from 'lucide-react';

export interface HoveredRowState {
  order: any;
  anchorRect: DOMRect;
  mode?: 'batch' | 'finishingLog';
}

export interface UseRowHoverPreviewOptions {
  delayMs?: number;
  disabled?: boolean;
}

/**
 * Reusable hook for Desktop table row hover full-details preview.
 * Uses a ~150ms hover delay to prevent flicker during fast mouse movement,
 * suppresses/dismisses immediately when any modal/dialog/menu is open or
 * on scroll, click/mousedown, or Escape key press.
 */
export function useRowHoverPreview(optionsOrDelay: number | UseRowHoverPreviewOptions = 150) {
  const delayMs = typeof optionsOrDelay === 'number' ? optionsOrDelay : (optionsOrDelay.delayMs ?? 150);
  const disabled = typeof optionsOrDelay === 'number' ? false : Boolean(optionsOrDelay.disabled);

  const [hoveredRow, setHoveredRow] = useState<HoveredRowState | null>(null);
  const openTimerRef = useRef<number | null>(null);

  const clearTimer = useCallback(() => {
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
  }, []);

  const dismissHoverPreview = useCallback(() => {
    clearTimer();
    setHoveredRow(null);
  }, [clearTimer]);

  // Immediately clear pending timer and hide popover whenever disabled becomes true
  useEffect(() => {
    if (disabled) {
      dismissHoverPreview();
    }
  }, [disabled, dismissHoverPreview]);

  // Dismiss on scroll (capture: true catches table container scroll), mousedown, or Escape
  useEffect(() => {
    const handleScroll = () => dismissHoverPreview();
    const handleMouseDown = () => dismissHoverPreview();
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        dismissHoverPreview();
      }
    };

    window.addEventListener('scroll', handleScroll, true);
    window.addEventListener('mousedown', handleMouseDown, true);
    window.addEventListener('keydown', handleKeyDown, true);

    return () => {
      window.removeEventListener('scroll', handleScroll, true);
      window.removeEventListener('mousedown', handleMouseDown, true);
      window.removeEventListener('keydown', handleKeyDown, true);
      clearTimer();
    };
  }, [dismissHoverPreview, clearTimer]);

  const handleRowMouseEnter = useCallback(
    (order: any, e: React.MouseEvent<HTMLTableRowElement>, mode: 'batch' | 'finishingLog' = 'batch') => {
      clearTimer();
      // Suppress hover preview when disabled or when any modal/dialog/menu is mounted
      if (
        disabled ||
        (typeof document !== 'undefined' &&
          Boolean(document.querySelector('[role="dialog"], [role="alertdialog"], [data-radix-menu-content]')))
      ) {
        setHoveredRow(null);
        return;
      }
      const rect = e.currentTarget.getBoundingClientRect();
      openTimerRef.current = window.setTimeout(() => {
        if (
          disabled ||
          (typeof document !== 'undefined' &&
            Boolean(document.querySelector('[role="dialog"], [role="alertdialog"], [data-radix-menu-content]')))
        ) {
          setHoveredRow(null);
          return;
        }
        setHoveredRow({ order, anchorRect: rect, mode });
      }, delayMs);
    },
    [clearTimer, delayMs, disabled]
  );

  const handleRowMouseLeave = useCallback(() => {
    dismissHoverPreview();
  }, [dismissHoverPreview]);

  return {
    hoveredRow,
    handleRowMouseEnter,
    handleRowMouseLeave,
    dismissHoverPreview,
  };
}

const formatCurrency = (val: number) =>
  `Rs. ${Number(val || 0).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

const formatQty = (val: any) => {
  const n = Number(val || 0);
  if (isNaN(n)) return '0';
  return Number.isInteger(n) ? n.toLocaleString() : n.toFixed(2).replace(/\.?0+$/, '');
};

const formatDateTime = (raw?: string | Date) => {
  if (!raw) return '—';
  try {
    return new Date(raw).toLocaleString('en-US', {
      timeZone: 'Asia/Colombo',
      month: 'short',
      day: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return String(raw);
  }
};

/**
 * Floating, viewport-clamped Desktop Row Hover Popover rendered via Portal.
 * Uses `pointer-events-none` so it never blocks row action buttons.
 */
export const ProductionRowHoverPopover: React.FC<{
  hovered: HoveredRowState | null;
  disabled?: boolean;
}> = ({ hovered, disabled = false }) => {
  if (
    disabled ||
    !hovered ||
    typeof document === 'undefined' ||
    Boolean(document.querySelector('[role="dialog"], [role="alertdialog"], [data-radix-menu-content]'))
  ) {
    return null;
  }

  const { order, anchorRect, mode = 'batch' } = hovered;
  const popoverWidth = 520;
  const estimatedHeight = 320;
  const padding = 16;

  // Smart vertical placement: prefer below row, flip above if near bottom edge
  const spaceBelow = window.innerHeight - anchorRect.bottom;
  const top =
    spaceBelow >= estimatedHeight + padding || spaceBelow >= anchorRect.top
      ? Math.min(anchorRect.bottom + 6, window.innerHeight - estimatedHeight - padding)
      : Math.max(padding, anchorRect.top - estimatedHeight - 6);

  // Smart horizontal placement: clamp inside viewport
  const left = Math.max(
    padding,
    Math.min(anchorRect.left + 24, window.innerWidth - popoverWidth - padding)
  );

  if (mode === 'finishingLog') {
    const prod = order.product;
    const sku = prod?.variants?.[0]?.sku;
    return createPortal(
      <div
        style={{ top, left, width: popoverWidth }}
        className="pointer-events-none fixed z-30 max-w-[calc(100vw-32px)] rounded-xl border border-slate-200 dark:border-zinc-700/80 bg-white/95 dark:bg-zinc-900/95 backdrop-blur-md shadow-2xl p-3.5 text-xs space-y-2.5 animate-in fade-in duration-150"
      >
        <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-zinc-800">
          <div className="flex items-center gap-2">
            <span className="font-mono font-bold text-slate-900 dark:text-white">
              {order.action === 'IRON' ? 'Ironing Log' : 'Packing Log'} #{order.id}
            </span>
            <span className="px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-mono text-[10px] font-bold">
              {Number(order.quantity || 0).toLocaleString()} Pcs
            </span>
          </div>
          <span className="text-[10px] font-mono text-slate-500 dark:text-zinc-400">
            {formatDateTime(order.date || order.createdAt)}
          </span>
        </div>

        <div className="space-y-1">
          <div className="font-bold text-slate-900 dark:text-white break-words">
            {prod?.name || `Product #${order.productId}`}
          </div>
          {sku && (
            <div className="text-[10px] font-mono text-slate-500 dark:text-zinc-400">
              SKU: {sku}
            </div>
          )}
          {order.notes && (
            <div className="text-[11px] text-slate-600 dark:text-zinc-300 bg-slate-50 dark:bg-zinc-800/60 p-2 rounded-lg break-words">
              {order.notes}
            </div>
          )}
        </div>
      </div>,
      document.body
    );
  }

  // Normalize target products
  let targetProducts: any[] = [];
  if (Array.isArray(order.targetProducts) && order.targetProducts.length > 0) {
    targetProducts = order.targetProducts;
  } else if (typeof order.targetProducts === 'string') {
    try {
      const parsed = JSON.parse(order.targetProducts);
      if (Array.isArray(parsed)) targetProducts = parsed;
    } catch {
      targetProducts = [];
    }
  }
  if (targetProducts.length === 0 && order.product) {
    targetProducts = [
      {
        productName: order.product.name,
        sku: order.variant?.sku || '',
        variantName: [order.variant?.size, order.variant?.color].filter(Boolean).join(' / '),
        cutQty: order.cutQty || order.targetQuantity || 0,
        plannedQty: order.targetQuantity || 0,
      },
    ];
  }

  const usages: any[] = Array.isArray(order.materialUsages) ? order.materialUsages : [];
  const computedTotalCost = usages.reduce((sum, u) => {
    const qty = Number(u.netConsumedQty ?? u.issuedQty ?? 0);
    const unitPrice = Number(u.unitPrice || u.unitCost || u.rawMaterial?.unitCostAverage || 0);
    const lineCost = u.lineTotalCost !== undefined ? Number(u.lineTotalCost) : unitPrice * qty;
    return sum + lineCost;
  }, 0);
  const totalMaterialCost =
    Number(order.totalMaterialCost) > 0 ? Number(order.totalMaterialCost) : computedTotalCost;
  const totalCutPieces =
    Number(order.cutQty) > 0
      ? Number(order.cutQty)
      : targetProducts.reduce(
          (sum, tp) => sum + Number(tp.cutQty ?? tp.plannedQty ?? tp.totalSent ?? tp.sentToLineQty ?? 0),
          0
        ) || Number(order.targetQuantity || order.completedQty || 0);
  const costPerPiece =
    Number(order.costPerPiece) > 0
      ? Number(order.costPerPiece)
      : totalCutPieces > 0
        ? totalMaterialCost / totalCutPieces
        : 0;

  return createPortal(
    <div
      style={{ top, left, width: popoverWidth }}
      className="pointer-events-none fixed z-30 max-w-[calc(100vw-32px)] rounded-xl border border-slate-200 dark:border-zinc-700/80 bg-white/95 dark:bg-zinc-900/95 backdrop-blur-md shadow-2xl p-3.5 text-xs space-y-3 animate-in fade-in duration-150"
    >
      {/* Header: Cutting No, Date/Time & Status */}
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-zinc-800">
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-mono font-bold text-slate-900 dark:text-white">
            #{order.productionNo || order.id}
          </span>
          <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300 font-mono text-[10px] font-bold">
            {order.status || 'CUTTING'}
          </span>
        </div>
        <span className="text-[10px] font-mono text-slate-500 dark:text-zinc-400 flex items-center gap-1 shrink-0">
          <Clock className="size-3" />
          {formatDateTime(order.productionDate || order.createdAt)}
        </span>
      </div>

      {/* Target Products */}
      <div className="space-y-1.5">
        <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400 flex items-center gap-1">
          <Shirt className="size-3 text-indigo-500" />
          <span>Target Products ({targetProducts.length})</span>
        </div>
        <div className="space-y-1.5 max-h-32 overflow-hidden">
          {targetProducts.map((tp: any, i: number) => {
            const qty = tp.cutQty ?? tp.plannedQty ?? tp.totalSent ?? tp.sentToLineQty ?? 0;
            const bd = tp.sizeBreakdown && typeof tp.sizeBreakdown === 'object' ? Object.entries(tp.sizeBreakdown) : [];
            return (
              <div
                key={i}
                className="p-2 rounded-lg bg-slate-50 dark:bg-zinc-800/60 border border-slate-100 dark:border-zinc-800 space-y-1"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-bold text-slate-900 dark:text-white break-words">
                      {tp.productName || 'Product'}
                      {tp.variantName ? ` (${tp.variantName})` : ''}
                    </div>
                    {tp.sku && (
                      <div className="text-[10px] font-mono text-slate-500 dark:text-zinc-400">
                        SKU: {tp.sku}
                      </div>
                    )}
                  </div>
                  <span className="font-mono font-bold text-indigo-700 dark:text-indigo-300 shrink-0">
                    {formatQty(qty)} Pcs
                  </span>
                </div>
                {bd.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {bd.map(([sz, count]) => (
                      <span
                        key={sz}
                        className="px-1.5 py-0 rounded bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-800/50 font-mono text-[9.5px]"
                      >
                        {sz}:{String(count)}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Allocated Raw Materials */}
      {usages.length > 0 && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400 flex items-center gap-1">
              <Layers className="size-3 text-amber-500" />
              <span>Allocated Raw Materials ({usages.length})</span>
            </span>
            {totalMaterialCost > 0 && (
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[10px] font-mono font-bold text-emerald-700 dark:text-emerald-400">
                  Total: {formatCurrency(totalMaterialCost)}
                </span>
                {costPerPiece > 0 && (
                  <span className="px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-800/60 text-[10px] font-mono font-bold">
                    {formatCurrency(costPerPiece)} / Pc
                  </span>
                )}
              </div>
            )}
          </div>
          <div className="space-y-1">
            {usages.map((u: any, idx: number) => {
              const qty = Number(u.netConsumedQty ?? u.issuedQty ?? 0);
              const unit = u.rawMaterial?.unit || 'YARDS';
              const unitPrice = Number(u.unitPrice || u.unitCost || u.rawMaterial?.unitCostAverage || 0);
              const lineCost = u.lineTotalCost !== undefined ? Number(u.lineTotalCost) : unitPrice * qty;
              return (
                <div
                  key={u.id || idx}
                  className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg bg-amber-50/50 dark:bg-amber-950/20 border border-amber-200/60 dark:border-amber-900/40"
                >
                  <div className="min-w-0">
                    <span className="font-semibold text-slate-900 dark:text-zinc-100 break-words">
                      {u.rawMaterial?.name || 'Raw Material'}
                    </span>
                    <span className="text-[10px] font-mono text-slate-500 dark:text-zinc-400 ml-1.5">
                      ({u.piecesCount || 1} Roll{(u.piecesCount || 1) > 1 ? 's' : ''})
                    </span>
                  </div>
                  <div className="text-right font-mono shrink-0">
                    <span className="font-bold text-amber-700 dark:text-amber-400">
                      {formatQty(qty)} {unit}
                    </span>
                    {unitPrice > 0 && (
                      <div className="text-[10px] text-slate-500 dark:text-zinc-400">
                        @ {formatCurrency(unitPrice)} · <strong className="text-slate-800 dark:text-zinc-200">{formatCurrency(lineCost)}</strong>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Stage / WIP Summary */}
      <div className="pt-2 border-t border-slate-100 dark:border-zinc-800 flex items-center justify-between text-[10px] font-mono text-slate-500 dark:text-zinc-400">
        <span className="flex items-center gap-1">
          <Package className="size-3 text-slate-400" />
          Cut: <strong className="text-slate-800 dark:text-zinc-200">{order.cutQty || order.targetQuantity || 0}</strong>
          {' · '}Sewn: <strong className="text-slate-800 dark:text-zinc-200">{order.sewnQty || 0}</strong>
          {' · '}Washed: <strong className="text-slate-800 dark:text-zinc-200">{order.washedQty || 0}</strong>
          {' · '}Finished: <strong className="text-emerald-600 dark:text-emerald-400">{order.completedQty || 0}</strong>
        </span>
      </div>
    </div>,
    document.body
  );
};

import React, { useState, useEffect } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '../ui/dialog';
import { Table, TableHeader, TableBody, TableHead, TableRow, TableCell } from '../ui/table';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { get, post, del } from '../../lib/api';
import { toast } from 'react-toastify';
import { DatePicker } from '../ui/date-picker';
import { useTheme } from '../../contexts/ThemeContext';
import {
  generateMaterialAuditPdf,
  exportMaterialAuditExcel,
  type MaterialAuditSummary,
} from '../../utils/reportPdf';
import { formatColomboDateTime } from '../../utils/dateUtils';
import { round2, formatQty2 } from '../../lib/utils';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from '../ui/dropdown-menu';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../ui/alert-dialog';
import {
  Loader2,
  History,
  ArrowDownRight,
  ArrowUpRight,
  AlertOctagon,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  Edit2,
  Trash2,
  MoreVertical,
  FileDown,
  FileSpreadsheet,
  RefreshCw,
  PackagePlus,
  SlidersHorizontal,
  AlertTriangle,
  Plus,
} from 'lucide-react';
import type { RawMaterialItem } from '../../pages/RawMaterialItemsPage';
import { MaterialStockActionModal } from './MaterialStockActionModal';
import { SearchableSelect } from '../ui/searchable-select';

interface MovementRecord {
  id: number;
  movementType: 'STOCK_IN' | 'PRODUCTION_USE' | 'SCRAP_RETURN' | 'DAMAGE_WASTE' | 'AUDIT_ADJUST';
  quantity: number;
  previousStock: number;
  newStock: number;
  reference: string | null;
  referenceCode?: string;
  itemDescription?: string;
  piecesCut?: number | null;
  eventDate?: string;
  createdAt: string;
  unit?: string;
}

interface MovementsApiResponse {
  movements: MovementRecord[];
  summary: MaterialAuditSummary;
  item?: RawMaterialItem;
}

interface MaterialMovementHistoryModalProps {
  isOpen: boolean;
  onClose: () => void;
  material: RawMaterialItem | null;
  onSuccess?: () => void; // ⭐ Edit/Delete වූ විට ප්‍රධාන Table එක සහ Balance එක Refresh කිරීමට
  onStockUpdated?: () => void;
}

/**
 * Modal to display historical stock deduction and addition ledger with client-side pagination and date filter
 */
export const MaterialMovementHistoryModal: React.FC<MaterialMovementHistoryModalProps> = ({
  isOpen,
  onClose,
  material,
  onSuccess,
  onStockUpdated,
}) => {
  // Current stock live tracking for instant header update without closing modal
  const [currentAvailableStock, setCurrentAvailableStock] = useState<number>(
    material?.currentStock || 0
  );

  useEffect(() => {
    if (material) {
      setCurrentAvailableStock(material.currentStock);
    }
  }, [material]);
  // Master records array and summary fetched from backend
  const [allMovements, setAllMovements] = useState<MovementRecord[]>([]);
  const [summary, setSummary] = useState<MaterialAuditSummary>({
    totalIn: 0,
    totalOut: 0,
    totalScrapReturned: 0,
    totalPiecesCut: 0,
    netChange: 0,
    currentStock: material?.currentStock || 0,
    unit: material?.unit || 'YARDS',
  });
  const [loading, setLoading] = useState<boolean>(true);
  const [isExportingPdf, setIsExportingPdf] = useState<boolean>(false);
  const [reconcileConfirmOpen, setReconcileConfirmOpen] = useState<boolean>(false);
  const [isReconciling, setIsReconciling] = useState<boolean>(false);

  // Opening / Adjustment Stock dialog states
  const [openingModalOpen, setOpeningModalOpen] = useState<boolean>(false);
  const [openingQty, setOpeningQty] = useState<string>('');
  const [openingDate, setOpeningDate] = useState<string>('');
  const [openingReason, setOpeningReason] = useState<string>('Opening Stock / Pre-System Balance Adjustment');
  const [isSubmittingOpening, setIsSubmittingOpening] = useState<boolean>(false);

  // Form input states
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');
  const [filterType, setFilterType] = useState<string>('ALL');

  // Active filters applied only when the user clicks "Filter"
  const [activeFilters, setActiveFilters] = useState<{
    startDate: string;
    endDate: string;
    filterType: string;
  }>({
    startDate: '',
    endDate: '',
    filterType: 'ALL',
  });

  const [page, setPage] = useState<number>(1);
  const PAGE_SIZE = 8;

  const { resolvedTheme } = useTheme();
  const dark = resolvedTheme === 'dark';

  const [editingMovement, setEditingMovement] = useState<MovementRecord | null>(null);
  const [deletingMovement, setDeletingMovement] = useState<MovementRecord | null>(null);
  const [isDeleting, setIsDeleting] = useState<boolean>(false);

  // Re-fetch updated material stock balance from backend
  const refreshCurrentStockBalance = async (itemId: number) => {
    try {
      const updatedItem = await get<RawMaterialItem>(`/raw-material-items/${itemId}`);
      if (updatedItem && typeof updatedItem.currentStock === 'number') {
        setCurrentAvailableStock(updatedItem.currentStock);
      }
    } catch {
      // Fallback silently if single fetch fails
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deletingMovement || !material) return;
    try {
      setIsDeleting(true);
      await del(`/raw-material-items/movements/${deletingMovement.id}`);
      toast.success('Movement record deleted and stock safely reverted');
      setDeletingMovement(null);
      fetchAllMovements(material.id);
      refreshCurrentStockBalance(material.id);
      onSuccess?.(); // ⭐ Main inventory page එකේ stock එකද ක්ෂණිකව update වේ
      onStockUpdated?.();
    } catch (err: any) {
      toast.error(err.message || 'Failed to delete movement record');
    } finally {
      setIsDeleting(false);
    }
  };

  const MOVEMENT_TYPE_OPTIONS = [
    { value: 'ALL', label: 'All Types' },
    { value: 'STOCK_IN', label: 'Stock In (PO)' },
    { value: 'PRODUCTION_USE', label: 'Production Use' },
    { value: 'SCRAP_RETURN', label: 'Scrap Return' },
    { value: 'DAMAGE_WASTE', label: 'Damage / Waste' },
    { value: 'AUDIT_ADJUST', label: 'Audit Adjust' },
  ];

  // Fetch all movements once when modal opens
  useEffect(() => {
    if (isOpen && material) {
      setStartDate('');
      setEndDate('');
      setFilterType('ALL');
      setActiveFilters({ startDate: '', endDate: '', filterType: 'ALL' });
      setPage(1);
      fetchAllMovements(material.id, { startDate: '', endDate: '', filterType: 'ALL' });
    }
  }, [isOpen, material?.id]);

  /**
   * Fetches enriched stock movements and KPI summary from the backend,
   * optionally scoped to Asia/Colombo (+05:30) date-range and movementType filters.
   */
  const fetchAllMovements = async (
    itemId: number,
    filters: { startDate?: string; endDate?: string; filterType?: string } = activeFilters
  ) => {
    try {
      setLoading(true);
      const params = new URLSearchParams();
      if (filters.startDate) params.set('startDate', filters.startDate);
      if (filters.endDate) params.set('endDate', filters.endDate);
      if (filters.filterType && filters.filterType !== 'ALL') {
        params.set('movementType', filters.filterType);
      }
      const qs = params.toString();
      const data = await get<MovementsApiResponse | MovementRecord[]>(
        `/raw-material-items/${itemId}/movements${qs ? `?${qs}` : ''}`
      );

      if (Array.isArray(data)) {
        setAllMovements(data);
        if (data.length > 0) {
          setCurrentAvailableStock(data[0].newStock);
        } else {
          refreshCurrentStockBalance(itemId);
        }
      } else {
        const list = Array.isArray(data?.movements) ? data.movements : [];
        setAllMovements(list);
        if (data?.summary) {
          setSummary(data.summary);
          setCurrentAvailableStock(data.summary.currentStock);
        } else if (list.length > 0) {
          setCurrentAvailableStock(list[0].newStock);
        } else {
          refreshCurrentStockBalance(itemId);
        }
      }

      onSuccess?.();
      onStockUpdated?.();
    } catch (err: any) {
      toast.error(err.message || 'Failed to load movement records');
      setAllMovements([]);
    } finally {
      setLoading(false);
    }
  };

  /**
   * Triggers idempotent backend ledger reconciliation (backfills missing PO STOCK_INs,
   * removes duplicate PRODUCTION_USE rows, and replays running balances >= 0).
   */
  const handleReconcileLedger = async () => {
    if (!material) return;
    try {
      setIsReconciling(true);
      const res = await post<{
        insertedPurchasesCount: number;
        insertedCutsCount?: number;
        removedDuplicatesCount: number;
        finalStock: number;
      }>(`/raw-material-items/${material.id}/reconcile-ledger`, {});

      toast.success(
        `Ledger reconciled: +${res.insertedPurchasesCount} purchase(s) restored, +${res.insertedCutsCount || 0} cut(s) synced, ${res.removedDuplicatesCount} duplicate(s) removed. Current Stock: ${res.finalStock} ${material.unit}`
      );
      setReconcileConfirmOpen(false);
      await fetchAllMovements(material.id, activeFilters);
      onSuccess?.();
      onStockUpdated?.();
    } catch (err: any) {
      toast.error(err.message || 'Failed to reconcile ledger');
    } finally {
      setIsReconciling(false);
    }
  };

  /**
   * Opens the Opening Stock / Balance Adjustment dialog, pre-filling any active deficit.
   */
  const handleOpenOpeningModal = () => {
    const deficit = summary.deficitQty ?? (currentAvailableStock < 0 ? Math.abs(currentAvailableStock) : 0);
    setOpeningQty(deficit > 0 ? String(deficit) : '');
    setOpeningDate(new Date().toISOString().split('T')[0]);
    setOpeningReason('Opening Stock / Pre-System Balance Adjustment');
    setOpeningModalOpen(true);
  };

  /**
   * Submits a positive Opening Stock / Balance Adjustment to the backend and refreshes the ledger.
   */
  const handleSubmitOpeningStock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!material) return;
    const qty = parseFloat(openingQty);
    if (isNaN(qty) || qty <= 0) {
      toast.error('Please enter a positive adjustment quantity');
      return;
    }

    try {
      setIsSubmittingOpening(true);
      const res = await post<{ finalStock: number }>(
        `/raw-material-items/${material.id}/opening-stock`,
        {
          quantity: qty,
          eventDate: openingDate || undefined,
          reason: openingReason.trim() || 'Opening Stock / Pre-System Balance Adjustment',
        }
      );
      toast.success(
        `Opening / Adjustment stock (+${qty} ${material.unit}) recorded. Balance: ${res.finalStock} ${material.unit}`
      );
      setOpeningModalOpen(false);
      await fetchAllMovements(material.id, activeFilters);
      onSuccess?.();
      onStockUpdated?.();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to record opening stock adjustment');
    } finally {
      setIsSubmittingOpening(false);
    }
  };

  /**
   * Downloads the corporate A4 PDF Material Audit & Usage Report for the active filter range.
   */
  const handleDownloadPdf = async () => {
    if (!material) return;
    try {
      setIsExportingPdf(true);
      await generateMaterialAuditPdf(
        {
          id: material.id,
          name: material.name,
          code: material.code,
          unit: material.unit,
          currentStock: currentAvailableStock,
        },
        filteredMovements,
        {
          ...summary,
          currentStock: currentAvailableStock,
          unit: material.unit,
        },
        activeFilters
      );
      toast.success('Material Audit PDF downloaded');
    } catch (err: any) {
      toast.error(err.message || 'Failed to generate PDF report');
    } finally {
      setIsExportingPdf(false);
    }
  };

  /**
   * Exports the active filtered audit rows to a native .xlsx Excel workbook.
   */
  const handleExportExcel = () => {
    if (!material) return;
    exportMaterialAuditExcel(
      {
        id: material.id,
        name: material.name,
        code: material.code,
        unit: material.unit,
        currentStock: currentAvailableStock,
      },
      filteredMovements,
      activeFilters,
      summary
    );
    toast.success('Material Audit Excel exported');
  };

  // Safe filter submission preventing page reload
  const handleApplyFilter = (e?: React.MouseEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    const nextFilters = { startDate, endDate, filterType };
    setActiveFilters(nextFilters);
    setPage(1);
    if (material) {
      fetchAllMovements(material.id, nextFilters);
    }
  };

  // Reset filters back to initial state
  const handleResetFilter = (e?: React.MouseEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    const reset = { startDate: '', endDate: '', filterType: 'ALL' };
    setStartDate('');
    setEndDate('');
    setFilterType('ALL');
    setActiveFilters(reset);
    setPage(1);
    if (material) {
      fetchAllMovements(material.id, reset);
    }
  };

  // Client-side mirror of active list (already filtered by backend, kept for instant reactivity)
  const filteredMovements = allMovements;

  // Compute pagination
  const totalCount = filteredMovements.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));

  // Slice active items for the current page view
  const paginatedMovements = React.useMemo(() => {
    const startIdx = (page - 1) * PAGE_SIZE;
    return filteredMovements.slice(startIdx, startIdx + PAGE_SIZE);
  }, [filteredMovements, page]);

  if (!material) return null;

  const activeDeficitQty =
    summary.deficitQty ?? (currentAvailableStock < 0 ? Math.abs(currentAvailableStock) : 0);
  const openingAdjIn = round2(summary.openingAdjustIn || 0);
  const returnedFromCutting = round2(summary.returnedFromCutting || 0);
  const grossOut = round2(summary.grossOut ?? summary.totalOut);

  const renderBadge = (type: MovementRecord['movementType']) => {
    switch (type) {
      case 'STOCK_IN':
        return (
          <Badge className="bg-blue-100 dark:bg-blue-950/60 text-blue-700 dark:text-blue-400 gap-1 text-[10px]">
            <PackagePlus className="size-3" /> Stock In (PO)
          </Badge>
        );
      case 'PRODUCTION_USE':
        return (
          <Badge className="bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400 gap-1 text-[10px]">
            <ArrowDownRight className="size-3" /> Production Use
          </Badge>
        );
      case 'SCRAP_RETURN':
        return (
          <Badge className="bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 gap-1 text-[10px]">
            <ArrowUpRight className="size-3" /> Scrap Return
          </Badge>
        );
      case 'DAMAGE_WASTE':
        return (
          <Badge className="bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-400 gap-1 text-[10px]">
            <AlertOctagon className="size-3" /> Damage / Waste
          </Badge>
        );
      case 'AUDIT_ADJUST':
        return (
          <Badge className="bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-400 gap-1 text-[10px]">
            <SlidersHorizontal className="size-3" /> Audit Adjust
          </Badge>
        );
      default:
        return (
          <Badge variant="outline" className="text-[10px]">
            {type}
          </Badge>
        );
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="w-full max-w-lg sm:max-w-3xl lg:max-w-5xl max-h-[92vh] flex flex-col p-4 sm:p-6 overflow-hidden">
        <DialogHeader className="pb-1 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-2 pr-6">
            <div className="flex items-center gap-2">
              <History className="size-5 text-indigo-600" />
              <DialogTitle>Stock Movement & Audit Log</DialogTitle>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {activeDeficitQty <= 0 && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleOpenOpeningModal}
                  disabled={loading}
                  className="h-7 text-[11px] gap-1 border-indigo-200 dark:border-indigo-900 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 cursor-pointer"
                >
                  <Plus className="size-3" />
                  Add Opening / Adjust Stock
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setReconcileConfirmOpen(true)}
                disabled={loading || isReconciling}
                className="h-7 text-[11px] gap-1 cursor-pointer"
              >
                <RefreshCw className={`size-3 ${isReconciling ? 'animate-spin' : ''}`} />
                Reconcile Ledger
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleExportExcel}
                disabled={loading || filteredMovements.length === 0}
                className="h-7 text-[11px] gap-1 cursor-pointer"
              >
                <FileSpreadsheet className="size-3" />
                Export Excel
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={handleDownloadPdf}
                disabled={loading || isExportingPdf || filteredMovements.length === 0}
                className="h-7 text-[11px] gap-1 bg-slate-900 hover:bg-slate-800 text-white dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200 cursor-pointer"
              >
                {isExportingPdf ? <Loader2 className="size-3 animate-spin" /> : <FileDown className="size-3" />}
                Download Audit PDF
              </Button>
            </div>
          </div>
          <DialogDescription className="text-xs">
            Item: <strong>{material.name}</strong> ({material.code || 'No Code'}) |{' '}
            {(summary.deficitQty ?? (currentAvailableStock < 0 ? Math.abs(currentAvailableStock) : 0)) > 0 ? (
              <>
                Available: <strong className="font-mono">0.00 {material.unit}</strong>{' '}
                <span className="text-rose-600 dark:text-rose-400 font-semibold font-mono">
                  (Deficit: -{formatQty2(summary.deficitQty ?? Math.abs(currentAvailableStock), true)} {material.unit})
                </span>
              </>
            ) : (
              <>
                Available Stock:{' '}
                <strong className="text-slate-800 dark:text-zinc-200 font-mono">
                  {formatQty2(currentAvailableStock, true)} {material.unit}
                </strong>
              </>
            )}
          </DialogDescription>
        </DialogHeader>

        {/* Unified Scrollable Body: Deficit Banner + KPI Cards + Filter Bar + Full Table/Cards */}
        <div
          className="flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-3 pr-1"
          style={{ WebkitOverflowScrolling: 'touch' }}
        >
        {/* Deficit Banner (when unrecorded stock / pre-system cuts cause a negative balance) */}
        {(summary.deficitQty ?? (currentAvailableStock < 0 ? Math.abs(currentAvailableStock) : 0)) > 0 && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/70 dark:bg-rose-950/30 px-3 py-2 text-xs text-rose-800 dark:text-rose-200">
            <div className="flex items-start sm:items-center gap-2">
              <AlertTriangle className="size-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5 sm:mt-0" />
              <span>
                <strong>Stock Deficit Detected:</strong>{' '}
                <span className="font-mono font-bold">
                  -{formatQty2(summary.deficitQty ?? Math.abs(currentAvailableStock), true)} {material.unit}
                </span>{' '}
                used before stock/GRN was recorded. Add a new GRN Purchase or record an Opening Stock Adjustment to reconcile.
              </span>
            </div>
            <Button
              type="button"
              size="sm"
              onClick={handleOpenOpeningModal}
              className="h-7 text-[11px] bg-rose-600 hover:bg-rose-700 text-white shrink-0 cursor-pointer"
            >
              <Plus className="size-3 mr-1" /> Add Opening / Adjust Stock
            </Button>
          </div>
        )}

        {/* Compact KPI Summary Pills for Active Filter Range */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
          <div className="rounded-lg border border-blue-200/70 dark:border-blue-900/50 bg-blue-50/60 dark:bg-blue-950/20 px-3 py-1.5">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-blue-700 dark:text-blue-400">
              Purchased (+In)
            </div>
            <div className="font-mono font-bold text-sm text-blue-900 dark:text-blue-200">
              +{formatQty2(summary.totalIn, true)} {material.unit}
            </div>
            {openingAdjIn > 0 && (
              <div className="text-[10px] font-mono text-blue-700/80 dark:text-blue-300/80">
                Opening / Adj: +{formatQty2(openingAdjIn, true)} {material.unit}
              </div>
            )}
          </div>
          <div className="rounded-lg border border-amber-200/70 dark:border-amber-900/50 bg-amber-50/60 dark:bg-amber-950/20 px-3 py-1.5">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-amber-700 dark:text-amber-400">
              Used in Cutting (-Out)
            </div>
            <div className="font-mono font-bold text-sm text-amber-900 dark:text-amber-200">
              -{formatQty2(summary.totalOut, true)} {material.unit}
            </div>
            {returnedFromCutting > 0 && (
              <div className="text-[10px] font-mono text-amber-700/80 dark:text-amber-300/80">
                Gross: {formatQty2(grossOut, true)} • Returned: -{formatQty2(returnedFromCutting, true)}
              </div>
            )}
          </div>
          <div className="rounded-lg border border-indigo-200/70 dark:border-indigo-900/50 bg-indigo-50/60 dark:bg-indigo-950/20 px-3 py-1.5">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-indigo-700 dark:text-indigo-400">
              Total Pieces Cut
            </div>
            <div className="font-mono font-bold text-sm text-indigo-900 dark:text-indigo-200">
              {summary.totalPiecesCut.toLocaleString()} Pcs
            </div>
          </div>
          {activeDeficitQty > 0 ? (
            <div className="rounded-lg border border-rose-200/80 dark:border-rose-900/60 bg-rose-50/70 dark:bg-rose-950/30 px-3 py-1.5">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-rose-700 dark:text-rose-400">
                Stock Deficit (Shortage)
              </div>
              <div className="font-mono font-bold text-sm text-rose-700 dark:text-rose-300">
                -{formatQty2(activeDeficitQty, true)} {material.unit}
              </div>
              <div className="text-[10px] text-rose-600/80 dark:text-rose-400/80">
                Available: {formatQty2(summary.availableStock ?? 0, true)} {material.unit} • Pending GRN / Opening Stock
              </div>
            </div>
          ) : (
            <div className="rounded-lg border border-emerald-200/70 dark:border-emerald-900/50 bg-emerald-50/60 dark:bg-emerald-950/20 px-3 py-1.5">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
                Available Stock
              </div>
              <div className="font-mono font-bold text-sm text-emerald-900 dark:text-emerald-200">
                {formatQty2(summary.actualBalance ?? currentAvailableStock, true)} {material.unit}
              </div>
            </div>
          )}
        </div>

        {/* Date Filter & Type Filter Bar */}
        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 text-xs">
          <div className="flex items-center gap-1.5 w-full sm:w-36">
            <span className="text-[11px] font-semibold text-slate-500 shrink-0">From:</span>
            <DatePicker
              date={startDate ? new Date(startDate) : undefined}
              onDateChange={(d) => {
                if (!d) {
                  setStartDate('');
                  return;
                }
                const yr = d.getFullYear();
                const mo = String(d.getMonth() + 1).padStart(2, '0');
                const dy = String(d.getDate()).padStart(2, '0');
                setStartDate(`${yr}-${mo}-${dy}`);
              }}
              placeholder="Start date"
              className="h-8 text-xs w-full"
            />
          </div>

          <div className="flex items-center gap-1.5 w-full sm:w-36">
            <span className="text-[11px] font-semibold text-slate-500 shrink-0">To:</span>
            <DatePicker
              date={endDate ? new Date(endDate) : undefined}
              onDateChange={(d) => {
                if (!d) {
                  setEndDate('');
                  return;
                }
                const yr = d.getFullYear();
                const mo = String(d.getMonth() + 1).padStart(2, '0');
                const dy = String(d.getDate()).padStart(2, '0');
                setEndDate(`${yr}-${mo}-${dy}`);
              }}
              placeholder="End date"
              className="h-8 text-xs w-full"
            />
          </div>

          {/* ⭐ Shadcn SearchableSelect with 2 Types */}
          <div className="col-span-2 sm:w-40 w-full">
            <SearchableSelect
              value={filterType}
              onValueChange={(val) => setFilterType(val)}
              options={MOVEMENT_TYPE_OPTIONS}
              placeholder="Select Type"
              searchPlaceholder="Search type..."
              dark={dark}
              className="h-8 w-full"
            />
          </div>

          {/* Apply Filter Button */}
          <Button type="button" size="sm" onClick={handleApplyFilter} className="h-8 text-xs px-3 w-full sm:w-auto">
            Filter
          </Button>

          {/* Reset Filter Button */}
          {(startDate || endDate || filterType !== 'ALL') && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleResetFilter}
              className="h-8 text-xs px-2 text-slate-500 w-full sm:w-auto"
            >
              <RotateCcw className="size-3 mr-1" /> Reset
            </Button>
          )}

          {/* Total logs counter */}
          <div className="col-span-2 sm:ml-auto text-[11px] text-slate-400 text-right sm:text-left">
            Total Logs: <strong className="text-slate-700 dark:text-zinc-200">{totalCount}</strong>
          </div>
        </div>

        {/* ── Mobile Audit Cards (< 1024px) ── */}
        <div className="block lg:hidden space-y-2.5">
          {loading ? (
            <div className="text-center py-8">
              <Loader2 className="size-5 animate-spin mx-auto text-indigo-500" />
              <span className="text-xs text-slate-400 mt-1 block">Loading logs...</span>
            </div>
          ) : paginatedMovements.length === 0 ? (
            <div className="p-6 text-center text-slate-400 text-xs rounded-xl border border-dashed border-slate-200 dark:border-zinc-800 bg-slate-50/40 dark:bg-zinc-900/30">
              No movements found for the selected period.
            </div>
          ) : (
            paginatedMovements.map((m) => {
              const isDeduction = m.movementType === 'PRODUCTION_USE' || m.movementType === 'DAMAGE_WASTE';
              const displayDate = m.eventDate || m.createdAt;
              return (
                <div
                  key={m.id}
                  className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 p-3 shadow-xs space-y-2 text-xs"
                >
                  <div className="flex items-center justify-between pb-1.5 border-b border-slate-100 dark:border-zinc-800/80">
                    <span className="font-mono text-[11px] text-slate-500">
                      {formatColomboDateTime(displayDate)}
                    </span>

                    <div className="flex items-center gap-1.5">
                      {renderBadge(m.movementType)}
                      <DropdownMenu modal={false}>
                        <DropdownMenuTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="size-7 text-slate-500 hover:text-slate-900 dark:hover:text-white"
                          >
                            <MoreVertical className="size-3.5" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-36 text-xs font-medium">
                          <DropdownMenuItem
                            onClick={() => setEditingMovement(m)}
                            className="gap-2 cursor-pointer text-slate-700 dark:text-zinc-300"
                          >
                            <Edit2 className="size-3.5 text-slate-500" />
                            Edit Record
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            onClick={() => setDeletingMovement(m)}
                            className="gap-2 cursor-pointer text-rose-600 focus:text-rose-700 focus:bg-rose-50 dark:focus:bg-rose-950/30"
                          >
                            <Trash2 className="size-3.5 text-rose-600" />
                            Delete & Revert
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </div>

                  <div className="space-y-0.5">
                    <div className="font-semibold text-slate-900 dark:text-zinc-100 text-xs">
                      {m.itemDescription || m.reference || '-'}
                    </div>
                    {m.referenceCode && m.referenceCode !== '-' && (
                      <div className="text-[11px] font-mono text-indigo-600 dark:text-indigo-400">
                        Ref: {m.referenceCode}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100 dark:border-zinc-800/80">
                    <div className="flex items-center gap-3">
                      <span
                        className={`font-mono font-bold text-xs ${
                          isDeduction
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-emerald-600 dark:text-emerald-400'
                        }`}
                      >
                        {isDeduction ? '-' : '+'}{formatQty2(m.quantity, true)} {m.unit || material.unit}
                      </span>
                      {m.movementType === 'PRODUCTION_USE' && m.piecesCut ? (
                        <span className="text-[11px] font-mono font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/40 px-1.5 py-0.5 rounded">
                          {m.piecesCut} Pcs Cut
                        </span>
                      ) : null}
                    </div>

                    <div className="text-[11px] font-mono text-slate-500">
                      Stock: {formatQty2(m.previousStock, true)} →{' '}
                      <strong className={m.newStock < 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-900 dark:text-white'}>
                        {formatQty2(m.newStock, true)}
                      </strong>
                      {m.newStock < 0 && (
                        <span className="ml-1 text-[9px] font-sans font-semibold text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 px-1 py-0.5 rounded">
                          Deficit
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* ── Desktop Viewport (>= 1024px) Table ── */}
        <div className="hidden lg:block overflow-x-auto rounded-xl border border-slate-200 dark:border-zinc-800">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-36">Date</TableHead>
                <TableHead className="w-32 text-center">Type</TableHead>
                <TableHead className="min-w-[200px]">Garment / Supplier & Ref</TableHead>
                <TableHead className="w-28 text-right">Qty (Unit)</TableHead>
                <TableHead className="w-24 text-right">Pieces Cut</TableHead>
                <TableHead className="w-32 text-right">Stock (Prev → New)</TableHead>
                <TableHead className="w-14 text-center">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                <TableRow>
                  <TableCell colSpan={7} className="text-center py-8">
                    <Loader2 className="size-5 animate-spin mx-auto text-indigo-500" />
                    <span className="text-xs text-slate-400 mt-1 block">Loading logs...</span>
                  </TableCell>
                </TableRow>
              ) : paginatedMovements.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={7} className="text-center py-8 text-xs text-slate-400">
                    No movements found for the selected period.
                  </TableCell>
                </TableRow>
              ) : (
                paginatedMovements.map((m) => {
                  const isDeduction = m.movementType === 'PRODUCTION_USE' || m.movementType === 'DAMAGE_WASTE';
                  const displayDate = m.eventDate || m.createdAt;
                  return (
                    <TableRow key={m.id} className="text-xs">
                      <TableCell className="font-mono text-[11px] text-slate-500 whitespace-nowrap">
                        {formatColomboDateTime(displayDate)}
                      </TableCell>
                      <TableCell className="text-center">{renderBadge(m.movementType)}</TableCell>
                      <TableCell className="text-slate-800 dark:text-zinc-200">
                        <div className="font-medium leading-snug">
                          {m.itemDescription || m.reference || '-'}
                        </div>
                        {m.referenceCode && m.referenceCode !== '-' && (
                          <div className="text-[11px] font-mono text-slate-500 dark:text-zinc-400">
                            Ref: {m.referenceCode}
                          </div>
                        )}
                      </TableCell>
                      <TableCell
                        className={`text-right font-mono font-bold whitespace-nowrap ${
                          isDeduction
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-emerald-600 dark:text-emerald-400'
                        }`}
                      >
                        {isDeduction ? '-' : '+'}
                        {formatQty2(m.quantity, true)} {m.unit || material.unit}
                      </TableCell>
                      <TableCell className="text-right font-mono text-xs text-slate-700 dark:text-zinc-300 whitespace-nowrap">
                        {m.movementType === 'PRODUCTION_USE' && m.piecesCut ? `${m.piecesCut} Pcs` : '—'}
                      </TableCell>
                      <TableCell className="text-right font-mono text-[11px] text-slate-500 whitespace-nowrap">
                        {formatQty2(m.previousStock, true)} →{' '}
                        <span className={`font-semibold ${m.newStock < 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-800 dark:text-zinc-200'}`}>
                          {formatQty2(m.newStock, true)}
                        </span>
                        {m.newStock < 0 && (
                          <span className="ml-1 text-[9px] font-sans font-semibold text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 px-1 py-0.5 rounded">
                            Deficit
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="text-center p-1">
                        <DropdownMenu modal={false}>
                          <DropdownMenuTrigger asChild>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="size-7 text-slate-500 hover:text-slate-900 dark:hover:text-white mx-auto flex"
                            >
                              <MoreVertical className="size-3.5" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-36 text-xs font-medium">
                            <DropdownMenuItem
                              onClick={() => setEditingMovement(m)}
                              className="gap-2 cursor-pointer text-slate-700 dark:text-zinc-300"
                            >
                              <Edit2 className="size-3.5 text-slate-500" />
                              Edit Record
                            </DropdownMenuItem>

                            <DropdownMenuSeparator />

                            <DropdownMenuItem
                              onClick={() => setDeletingMovement(m)}
                              className="gap-2 cursor-pointer text-rose-600 focus:text-rose-700 focus:bg-rose-50 dark:focus:bg-rose-950/30"
                            >
                              <Trash2 className="size-3.5 text-rose-600" />
                              Delete & Revert
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>
        </div>

        {/* Pagination Controls Footer */}
        <div className="shrink-0 flex items-center justify-between pt-2 px-1 text-xs border-t border-slate-100 dark:border-zinc-800/70">
          <span className="text-slate-400 text-[11px]">
            Page {page} of {totalPages}
          </span>
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={page <= 1 || loading}
              onClick={() => setPage((prev) => Math.max(1, prev - 1))}
              className="h-7 px-2 cursor-pointer"
            >
              <ChevronLeft className="size-3.5" />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={page >= totalPages || loading}
              onClick={() => setPage((prev) => Math.min(totalPages, prev + 1))}
              className="h-7 px-2 cursor-pointer"
            >
              <ChevronRight className="size-3.5" />
            </Button>
          </div>
        </div>
      </DialogContent>

      {/* Opening Stock / Balance Adjustment Dialog */}
      <Dialog open={openingModalOpen} onOpenChange={(open) => !open && setOpeningModalOpen(false)}>
        <DialogContent className="w-full max-w-md p-4 sm:p-6">
          <DialogHeader>
            <DialogTitle>Add Opening / Adjustment Stock</DialogTitle>
            <DialogDescription className="text-xs">
              Record pre-system warehouse stock or a positive audit adjustment for{' '}
              <strong>{material.name}</strong> ({material.unit}) without creating a supplier invoice.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmitOpeningStock} className="space-y-3 text-xs">
            <div className="space-y-1">
              <label className="font-semibold text-slate-700 dark:text-zinc-300">
                Quantity ({material.unit}) *
              </label>
              <Input
                type="number"
                step="0.01"
                min="0.01"
                required
                value={openingQty}
                onChange={(e) => setOpeningQty(e.target.value)}
                placeholder="e.g. 250"
                className="h-9 font-mono"
              />
            </div>
            <div className="space-y-1">
              <label className="font-semibold text-slate-700 dark:text-zinc-300">
                Effective Date (+05:30)
              </label>
              <DatePicker
                date={openingDate ? new Date(openingDate) : undefined}
                onDateChange={(d) => {
                  if (!d) {
                    setOpeningDate('');
                    return;
                  }
                  const yr = d.getFullYear();
                  const mo = String(d.getMonth() + 1).padStart(2, '0');
                  const dy = String(d.getDate()).padStart(2, '0');
                  setOpeningDate(`${yr}-${mo}-${dy}`);
                }}
                placeholder="Select effective date"
                className="h-9 w-full"
              />
            </div>
            <div className="space-y-1">
              <label className="font-semibold text-slate-700 dark:text-zinc-300">
                Reason / Audit Note
              </label>
              <Input
                type="text"
                value={openingReason}
                onChange={(e) => setOpeningReason(e.target.value)}
                placeholder="Opening Stock / Pre-System Balance Adjustment"
                className="h-9"
              />
            </div>
            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setOpeningModalOpen(false)}
                disabled={isSubmittingOpening}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={isSubmittingOpening} className="bg-indigo-600 hover:bg-indigo-700 text-white">
                {isSubmittingOpening ? 'Saving...' : 'Record Opening Stock'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Reconcile Ledger Confirmation Alert Dialog */}
      <AlertDialog open={reconcileConfirmOpen} onOpenChange={(open) => !open && setReconcileConfirmOpen(false)}>
        <AlertDialogContent className="w-full max-w-md p-4 sm:p-6">
          <AlertDialogHeader>
            <AlertDialogTitle>Reconcile Material Ledger?</AlertDialogTitle>
            <AlertDialogDescription>
              This will scan all purchase orders and cutting logs for{' '}
              <strong className="text-slate-900 dark:text-white">{material.name}</strong>, backfill any missing{' '}
              <code className="text-xs">STOCK_IN</code> purchase entries, remove duplicate{' '}
              <code className="text-xs">PRODUCTION_USE</code> deductions, and replay the running stock balance
              chronologically (non-negative).
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="mt-2">
            <AlertDialogCancel disabled={isReconciling}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleReconcileLedger}
              disabled={isReconciling}
              className="bg-indigo-600 hover:bg-indigo-700 text-white"
            >
              {isReconciling ? 'Reconciling...' : 'Confirm & Reconcile'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Delete Confirmation Alert Dialog */}
      <AlertDialog open={Boolean(deletingMovement)} onOpenChange={(open) => !open && setDeletingMovement(null)}>
        <AlertDialogContent className="w-full max-w-lg sm:max-w-2xl max-h-[90vh] overflow-y-auto p-4 sm:p-6">
          <AlertDialogHeader>
            <AlertDialogTitle>Are you absolutely sure?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently delete this movement record. The stock deduction or addition of{' '}
              <strong className="text-slate-900 dark:text-white">
                {deletingMovement?.quantity} {material.unit}
              </strong>{' '}
              will be immediately reversed back to active warehouse stock.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="sticky bottom-0 bg-white/95 dark:bg-zinc-950/95 backdrop-blur-sm pt-3 pb-1 border-t border-slate-100 dark:border-zinc-800 mt-2">
            <AlertDialogCancel disabled={isDeleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDeleteConfirm}
              disabled={isDeleting}
              className="bg-rose-600 hover:bg-rose-700 text-white"
            >
              {isDeleting ? 'Reverting...' : 'Delete & Revert Stock'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Edit Movement Modal */}
      {editingMovement && (
        <MaterialStockActionModal
          isOpen={Boolean(editingMovement)}
          onClose={() => setEditingMovement(null)}
          material={material}
          mode={editingMovement.movementType === 'SCRAP_RETURN' ? 'SCRAP_RETURN' : 'DEDUCT'}
          editingMovement={editingMovement}
          onSuccess={() => {
            setEditingMovement(null);
            fetchAllMovements(material.id);
            refreshCurrentStockBalance(material.id);
            onSuccess?.(); // ⭐ Main inventory page එකේ stock එකද ක්ෂණිකව update වේ
          }}
        />
      )}
    </Dialog>
  );
};
import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  startOfDay,
  endOfDay,
  startOfWeek,
  endOfWeek,
  startOfMonth,
  endOfMonth,
  addDays,
  subDays,
} from 'date-fns';
import { get, patch } from '../lib/api';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Badge } from '../components/ui/badge';
import { DateRangePicker, type DateRange } from '../components/ui/date-range-picker';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '../components/ui/dialog';
import { TablePagination } from '../components/common/TablePagination';
import { SearchableSelect, type SearchableSelectOption } from '../components/ui/searchable-select';
import { toast } from 'react-toastify';
import {
  Search,
  RefreshCw,
  RotateCcw,
  CheckCircle2,
  MessageSquareText,
  AlertTriangle,
  Landmark,
  X,
  Calendar,
  Loader2,
  Phone,
  SlidersHorizontal,
  ChevronDown,
  ChevronUp,
  Lock,
} from 'lucide-react';

export interface CustomerChequeAllocation {
  paymentId: number;
  orderId: number;
  invoiceNumber: string;
  amount: number;
  chequeStatus: string;
}

export interface CustomerChequeItem {
  id: number;
  paymentIds?: number[];
  chequeGroupId?: string;
  orderId: number;
  invoiceNumber: string;
  invoiceNumbers?: string[];
  allocations?: CustomerChequeAllocation[];
  customerId: number | null;
  customerName: string;
  customerPhone: string;
  customerAddress: string | null;
  customerCity: string | null;
  customerCurrentDue: number;
  receiptId: number | null;
  receiptNumber: string | null;
  chequeNumber: string;
  bankName: string;
  reference: string;
  amount: number;
  chequeStatus: 'PENDING' | 'CLEARED' | 'BOUNCED';
  chequeDescription: string;
  maturityDate: string;
  receivedDate: string;
  isOverdue: boolean;
  daysUntilMaturity: number;
  isDueWithin7Days: boolean;
}

export interface ChequesSummary {
  totalCount: number;
  totalAmount: number;
  pendingCount: number;
  pendingAmount: number;
  clearedCount: number;
  clearedAmount: number;
  bouncedCount: number;
  bouncedAmount: number;
  overdueCount: number;
  overdueAmount: number;
  dueWithin7DaysCount: number;
  dueWithin7DaysAmount: number;
}

type DatePreset = 'all' | 'overdue' | 'today' | 'week' | 'month' | 'next30' | 'custom';
type StatusTab = 'ALL' | 'PENDING' | 'CLEARED' | 'BOUNCED';

const PAGE_SIZE = 15;

const BOUNCE_REASON_CHIPS = [
  'Insufficient Funds',
  'Signature Mismatch',
  'Account Closed',
  'Payment Stopped',
  'Customer Requested Hold',
];

/**
 * Formats a Date or ISO string into local YYYY-MM-DD without UTC timezone drift.
 */
function formatLocalYMD(dateInput?: Date | string | null): string {
  if (!dateInput) return '-';
  const d = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
  if (isNaN(d.getTime())) return '-';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Formats a numeric currency value as Sri Lankan Rupees (Rs. X,XXX.XX).
 */
function formatRs(val: number): string {
  return `Rs. ${(Number(val) || 0).toLocaleString('en-LK', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export const ChequesPage: React.FC = () => {
  const { user } = useAuth();
  const { resolvedTheme } = useTheme();
  const dark = resolvedTheme === 'dark';

  const canMutate = ['SUPER_ADMIN', 'ADMIN', 'STAFF', 'CASHIER'].includes(String(user?.role || '').toUpperCase());

  // Data & Loading State
  const [cheques, setCheques] = useState<CustomerChequeItem[]>([]);
  const [summary, setSummary] = useState<ChequesSummary>({
    totalCount: 0,
    totalAmount: 0,
    pendingCount: 0,
    pendingAmount: 0,
    clearedCount: 0,
    clearedAmount: 0,
    bouncedCount: 0,
    bouncedAmount: 0,
    overdueCount: 0,
    overdueAmount: 0,
    dueWithin7DaysCount: 0,
    dueWithin7DaysAmount: 0,
  });
  const [loading, setLoading] = useState<boolean>(true);

  // Filter & Search State
  const [searchInput, setSearchInput] = useState<string>('');
  const [debouncedSearch, setDebouncedSearch] = useState<string>('');
  const [descriptionFilter, setDescriptionFilter] = useState<string>('ALL');
  const [descriptionTags, setDescriptionTags] = useState<Array<{ label: string; count: number; totalAmount: number }>>([]);
  const [emptyDescriptionCount, setEmptyDescriptionCount] = useState<number>(0);
  const [expandedAllocations, setExpandedAllocations] = useState<Record<number, boolean>>({});
  const [statusTab, setStatusTab] = useState<StatusTab>('ALL');
  const [dateField, setDateField] = useState<'chequeDate' | 'createdAt'>('chequeDate');
  const [datePreset, setDatePreset] = useState<DatePreset>('all');
  const [customRange, setCustomRange] = useState<DateRange | undefined>(undefined);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState<boolean>(false);

  // Action Modals State
  const [returnModalCheque, setReturnModalCheque] = useState<CustomerChequeItem | null>(null);
  const [returnDescription, setReturnDescription] = useState<string>('');
  const [clearModalCheque, setClearModalCheque] = useState<CustomerChequeItem | null>(null);
  const [clearDescription, setClearDescription] = useState<string>('');
  const [noteModalCheque, setNoteModalCheque] = useState<CustomerChequeItem | null>(null);
  const [noteDescription, setNoteDescription] = useState<string>('');
  const [submittingAction, setSubmittingAction] = useState<boolean>(false);

  // Debounce search input
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 280);
    return () => clearTimeout(timer);
  }, [searchInput]);

  // Compute effective startDate / endDate YYYY-MM-DD and status override for 'overdue' preset
  const activeDateParams = useMemo(() => {
    const now = new Date();
    if (datePreset === 'all') {
      return { startDate: undefined, endDate: undefined, forceOverdue: false };
    }
    if (datePreset === 'overdue') {
      return {
        startDate: undefined,
        endDate: formatLocalYMD(subDays(now, 1)),
        forceOverdue: true,
      };
    }
    if (datePreset === 'today') {
      const todayStr = formatLocalYMD(now);
      return { startDate: todayStr, endDate: todayStr, forceOverdue: false };
    }
    if (datePreset === 'week') {
      return {
        startDate: formatLocalYMD(startOfWeek(now, { weekStartsOn: 1 })),
        endDate: formatLocalYMD(endOfWeek(now, { weekStartsOn: 1 })),
        forceOverdue: false,
      };
    }
    if (datePreset === 'month') {
      return {
        startDate: formatLocalYMD(startOfMonth(now)),
        endDate: formatLocalYMD(endOfMonth(now)),
        forceOverdue: false,
      };
    }
    if (datePreset === 'next30') {
      return {
        startDate: formatLocalYMD(startOfDay(now)),
        endDate: formatLocalYMD(endOfDay(addDays(now, 30))),
        forceOverdue: false,
      };
    }
    if (datePreset === 'custom' && customRange?.from) {
      return {
        startDate: formatLocalYMD(customRange.from),
        endDate: formatLocalYMD(customRange.to || customRange.from),
        forceOverdue: false,
      };
    }
    return { startDate: undefined, endDate: undefined, forceOverdue: false };
  }, [datePreset, customRange]);

  /**
   * Fetches all consolidated physical customer cheques matching current search,
   * description/party tag, status, and date filters.
   */
  const fetchCheques = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (debouncedSearch) params.set('search', debouncedSearch);
      if (descriptionFilter && descriptionFilter !== 'ALL') params.set('description', descriptionFilter);
      params.set('status', activeDateParams.forceOverdue ? 'OVERDUE' : statusTab);
      params.set('dateField', dateField);
      if (activeDateParams.startDate) params.set('startDate', activeDateParams.startDate);
      if (activeDateParams.endDate) params.set('endDate', activeDateParams.endDate);

      const res = await get<{
        summary: ChequesSummary;
        cheques: CustomerChequeItem[];
        descriptionTags?: Array<{ label: string; count: number; totalAmount: number }>;
        emptyDescriptionCount?: number;
      }>(
        `/payments/cheques?${params.toString()}`
      );
      const rawCheques = Array.isArray(res?.cheques) ? res.cheques : [];
      // Sort strictly by the active dateField:
      // - 'createdAt' (Received Date): most recently received first (DESC)
      // - 'chequeDate' (Maturity Date): soonest maturity first (ASC)
      const sortedCheques = [...rawCheques].sort((a: CustomerChequeItem, b: CustomerChequeItem) => {
        if (dateField === 'createdAt') {
          const rA = a.receivedDate ? new Date(a.receivedDate).getTime() : 0;
          const rB = b.receivedDate ? new Date(b.receivedDate).getTime() : 0;
          const safeRA = isNaN(rA) ? 0 : rA;
          const safeRB = isNaN(rB) ? 0 : rB;
          if (safeRA !== safeRB) return safeRB - safeRA;
          return (Number(b.id) || 0) - (Number(a.id) || 0);
        }
        const tA = a.maturityDate ? new Date(a.maturityDate).getTime() : Infinity;
        const tB = b.maturityDate ? new Date(b.maturityDate).getTime() : Infinity;
        const safeA = isNaN(tA) ? Infinity : tA;
        const safeB = isNaN(tB) ? Infinity : tB;
        if (safeA !== safeB) return safeA - safeB;
        return (Number(a.id) || 0) - (Number(b.id) || 0);
      });
      setCheques(sortedCheques);
      if (res?.summary) setSummary(res.summary);
      if (Array.isArray(res?.descriptionTags)) setDescriptionTags(res.descriptionTags);
      if (typeof res?.emptyDescriptionCount === 'number') setEmptyDescriptionCount(res.emptyDescriptionCount);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to load customer cheques');
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, descriptionFilter, statusTab, dateField, activeDateParams]);

  useEffect(() => {
    fetchCheques();
  }, [fetchCheques]);

  // Reset pagination whenever filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [debouncedSearch, descriptionFilter, statusTab, dateField, datePreset, customRange]);

  const descriptionFilterOptions = useMemo<SearchableSelectOption[]>(() => {
    const opts: SearchableSelectOption[] = [
      { value: 'ALL', label: 'All Descriptions' },
    ];
    if (emptyDescriptionCount > 0) {
      opts.push({ value: '__EMPTY__', label: `No Description (${emptyDescriptionCount})` });
    }
    for (const tag of descriptionTags) {
      opts.push({ value: tag.label, label: `${tag.label} (${tag.count})` });
    }
    return opts;
  }, [descriptionTags, emptyDescriptionCount]);

  const toggleAllocationExpand = (chequeId: number) => {
    setExpandedAllocations((prev) => ({ ...prev, [chequeId]: !prev[chequeId] }));
  };

  // Pagination math
  const totalPages = Math.max(1, Math.ceil(cheques.length / PAGE_SIZE));
  const paginatedCheques = useMemo(() => {
    const start = (currentPage - 1) * PAGE_SIZE;
    return cheques.slice(start, start + PAGE_SIZE);
  }, [cheques, currentPage]);

  /**
   * Builds relative maturity countdown pill metadata for a cheque.
   */
  const getMaturityBadge = (chq: CustomerChequeItem) => {
    if (chq.chequeStatus === 'CLEARED') {
      return {
        label: 'Cleared',
        cls: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/20',
      };
    }
    if (chq.chequeStatus === 'BOUNCED') {
      return {
        label: 'Returned',
        cls: 'bg-rose-500/10 text-rose-700 dark:text-rose-400 border-rose-500/20',
      };
    }
    if (chq.daysUntilMaturity < 0) {
      return {
        label: `Overdue ${Math.abs(chq.daysUntilMaturity)}d`,
        cls: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30 font-bold',
      };
    }
    if (chq.daysUntilMaturity === 0) {
      return {
        label: 'Due Today',
        cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30 font-bold',
      };
    }
    return {
      label: `In ${chq.daysUntilMaturity}d`,
      cls: 'bg-sky-500/10 text-sky-700 dark:text-sky-400 border-sky-500/20',
    };
  };

  /**
   * Opens the Cheque Return (Bounce) confirmation modal with pre-filled existing description.
   */
  const openReturnModal = (chq: CustomerChequeItem) => {
    if (!canMutate || chq.chequeStatus === 'BOUNCED') return;
    setReturnModalCheque(chq);
    setReturnDescription(chq.chequeDescription || '');
  };

  /**
   * Appends or sets a quick bounce reason chip inside the Return Cheque textarea.
   */
  const handleAddReasonChip = (chip: string) => {
    setReturnDescription((prev) => {
      const trimmed = prev.trim();
      if (!trimmed) return chip;
      if (trimmed.toLowerCase().includes(chip.toLowerCase())) return prev;
      return `${trimmed} — ${chip}`;
    });
  };

  /**
   * Submits atomic Cheque Return (BOUNCED), reversing invoice credit & adding amount to customer due.
   */
  const handleConfirmReturnCheque = async () => {
    if (!returnModalCheque) return;
    if (!returnDescription.trim()) {
      toast.warning('Please enter a brief description of what happened to this cheque.');
      return;
    }
    setSubmittingAction(true);
    try {
      const res = await patch<any>(`/payments/cheques/${returnModalCheque.id}/status`, {
        chequeStatus: 'BOUNCED',
        chequeDescription: returnDescription.trim(),
        paymentIds: returnModalCheque.paymentIds,
      });
      toast.success(res?.message || 'Cheque marked as Returned and added to customer due.');
      setReturnModalCheque(null);
      setReturnDescription('');
      await fetchCheques();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to return cheque');
    } finally {
      setSubmittingAction(false);
    }
  };

  /**
   * Opens the Mark Cleared confirmation modal (especially informative when restoring a BOUNCED cheque).
   */
  const openClearModal = (chq: CustomerChequeItem) => {
    if (!canMutate || chq.chequeStatus === 'BOUNCED') return;
    setClearModalCheque(chq);
    setClearDescription(chq.chequeDescription || '');
  };

  /**
   * Marks a cheque as CLEARED (Realized), restoring invoice credit if previously BOUNCED.
   */
  const handleConfirmClearCheque = async () => {
    if (!clearModalCheque) return;
    setSubmittingAction(true);
    try {
      const res = await patch<any>(`/payments/cheques/${clearModalCheque.id}/status`, {
        chequeStatus: 'CLEARED',
        chequeDescription: clearDescription.trim(),
        paymentIds: clearModalCheque.paymentIds,
      });
      toast.success(res?.message || 'Cheque marked as Cleared.');
      setClearModalCheque(null);
      setClearDescription('');
      await fetchCheques();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to clear cheque');
    } finally {
      setSubmittingAction(false);
    }
  };

  /**
   * Opens the Edit Description / Audit Note modal for any cheque.
   */
  const openNoteModal = (chq: CustomerChequeItem) => {
    if (!canMutate || chq.chequeStatus === 'BOUNCED') return;
    setNoteModalCheque(chq);
    setNoteDescription(chq.chequeDescription || '');
  };

  /**
   * Saves updated chequeDescription (@db.Text) without modifying cheque status.
   */
  const handleSaveDescription = async () => {
    if (!noteModalCheque) return;
    setSubmittingAction(true);
    try {
      await patch(`/payments/cheques/${noteModalCheque.id}/description`, {
        chequeDescription: noteDescription.trim(),
        paymentIds: noteModalCheque.paymentIds,
      });
      toast.success('Cheque note updated.');
      setNoteModalCheque(null);
      setNoteDescription('');
      await fetchCheques();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to save cheque note');
    } finally {
      setSubmittingAction(false);
    }
  };

  const statusTabs: Array<{ id: StatusTab; label: string; count: number }> = [
    { id: 'ALL', label: 'All', count: summary.totalCount },
    { id: 'PENDING', label: 'Pending', count: summary.pendingCount },
    { id: 'CLEARED', label: 'Cleared', count: summary.clearedCount },
    { id: 'BOUNCED', label: 'Returned', count: summary.bouncedCount },
  ];

  const activeFilterCount =
    (dateField !== 'chequeDate' ? 1 : 0) +
    (datePreset !== 'all' ? 1 : 0) +
    (statusTab !== 'ALL' ? 1 : 0) +
    (descriptionFilter !== 'ALL' ? 1 : 0);

  const handleResetFilters = () => {
    setDateField('chequeDate');
    setDatePreset('all');
    setCustomRange(undefined);
    setStatusTab('ALL');
    setDescriptionFilter('ALL');
  };

  const datePresets: Array<{ id: DatePreset; label: string }> = [
    { id: 'all', label: 'All' },
    { id: 'overdue', label: 'Overdue' },
    { id: 'today', label: 'Today' },
    { id: 'week', label: 'This Week' },
    { id: 'month', label: 'This Month' },
    { id: 'next30', label: 'Next 30 Days' },
  ];

  return (
    <div className="space-y-5 pb-10">
      {/* Header Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
              <Landmark className="size-5" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                Customer Cheques &amp; Returns
              </h1>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-zinc-400">
                Track all customer cheques, maturity timelines, bounce/return due adjustments, and detailed status logs
              </p>
            </div>
          </div>
        </div>

        {/* Header Action: Refresh only (PDF/Excel exports centralized in Reports -> Cheque Ledger) */}
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={fetchCheques}
            disabled={loading}
            className="h-9 gap-1.5 text-xs font-semibold"
          >
            <RefreshCw className={`size-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </Button>
        </div>
      </div>

      {/* 5 Executive KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
        {/* 1. TOTAL CHEQUES */}
        <div
          onClick={() => {
            setDatePreset('all');
            setStatusTab('ALL');
          }}
          className={`p-3.5 sm:p-4 rounded-2xl border cursor-pointer transition-all ${
            dark ? 'bg-zinc-900/70 border-zinc-800/80 hover:border-zinc-700' : 'bg-white border-slate-200 shadow-sm hover:border-slate-300'
          }`}
        >
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-zinc-500">
            Total Cheques
          </p>
          <p className="text-lg sm:text-xl font-bold mt-1 font-mono tabular-nums text-slate-900 dark:text-white">
            {formatRs(summary.totalAmount)}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-1">
            {summary.totalCount} {summary.totalCount === 1 ? 'Cheque' : 'Cheques'} recorded
          </p>
        </div>

        {/* 2. PENDING */}
        <div
          onClick={() => {
            if (datePreset === 'overdue') setDatePreset('all');
            setStatusTab('PENDING');
          }}
          className={`p-3.5 sm:p-4 rounded-2xl border cursor-pointer transition-all ${
            dark ? 'bg-zinc-900/70 border-amber-500/20 hover:border-amber-500/40' : 'bg-amber-50/40 border-amber-200/80 shadow-sm hover:border-amber-300'
          }`}
        >
          <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-600 dark:text-amber-400">
            Pending
          </p>
          <p className="text-lg sm:text-xl font-bold mt-1 font-mono tabular-nums text-amber-700 dark:text-amber-300">
            {formatRs(summary.pendingAmount)}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-1">
            {summary.pendingCount} Active upcoming
          </p>
        </div>

        {/* 3. CLEARED / REALIZED */}
        <div
          onClick={() => {
            if (datePreset === 'overdue') setDatePreset('all');
            setStatusTab('CLEARED');
          }}
          className={`p-3.5 sm:p-4 rounded-2xl border cursor-pointer transition-all ${
            dark ? 'bg-zinc-900/70 border-emerald-500/20 hover:border-emerald-500/40' : 'bg-emerald-50/40 border-emerald-200/80 shadow-sm hover:border-emerald-300'
          }`}
        >
          <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
            Cleared / Realized
          </p>
          <p className="text-lg sm:text-xl font-bold mt-1 font-mono tabular-nums text-emerald-700 dark:text-emerald-300">
            {formatRs(summary.clearedAmount)}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-1">
            {summary.clearedCount} Realized bank inflows
          </p>
        </div>

        {/* 4. RETURNED */}
        <div
          onClick={() => {
            if (datePreset === 'overdue') setDatePreset('all');
            setStatusTab('BOUNCED');
          }}
          className={`p-3.5 sm:p-4 rounded-2xl border cursor-pointer transition-all ${
            dark ? 'bg-zinc-900/70 border-rose-500/20 hover:border-rose-500/40' : 'bg-rose-50/40 border-rose-200/80 shadow-sm hover:border-rose-300'
          }`}
        >
          <p className="text-[11px] font-semibold uppercase tracking-wider text-rose-600 dark:text-rose-400">
            Returned
          </p>
          <p className="text-lg sm:text-xl font-bold mt-1 font-mono tabular-nums text-rose-700 dark:text-rose-300">
            {formatRs(summary.bouncedAmount)}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-1">
            {summary.bouncedCount} Added to customer dues
          </p>
        </div>

        {/* 5. OVERDUE / DUE SOON */}
        <div
          onClick={() => setDatePreset('overdue')}
          className={`col-span-2 md:col-span-1 p-3.5 sm:p-4 rounded-2xl border cursor-pointer transition-all ${
            dark ? 'bg-zinc-900/70 border-orange-500/25 hover:border-orange-500/50' : 'bg-orange-50/50 border-orange-200/80 shadow-sm hover:border-orange-300'
          }`}
        >
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-orange-600 dark:text-orange-400">
              Overdue / Due Soon
            </p>
            {summary.overdueCount > 0 && (
              <span className="size-2 rounded-full bg-rose-500 animate-pulse" />
            )}
          </div>
          <p className="text-lg sm:text-xl font-bold mt-1 font-mono tabular-nums text-orange-700 dark:text-orange-300">
            {formatRs(summary.overdueAmount + summary.dueWithin7DaysAmount)}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-1">
            {summary.overdueCount} Overdue • {summary.dueWithin7DaysCount} Due ≤7d
          </p>
        </div>
      </div>

      {/* Creative Filter & Search Studio */}
      <div
        className={`rounded-2xl border p-3 sm:p-4 space-y-3 ${
          dark ? 'bg-zinc-900/70 border-zinc-800/80' : 'bg-white border-slate-200 shadow-sm'
        }`}
      >
        {/* Mobile & Tablet Compact Top Row: Prominent Search + Filters Drawer Toggle */}
        <div className="flex lg:hidden items-center gap-2 w-full">
          <div className="relative flex-1 min-w-0 h-10 flex items-center">
            <Search className="size-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <Input
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search cheque #, bank, customer, given to..."
              className="w-full h-10 pl-9 pr-8 text-xs sm:text-sm"
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => setSearchInput('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-zinc-200"
                aria-label="Clear search"
              >
                <X className="size-3.5" />
              </button>
            )}
          </div>

          <Button
            type="button"
            variant="outline"
            onClick={() => setMobileFiltersOpen((prev) => !prev)}
            className={`shrink-0 h-10 px-3 inline-flex items-center gap-1.5 rounded-xl border text-xs font-semibold ${
              mobileFiltersOpen || activeFilterCount > 0
                ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                : ''
            }`}
          >
            <SlidersHorizontal className="size-3.5" />
            <span>Filters</span>
            {activeFilterCount > 0 && (
              <span className="px-1.5 py-0.2 rounded-full text-[10px] font-mono bg-emerald-600 text-white">
                {activeFilterCount}
              </span>
            )}
          </Button>
        </div>

        {/* Mobile & Tablet Collapsible Filter Drawer (Full Desktop Filter Parity) */}
        {mobileFiltersOpen && (
          <div className="lg:hidden pt-3 border-t border-slate-100 dark:border-zinc-800/70 space-y-3">
            <div className="space-y-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-zinc-500 block">
                Description / Given To
              </span>
              <SearchableSelect
                value={descriptionFilter}
                onValueChange={(val) => setDescriptionFilter(val || 'ALL')}
                options={descriptionFilterOptions}
                placeholder="All Descriptions"
                searchPlaceholder="Search SKY LINE, AB IMPORTS, Thread..."
                className="w-full h-10 text-xs"
              />
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <div
                className={`h-10 inline-flex items-center rounded-lg p-1 border w-fit ${
                  dark ? 'bg-zinc-950 border-zinc-800' : 'bg-slate-100 border-slate-200'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setDateField('chequeDate')}
                  className={`h-8 px-2.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                    dateField === 'chequeDate'
                      ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-500 dark:text-zinc-400'
                  }`}
                >
                  Maturity Date
                </button>
                <button
                  type="button"
                  onClick={() => setDateField('createdAt')}
                  className={`h-8 px-2.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                    dateField === 'createdAt'
                      ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-500 dark:text-zinc-400'
                  }`}
                >
                  Received Date
                </button>
              </div>
              <DateRangePicker
                date={customRange}
                onDateChange={(range) => {
                  setCustomRange(range);
                  setDatePreset(range?.from ? 'custom' : 'all');
                }}
                placeholder="Custom date range"
                className="w-full sm:w-auto h-10"
              />
            </div>

            <div className="space-y-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-zinc-500 block">
                Period Presets
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                {datePresets.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      setDatePreset(p.id);
                      if (p.id !== 'custom') setCustomRange(undefined);
                    }}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-semibold transition-colors border ${
                      datePreset === p.id
                        ? 'bg-slate-900 text-white border-slate-900 dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-100'
                        : 'bg-transparent text-slate-600 dark:text-zinc-300 border-slate-200 dark:border-zinc-700'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex flex-wrap items-center gap-1.5">
                {statusTabs.map((tab) => {
                  const active = statusTab === tab.id && datePreset !== 'overdue';
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => {
                        if (datePreset === 'overdue') setDatePreset('all');
                        setStatusTab(tab.id);
                      }}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold border ${
                        active
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : 'bg-slate-50 dark:bg-zinc-950 text-slate-600 dark:text-zinc-300 border-slate-200 dark:border-zinc-800'
                      }`}
                    >
                      <span>{tab.label}</span>
                      <span className="text-[10px] font-mono opacity-80">{tab.count}</span>
                    </button>
                  );
                })}
              </div>
              {activeFilterCount > 0 && (
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="text-xs font-semibold text-rose-600 dark:text-rose-400 hover:underline"
                >
                  Clear All Filters
                </button>
              )}
            </div>
          </div>
        )}

        {/* Desktop Row 1: Single-line Search + Date Field Toggle + Custom Date Range Picker */}
        <div className="hidden lg:flex lg:flex-row lg:items-center gap-2.5">
          {/* Fixed-height Search Wrapper so Search icon stays strictly centered */}
          <div className="relative flex-1 min-w-[220px] lg:max-w-md h-10 flex items-center">
            <Search className="size-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <Input
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search cheque #, description/notes, bank, customer, or #INV..."
              className="w-full h-10 pl-9 pr-8 text-xs sm:text-sm"
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => setSearchInput('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-zinc-200"
                aria-label="Clear search"
              >
                <X className="size-3.5" />
              </button>
            )}
          </div>

          {/* Inline Description / Party Filter */}
          <div className="shrink-0 w-[230px]">
            <SearchableSelect
              value={descriptionFilter}
              onValueChange={(val) => setDescriptionFilter(val || 'ALL')}
              options={descriptionFilterOptions}
              placeholder="Filter by Description / Party..."
              searchPlaceholder="Search SKY LINE, AB IMPORTS..."
              className="w-full h-10 text-xs"
            />
          </div>

          {/* Inline Date Field Segmented Toggle */}
          <div
            className={`shrink-0 h-10 inline-flex items-center rounded-lg p-1 border ${
              dark ? 'bg-zinc-950 border-zinc-800' : 'bg-slate-100 border-slate-200'
            }`}
          >
            <button
              type="button"
              onClick={() => setDateField('chequeDate')}
              className={`h-8 px-2.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                dateField === 'chequeDate'
                  ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-500 dark:text-zinc-400 hover:text-slate-800'
              }`}
            >
              Maturity Date
            </button>
            <button
              type="button"
              onClick={() => setDateField('createdAt')}
              className={`h-8 px-2.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                dateField === 'createdAt'
                  ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-500 dark:text-zinc-400 hover:text-slate-800'
              }`}
            >
              Received Date
            </button>
          </div>

          {/* Inline Custom Date Range Picker */}
          <div className="shrink-0 w-full sm:w-auto lg:w-[240px]">
            <DateRangePicker
              date={customRange}
              onDateChange={(range) => {
                setCustomRange(range);
                if (range?.from) {
                  setDatePreset('custom');
                } else {
                  setDatePreset('all');
                }
              }}
              placeholder="Custom date range"
              className="w-full h-10"
            />
          </div>
        </div>

        {/* Desktop Bottom Row: Date Presets & Status Tabs */}
        <div className="hidden lg:flex lg:flex-row lg:items-center lg:justify-between gap-2.5 pt-1 border-t border-slate-100 dark:border-zinc-800/70">
          {/* Quick Date Pills */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-semibold text-slate-400 dark:text-zinc-500 mr-1 flex items-center gap-1">
              <Calendar className="size-3" /> Period:
            </span>
            {datePresets.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setDatePreset(p.id);
                  if (p.id !== 'custom') setCustomRange(undefined);
                }}
                className={`px-2.5 py-1 rounded-full text-[11px] font-semibold transition-colors border ${
                  datePreset === p.id
                    ? 'bg-slate-900 text-white border-slate-900 dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-100'
                    : 'bg-transparent text-slate-600 dark:text-zinc-300 border-slate-200 dark:border-zinc-700 hover:bg-slate-100 dark:hover:bg-zinc-800'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          {/* Status Filter Tabs */}
          <div className="flex flex-wrap items-center gap-1.5">
            {statusTabs.map((tab) => {
              const active = statusTab === tab.id && datePreset !== 'overdue';
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    if (datePreset === 'overdue') setDatePreset('all');
                    setStatusTab(tab.id);
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold transition-all border ${
                    active
                      ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                      : 'bg-slate-50 dark:bg-zinc-950 text-slate-600 dark:text-zinc-300 border-slate-200 dark:border-zinc-800 hover:bg-slate-100 dark:hover:bg-zinc-800'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono ${
                      active
                        ? 'bg-white/20 text-white'
                        : 'bg-slate-200/80 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300'
                    }`}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Main Content: Loading / Empty / Desktop Table + Mobile Cards */}
      <div
        className={`rounded-2xl border overflow-hidden ${
          dark ? 'bg-zinc-900/70 border-zinc-800/80' : 'bg-white border-slate-200 shadow-sm'
        }`}
      >
        {loading ? (
          <div className="py-16 flex flex-col items-center justify-center gap-3 text-slate-500 dark:text-zinc-400">
            <Loader2 className="size-7 animate-spin text-emerald-500" />
            <span className="text-xs font-medium">Loading customer cheques...</span>
          </div>
        ) : cheques.length === 0 ? (
          <div className="py-16 px-4 text-center space-y-2">
            <Landmark className="size-9 mx-auto text-slate-300 dark:text-zinc-700" />
            <p className="text-sm font-semibold text-slate-700 dark:text-zinc-300">
              No cheques match your current filters
            </p>
            <p className="text-xs text-slate-400 dark:text-zinc-500">
              Try clearing your search query or switching the date period / status tab.
            </p>
            {debouncedSearch && datePreset !== 'all' && (
              <button
                type="button"
                onClick={() => {
                  setDatePreset('all');
                  setCustomRange(undefined);
                }}
                className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
              >
                Searching within current date filter — click &apos;All&apos; to search all dates
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Desktop Data Table */}
            <div className="hidden lg:block overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead>
                  <tr
                    className={`border-b ${
                      dark ? 'bg-zinc-950/80 border-zinc-800 text-zinc-400' : 'bg-slate-50 border-slate-200 text-slate-600'
                    }`}
                  >
                    <th className="py-3 px-3.5 font-semibold uppercase tracking-wider">Cheque &amp; Bank</th>
                    <th className="py-3 px-3.5 font-semibold uppercase tracking-wider">Customer &amp; Invoice</th>
                    <th className="py-3 px-3.5 font-semibold uppercase tracking-wider">Dates &amp; Timeline</th>
                    <th className="py-3 px-3.5 font-semibold uppercase tracking-wider text-right">Amount</th>
                    <th className="py-3 px-3.5 font-semibold uppercase tracking-wider text-center">Status</th>
                    <th className="py-3 px-3.5 font-semibold uppercase tracking-wider min-w-[220px]">Description / What Happened</th>
                    <th className="py-3 px-3.5 font-semibold uppercase tracking-wider text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-zinc-800/60">
                  {paginatedCheques.map((chq) => {
                    const mBadge = getMaturityBadge(chq);
                    return (
                      <tr
                        key={chq.id}
                        className="hover:bg-slate-50/70 dark:hover:bg-zinc-800/40 transition-colors align-top"
                      >
                        {/* Cheque # & Bank */}
                        <td className="py-3 px-3.5 whitespace-nowrap">
                          <div className="font-mono font-bold text-slate-900 dark:text-zinc-100">
                            Chq #{chq.chequeNumber}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5">
                            {chq.bankName !== '-' ? chq.bankName : 'Bank Not Specified'}
                          </div>
                          {chq.receiptNumber && (
                            <span className="inline-block mt-1 px-1.5 py-0.5 rounded text-[10px] font-mono bg-indigo-500/10 text-indigo-600 dark:text-indigo-400">
                              {chq.receiptNumber}
                            </span>
                          )}
                        </td>

                        {/* Customer & Invoice */}
                        <td className="py-3 px-3.5">
                          <div className="font-semibold text-slate-900 dark:text-zinc-100">
                            {chq.customerName}
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 mt-1">
                            <span className="inline-flex items-center gap-1 text-[11px] text-slate-500 dark:text-zinc-400">
                              <Phone className="size-3" /> {chq.customerPhone}
                            </span>
                            {Array.isArray(chq.allocations) && chq.allocations.length > 1 ? (
                              <button
                                type="button"
                                onClick={() => toggleAllocationExpand(chq.id)}
                                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/30 text-indigo-700 dark:text-indigo-300 text-[10px] font-mono font-semibold hover:bg-indigo-100 dark:hover:bg-indigo-900/40 cursor-pointer"
                                title="Click to view per-invoice cheque allocation breakdown"
                              >
                                <span>{chq.allocations.length} Bills: {chq.invoiceNumber}</span>
                                {expandedAllocations[chq.id] ? (
                                  <ChevronUp className="size-3 shrink-0" />
                                ) : (
                                  <ChevronDown className="size-3 shrink-0" />
                                )}
                              </button>
                            ) : (
                              <Badge variant="outline" className="text-[10px] font-mono">
                                #{chq.invoiceNumber}
                              </Badge>
                            )}
                            {chq.customerId && (
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold ${
                                  chq.customerCurrentDue > 0
                                    ? 'bg-rose-500/10 text-rose-700 dark:text-rose-400'
                                    : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                                }`}
                              >
                                Due: {formatRs(chq.customerCurrentDue)}
                              </span>
                            )}
                          </div>
                          {Array.isArray(chq.allocations) && chq.allocations.length > 1 && expandedAllocations[chq.id] && (
                            <div className="mt-1.5 p-2 rounded-lg border border-indigo-200/70 dark:border-indigo-900/50 bg-indigo-50/40 dark:bg-indigo-950/20 space-y-1 text-[11px] font-mono">
                              {chq.allocations.map((alloc) => (
                                <div key={alloc.paymentId} className="flex items-center justify-between gap-3">
                                  <span className="text-slate-700 dark:text-zinc-300">#{alloc.invoiceNumber}</span>
                                  <span className="font-semibold text-slate-900 dark:text-zinc-100">{formatRs(alloc.amount)}</span>
                                </div>
                              ))}
                            </div>
                          )}
                        </td>

                        {/* Dates & Timeline */}
                        <td className="py-3 px-3.5 whitespace-nowrap">
                          {dateField === 'createdAt' ? (
                            <>
                              <div className="flex items-center gap-1.5">
                                <span className="font-mono font-semibold text-slate-800 dark:text-zinc-200">
                                  Rcvd: {formatLocalYMD(chq.receivedDate)}
                                </span>
                                <span className={`px-1.5 py-0.5 rounded text-[10px] border ${mBadge.cls}`}>
                                  {mBadge.label}
                                </span>
                              </div>
                              <div className="text-[11px] text-slate-400 dark:text-zinc-500 mt-0.5 font-mono">
                                Mat: {formatLocalYMD(chq.maturityDate)}
                              </div>
                            </>
                          ) : (
                            <>
                              <div className="flex items-center gap-1.5">
                                <span className="font-mono font-semibold text-slate-800 dark:text-zinc-200">
                                  {formatLocalYMD(chq.maturityDate)}
                                </span>
                                <span className={`px-1.5 py-0.5 rounded text-[10px] border ${mBadge.cls}`}>
                                  {mBadge.label}
                                </span>
                              </div>
                              <div className="text-[11px] text-slate-400 dark:text-zinc-500 mt-0.5 font-mono">
                                Rcvd: {formatLocalYMD(chq.receivedDate)}
                              </div>
                            </>
                          )}
                        </td>

                        {/* Amount */}
                        <td className="py-3 px-3.5 text-right whitespace-nowrap">
                          <span className="font-mono font-bold text-sm text-slate-900 dark:text-white">
                            {formatRs(chq.amount)}
                          </span>
                        </td>

                        {/* Status */}
                        <td className="py-3 px-3.5 text-center whitespace-nowrap">
                          {chq.chequeStatus === 'CLEARED' ? (
                            <Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 hover:bg-emerald-500/20">
                              CLEARED
                            </Badge>
                          ) : chq.chequeStatus === 'BOUNCED' ? (
                            <Badge className="inline-flex items-center gap-1 bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30 hover:bg-rose-500/20">
                              <Lock className="size-3" />
                              <span>Returned • Locked</span>
                            </Badge>
                          ) : (
                            <Badge className="bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 hover:bg-amber-500/20">
                              PENDING
                            </Badge>
                          )}
                        </td>

                        {/* Description / Given To */}
                        <td className="py-3 px-3.5 max-w-[260px]">
                          {chq.chequeDescription ? (
                            <div
                              onClick={() => canMutate && chq.chequeStatus !== 'BOUNCED' && openNoteModal(chq)}
                              title={chq.chequeDescription}
                              className={`text-[11px] leading-relaxed p-2 rounded-lg border line-clamp-2 ${
                                chq.chequeStatus === 'BOUNCED'
                                  ? 'bg-rose-50/60 dark:bg-rose-950/20 border-rose-200/70 dark:border-rose-900/40 text-rose-800 dark:text-rose-200'
                                  : 'bg-indigo-50/50 dark:bg-indigo-950/20 border-indigo-200/70 dark:border-indigo-800/50 text-slate-800 dark:text-zinc-200'
                              } ${canMutate && chq.chequeStatus !== 'BOUNCED' ? 'cursor-pointer hover:opacity-80' : ''}`}
                            >
                              <span className="text-[10px] font-bold uppercase tracking-wide text-indigo-600 dark:text-indigo-400 mr-1">
                                Given To:
                              </span>
                              <span>{chq.chequeDescription}</span>
                            </div>
                          ) : (
                            canMutate && chq.chequeStatus !== 'BOUNCED' && (
                              <button
                                type="button"
                                onClick={() => openNoteModal(chq)}
                                className="text-[11px] text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400 italic flex items-center gap-1"
                              >
                                <MessageSquareText className="size-3" /> Add note...
                              </button>
                            )
                          )}
                        </td>

                        {/* Quick Actions */}
                        <td className="py-3 px-3.5 text-right whitespace-nowrap">
                          {canMutate && (
                            chq.chequeStatus === 'BOUNCED' ? (
                              <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 border border-rose-200/80 dark:border-rose-900/50">
                                <Lock className="size-3" />
                                <span>Returned • Locked</span>
                              </span>
                            ) : (
                              <div className="inline-flex items-center gap-1.5">
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => openReturnModal(chq)}
                                  className="h-7 px-2 text-[11px] font-semibold border-rose-200 text-rose-600 hover:bg-rose-50 hover:text-rose-700 dark:border-rose-900/60 dark:text-rose-400 dark:hover:bg-rose-950/40 gap-1"
                                  title="Return Cheque (Bounce) & add back to Customer Due"
                                >
                                  <RotateCcw className="size-3" />
                                  <span>Return</span>
                                </Button>
                                {chq.chequeStatus !== 'CLEARED' && (
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() => openClearModal(chq)}
                                    className="h-7 px-2 text-[11px] font-semibold border-emerald-200 text-emerald-700 hover:bg-emerald-50 dark:border-emerald-900/60 dark:text-emerald-400 dark:hover:bg-emerald-950/40 gap-1"
                                    title="Mark Cheque Cleared"
                                  >
                                    <CheckCircle2 className="size-3" />
                                    <span>Clear</span>
                                  </Button>
                                )}
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => openNoteModal(chq)}
                                  className="h-7 w-7 p-0 text-slate-500 hover:text-slate-800 dark:text-zinc-400 dark:hover:text-zinc-100"
                                  title="Edit Note / Description"
                                >
                                  <MessageSquareText className="size-3.5" />
                                </Button>
                              </div>
                            )
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile & Tablet Touch Cards */}
            <div className="block lg:hidden divide-y divide-slate-100 dark:divide-zinc-800/60">
              {paginatedCheques.map((chq) => {
                const mBadge = getMaturityBadge(chq);
                return (
                  <div key={chq.id} className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-bold text-sm text-slate-900 dark:text-white">
                            Chq #{chq.chequeNumber}
                          </span>
                          <span className={`px-1.5 py-0.5 rounded text-[10px] border ${mBadge.cls}`}>
                            {mBadge.label}
                          </span>
                        </div>
                        {chq.bankName !== '-' && (
                          <p className="text-xs text-slate-500 dark:text-zinc-400">
                            {chq.bankName}
                          </p>
                        )}
                      </div>
                      <div className="text-right">
                        <p className="font-mono font-bold text-sm text-slate-900 dark:text-white">
                          {formatRs(chq.amount)}
                        </p>
                        {chq.chequeStatus === 'CLEARED' ? (
                          <Badge className="mt-0.5 text-[10px] bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30">
                            CLEARED
                          </Badge>
                        ) : chq.chequeStatus === 'BOUNCED' ? (
                          <Badge className="mt-0.5 inline-flex items-center gap-1 text-[10px] bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30">
                            <Lock className="size-2.5" />
                            <span>Returned • Locked</span>
                          </Badge>
                        ) : (
                          <Badge className="mt-0.5 text-[10px] bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30">
                            PENDING
                          </Badge>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-slate-800 dark:text-zinc-200">{chq.customerName}</span>
                        <span className="text-slate-300 dark:text-zinc-700">•</span>
                        {Array.isArray(chq.allocations) && chq.allocations.length > 1 ? (
                          <button
                            type="button"
                            onClick={() => toggleAllocationExpand(chq.id)}
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/30 text-indigo-700 dark:text-indigo-300 text-[10px] font-mono font-semibold cursor-pointer"
                          >
                            <span>{chq.allocations.length} Bills: {chq.invoiceNumber}</span>
                            {expandedAllocations[chq.id] ? (
                              <ChevronUp className="size-3 shrink-0" />
                            ) : (
                              <ChevronDown className="size-3 shrink-0" />
                            )}
                          </button>
                        ) : (
                          <span className="font-mono text-slate-500 dark:text-zinc-400">#{chq.invoiceNumber}</span>
                        )}
                      </div>
                      {chq.customerId && (
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold ${
                            chq.customerCurrentDue > 0
                              ? 'bg-rose-500/10 text-rose-700 dark:text-rose-400'
                              : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                          }`}
                        >
                          Due: {formatRs(chq.customerCurrentDue)}
                        </span>
                      )}
                    </div>
                    {Array.isArray(chq.allocations) && chq.allocations.length > 1 && expandedAllocations[chq.id] && (
                      <div className="p-2 rounded-lg border border-indigo-200/70 dark:border-indigo-900/50 bg-indigo-50/40 dark:bg-indigo-950/20 space-y-1 text-[11px] font-mono">
                        {chq.allocations.map((alloc) => (
                          <div key={alloc.paymentId} className="flex items-center justify-between gap-3">
                            <span className="text-slate-700 dark:text-zinc-300">#{alloc.invoiceNumber}</span>
                            <span className="font-semibold text-slate-900 dark:text-zinc-100">{formatRs(alloc.amount)}</span>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="flex items-center justify-between text-[11px] font-mono text-slate-500 dark:text-zinc-400">
                      {dateField === 'createdAt' ? (
                        <>
                          <span className="font-semibold text-slate-700 dark:text-zinc-200">
                            Rcvd: {formatLocalYMD(chq.receivedDate)}
                          </span>
                          <span>Mat: {formatLocalYMD(chq.maturityDate)}</span>
                        </>
                      ) : (
                        <>
                          <span className="font-semibold text-slate-700 dark:text-zinc-200">
                            Maturity: {formatLocalYMD(chq.maturityDate)}
                          </span>
                          <span>Rcvd: {formatLocalYMD(chq.receivedDate)}</span>
                        </>
                      )}
                    </div>

                    {chq.chequeDescription && (
                      <div
                        className={`text-[11px] px-2.5 py-2 rounded-lg border ${
                          chq.chequeStatus === 'BOUNCED'
                            ? 'bg-rose-50/60 dark:bg-rose-950/20 border-rose-200/70 dark:border-rose-900/40 text-rose-800 dark:text-rose-200'
                            : 'bg-indigo-50/60 dark:bg-indigo-950/25 border-indigo-200/80 dark:border-indigo-800/50 text-slate-800 dark:text-zinc-200'
                        }`}
                      >
                        <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400 mr-1.5">
                          Given To:
                        </span>
                        <span className="font-medium">{chq.chequeDescription}</span>
                      </div>
                    )}

                    {canMutate && (
                      chq.chequeStatus === 'BOUNCED' ? (
                        <div className="flex items-center gap-1.5 pt-1">
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 border border-rose-200/80 dark:border-rose-900/50">
                            <Lock className="size-3" />
                            <span>Returned • Permanently Locked</span>
                          </span>
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => openReturnModal(chq)}
                            className="h-8 flex-1 text-xs font-semibold border-rose-200 text-rose-600 hover:bg-rose-50 dark:border-rose-900/60 dark:text-rose-400 gap-1"
                          >
                            <RotateCcw className="size-3.5" />
                            <span>Return Cheque</span>
                          </Button>
                          {chq.chequeStatus !== 'CLEARED' && (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => openClearModal(chq)}
                              className="h-8 flex-1 text-xs font-semibold border-emerald-200 text-emerald-700 hover:bg-emerald-50 dark:border-emerald-900/60 dark:text-emerald-400 gap-1"
                            >
                              <CheckCircle2 className="size-3.5" />
                              <span>Mark Cleared</span>
                            </Button>
                          )}
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => openNoteModal(chq)}
                            className="h-8 px-3 text-xs font-semibold gap-1"
                          >
                            <MessageSquareText className="size-3.5" />
                            <span>Note</span>
                          </Button>
                        </div>
                      )
                    )}
                  </div>
                );
              })}
            </div>

            {/* Client-Side Pagination */}
            <div className="px-4 py-3 border-t border-slate-100 dark:border-zinc-800">
              <TablePagination
                currentPage={currentPage}
                totalPages={totalPages}
                totalCount={cheques.length}
                pageSize={PAGE_SIZE}
                onPageChange={setCurrentPage}
                itemNoun="cheques"
              />
            </div>
          </>
        )}
      </div>

      {/* Return Cheque (Bounce) Modal */}
      <Dialog open={!!returnModalCheque} onOpenChange={(open) => !open && setReturnModalCheque(null)}>
        <DialogContent className="w-[95vw] max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-rose-600 dark:text-rose-400">
              <AlertTriangle className="size-5" />
              <span>Return Cheque (Bounce)</span>
            </DialogTitle>
          </DialogHeader>

          {returnModalCheque && (
            <div className="space-y-4 text-xs sm:text-sm">
              <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950/60 p-3 space-y-1 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-mono font-bold text-slate-900 dark:text-white">
                    Chq #{returnModalCheque.chequeNumber} ({returnModalCheque.bankName})
                  </span>
                  <span className="font-mono font-bold text-rose-600 dark:text-rose-400">
                    {formatRs(returnModalCheque.amount)}
                  </span>
                </div>
                <div className="text-slate-500 dark:text-zinc-400 flex items-center justify-between">
                  <span>{returnModalCheque.customerName}</span>
                  <span className="font-mono">#{returnModalCheque.invoiceNumber}</span>
                </div>
              </div>

              {/* Live Due Impact Preview Card */}
              {returnModalCheque.customerId && (
                <div className="rounded-xl border border-rose-200 dark:border-rose-900/50 bg-rose-50/70 dark:bg-rose-950/20 p-3 space-y-1.5 text-xs">
                  <p className="font-semibold text-rose-700 dark:text-rose-300 uppercase tracking-wider text-[10px]">
                    Live Customer Due Impact
                  </p>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-600 dark:text-zinc-300">Current Customer Due</span>
                    <span className="font-mono font-semibold">{formatRs(returnModalCheque.customerCurrentDue)}</span>
                  </div>
                  <div className="flex items-center justify-between text-rose-600 dark:text-rose-400">
                    <span>+ Returned Cheque Amount</span>
                    <span className="font-mono font-semibold">+ {formatRs(returnModalCheque.amount)}</span>
                  </div>
                  <div className="border-t border-rose-200 dark:border-rose-900/50 pt-1.5 flex items-center justify-between font-bold text-rose-700 dark:text-rose-300">
                    <span>New Customer Due</span>
                    <span className="font-mono text-sm">
                      {formatRs(returnModalCheque.customerCurrentDue + returnModalCheque.amount)}
                    </span>
                  </div>
                </div>
              )}

              {/* Description & Quick Reason Chips */}
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-200">
                  Description (What happened to this cheque?) <span className="text-rose-500">*</span>
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {BOUNCE_REASON_CHIPS.map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => handleAddReasonChip(chip)}
                      className="px-2 py-0.5 rounded-full text-[11px] font-medium border border-slate-200 dark:border-zinc-700 bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300 hover:bg-rose-50 hover:border-rose-300 hover:text-rose-700 dark:hover:bg-rose-950/40 transition-colors"
                    >
                      + {chip}
                    </button>
                  ))}
                </div>
                <textarea
                  rows={3}
                  value={returnDescription}
                  onChange={(e) => setReturnDescription(e.target.value)}
                  placeholder="Record bank return reason, date, or customer follow-up..."
                  className="w-full rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-3 py-2 text-xs text-slate-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-rose-500/40"
                />
              </div>
            </div>
          )}

          <DialogFooter className="gap-2">
            <Button variant="outline" size="sm" onClick={() => setReturnModalCheque(null)} disabled={submittingAction}>
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={handleConfirmReturnCheque}
              disabled={submittingAction}
              className="bg-rose-600 hover:bg-rose-700 text-white gap-1.5"
            >
              {submittingAction ? <Loader2 className="size-3.5 animate-spin" /> : <RotateCcw className="size-3.5" />}
              <span>Confirm Return &amp; Update Due</span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Mark Cleared Modal */}
      <Dialog open={!!clearModalCheque} onOpenChange={(open) => !open && setClearModalCheque(null)}>
        <DialogContent className="w-[95vw] max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="size-5" />
              <span>
                {clearModalCheque?.chequeStatus === 'BOUNCED' ? 'Restore & Mark Cheque Cleared' : 'Mark Cheque Cleared'}
              </span>
            </DialogTitle>
          </DialogHeader>

          {clearModalCheque && (
            <div className="space-y-4 text-xs sm:text-sm">
              <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950/60 p-3 space-y-1 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-mono font-bold text-slate-900 dark:text-white">
                    Chq #{clearModalCheque.chequeNumber} ({clearModalCheque.bankName})
                  </span>
                  <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                    {formatRs(clearModalCheque.amount)}
                  </span>
                </div>
                <div className="text-slate-500 dark:text-zinc-400 flex items-center justify-between">
                  <span>{clearModalCheque.customerName}</span>
                  <span className="font-mono">#{clearModalCheque.invoiceNumber}</span>
                </div>
              </div>

              {clearModalCheque.chequeStatus === 'BOUNCED' && clearModalCheque.customerId && (
                <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50/70 dark:bg-emerald-950/20 p-3 space-y-1.5 text-xs">
                  <p className="font-semibold text-emerald-700 dark:text-emerald-300 uppercase tracking-wider text-[10px]">
                    Live Customer Due Reduction Preview
                  </p>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-600 dark:text-zinc-300">Current Customer Due</span>
                    <span className="font-mono font-semibold">{formatRs(clearModalCheque.customerCurrentDue)}</span>
                  </div>
                  <div className="flex items-center justify-between text-emerald-600 dark:text-emerald-400">
                    <span>- Re-cleared Cheque Amount</span>
                    <span className="font-mono font-semibold">- {formatRs(clearModalCheque.amount)}</span>
                  </div>
                  <div className="border-t border-emerald-200 dark:border-emerald-900/50 pt-1.5 flex items-center justify-between font-bold text-emerald-700 dark:text-emerald-300">
                    <span>New Customer Due</span>
                    <span className="font-mono text-sm">
                      {formatRs(Math.max(0, clearModalCheque.customerCurrentDue - clearModalCheque.amount))}
                    </span>
                  </div>
                </div>
              )}

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-200">
                  Optional Note / Clearance Details
                </label>
                <textarea
                  rows={2}
                  value={clearDescription}
                  onChange={(e) => setClearDescription(e.target.value)}
                  placeholder="e.g., Cleared at Sampath Bank on re-deposit..."
                  className="w-full rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-3 py-2 text-xs text-slate-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
                />
              </div>
            </div>
          )}

          <DialogFooter className="gap-2">
            <Button variant="outline" size="sm" onClick={() => setClearModalCheque(null)} disabled={submittingAction}>
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={handleConfirmClearCheque}
              disabled={submittingAction}
              className="bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5"
            >
              {submittingAction ? <Loader2 className="size-3.5 animate-spin" /> : <CheckCircle2 className="size-3.5" />}
              <span>Confirm Cleared</span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit Note / Description Modal */}
      <Dialog open={!!noteModalCheque} onOpenChange={(open) => !open && setNoteModalCheque(null)}>
        <DialogContent className="w-[95vw] max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <MessageSquareText className="size-4 text-emerald-600" />
              <span>Cheque Note / Description</span>
            </DialogTitle>
          </DialogHeader>

          {noteModalCheque && (
            <div className="space-y-3 text-xs">
              <div className="text-slate-500 dark:text-zinc-400 font-mono">
                Chq #{noteModalCheque.chequeNumber} • {noteModalCheque.customerName} • {formatRs(noteModalCheque.amount)}
              </div>
              <textarea
                rows={4}
                value={noteDescription}
                onChange={(e) => setNoteDescription(e.target.value)}
                placeholder="Record what happened to this cheque (e.g. bank deposit details, hold request, bounce reason)..."
                className="w-full rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-3 py-2 text-xs text-slate-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
              />
            </div>
          )}

          <DialogFooter className="gap-2">
            <Button variant="outline" size="sm" onClick={() => setNoteModalCheque(null)} disabled={submittingAction}>
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={handleSaveDescription}
              disabled={submittingAction}
              className="bg-slate-900 hover:bg-slate-800 dark:bg-zinc-100 dark:text-zinc-900 text-white"
            >
              {submittingAction ? <Loader2 className="size-3.5 animate-spin mr-1" /> : null}
              Save Note
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

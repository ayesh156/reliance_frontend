import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  ChevronDown,
  ChevronRight,
  MapPin,
  Search,
  Printer,
  Loader2,
  ChevronsUpDown,
  ChevronsDownUp,
  CreditCard,
  Edit2,
  Building2,
  X,
  RotateCcw,
  Check,
  History,
} from 'lucide-react';
import { get, put } from '../../lib/api';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Badge } from '../ui/badge';
import { MonthYearPicker } from '../ui/month-year-picker';
import { SearchableSelect } from '../ui/searchable-select';
import { toast } from 'react-toastify';
import { generateConsolidatedTownDuesPdf } from '../../utils/customerDuesPdf';
import { ShopDetailDrawer } from './ShopDetailDrawer';
import { useAuth } from '../../contexts/AuthContext';
import { useTheme } from '../../contexts/ThemeContext';

interface TownShopRow {
  id: number;
  name: string;
  phone: string;
  type: 'RETAIL' | 'WHOLESALE';
  address: string;
  city: string;
  town: string;
  creditLimit: number;
  repName: string;
  monthlyOrderCount: number;
  monthlySales: number;
  monthlyReturns: number;
  monthlyPaid: number;
  outstandingBalance: number;
}

interface TownGroup {
  town: string;
  isUnassigned: boolean;
  shops: TownShopRow[];
  shopCount: number;
  monthlySales: number;
  monthlyReturns: number;
  monthlyPaid: number;
  totalOutstanding: number;
}

interface MonthlySummaryResponse {
  dateFilter: {
    startDate: string;
    endDate: string;
    presetLabel: string;
  };
  summary: {
    totalTowns: number;
    totalShops: number;
    shopsWithOutstanding: number;
    monthlySales: number;
    monthlyReturns: number;
    monthlyPaid: number;
    totalOutstanding: number;
  };
  towns: TownGroup[];
}

export interface TownGroupedCustomersViewProps {
  refreshTrigger?: number;
  onEditCustomer?: (customer: any) => void;
  onBillHistory?: (customer: any) => void;
  onSettleDue?: (customer: any) => void;
  onPrintStatement?: (customer: any) => void;
  onWhatsApp?: (customer: any) => void;
}

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

function getCurrentColomboMonthYear(): { month: number; year: number } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Colombo',
    year: 'numeric',
    month: '2-digit',
  }).format(new Date()).split('-');
  return {
    year: Number(parts[0]) || new Date().getFullYear(),
    month: Number(parts[1]) || (new Date().getMonth() + 1),
  };
}

const fmtRs = (v: number) =>
  `Rs. ${Number(v || 0).toLocaleString('en-LK', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

export const TownGroupedCustomersView: React.FC<TownGroupedCustomersViewProps> = ({
  refreshTrigger = 0,
  onEditCustomer,
  onBillHistory,
  onSettleDue,
  onPrintStatement,
  onWhatsApp,
}) => {
  const { user } = useAuth();
  const { resolvedTheme } = useTheme();
  const dark = resolvedTheme === 'dark';
  const initialMY = useMemo(() => getCurrentColomboMonthYear(), []);
  const [selectedMonth, setSelectedMonth] = useState<number>(initialMY.month);
  const [selectedYear, setSelectedYear] = useState<number>(initialMY.year);
  const [selectedTownFilter, setSelectedTownFilter] = useState<string>('all');
  const [withOutstandingOnly, setWithOutstandingOnly] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(true);
  const [data, setData] = useState<MonthlySummaryResponse | null>(null);
  const [expandedTowns, setExpandedTowns] = useState<Set<string>>(new Set());
  const [downloadingConsolidatedPdf, setDownloadingConsolidatedPdf] = useState<boolean>(false);

  // Quick inline Assign Town state for Unassigned shops
  const [assigningShopId, setAssigningShopId] = useState<number | null>(null);
  const [assignTownInput, setAssignTownInput] = useState<string>('');
  const [savingTown, setSavingTown] = useState<boolean>(false);

  // Slide-Over Side Drawer state
  const [drawerOpen, setDrawerOpen] = useState<boolean>(false);
  const [drawerCustomerId, setDrawerCustomerId] = useState<number | null>(null);

  const fetchSummary = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        month: String(selectedMonth),
        year: String(selectedYear),
        withOutstandingOnly: String(withOutstandingOnly),
      });
      if (searchQuery.trim()) {
        qs.set('search', searchQuery.trim());
      }
      const res = await get<MonthlySummaryResponse>(`/customers/monthly-summary?${qs.toString()}`);
      setData(res);
      // Auto-expand first town or searched towns if nothing expanded yet
      if (res?.towns?.length && searchQuery.trim()) {
        setExpandedTowns(new Set(res.towns.map((t) => t.town)));
      }
    } catch (err: any) {
      toast.error(err?.message || 'Failed to load town-grouped customer summary');
    } finally {
      setLoading(false);
    }
  }, [selectedMonth, selectedYear, withOutstandingOnly, searchQuery, refreshTrigger]);

  useEffect(() => {
    fetchSummary();
  }, [fetchSummary]);

  const toggleTown = (townName: string) => {
    setExpandedTowns((prev) => {
      const next = new Set(prev);
      if (next.has(townName)) next.delete(townName);
      else next.add(townName);
      return next;
    });
  };

  const allTownNames = useMemo(() => (data?.towns || []).map((t) => t.town), [data?.towns]);
  const allExpanded = allTownNames.length > 0 && allTownNames.every((t) => expandedTowns.has(t));

  const handleToggleExpandAll = () => {
    if (allExpanded) {
      setExpandedTowns(new Set());
    } else {
      setExpandedTowns(new Set(allTownNames));
    }
  };

  const handleDownloadConsolidatedPdf = async () => {
    if (towns.length === 0) {
      toast.error('No towns or shops to export');
      return;
    }
    setDownloadingConsolidatedPdf(true);
    try {
      const scopeParts: string[] = [
        withOutstandingOnly ? 'Outstanding Only' : 'All Shops',
      ];
      if (selectedTownFilter !== 'all') {
        scopeParts.push(`Town: ${selectedTownFilter}`);
      }
      if (searchQuery.trim()) {
        scopeParts.push(`Search: "${searchQuery.trim()}"`);
      }

      await generateConsolidatedTownDuesPdf({
        towns,
        dateRangeLabel: data?.dateFilter?.presetLabel || `${MONTH_NAMES[selectedMonth - 1]} ${selectedYear}`,
        filterScopeLabel: scopeParts.join(' • '),
        generatedBy: user?.name ? `${user.name} (${user.role || 'Staff'})` : undefined,
      });
      toast.success(`Town-Wise PDF downloaded (${towns.length} towns)`);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to generate Town-Wise PDF');
    } finally {
      setDownloadingConsolidatedPdf(false);
    }
  };

  const handleOpenShopDrawer = (shopId: number) => {
    setDrawerCustomerId(shopId);
    setDrawerOpen(true);
  };

  const allTownOptions = useMemo(() => {
    const list = (data?.towns || []).map((t) => ({ value: t.town, label: `${t.town} (${t.shopCount})` }));
    return [{ value: 'all', label: 'All Towns' }, ...list];
  }, [data?.towns]);

  const towns = useMemo(() => {
    const list = data?.towns || [];
    if (selectedTownFilter === 'all') return list;
    return list.filter((t) => t.town === selectedTownFilter);
  }, [data?.towns, selectedTownFilter]);

  const summary = useMemo(() => {
    if (selectedTownFilter === 'all') return data?.summary;
    const shops = towns.flatMap((t) => t.shops);
    return {
      totalTowns: towns.length,
      totalShops: shops.length,
      shopsWithOutstanding: shops.filter((s) => s.outstandingBalance > 0.01).length,
      monthlySales: towns.reduce((s, t) => s + t.monthlySales, 0),
      monthlyReturns: towns.reduce((s, t) => s + t.monthlyReturns, 0),
      monthlyPaid: towns.reduce((s, t) => s + t.monthlyPaid, 0),
      totalOutstanding: towns.reduce((s, t) => s + t.totalOutstanding, 0),
    };
  }, [data?.summary, towns, selectedTownFilter]);

  const hasActiveFilters =
    selectedTownFilter !== 'all' ||
    withOutstandingOnly ||
    Boolean(searchQuery.trim()) ||
    selectedMonth !== initialMY.month ||
    selectedYear !== initialMY.year;

  const handleResetFilters = () => {
    setSelectedMonth(initialMY.month);
    setSelectedYear(initialMY.year);
    setSelectedTownFilter('all');
    setWithOutstandingOnly(false);
    setSearchQuery('');
  };

  const handleAssignTown = async (shopId: number) => {
    const clean = assignTownInput.trim();
    if (!clean) {
      toast.error('Please enter a town name');
      return;
    }
    setSavingTown(true);
    try {
      await put(`/customers/${shopId}`, { city: clean });
      toast.success(`Assigned town "${clean}"`);
      setAssigningShopId(null);
      setAssignTownInput('');
      fetchSummary();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to assign town');
    } finally {
      setSavingTown(false);
    }
  };

  return (
    <div className="space-y-4 overflow-x-hidden">
      {/* Top Control Bar */}
      <div className="bg-white dark:bg-zinc-900/60 p-3.5 rounded-2xl border border-slate-200 dark:border-zinc-800 space-y-2.5 shadow-2xs">
        <div className="flex flex-col lg:flex-row lg:items-center gap-2.5 justify-between">
          {/* Left: Custom Month/Year Picker, Town Combobox & Search */}
          <div className="flex flex-wrap items-center gap-2.5 flex-1">
            <MonthYearPicker
              month={selectedMonth}
              year={selectedYear}
              onChange={(m, y) => {
                setSelectedMonth(m);
                setSelectedYear(y);
              }}
              dark={dark}
            />

            <div className="w-44 min-w-[160px]">
              <SearchableSelect
                value={selectedTownFilter}
                onValueChange={(val) => {
                  setSelectedTownFilter(val || 'all');
                  if (val && val !== 'all') {
                    setExpandedTowns(new Set([val]));
                  }
                }}
                options={allTownOptions}
                placeholder="All Towns"
                searchPlaceholder="Search town..."
                dark={dark}
                className="h-9 text-xs rounded-xl w-full font-semibold"
              />
            </div>

            <div className="relative flex-1 min-w-[200px] max-w-sm">
              <Search className="absolute left-3 top-2.5 size-4 text-slate-400" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search Town or Shop name..."
                className="pl-9 h-9 text-xs rounded-xl"
              />
            </div>
          </div>

          {/* Right: With Outstanding Only Toggle, Expand/Collapse All & Reset */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-xl border border-slate-200 dark:border-zinc-700 p-0.5 bg-slate-100/80 dark:bg-zinc-800/80">
              <button
                type="button"
                onClick={() => setWithOutstandingOnly(false)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  !withOutstandingOnly
                    ? 'bg-white dark:bg-zinc-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500 dark:text-zinc-400 hover:text-slate-800'
                }`}
              >
                All Shops
              </button>
              <button
                type="button"
                onClick={() => setWithOutstandingOnly(true)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  withOutstandingOnly
                    ? 'bg-rose-600 text-white shadow-xs'
                    : 'text-slate-500 dark:text-zinc-400 hover:text-slate-800'
                }`}
              >
                With Outstanding Only
              </button>
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleToggleExpandAll}
              disabled={towns.length === 0}
              className="h-9 text-xs gap-1.5 rounded-xl"
            >
              {allExpanded ? (
                <>
                  <ChevronsDownUp className="w-3.5 h-3.5" /> Collapse All
                </>
              ) : (
                <>
                  <ChevronsUpDown className="w-3.5 h-3.5" /> Expand All
                </>
              )}
            </Button>

            {hasActiveFilters && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleResetFilters}
                className="h-9 text-xs gap-1 rounded-xl text-slate-500 hover:text-rose-600"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset Filters
              </Button>
            )}

            <Button
              type="button"
              size="sm"
              disabled={loading || downloadingConsolidatedPdf || towns.length === 0}
              onClick={handleDownloadConsolidatedPdf}
              className="h-9 text-xs font-semibold gap-1.5 rounded-xl bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200 shadow-xs cursor-pointer"
              title="Download Consolidated Town-Wise Report PDF"
            >
              {downloadingConsolidatedPdf ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Printer className="w-3.5 h-3.5" />
              )}
              <span>Download Town-Wise PDF</span>
            </Button>
          </div>
        </div>

        {/* Active Filter Chips */}
        {(selectedTownFilter !== 'all' || withOutstandingOnly || searchQuery.trim()) && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-100 dark:border-zinc-800/80">
            <span className="text-[11px] font-medium text-slate-400 mr-1">Active Filters:</span>
            {selectedTownFilter !== 'all' && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-800">
                Town: {selectedTownFilter}
                <button type="button" onClick={() => setSelectedTownFilter('all')} className="hover:text-rose-600 cursor-pointer">
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}
            {withOutstandingOnly && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800">
                With Outstanding Only
                <button type="button" onClick={() => setWithOutstandingOnly(false)} className="hover:text-rose-900 cursor-pointer">
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}
            {searchQuery.trim() && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-700 border border-slate-200 dark:bg-zinc-800 dark:text-zinc-300 dark:border-zinc-700">
                Search: "{searchQuery.trim()}"
                <button type="button" onClick={() => setSearchQuery('')} className="hover:text-rose-600 cursor-pointer">
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}
          </div>
        )}
      </div>

      {/* Top Summary Bar */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-3.5 rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/60">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Monthly Sales</p>
          <p className="text-lg font-bold mt-1 font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
            {fmtRs(summary?.monthlySales || 0)}
          </p>
          <p className="text-[11px] text-slate-400 mt-0.5">
            {summary?.totalTowns || 0} Towns • {summary?.totalShops || 0} Shops
          </p>
        </div>
        <div className="p-3.5 rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/60">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Returns</p>
          <p className="text-lg font-bold mt-1 font-mono tabular-nums text-amber-600 dark:text-amber-400">
            {fmtRs(summary?.monthlyReturns || 0)}
          </p>
          <p className="text-[11px] text-slate-400 mt-0.5">Credit & return deductions</p>
        </div>
        <div className="p-3.5 rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/60">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Paid (Collected)</p>
          <p className="text-lg font-bold mt-1 font-mono tabular-nums text-blue-600 dark:text-blue-400">
            {fmtRs(summary?.monthlyPaid || 0)}
          </p>
          <p className="text-[11px] text-slate-400 mt-0.5">Cash / Card / Cheque</p>
        </div>
        <div className="p-3.5 rounded-2xl border border-rose-200/80 dark:border-rose-900/50 bg-rose-50/40 dark:bg-rose-950/20">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-rose-600/80 dark:text-rose-400">Total Outstanding</p>
          <p className="text-lg font-bold mt-1 font-mono tabular-nums text-rose-600 dark:text-rose-400">
            {fmtRs(summary?.totalOutstanding || 0)}
          </p>
          <p className="text-[11px] text-rose-500/80 mt-0.5">
            {summary?.shopsWithOutstanding || 0} Shops with due balance
          </p>
        </div>
      </div>

      {/* Expandable Town-Grouped Accordion List */}
      {loading ? (
        <div className="py-16 text-center rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/60">
          <Loader2 className="size-7 animate-spin mx-auto text-indigo-500" />
          <p className="text-xs text-slate-400 mt-2">Loading towns & shop balances...</p>
        </div>
      ) : towns.length === 0 ? (
        <div className="py-16 text-center rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/60 text-slate-400 text-sm">
          No towns or shops match the current filter criteria.
        </div>
      ) : (
        <div className="space-y-2.5">
          {towns.map((group) => {
            const isExpanded = expandedTowns.has(group.town);
            const hasDue = group.totalOutstanding > 0.01;

            return (
              <div
                key={group.town}
                className="rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/60 overflow-hidden shadow-xs"
              >
                {/* Town Accordion Header */}
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => toggleTown(group.town)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      toggleTown(group.town);
                    }
                  }}
                  className="w-full px-3.5 sm:px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3 cursor-pointer hover:bg-slate-50/80 dark:hover:bg-zinc-800/50 transition-colors select-none"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    {isExpanded ? (
                      <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
                    ) : (
                      <ChevronRight className="w-4 h-4 text-slate-500 shrink-0" />
                    )}
                    <MapPin className={`w-4 h-4 shrink-0 ${group.isUnassigned ? 'text-slate-400' : 'text-indigo-500'}`} />
                    <span className="font-bold text-sm text-slate-900 dark:text-zinc-100 truncate">
                      {group.town}
                    </span>
                    <Badge variant="secondary" className="text-[11px] font-semibold shrink-0">
                      {group.shopCount} {group.shopCount === 1 ? 'Shop' : 'Shops'}
                    </Badge>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-3 sm:gap-4 w-full sm:w-auto pl-6 sm:pl-0">
                    <div className="text-left sm:text-right">
                      <span className="text-[10px] uppercase tracking-wider text-slate-400 block">Monthly Sales</span>
                      <span className="text-xs font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                        {fmtRs(group.monthlySales)}
                      </span>
                    </div>

                    <div className="text-right">
                      <span className="text-[10px] uppercase tracking-wider text-slate-400 block">Town Outstanding</span>
                      <span
                        className={`inline-block text-xs font-bold font-mono tabular-nums px-2 py-0.5 rounded-md ${
                          hasDue
                            ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-400'
                            : 'text-slate-500 dark:text-zinc-400'
                        }`}
                      >
                        {fmtRs(group.totalOutstanding)}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Expanded Shops View: Mobile Stacked Cards (< md) + Desktop Table (>= md) */}
                {isExpanded && (
                  <div className="border-t border-slate-200 dark:border-zinc-800">
                    {/* Mobile Stacked Shop Cards (below md) */}
                    <div className="block md:hidden flex flex-col gap-2.5 p-3 bg-slate-50/60 dark:bg-zinc-950/40">
                      {group.shops.map((shop) => {
                        const shopHasDue = shop.outstandingBalance > 0.01;
                        return (
                          <div
                            key={shop.id}
                            onClick={() => handleOpenShopDrawer(shop.id)}
                            className="rounded-xl border border-slate-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-3.5 shadow-xs active:scale-[0.99] transition cursor-pointer"
                          >
                            {/* Card Top Row: Identity + Quick Actions */}
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex items-start gap-2 min-w-0 flex-1">
                                <Building2 className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                                <div className="min-w-0 flex-1">
                                  <div
                                    onClick={(e) => {
                                      if (onBillHistory) {
                                        e.stopPropagation();
                                        onBillHistory(shop);
                                      }
                                    }}
                                    className={`font-bold text-sm text-slate-900 dark:text-zinc-100 truncate ${
                                      onBillHistory
                                        ? 'cursor-pointer hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors'
                                        : ''
                                    }`}
                                    title={onBillHistory ? 'Open Bill History' : undefined}
                                  >
                                    {shop.name}
                                  </div>
                                  <div className="text-[11px] text-slate-400 font-mono truncate">
                                    {shop.phone}
                                    {shop.repName && shop.repName !== '-' ? ` • ${shop.repName}` : ''}
                                  </div>
                                </div>
                              </div>

                              <div
                                className="flex items-center gap-1.5 shrink-0"
                                onClick={(e) => e.stopPropagation()}
                              >
                                {group.isUnassigned && (
                                  assigningShopId === shop.id ? (
                                    <div className="inline-flex items-center gap-1">
                                      <Input
                                        value={assignTownInput}
                                        onChange={(e) => setAssignTownInput(e.target.value)}
                                        placeholder="Town..."
                                        className="h-7 w-20 text-[11px] px-2 rounded-md"
                                        onKeyDown={(e) => {
                                          if (e.key === 'Enter') handleAssignTown(shop.id);
                                          if (e.key === 'Escape') setAssigningShopId(null);
                                        }}
                                        autoFocus
                                      />
                                      <button
                                        type="button"
                                        disabled={savingTown}
                                        onClick={() => handleAssignTown(shop.id)}
                                        className="p-1.5 rounded bg-indigo-600 text-white hover:bg-indigo-700 cursor-pointer"
                                        title="Save Town"
                                      >
                                        <Check className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setAssigningShopId(shop.id);
                                        setAssignTownInput('');
                                      }}
                                      className="px-2 py-1 rounded-md text-[10px] font-semibold bg-indigo-50 text-indigo-700 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:text-indigo-300 cursor-pointer"
                                    >
                                      + Town
                                    </button>
                                  )
                                )}
                                {onSettleDue && shopHasDue && (
                                  <button
                                    type="button"
                                    onClick={() => onSettleDue(shop)}
                                    className="h-9 w-9 rounded-xl flex items-center justify-center text-emerald-600 bg-emerald-50/70 dark:bg-emerald-950/40 hover:bg-emerald-100 transition-colors cursor-pointer"
                                    title="Settle Due"
                                    aria-label={`Settle due for ${shop.name}`}
                                  >
                                    <CreditCard className="w-4 h-4" />
                                  </button>
                                )}
                                {onBillHistory && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onBillHistory(shop);
                                    }}
                                    className="h-9 w-9 rounded-xl flex items-center justify-center text-indigo-600 dark:text-indigo-400 bg-indigo-50/80 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 transition-colors cursor-pointer"
                                    title="Bill History"
                                    aria-label="Open bill history"
                                  >
                                    <History className="w-4 h-4" />
                                  </button>
                                )}
                                {onEditCustomer && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onEditCustomer(shop);
                                    }}
                                    className="h-9 w-9 rounded-xl flex items-center justify-center text-slate-500 bg-slate-100/80 dark:bg-zinc-800 hover:bg-slate-200 transition-colors cursor-pointer"
                                    title="Edit Shop"
                                    aria-label={`Edit ${shop.name}`}
                                  >
                                    <Edit2 className="w-4 h-4" />
                                  </button>
                                )}
                              </div>
                            </div>

                            {/* Card Metrics 2x2 Grid */}
                            <div className="border-t border-slate-100 dark:border-zinc-800 pt-2.5 mt-2.5 grid grid-cols-2 gap-2.5">
                              <div>
                                <span className="text-[10px] text-slate-400 font-semibold uppercase tracking-wider block">
                                  Monthly Sales
                                </span>
                                <span className="text-xs font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                                  {fmtRs(shop.monthlySales)}
                                </span>
                              </div>
                              <div>
                                <span className="text-[10px] text-slate-400 font-semibold uppercase tracking-wider block">
                                  Returns
                                </span>
                                <span className="text-xs font-semibold font-mono tabular-nums text-amber-600 dark:text-amber-400">
                                  {shop.monthlyReturns > 0 ? fmtRs(shop.monthlyReturns) : '-'}
                                </span>
                              </div>
                              <div>
                                <span className="text-[10px] text-slate-400 font-semibold uppercase tracking-wider block">
                                  Paid
                                </span>
                                <span className="text-xs font-semibold font-mono tabular-nums text-blue-600 dark:text-blue-400">
                                  {fmtRs(shop.monthlyPaid)}
                                </span>
                              </div>
                              <div>
                                <span className="text-[10px] text-slate-400 font-semibold uppercase tracking-wider block">
                                  Outstanding Balance
                                </span>
                                {shopHasDue ? (
                                  <span className="inline-block mt-0.5 px-2 py-0.5 rounded-md bg-rose-50 text-rose-600 dark:bg-rose-950/50 dark:text-rose-400 text-xs font-bold font-mono tabular-nums">
                                    {fmtRs(shop.outstandingBalance)}
                                  </span>
                                ) : (
                                  <span className="text-xs font-medium font-mono tabular-nums text-slate-400">
                                    {fmtRs(0)}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* Desktop Multi-Column Table (md and above) */}
                    <div className="hidden md:block overflow-x-auto">
                      <table className="w-full text-xs">
                      <thead>
                        <tr className="bg-slate-50/90 dark:bg-zinc-950/60 border-b border-slate-200 dark:border-zinc-800 text-slate-500 dark:text-zinc-400">
                          <th className="py-2.5 px-4 text-left font-semibold">Shop Name</th>
                          <th className="py-2.5 px-3 text-right font-semibold">Monthly Sales</th>
                          <th className="py-2.5 px-3 text-right font-semibold">Returns</th>
                          <th className="py-2.5 px-3 text-right font-semibold">Paid</th>
                          <th className="py-2.5 px-3 text-right font-semibold">Outstanding Balance</th>
                          <th className="py-2.5 px-4 text-right font-semibold w-24">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-zinc-800/70">
                        {group.shops.map((shop) => {
                          const shopHasDue = shop.outstandingBalance > 0.01;
                          return (
                            <tr
                              key={shop.id}
                              onClick={() => handleOpenShopDrawer(shop.id)}
                              className="hover:bg-indigo-50/40 dark:hover:bg-zinc-800/40 cursor-pointer transition-colors"
                              title="Click to open shop invoice & return ledger drawer"
                            >
                              <td className="py-2.5 px-4">
                                <div className="flex items-center gap-2">
                                  <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                  <div>
                                    <div
                                      onClick={(e) => {
                                        if (onBillHistory) {
                                          e.stopPropagation();
                                          onBillHistory(shop);
                                        }
                                      }}
                                      className={`font-semibold text-slate-900 dark:text-zinc-100 ${
                                        onBillHistory
                                          ? 'cursor-pointer hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors'
                                          : ''
                                      }`}
                                      title={onBillHistory ? 'Open Bill History' : undefined}
                                    >
                                      {shop.name}
                                    </div>
                                    <div className="text-[11px] text-slate-400 font-mono">
                                      {shop.phone}
                                      {shop.repName && shop.repName !== '-' ? ` • Rep: ${shop.repName}` : ''}
                                    </div>
                                  </div>
                                </div>
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                                {fmtRs(shop.monthlySales)}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums text-amber-600 dark:text-amber-400 whitespace-nowrap">
                                {shop.monthlyReturns > 0 ? fmtRs(shop.monthlyReturns) : '-'}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums text-blue-600 dark:text-blue-400 whitespace-nowrap">
                                {fmtRs(shop.monthlyPaid)}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono font-bold tabular-nums whitespace-nowrap">
                                <span className={shopHasDue ? 'text-rose-600 dark:text-rose-400' : 'text-slate-400'}>
                                  {fmtRs(shop.outstandingBalance)}
                                </span>
                              </td>
                              <td
                                className="py-2.5 px-4 text-right whitespace-nowrap"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <div className="flex items-center justify-end gap-1.5 shrink-0">
                                  {group.isUnassigned && (
                                    assigningShopId === shop.id ? (
                                      <div className="inline-flex items-center gap-1 mr-1">
                                        <Input
                                          value={assignTownInput}
                                          onChange={(e) => setAssignTownInput(e.target.value)}
                                          placeholder="Town..."
                                          className="h-7 w-24 text-[11px] px-2 rounded-md"
                                          onKeyDown={(e) => {
                                            if (e.key === 'Enter') handleAssignTown(shop.id);
                                            if (e.key === 'Escape') setAssigningShopId(null);
                                          }}
                                          autoFocus
                                        />
                                        <button
                                          type="button"
                                          disabled={savingTown}
                                          onClick={() => handleAssignTown(shop.id)}
                                          className="p-1 rounded bg-indigo-600 text-white hover:bg-indigo-700 cursor-pointer"
                                          title="Save Town"
                                        >
                                          <Check className="w-3 h-3" />
                                        </button>
                                      </div>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setAssigningShopId(shop.id);
                                          setAssignTownInput('');
                                        }}
                                        className="px-2 py-1 rounded-md text-[10px] font-semibold bg-indigo-50 text-indigo-700 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:text-indigo-300 cursor-pointer"
                                        title="Quick Assign Town"
                                      >
                                        + Town
                                      </button>
                                    )
                                  )}
                                  {onSettleDue && shopHasDue && (
                                    <button
                                      type="button"
                                      onClick={() => onSettleDue(shop)}
                                      className="h-9 w-9 rounded-xl flex items-center justify-center text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 transition-colors cursor-pointer"
                                      title="Settle Due"
                                    >
                                      <CreditCard className="w-4 h-4" />
                                    </button>
                                  )}
                                  {onBillHistory && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        onBillHistory(shop);
                                      }}
                                      className="h-9 w-9 rounded-xl flex items-center justify-center text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 transition-colors cursor-pointer"
                                      title="Bill History"
                                      aria-label="Open bill history"
                                    >
                                      <History className="w-4 h-4" />
                                    </button>
                                  )}
                                  {onEditCustomer && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        onEditCustomer(shop);
                                      }}
                                      className="h-9 w-9 rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                                      title="Edit Shop"
                                    >
                                      <Edit2 className="w-4 h-4" />
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Slide-Over Shop Detail Side Drawer */}
      <ShopDetailDrawer
        open={drawerOpen}
        onOpenChange={setDrawerOpen}
        customerId={drawerCustomerId}
        month={selectedMonth}
        year={selectedYear}
        onSettleDue={onSettleDue}
        onPrintStatement={onPrintStatement}
        onWhatsApp={onWhatsApp}
      />
    </div>
  );
};

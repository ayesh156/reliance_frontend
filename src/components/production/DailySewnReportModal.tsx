import React, { useState, useEffect, useMemo } from 'react';
import { format, startOfWeek, endOfWeek, startOfMonth } from 'date-fns';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '../ui/dialog';
import {
  Table,
  TableHeader,
  TableBody,
  TableHead,
  TableRow,
  TableCell,
} from '../ui/table';
import { Button } from '../ui/button';
import { Badge } from '../ui/badge';
import { DateRangePicker, type DateRange } from '../ui/date-range-picker';
import { SearchableSelect, type SearchableSelectOption } from '../ui/searchable-select';
import { get } from '../../lib/api';
import { toast } from 'react-toastify';
import {
  generateDailySewnOutputPdf,
  exportDailySewnExcel,
  type DailySewnLogRow,
  type DailySewnLogSummary,
} from '../../utils/reportPdf';
import {
  ClipboardList,
  FileDown,
  FileSpreadsheet,
  Loader2,
  Calendar,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';

interface DailySewnReportModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  productsList: Array<{ id: number; name: string }>;
  dark: boolean;
  userName?: string;
}

type PresetKey = 'today' | 'week' | 'month' | 'last_month' | 'custom';

const PAGE_SIZE = 15;

/**
 * Interactive Daily Sewn Output Report (Factory Sewing Register) Modal for Sewing Line Floor.
 * Fetches individual `LOG_SEWN` entries within strict Asia/Colombo (+05:30) day boundaries,
 * supports Today / This Week / This Month / Last Month / 2-click Custom DateRangePicker + Garment/Style filtering,
 * client-side pagination (15 rows/page), and exports full unpaginated A4 PDF & Excel registers.
 */
export const DailySewnReportModal: React.FC<DailySewnReportModalProps> = ({
  open,
  onOpenChange,
  productsList,
  dark,
  userName,
}) => {
  const [preset, setPreset] = useState<PresetKey>('month');
  // Visual range inside DateRangePicker (allows half-selected `{ from, to: undefined }` on Click 1)
  const [pickerRange, setPickerRange] = useState<DateRange | undefined>(() => ({
    from: startOfMonth(new Date()),
    to: new Date(),
  }));
  // Committed range that drives API fetching (only updates on Click 2 or Preset click)
  const [committedRange, setCommittedRange] = useState<{ from: Date; to: Date }>(() => ({
    from: startOfMonth(new Date()),
    to: new Date(),
  }));
  const [selectedProductId, setSelectedProductId] = useState<string>('ALL');
  const [rows, setRows] = useState<DailySewnLogRow[]>([]);
  const [currentPage, setCurrentPage] = useState(1);
  const [summary, setSummary] = useState<DailySewnLogSummary>({
    totalSewnQty: 0,
    totalEntries: 0,
    activeDaysCount: 0,
    uniqueStylesCount: 0,
    uniqueBatchesCount: 0,
  });
  const [loading, setLoading] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);

  const startYmd = useMemo(
    () => format(committedRange.from, 'yyyy-MM-dd'),
    [committedRange.from]
  );
  const endYmd = useMemo(
    () => format(committedRange.to, 'yyyy-MM-dd'),
    [committedRange.to]
  );

  // Reset to page 1 whenever filters or dataset change
  useEffect(() => {
    setCurrentPage(1);
  }, [startYmd, endYmd, selectedProductId, rows.length]);

  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const startIdx = rows.length === 0 ? 0 : (safePage - 1) * PAGE_SIZE + 1;
  const endIdx = Math.min(safePage * PAGE_SIZE, rows.length);
  const paginatedRows = useMemo(
    () => rows.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [rows, safePage]
  );

  const styleOptions: SearchableSelectOption[] = useMemo(() => {
    const opts: SearchableSelectOption[] = [{ value: 'ALL', label: 'All Styles / Garments' }];
    for (const p of (productsList || []) as any[]) {
      const skus = Array.from(new Set((p.variants || []).map((v: any) => String(v.sku || '').trim()).filter(Boolean))) as string[];
      const barcodes = Array.from(new Set((p.variants || []).map((v: any) => String(v.barcode || '').trim()).filter(Boolean))) as string[];
      opts.push({
        value: String(p.id),
        label: p.name,
        subLabel: skus.length > 0 ? `SKU: ${skus.join(', ')}` : undefined,
        keywords: [p.name, p.searchKey || '', p.slug || '', ...skus, ...barcodes].filter(Boolean),
      });
    }
    return opts;
  }, [productsList]);

  const selectedStyleLabel = useMemo(() => {
    if (selectedProductId === 'ALL') return 'All Styles';
    return productsList.find((p) => String(p.id) === selectedProductId)?.name || 'All Styles';
  }, [selectedProductId, productsList]);

  const fetchDailySewnLogs = async (start: string, end: string, prodId: string) => {
    try {
      setLoading(true);
      const params = new URLSearchParams();
      params.set('startDate', start);
      params.set('endDate', end);
      if (prodId !== 'ALL') params.set('productId', prodId);

      const res = await get<{ items: DailySewnLogRow[]; summary: DailySewnLogSummary }>(
        `/production/daily-sewn-logs?${params.toString()}`
      );
      setRows(Array.isArray(res?.items) ? res.items : []);
      if (res?.summary) {
        setSummary(res.summary);
      }
    } catch (err: any) {
      toast.error(err?.message || 'Failed to load daily sewn logs');
      setRows([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) {
      fetchDailySewnLogs(startYmd, endYmd, selectedProductId);
    }
  }, [open, startYmd, endYmd, selectedProductId]);

  /**
   * Apply a quick-select date preset (Today, This Week, This Month, Last Month)
   * and immediately commit the range for data fetching.
   */
  const applyPreset = (key: 'today' | 'week' | 'month' | 'last_month') => {
    const now = new Date();
    setPreset(key);
    let nextRange: { from: Date; to: Date };
    if (key === 'today') {
      nextRange = { from: now, to: now };
    } else if (key === 'week') {
      nextRange = {
        from: startOfWeek(now, { weekStartsOn: 1 }),
        to: endOfWeek(now, { weekStartsOn: 1 }),
      };
    } else if (key === 'last_month') {
      nextRange = {
        from: new Date(now.getFullYear(), now.getMonth() - 1, 1),
        to: new Date(now.getFullYear(), now.getMonth(), 0),
      };
    } else {
      nextRange = { from: startOfMonth(now), to: now };
    }
    setPickerRange(nextRange);
    setCommittedRange(nextRange);
  };

  /**
   * Handle 2-click custom date range selection from DateRangePicker:
   * - Click 1 (`range.from` only): updates `pickerRange` without triggering an API fetch.
   * - Click 2 (`range.from` & `range.to`): commits both dates and triggers `fetchDailySewnLogs`.
   */
  const handleRangeChange = (range: DateRange | undefined) => {
    setPreset('custom');
    if (!range?.from) {
      setPickerRange(undefined);
      return;
    }
    setPickerRange(range);
    if (range.to) {
      setCommittedRange({ from: range.from, to: range.to });
    }
  };

  const handleDownloadPdf = async () => {
    if (rows.length === 0) {
      toast.info('No daily sewn entries found for the selected period.');
      return;
    }
    try {
      setIsExportingPdf(true);
      await generateDailySewnOutputPdf(
        rows,
        summary,
        { startDate: startYmd, endDate: endYmd, styleLabel: selectedStyleLabel },
        userName
      );
      toast.success('Daily Sewn Output PDF downloaded');
    } catch (err: any) {
      toast.error(err?.message || 'Failed to generate Daily Sewn PDF');
    } finally {
      setIsExportingPdf(false);
    }
  };

  /**
   * Exports the Daily Sewn Output Register rows to a native .xlsx workbook.
   */
  const handleExportExcel = () => {
    if (rows.length === 0) {
      toast.info('No daily sewn entries found for the selected period.');
      return;
    }
    exportDailySewnExcel(rows, { startDate: startYmd, endDate: endYmd, styleLabel: selectedStyleLabel });
    toast.success('Daily Sewn Output Excel exported');
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[calc(100vw-1rem)] sm:w-[95vw] max-w-5xl max-h-[92vh] flex flex-col overflow-hidden p-3 sm:p-5">
        <DialogHeader className="pb-1 shrink-0 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2 pr-6 min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              <ClipboardList className="size-5 text-indigo-600 shrink-0" />
              <DialogTitle className="truncate">Daily Sewn Output Report</DialogTitle>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleExportExcel}
                disabled={loading || rows.length === 0}
                className="h-7 text-[11px] gap-1 cursor-pointer"
              >
                <FileSpreadsheet className="size-3" />
                Export Excel
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={handleDownloadPdf}
                disabled={loading || isExportingPdf || rows.length === 0}
                className="h-7 text-[11px] gap-1 bg-slate-900 hover:bg-slate-800 text-white dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200 cursor-pointer"
              >
                {isExportingPdf ? <Loader2 className="size-3 animate-spin" /> : <FileDown className="size-3" />}
                Download PDF
              </Button>
            </div>
          </div>
          <DialogDescription className="text-xs break-words">
            Factory sewing register for <strong>{startYmd}</strong> to <strong>{endYmd}</strong> •{' '}
            <span>{selectedStyleLabel}</span>
          </DialogDescription>
        </DialogHeader>

        {/* Unified Scrollable Body (strictly overflow-x-hidden so modal never scrolls horizontally) */}
        <div
          className="flex-1 min-h-0 min-w-0 overflow-y-auto overflow-x-hidden overscroll-contain space-y-3 sm:space-y-4 pr-0.5"
          style={{ WebkitOverflowScrolling: 'touch' }}
        >
          {/* Filter Controls */}
          <div className="flex flex-wrap items-center gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 text-xs min-w-0">
            <div className="inline-flex flex-wrap items-center rounded-lg p-0.5 bg-white dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800">
              {(
                [
                  { key: 'today', label: 'Today' },
                  { key: 'week', label: 'This Week' },
                  { key: 'month', label: 'This Month' },
                  { key: 'last_month', label: 'Last Month' },
                ] as const
              ).map((p) => (
                <button
                  key={p.key}
                  type="button"
                  onClick={() => applyPreset(p.key)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                    preset === p.key
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            <div className="w-full sm:w-48 min-w-0">
              <DateRangePicker
                date={pickerRange}
                onDateChange={handleRangeChange}
                placeholder="Custom Date Range..."
                className="h-8 px-2.5 text-xs rounded-lg w-full"
              />
            </div>

            <div className="w-full sm:w-52 min-w-0">
              <SearchableSelect
                value={selectedProductId}
                onValueChange={(val) => setSelectedProductId(val)}
                options={styleOptions}
                placeholder="All Styles / Garments"
                searchPlaceholder="Search style..."
                dark={dark}
                className="h-8 text-xs w-full"
              />
            </div>
          </div>

          {/* 4 Compact KPI Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-3 text-xs min-w-0">
            <div className="rounded-lg border border-indigo-200/70 dark:border-indigo-900/50 bg-indigo-50/60 dark:bg-indigo-950/20 px-3 py-1.5 min-w-0">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-indigo-700 dark:text-indigo-400">
                Total Sewn Output
              </div>
              <div className="font-mono font-bold text-sm text-indigo-900 dark:text-indigo-200">
                {summary.totalSewnQty.toLocaleString()} Pcs
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-zinc-800 bg-slate-50/60 dark:bg-zinc-900/40 px-3 py-1.5 min-w-0">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-600 dark:text-zinc-400">
                Sewn Log Entries
              </div>
              <div className="font-mono font-bold text-sm text-slate-900 dark:text-zinc-100">
                {summary.totalEntries} Logs
              </div>
            </div>
            <div className="rounded-lg border border-emerald-200/70 dark:border-emerald-900/50 bg-emerald-50/60 dark:bg-emerald-950/20 px-3 py-1.5 min-w-0">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
                Active Sewing Days
              </div>
              <div className="font-mono font-bold text-sm text-emerald-900 dark:text-emerald-200">
                {summary.activeDaysCount} Days
              </div>
            </div>
            <div className="rounded-lg border border-purple-200/70 dark:border-purple-900/50 bg-purple-50/60 dark:bg-purple-950/20 px-3 py-1.5 min-w-0">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-purple-700 dark:text-purple-400">
                Styles Sewn
              </div>
              <div className="font-mono font-bold text-sm text-purple-900 dark:text-purple-200">
                {summary.uniqueStylesCount} Styles • {summary.uniqueBatchesCount} Cuts
              </div>
            </div>
          </div>

          {/* Mobile & Tablet Card View (< 1024px — Zero Horizontal Scroll) */}
          <div className="block lg:hidden space-y-2.5 w-full min-w-0">
            {loading ? (
              <div className="text-center py-8">
                <Loader2 className="size-5 animate-spin mx-auto text-indigo-500" />
                <span className="text-xs text-slate-400 mt-1 block">Loading daily sewn register...</span>
              </div>
            ) : rows.length === 0 ? (
              <div className="p-6 text-center text-slate-400 text-xs rounded-xl border border-dashed border-slate-200 dark:border-zinc-800">
                No sewn entries recorded for the selected date range and style.
              </div>
            ) : (
              <>
                {paginatedRows.map((r) => (
                  <div
                    key={r.id}
                    className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 p-3 space-y-2 text-xs min-w-0"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-1.5 pb-1.5 border-b border-slate-100 dark:border-zinc-800/80">
                      <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                        <Badge variant="outline" className="font-mono text-[10px] font-bold text-indigo-600 dark:text-indigo-400 shrink-0">
                          #{r.cuttingNo}
                        </Badge>
                        <span className="font-mono text-[11px] text-slate-500 flex items-center gap-1">
                          <Calendar className="size-3 shrink-0" /> {r.sewnDateTime}
                        </span>
                      </div>
                      <Badge variant="secondary" className="text-[10px] font-semibold uppercase shrink-0">
                        {r.operatorName}
                      </Badge>
                    </div>
                    <div className="font-semibold text-slate-900 dark:text-zinc-100 break-words">
                      {r.garmentName}
                      {r.sku && (
                        <span className="ml-1.5 text-[10px] font-mono text-slate-400">({r.sku})</span>
                      )}
                    </div>
                    <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100 dark:border-zinc-800/80 text-[11px]">
                      <div>
                        <span className="text-[10px] text-slate-400 block">Sewn Qty</span>
                        <strong className="font-mono text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                          +{r.sewnQty.toLocaleString()} Pcs
                        </strong>
                      </div>
                      <div className="text-center">
                        <span className="text-[10px] text-slate-400 block">Day Total</span>
                        <span className="font-mono font-medium text-slate-700 dark:text-zinc-300 whitespace-nowrap">
                          {r.dayTotalQty.toLocaleString()} Pcs
                        </span>
                      </div>
                      <div className="text-right">
                        <span className="text-[10px] text-slate-400 block">Cumulative</span>
                        <strong className="font-mono text-slate-900 dark:text-white whitespace-nowrap">
                          {r.cumulativeTotalQty.toLocaleString()} Pcs
                        </strong>
                      </div>
                    </div>
                  </div>
                ))}

                {/* Mobile Total Summary Bar */}
                <div className="rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-900 px-3 py-2.5 flex items-center justify-between gap-2 text-xs font-bold">
                  <span className="text-slate-700 dark:text-zinc-200">
                    TOTAL ({summary.totalEntries} Entries • {summary.activeDaysCount} Days)
                  </span>
                  <span className="font-mono text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                    {summary.totalSewnQty.toLocaleString()} Pcs
                  </span>
                </div>
              </>
            )}
          </div>

          {/* Zero-Horizontal-Scroll Desktop Table (>= 1024px) */}
          <div className="hidden lg:block rounded-xl border border-slate-200 dark:border-zinc-800 overflow-hidden">
            <Table className="w-full table-fixed">
              <TableHeader>
                <TableRow>
                  <TableHead className="w-[13%] px-2.5 py-2.5 text-[11px]">Date & Time</TableHead>
                  <TableHead className="w-[15%] px-2.5 py-2.5 text-[11px]">Cutting No</TableHead>
                  <TableHead className="w-[31%] px-2.5 py-2.5 text-[11px]">Garment / Style</TableHead>
                  <TableHead className="w-[9%] px-2 py-2.5 text-center text-[11px]">Operator</TableHead>
                  <TableHead className="w-[11%] px-2.5 py-2.5 text-right text-[11px] whitespace-nowrap">Sewn Qty</TableHead>
                  <TableHead className="w-[10%] px-2.5 py-2.5 text-right text-[11px] whitespace-nowrap">Day Total</TableHead>
                  <TableHead className="w-[11%] px-2.5 py-2.5 text-right text-[11px] whitespace-nowrap">Cumulative</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading ? (
                  <TableRow>
                    <TableCell colSpan={7} className="text-center py-8">
                      <Loader2 className="size-5 animate-spin mx-auto text-indigo-500" />
                      <span className="text-xs text-slate-400 mt-1 block">Loading daily sewn register...</span>
                    </TableCell>
                  </TableRow>
                ) : rows.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={7} className="text-center py-8 text-xs text-slate-400">
                      No sewn entries recorded for the selected date range and style.
                    </TableCell>
                  </TableRow>
                ) : (
                  <>
                    {paginatedRows.map((r) => {
                      const spaceIdx = (r.sewnDateTime || '').indexOf(' ');
                      const datePart = spaceIdx > 0 ? r.sewnDateTime.slice(0, spaceIdx) : r.sewnDate;
                      const timePart = spaceIdx > 0 ? r.sewnDateTime.slice(spaceIdx + 1) : '';
                      return (
                        <TableRow key={r.id} className="text-xs">
                          <TableCell className="px-2.5 py-2.5 align-top">
                            <div className="font-mono text-xs font-medium text-slate-700 dark:text-zinc-200 leading-tight whitespace-nowrap">
                              {datePart}
                            </div>
                            {timePart && (
                              <div className="font-mono text-[11px] text-slate-400 dark:text-zinc-500 leading-tight whitespace-nowrap">
                                {timePart}
                              </div>
                            )}
                          </TableCell>
                          <TableCell className="px-2.5 py-2.5 font-mono text-xs font-semibold text-indigo-600 dark:text-indigo-400 break-words align-top">
                            #{r.cuttingNo}
                          </TableCell>
                          <TableCell className="px-2.5 py-2.5 text-xs font-medium text-slate-800 dark:text-zinc-200 break-words whitespace-normal align-top">
                            {r.garmentName}
                            {r.sku && (
                              <span className="ml-1 text-[10px] font-mono text-slate-400">({r.sku})</span>
                            )}
                          </TableCell>
                          <TableCell className="px-2 py-2.5 text-center align-top">
                            <Badge variant="secondary" className="text-[10px] font-semibold uppercase px-1.5 py-0">
                              {r.operatorName}
                            </Badge>
                          </TableCell>
                          <TableCell className="px-2.5 py-2.5 text-right font-mono font-bold text-emerald-600 dark:text-emerald-400 whitespace-nowrap align-top">
                            +{r.sewnQty.toLocaleString()}
                          </TableCell>
                          <TableCell className="px-2.5 py-2.5 text-right font-mono text-slate-600 dark:text-zinc-300 whitespace-nowrap align-top">
                            {r.dayTotalQty.toLocaleString()}
                          </TableCell>
                          <TableCell className="px-2.5 py-2.5 text-right font-mono font-semibold text-slate-900 dark:text-white whitespace-nowrap align-top">
                            {r.cumulativeTotalQty.toLocaleString()}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                    <TableRow className="bg-slate-50/90 dark:bg-zinc-900/90 font-bold text-xs border-t-2 border-slate-200 dark:border-zinc-700">
                      <TableCell colSpan={4} className="px-2.5 py-2.5 text-right">
                        TOTAL ({summary.totalEntries} Entries • {summary.activeDaysCount} Days)
                      </TableCell>
                      <TableCell className="px-2.5 py-2.5 text-right font-mono text-emerald-700 dark:text-emerald-300 whitespace-nowrap">
                        {summary.totalSewnQty.toLocaleString()} Pcs
                      </TableCell>
                      <TableCell className="px-2.5 py-2.5 text-right font-mono text-slate-500 whitespace-nowrap">
                        —
                      </TableCell>
                      <TableCell className="px-2.5 py-2.5 text-right font-mono text-slate-900 dark:text-white whitespace-nowrap">
                        {summary.totalSewnQty.toLocaleString()} Pcs
                      </TableCell>
                    </TableRow>
                  </>
                )}
              </TableBody>
            </Table>
          </div>
        </div>

        {/* Sticky Pagination Footer Bar */}
        {!loading && rows.length > 0 && (
          <div className="shrink-0 pt-2.5 border-t border-slate-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-slate-500 dark:text-zinc-400 font-medium">
              Showing <strong className="text-slate-800 dark:text-zinc-200">{startIdx}–{endIdx}</strong> of{' '}
              <strong className="text-slate-800 dark:text-zinc-200">{rows.length}</strong> entries
            </span>
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                disabled={safePage <= 1}
                className="min-h-[36px] px-2.5 text-xs gap-1 cursor-pointer"
              >
                <ChevronLeft className="size-3.5" />
                Prev
              </Button>
              <span className="px-2 font-mono text-xs font-semibold text-slate-700 dark:text-zinc-300 whitespace-nowrap">
                Page {safePage} of {totalPages}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                disabled={safePage >= totalPages}
                className="min-h-[36px] px-2.5 text-xs gap-1 cursor-pointer"
              >
                Next
                <ChevronRight className="size-3.5" />
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};

export default DailySewnReportModal;

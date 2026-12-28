import React, { useState, useEffect, useCallback } from 'react';
import { format } from 'date-fns';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { Button } from '../ui/button';
import { Badge } from '../ui/badge';
import { DateRangePicker, type DateRange } from '../ui/date-range-picker';
import { get } from '../../lib/api';
import {
  generateCustomerPdStatementPdf,
  type CustomerPdStatementData,
} from '../../utils/customerPdStatementPdf';
import { toast } from 'react-toastify';
import {
  FileText,
  Download,
  Loader2,
  X,
  Phone,
  MapPin,
  Calendar,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Receipt,
  RotateCcw,
} from 'lucide-react';

interface CustomerPdStatementModalProps {
  open: boolean;
  onClose: () => void;
  customerId: number | null;
  customerName?: string;
}

type MobileColumnTab = 'bills' | 'payments' | 'pd_cheques';

/**
 * Formats a numeric amount in Sri Lankan Rupees (`Rs. X,XXX.XX`).
 */
function formatRs(val: number): string {
  return `Rs. ${Number(val || 0).toLocaleString('en-LK', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

/**
 * In-App Theme-Consistent 3-Column Customer Account & Post-Dated (PD) Cheque Statement Modal.
 * Provides live 5-card executive KPIs, optional date-range filtering, responsive 3-column
 * Desktop / 3-tab Mobile ledger inspection, and one-click A4 Landscape PDF download.
 */
export const CustomerPdStatementModal: React.FC<CustomerPdStatementModalProps> = ({
  open,
  onClose,
  customerId,
  customerName,
}) => {
  const [data, setData] = useState<CustomerPdStatementData | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [downloadingPdf, setDownloadingPdf] = useState<boolean>(false);
  const [dateRange, setDateRange] = useState<DateRange | undefined>(undefined);
  const [mobileTab, setMobileTab] = useState<MobileColumnTab>('bills');

  /**
   * Fetches structured 3-column PD statement data from `/api/customers/:id/pd-statement`.
   */
  const fetchStatement = useCallback(async () => {
    if (!open || !customerId) return;
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (dateRange?.from) {
        params.set('startDate', format(dateRange.from, 'yyyy-MM-dd'));
      }
      if (dateRange?.to) {
        params.set('endDate', format(dateRange.to, 'yyyy-MM-dd'));
      } else if (dateRange?.from) {
        params.set('endDate', format(dateRange.from, 'yyyy-MM-dd'));
      }
      const qs = params.toString();
      const res = await get<CustomerPdStatementData>(
        `/customers/${customerId}/pd-statement${qs ? `?${qs}` : ''}`
      );
      setData(res);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to load Customer PD Statement');
    } finally {
      setLoading(false);
    }
  }, [open, customerId, dateRange]);

  useEffect(() => {
    if (open) {
      fetchStatement();
    } else {
      setDateRange(undefined);
      setMobileTab('bills');
    }
  }, [open, fetchStatement]);

  /**
   * Downloads the executive Corporate Monochrome A4 Landscape PDF using the exact loaded data.
   */
  const handleDownloadPdf = async () => {
    if (!data) return;
    setDownloadingPdf(true);
    try {
      await generateCustomerPdStatementPdf(data);
      toast.success(`3-Column PD Statement PDF downloaded for ${data.customer.name}!`);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to generate PD Statement PDF');
    } finally {
      setDownloadingPdf(false);
    }
  };

  const billsTotal = data?.summary?.netBilled ?? 0;
  const paymentsTotal = data?.summary?.totalPaidAndRealized ?? 0;
  const pdChequesTotal = data?.summary?.totalPendingPdCheques?.amount ?? 0;

  return (
    <Dialog open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
      <DialogContent
        onCloseAutoFocus={(e) => e.preventDefault()}
        className="w-[96vw] max-w-6xl max-h-[92vh] p-0 gap-0 overflow-hidden flex flex-col bg-white dark:bg-zinc-950 border-slate-200 dark:border-zinc-800 [&>button]:hidden"
      >
        {/* Slim Fixed Top Bar with Top-Right Close (×) Icon */}
        <DialogHeader className="shrink-0 px-4 py-3 border-b border-slate-200 dark:border-zinc-800 bg-slate-50/80 dark:bg-zinc-900/70">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="size-8 rounded-lg bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center shrink-0">
                <FileText className="size-4 text-indigo-600 dark:text-indigo-400" />
              </div>
              <DialogTitle className="text-sm sm:text-base font-bold text-slate-900 dark:text-white tracking-tight leading-tight truncate">
                Customer Account &amp; PD Statement
              </DialogTitle>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <Button
                type="button"
                size="sm"
                disabled={loading || downloadingPdf || !data}
                onClick={handleDownloadPdf}
                className="hidden sm:inline-flex h-8 px-3 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs gap-1.5 shadow-xs cursor-pointer"
              >
                {downloadingPdf ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <Download className="size-3.5" />
                )}
                <span>Download A4 PDF</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={onClose}
                className="h-8 w-8 rounded-lg flex items-center justify-center shrink-0 border-slate-200 dark:border-zinc-700"
                aria-label="Close"
              >
                <X className="size-4" />
              </Button>
            </div>
          </div>
        </DialogHeader>

        {/* Unified Scrollable Body (Customer Info, Date Filter, Mobile PDF, KPIs, Ledger Panels) */}
        <div
          className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 py-3 sm:p-5 space-y-3.5"
          style={{ WebkitOverflowScrolling: 'touch', touchAction: 'pan-y' }}
        >
          {loading && !data ? (
            <div className="py-20 flex flex-col items-center justify-center gap-3">
              <Loader2 className="size-8 animate-spin text-indigo-500" />
              <p className="text-xs font-medium text-slate-500 dark:text-zinc-400">
                Loading 3-column account &amp; PD cheque statement...
              </p>
            </div>
          ) : data ? (
            <>
              {/* Customer Summary & Controls Strip (Scrolls naturally with content) */}
              <div className="p-3 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900/50 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="min-w-0 space-y-1.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Badge className="bg-slate-900 text-white dark:bg-zinc-100 dark:text-zinc-900 font-semibold">
                      {data.customer.name || customerName}
                    </Badge>
                    <span className="inline-flex items-center gap-1 text-xs font-mono text-slate-600 dark:text-zinc-300">
                      <Calendar className="size-3 text-slate-400" />
                      {data.period.fromDate} → {data.period.toDate}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-zinc-400">
                    {data.customer.phone && (
                      <span className="inline-flex items-center gap-1 font-mono">
                        <Phone className="size-3 text-slate-400" />
                        {data.customer.phone}
                      </span>
                    )}
                    {(data.customer.town || data.customer.city || data.customer.address) && (
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="size-3 text-slate-400" />
                        {data.customer.town || data.customer.city || data.customer.address}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center gap-2 shrink-0">
                  <div className="flex items-center gap-2">
                    <DateRangePicker
                      date={dateRange}
                      onDateChange={setDateRange}
                      placeholder="Full History (Filter Dates)"
                      className="h-9 flex-1 sm:flex-initial text-xs"
                    />
                    {dateRange?.from && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setDateRange(undefined)}
                        className="h-9 px-2.5 text-xs text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 shrink-0"
                      >
                        <RotateCcw className="size-3.5 mr-1" />
                        Reset
                      </Button>
                    )}
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    disabled={loading || downloadingPdf || !data}
                    onClick={handleDownloadPdf}
                    className="sm:hidden w-full h-9 px-3.5 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs gap-1.5 shadow-xs cursor-pointer"
                  >
                    {downloadingPdf ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <Download className="size-3.5" />
                    )}
                    <span>Download A4 PDF</span>
                  </Button>
                </div>
              </div>

              {/* 5-Card Executive KPI Strip */}
              <div className="grid grid-cols-2 lg:grid-cols-5 gap-2.5">
                <div className="p-3 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900/60">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400 block">
                    NET BILLED
                  </span>
                  <span className="text-sm sm:text-base font-extrabold font-mono text-slate-900 dark:text-white mt-0.5 block">
                    {formatRs(data.summary.netBilled)}
                  </span>
                  {data.summary.totalReturns > 0 && (
                    <span className="text-[10px] text-rose-600 dark:text-rose-400 font-mono">
                      Returns: -{formatRs(data.summary.totalReturns)}
                    </span>
                  )}
                </div>

                <div className="p-3 rounded-xl border border-emerald-200/80 dark:border-emerald-900/50 bg-emerald-50/50 dark:bg-emerald-950/20">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400 block">
                    PAID &amp; REALIZED
                  </span>
                  <span className="text-sm sm:text-base font-extrabold font-mono text-emerald-700 dark:text-emerald-300 mt-0.5 block">
                    {formatRs(data.summary.totalPaidAndRealized)}
                  </span>
                  <span className="text-[10px] text-emerald-600/80 dark:text-emerald-400/80 font-mono">
                    {data.summary.totalClearedCheques.count} Cleared Chq(s)
                  </span>
                </div>

                <div className="p-3 rounded-xl border border-amber-200/80 dark:border-amber-900/50 bg-amber-50/50 dark:bg-amber-950/20">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400 block">
                    PENDING PD CHEQUES
                  </span>
                  <span className="text-sm sm:text-base font-extrabold font-mono text-amber-700 dark:text-amber-300 mt-0.5 block">
                    {formatRs(data.summary.totalPendingPdCheques.amount)}
                  </span>
                  <span className="text-[10px] text-amber-600/80 dark:text-amber-400/80 font-mono">
                    {data.summary.totalPendingPdCheques.count} Pending Chq(s)
                  </span>
                </div>

                <div className="p-3 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900/60">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400 block">
                    TOTAL OUTSTANDING
                  </span>
                  <span className="text-sm sm:text-base font-extrabold font-mono text-slate-900 dark:text-white mt-0.5 block">
                    {formatRs(data.summary.outstandingDue)}
                  </span>
                  {data.summary.totalBouncedCheques.count > 0 && (
                    <span className="text-[10px] text-rose-600 dark:text-rose-400 font-mono">
                      {data.summary.totalBouncedCheques.count} Returned Chq(s)
                    </span>
                  )}
                </div>

                <div className="col-span-2 lg:col-span-1 p-3 rounded-xl border border-rose-200/80 dark:border-rose-900/50 bg-rose-50/50 dark:bg-rose-950/20">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-rose-700 dark:text-rose-400 block">
                    OPEN / UNCOVERED DUE
                  </span>
                  <span className="text-sm sm:text-base font-extrabold font-mono text-rose-700 dark:text-rose-300 mt-0.5 block">
                    {formatRs(data.summary.openUncoveredDue)}
                  </span>
                  <span className="text-[10px] text-rose-600/80 dark:text-rose-400/80">
                    Outstanding minus Pending PDs
                  </span>
                </div>
              </div>

              {/* Mobile 3-Tab Switcher (< lg) */}
              <div className="flex lg:hidden items-center gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800">
                <button
                  type="button"
                  onClick={() => setMobileTab('bills')}
                  className={`flex-1 py-2 px-2 rounded-lg text-xs font-semibold transition-colors ${
                    mobileTab === 'bills'
                      ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-500 dark:text-zinc-400'
                  }`}
                >
                  Bills ({data.column1Bills.length})
                </button>
                <button
                  type="button"
                  onClick={() => setMobileTab('payments')}
                  className={`flex-1 py-2 px-2 rounded-lg text-xs font-semibold transition-colors ${
                    mobileTab === 'payments'
                      ? 'bg-white dark:bg-zinc-800 text-emerald-700 dark:text-emerald-300 shadow-xs'
                      : 'text-slate-500 dark:text-zinc-400'
                  }`}
                >
                  Paid &amp; Realized ({data.column2Payments.length})
                </button>
                <button
                  type="button"
                  onClick={() => setMobileTab('pd_cheques')}
                  className={`flex-1 py-2 px-2 rounded-lg text-xs font-semibold transition-colors ${
                    mobileTab === 'pd_cheques'
                      ? 'bg-white dark:bg-zinc-800 text-amber-700 dark:text-amber-300 shadow-xs'
                      : 'text-slate-500 dark:text-zinc-400'
                  }`}
                >
                  PD Cheques ({data.column3PendingPdCheques.length})
                </button>
              </div>

              {/* 3-Column Ledger View (Side-by-side on Desktop, Tabbed on Mobile) */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                {/* Column 1: Goods Purchased / Bills */}
                <div
                  className={`${
                    mobileTab === 'bills' ? 'flex' : 'hidden lg:flex'
                  } flex-col rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/50 overflow-hidden`}
                >
                  <div className="px-3.5 py-2.5 border-b border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900 flex items-center justify-between">
                    <div className="flex items-center gap-1.5">
                      <Receipt className="size-3.5 text-slate-600 dark:text-zinc-300" />
                      <h3 className="text-xs font-bold uppercase tracking-wide text-slate-800 dark:text-zinc-100">
                        1. Goods Purchased / Bills
                      </h3>
                    </div>
                    <Badge variant="outline" className="text-[10px] font-mono">
                      {data.column1Bills.length}
                    </Badge>
                  </div>

                  <div className="flex-1 max-h-[420px] overflow-y-auto divide-y divide-slate-100 dark:divide-zinc-800/70">
                    {data.column1Bills.length === 0 ? (
                      <div className="py-10 text-center text-xs text-slate-400">
                        No bills in selected period.
                      </div>
                    ) : (
                      data.column1Bills.map((b, idx) => (
                        <div
                          key={`${b.invoiceNumber}-${idx}`}
                          className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs hover:bg-slate-50/70 dark:hover:bg-zinc-800/40"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono font-bold text-slate-900 dark:text-white">
                                {b.invoiceNumber}
                              </span>
                              {b.type === 'RETURN' && (
                                <Badge className="text-[9px] px-1.5 py-0 bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30">
                                  RETURN
                                </Badge>
                              )}
                            </div>
                            <span className="text-[11px] font-mono text-slate-500 dark:text-zinc-400">
                              {b.date}
                            </span>
                          </div>
                          <span
                            className={`font-mono font-bold shrink-0 ${
                              b.type === 'RETURN'
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-slate-900 dark:text-white'
                            }`}
                          >
                            {formatRs(b.amount)}
                          </span>
                        </div>
                      ))
                    )}
                  </div>

                  <div className="px-3.5 py-2.5 border-t border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900 flex items-center justify-between text-xs font-bold">
                    <span className="text-slate-600 dark:text-zinc-300">Net Bills Total</span>
                    <span className="font-mono text-slate-900 dark:text-white">
                      {formatRs(billsTotal)}
                    </span>
                  </div>
                </div>

                {/* Column 2: Payments & Realized Cheques */}
                <div
                  className={`${
                    mobileTab === 'payments' ? 'flex' : 'hidden lg:flex'
                  } flex-col rounded-xl border border-emerald-200/80 dark:border-emerald-900/50 bg-white dark:bg-zinc-900/50 overflow-hidden`}
                >
                  <div className="px-3.5 py-2.5 border-b border-emerald-200/80 dark:border-emerald-900/50 bg-emerald-50/60 dark:bg-emerald-950/20 flex items-center justify-between">
                    <div className="flex items-center gap-1.5">
                      <CheckCircle2 className="size-3.5 text-emerald-600 dark:text-emerald-400" />
                      <h3 className="text-xs font-bold uppercase tracking-wide text-emerald-900 dark:text-emerald-200">
                        2. Payments &amp; Realized Cheques
                      </h3>
                    </div>
                    <Badge variant="outline" className="text-[10px] font-mono border-emerald-300 dark:border-emerald-800">
                      {data.column2Payments.length}
                    </Badge>
                  </div>

                  <div className="flex-1 max-h-[420px] overflow-y-auto divide-y divide-slate-100 dark:divide-zinc-800/70">
                    {data.column2Payments.length === 0 ? (
                      <div className="py-10 text-center text-xs text-slate-400">
                        No realized payments in selected period.
                      </div>
                    ) : (
                      data.column2Payments.map((p, idx) => (
                        <div
                          key={`${p.date}-${p.reference}-${idx}`}
                          className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs hover:bg-emerald-50/30 dark:hover:bg-zinc-800/40"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-800 dark:text-zinc-200 truncate">
                              {p.method === 'CHEQUE_CLEARED'
                                ? `Chq #${p.chequeNumber && p.chequeNumber !== '-' ? p.chequeNumber : 'Cleared'}${
                                    p.bankName && p.bankName !== '-' ? ` (${p.bankName})` : ''
                                  }`
                                : `${p.method} • ${p.reference}`}
                            </div>
                            <div className="flex items-center gap-2 text-[11px] font-mono text-slate-500 dark:text-zinc-400">
                              <span>{p.date}</span>
                              {p.method === 'CHEQUE_CLEARED' && p.reference && p.reference !== '-' && (
                                <span className="truncate text-[10px] opacity-80">{p.reference}</span>
                              )}
                            </div>
                          </div>
                          <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400 shrink-0">
                            {formatRs(p.amount)}
                          </span>
                        </div>
                      ))
                    )}
                  </div>

                  <div className="px-3.5 py-2.5 border-t border-emerald-200/80 dark:border-emerald-900/50 bg-emerald-50/60 dark:bg-emerald-950/20 flex items-center justify-between text-xs font-bold">
                    <span className="text-emerald-800 dark:text-emerald-300">Paid &amp; Realized Total</span>
                    <span className="font-mono text-emerald-800 dark:text-emerald-200">
                      {formatRs(paymentsTotal)}
                    </span>
                  </div>
                </div>

                {/* Column 3: Upcoming PD Cheques (Pending) */}
                <div
                  className={`${
                    mobileTab === 'pd_cheques' ? 'flex' : 'hidden lg:flex'
                  } flex-col rounded-xl border border-amber-200/80 dark:border-amber-900/50 bg-white dark:bg-zinc-900/50 overflow-hidden`}
                >
                  <div className="px-3.5 py-2.5 border-b border-amber-200/80 dark:border-amber-900/50 bg-amber-50/60 dark:bg-amber-950/20 flex items-center justify-between">
                    <div className="flex items-center gap-1.5">
                      <Clock className="size-3.5 text-amber-600 dark:text-amber-400" />
                      <h3 className="text-xs font-bold uppercase tracking-wide text-amber-900 dark:text-amber-200">
                        3. Upcoming PD Cheques (Pending)
                      </h3>
                    </div>
                    <Badge variant="outline" className="text-[10px] font-mono border-amber-300 dark:border-amber-800">
                      {data.column3PendingPdCheques.length}
                    </Badge>
                  </div>

                  <div className="flex-1 max-h-[420px] overflow-y-auto divide-y divide-slate-100 dark:divide-zinc-800/70">
                    {data.column3PendingPdCheques.length === 0 ? (
                      <div className="py-10 text-center text-xs text-slate-400">
                        No pending post-dated cheques.
                      </div>
                    ) : (
                      data.column3PendingPdCheques.map((c, idx) => (
                        <div
                          key={`${c.chequeNumber}-${c.maturityDate}-${idx}`}
                          className="px-3.5 py-2.5 space-y-1 text-xs hover:bg-amber-50/30 dark:hover:bg-zinc-800/40"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-mono font-bold text-slate-900 dark:text-white">
                                  Chq #{c.chequeNumber}
                                </span>
                                {c.bankName && c.bankName !== '-' && (
                                  <span className="text-[11px] text-slate-600 dark:text-zinc-300">
                                    • {c.bankName}
                                  </span>
                                )}
                                {c.isOverdue && (
                                  <Badge className="text-[9px] px-1.5 py-0 bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30">
                                    <AlertTriangle className="size-2.5 mr-0.5" />
                                    DUE
                                  </Badge>
                                )}
                              </div>
                              <div className="text-[11px] font-mono text-slate-500 dark:text-zinc-400">
                                Mat: {c.maturityDate}
                                {c.invoiceNumbersText && c.invoiceNumbersText !== '-' && (
                                  <span className="ml-1.5 text-indigo-600 dark:text-indigo-400">
                                    ({c.invoiceNumbersText})
                                  </span>
                                )}
                              </div>
                            </div>
                            <span className="font-mono font-bold text-amber-700 dark:text-amber-300 shrink-0">
                              {formatRs(c.amount)}
                            </span>
                          </div>
                          {c.description && (
                            <div className="text-[10px] px-2 py-1 rounded bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200/60 dark:border-indigo-800/50 text-indigo-900 dark:text-indigo-200">
                              <span className="font-bold uppercase mr-1">Given To:</span>
                              {c.description}
                            </div>
                          )}
                        </div>
                      ))
                    )}
                  </div>

                  <div className="px-3.5 py-2.5 border-t border-amber-200/80 dark:border-amber-900/50 bg-amber-50/60 dark:bg-amber-950/20 flex items-center justify-between text-xs font-bold">
                    <span className="text-amber-800 dark:text-amber-300">Pending PD Total</span>
                    <span className="font-mono text-amber-800 dark:text-amber-200">
                      {formatRs(pdChequesTotal)}
                    </span>
                  </div>
                </div>
              </div>
            </>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
};

import React, { useEffect, useState } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import {
  X,
  MapPin,
  Phone,
  Receipt,
  RotateCcw,
  CreditCard,
  Printer,
  MessageSquare,
  Loader2,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import { get } from '../../lib/api';
import { Button } from '../ui/button';
import { Badge } from '../ui/badge';

export interface ShopDetailDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  customerId: number | null;
  month: number;
  year: number;
  onSettleDue?: (customer: any) => void;
  onPrintStatement?: (customer: any) => void;
  onWhatsApp?: (customer: any) => void;
}

interface LedgerInvoice {
  id: number;
  invoiceNumber: string;
  date: string;
  netAmount: number;
  paidAmount: number;
  returnCreditApplied: number;
  dueAmount: number;
  status: string;
  paymentMethod: string;
  inSelectedMonth: boolean;
}

interface LedgerReturnRecord {
  id: string;
  invoiceNumber: string;
  date: string;
  type: 'RETURN_BILL' | 'INLINE_RETURN';
  amount: number;
  creditApplied: number;
  cashRefunded: number;
  reason: string;
  inSelectedMonth: boolean;
}

interface MonthlyLedgerResponse {
  customer: {
    id: number;
    name: string;
    phone: string;
    type: string;
    address: string;
    city: string;
    town: string;
    creditLimit: number;
    repName: string;
    outstandingBalance: number;
  };
  monthSummary: {
    presetLabel: string;
    monthlySales: number;
    monthlyReturns: number;
    monthlyPaid: number;
    outstandingBalance: number;
  };
  invoices: LedgerInvoice[];
  returnRecords: LedgerReturnRecord[];
}

const fmtRs = (v: number) =>
  `Rs. ${Number(v || 0).toLocaleString('en-LK', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

export const ShopDetailDrawer: React.FC<ShopDetailDrawerProps> = ({
  open,
  onOpenChange,
  customerId,
  month,
  year,
  onSettleDue,
  onPrintStatement,
  onWhatsApp,
}) => {
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<MonthlyLedgerResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !customerId) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    get<MonthlyLedgerResponse>(`/customers/${customerId}/monthly-ledger?month=${month}&year=${year}`)
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch((err: any) => {
        if (!cancelled) setError(err?.message || 'Failed to load shop ledger');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, customerId, month, year]);

  const cust = data?.customer;
  const summary = data?.monthSummary;
  const unpaidInvoices = (data?.invoices || []).filter((i) => i.dueAmount > 0.01);
  const settledInvoices = (data?.invoices || []).filter((i) => i.dueAmount <= 0.01);

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px] data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content
          className="fixed inset-y-0 right-0 z-50 flex h-full w-full sm:max-w-lg flex-col border-l border-slate-200 bg-white shadow-2xl duration-200 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:slide-out-to-right data-[state=open]:slide-in-from-right dark:border-zinc-800 dark:bg-zinc-950 text-slate-900 dark:text-zinc-100"
        >
          {/* Drawer Header */}
          <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-slate-200 dark:border-zinc-800 shrink-0">
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <DialogPrimitive.Title className="text-lg font-bold tracking-tight truncate">
                  {cust?.name || 'Shop Ledger Details'}
                </DialogPrimitive.Title>
                {cust?.town && (
                  <Badge variant="outline" className="text-[11px] font-semibold gap-1">
                    <MapPin className="w-3 h-3 text-indigo-500" />
                    {cust.town}
                  </Badge>
                )}
                {cust?.type && (
                  <Badge variant="secondary" className="text-[10px] uppercase">
                    {cust.type}
                  </Badge>
                )}
              </div>
              <DialogPrimitive.Description className="text-xs text-slate-500 dark:text-zinc-400 mt-1 flex items-center gap-3 flex-wrap">
                {cust?.phone && (
                  <span className="inline-flex items-center gap-1 font-mono">
                    <Phone className="w-3 h-3" /> {cust.phone}
                  </span>
                )}
                {cust?.address && <span className="truncate max-w-xs">{cust.address}</span>}
                {summary?.presetLabel && (
                  <span className="text-indigo-600 dark:text-indigo-400 font-medium">
                    Period: {summary.presetLabel}
                  </span>
                )}
              </DialogPrimitive.Description>
            </div>
            <DialogPrimitive.Close asChild>
              <button
                type="button"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:hover:text-zinc-200 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                aria-label="Close drawer"
              >
                <X className="w-5 h-5" />
              </button>
            </DialogPrimitive.Close>
          </div>

          {/* Drawer Body */}
          <div className="flex-1 overflow-y-auto p-5 space-y-5">
            {loading ? (
              <div className="flex flex-col items-center justify-center py-20 text-slate-400">
                <Loader2 className="w-7 h-7 animate-spin mb-2" />
                <p className="text-xs font-medium">Loading shop invoices & return credits...</p>
              </div>
            ) : error ? (
              <div className="p-4 rounded-xl border border-rose-200 bg-rose-50 dark:bg-rose-950/30 dark:border-rose-900 text-rose-700 dark:text-rose-300 text-sm flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            ) : data && cust && summary ? (
              <>
                {/* Monthly & Outstanding Summary Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="p-3 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900/60">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Monthly Sales</p>
                    <p className="text-sm font-bold mt-1 font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                      {fmtRs(summary.monthlySales)}
                    </p>
                  </div>
                  <div className="p-3 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900/60">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Month Returns</p>
                    <p className="text-sm font-bold mt-1 font-mono tabular-nums text-amber-600 dark:text-amber-400">
                      {fmtRs(summary.monthlyReturns)}
                    </p>
                  </div>
                  <div className="p-3 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900/60">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Month Paid</p>
                    <p className="text-sm font-bold mt-1 font-mono tabular-nums text-blue-600 dark:text-blue-400">
                      {fmtRs(summary.monthlyPaid)}
                    </p>
                  </div>
                  <div className={`p-3 rounded-xl border ${summary.outstandingBalance > 0 ? 'border-rose-200 bg-rose-50/70 dark:border-rose-900/60 dark:bg-rose-950/30' : 'border-emerald-200 bg-emerald-50/60 dark:border-emerald-900/50 dark:bg-emerald-950/20'}`}>
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-zinc-400">Outstanding Due</p>
                    <p className={`text-sm font-bold mt-1 font-mono tabular-nums ${summary.outstandingBalance > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
                      {fmtRs(summary.outstandingBalance)}
                    </p>
                  </div>
                </div>

                {/* Quick Actions */}
                <div className="flex flex-wrap items-center gap-2">
                  {onSettleDue && summary.outstandingBalance > 0 && (
                    <Button
                      size="sm"
                      className="h-8 text-xs gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white"
                      onClick={() => onSettleDue(cust)}
                    >
                      <CreditCard className="w-3.5 h-3.5" />
                      Settle Due
                    </Button>
                  )}
                  {onPrintStatement && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-8 text-xs gap-1.5"
                      onClick={() => onPrintStatement(cust)}
                    >
                      <Printer className="w-3.5 h-3.5" />
                      Print 80mm Statement
                    </Button>
                  )}
                  {onWhatsApp && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-8 text-xs gap-1.5 text-emerald-700 dark:text-emerald-400"
                      onClick={() => onWhatsApp(cust)}
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                      WhatsApp Summary
                    </Button>
                  )}
                </div>

                {/* Return / Credit Records Section */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400 flex items-center gap-1.5">
                      <RotateCcw className="w-3.5 h-3.5 text-amber-500" />
                      Return & Credit Deductions ({data.returnRecords.length})
                    </h4>
                  </div>
                  {data.returnRecords.length === 0 ? (
                    <p className="text-xs text-slate-400 italic py-2 px-3 rounded-lg border border-dashed border-slate-200 dark:border-zinc-800">
                      No return or credit note deductions recorded for this shop.
                    </p>
                  ) : (
                    <div className="rounded-xl border border-amber-200/80 dark:border-amber-900/50 bg-amber-50/40 dark:bg-amber-950/10 divide-y divide-amber-200/60 dark:divide-amber-900/40">
                      {data.returnRecords.map((ret) => (
                        <div key={ret.id} className="p-3 flex items-center justify-between gap-3 text-xs">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-mono font-bold text-amber-700 dark:text-amber-400">
                                {ret.invoiceNumber}
                              </span>
                              <Badge variant="outline" className="text-[10px] border-amber-300 text-amber-700 dark:border-amber-800 dark:text-amber-300">
                                {ret.type === 'RETURN_BILL' ? 'Return Bill' : 'Item Return'}
                              </Badge>
                              <span className="text-slate-400 font-mono">{ret.date}</span>
                              {ret.inSelectedMonth && (
                                <Badge className="text-[9px] bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300 hover:bg-indigo-100">
                                  This Month
                                </Badge>
                              )}
                            </div>
                            <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5 truncate">
                              {ret.reason}
                            </p>
                          </div>
                          <div className="text-right shrink-0">
                            <p className="font-mono font-bold text-amber-700 dark:text-amber-400">
                              -{fmtRs(ret.amount)}
                            </p>
                            {ret.creditApplied > 0 && (
                              <p className="text-[10px] text-emerald-600 dark:text-emerald-400">
                                Credit Offset: {fmtRs(ret.creditApplied)}
                              </p>
                            )}
                            {ret.cashRefunded > 0 && (
                              <p className="text-[10px] text-slate-500">
                                Cash Refund: {fmtRs(ret.cashRefunded)}
                              </p>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Itemized Invoices Section */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400 flex items-center gap-1.5">
                      <Receipt className="w-3.5 h-3.5 text-blue-500" />
                      Invoices ({data.invoices.length})
                      {unpaidInvoices.length > 0 && (
                        <span className="text-rose-600 dark:text-rose-400 font-semibold">
                          • {unpaidInvoices.length} Unpaid / Partial
                        </span>
                      )}
                    </h4>
                  </div>

                  {data.invoices.length === 0 ? (
                    <p className="text-xs text-slate-400 italic py-4 text-center rounded-xl border border-dashed border-slate-200 dark:border-zinc-800">
                      No sales invoices found for this shop.
                    </p>
                  ) : (
                    <div className="rounded-xl border border-slate-200 dark:border-zinc-800 overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="bg-slate-50 dark:bg-zinc-900/80 border-b border-slate-200 dark:border-zinc-800 text-slate-500 dark:text-zinc-400">
                            <th className="py-2 px-3 text-left font-semibold">Invoice #</th>
                            <th className="py-2 px-3 text-left font-semibold">Date</th>
                            <th className="py-2 px-3 text-right font-semibold">Net Amount</th>
                            <th className="py-2 px-3 text-right font-semibold">Paid</th>
                            <th className="py-2 px-3 text-right font-semibold">Due</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-zinc-800/80">
                          {[...unpaidInvoices, ...settledInvoices].map((inv) => {
                            const hasDue = inv.dueAmount > 0.01;
                            return (
                              <tr
                                key={inv.id}
                                className={
                                  hasDue
                                    ? 'bg-rose-50/40 dark:bg-rose-950/15'
                                    : 'hover:bg-slate-50/70 dark:hover:bg-zinc-900/40'
                                }
                              >
                                <td className="py-2 px-3 font-mono font-semibold text-blue-600 dark:text-blue-400 whitespace-nowrap">
                                  <div className="flex items-center gap-1.5">
                                    <span>{inv.invoiceNumber}</span>
                                    {inv.inSelectedMonth && (
                                      <span className="w-1.5 h-1.5 rounded-full bg-indigo-500" title="In selected month" />
                                    )}
                                  </div>
                                </td>
                                <td className="py-2 px-3 font-mono text-slate-500 whitespace-nowrap">{inv.date}</td>
                                <td className="py-2 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                                  {fmtRs(inv.netAmount)}
                                </td>
                                <td className="py-2 px-3 text-right font-mono tabular-nums text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                                  <div>{fmtRs(inv.paidAmount)}</div>
                                  {inv.returnCreditApplied > 0 && (
                                    <div className="text-[10px] text-amber-600 dark:text-amber-400">
                                      incl. {fmtRs(inv.returnCreditApplied)} ret. credit
                                    </div>
                                  )}
                                </td>
                                <td className="py-2 px-3 text-right font-mono font-bold tabular-nums whitespace-nowrap">
                                  {hasDue ? (
                                    <span className="text-rose-600 dark:text-rose-400">{fmtRs(inv.dueAmount)}</span>
                                  ) : (
                                    <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-medium">
                                      <CheckCircle2 className="w-3 h-3" /> Paid
                                    </span>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </>
            ) : null}
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
};

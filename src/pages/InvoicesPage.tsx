import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useUrlFilterSync, getInitialDateFromUrl, formatDateForUrl } from '../hooks/useUrlFilterSync';
import { get, del, post, patch } from '../lib/api';
import { DateTimePicker } from '../components/ui/date-time-picker';
import { DatePicker } from '../components/ui/date-picker';
import { toast } from 'react-toastify';
import { useTheme } from '../contexts/ThemeContext';
import { useAuth } from '../contexts/AuthContext';
import { useSSE } from '../hooks/useSSE';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Badge } from '../components/ui/badge';
import { Checkbox } from '../components/ui/checkbox';
import { SearchableSelect } from '../components/ui/searchable-select';
import { A4InvoiceModal } from '../components/pos/A4InvoiceModal';
import { PrintPaymentReceipt } from '../components/pos/PrintPaymentReceipt';
import { InvoiceDetailModal } from '../components/invoices/InvoiceDetailModal';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '../components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from '../components/ui/dropdown-menu';
import { TooltipSimple } from '../components/ui/tooltip';
import { TablePagination } from '../components/common/TablePagination';
import {
  Search,
  Printer,
  Edit,
  Trash2,
  MoreVertical,
  Download,
  ChevronLeft,
  ChevronRight,
  Loader2,
  FileText,
  CreditCard,
  Banknote,
  Building,
  RefreshCw,
  MessageSquare,
  Wallet, // ⭐ Added for Pay Due Action
  RotateCcw, // ⭐ Added for Process Return Action
  History, // ⭐ Added for Historical Return Audit Log
  AlertCircle,
  CheckCircle2,
  SlidersHorizontal,
  Calendar,
  X,
  Plus,
  MessageCircle,
  Pencil,
  ArrowUpDown,
  ReceiptText,
  Calculator,
  TrendingUp,
  Sparkles,
  User,
} from 'lucide-react';
import { CustomerPreviewModal } from '../components/customers/CustomerPreviewModal';
import { DateRangePicker } from '../components/ui/date-range-picker';
import { openWhatsAppChat, generateCustomerInvoiceWhatsAppMessage } from '../utils/whatsapp';
import { getInvoiceAgeInfo } from '../utils/invoiceAge';

const parseDateString = (str?: string): Date | undefined => {
  if (!str) return undefined;
  const parts = str.split('-');
  if (parts.length !== 3) return undefined;
  const [y, m, d] = parts.map(Number);
  if (isNaN(y) || isNaN(m) || isNaN(d)) return undefined;
  return new Date(y, m - 1, d);
};

const formatDateToString = (d?: Date): string => {
  if (!d) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

const PAYMENT_METHOD_OPTIONS = [
  { value: 'ALL', label: 'All Payment Methods' },
  { value: 'CASH', label: 'Cash' },
  { value: 'CHEQUE', label: 'Cheque' },
  { value: 'CARD', label: 'Card' },
  { value: 'BANK_TRANSFER', label: 'Bank Transfer' },
  { value: 'CREDIT', label: 'Credit' },
];

const SORT_OPTIONS = [
  { value: 'newest', label: 'Newest First' },
  { value: 'oldest', label: 'Oldest First' },
  { value: 'most_overdue', label: 'Most Overdue First (Oldest Due)' },
  { value: 'least_overdue', label: 'Least Overdue First (Recent Due)' },
  { value: 'highest_amount', label: 'Highest Amount' },
  { value: 'lowest_amount', label: 'Lowest Amount' },
  { value: 'highest_due', label: 'Highest Due' },
];

interface InvoiceRecord {
  id: number;
  source: string;
  customerName: string;
  customerPhone?: string;
  totalAmount: number;
  paidAmount: number;
  paymentMethod: string;
  createdAt: string;
  userId?: number;
  userRole?: string;
  role?: string;
  user?: {
    id: number;
    name: string;
    role?: string;
  };
  subtotal?: number;
  discount?: number;
  customer?: {
    id: number;
    name: string;
    phone: string;
    outstandingBalance: number;
  };
  items: any[];
  notes?: string;
  returns?: any[];
  originalTotalAmount?: number;
  userNotes?: string;
  payments?: any[];
  cheques?: any[];
  splitPayments?: any[];
  // Rep Dispatch Tracking (Sent to sales rep / delivery tracking)
  isDispatched?: boolean;
  dispatchedByRole?: string | null;
}

interface InvoiceChequeInfo {
  chequeNumber: string;
  bankName: string;
  chequeDate?: string;
  amount?: number;
  status: 'PENDING' | 'CLEARED' | 'BOUNCED' | string;
  statusLabel: 'PENDING' | 'REALIZED' | 'RETURNED';
}

/**
 * Dynamic role-specific badge styling for dispatch tracking and operator identification.
 * Provides accessible contrast and tailored color palettes per organization role:
 * - ADMIN: Purple / Indigo palette
 * - REP: Amber / Orange palette
 * - STAFF: Blue / Sky palette
 * - CASHIER: Emerald / Teal palette
 * - Fallback: Slate / Zinc palette
 */
export function getRoleBadgeStyle(role?: string | null): string {
  const normalized = String(role || '').toUpperCase();
  switch (normalized) {
    case 'ADMIN':
      return 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/50 dark:text-purple-300 dark:border-purple-800';
    case 'REP':
      return 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800';
    case 'STAFF':
      return 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800';
    case 'CASHIER':
      return 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800';
    default:
      return 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-zinc-800 dark:text-zinc-300 dark:border-zinc-700';
  }
}

function getInvoiceChequeList(inv: InvoiceRecord): InvoiceChequeInfo[] {
  const result: InvoiceChequeInfo[] = [];

  // 1. From relational payments array
  if (Array.isArray(inv.payments)) {
    inv.payments.forEach((p: any) => {
      if (String(p.method).toUpperCase() === 'CHEQUE') {
        let chqNum = '-';
        let bName = '-';
        if (p.reference) {
          const matchNum = /Cheque\s*#?([^\s(]+)/i.exec(p.reference);
          if (matchNum) chqNum = matchNum[1];
          else chqNum = p.reference.replace(/\s*\[Edit:.*?\]$/, '').slice(0, 20);
          const matchBank = /\(([^)]+)\)/.exec(p.reference);
          if (matchBank) bName = matchBank[1];
        }
        const st = p.chequeStatus || 'PENDING';
        result.push({
          chequeNumber: chqNum,
          bankName: bName,
          chequeDate: p.chequeDate ? String(p.chequeDate).split('T')[0] : (p.createdAt ? String(p.createdAt).split('T')[0] : undefined),
          amount: p.amount,
          status: st,
          statusLabel: st === 'CLEARED' ? 'REALIZED' : (st === 'BOUNCED' ? 'RETURNED' : 'PENDING'),
        });
      }
    });
  }

  // 2. From parsed cheques
  if (result.length === 0 && Array.isArray(inv.cheques)) {
    inv.cheques.forEach((c: any) => {
      const st = c.status || 'PENDING';
      result.push({
        chequeNumber: c.chequeNumber || '-',
        bankName: c.bankName || '-',
        chequeDate: c.chequeDate ? String(c.chequeDate).split('T')[0] : undefined,
        amount: Number(c.amount) || 0,
        status: st,
        statusLabel: (st === 'CLEARED' || st === 'REALIZED') ? 'REALIZED' : (st === 'BOUNCED' ? 'RETURNED' : 'PENDING'),
      });
    });
  }

  // 3. From splitPayments
  if (result.length === 0 && Array.isArray(inv.splitPayments)) {
    inv.splitPayments.forEach((s: any) => {
      if (String(s.method).toUpperCase() === 'CHEQUE') {
        const st = s.status || 'PENDING';
        result.push({
          chequeNumber: s.chequeNumber || '-',
          bankName: s.bankName || '-',
          chequeDate: s.date ? String(s.date).split('T')[0] : undefined,
          amount: Number(s.amount) || 0,
          status: st,
          statusLabel: (st === 'CLEARED' || st === 'REALIZED') ? 'REALIZED' : (st === 'BOUNCED' ? 'RETURNED' : 'PENDING'),
        });
      }
    });
  }

  // 4. Fallback if paymentMethod is CHEQUE
  if (result.length === 0 && String(inv.paymentMethod).toUpperCase() === 'CHEQUE') {
    result.push({
      chequeNumber: 'Registered',
      bankName: '-',
      chequeDate: inv.createdAt ? String(inv.createdAt).split('T')[0] : undefined,
      amount: inv.paidAmount,
      status: 'PENDING',
      statusLabel: 'PENDING',
    });
  }

  return result;
}

export const InvoicesPage: React.FC = () => {
  const navigate = useNavigate();
  const { resolvedTheme } = useTheme();
  const { user, isAdmin, isRep } = useAuth();
  const dark = resolvedTheme === 'dark';

  const canDeleteInvoice = (_inv: InvoiceRecord): boolean => {
    if (user?.role === 'REP' || isRep) return false;
    return Boolean(isAdmin);
  };

  const [invoices, setInvoices] = useState<InvoiceRecord[]>([]);
  const [customers, setCustomers] = useState<{ id: number; name: string; phone: string; address?: string; city?: string }[]>([]);
  const [loading, setLoading] = useState(true);

  const [searchParams] = useSearchParams();

  // Filter States (hydrated from URL query params)
  const [searchQuery, setSearchQuery] = useState(() => searchParams.get('search') || '');
  const [selectedCustomerId, setSelectedCustomerId] = useState(() => searchParams.get('customerId') || 'all');
  const [selectedUserId, setSelectedUserId] = useState(() => searchParams.get('userId') || 'all');
  const [staffUsers, setStaffUsers] = useState<Array<{ id: number; name: string; role?: string; email?: string }>>([]);
  const [serverSummary, setServerSummary] = useState<{
    totalRevenue: number;
    totalPaid: number;
    totalDue: number;
    totalInvoices: number;
  } | null>(null);
  const [selectedMethod, setSelectedMethod] = useState(() => searchParams.get('method') || 'ALL');
  const [startDate, setStartDate] = useState<Date | undefined>(() => getInitialDateFromUrl(searchParams, 'startDate'));
  const [endDate, setEndDate] = useState<Date | undefined>(() => getInitialDateFromUrl(searchParams, 'endDate'));
  const [sortBy, setSortBy] = useState<string>(() => searchParams.get('sort') || 'newest');
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);

  // Quick Customer Preview Modal State
  const [previewCustomer, setPreviewCustomer] = useState<any>(null);
  const [previewModalOpen, setPreviewModalOpen] = useState(false);

  // Pagination
  const [page, setPage] = useState(() => {
    const p = Number(searchParams.get('page'));
    return Number.isFinite(p) && p > 1 ? p : 1;
  });

  // Sync active Invoice filters to URL query parameters for browser refresh persistence
  useUrlFilterSync({
    search: searchQuery.trim() || undefined,
    customerId: selectedCustomerId !== 'all' ? selectedCustomerId : undefined,
    userId: selectedUserId !== 'all' ? selectedUserId : undefined,
    method: selectedMethod !== 'ALL' ? selectedMethod : undefined,
    startDate: formatDateForUrl(startDate),
    endDate: formatDateForUrl(endDate),
    sort: sortBy !== 'newest' ? sortBy : undefined,
    page: page > 1 ? page : undefined,
  });
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);

  // Delete Dialog state
  const [deleteId, setDeleteId] = useState<number | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Print Preview state
  const [printInvoice, setPrintInvoice] = useState<any>(null);
  const [printModalOpen, setPrintModalOpen] = useState(false);

  // WhatsApp Dialog state for Walk-in Customers or custom phone dispatch
  const [waModalOpen, setWaModalOpen] = useState(false);
  const [waTargetInvoice, setWaTargetInvoice] = useState<any>(null);
  const [waCustomPhone, setWaCustomPhone] = useState('');

  // Helper for current local ISO string
  const getCurrentLocalISOString = () => {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    const hours = String(now.getHours()).padStart(2, '0');
    const minutes = String(now.getMinutes()).padStart(2, '0');
    return `${year}-${month}-${day}T${hours}:${minutes}`;
  };

  // ⭐ Material Payment ආකාරයේ DateTimePicker State එක (Date & Timestamp සමඟ)
  interface StagedPaymentItem {
    id: string;
    amount: number;
    method: 'CASH' | 'CHEQUE' | 'CARD' | 'BANK_TRANSFER';
    paymentDate: string;
    reference?: string;
    chequeNumber?: string;
    bankName?: string;
    chequeDate?: string;
  }

  const [settlingInvoice, setSettlingInvoice] = useState<InvoiceRecord | null>(null);
  const [settleAmount, setSettleAmount] = useState<string>('');
  const [settleMethod, setSettleMethod] = useState<string>('CASH');
  const [settleDateTime, setSettleDateTime] = useState<string>(getCurrentLocalISOString());
  const [settleReference, setSettleReference] = useState<string>('');
  const [settleBankName, setSettleBankName] = useState<string>('');
  const [settleChequeDate, setSettleChequeDate] = useState<string>('');
  const [stagedPayments, setStagedPayments] = useState<StagedPaymentItem[]>([]);
  const [isSettling, setIsSettling] = useState<boolean>(false);
  // Printable receipt state for queued settlement payments in Settle Invoice modal
  const [isPrintingQueuedReceipt, setIsPrintingQueuedReceipt] = useState<boolean>(false);

  /**
   * Triggers 80mm thermal receipt printing for staged/queued split payments.
   * Uses 150ms timeout to ensure DOM finishes rendering before window.print() is called.
   */
  const handlePrintQueuedPayments = () => {
    if (stagedPayments.length === 0) {
      toast.info('No queued payments to print.');
      return;
    }
    setIsPrintingQueuedReceipt(true);
    setTimeout(() => {
      window.print();
      setIsPrintingQueuedReceipt(false);
    }, 150);
  };

  const openSettleInvoiceModal = (inv: InvoiceRecord) => {
    setSettlingInvoice(inv);
    setStagedPayments([]);
    // Zero auto-fill: User enters received amount manually or uses Fill Due helper
    setSettleAmount('');
    setSettleMethod('CASH');
    setSettleReference('');
    setSettleBankName('');
    setSettleChequeDate('');
    setSettleDateTime(getCurrentLocalISOString());
  };

  // ⭐ Invoice Summary & Cheque Lifecycle Management Modal State
  const [summaryModalInvoice, setSummaryModalInvoice] = useState<InvoiceRecord | null>(null);

  // Rep Dispatch Tracking State
  const [togglingDispatchId, setTogglingDispatchId] = useState<number | null>(null);

  /**
   * Safely toggle or update Rep Dispatch Tracking status on an invoice.
   * Optimistically updates UI state and synchronizes with PATCH /invoices/:id/dispatch.
   */
  const handleToggleDispatch = async (inv: InvoiceRecord, nextChecked: boolean) => {
    setTogglingDispatchId(inv.id);
    const prevDispatched = inv.isDispatched;
    const prevRole = inv.dispatchedByRole;

    // Optimistic UI state update
    setInvoices((prev) =>
      prev.map((item) =>
        item.id === inv.id
          ? {
              ...item,
              isDispatched: nextChecked,
              dispatchedByRole: nextChecked ? (user?.role || 'ADMIN') : null,
            }
          : item
      )
    );

    try {
      const res = await patch<any>(`/invoices/${inv.id}/dispatch`, {
        isDispatched: nextChecked,
      });
      const updated = res?.data || res;
      if (updated && typeof updated.isDispatched === 'boolean') {
        setInvoices((prev) =>
          prev.map((item) =>
            item.id === inv.id
              ? {
                  ...item,
                  isDispatched: updated.isDispatched,
                  dispatchedByRole: updated.dispatchedByRole,
                }
              : item
          )
        );
      }
      toast.success(
        nextChecked
          ? `Invoice #${inv.id} marked as Shipped (${user?.role || 'ADMIN'})`
          : `Invoice #${inv.id} shipping status removed`
      );
    } catch (err: any) {
      // Revert optimistic update on failure
      setInvoices((prev) =>
        prev.map((item) =>
          item.id === inv.id
            ? {
                ...item,
                isDispatched: prevDispatched,
                dispatchedByRole: prevRole,
              }
            : item
        )
      );
      toast.error(err.message || 'Failed to update dispatch status');
    } finally {
      setTogglingDispatchId(null);
    }
  };

  const invoiceDue = settlingInvoice ? Math.max(0, settlingInvoice.totalAmount - settlingInvoice.paidAmount) : 0;
  const totalStaged = stagedPayments.reduce((acc, p) => acc + p.amount, 0);
  const remainingDue = Math.max(0, Math.round((invoiceDue - totalStaged) * 100) / 100);

  const handleAddStagedPayment = () => {
    const num = parseFloat(settleAmount);
    if (isNaN(num) || num <= 0) {
      toast.error('Please enter a valid positive payment amount');
      return;
    }
    if (num > remainingDue) {
      toast.error(`Amount cannot exceed the remaining due of Rs. ${remainingDue.toLocaleString()}`);
      return;
    }

    let finalRef = settleReference.trim();
    if (settleMethod === 'CHEQUE') {
      const chq = settleReference.trim();
      const bank = settleBankName.trim();
      if (chq || bank) {
        finalRef = `Cheque #${chq || 'N/A'}${bank ? ` (${bank})` : ''}`;
      }
    }

    if (settleMethod === 'CHEQUE' && !settleChequeDate) {
      toast.error('Maturity Date is required for cheque payments.');
      return;
    }

    const newEntry: StagedPaymentItem = {
      id: `${Date.now()}_${Math.random().toString(36).substr(2, 6)}`,
      amount: num,
      method: settleMethod as any,
      paymentDate: settleDateTime || getCurrentLocalISOString(),
      reference: finalRef || undefined,
      chequeNumber: settleMethod === 'CHEQUE' ? settleReference.trim() : undefined,
      bankName: settleMethod === 'CHEQUE' ? settleBankName.trim() : undefined,
      chequeDate: settleMethod === 'CHEQUE' ? settleChequeDate || undefined : undefined,
    };

    const nextStaged = [...stagedPayments, newEntry];
    setStagedPayments(nextStaged);

    // Keep amount input empty after adding so subsequent payments require intentional entry
    setSettleAmount('');
    setSettleReference('');
    setSettleBankName('');
    setSettleChequeDate('');
    setSettleDateTime(getCurrentLocalISOString());
  };

  // Real-time functional state update ensuring zero-lag recalculation of invoice remaining due
  const handleRemoveStagedPayment = (id: string) => {
    setStagedPayments((prev) => prev.filter((p) => p.id !== id));
  };

  /**
   * Submit Customer Invoice Due Settlement (Supports single and multi-payment batch queues)
   */
  const handleSettleInvoiceSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!settlingInvoice || isSettling) return;

    let finalPayments: Array<{
      amount: number;
      method: string;
      reference?: string;
      chequeNumber?: string;
      bankName?: string;
      chequeDate?: string;
      paymentDate?: string;
    }> = [];

    const uncommittedAmt = parseFloat(settleAmount);

    if (stagedPayments.length > 0) {
      // ⭐ Enterprise Bug Fix: When payments are queued, submit ONLY the explicitly queued entries.
      // Do not append uncommitted input values to prevent phantom 3rd payments.
      finalPayments = stagedPayments.map((p) => ({
        amount: p.amount,
        method: p.method,
        reference: p.reference,
        chequeNumber: p.chequeNumber,
        bankName: p.bankName,
        chequeDate: p.chequeDate ? new Date(p.chequeDate).toISOString() : undefined,
        paymentDate: p.paymentDate ? new Date(p.paymentDate).toISOString() : new Date().toISOString(),
      }));
    } else {
      if (isNaN(uncommittedAmt) || uncommittedAmt <= 0) {
        toast.error('Please enter a valid positive payment amount');
        return;
      }
      if (uncommittedAmt > invoiceDue) {
        toast.error(`Amount cannot exceed the remaining due of Rs. ${invoiceDue.toLocaleString()}`);
        return;
      }

      let finalRef = settleReference.trim();
      if (settleMethod === 'CHEQUE') {
        if (!settleChequeDate) {
          toast.error('Maturity Date is required for cheque payments.');
          return;
        }
        const chq = settleReference.trim();
        const bank = settleBankName.trim();
        if (chq || bank) {
          finalRef = `Cheque #${chq || 'N/A'}${bank ? ` (${bank})` : ''}`;
        }
      }

      finalPayments.push({
        amount: uncommittedAmt,
        method: settleMethod,
        reference: finalRef || `Invoice #INV${settlingInvoice.id} Settlement`,
        chequeNumber: settleMethod === 'CHEQUE' ? settleReference.trim() : undefined,
        bankName: settleMethod === 'CHEQUE' ? settleBankName.trim() : undefined,
        chequeDate: (settleMethod === 'CHEQUE' && settleChequeDate) ? new Date(settleChequeDate).toISOString() : undefined,
        paymentDate: settleDateTime ? new Date(settleDateTime).toISOString() : new Date().toISOString(),
      });
    }

    const grandTotal = finalPayments.reduce((sum, p) => sum + p.amount, 0);
    if (grandTotal <= 0) {
      toast.error('No payments to settle');
      return;
    }

    setIsSettling(true);
    try {
      await post('/credit/settle-bill', {
        orderId: settlingInvoice.id,
        amount: grandTotal,
        paymentMethod: finalPayments.length === 1 ? finalPayments[0].method : 'SPLIT',
        reference: finalPayments[0].reference,
        paymentDate: finalPayments[0].paymentDate,
        payments: finalPayments,
      });

      toast.success(`Payment of Rs. ${grandTotal.toLocaleString()} settled successfully!`);
      setSettlingInvoice(null);
      setStagedPayments([]);
      setSettleAmount('');
      setSettleReference('');
      setSettleBankName('');
      setSettleChequeDate('');
      fetchInvoices(page);
    } catch (err: any) {
      toast.error(err.message || 'Payment settlement failed');
    } finally {
      setIsSettling(false);
    }
  };

  /**
   * Dispatches WhatsApp receipt:
   * Directly opens chat if customer already has a phone number;
   * Otherwise opens the prompt dialog to enter a number on the spot.
   */
  const handleInitiateWhatsApp = (inv: any) => {
    const existingPhone = inv.customerPhone || inv.customer?.phone;
    if (existingPhone) {
      const waMsg = generateCustomerInvoiceWhatsAppMessage(inv, undefined, customers);
      openWhatsAppChat(existingPhone, waMsg);
    } else {
      setWaTargetInvoice(inv);
      setWaCustomPhone('');
      setWaModalOpen(true);
    }
  };

  const handleSendCustomWhatsApp = (e: React.FormEvent) => {
    e.preventDefault();
    if (!waCustomPhone.trim()) {
      toast.error('Please enter a valid WhatsApp mobile number');
      return;
    }
    if (waTargetInvoice) {
      const waMsg = generateCustomerInvoiceWhatsAppMessage(waTargetInvoice, undefined, customers);
      openWhatsAppChat(waCustomPhone.trim(), waMsg);
      setWaModalOpen(false);
      setWaTargetInvoice(null);
      setWaCustomPhone('');
    }
  };

  // Fetch Customers & Staff/Reps for filter dropdowns
  useEffect(() => {
    get<any[]>('/customers')
      .then((data) => setCustomers(Array.isArray(data) ? data : []))
      .catch(() => {});

    get<any[]>('/users')
      .then((data) => setStaffUsers(Array.isArray(data) ? data : []))
      .catch(() => {
        get<any[]>('/sales-persons')
          .then((data) => setStaffUsers(Array.isArray(data) ? data : []))
          .catch(() => {});
      });
  }, []);

  /**
   * Memoized options for User / Sales Rep filter dropdown.
   * Super Admins and account "Ayesh" are strictly excluded from regular user/rep selection.
   */
  const userOptions = useMemo(() => [
    { value: 'all', label: 'All Users / Reps' },
    ...staffUsers
      .filter((u) => u.role !== 'SUPER_ADMIN' && !String(u.name || '').toLowerCase().includes('ayesh'))
      .map((u) => ({
        value: String(u.id),
        label: `${u.name} (${u.role || 'STAFF'})`,
      })),
  ], [staffUsers]);

  /**
   * Helper to format a JavaScript Date into YYYY-MM-DD in local time
   * without UTC conversion drift or calendar day shifting.
   */
  const formatLocalDate = (d: Date | undefined): string | undefined => {
    if (!d) return undefined;
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  };

  /**
   * Count of active non-default secondary filters for badge indicator
   */
  const activeFiltersCount = useMemo(() => {
    let count = 0;
    if (selectedCustomerId !== 'all') count++;
    if (selectedUserId !== 'all') count++;
    if (selectedMethod !== 'ALL') count++;
    if (startDate) count++;
    if (endDate) count++;
    if (sortBy !== 'newest') count++;
    return count;
  }, [selectedCustomerId, selectedUserId, selectedMethod, startDate, endDate, sortBy]);

  /**
   * Reset all secondary filters and search query back to default view
   */
  const handleClearAllFilters = () => {
    setSelectedCustomerId('all');
    setSelectedUserId('all');
    setSelectedMethod('ALL');
    setStartDate(undefined);
    setEndDate(undefined);
    setSortBy('newest');
    setSearchQuery('');
    setPage(1);
  };

  /**
   * Single Unified Invoices Fetcher with race-condition protection.
   * Dispatches intact query strings (e.g. #INV123, INV-123, digits, customer names/phones)
   * without destructive client-side stripping to let backend order.service.ts normalize regex patterns.
   */
  const fetchInvoices = async (targetPage = page) => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      params.set('page', String(targetPage));
      params.set('limit', '12');
      if (searchQuery.trim()) params.set('search', searchQuery.trim());
      if (selectedCustomerId !== 'all') params.set('customerId', selectedCustomerId);
      if (selectedUserId !== 'all') params.set('userId', selectedUserId);
      if (selectedMethod !== 'ALL') params.set('paymentMethod', selectedMethod);
      if (sortBy) params.set('sortBy', sortBy);

      const sDateStr = formatLocalDate(startDate);
      const eDateStr = formatLocalDate(endDate);
      if (sDateStr) params.set('startDate', sDateStr);
      if (eDateStr) params.set('endDate', eDateStr);

      const res = await get<any>(`/orders/invoices?${params.toString()}`);
      let list = res.data || [];
      if (sortBy === 'highest_due') {
        list = [...list].sort((a, b) => {
          const dueA = Math.max(0, (Number(a.totalAmount) || 0) - (Number(a.paidAmount) || 0));
          const dueB = Math.max(0, (Number(b.totalAmount) || 0) - (Number(b.paidAmount) || 0));
          return dueB - dueA;
        });
      } else if (sortBy === 'most_overdue') {
        list = [...list]
          .filter((a) => Math.max(0, (Number(a.totalAmount) || 0) - (Number(a.paidAmount) || 0)) > 0)
          .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
      } else if (sortBy === 'least_overdue') {
        list = [...list]
          .filter((a) => Math.max(0, (Number(a.totalAmount) || 0) - (Number(a.paidAmount) || 0)) > 0)
          .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      }
      setInvoices(list);
      setTotalPages(res.pagination?.totalPages || 1);
      setTotalCount(res.pagination?.total || 0);
      if (res.summary) {
        setServerSummary(res.summary);
      }
    } catch (err: any) {
      toast.error(err.message || 'Failed to load invoices');
    } finally {
      setLoading(false);
    }
  };

  // Flag to differentiate initial load vs typing in search
  const isFirstRender = useRef(true);

  /**
   * Single Consolidated Effect:
   * Handles Initial Load, Pagination, Customer Filter, Payment Method, Date Range & Debounced Search seamlessly.
   */
  useEffect(() => {
    // If it's the very first time the page opens, fetch immediately (0ms delay)
    if (isFirstRender.current) {
      isFirstRender.current = false;
      fetchInvoices(page);
      return;
    }

    // For any subsequent changes (typing in search, picking a customer, clicking a payment pill, changing dates)
    const delay = searchQuery ? 350 : 0; // Instant for dropdowns/pickers, 350ms debounce for typing
    const timer = setTimeout(() => {
      fetchInvoices(page);
    }, delay);

    return () => clearTimeout(timer);
  }, [page, selectedCustomerId, selectedUserId, selectedMethod, startDate, endDate, sortBy, searchQuery]);

  /**
   * Real-Time SSE Synchronization with In-Place State Mutation
   * Refactored from full-table re-fetching to in-place React state updates.
   *
   * Architectural Advantages:
   * 1. Preserves User Scroll & Pagination: Prepending the newly generated invoice directly
   *    to the state array prevents pagination resets and retains active scroll position.
   * 2. Zero-Flicker UX: Avoids full-page reloading skeletons or table row blinks during active cashier usage.
   * 3. Idempotent Deduplication: Verifies whether the invoice record ID already exists before prepending,
   *    preventing duplicate rows if an invoice was created optimistically or broadcast repeatedly.
   */
  useSSE({
    events: {
      invoice_created: (newInvoice: any) => {
        if (!newInvoice || !newInvoice.id) return;
        // Scoping guard for Sales Representatives (REP): Only append invoices authored by this representative
        if (isRep && newInvoice.userId && Number(newInvoice.userId) !== Number(user?.id)) {
          return;
        }
        setInvoices((prev) => {
          const exists = prev.some((inv) => inv.id === newInvoice.id);
          if (exists) {
            return prev.map((inv) => (inv.id === newInvoice.id ? { ...inv, ...newInvoice } : inv));
          }
          return [newInvoice, ...prev];
        });
        setTotalCount((prev) => prev + 1);
      },
      invoice_updated: (updatedInvoice: any) => {
        if (!updatedInvoice || !updatedInvoice.id) return;
        // Scoping guard for Sales Representatives (REP): Only update invoices authored by this representative
        if (isRep && updatedInvoice.userId && Number(updatedInvoice.userId) !== Number(user?.id)) {
          return;
        }
        setInvoices((prev) =>
          prev.map((inv) => (inv.id === updatedInvoice.id ? { ...inv, ...updatedInvoice } : inv))
        );
      },
      invoice_deleted: (deletedPayload: any) => {
        const idToDelete = deletedPayload?.id || deletedPayload?.invoiceId;
        if (!idToDelete) return;
        setInvoices((prev) => prev.filter((inv) => inv.id !== idToDelete));
        setTotalCount((prev) => Math.max(0, prev - 1));
      },
    },
  });

  // Comprehensive Invoice Metrics: Prefers true server-aggregated totals across the entire filtered period
  const totalInvoicesGenerated = serverSummary?.totalInvoices ?? totalCount;
  const totalInvoiceRevenue = serverSummary?.totalRevenue ?? invoices.reduce((sum, i) => sum + (Number(i.totalAmount) || 0), 0);
  const totalCustomerDebt = serverSummary?.totalDue ?? invoices.reduce((sum, i) => sum + Math.max(0, (Number(i.totalAmount) || 0) - (Number(i.paidAmount) || 0)), 0);

  // Handle Invoice Deletion with optimistic/dynamic UI removal and robust error feedback
  const confirmDelete = async () => {
    if (!deleteId) return;
    setDeleting(true);
    try {
      await del(`/orders/invoices/${deleteId}`);
      toast.success("Invoice deleted successfully");
      // Dynamically remove the deleted card/row from the UI state
      setInvoices((prev) => prev.filter((item) => item.id !== deleteId));
      setTotalCount((prev) => Math.max(0, prev - 1));
      setDeleteId(null);
    } catch (err: any) {
      const errMsg =
        err.response?.data?.error ||
        err.response?.data?.message ||
        err.message ||
        'Failed to delete invoice';
      toast.error(errMsg);
    } finally {
      setDeleting(false);
    }
  };

  // Handle backend PDF streaming download with cross-storage auth token fallback
  const handleDownloadPdf = async (invoiceId: number) => {
    try {
      toast.info(`Generating Invoice #INV${invoiceId} PDF...`);
      const apiHost = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';
      const token = localStorage.getItem('token') || localStorage.getItem('auth_token') || sessionStorage.getItem('token');

      const response = await fetch(`${apiHost}/orders/invoices/${invoiceId}/pdf`, {
        method: 'GET',
        credentials: 'include', // Ensures HTTP-only auth cookies are passed automatically
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });

      if (!response.ok) {
        const errJson = await response.json().catch(() => null);
        throw new Error(errJson?.message || `HTTP error ${response.status}`);
      }

      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Invoice-INV${invoiceId}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
      toast.success(`Invoice #INV${invoiceId} PDF downloaded!`);
    } catch (err: any) {
      toast.error(err.message || 'Failed to download PDF');
    }
  };

  return (
    <div className="flex flex-col gap-2.5 sm:gap-4 p-0 min-h-[calc(100vh-5rem)] w-full">
      {/* Top Header & Refresh */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-zinc-900/60 p-3 sm:p-4 rounded-2xl border border-slate-200 dark:border-zinc-800">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <FileText className="size-5 text-emerald-600" /> Invoices & Sales Ledger
          </h2>
          <p className="text-xs text-slate-500">Track, print, edit and manage customer orders and credit balances.</p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => fetchInvoices()}
            disabled={loading}
            className="h-9 gap-1.5 text-xs font-semibold"
          >
            <RefreshCw className={`size-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </Button>
          <Button
            variant="outline"
            onClick={() => navigate('/system/quick-invoice?mode=return')}
            className="h-9 gap-1.5 text-xs font-bold border-rose-300 dark:border-rose-900/60 bg-rose-50/70 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-900/60"
          >
            <RotateCcw className="size-3.5 text-rose-600 dark:text-rose-400" /> Return Bill
          </Button>
          <Button
            onClick={() => navigate('/system/quick-invoice')}
            className="h-9 gap-1.5 text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white"
          >
            + New Sale
          </Button>
        </div>
      </div>

      {/* ── Summary KPI Cards Grid (Dense, Zero-Overflow Responsive 3 Columns on Tablet ~534px) ── */}
      <div className="grid grid-cols-1 xs:grid-cols-3 gap-2 sm:gap-4 w-full">
        {/* Card 1: Total Invoices */}
        <div className="overflow-hidden rounded-2xl border p-2.5 sm:p-4 bg-white dark:bg-zinc-900/60 border-slate-200 dark:border-zinc-800 shadow-xs flex justify-between items-center gap-2">
          <div className="min-w-0 flex-1 overflow-hidden">
            <span className="text-[11px] sm:text-xs font-semibold text-slate-500 dark:text-zinc-400 truncate block">
              Total Invoices
            </span>
            <h3 className="text-lg xs:text-xl sm:text-2xl font-bold text-slate-900 dark:text-white mt-0.5 sm:mt-1 truncate leading-tight">
              {totalInvoicesGenerated}
            </h3>
          </div>
          <div className="p-1.5 sm:p-3 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 rounded-lg sm:rounded-xl shrink-0 self-center">
            <FileText className="size-4 sm:size-5" />
          </div>
        </div>

        {/* Card 2: Total Revenue Generated */}
        <div className="overflow-hidden rounded-2xl border p-2.5 sm:p-4 bg-white dark:bg-zinc-900/60 border-slate-200 dark:border-zinc-800 shadow-xs flex justify-between items-center gap-2">
          <div className="min-w-0 flex-1 overflow-hidden">
            <span className="text-[11px] sm:text-xs font-semibold text-slate-500 dark:text-zinc-400 truncate block">
              Total Revenue Generated
            </span>
            <h3 className="text-base xs:text-lg sm:text-2xl font-bold text-emerald-600 mt-0.5 sm:mt-1 font-mono truncate leading-tight">
              Rs. {totalInvoiceRevenue.toLocaleString()}
            </h3>
          </div>
          <div className="p-1.5 sm:p-3 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 rounded-lg sm:rounded-xl shrink-0 self-center">
            <Banknote className="size-4 sm:size-5" />
          </div>
        </div>

        {/* Card 3: Outstanding Customer Debt */}
        <div className="overflow-hidden rounded-2xl border p-2.5 sm:p-4 bg-white dark:bg-zinc-900/60 border-slate-200 dark:border-zinc-800 shadow-xs flex justify-between items-center gap-2">
          <div className="min-w-0 flex-1 overflow-hidden">
            <span className="text-[11px] sm:text-xs font-semibold text-slate-500 dark:text-zinc-400 truncate block">
              Outstanding Due
            </span>
            <h3 className={`text-base xs:text-lg sm:text-2xl font-bold mt-0.5 sm:mt-1 font-mono truncate leading-tight ${totalCustomerDebt > 0 ? 'text-rose-600' : 'text-slate-900 dark:text-white'}`}>
              Rs. {totalCustomerDebt.toLocaleString()}
            </h3>
          </div>
          <div className={`p-1.5 sm:p-3 rounded-lg sm:rounded-xl shrink-0 self-center ${totalCustomerDebt > 0 ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-600' : 'bg-slate-100 dark:bg-zinc-800 text-slate-500'}`}>
            <CreditCard className="size-4 sm:size-5" />
          </div>
        </div>
      </div>

      {/* ── Mobile View (< 1024px): Clean Search Bar + Collapsible Filters Drawer Button ── */}
      <div className="block lg:hidden bg-white dark:bg-zinc-900/60 p-3 rounded-2xl border border-slate-200 dark:border-zinc-800 space-y-2.5">
        <div className="flex items-center gap-2">
          {/* Primary Search Bar */}
          <div className="relative flex-1">
            <Search className="absolute left-3 top-2.5 size-4 text-slate-400" />
            <Input
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                if (page !== 1) setPage(1);
              }}
              placeholder="Search invoice #, customer, phone..."
              className="pl-9 h-9 text-xs"
            />
          </div>

          {/* Sleek Filters Toggle Button with Active Badge */}
          <button
            type="button"
            onClick={() => setMobileFiltersOpen((prev) => !prev)}
            className={`h-9 px-3 rounded-xl border flex items-center gap-1.5 text-xs font-semibold cursor-pointer transition-all shrink-0 select-none ${
              mobileFiltersOpen || activeFiltersCount > 0
                ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300'
                : 'bg-slate-50 dark:bg-zinc-800/60 border-slate-200 dark:border-zinc-700 text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800'
            }`}
          >
            <SlidersHorizontal className="size-3.5" />
            <span>Filters</span>
            {activeFiltersCount > 0 && (
              <span className="size-4 rounded-full bg-emerald-600 text-white text-[10px] font-bold flex items-center justify-center ml-0.5">
                {activeFiltersCount}
              </span>
            )}
          </button>
        </div>

        {/* Collapsible Expansion Tray */}
        {mobileFiltersOpen && (
          <div className="pt-2.5 border-t border-slate-100 dark:border-zinc-800/80 space-y-2.5 animate-in fade-in-0 slide-in-from-top-2 duration-150">
            {/* Responsive 2-column grid inside collapsible filter tray on ~534px tablet viewports */}
            <div className="grid grid-cols-1 xs:grid-cols-2 gap-2 sm:gap-2.5 w-full">
              {/* 1. Customer Filter  */}
              <div className="min-w-0">
                <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1">
                  Customer Account
                </label>
                <SearchableSelect
                  value={selectedCustomerId}
                  onValueChange={(val) => {
                    setSelectedCustomerId(val);
                    if (page !== 1) setPage(1);
                  }}
                  options={[
                    { value: 'all', label: 'All Customers' },
                    ...customers.map((c) => ({
                      value: String(c.id),
                      label: `${c.name} (${c.phone})`,
                    })),
                  ]}
                  placeholder="All Customers"
                  searchPlaceholder="Search customer..."
                  dark={dark}
                  className="h-9 text-xs"
                />
              </div>

              {/* 1b. User / Sales Rep Filter */}
              <div className="min-w-0">
                <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1">
                  User / Sales Rep
                </label>
                <SearchableSelect
                  value={selectedUserId}
                  onValueChange={(val) => {
                    setSelectedUserId(val);
                    if (page !== 1) setPage(1);
                  }}
                  options={userOptions}
                  placeholder="All Users / Reps"
                  searchPlaceholder="Search rep / user..."
                  dark={dark}
                  className="h-9 text-xs"
                />
              </div>

              {/* 2. Unified Highlighted Date Range Picker */}
              <div className="min-w-0">
                <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1">
                  Invoice Date Range
                </label>
                <DateRangePicker
                  date={{ from: startDate, to: endDate }}
                  onDateChange={(range) => {
                    setStartDate(range?.from);
                    setEndDate(range?.to);
                    if (page !== 1) setPage(1);
                  }}
                  placeholder="Pick date range..."
                  className="h-9 text-xs w-full"
                />
              </div>

              {/* 3. Payment Method */}
              <div className="min-w-0">
                <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1">
                  Payment Method
                </label>
                <SearchableSelect
                  value={selectedMethod}
                  onValueChange={(val) => {
                    setSelectedMethod(val);
                    if (page !== 1) setPage(1);
                  }}
                  options={PAYMENT_METHOD_OPTIONS}
                  placeholder="All Methods"
                  searchPlaceholder="Search method..."
                  dark={dark}
                  className="h-9 text-xs"
                />
              </div>

              {/* 4. Sort Order */}
              <div className="min-w-0">
                <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1">
                  Sort Order
                </label>
                <SearchableSelect
                  value={sortBy}
                  onValueChange={(val) => {
                    setSortBy(val);
                    if (page !== 1) setPage(1);
                  }}
                  options={SORT_OPTIONS}
                  placeholder="Sort Invoices..."
                  searchPlaceholder="Search sort order..."
                  dark={dark}
                  className="h-9 text-xs"
                />
              </div>
            </div>

            {/* Clear All Filters Shortcut */}
            {(activeFiltersCount > 0 || searchQuery) && (
              <div className="flex items-center justify-between pt-1">
                <span className="text-xs text-slate-500">
                  {activeFiltersCount} active {activeFiltersCount === 1 ? 'filter' : 'filters'}
                </span>
                <button
                  type="button"
                  onClick={handleClearAllFilters}
                  className="text-xs font-semibold text-rose-500 hover:text-rose-600 dark:text-rose-400 hover:underline flex items-center gap-1 cursor-pointer transition-colors"
                >
                  <X className="size-3.5" /> Clear All Filters
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* ── Desktop View (≥ 1024px): Inline Executive Filter Matrix with Primary Search Bar ── */}
      {/* flex-wrap + min-w-0 keeps all 6 filter controls inside the card across 1024px–1440px viewports */}
      <div className="hidden lg:flex flex-wrap items-center gap-2 bg-white dark:bg-zinc-900/60 p-3.5 rounded-2xl border border-slate-200 dark:border-zinc-800 min-w-0">
        {/* Search Bar */}
        <div className="relative flex-1 min-w-[180px]">
          <Search className="absolute left-3 top-2.5 size-4 text-slate-400" />
          <Input
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              if (page !== 1) setPage(1);
            }}
            placeholder="Search invoice #, customer, phone..."
            className="pl-9 h-9 text-xs w-full"
          />
        </div>

        {/* Customer Select */}
        <div className="w-40 xl:w-44 shrink-0 min-w-0">
          <SearchableSelect
            value={selectedCustomerId}
            onValueChange={(val) => {
              setSelectedCustomerId(val);
              if (page !== 1) setPage(1);
            }}
            options={[
              { value: 'all', label: 'All Customers' },
              ...customers.map((c) => ({
                value: String(c.id),
                label: `${c.name} (${c.phone})`,
              })),
            ]}
            placeholder="All Customers..."
            searchPlaceholder="Search customer..."
            dark={dark}
          />
        </div>

        {/* User / Rep Selector */}
        <div className="w-36 xl:w-40 shrink-0 min-w-0">
          <SearchableSelect
            value={selectedUserId}
            onValueChange={(val) => {
              setSelectedUserId(val);
              if (page !== 1) setPage(1);
            }}
            options={userOptions}
            placeholder="All Users / Reps"
            searchPlaceholder="Search rep / user..."
            dark={dark}
          />
        </div>

        {/* Payment Method Selector */}
        <div className="w-36 xl:w-40 shrink-0 min-w-0">
          <SearchableSelect
            value={selectedMethod}
            onValueChange={(val) => {
              setSelectedMethod(val);
              if (page !== 1) setPage(1);
            }}
            options={PAYMENT_METHOD_OPTIONS}
            placeholder="Payment Method"
            searchPlaceholder="Search method..."
            dark={dark}
          />
        </div>

        {/* Unified Date Range Picker */}
        <div className="w-44 xl:w-48 shrink-0">
          <DateRangePicker
            date={{ from: startDate, to: endDate }}
            onDateChange={(range) => {
              setStartDate(range?.from);
              setEndDate(range?.to);
              if (page !== 1) setPage(1);
            }}
            placeholder="Select Date Range..."
            className="h-9 text-xs w-full"
          />
        </div>

        {/* Sort Selector & Clear All Shortcut */}
        <div className="w-36 xl:w-40 shrink-0 flex items-center gap-1.5 min-w-0">
          <div className="flex-1 min-w-0">
            <SearchableSelect
              value={sortBy}
              onValueChange={(val) => {
                setSortBy(val);
                if (page !== 1) setPage(1);
              }}
              options={SORT_OPTIONS}
              placeholder="Sort..."
              searchPlaceholder="Sort by..."
              dark={dark}
            />
          </div>
          {(activeFiltersCount > 0 || searchQuery) && (
            <button
              type="button"
              onClick={handleClearAllFilters}
              className="size-9 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800 text-slate-500 hover:text-rose-500 dark:hover:text-rose-400 hover:border-rose-300 dark:hover:border-rose-800 flex items-center justify-center transition-colors shrink-0 cursor-pointer"
              title="Clear All Filters"
            >
              <X className="size-4" />
            </button>
          )}
        </div>
      </div>

      {/* Invoices Table & Mobile/Tablet Adaptive Touch Card View */}
      <div className="flex-1 bg-white dark:bg-zinc-900/60 rounded-2xl border border-slate-200 dark:border-zinc-800 overflow-hidden flex flex-col">
        {/* ── Mobile & Tablet (< 1024px) Responsive Touch-Friendly Card View: Fluid 2-column grid on tablets ── */}
        <div className="block lg:hidden flex-1 overflow-y-auto p-2 sm:p-4">
          {loading ? (
            <div className="py-12 text-center text-slate-400">
              <Loader2 className="size-6 animate-spin mx-auto mb-2 text-emerald-500" />
              <span>Loading invoices...</span>
            </div>
          ) : invoices.length === 0 ? (
            <div className="py-12 text-center text-slate-400">
              <FileText className="size-8 opacity-30 mx-auto mb-2" />
              <span>No invoices found matching current criteria.</span>
            </div>
          ) : (
            <div className="grid grid-cols-1 xs:grid-cols-2 gap-2.5 sm:gap-3">
              {invoices.map((inv) => {
              const creditDue = Math.max(0, inv.totalAmount - inv.paidAmount);
              const isUnderpaid = creditDue > 0;
              const ageInfo = getInvoiceAgeInfo(inv.createdAt);
              const subtotalAmt = Number(inv.subtotal ?? (inv.totalAmount + (inv.discount || 0)));
              const discountAmt = Number(inv.discount || 0);
              const customerBal = inv.customer?.outstandingBalance !== undefined
                ? Number(inv.customer.outstandingBalance)
                : creditDue;
              const canDelete = canDeleteInvoice(inv);

              /**
               * Dynamic Action Deduplication Logic:
               * Coordinates direct card action shortcuts (<1024px) with the 3-dots dropdown menu.
               * - Direct Card Bar: Displays WhatsApp Share & PDF Download, plus ONE primary operational action:
               *     * When creditDue > 0: "Payment / Settle Due" (Wallet button).
               *     * When creditDue === 0: "Edit Invoice" (Pencil button).
               * - 3-Dots Dropdown Menu:
               *     * Any action directly visible on the card is automatically excluded to prevent redundancy.
               *     * If debt exists (creditDue > 0), "Payment / Settle Due" is on the card bar, so it is hidden
               *       from the dropdown, while "Edit Invoice" is moved into the dropdown as a secondary option.
               *     * If debt is settled (creditDue === 0), "Edit Invoice" is on the card bar, so it is hidden
               *       from the dropdown.
               *     * Non-redundant secondary actions (View Summary & Cheques, Print Preview, Process Return,
               *       and Delete Invoice) remain permanently in the dropdown.
               */
              const isDirectSettleVisible = creditDue > 0;
              const isDirectEditVisible = creditDue === 0;

              return (
                <div
                  key={inv.id}
                  className="invoice-card rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/90 p-2.5 sm:p-3 shadow-sm space-y-1.5 hover:border-slate-300 dark:hover:border-zinc-700 transition-colors w-full"
                >
                  {/* Compact Top Metadata Row: Aligned tightly into a single-line inline flex container */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {/* #INV Badge */}
                    <span
                      onClick={() => navigate(`/system/quick-invoice?editInvoiceId=${inv.id}`)}
                      className="font-mono font-bold text-xs px-2 py-0.5 rounded bg-slate-100 dark:bg-zinc-800 text-slate-900 dark:text-white cursor-pointer hover:underline hover:text-emerald-600 dark:hover:text-emerald-400 select-none"
                      title="Click to edit invoice in POS"
                    >
                      #INV{inv.id}
                    </span>

                    {/* WS / RET Badge */}
                    {inv.source === 'POS_WHOLESALE' ? (
                      <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300">
                        WS
                      </span>
                    ) : (
                      <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700 dark:bg-zinc-800 dark:text-zinc-300">
                        RET
                      </span>
                    )}

                    {/* REP / Creator Role Badge */}
                    {inv.user?.role && (
                      <span className="px-1.5 py-0.5 rounded text-[9px] font-bold tracking-wider uppercase bg-slate-100 text-slate-600 dark:bg-zinc-800 dark:text-zinc-300 border border-slate-200 dark:border-zinc-700">
                        {inv.user.role}
                      </span>
                    )}

                    {/* Returns Pill */}
                    {inv.returns && inv.returns.length > 0 && (
                      <span
                        onClick={() => navigate(`/system/quick-invoice?editInvoiceId=${inv.id}&returnAction=true`)}
                        className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 flex items-center gap-1 cursor-pointer"
                        title="Click to process return / exchange items"
                      >
                        <RotateCcw className="size-2.5" />
                        Returns ({inv.returns.length})
                      </span>
                    )}

                    {/* Shipped / Dispatch Checkbox Tracker */}
                    <label
                      onClick={(e) => e.stopPropagation()}
                      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] sm:text-[11px] font-medium border cursor-pointer select-none transition-colors ${
                        inv.isDispatched
                          ? getRoleBadgeStyle(inv.dispatchedByRole)
                          : 'bg-slate-50 text-slate-500 border-slate-200 dark:bg-zinc-800/60 dark:text-zinc-400 dark:border-zinc-700 hover:bg-slate-100 dark:hover:bg-zinc-800'
                      }`}
                      title="Shipped / Dispatch Tracking"
                    >
                      <Checkbox
                        checked={!!inv.isDispatched}
                        disabled={togglingDispatchId === inv.id}
                        onCheckedChange={(checked) => handleToggleDispatch(inv, Boolean(checked))}
                        className="size-3 sm:size-3.5 data-[state=checked]:bg-zinc-900 data-[state=checked]:border-zinc-900 data-[state=checked]:text-white dark:data-[state=checked]:bg-white dark:data-[state=checked]:border-white dark:data-[state=checked]:text-zinc-900"
                      />
                      <span className="font-semibold">
                        {inv.isDispatched ? `Shipped (${inv.dispatchedByRole || 'ADMIN'})` : 'Shipped'}
                      </span>
                    </label>

                    {/* Payment Method Badge */}
                    <Badge
                      variant="outline"
                      className={`text-[9px] sm:text-[10px] px-1.5 py-0.5 font-bold uppercase ${
                        inv.paymentMethod === 'CHEQUE' || getInvoiceChequeList(inv).length > 0
                          ? 'border-amber-500 text-amber-600 bg-amber-500/10'
                          : inv.paymentMethod === 'CREDIT' || isUnderpaid
                          ? 'border-rose-500 text-rose-600 bg-rose-500/10'
                          : 'border-emerald-500 text-emerald-600 bg-emerald-500/10'
                      }`}
                    >
                      {getInvoiceChequeList(inv).length > 1
                        ? 'SPLIT'
                        : (getInvoiceChequeList(inv).length === 1 && inv.paymentMethod !== 'SPLIT'
                        ? 'CHEQUE'
                        : inv.paymentMethod)}
                    </Badge>

                    {/* Creation Date (aligned right in flex row) */}
                    <span className="text-[10.5px] text-slate-400 font-mono ml-auto">
                      {new Date(inv.createdAt).toISOString().split('T')[0]}
                    </span>
                  </div>

                  {/* Customer Info: Name, bold contact number, and accumulated credit balance */}
                  <div className="flex items-center justify-between gap-1.5 pt-1 border-t border-slate-100 dark:border-zinc-800/60">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <h4
                          onClick={() => navigate(`/system/quick-invoice?editInvoiceId=${inv.id}`)}
                          className="font-bold text-xs sm:text-sm text-slate-900 dark:text-white truncate cursor-pointer hover:underline hover:text-emerald-600 dark:hover:text-emerald-400"
                          title="Click to edit invoice in POS"
                        >
                          {inv.customerName}
                        </h4>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setPreviewCustomer(inv.customer || { id: (inv as any).customerId, name: inv.customerName, phone: inv.customerPhone });
                            setPreviewModalOpen(true);
                          }}
                          className="p-1 rounded-md text-slate-400 hover:text-emerald-500 hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors shrink-0 cursor-pointer"
                          title="Quick Customer Profile Preview"
                          aria-label={`Preview customer profile for ${inv.customerName}`}
                        >
                          <User size={13} />
                        </button>
                      </div>
                      <div className="flex items-center gap-2 mt-0.5">
                        <span className="text-[11px] font-bold text-slate-700 dark:text-zinc-300 font-mono">
                          {inv.customerPhone || inv.customer?.phone || 'No Contact'}
                        </span>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <span className="text-[9.5px] text-slate-400 uppercase tracking-wider block">Credit Balance</span>
                      <span className={`text-[11px] font-mono font-bold ${customerBal > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
                        {customerBal > 0 ? `Rs. ${customerBal.toLocaleString()}` : 'Rs. 0.00'}
                      </span>
                    </div>
                  </div>

                  {/* Financials: Subtotal, Discount, Net Amount, Paid, and Credit Due in high-contrast legible font */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 bg-slate-50/90 dark:bg-zinc-950/60 p-2 rounded-lg text-xs border border-slate-100 dark:border-zinc-800/60">
                    <div>
                      <span className="text-[9.5px] text-slate-400 block uppercase">Subtotal</span>
                      <span className="font-mono font-semibold text-slate-800 dark:text-zinc-200">
                        Rs. {subtotalAmt.toLocaleString()}
                      </span>
                    </div>
                    <div>
                      <span className="text-[9.5px] text-slate-400 block uppercase">Discount</span>
                      <span className="font-mono font-semibold text-slate-800 dark:text-zinc-200">
                        Rs. {discountAmt.toLocaleString()}
                      </span>
                    </div>
                    <div>
                      <span className="text-[9.5px] text-slate-400 block uppercase">Net Total / Paid</span>
                      <span className="font-mono font-bold text-slate-900 dark:text-white block">
                        Rs. {Number(inv.totalAmount).toLocaleString()}
                      </span>
                      <span className="font-mono text-[10.5px] text-emerald-600 font-semibold block">
                        Paid: Rs. {Number(inv.paidAmount).toLocaleString()}
                      </span>
                    </div>
                    <div>
                      <span className="text-[9.5px] text-slate-400 block uppercase">Credit Due</span>
                      {creditDue > 0 ? (
                        <div className="flex flex-wrap items-center gap-1 mt-0.5">
                          <span className="font-mono font-bold text-rose-600 dark:text-rose-400">
                            - Rs. {creditDue.toLocaleString()}
                          </span>
                          <span
                            className={`inline-flex items-center px-1 py-0.2 rounded text-[9.5px] font-semibold tracking-tight ${ageInfo.badgeClassName}`}
                            title={`Issued ${ageInfo.days} days ago (${new Date(inv.createdAt).toISOString().split('T')[0]})`}
                          >
                            {ageInfo.label}
                          </span>
                        </div>
                      ) : (
                        <span className="font-mono font-bold text-slate-400 block">Rs. 0.00</span>
                      )}
                    </div>
                  </div>

                  {/* Compact Action Bar: Maximizes screen real estate with tightened pt-1.5 spacing and sleek buttons */}
                  <div className="flex items-center justify-end gap-1.5 pt-1.5 border-t border-slate-100 dark:border-zinc-800/60">
                    {/* Priority 1A: WhatsApp Share Action (Always direct) */}
                    <TooltipSimple content="Send WhatsApp Invoice Message" side="top">
                      <button
                        type="button"
                        onClick={() => handleInitiateWhatsApp(inv)}
                        className="size-8 sm:size-8.5 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-400 flex items-center justify-center transition-all cursor-pointer select-none active:scale-95 shadow-2xs shrink-0"
                        title="Send WhatsApp Invoice Message"
                        aria-label="Send WhatsApp Invoice Message"
                      >
                        <MessageCircle className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                      </button>
                    </TooltipSimple>

                    {/* Priority 1B: Official PDF Download Action (Always direct) */}
                    <TooltipSimple content="Download Official Invoice PDF" side="top">
                      <button
                        type="button"
                        onClick={() => handleDownloadPdf(inv.id)}
                        className="size-8 sm:size-8.5 rounded-lg bg-blue-500/10 hover:bg-blue-500/20 text-blue-700 dark:text-blue-400 flex items-center justify-center transition-all cursor-pointer select-none active:scale-95 shadow-2xs shrink-0"
                        title="Download Official Invoice PDF"
                        aria-label="Download Official Invoice PDF"
                      >
                        <Download className="size-4 shrink-0 text-blue-600 dark:text-blue-400" />
                      </button>
                    </TooltipSimple>

                    {/* Priority 2: Primary Operational Action Slot
                        - When creditDue > 0: Direct "Payment / Settle Due" (Wallet) button
                        - When creditDue === 0: Direct "Edit Invoice" (Pencil) button */}
                    {isDirectSettleVisible ? (
                      <TooltipSimple content={`Pay Due Balance (Rs. ${creditDue.toLocaleString()})`} side="top">
                        <button
                          type="button"
                          onClick={() => openSettleInvoiceModal(inv)}
                          className="size-8 sm:size-8.5 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 text-amber-700 dark:text-amber-400 flex items-center justify-center transition-all cursor-pointer select-none active:scale-95 shadow-2xs shrink-0"
                          title={`Pay Due Balance (Rs. ${creditDue.toLocaleString()})`}
                          aria-label={`Pay Due Balance for Invoice INV${inv.id}`}
                        >
                          <Wallet className="size-4 shrink-0 text-amber-600 dark:text-amber-400" />
                        </button>
                      </TooltipSimple>
                    ) : (
                      <TooltipSimple content="Edit Invoice in POS" side="top">
                        <button
                          type="button"
                          onClick={() => navigate(`/system/quick-invoice?editInvoiceId=${inv.id}`)}
                          className="size-8 sm:size-8.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-slate-700 dark:text-zinc-200 flex items-center justify-center transition-all cursor-pointer select-none active:scale-95 shadow-2xs shrink-0"
                          title="Edit Invoice in POS"
                          aria-label={`Edit Invoice INV${inv.id}`}
                        >
                          <Pencil className="size-4 shrink-0 text-slate-600 dark:text-zinc-300" />
                        </button>
                      </TooltipSimple>
                    )}

                    {/* Priority 3: Consolidated 3-Dots DropdownMenu (Seamlessly anchored to right edge) */}
                    <DropdownMenu modal={false}>
                      <DropdownMenuTrigger asChild>
                        <button
                          type="button"
                          className="size-8 sm:size-8.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-slate-600 dark:text-zinc-300 flex items-center justify-center transition-all cursor-pointer select-none active:scale-95 shadow-2xs shrink-0"
                          title="More Invoice Actions"
                          aria-label="More Invoice Actions"
                        >
                          <MoreVertical className="size-4" />
                        </button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" sideOffset={6} className="w-56 text-xs font-medium z-50">
                        {/* 1. View Summary & Cheques (Always non-redundant secondary action) */}
                        <DropdownMenuItem
                          onClick={() => setSummaryModalInvoice(inv)}
                          className="gap-2.5 cursor-pointer py-2 text-blue-600 focus:text-blue-700 font-semibold"
                        >
                          <ReceiptText className="size-4 text-blue-600" />
                          <span>View Summary &amp; Cheques</span>
                        </DropdownMenuItem>

                        {/* 2. View A4 Print Preview (Always non-redundant secondary action) */}
                        <DropdownMenuItem
                          onClick={() => {
                            setPrintInvoice(inv);
                            setPrintModalOpen(true);
                          }}
                          className="gap-2.5 cursor-pointer py-2"
                        >
                          <Printer className="size-4 text-slate-500" />
                          <span>Print Preview</span>
                        </DropdownMenuItem>

                        {/* 3. Edit Invoice in POS:
                            Deduplicated: Hidden when already rendered directly on the card bar (when creditDue === 0).
                            Displayed here when creditDue > 0 so the invoice can still be edited in POS. */}
                        {!isDirectEditVisible && (
                          <DropdownMenuItem
                            onClick={() => navigate(`/system/quick-invoice?editInvoiceId=${inv.id}`)}
                            className="gap-2.5 cursor-pointer py-2 text-slate-700 dark:text-zinc-200 font-medium"
                          >
                            <Pencil className="size-4 text-slate-600" />
                            <span>Edit Invoice</span>
                          </DropdownMenuItem>
                        )}

                        {/* 4. Payment / Settle Due Balance:
                            Deduplicated: Hidden when already rendered as a direct button on the card action bar. */}
                        {!isDirectSettleVisible && creditDue > 0 && (
                          <DropdownMenuItem
                            onClick={() => openSettleInvoiceModal(inv)}
                            className="gap-2.5 cursor-pointer py-2 text-amber-600 focus:text-amber-700 font-semibold"
                          >
                            <Wallet className="size-4 text-amber-600" />
                            <span>Payment / Settle Due (Rs. {creditDue.toLocaleString()})</span>
                          </DropdownMenuItem>
                        )}

                        {/* 5. Process Return & Exchange (Direct Edit Invoice Return Flow) */}
                        <DropdownMenuItem
                          onClick={() => navigate(`/system/quick-invoice?editInvoiceId=${inv.id}&returnAction=true`)}
                          className="gap-2.5 cursor-pointer py-2 text-rose-600 focus:text-rose-700 dark:text-rose-400 font-semibold"
                        >
                          <RotateCcw className="size-4 text-rose-600 dark:text-rose-400" />
                          <span>Return / Exchange Items</span>
                        </DropdownMenuItem>

                        {/* 6. Delete Invoice (Permission-restricted destructive action) */}
                        {canDelete && (
                          <>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                              onClick={() => setDeleteId(inv.id)}
                              className="gap-2.5 cursor-pointer py-2 text-rose-600 focus:text-rose-700 focus:bg-rose-50 dark:focus:bg-rose-950/30 font-semibold"
                            >
                              <Trash2 className="size-4 text-rose-600" />
                              <span>Delete Invoice</span>
                            </DropdownMenuItem>
                          </>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </div>
              );
            })}
            </div>
          )}
        </div>

        {/* ── Desktop (lg:) Standard Full Data Table Layout ── */}
        <div className="hidden lg:block overflow-x-auto flex-1">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-100 dark:border-zinc-800 bg-slate-50/50 dark:bg-zinc-950/40 text-slate-500 font-semibold uppercase text-[10px] tracking-wider">
                <th className="py-3 px-4">Invoice #</th>
                <th className="py-3 px-4">Date</th>
                <th className="py-3 px-4">Customer</th>
                <th className="py-3 px-3 text-center">ROLE</th>
                <th className="py-3 px-3 text-center">Shipped</th>
                <th className="py-3 px-4 text-center">Method</th>
                <th className="py-3 px-4 text-right">Total Amount</th>
                <th className="py-3 px-4 text-right">Paid</th>
                <th className="py-3 px-4 text-right">Credit (Due)</th>
                <th className="py-3 px-4 text-center">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-zinc-800/60">
              {loading ? (
                <tr>
                  <td colSpan={10} className="py-12 text-center text-slate-400">
                    <Loader2 className="size-6 animate-spin mx-auto mb-2 text-emerald-500" />
                    <span>Loading invoices...</span>
                  </td>
                </tr>
              ) : invoices.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-12 text-center text-slate-400">
                    <FileText className="size-8 opacity-30 mx-auto mb-2" />
                    <span>No invoices found matching current criteria.</span>
                  </td>
                </tr>
              ) : (
                invoices.map((inv) => {
                  const creditDue = Math.max(0, inv.totalAmount - inv.paidAmount);
                  const isUnderpaid = creditDue > 0;
                  const ageInfo = getInvoiceAgeInfo(inv.createdAt);
                  const canDelete = canDeleteInvoice(inv);

                  return (
                    <tr key={inv.id} className="hover:bg-slate-50/70 dark:hover:bg-zinc-800/30 transition-colors">
                      {/* Invoice ID, Type & Role Badge - Clickable to POS edit (matching OrdersPage layout) */}
                      <td 
                        onClick={() => navigate(`/system/quick-invoice?editInvoiceId=${inv.id}`)}
                        className="py-3 px-4 font-mono font-bold text-slate-900 dark:text-white cursor-pointer hover:text-emerald-600 dark:hover:text-emerald-400 hover:underline select-none"
                        title="Click to edit invoice in POS"
                      >
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span>INV{inv.id}</span>
                          {inv.source === 'POS_WHOLESALE' ? (
                            <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300">
                              WS
                            </span>
                          ) : (
                            <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-slate-100 text-slate-600 dark:bg-zinc-800 dark:text-zinc-400">
                              RET
                            </span>
                          )}
                          {/* Creator Role Badge inline next to Invoice Type */}
                          {inv.user?.role && (
                            <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold tracking-wider uppercase border ${getRoleBadgeStyle(inv.user.role)}`}>
                              {inv.user.role}
                            </span>
                          )}
                          {inv.returns && inv.returns.length > 0 && (
                            <span
                              onClick={(e) => {
                                e.stopPropagation();
                                navigate(`/system/quick-invoice?editInvoiceId=${inv.id}&returnAction=true`);
                              }}
                              className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 flex items-center gap-0.5 hover:bg-indigo-200 cursor-pointer"
                              title="Click to view/edit invoice returns"
                            >
                              <RotateCcw className="size-2.5" />
                              RET ({inv.returns.length})
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-slate-500">
                        {new Date(inv.createdAt).toISOString().split('T')[0]}
                      </td>
                      {/* Interactive Clickable Customer Name: Direct jump to Quick Checkout in Edit Mode */}
                      <td 
                        onClick={() => navigate(`/system/quick-invoice?editInvoiceId=${inv.id}`)}
                        className="py-3 px-4 cursor-pointer group/inv-cust select-none"
                        title="Click to edit invoice in POS"
                      >
                        <div className="flex items-center gap-1.5">
                          <span className="font-semibold text-slate-900 dark:text-white group-hover/inv-cust:text-emerald-600 dark:group-hover/inv-cust:text-emerald-400 group-hover/inv-cust:underline transition-colors">
                            {inv.customerName}
                          </span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setPreviewCustomer(inv.customer || { id: (inv as any).customerId, name: inv.customerName, phone: inv.customerPhone });
                              setPreviewModalOpen(true);
                            }}
                            className="p-1 rounded-md text-slate-400 hover:text-emerald-600 hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors shrink-0 cursor-pointer"
                            title="Quick Customer Profile Preview"
                            aria-label={`Preview customer profile for ${inv.customerName}`}
                          >
                            <User size={13.5} />
                          </button>
                        </div>
                        {inv.customerPhone && <span className="text-[10px] text-slate-400 font-mono block">{inv.customerPhone}</span>}
                      </td>
                      {/* Creator Role Badge Column */}
                      <td className="py-3 px-3 text-center whitespace-nowrap">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold tracking-wider uppercase border ${getRoleBadgeStyle(inv.userRole || inv.user?.role)}`}>
                          {inv.userRole || inv.user?.role || 'SYSTEM'}
                        </span>
                      </td>
                      {/* Shipped / Dispatch Tracking Column */}
                      <td className="py-3 px-3 text-center" onClick={(e) => e.stopPropagation()}>
                        <div className="inline-flex flex-col items-center justify-center gap-1">
                          <label className="flex items-center gap-1.5 cursor-pointer select-none">
                            <Checkbox
                              checked={!!inv.isDispatched}
                              disabled={togglingDispatchId === inv.id}
                              onCheckedChange={(checked) => handleToggleDispatch(inv, Boolean(checked))}
                              aria-label={`Toggle Shipped status for invoice ${inv.id}`}
                              className="size-4 data-[state=checked]:bg-zinc-900 data-[state=checked]:border-zinc-900 data-[state=checked]:text-white dark:data-[state=checked]:bg-white dark:data-[state=checked]:border-white dark:data-[state=checked]:text-zinc-900"
                            />
                            <span className="text-[11px] font-medium text-slate-600 dark:text-zinc-400">
                              Shipped
                            </span>
                          </label>
                          {inv.isDispatched && inv.dispatchedByRole && (
                            <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold tracking-wider uppercase border leading-none ${getRoleBadgeStyle(inv.dispatchedByRole)}`}>
                              {inv.dispatchedByRole}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-center">
                        <Badge
                          variant="outline"
                          className={`text-[10px] font-bold uppercase ${
                            inv.paymentMethod === 'CHEQUE' || getInvoiceChequeList(inv).length > 0
                              ? 'border-amber-500 text-amber-600 bg-amber-500/10'
                              : inv.paymentMethod === 'CREDIT' || isUnderpaid
                              ? 'border-rose-500 text-rose-600 bg-rose-500/10'
                              : 'border-emerald-500 text-emerald-600 bg-emerald-500/10'
                          }`}
                        >
                          {getInvoiceChequeList(inv).length > 1
                            ? 'SPLIT'
                            : (getInvoiceChequeList(inv).length === 1 && inv.paymentMethod !== 'SPLIT'
                            ? 'CHEQUE'
                            : inv.paymentMethod)}
                        </Badge>
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-bold text-slate-900 dark:text-white">
                        Rs. {Number(inv.totalAmount).toLocaleString()}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-semibold text-emerald-600">
                        Rs. {Number(inv.paidAmount).toLocaleString()}
                      </td>
                      <td className="py-3 px-4 text-right font-mono">
                        {creditDue > 0 ? (
                          <div className="flex flex-col items-end gap-0.5">
                            <span className="font-bold text-rose-600 dark:text-rose-400">
                              - Rs. {creditDue.toLocaleString()}
                            </span>
                            <span
                              className={`inline-flex items-center px-1.5 py-0.2 rounded text-[10px] font-semibold tracking-tight ${ageInfo.badgeClassName}`}
                              title={`Issued ${ageInfo.days} days ago on ${new Date(inv.createdAt).toISOString().split('T')[0]}`}
                            >
                              {ageInfo.label}
                            </span>
                          </div>
                        ) : (
                          <span className="text-slate-400 dark:text-zinc-500 font-bold">Rs. 0.00</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-center">
                        <div className="flex items-center justify-center">
                          {/* Vertical 3-Dots Action Dropdown Menu */}
                          <DropdownMenu modal={false}>
                            <DropdownMenuTrigger asChild>
                              <Button variant="ghost" size="icon" className="size-8 text-slate-500 hover:text-slate-900 dark:hover:text-white">
                                <MoreVertical className="size-4" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="w-52 text-xs font-medium">
                              {/* Dedicated Invoice Summary & Cheques Action */}
                              <DropdownMenuItem
                                onClick={() => setSummaryModalInvoice(inv)}
                                className="gap-2 cursor-pointer text-blue-600 focus:text-blue-700 font-semibold"
                              >
                                <ReceiptText className="size-3.5 text-blue-600" />
                                Invoice Summary &amp; Cheques
                              </DropdownMenuItem>

                              <DropdownMenuItem
                                onClick={() => {
                                  setPrintInvoice(inv);
                                  setPrintModalOpen(true);
                                }}
                                className="gap-2 cursor-pointer"
                              >
                                <Printer className="size-3.5 text-slate-500" />
                                Print Preview
                              </DropdownMenuItem>

                              {/* ⭐ In-Store Return Action Button */}
                              <DropdownMenuItem
                                onClick={() => navigate(`/system/quick-invoice?editInvoiceId=${inv.id}&returnAction=true`)}
                                className="gap-2 cursor-pointer text-indigo-600 focus:text-indigo-700 focus:bg-indigo-50 dark:focus:bg-indigo-950/30 font-medium"
                              >
                                <RotateCcw className="size-3.5 text-indigo-600" />
                                Return / Edit Return
                              </DropdownMenuItem>

                            {/* ⭐ Pay Due Balance Action (only shown if creditDue > 0) */}
                            {creditDue > 0 && (
                              <DropdownMenuItem
                                onClick={() => openSettleInvoiceModal(inv)}
                                className="gap-2 cursor-pointer text-amber-600 focus:text-amber-700 focus:bg-amber-50 dark:focus:bg-amber-950/30 font-semibold"
                              >
                                <Wallet className="size-3.5 text-amber-600" />
                                Pay Due Balance
                              </DropdownMenuItem>
                            )}

                            {/* Smart WhatsApp Share Action */}
                            <DropdownMenuItem
                              onClick={() => handleInitiateWhatsApp(inv)}
                              className="gap-2 cursor-pointer text-emerald-600 focus:text-emerald-700"
                            >
                              <MessageSquare className="size-3.5 text-emerald-600" />
                              WhatsApp Bill
                            </DropdownMenuItem>

                            <DropdownMenuItem
                              onClick={() => handleDownloadPdf(inv.id)}
                              className="gap-2 cursor-pointer text-emerald-600 focus:text-emerald-700"
                            >
                              <Download className="size-3.5 text-emerald-600" />
                              Download PDF
                            </DropdownMenuItem>

                            <DropdownMenuItem
                              onClick={() => navigate(`/system/quick-checkout?editInvoiceId=${inv.id}`)}
                              className="gap-2 cursor-pointer text-blue-600 focus:text-blue-700"
                            >
                              <Edit className="size-3.5 text-blue-600" />
                              Edit Invoice
                            </DropdownMenuItem>

                            {canDelete && (
                              <>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem
                                  onClick={() => setDeleteId(inv.id)}
                                  className="gap-2 cursor-pointer text-rose-600 focus:text-rose-700 focus:bg-rose-50 dark:focus:bg-rose-950/30"
                                >
                                  <Trash2 className="size-3.5 text-rose-600" />
                                  Delete Invoice
                                </DropdownMenuItem>
                              </>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Standardized Table Pagination */}
        {totalCount > 0 && (
          <div className="p-3 border-t border-slate-100 dark:border-zinc-800">
            <TablePagination
              currentPage={page}
              totalPages={totalPages}
              totalCount={totalCount}
              pageSize={12}
              onPageChange={(newPage) => {
                setPage(newPage);
                fetchInvoices(newPage);
              }}
            />
          </div>
        )}
      </div>

      {/* Delete Confirmation Dialog (Admin & Scoped Rep) */}
      {(isAdmin || isRep) && (
        <Dialog open={deleteId !== null} onOpenChange={(open) => !open && !deleting && setDeleteId(null)}>
          <DialogContent className="sm:max-w-[420px]">
            <DialogHeader>
              <DialogTitle className="text-rose-600 flex items-center gap-2">
                <Trash2 className="size-5" /> Delete Invoice #{deleteId}
              </DialogTitle>
              <DialogDescription className="text-xs pt-2">
                Are you sure you want to delete this invoice? This will automatically <strong>roll back stock</strong> to the inventory and <strong>cancel any pending credit</strong> from the customer's balance.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter className="pt-3">
              <Button variant="outline" size="sm" disabled={deleting} onClick={() => setDeleteId(null)}>
                Cancel
              </Button>
              <Button
                variant="destructive"
                size="sm"
                disabled={deleting}
                onClick={confirmDelete}
                className="bg-rose-600 hover:bg-rose-700 font-bold"
              >
                {deleting && <Loader2 className="size-3.5 animate-spin mr-1" />}
                {deleting ? 'Deleting...' : 'Confirm Delete'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {/* Headless Direct Print Trigger */}
      {printModalOpen && printInvoice && (
        <A4InvoiceModal
          open={printModalOpen}
          onClose={() => {
            setPrintModalOpen(false);
            setPrintInvoice(null);
          }}
          order={printInvoice}
          autoPrint={true}
          customers={customers}
        />
      )}

      {/* On-The-Spot WhatsApp Phone Entry Dialog (For Walk-in Customers) */}
      <Dialog open={waModalOpen} onOpenChange={setWaModalOpen}>
        <DialogContent className="sm:max-w-[400px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-sm text-slate-900 dark:text-white">
              <MessageSquare className="size-4 text-emerald-600" />
              Send Bill via WhatsApp — INV{waTargetInvoice?.id}
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              This walk-in customer has no saved contact number. Enter their WhatsApp number to send the digital receipt.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSendCustomWhatsApp} className="space-y-4 py-2">
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 flex justify-between items-center text-xs">
              <div>
                <span className="text-slate-400 text-[10px] block">Customer:</span>
                <span className="font-bold text-slate-900 dark:text-white">
                  {waTargetInvoice?.customerName || 'Walk-in Customer'}
                </span>
              </div>
              <div className="text-right">
                <span className="text-slate-400 text-[10px] block">Total Amount:</span>
                <span className="font-mono font-bold text-emerald-600">
                  Rs. {Number(waTargetInvoice?.totalAmount || 0).toLocaleString()}
                </span>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 dark:text-zinc-300">
                WhatsApp Phone Number *
              </label>
              <Input
                type="tel"
                autoFocus
                required
                value={waCustomPhone}
                onChange={(e) => setWaCustomPhone(e.target.value)}
                placeholder="e.g. 0771234567 or 071XXXXXXX"
                className="font-mono text-xs h-10"
              />
            </div>

            <DialogFooter className="pt-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setWaModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" size="sm" className="bg-emerald-600 hover:bg-emerald-700 text-white font-semibold gap-1.5">
                <MessageSquare className="size-3.5" /> Open WhatsApp
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>


      {/* ⭐ GRN-style Settle Due Modal for Invoices */}
      <Dialog open={Boolean(settlingInvoice)} onOpenChange={(open) => !open && setSettlingInvoice(null)}>
        <DialogContent className="w-full max-w-lg max-h-[90vh] overflow-y-auto overflow-x-hidden p-4 sm:p-6 rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 shadow-2xl">
          <DialogHeader className="pb-1">
            <DialogTitle className="flex items-center gap-2 text-base text-slate-900 dark:text-white font-bold">
              <Wallet className="size-5 text-emerald-600" />
              Settle Due for Invoice #INV{settlingInvoice?.id}
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500 dark:text-zinc-400">
              Record customer payment against outstanding invoice balance. Multi-payment queue supported.
            </DialogDescription>
          </DialogHeader>

          {settlingInvoice && (
            <form onSubmit={handleSettleInvoiceSubmit} className="space-y-4 pt-1 pb-4">
              {/* Header Card: Wrap customer meta with proper vertical padding and distinct pills */}
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-zinc-900/70 border border-slate-200/80 dark:border-zinc-800/80 space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-500 dark:text-zinc-400 font-medium">Customer:</span>
                  <span className="font-bold text-slate-800 dark:text-zinc-200 px-2 py-0.5 rounded-md bg-white dark:bg-zinc-800 border border-slate-200/60 dark:border-zinc-700/60">
                    {settlingInvoice.customerName || 'Customer'}
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-500 dark:text-zinc-400 font-medium">Invoice Total:</span>
                  <span className="font-mono font-bold text-slate-800 dark:text-zinc-200 px-2 py-0.5 rounded-md bg-white dark:bg-zinc-800 border border-slate-200/60 dark:border-zinc-700/60">
                    Rs. {Number(settlingInvoice.totalAmount).toLocaleString()}
                  </span>
                </div>
                <div className="flex items-center justify-between border-t border-slate-200/70 dark:border-zinc-800/70 pt-1.5 text-xs">
                  <span className="text-slate-600 dark:text-zinc-300 font-semibold">Remaining Due:</span>
                  <span className="font-mono font-extrabold text-rose-600 dark:text-rose-400 text-sm px-2.5 py-0.5 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200/80 dark:border-rose-900/50">
                    Rs. {remainingDue.toLocaleString()}
                  </span>
                </div>
              </div>

              {/* Staged Payment Queue */}
              {stagedPayments.length > 0 && (
                <div className="space-y-2 p-3 rounded-xl bg-slate-50/70 dark:bg-zinc-900/50 border border-slate-200 dark:border-zinc-800">
                  <div className="flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-zinc-300">
                    <div className="flex items-center gap-2">
                      <span>Queued Payments ({stagedPayments.length})</span>
                      <button
                        type="button"
                        onClick={handlePrintQueuedPayments}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 transition-colors cursor-pointer shadow-2xs"
                        title="Print 80mm POS Thermal Receipt for queued payments"
                      >
                        <Printer className="size-3" />
                        <span>Print</span>
                      </button>
                    </div>
                    <span className="font-mono text-emerald-600 dark:text-emerald-400 font-bold">
                      Tendered: Rs. {totalStaged.toLocaleString()}
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    {stagedPayments.map((p, idx) => (
                      <div
                        key={p.id}
                        className="flex items-center justify-between p-2 rounded-lg bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800 text-xs shadow-2xs gap-2"
                      >
                        <div className="flex items-center gap-2 min-w-0 flex-1 overflow-hidden">
                          <span className="font-bold text-slate-500 dark:text-zinc-400 shrink-0">#{idx + 1}</span>
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-blue-100 text-blue-800 dark:bg-blue-900/50 dark:text-blue-300 shrink-0">
                            {p.method}
                          </span>
                          <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400 shrink-0">
                            Rs. {p.amount.toLocaleString()}
                          </span>
                          {p.reference && (
                            <span className="text-[11px] text-slate-500 dark:text-zinc-400 truncate max-w-[140px] sm:max-w-[200px]" title={p.reference}>
                              {p.reference}
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemoveStagedPayment(p.id)}
                          className="p-1 text-rose-500 hover:text-rose-700 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded transition-colors shrink-0 ml-auto"
                          title="Remove payment"
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Inputs Grid: Responsive 2-column grid on ~534px */}
              <div className="grid grid-cols-1 xs:grid-cols-2 gap-2.5 sm:gap-3.5">
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-semibold text-slate-700 dark:text-zinc-300 truncate">
                      Pay Amount (Rs.) *
                    </label>
                    {remainingDue > 0 && (
                      <TooltipSimple content={`Fill full amount: Rs. ${remainingDue.toLocaleString('en-LK', { minimumFractionDigits: 2 })}`} side="top">
                        <button
                          type="button"
                          onClick={() => setSettleAmount(remainingDue > 0 ? remainingDue.toFixed(2) : '')}
                          title={`Fill full amount: Rs. ${remainingDue.toLocaleString('en-LK', { minimumFractionDigits: 2 })}`}
                          className="text-[11px] font-bold text-indigo-600 hover:text-indigo-700 dark:text-indigo-400 inline-flex items-center gap-1 bg-indigo-50 dark:bg-indigo-950/50 px-2 py-0.5 rounded-md border border-indigo-200 dark:border-indigo-900/60 cursor-pointer whitespace-nowrap shrink-0 transition-colors shadow-2xs"
                        >
                          <Sparkles className="size-3 shrink-0 text-indigo-500" />
                          <span>Fill</span>
                        </button>
                      </TooltipSimple>
                    )}
                  </div>
                  <Input
                    type="number"
                    step="0.01"
                    max={remainingDue}
                    value={settleAmount}
                    onChange={(e) => setSettleAmount(e.target.value)}
                    placeholder="0.00"
                    className="h-10 font-mono font-bold text-sm bg-white dark:bg-zinc-900 rounded-xl"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-zinc-300">
                    Payment Method *
                  </label>
                  <SearchableSelect
                    value={settleMethod}
                    onValueChange={setSettleMethod}
                    options={[
                      { value: 'CASH', label: 'Cash' },
                      { value: 'CHEQUE', label: 'Cheque' },
                      { value: 'CARD', label: 'Card' },
                      { value: 'BANK_TRANSFER', label: 'Bank Transfer' },
                    ]}
                    placeholder="Select Method"
                    dark={dark}
                    className="h-10 rounded-xl"
                  />
                </div>
              </div>

              {/* Cheque Detail Inputs (smoothly revealed when CHEQUE selected) */}
              {settleMethod === 'CHEQUE' && (
                <div className="p-3 rounded-xl bg-amber-500/5 border border-amber-500/20 space-y-2.5">
                  <div className="text-xs font-bold text-amber-700 dark:text-amber-400 flex items-center gap-1.5">
                    <span>Cheque Particulars</span>
                  </div>
                  <div className="grid grid-cols-1 xs:grid-cols-2 gap-2.5">
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-slate-700 dark:text-zinc-300">
                        Cheque Number *
                      </label>
                      <Input
                        value={settleReference}
                        onChange={(e) => setSettleReference(e.target.value)}
                        placeholder="e.g. 104523"
                        className="h-10 text-xs bg-white dark:bg-zinc-900 rounded-xl"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-slate-700 dark:text-zinc-300">
                        Bank / Branch
                      </label>
                      <Input
                        value={settleBankName}
                        onChange={(e) => setSettleBankName(e.target.value)}
                        placeholder="e.g. Commercial Bank"
                        className="h-10 text-xs bg-white dark:bg-zinc-900 rounded-xl"
                      />
                    </div>
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-slate-700 dark:text-zinc-300">
                      Maturity Date <span className="text-rose-500">*</span>
                    </label>
                    <DatePicker
                      date={parseDateString(settleChequeDate)}
                      onDateChange={(d) => setSettleChequeDate(formatDateToString(d))}
                      placeholder="Select maturity date"
                      className={`h-10 text-xs bg-white dark:bg-zinc-900 rounded-xl w-full ${
                        !settleChequeDate ? 'border-rose-300 dark:border-rose-700' : ''
                      }`}
                    />
                  </div>
                </div>
              )}

              {/* Payment Timestamp Row */}
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700 dark:text-zinc-300">
                  Payment Date &amp; Timestamp *
                </label>
                <div className="flex flex-col sm:flex-row gap-2.5 w-full">
                  <DateTimePicker
                    value={settleDateTime}
                    onChange={setSettleDateTime}
                    className="w-full"
                  />
                </div>
              </div>

              {settleMethod !== 'CHEQUE' && (
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-zinc-300">
                    Payment Reference / Note
                  </label>
                  <Input
                    value={settleReference}
                    onChange={(e) => setSettleReference(e.target.value)}
                    placeholder="e.g. Cash settlement / Transfer ref"
                    className="h-10 text-xs bg-white dark:bg-zinc-900 rounded-xl"
                  />
                </div>
              )}

              {/* Add Payment Entry Queue Button */}
              {remainingDue > 0 && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={!settleAmount || parseFloat(settleAmount) <= 0 || parseFloat(settleAmount) > remainingDue}
                  onClick={handleAddStagedPayment}
                  className="w-full h-9.5 border-dashed border-emerald-500/50 hover:border-emerald-500 text-xs font-bold text-emerald-700 dark:text-emerald-400 bg-emerald-50/40 dark:bg-emerald-950/20 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 inline-flex items-center justify-center gap-1.5 rounded-xl cursor-pointer transition-colors"
                >
                  <Plus className="size-3.5" />
                  Add Payment Entry
                </Button>
              )}

              {/* Sticky Action Footer with elevated z-index and solid background */}
              <div className="pt-3 pb-1 sticky -bottom-4 sm:-bottom-6 bg-white dark:bg-zinc-950 grid grid-cols-2 gap-2 border-t border-slate-100 dark:border-zinc-800/80 z-30 shadow-[0_-4px_12px_rgba(0,0,0,0.06)] dark:shadow-[0_-4px_12px_rgba(0,0,0,0.4)]">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setSettlingInvoice(null)}
                  className="h-10 w-full border border-slate-300 dark:border-zinc-700 text-slate-700 dark:text-zinc-300 rounded-xl hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors font-medium text-xs sm:text-sm"
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={isSettling || (stagedPayments.length === 0 && (!settleAmount || parseFloat(settleAmount) <= 0))}
                  className="h-10 w-full bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl shadow-sm active:scale-[0.98] transition-all cursor-pointer inline-flex items-center justify-center gap-1.5 text-xs sm:text-sm whitespace-nowrap"
                >
                  {isSettling ? <Loader2 className="size-4 animate-spin shrink-0" /> : <Banknote className="size-4 shrink-0" />}
                  {isSettling ? 'Processing...' : 'Apply Payment'}
                </Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* ⭐ COMPREHENSIVE INVOICE DETAILS & CHEQUE MANAGEMENT MODAL */}
      <InvoiceDetailModal
        isOpen={!!summaryModalInvoice}
        onClose={() => setSummaryModalInvoice(null)}
        invoice={summaryModalInvoice}
        onInvoiceUpdated={() => {
          fetchInvoices(page);
          if (summaryModalInvoice) {
            get<any>(`/orders/invoices/${summaryModalInvoice.id}`)
              .then((res) => {
                if (res) setSummaryModalInvoice(res);
              })
              .catch(() => {});
          }
        }}
        onPrintPreview={(inv) => {
          setPrintInvoice(inv);
          setPrintModalOpen(true);
        }}
        onDownloadPdf={handleDownloadPdf}
        onWhatsApp={handleInitiateWhatsApp}
      />

      {/* Quick Customer Profile Preview Modal */}
      <CustomerPreviewModal
        open={previewModalOpen}
        onClose={() => setPreviewModalOpen(false)}
        customer={previewCustomer}
      />

      {/* Hidden printable consolidated receipt for staged settlement payments */}
      {isPrintingQueuedReceipt && (
        <PrintPaymentReceipt
          payments={stagedPayments}
          invoiceTotal={settlingInvoice ? Number(settlingInvoice.totalAmount) : undefined}
          customerName={settlingInvoice?.customer?.name || 'Walk-in Customer'}
          customerPhone={settlingInvoice?.customer?.phone}
          invoiceNumber={settlingInvoice ? `INV-${settlingInvoice.id}` : undefined}
          outstandingBalance={remainingDue}
        />
      )}
    </div>
  );
};

export default InvoicesPage;

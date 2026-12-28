import React, { useState, useEffect, useMemo } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '../ui/dialog';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Badge } from '../ui/badge';
import {
  FileText,
  Search,
  Download,
  MessageSquare,
  Receipt,
  RotateCcw,
  Clock,
  CheckCircle2,
  AlertCircle,
  Loader2,
  X,
  CreditCard,
  Building,
  Phone,
  Calendar,
  ExternalLink,
  Edit2,
  MapPin,
  Pencil,
  Trash2,
  ChevronDown,
  ChevronUp,
  Banknote,
  Landmark,
  AlertTriangle,
  Check,
  Printer,
  Lock,
} from 'lucide-react';
import { CustomerPdStatementModal } from './CustomerPdStatementModal';
import { PrintPaymentReceipt, type PaymentReceiptData } from '../pos/PrintPaymentReceipt';
import { ChequeBankTownSelect } from '../pos/ChequeBankTownSelect';
import { get, put, post, del } from '../../lib/api';
import { toast } from 'react-toastify';
import { printConsolidatedChequeReceipt80mm, printCustomerPaymentStatement80mm } from '../../utils/print';
import { DatePicker } from '../ui/date-picker';
import { SearchableSelect, type SearchableSelectOption } from '../ui/searchable-select';
import {
  openWhatsAppChat,
  generateCustomerInvoiceWhatsAppMessage,
  generateCustomerDebtSummaryWhatsAppMessage,
  generateReturnCreditNoteWhatsAppMessage,
  generateMasterReceiptWhatsAppMessage,
} from '../../utils/whatsapp';
import { getInvoiceAgeInfo } from '../../utils/invoiceAge';
import { parseChequeMetadata } from '../../utils/chequeParser';
import {
  extractCleanChequeNumber,
  extractCleanBankName,
  extractCleanMaturityDate,
} from '../../utils/reportPdf';
import {
  generateCustomerPdStatementPdf,
  type CustomerPdStatementData,
} from '../../utils/customerPdStatementPdf';
import { splitBankAndTown, formatBankAndTown } from '../../utils/sriLankanBanks';

/**
 * Customer profile summary definition required for billing history scoping.
 */
export interface CustomerHistoryProfile {
  id: number;
  name: string;
  phone: string;
  type?: 'RETAIL' | 'WHOLESALE';
  outstandingBalance?: number;
  creditLimit?: number;
  address?: string | null;
  city?: string | null;
  nic?: string | null;
  notes?: string | null;
}

/**
 * Single payment audit ledger entry structure
 */
export interface PaymentHistoryItem {
  id: number;
  amount: number;
  method: string;
  reference?: string | null;
  chequeNumber?: string | null;
  bankName?: string | null;
  chequeDate?: string | null;
  chequeStatus?: 'PENDING' | 'CLEARED' | 'BOUNCED' | null;
  chequeDescription?: string | null;
  chequeGroupId?: string | null;
  customerReceiptId?: number | null;
  createdAt: string;
}

/**
 * Historical invoice record structure returned from the orders API.
 */
export interface CustomerInvoiceItem {
  id: number;
  invoiceNumber?: string;
  source: string;
  totalAmount: number;
  paidAmount: number;
  paymentMethod: string;
  createdAt: string;
  dueDate?: string | null;
  status?: string;
  items?: any[];
  returns?: any[];
  notes?: string | null;
  payments?: PaymentHistoryItem[];
  cheques?: any[];
  splitPayments?: any[];
  userNotes?: string;
}

export interface CustomerBillHistoryModalProps {
  /** Flag controlling modal visibility */
  isOpen: boolean;
  /** Callback to close the modal */
  onClose: () => void;
  /** Selected customer whose complete invoice history and profile will be displayed */
  customer: CustomerHistoryProfile | null;
  /** Optional callback to open the settlement modal for outstanding balances */
  onOpenSettlement?: (customer: CustomerHistoryProfile) => void;
  /** Optional callback to edit customer profile */
  onEditProfile?: (customer: CustomerHistoryProfile) => void;
  /** Optional callback fired when a payment adjustment is made */
  onPaymentSuccess?: () => void;
}

interface CustomerChequeAllocation {
  paymentId?: number;
  orderId: number;
  invoiceNumber: string;
  amount: number;
  chequeStatus: string;
}

interface CustomerChequeItem {
  id?: number;
  paymentId?: number;
  paymentIds?: number[];
  chequeGroupId?: string | null;
  invoiceId: number;
  invoiceNumber: string;
  invoiceNumbers?: string[];
  allocations?: CustomerChequeAllocation[];
  amount: number;
  chequeNumber: string;
  bankName: string;
  chequeDate: string;
  status: 'PENDING' | 'CLEARED' | 'BOUNCED' | string;
  statusLabel: 'PENDING' | 'REALIZED' | 'RETURNED';
  chequeDescription?: string | null;
  maturityAlert: 'OVERDUE' | 'DUE_THIS_WEEK' | 'UPCOMING';
  daysToMaturity: number;
  createdAt: string;
}

const formatPaymentMethod = (method?: string) => {
  switch (method?.toUpperCase()) {
    case 'BANK_TRANSFER':
    case 'BANK':
    case 'BANK_T':
      return 'Bank T';
    case 'CARD':
    case 'CREDIT_CARD':
    case 'DEBIT_CARD':
      return 'Card';
    case 'CHEQUE':
      return 'Cheque';
    case 'CASH':
      return 'Cash';
    case 'CREDIT':
      return 'Credit';
    default:
      return method || 'Cash';
  }
};

const getMethodBadge = (method?: string) => {
  const m = String(method || '').toUpperCase();
  if (m === 'CHEQUE') {
    return {
      icon: <FileText className="size-3 text-amber-500" />,
      className: 'border-amber-500/30 text-amber-600 bg-amber-500/10 dark:text-amber-400',
    };
  }
  if (m.includes('CARD')) {
    return {
      icon: <CreditCard className="size-3 text-purple-500" />,
      className: 'border-purple-500/30 text-purple-600 bg-purple-500/10 dark:text-purple-400',
    };
  }
  if (m.includes('BANK')) {
    return {
      icon: <Landmark className="size-3 text-blue-500" />,
      className: 'border-blue-500/30 text-blue-600 bg-blue-500/10 dark:text-blue-400',
    };
  }
  return {
    icon: <Banknote className="size-3 text-emerald-500" />,
    className: 'border-emerald-500/30 text-emerald-600 bg-emerald-500/10 dark:text-emerald-400',
  };
};

/** Payment method options for SearchableSelect */
const PAYMENT_METHOD_OPTIONS: SearchableSelectOption[] = [
  { value: 'CASH', label: 'Cash' },
  { value: 'CARD', label: 'Card' },
  { value: 'BANK_TRANSFER', label: 'Bank Transfer' },
  { value: 'CHEQUE', label: 'Cheque' },
];

/** Clearing status options for SearchableSelect */
const CLEARING_STATUS_OPTIONS: SearchableSelectOption[] = [
  { value: 'PENDING', label: 'PENDING' },
  { value: 'CLEARED', label: 'REALIZED / CLEARED' },
  { value: 'BOUNCED', label: 'RETURNED' },
];

/**
 * Format a Date object to YYYY-MM-DD for form state synchronization
 */
const formatDateToYMD = (d?: Date): string => {
  if (!d || isNaN(d.getTime())) return '';
  const yr = d.getFullYear();
  const mo = String(d.getMonth() + 1).padStart(2, '0');
  const dy = String(d.getDate()).padStart(2, '0');
  return `${yr}-${mo}-${dy}`;
};

/**
 * Parse a YYYY-MM-DD date or ISO timestamp string into a local Date instance
 */
const parseDateToObj = (dateStr?: string): Date | undefined => {
  if (!dateStr) return undefined;
  const clean = dateStr.split('T')[0];
  const parts = clean.split('-');
  if (parts.length === 3) {
    const y = parseInt(parts[0], 10);
    const m = parseInt(parts[1], 10) - 1;
    const d = parseInt(parts[2], 10);
    const dateObj = new Date(y, m, d);
    if (!isNaN(dateObj.getTime())) return dateObj;
  }
  const fallback = new Date(dateStr);
  return isNaN(fallback.getTime()) ? undefined : fallback;
};

/**
 * Universal Customer Bill History & Profile Modal with Settlement Audit & Cheque Tracking.
 */
export const CustomerBillHistoryModal: React.FC<CustomerBillHistoryModalProps> = ({
  isOpen,
  onClose,
  customer,
  onOpenSettlement,
  onEditProfile,
  onPaymentSuccess,
}) => {
  const [invoices, setInvoices] = useState<CustomerInvoiceItem[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [activeFilter, setActiveFilter] = useState<'ALL' | 'DUE' | 'PAID' | 'RETURNS' | 'RECEIPTS'>('ALL');
  const [downloadingId, setDownloadingId] = useState<number | null>(null);

  // Master Receipts Ledger state
  interface MasterReceiptItem {
    id: number;
    receiptNumber: string;
    customerId: number;
    totalAmount: number;
    paymentMethod: string;
    reference?: string | null;
    receiptDate: string;
    notes?: string | null;
    createdAt: string;
    payments: Array<{
      id: number;
      orderId: number;
      amount: number;
      method: string;
      reference?: string;
      createdAt: string;
      invoiceNumber: string;
      invoiceTotal: number;
      invoicePaid: number;
      invoiceStatus: string;
      invoiceDate?: string;
    }>;
    clearedInvoicesCount: number;
  }

  const [masterReceipts, setMasterReceipts] = useState<MasterReceiptItem[]>([]);
  const [loadingReceipts, setLoadingReceipts] = useState<boolean>(false);
  const [downloadingPdPdf, setDownloadingPdPdf] = useState<boolean>(false);
  const [receiptStartDate, setReceiptStartDate] = useState<string>('');
  const [receiptEndDate, setReceiptEndDate] = useState<string>('');
  const [expandedReceiptId, setExpandedReceiptId] = useState<string | number | null>(null);

  /**
   * Unified Full Payment History aggregating BOTH bulk CustomerReceipt records AND
   * standalone per-invoice OrderPayment settlements (Cash, Card, Bank Transfer,
   * Return Credits, and consolidated multi-invoice physical Cheques).
   * Fixes count mismatch where invoices with Settlement Audit History showed 0 in Full Payment History.
   */
  const unifiedPaymentHistory = useMemo(() => {
    type UnifiedPaymentEntry = {
      id: string | number;
      receiptNumber: string;
      customerId: number;
      totalAmount: number;
      paymentMethod: string;
      reference?: string | null;
      receiptDate: string;
      payments: MasterReceiptItem['payments'];
      clearedInvoicesCount: number;
      isMasterReceipt?: boolean;
    };

    const entries: UnifiedPaymentEntry[] = [];
    const coveredPaymentIds = new Set<number>();

    // 1. Include all Master CustomerReceipts and record their covered OrderPayment IDs
    for (const mr of masterReceipts) {
      for (const p of mr.payments || []) {
        if (p.id) coveredPaymentIds.add(Number(p.id));
      }
      entries.push({
        ...mr,
        isMasterReceipt: true,
      });
    }

    // 2. Collect standalone OrderPayment rows from all customer invoices not already in a MasterReceipt
    const standaloneChequeGroups = new Map<string, UnifiedPaymentEntry>();

    for (const inv of invoices) {
      const invPayments = Array.isArray(inv.payments) ? inv.payments : [];
      for (const p of invPayments) {
        if (p.id && coveredPaymentIds.has(Number(p.id))) continue;
        if (p.customerReceiptId) continue;

        const rawDate = p.createdAt || inv.createdAt;
        const ymd = rawDate ? new Date(rawDate).toISOString().slice(0, 10) : '';
        if (receiptStartDate && ymd && ymd < receiptStartDate) continue;
        if (receiptEndDate && ymd && ymd > receiptEndDate) continue;

        const method = String(p.method || 'CASH').toUpperCase();
        const amt = Number(p.amount) || 0;
        const invNo = inv.invoiceNumber || `INV${inv.id}`;
        const paymentRow = {
          id: Number(p.id),
          orderId: Number(inv.id),
          amount: amt,
          method,
          reference: p.reference || undefined,
          createdAt: rawDate,
          invoiceNumber: invNo,
          invoiceTotal: Number(inv.totalAmount) || 0,
          invoicePaid: Number(inv.paidAmount) || 0,
          invoiceStatus: String(inv.status || 'COMPLETED'),
          invoiceDate: inv.createdAt,
        };

        if (method === 'CHEQUE') {
          const parsed = parseChequeMetadata(p.reference);
          const chqNo = parsed.chequeNumber && parsed.chequeNumber !== '-' ? parsed.chequeNumber.toUpperCase() : '';
          const chqDateKey = p.chequeDate ? new Date(p.chequeDate).toISOString().slice(0, 10) : ymd;
          const groupKey = p.chequeGroupId
            ? `grp:${p.chequeGroupId}`
            : chqNo
              ? `chq:${chqNo}|${chqDateKey}`
              : `single:${p.id}`;

          const existing = standaloneChequeGroups.get(groupKey);
          if (existing) {
            existing.totalAmount = Math.round((existing.totalAmount + amt) * 100) / 100;
            existing.payments.push(paymentRow);
            const distinctInvs = new Set(existing.payments.map((x) => x.invoiceNumber));
            existing.clearedInvoicesCount = distinctInvs.size;
          } else {
            const labelRef = chqNo ? `Chq #${chqNo}` : p.reference || invNo;
            standaloneChequeGroups.set(groupKey, {
              id: `chq-${groupKey}`,
              receiptNumber: chqNo ? `CHQ-${chqNo}` : `PAY-${p.id}`,
              customerId: customer?.id || 0,
              totalAmount: amt,
              paymentMethod: 'CHEQUE',
              reference: labelRef,
              receiptDate: rawDate,
              payments: [paymentRow],
              clearedInvoicesCount: 1,
              isMasterReceipt: false,
            });
          }
        } else {
          entries.push({
            id: `pay-${p.id}`,
            receiptNumber: `PAY-${p.id}`,
            customerId: customer?.id || 0,
            totalAmount: amt,
            paymentMethod: method,
            reference: p.reference ? `${invNo} (${p.reference})` : invNo,
            receiptDate: rawDate,
            payments: [paymentRow],
            clearedInvoicesCount: 1,
            isMasterReceipt: false,
          });
        }
      }
    }

    for (const chqEntry of standaloneChequeGroups.values()) {
      entries.push(chqEntry);
    }

    entries.sort((a, b) => new Date(b.receiptDate).getTime() - new Date(a.receiptDate).getTime());
    return entries;
  }, [masterReceipts, invoices, receiptStartDate, receiptEndDate, customer?.id]);

  // 80mm Thermal Payment Receipt Print State
  const [paymentReceiptToPrint, setPaymentReceiptToPrint] = useState<PaymentReceiptData | null>(null);
  const [consolidatedPaymentsToPrint, setConsolidatedPaymentsToPrint] = useState<any[] | null>(null);
  const [consolidatedReceiptMeta, setConsolidatedReceiptMeta] = useState<{
    invoiceNumber?: string;
    invoiceTotal?: number;
    remainingBalance?: number;
    previousDue?: number;
    customerName?: string;
    customerPhone?: string;
    customerCity?: string;
    customerAddress?: string;
    receiptNumber?: string;
    date?: string | Date;
  } | null>(null);

  /**
   * Resolves the true total face value of a cheque when shared across multiple bills or issued via master receipt.
   */
  const resolveChequeFullAmount = (chqNumber?: string | null, currentAmt?: number): number => {
    const single = Number(currentAmt) || 0;
    if (!chqNumber) return single;
    const cleanTarget = String(chqNumber).trim().toLowerCase();

    // 1. Check Master Receipts for a matching receipt or underlying payments
    for (const mr of masterReceipts) {
      const parsedMr = parseChequeMetadata(mr);
      if (parsedMr.chequeNumber && parsedMr.chequeNumber.toLowerCase() === cleanTarget) {
        if (Number(mr.totalAmount) > single) return Number(mr.totalAmount);
      }
      if (Array.isArray(mr.payments)) {
        for (const p of mr.payments) {
          const parsedP = parseChequeMetadata(p);
          if (parsedP.chequeNumber && parsedP.chequeNumber.toLowerCase() === cleanTarget) {
            if (Number(mr.totalAmount) > single) return Number(mr.totalAmount);
          }
        }
      }
    }

    // 2. Sum matching payments across all invoices in customer history
    let sumAcrossInvoices = 0;
    let matchCount = 0;

    for (const inv of invoices) {
      if (Array.isArray(inv.payments)) {
        for (const p of inv.payments) {
          const parsed = parseChequeMetadata(p);
          if (parsed.chequeNumber && parsed.chequeNumber.toLowerCase() === cleanTarget) {
            sumAcrossInvoices += Number(p.amount) || 0;
            matchCount++;
          }
        }
      }
      if (Array.isArray(inv.cheques)) {
        for (const c of inv.cheques) {
          const parsed = parseChequeMetadata(c);
          if (parsed.chequeNumber && parsed.chequeNumber.toLowerCase() === cleanTarget) {
            if (Number(c.amount) > single) {
              return Number(c.amount);
            }
          }
        }
      }
    }

    if (matchCount > 1 && sumAcrossInvoices > single) {
      return sumAcrossInvoices;
    }

    return single;
  };

  /**
   * Triggers clean 80mm thermal receipt printing for an individual settlement payment
   */
  const handlePrintPaymentReceipt = (payment: any, cust?: any, invoiceNumber?: string) => {
    const parsed = parseChequeMetadata(payment);
    const fullChq = resolveChequeFullAmount(parsed.chequeNumber || payment.chequeNumber, payment.amount);

    setConsolidatedPaymentsToPrint(null);
    setConsolidatedReceiptMeta(null);
    setPaymentReceiptToPrint({
      receiptNumber: payment.receiptNumber || (payment.id ? `PAY-${payment.id}` : `PAY-${Date.now()}`),
      date: payment.createdAt || payment.paidAt || payment.paymentDate || payment.date || new Date().toISOString(),
      customerName: cust?.name || customer?.name || 'Walk-in Customer',
      customerPhone: cust?.phone || customer?.phone,
      customerCity: (cust?.city || customer?.city) || undefined,
      customerAddress: (cust?.address || customer?.address) || undefined,
      paymentMethod: payment.method || payment.paymentMethod || 'CASH',
      amount: Number(payment.amount) || 0,
      chequeNumber: parsed.chequeNumber || payment.chequeNumber || undefined,
      bankName: parsed.bankAndTown || payment.bankName || undefined,
      chequeDate: parsed.maturityDate || payment.chequeDate || undefined,
      chequeStatus: parsed.chequeStatus || payment.chequeStatus || undefined,
      fullChequeAmount: fullChq > Number(payment.amount) ? fullChq : (parsed.fullChequeAmount || undefined),
      invoiceNumber: invoiceNumber,
      reference: payment.reference || undefined,
      notes: payment.notes || parsed.residualNotes || undefined,
      remainingBalance: cust?.outstandingBalance !== undefined ? Number(cust.outstandingBalance) : (customer?.outstandingBalance !== undefined ? Number(customer.outstandingBalance) : undefined),
    });

    // RAF + 200ms ensures React flushes the portalled DOM update and styles paint before print freezes thread
    requestAnimationFrame(() => {
      setTimeout(() => {
        window.print();
      }, 200);
    });
  };

  /**
   * Triggers clean 80mm thermal receipt printing for all payments consolidated under a specific invoice
   */
  const handlePrintInvoiceConsolidatedReceipt = (inv: any) => {
    const rawPayments = Array.isArray(inv.payments) && inv.payments.length > 0
      ? inv.payments.map((p: any) => {
          const parsed = parseChequeMetadata(p);
          const fullChq = resolveChequeFullAmount(parsed.chequeNumber || p.chequeNumber, p.amount);
          return {
            ...p,
            chequeNumber: parsed.chequeNumber || p.chequeNumber || undefined,
            bankName: parsed.bankAndTown || p.bankName || undefined,
            chequeDate: parsed.maturityDate || p.chequeDate || undefined,
            chequeStatus: parsed.chequeStatus || p.chequeStatus || undefined,
            fullChequeAmount: fullChq > Number(p.amount) ? fullChq : (parsed.fullChequeAmount || undefined),
            residualNotes: parsed.residualNotes || undefined,
          };
        })
      : (Number(inv.paidAmount) > 0
          ? [{
              id: 1,
              method: inv.paymentMethod || 'CASH',
              amount: Number(inv.paidAmount),
              date: inv.createdAt,
            }]
          : []);

    if (rawPayments.length === 0) {
      toast.warning('No payments recorded for this invoice yet.');
      return;
    }

    const invTotal = Number(inv.totalAmount || 0);
    const invPaid = Number(inv.paidAmount || 0);
    const invDue = Math.max(0, invTotal - invPaid);
    const custBal = customer?.outstandingBalance !== undefined ? Number(customer.outstandingBalance) : undefined;
    const prevDue = custBal !== undefined ? Math.max(0, custBal - invDue) : undefined;

    setPaymentReceiptToPrint(null);
    setConsolidatedPaymentsToPrint(rawPayments);
    setConsolidatedReceiptMeta({
      invoiceNumber: inv.invoiceNumber || `INV-${inv.id}`,
      invoiceTotal: invTotal,
      remainingBalance: invDue,
      previousDue: prevDue,
      customerName: customer?.name || 'Walk-in Customer',
      customerPhone: customer?.phone || undefined,
      customerCity: customer?.city || undefined,
      customerAddress: customer?.address || undefined,
      date: inv.createdAt,
      receiptNumber: `RCP-INV${inv.id}`,
    });

    requestAnimationFrame(() => {
      setTimeout(() => {
        window.print();
      }, 200);
    });
  };

  /**
   * Triggers clean 80mm thermal receipt printing for a consolidated Master Receipt
   */
  const handlePrintMasterReceipt = (receipt: any, cust?: any) => {
    const parsed = parseChequeMetadata(receipt);
    setConsolidatedPaymentsToPrint(null);
    setConsolidatedReceiptMeta(null);
    setPaymentReceiptToPrint({
      receiptNumber: receipt.receiptNumber || `REC-${receipt.id}`,
      date: receipt.createdAt || receipt.receiptDate || new Date().toISOString(),
      customerName: cust?.name || customer?.name || 'Customer',
      customerPhone: cust?.phone || customer?.phone,
      customerCity: cust?.city || customer?.city,
      customerAddress: cust?.address || customer?.address,
      paymentMethod: receipt.paymentMethod || 'CASH',
      amount: Number(receipt.totalAmount) || 0,
      chequeNumber: parsed.chequeNumber || receipt.chequeNumber || undefined,
      bankName: parsed.bankAndTown || receipt.bankName || undefined,
      chequeDate: parsed.maturityDate || receipt.chequeDate || undefined,
      chequeStatus: parsed.chequeStatus || receipt.chequeStatus || undefined,
      reference: receipt.reference || undefined,
      notes: receipt.notes || parsed.residualNotes || undefined,
      remainingBalance: cust?.outstandingBalance !== undefined ? Number(cust.outstandingBalance) : (customer?.outstandingBalance !== undefined ? Number(customer.outstandingBalance) : undefined),
    });

    requestAnimationFrame(() => {
      setTimeout(() => {
        window.print();
      }, 200);
    });
  };

  const fetchMasterReceipts = async () => {
    if (!customer?.id) return;
    setLoadingReceipts(true);
    try {
      const params = new URLSearchParams();
      if (receiptStartDate) params.append('startDate', receiptStartDate);
      if (receiptEndDate) params.append('endDate', receiptEndDate);
      const query = params.toString() ? `?${params.toString()}` : '';
      const res = await get<any>(`/credit/customers/${customer.id}/receipts${query}`);
      const list = res?.receipts || (Array.isArray(res) ? res : []);
      setMasterReceipts(list);
    } catch (err: any) {
      console.error('Failed to fetch customer receipts:', err);
    } finally {
      setLoadingReceipts(false);
    }
  };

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

  const handleApplyReceiptPreset = (preset: 'ALL' | 'TODAY' | 'WEEK' | 'MONTH' | '30DAYS') => {
    const today = new Date();
    const todayStr = formatDateToString(today);
    if (preset === 'ALL') {
      setReceiptStartDate('');
      setReceiptEndDate('');
    } else if (preset === 'TODAY') {
      setReceiptStartDate(todayStr);
      setReceiptEndDate(todayStr);
    } else if (preset === 'WEEK') {
      const d = new Date();
      d.setDate(d.getDate() - 7);
      setReceiptStartDate(formatDateToString(d));
      setReceiptEndDate(todayStr);
    } else if (preset === 'MONTH') {
      const d = new Date(today.getFullYear(), today.getMonth(), 1);
      setReceiptStartDate(formatDateToString(d));
      setReceiptEndDate(todayStr);
    } else if (preset === '30DAYS') {
      const d = new Date();
      d.setDate(d.getDate() - 30);
      setReceiptStartDate(formatDateToString(d));
      setReceiptEndDate(todayStr);
    }
  };

  const handleShareMasterReceipt = (receipt: MasterReceiptItem) => {
    if (!customer) return;
    const msg = generateMasterReceiptWhatsAppMessage(
      {
        name: customer.name,
        phone: customer.phone,
        outstandingBalance: customer.outstandingBalance,
      },
      receipt
    );
    openWhatsAppChat(customer.phone, msg);
  };

  // Expanded Invoice IDs for inline payment history breakdown
  const [expandedInvoices, setExpandedInvoices] = useState<Set<number>>(new Set());

  // Edit Payment State
  const [editingPayment, setEditingPayment] = useState<PaymentHistoryItem | null>(null);
  const [editAmount, setEditAmount] = useState<string>('');
  const [editMethod, setEditMethod] = useState<string>('CASH');
  const [editReference, setEditReference] = useState<string>('');
  const [editChequeNumber, setEditChequeNumber] = useState<string>('');
  const [editBankName, setEditBankName] = useState<string>('');
  const [editBank, setEditBank] = useState<string>('');
  const [editTown, setEditTown] = useState<string>('');
  const [editDate, setEditDate] = useState<string>('');
  const [editChequeDate, setEditChequeDate] = useState<string>('');
  const [editChequeStatus, setEditChequeStatus] = useState<string>('PENDING');
  const [editNote, setEditNote] = useState<string>('');
  const [editSourceOrderId, setEditSourceOrderId] = useState<number | null>(null);
  const [editTargetOrderId, setEditTargetOrderId] = useState<string>('');
  const [isSubmittingEdit, setIsSubmittingEdit] = useState<boolean>(false);

  // Void / Delete Payment State
  const [deletingPayment, setDeletingPayment] = useState<PaymentHistoryItem | null>(null);
  const [isSubmittingDelete, setIsSubmittingDelete] = useState<boolean>(false);

  // In-App 3-Column Customer PD Statement Preview Modal State
  const [pdStatementModalOpen, setPdStatementModalOpen] = useState<boolean>(false);

  // Dedicated Collapsible Accordion State for Upcoming Cheques Footprint
  const [isChequesExpanded, setIsChequesExpanded] = useState<boolean>(false);
  const [expandedChequeAllocations, setExpandedChequeAllocations] = useState<Record<string, boolean>>({});

  // Bounce & Replace Cheque Dialog State
  const [replaceTargetCheque, setReplaceTargetCheque] = useState<CustomerChequeItem | null>(null);
  const [cancelReason, setCancelReason] = useState<string>('Cheque returned / payment replacement requested');
  const [issueReplacement, setIssueReplacement] = useState<boolean>(false);
  const [replacementChequeNumber, setReplacementChequeNumber] = useState<string>('');
  const [replacementBankName, setReplacementBankName] = useState<string>('');
  const [replacementDate, setReplacementDate] = useState<string>('');
  const [replacementAmount, setReplacementAmount] = useState<string>('');
  const [isSubmittingCancelReplace, setIsSubmittingCancelReplace] = useState<boolean>(false);

  const toggleInvoiceExpand = (invId: number) => {
    setExpandedInvoices((prev) => {
      const next = new Set(prev);
      if (next.has(invId)) next.delete(invId);
      else next.add(invId);
      return next;
    });
  };

  /**
   * Fetches complete customer invoice history filtered by customer ID.
   */
  const fetchCustomerInvoices = async () => {
    if (!customer?.id) return;
    setLoading(true);
    try {
      // Query complete invoices for this customer with a high ceiling limit
      const res = await get<any>(`/orders/invoices?customerId=${customer.id}&limit=100&sortBy=newest`);
      const list = res?.data || (Array.isArray(res) ? res : []);
      setInvoices(Array.isArray(list) ? list : []);
    } catch (err: any) {
      console.error('Failed to load customer invoice history:', err);
      toast.error(err.message || 'Failed to load customer invoice records');
      setInvoices([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen && customer?.id) {
      setSearchQuery('');
      setActiveFilter('ALL');
      setExpandedInvoices(new Set());
      fetchCustomerInvoices();
      fetchMasterReceipts();
    } else {
      setInvoices([]);
      setMasterReceipts([]);
    }
  }, [isOpen, customer?.id]);

  useEffect(() => {
    if (isOpen && customer?.id && activeFilter === 'RECEIPTS') {
      fetchMasterReceipts();
    }
  }, [receiptStartDate, receiptEndDate, activeFilter]);

  /**
   * Stream generated Invoice PDF directly to browser download.
   * If isReturnItem is true, streams the specific Return Credit Note PDF.
   */
  const handleDownloadInvoicePdf = async (invoiceId: number, isReturnItem: boolean = false) => {
    setDownloadingId(invoiceId);
    try {
      toast.info(isReturnItem ? `Preparing Return Credit Note for #INV${invoiceId}...` : `Preparing Invoice #INV${invoiceId} PDF...`);
      const apiHost = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';
      const token =
        localStorage.getItem('token') ||
        localStorage.getItem('auth_token') ||
        sessionStorage.getItem('token');

      const response = await fetch(`${apiHost}/orders/invoices/${invoiceId}/pdf`, {
        method: 'GET',
        credentials: 'include',
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });

      if (!response.ok) {
        throw new Error(`Failed to download invoice PDF (Status: ${response.status})`);
      }

      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = isReturnItem ? `Return-Credit-Note-INV${invoiceId}.pdf` : `Invoice-INV${invoiceId}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
      toast.success(isReturnItem ? `Return Credit Note #INV${invoiceId} PDF downloaded!` : `Invoice #INV${invoiceId} PDF downloaded!`);
    } catch (err: any) {
      toast.error(err.message || 'Invoice download failed');
    } finally {
      setDownloadingId(null);
    }
  };

  /**
   * Download the complete statement PDF for this customer.
   */

  /**
   * Dedicated 80mm Customer Invoice & Payment Statement Print Trigger
   */
  const handlePrint80mmStatement = async () => {
    if (!customer?.id) return;
    try {
      const toastId = toast.loading(`Preparing 80mm Statement for ${customer.name}...`);
      const res = await get<any>(`/customers/${customer.id}/statement`);
      toast.dismiss(toastId);
      if (res && res.customer) {
        printCustomerPaymentStatement80mm(res);
      } else {
        toast.error('Failed to load statement data');
      }
    } catch (err: any) {
      toast.error(err.message || 'Failed to print statement');
    }
  };

  const handleDownloadStatementPdf = async () => {
    if (!customer) return;
    try {
      toast.info(`Generating Statement PDF for ${customer.name}...`);
      const apiHost = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';
      const token =
        localStorage.getItem('token') ||
        localStorage.getItem('auth_token') ||
        sessionStorage.getItem('token');

      const response = await fetch(`${apiHost}/credit/customers/${customer.id}/statement-pdf`, {
        method: 'GET',
        credentials: 'include',
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });

      if (!response.ok) throw new Error('Failed to download Statement PDF');

      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Statement-${customer.name.replace(/[^a-zA-Z0-9]/g, '_')}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
      toast.success(`Statement PDF downloaded successfully!`);
    } catch (err: any) {
      toast.error(err.message || 'Statement PDF download failed');
    }
  };

  /**
   * Fetch structured 3-column Customer Account & PD Cheque Statement data and
   * generate an executive Corporate Monochrome A4 Landscape 3-Column PDF.
   */
  const handleDownloadPdStatementPdf = async () => {
    if (!customer?.id) return;
    setDownloadingPdPdf(true);
    try {
      const data = await get<CustomerPdStatementData>(`/customers/${customer.id}/pd-statement`);
      if (!data || !data.customer) {
        throw new Error('Failed to load PD Statement data');
      }
      await generateCustomerPdStatementPdf(data);
      toast.success(`3-Column PD Statement PDF downloaded for ${customer.name}!`);
    } catch (err: any) {
      toast.error(err.message || 'PD Statement PDF download failed');
    } finally {
      setDownloadingPdPdf(false);
    }
  };

  /**
   * Dispatch WhatsApp statement summary for this customer including itemized invoices and pending cheques.
   */
  const handleWhatsAppStatement = () => {
    if (!customer) return;
    if (!customer.phone) {
      toast.error('Customer has no registered phone number for WhatsApp');
      return;
    }
    const dueInvoices = invoices.filter((i) => Math.max(0, i.totalAmount - i.paidAmount) > 0);
    const pendingUnclearedCheques = customerCheques.filter((c) => c.statusLabel === 'PENDING' || c.status === 'PENDING');
    const waCustomer = {
      name: customer.name,
      outstandingBalance: Number(customer.outstandingBalance !== undefined ? customer.outstandingBalance : totalDue),
      phone: customer.phone,
    };
    const waMsg = generateCustomerDebtSummaryWhatsAppMessage(waCustomer, dueInvoices, pendingUnclearedCheques, masterReceipts);
    openWhatsAppChat(customer.phone, waMsg);
  };

  /**
   * Dispatch single invoice slip or return credit note receipt via WhatsApp.
   */
  const handleWhatsAppInvoice = (inv: CustomerInvoiceItem, isReturnItem: boolean = false) => {
    const phone = customer?.phone;
    if (!phone) {
      toast.error('Customer phone number not available');
      return;
    }
    const invData = {
      ...inv,
      customerName: customer.name,
      customerPhone: customer.phone,
    };
    const msg = isReturnItem
      ? generateReturnCreditNoteWhatsAppMessage(invData)
      : generateCustomerInvoiceWhatsAppMessage(invData);
    openWhatsAppChat(phone, msg);
  };

  /**
   * Universal Payment Adjustment Form Initialization
   * Leverages universal regex parsing to aggressively extract and pre-fill Cheque Number,
   * Bank Name, Town/Branch, and Maturity Date from explicit properties, reference strings,
   * or notes before opening the Adjust Payment Record modal.
   */
  const handleInitiateEditPayment = (ph: PaymentHistoryItem, sourceOrderId?: number) => {
    if (
      String(ph.method || '').toUpperCase() === 'CHEQUE' &&
      String(ph.chequeStatus || '').toUpperCase() === 'BOUNCED'
    ) {
      toast.error('Returned (bounced) cheques are permanently locked and cannot be edited.');
      return;
    }
    setEditingPayment(ph);
    setEditSourceOrderId(sourceOrderId ?? null);
    setEditTargetOrderId(sourceOrderId ? String(sourceOrderId) : '');
    setEditAmount(String(ph.amount));

    // Parse cheque metadata universally across all legacy and current formats
    const parsed = parseChequeMetadata(ph);

    // Extract clean numeric cheque number, bank name, and realization date
    const cleanChq = extractCleanChequeNumber(
      ph.chequeNumber,
      parsed.chequeNumber,
      ph.reference,
      (ph as any).notes
    );

    const cleanBankTown = extractCleanBankName(
      ph.bankName,
      parsed.bankAndTown,
      parsed.bankName,
      ph.reference,
      (ph as any).notes
    );

    const cleanMaturity = extractCleanMaturityDate(
      ph.chequeDate,
      parsed.maturityDate,
      ph.reference,
      (ph as any).notes
    );

    // If cheque particulars exist, automatically align method to CHEQUE
    const isCheque =
      (ph.method && ph.method.toUpperCase() === 'CHEQUE') ||
      (cleanChq && cleanChq !== '-');
    setEditMethod(isCheque ? 'CHEQUE' : (ph.method || 'CASH'));

    // Populate residual notes/reference
    const cleanRef = parsed.residualNotes || ph.reference?.replace(/\s*\[Edit:.*?\]$/, '') || '';
    setEditReference(cleanRef);

    // Split bank and town for discrete and combined combobox inputs
    const validChqNum = cleanChq && cleanChq !== '-' ? cleanChq : '';
    const validBankTown = cleanBankTown && cleanBankTown !== '-' ? cleanBankTown : '';
    const { bank, town } = splitBankAndTown(validBankTown);

    setEditChequeNumber(validChqNum);
    setEditBank(bank);
    setEditTown(town);
    setEditBankName(validBankTown);

    // Format payment date
    if (ph.createdAt) {
      try {
        const d = new Date(ph.createdAt);
        const yr = d.getFullYear();
        const mo = String(d.getMonth() + 1).padStart(2, '0');
        const dy = String(d.getDate()).padStart(2, '0');
        setEditDate(`${yr}-${mo}-${dy}`);
      } catch {
        setEditDate('');
      }
    } else {
      setEditDate('');
    }

    // Set maturity date & status
    setEditChequeDate(
      cleanMaturity && cleanMaturity !== '-'
        ? cleanMaturity
        : (ph.chequeDate ? ph.chequeDate.split('T')[0] : '')
    );
    setEditChequeStatus(ph.chequeStatus || (parsed.chequeStatus as any) || 'PENDING');
    setEditNote('');
  };

  // Synchronize payment adjustment form whenever editingPayment target changes
  useEffect(() => {
    if (!editingPayment) return;
    const parsed = parseChequeMetadata(editingPayment);
    const cleanChq = extractCleanChequeNumber(
      editingPayment.chequeNumber,
      parsed.chequeNumber,
      editingPayment.reference,
      (editingPayment as any).notes
    );
    const cleanBankTown = extractCleanBankName(
      editingPayment.bankName,
      parsed.bankAndTown,
      parsed.bankName,
      editingPayment.reference,
      (editingPayment as any).notes
    );
    const cleanMaturity = extractCleanMaturityDate(
      editingPayment.chequeDate,
      parsed.maturityDate,
      editingPayment.reference,
      (editingPayment as any).notes
    );
    const validBankTown = cleanBankTown && cleanBankTown !== '-' ? cleanBankTown : '';
    const { bank, town } = splitBankAndTown(validBankTown);

    if (cleanChq && cleanChq !== '-') {
      setEditChequeNumber((prev) => (!prev || prev === '-' ? cleanChq : prev));
    }
    if (validBankTown) {
      setEditBankName((prev) => (!prev || prev === '-' ? validBankTown : prev));
      setEditBank((prev) => (!prev ? bank : prev));
      setEditTown((prev) => (!prev ? town : prev));
    }
    if (cleanMaturity && cleanMaturity !== '-') {
      setEditChequeDate((prev) => (!prev ? cleanMaturity : prev));
    }
  }, [editingPayment]);

  // Save Edit Payment Submit
  const handleSaveEditPayment = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!editingPayment) return;
    const num = parseFloat(editAmount);
    if (isNaN(num) || num <= 0) {
      toast.error('Please enter a valid positive payment amount');
      return;
    }

    if (editMethod === 'CHEQUE' && !editChequeDate) {
      toast.error('Maturity Date is required for cheque payments.');
      return;
    }

    setIsSubmittingEdit(true);
    try {
      const resolvedDateTime = editDate ? new Date(editDate) : new Date();

      let finalRef = editReference.trim() || undefined;
      const combinedBankTown = (editBankName || formatBankAndTown(editBank, editTown)).trim();

      if (editMethod === 'CHEQUE') {
        const cNum = editChequeNumber.trim();
        if (!cNum || cNum === '-') {
          toast.error('Please enter a valid Cheque Number');
          setIsSubmittingEdit(false);
          return;
        }
        finalRef = `Cheque #${cNum}${combinedBankTown ? ` (${combinedBankTown})` : ''}`;
      }

      const isReassigned =
        Boolean(editSourceOrderId) &&
        Boolean(editTargetOrderId) &&
        Number(editTargetOrderId) !== editSourceOrderId;

      await put(`/payments/${editingPayment.id}`, {
        amount: num,
        method: editMethod,
        reference: finalRef,
        chequeNumber: editMethod === 'CHEQUE' ? editChequeNumber.trim() || undefined : undefined,
        bankName: editMethod === 'CHEQUE' ? combinedBankTown || undefined : undefined,
        paymentDate: resolvedDateTime.toISOString(),
        chequeDate: editMethod === 'CHEQUE' && editChequeDate ? new Date(editChequeDate).toISOString() : undefined,
        chequeStatus: editMethod === 'CHEQUE' ? editChequeStatus : undefined,
        notes: editNote.trim() || undefined,
        type: 'customer',
        ...(isReassigned ? { targetOrderId: Number(editTargetOrderId) } : {}),
      });

      if (isReassigned) {
        const srcInv = invoices.find((i) => i.id === editSourceOrderId);
        const tgtInv = invoices.find((i) => i.id === Number(editTargetOrderId));
        const srcLabel = srcInv?.invoiceNumber || `INV${editSourceOrderId}`;
        const tgtLabel = tgtInv?.invoiceNumber || `INV${editTargetOrderId}`;
        toast.success(`Return credit reassigned from #${srcLabel} to #${tgtLabel}`);
      } else {
        toast.success('Payment updated and invoice balances adjusted successfully!');
      }
      setEditingPayment(null);
      await fetchCustomerInvoices();
      if (onPaymentSuccess) {
        onPaymentSuccess();
      }
    } catch (err: any) {
      toast.error(err.message || 'Failed to update payment');
    } finally {
      setIsSubmittingEdit(false);
    }
  };

  // Confirm Void / Delete Payment
  const handleConfirmDeletePayment = async () => {
    if (!deletingPayment) return;
    setIsSubmittingDelete(true);
    try {
      await del(`/payments/${deletingPayment.id}?type=customer`);
      toast.success(`Payment of Rs. ${Number(deletingPayment.amount).toFixed(2)} voided and balance reversed.`);
      setDeletingPayment(null);
      await fetchCustomerInvoices();
      if (onPaymentSuccess) {
        onPaymentSuccess();
      }
    } catch (err: any) {
      toast.error(err.message || 'Failed to void payment');
    } finally {
      setIsSubmittingDelete(false);
    }
  };

  // Direct toggle for cheque realization status
  const handleUpdateChequeStatus = async (paymentId: number, newStatus: 'CLEARED' | 'BOUNCED' | 'PENDING') => {
    try {
      await put(`/payments/${paymentId}`, {
        chequeStatus: newStatus,
        type: 'customer',
        notes: `Cheque status marked as ${newStatus}`,
      });
      toast.success(`Cheque status marked as ${newStatus === 'CLEARED' ? 'REALIZED' : newStatus}`);
      await fetchCustomerInvoices();
      if (onPaymentSuccess) {
        onPaymentSuccess();
      }
    } catch (err: any) {
      toast.error(err.message || 'Failed to update cheque status');
    }
  };

  // Open Cancel / Bounce & Replace Cheque Dialog
  const handleOpenCancelReplace = (chq: CustomerChequeItem) => {
    setReplaceTargetCheque(chq);
    setCancelReason('Cheque returned / payment replacement requested');
    setReplacementAmount(String(chq.amount));
    const cleanBank = extractCleanBankName(chq.bankName);
    setReplacementBankName(cleanBank !== '-' ? cleanBank : '');
    setReplacementChequeNumber('');
    const nextWeek = new Date(Date.now() + 7 * 86400000);
    const yr = nextWeek.getFullYear();
    const mo = String(nextWeek.getMonth() + 1).padStart(2, '0');
    const dy = String(nextWeek.getDate()).padStart(2, '0');
    setReplacementDate(`${yr}-${mo}-${dy}`);
    setIssueReplacement(false);
  };

  // Execute Cancel / Bounce & Replace Submission
  const handleSubmitCancelReplace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!replaceTargetCheque) return;

    if (issueReplacement) {
      if (!replacementChequeNumber.trim()) {
        toast.error('Please enter the replacement cheque number.');
        return;
      }
      if (!replacementAmount || Number(replacementAmount) <= 0) {
        toast.error('Please enter a valid replacement cheque amount.');
        return;
      }
      if (!replacementDate) {
        toast.error('Please select a valid maturity date for the replacement cheque.');
        return;
      }
    }

    setIsSubmittingCancelReplace(true);
    try {
      const paymentId = replaceTargetCheque.paymentId || 0;
      const payload = {
        orderId: replaceTargetCheque.invoiceId,
        action: issueReplacement ? 'REPLACE' : 'CANCEL',
        reason: cancelReason.trim(),
        replacement: issueReplacement
          ? {
              chequeNumber: replacementChequeNumber.trim(),
              bankName: replacementBankName.trim() || undefined,
              chequeDate: replacementDate,
              amount: Number(replacementAmount),
            }
          : undefined,
      };

      await post(`/payments/${paymentId}/cancel-replace`, payload);

      toast.success(
        issueReplacement
          ? `Cheque cancelled and replacement #${replacementChequeNumber} issued!`
          : `Cheque marked returned/cancelled. Invoice balance updated.`
      );

      setReplaceTargetCheque(null);
      await fetchCustomerInvoices();
      if (onPaymentSuccess) {
        onPaymentSuccess();
      }
    } catch (err: any) {
      if (!issueReplacement && replaceTargetCheque.paymentId) {
        try {
          await handleUpdateChequeStatus(replaceTargetCheque.paymentId, 'BOUNCED');
          setReplaceTargetCheque(null);
          return;
        } catch {}
      }
      toast.error(err.message || 'Failed to process cheque cancellation/replacement');
    } finally {
      setIsSubmittingCancelReplace(false);
    }
  };

  // Aggregated financial metrics
  const totalBilled = useMemo(
    () => invoices.reduce((acc, curr) => acc + (Number(curr.totalAmount) || 0), 0),
    [invoices]
  );
  const totalPaid = useMemo(
    () => invoices.reduce((acc, curr) => acc + (Number(curr.paidAmount) || 0), 0),
    [invoices]
  );
  const totalDue = useMemo(
    () =>
      invoices.reduce(
        (acc, curr) =>
          acc + Math.max(0, (Number(curr.totalAmount) || 0) - (Number(curr.paidAmount) || 0)),
        0
      ),
    [invoices]
  );

  // Extract and consolidate all customer cheques across all invoices (1 physical cheque = 1 card)
  const customerCheques = useMemo<CustomerChequeItem[]>(() => {
    const list: CustomerChequeItem[] = [];
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();

    invoices.forEach((inv) => {
      // 1. From relational payments array
      if (Array.isArray(inv.payments)) {
        inv.payments.forEach((p: any) => {
          if (String(p.method).toUpperCase() === 'CHEQUE') {
            const parsed = parseChequeMetadata(p);
            const cleanChq = extractCleanChequeNumber(p.chequeNumber, parsed.chequeNumber, p.reference, p.notes);
            const cleanBank = extractCleanBankName(p.bankName, parsed.bankAndTown, parsed.bankName, p.reference, p.notes);
            const cleanMat = extractCleanMaturityDate(p.chequeDate, parsed.maturityDate, p.reference, p.notes);
            const cDateStr =
              cleanMat && cleanMat !== '-'
                ? cleanMat
                : (p.chequeDate
                    ? formatDateToString(new Date(p.chequeDate))
                    : formatDateToString(new Date(p.createdAt || inv.createdAt)));
            const cDate = parseDateString(cDateStr) || new Date(cDateStr);
            const diffDays = Math.ceil((cDate.getTime() - today) / (1000 * 60 * 60 * 24));
            const status = p.chequeStatus || 'PENDING';
            const isRealized = status === 'CLEARED';
            const isBounced = status === 'BOUNCED';

            let alert: 'OVERDUE' | 'DUE_THIS_WEEK' | 'UPCOMING' = 'UPCOMING';
            if (diffDays < 0) alert = 'OVERDUE';
            else if (diffDays <= 7) alert = 'DUE_THIS_WEEK';

            list.push({
              paymentId: p.id,
              paymentIds: p.id ? [p.id] : [],
              chequeGroupId: p.chequeGroupId || null,
              invoiceId: inv.id,
              invoiceNumber: inv.invoiceNumber || `INV${inv.id}`,
              amount: Number(p.amount) || 0,
              chequeNumber: cleanChq && cleanChq !== '-' ? cleanChq : '-',
              bankName: cleanBank && cleanBank !== '-' ? cleanBank : '-',
              chequeDate: cDateStr,
              status,
              statusLabel: isRealized ? 'REALIZED' : isBounced ? 'RETURNED' : 'PENDING',
              chequeDescription: p.chequeDescription || null,
              maturityAlert: alert,
              daysToMaturity: diffDays,
              createdAt: p.createdAt || inv.createdAt,
            });
          }
        });
      }

      // 2. From parsed cheques metadata in notes if present
      if (Array.isArray(inv.cheques)) {
        inv.cheques.forEach((c: any) => {
          const parsed = parseChequeMetadata(c);
          const cNo = extractCleanChequeNumber(c.chequeNumber, parsed.chequeNumber, c.reference);
          const alreadyExists = list.some(
            (x) =>
              x.invoiceId === inv.id &&
              (x.chequeNumber.toLowerCase() === cNo.toLowerCase() || Math.abs(x.amount - Number(c.amount || 0)) < 0.01)
          );
          if (!alreadyExists && cNo && cNo !== '-') {
            const cleanBank = extractCleanBankName(c.bankName, parsed.bankAndTown, parsed.bankName, c.reference);
            const cleanMat = extractCleanMaturityDate(c.chequeDate, parsed.maturityDate, c.reference);
            const cDateStr =
              cleanMat && cleanMat !== '-'
                ? cleanMat
                : (c.chequeDate ? formatDateToString(new Date(c.chequeDate)) : formatDateToString(new Date(inv.createdAt)));
            const cDate = parseDateString(cDateStr) || new Date(cDateStr);
            const diffDays = Math.ceil((cDate.getTime() - today) / (1000 * 60 * 60 * 24));
            let alert: 'OVERDUE' | 'DUE_THIS_WEEK' | 'UPCOMING' = 'UPCOMING';
            if (diffDays < 0) alert = 'OVERDUE';
            else if (diffDays <= 7) alert = 'DUE_THIS_WEEK';

            list.push({
              invoiceId: inv.id,
              invoiceNumber: inv.invoiceNumber || `INV${inv.id}`,
              amount: Number(c.amount) || 0,
              chequeNumber: cNo,
              bankName: cleanBank && cleanBank !== '-' ? cleanBank : '-',
              chequeDate: cDateStr,
              status: c.status || 'PENDING',
              statusLabel: (c.status === 'CLEARED' || c.status === 'REALIZED') ? 'REALIZED' : ((c.status === 'BOUNCED' || c.status === 'RETURNED') ? 'RETURNED' : 'PENDING'),
              maturityAlert: alert,
              daysToMaturity: diffDays,
              createdAt: inv.createdAt,
            });
          }
        });
      }
    });

    // Consolidate by explicit chequeGroupId first, then normalized chequeNumber + maturityDate
    const groupedMap = new Map<string, CustomerChequeItem>();

    list.forEach((chq) => {
      const normChq = String(chq.chequeNumber || '-').replace(/^#/, '').replace(/\s+/g, '').trim();
      const numericChq = /^\d+$/.test(normChq) ? (normChq.replace(/^0+/, '') || '0') : normChq.toUpperCase();
      const key = chq.chequeGroupId
        ? `GRP:${chq.chequeGroupId}`
        : (numericChq && numericChq !== '-')
        ? `LEG:${numericChq}_${chq.chequeDate || 'nodate'}`
        : `RAW:${chq.paymentId || chq.invoiceId}_${Math.random()}`;

      const allocEntry: CustomerChequeAllocation = {
        paymentId: chq.paymentId,
        orderId: chq.invoiceId,
        invoiceNumber: chq.invoiceNumber,
        amount: Math.round((Number(chq.amount) || 0) * 100) / 100,
        chequeStatus: chq.status,
      };

      const existing = groupedMap.get(key);
      if (existing) {
        existing.amount = Math.round((existing.amount + chq.amount) * 100) / 100;
        if (chq.paymentId && existing.paymentIds && !existing.paymentIds.includes(chq.paymentId)) {
          existing.paymentIds.push(chq.paymentId);
        }
        if (chq.invoiceNumber && existing.invoiceNumbers && !existing.invoiceNumbers.includes(chq.invoiceNumber)) {
          existing.invoiceNumbers.push(chq.invoiceNumber);
        }
        if (existing.allocations) {
          existing.allocations.push(allocEntry);
        }
        existing.invoiceNumber = (existing.invoiceNumbers || []).join(', ');
        if (existing.bankName === '-' && chq.bankName !== '-') {
          existing.bankName = chq.bankName;
        }
        if (!existing.chequeDescription && chq.chequeDescription) {
          existing.chequeDescription = chq.chequeDescription;
        }
        if (chq.statusLabel === 'RETURNED') {
          existing.status = chq.status;
          existing.statusLabel = 'RETURNED';
        } else if (chq.statusLabel === 'PENDING' && existing.statusLabel !== 'RETURNED') {
          existing.status = chq.status;
          existing.statusLabel = 'PENDING';
        }
      } else {
        const invNumbers = chq.invoiceNumber ? [chq.invoiceNumber] : [];
        groupedMap.set(key, {
          ...chq,
          chequeNumber: normChq || '-',
          paymentIds: chq.paymentId ? [chq.paymentId] : [],
          invoiceNumbers: invNumbers,
          invoiceNumber: invNumbers.join(', '),
          allocations: [allocEntry],
        });
      }
    });

    return Array.from(groupedMap.values());
  }, [invoices]);

  // Filtered invoices matrix
  const filteredInvoices = useMemo(() => {
    return invoices.filter((inv) => {
      const creditDue = Math.max(0, (Number(inv.totalAmount) || 0) - (Number(inv.paidAmount) || 0));
      const hasReturns = Array.isArray(inv.returns) && inv.returns.length > 0;

      // Tab Category Filtering
      if (activeFilter === 'DUE' && creditDue <= 0) return false;
      if (activeFilter === 'PAID' && creditDue > 0) return false;
      if (activeFilter === 'RETURNS' && !hasReturns) return false;

      // Text Search Filtering
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const invIdStr = String(inv.id);
        const invNoStr = (inv.invoiceNumber || '').toLowerCase();
        const methodStr = (inv.paymentMethod || '').toLowerCase();
        const dateStr = (inv.createdAt || '').split('T')[0];
        const match =
          invIdStr.includes(q) ||
          invNoStr.includes(q) ||
          methodStr.includes(q) ||
          dateStr.includes(q);
        if (!match) return false;
      }

      return true;
    });
  }, [invoices, activeFilter, searchQuery]);

  // Effective outstanding balance strictly dynamically reconciled against open invoice debts
  const effectiveOutstanding = useMemo(() => {
    if (invoices.length > 0) {
      return totalDue;
    }
    return Math.max(0, Number(customer?.outstandingBalance || 0));
  }, [customer?.outstandingBalance, totalDue, invoices.length]);

  return (
    <>
      <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
        <DialogContent
          className="w-[calc(100vw-1rem)] sm:w-full max-w-4xl h-[92vh] max-h-[92vh] flex flex-col p-0 overflow-hidden rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 shadow-2xl"
        >
          {/* Ultra-Slim Fixed Top Bar: Customer Name, Type Badge & ID only (keeps full modal height for scrolling) */}
          <div className="px-3 sm:px-5 py-2.5 pr-10 border-b border-slate-100 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900/70 shrink-0">
            <DialogHeader className="space-y-0">
              <div className="min-w-0 flex items-center gap-1.5 flex-wrap">
                <Badge
                  variant="outline"
                  className={`text-[9px] px-1.5 py-0 font-bold ${
                    customer?.type === 'WHOLESALE'
                      ? 'border-blue-500/30 text-blue-600 bg-blue-500/10'
                      : 'border-emerald-500/30 text-emerald-600 bg-emerald-500/10'
                  }`}
                >
                  {customer?.type || 'RETAIL'}
                </Badge>
                <DialogTitle className="text-base sm:text-lg font-bold text-slate-900 dark:text-white truncate">
                  {customer?.name || 'Customer'}
                </DialogTitle>
                <span className="text-[11px] text-slate-400 dark:text-zinc-500 font-mono">
                  #{customer?.id}
                </span>
                <DialogDescription className="sr-only">
                  Customer profile details, contact information, credit limits, and full invoice billing history.
                </DialogDescription>
              </div>
            </DialogHeader>
          </div>

          {/* Unified Full-Modal Scrollable Body (Profile Actions, KPIs, Filters, Invoices & Cheques) */}
          <div
            data-vaul-no-drag=""
            className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3 sm:px-5 py-3 space-y-3"
            style={{ WebkitOverflowScrolling: 'touch', touchAction: 'pan-y' }}
          >
            {/* Profile Action Strip + Contact Metadata + 4 KPI Cards */}
            <div className="p-2.5 sm:p-3.5 rounded-xl border border-slate-200/70 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900/60 space-y-2">
              <div className="flex flex-wrap items-center gap-1.5">
                  {customer?.phone && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={handleWhatsAppStatement}
                      className="h-7 text-xs px-2.5 py-1 gap-1 text-emerald-600 border-emerald-500/30 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 cursor-pointer"
                      title="Send Statement via WhatsApp"
                    >
                      <MessageSquare className="size-3" />
                      <span>WhatsApp</span>
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setPdStatementModalOpen(true)}
                    className="h-7 text-xs px-2.5 py-1 gap-1 text-indigo-700 dark:text-indigo-300 border-indigo-300 dark:border-indigo-700/60 bg-indigo-50/50 dark:bg-indigo-950/30 hover:bg-indigo-100/70 dark:hover:bg-indigo-950/50 cursor-pointer font-semibold"
                    title="View 3-Column Account & PD Cheque Statement + Download PDF"
                  >
                    <FileText className="size-3" />
                    <span>PD Statement</span>
                  </Button>
                  {onEditProfile && customer && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => onEditProfile(customer)}
                      className="h-7 text-xs px-2.5 py-1 gap-1 text-slate-700 dark:text-zinc-300 hover:text-blue-600 hover:border-blue-500/30 cursor-pointer"
                      title="Edit Customer Profile"
                    >
                      <Edit2 className="size-3" />
                      <span>Edit Profile</span>
                    </Button>
                  )}
                  {customer?.phone && (
                    <a
                      href={`tel:${customer.phone}`}
                      className="h-7 px-2.5 py-1 text-xs rounded-md border border-slate-200 dark:border-zinc-700 inline-flex items-center gap-1 font-medium hover:bg-slate-100 dark:hover:bg-zinc-800 text-slate-700 dark:text-zinc-300 transition-colors"
                      title={`Call ${customer.phone}`}
                    >
                      <Phone className="size-3 text-slate-500" />
                      <span>Call</span>
                    </a>
                  )}
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={handleDownloadStatementPdf}
                    className="h-7 text-xs px-2.5 py-1 gap-1 text-slate-700 dark:text-zinc-300 hover:text-emerald-600 cursor-pointer"
                    title="Download Customer Statement PDF"
                  >
                    <Download className="size-3" />
                    <span>Statement PDF</span>
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={handlePrint80mmStatement}
                    className="h-7 text-xs px-2.5 py-1 gap-1 text-slate-700 dark:text-zinc-300 hover:text-emerald-600 hover:border-emerald-500/30 cursor-pointer"
                    title="Print 80mm Invoice & Payment Statement"
                  >
                    <Printer className="size-3 text-slate-500" />
                    <span>80mm POS Statement</span>
                  </Button>
                </div>

              {/* Streamlined Single-Line Metadata Row (Phone, Address, NIC) */}
              <div className="flex items-center flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-slate-500 dark:text-zinc-400">
                <div className="flex items-center gap-1 shrink-0 font-medium">
                  <Phone className="size-3 text-slate-400" />
                  <span className="font-mono text-slate-800 dark:text-zinc-200 font-bold">{customer?.phone || 'No phone'}</span>
                </div>
                {(customer?.address || customer?.city) && (
                  <div className="flex items-center gap-1 truncate max-w-[200px] sm:max-w-none">
                    <MapPin className="size-3 text-slate-400 shrink-0" />
                    <span className="truncate">{customer.address || ''}{customer.city ? `, ${customer.city}` : ''}</span>
                  </div>
                )}
                {customer?.nic && (
                  <div className="flex items-center gap-1 shrink-0">
                    <CreditCard className="size-3 text-slate-400" />
                    <span className="font-mono">{customer.nic}</span>
                  </div>
                )}
              </div>

              {/* Micro KPI Metric Cards (Slim 4-Column Strip / Compact 2x2 Grid) */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-xs pt-0.5">
                <div className="p-1.5 sm:p-2 rounded-lg bg-white dark:bg-zinc-800/80 border border-slate-200/70 dark:border-zinc-700/60 shadow-2xs">
                  <span className="text-[10px] text-slate-400 uppercase font-semibold block leading-tight">Credit Limit</span>
                  <span className="font-bold text-slate-900 dark:text-white font-mono text-xs sm:text-sm">
                    Rs. {Number(customer?.creditLimit || 0).toLocaleString()}
                  </span>
                </div>
                <div className="p-1.5 sm:p-2 rounded-lg bg-white dark:bg-zinc-800/80 border border-slate-200/70 dark:border-zinc-700/60 shadow-2xs">
                  <span className="text-[10px] text-slate-400 uppercase font-semibold block leading-tight">Invoices</span>
                  <span className="font-bold text-slate-900 dark:text-white font-mono text-xs sm:text-sm">
                    {invoices.length}
                  </span>
                </div>
                <div className="p-1.5 sm:p-2 rounded-lg bg-white dark:bg-zinc-800/80 border border-slate-200/70 dark:border-zinc-700/60 shadow-2xs">
                  <span className="text-[10px] text-slate-400 uppercase font-semibold block leading-tight">Total Billed</span>
                  <span className="font-bold text-slate-900 dark:text-white font-mono text-xs sm:text-sm">
                    Rs. {totalBilled.toLocaleString()}
                  </span>
                </div>
                <div
                  className={`p-1.5 sm:p-2 rounded-lg border shadow-2xs ${
                    effectiveOutstanding > 0
                      ? 'bg-rose-50/70 dark:bg-rose-950/30 border-rose-200 dark:border-rose-900/60'
                      : 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900/60'
                  }`}
                >
                  <span className="text-[10px] text-slate-500 dark:text-zinc-400 uppercase font-semibold block leading-tight">
                    Outstanding Due
                  </span>
                  <span
                    className={`font-black font-mono text-xs sm:text-sm ${
                      effectiveOutstanding > 0
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    Rs. {effectiveOutstanding.toLocaleString()}
                  </span>
                </div>
              </div>
            </div>

            {/* Filter Controls Tray (Scrolls cleanly with modal body) */}
            <div className="py-1 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            {/* Quick Filter Pills */}
            <div className="flex items-center gap-1 overflow-x-auto pb-0.5 no-scrollbar">
              {(
                [
                  { key: 'ALL', label: `All (${invoices.length})` },
                  {
                    key: 'DUE',
                    label: `Due (${invoices.filter((i) => Math.max(0, i.totalAmount - i.paidAmount) > 0).length})`,
                  },
                  {
                    key: 'PAID',
                    label: `Paid (${invoices.filter((i) => Math.max(0, i.totalAmount - i.paidAmount) <= 0).length})`,
                  },
                  {
                    key: 'RETURNS',
                    label: `Returns (${invoices.filter((i) => i.returns && i.returns.length > 0).length})`,
                  },
                  {
                    key: 'RECEIPTS',
                    label: `Full Payment History (${unifiedPaymentHistory.length})`,
                  },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setActiveFilter(tab.key)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                    activeFilter === tab.key
                      ? 'bg-slate-900 text-white dark:bg-white dark:text-zinc-900 shadow-xs'
                      : 'text-slate-500 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-white bg-slate-100 dark:bg-zinc-800'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Modal Search Input */}
            <div className="relative w-full sm:w-48">
              <Search className="absolute left-2.5 top-2.5 size-3.5 text-slate-400" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search #INV or date..."
                className="pl-8 pr-7 h-8 text-xs rounded-lg"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2 top-2 text-slate-400 hover:text-slate-600"
                >
                  <X className="size-3.5" />
                </button>
              )}
            </div>
          </div>

            {/* Invoices List Container (No nested scroll box — flows seamlessly inside unified modal scroll) */}
            <div className="space-y-2">
            {activeFilter === 'RECEIPTS' ? (
              <div className="space-y-3 pb-4">
                {/* Master Receipts Date Range Filter Bar */}
                <div className="p-3 rounded-2xl bg-slate-50 dark:bg-zinc-900/60 border border-slate-200/80 dark:border-zinc-800 space-y-2.5">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <span className="text-xs font-bold text-slate-800 dark:text-zinc-200 flex items-center gap-1.5">
                      <Receipt className="size-3.5 text-emerald-600 dark:text-emerald-400" />
                      <span>Full Payment History & Settlements</span>
                    </span>
                    <div className="flex items-center gap-1 flex-wrap">
                      {(
                        [
                          { key: 'ALL', label: 'All' },
                          { key: 'TODAY', label: 'Today' },
                          { key: 'WEEK', label: '7 Days' },
                          { key: 'MONTH', label: 'This Month' },
                          { key: '30DAYS', label: '30 Days' },
                        ] as const
                      ).map((p) => (
                        <button
                          key={p.key}
                          type="button"
                          onClick={() => handleApplyReceiptPreset(p.key)}
                          className="px-2 py-0.5 text-[10px] font-semibold rounded-md border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-slate-600 dark:text-zinc-300 hover:border-emerald-500 hover:text-emerald-600 cursor-pointer transition-colors"
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                    <div className="sm:col-span-5 flex items-center gap-1.5">
                      <span className="text-[10.5px] font-medium text-slate-500 dark:text-zinc-400 shrink-0">From:</span>
                      <DatePicker
                        date={parseDateString(receiptStartDate)}
                        onDateChange={(d) => setReceiptStartDate(formatDateToString(d))}
                        placeholder="Start date"
                        className="h-8 text-xs bg-white dark:bg-zinc-950 rounded-lg flex-1"
                      />
                    </div>
                    <div className="sm:col-span-5 flex items-center gap-1.5">
                      <span className="text-[10.5px] font-medium text-slate-500 dark:text-zinc-400 shrink-0">To:</span>
                      <DatePicker
                        date={parseDateString(receiptEndDate)}
                        onDateChange={(d) => setReceiptEndDate(formatDateToString(d))}
                        placeholder="End date"
                        className="h-8 text-xs bg-white dark:bg-zinc-950 rounded-lg flex-1"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <Button
                        type="button"
                        size="sm"
                        onClick={fetchMasterReceipts}
                        disabled={loadingReceipts}
                        className="w-full h-8 px-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg cursor-pointer shrink-0"
                      >
                        {loadingReceipts ? <Loader2 className="size-3 animate-spin" /> : 'Filter'}
                      </Button>
                    </div>
                  </div>
                </div>

                {/* Unified Full Payment History Cards List */}
                {loadingReceipts ? (
                  <div className="py-12 flex flex-col items-center justify-center gap-2">
                    <Loader2 className="size-7 animate-spin text-emerald-500" />
                    <p className="text-xs text-slate-500">Loading payment history...</p>
                  </div>
                ) : unifiedPaymentHistory.length === 0 ? (
                  <div className="py-12 text-center border border-dashed border-slate-200 dark:border-zinc-800 rounded-2xl p-6">
                    <Receipt className="size-9 text-slate-400 mx-auto mb-2 opacity-50" />
                    <h4 className="text-sm font-bold text-slate-700 dark:text-zinc-300">
                      No Payment History Found
                    </h4>
                    <p className="text-xs text-slate-400 mt-1 max-w-sm mx-auto">
                      No payment receipts or invoice settlements recorded for this customer in this date range.
                    </p>
                  </div>
                ) : (
                  unifiedPaymentHistory.map((receipt) => {
                    const rDate = new Date(receipt.receiptDate);
                    const formattedRDate = rDate.toISOString().split('T')[0];
                    const formattedRTime = rDate.toLocaleTimeString('en-US', {
                      hour: '2-digit',
                      minute: '2-digit',
                      hour12: true,
                    });
                    const isExpanded = expandedReceiptId === receipt.id;

                    return (
                      <div
                        key={receipt.id}
                        className="rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/50 p-3.5 sm:p-4 shadow-xs transition-all hover:border-emerald-300 dark:hover:border-emerald-800/80"
                      >
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="space-y-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-mono text-xs sm:text-sm font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                                <Receipt className="size-3.5" />
                                <span>{receipt.receiptNumber || `REC-${receipt.id}`}</span>
                              </span>
                              <span className="text-[9px] font-bold px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800">
                                {receipt.paymentMethod}
                              </span>
                              <span className="text-[9px] font-semibold px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 dark:bg-zinc-800 dark:text-zinc-300 border border-slate-200 dark:border-zinc-700">
                                {receipt.clearedInvoicesCount || receipt.payments.length} Bill(s) Settled
                              </span>
                            </div>

                            <div className="flex items-center gap-3 text-[11px] text-slate-500 dark:text-zinc-400 flex-wrap">
                              <span className="flex items-center gap-1">
                                <Calendar className="size-3 text-slate-400" /> {formattedRDate}
                              </span>
                              <span className="flex items-center gap-1">
                                <Clock className="size-3 text-slate-400" /> {formattedRTime}
                              </span>
                              {receipt.reference && (
                                <span className="text-slate-600 dark:text-zinc-300 italic">
                                  Ref: {receipt.reference}
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center justify-between sm:justify-end gap-3 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-200 dark:border-zinc-800">
                            <div className="text-right">
                              <span className="text-[10px] text-slate-400 uppercase font-semibold block leading-tight">
                                Full Payment Amount
                              </span>
                              <span className="text-base sm:text-lg font-extrabold font-mono text-emerald-600 dark:text-emerald-400">
                                Rs. {Number(receipt.totalAmount).toLocaleString('en-LK', { minimumFractionDigits: 2 })}
                              </span>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                                                            <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                  printConsolidatedChequeReceipt80mm({
                                    ...receipt,
                                    customer: {
                                      name: customer?.name,
                                      phone: customer?.phone,
                                      address: customer?.address,
                                      outstandingBalance: customer?.outstandingBalance,
                                    },
                                  });
                                }}
                                className="h-8 px-2.5 text-xs text-emerald-700 hover:text-emerald-800 dark:text-emerald-400 dark:hover:text-emerald-300 inline-flex items-center gap-1 border-emerald-300 dark:border-emerald-700/60 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 cursor-pointer transition-colors shadow-2xs"
                                title="Print 80mm Thermal Receipt"
                              >
                                <Printer className="size-3.5" />
                                <span className="text-[11px] font-semibold hidden sm:inline">Print 80mm Receipt</span>
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => setExpandedReceiptId(isExpanded ? null : receipt.id)}
                                className="h-8 px-2.5 text-xs text-slate-600 hover:text-slate-900 dark:text-zinc-300 dark:hover:text-white inline-flex items-center gap-1 border-slate-200 dark:border-zinc-700 hover:border-emerald-400 cursor-pointer transition-colors shadow-2xs"
                                title={isExpanded ? 'Hide Breakdown' : 'View Cleared Bills'}
                              >
                                <span className="text-[11px] font-medium hidden sm:inline">
                                  {isExpanded ? 'Hide Details' : 'Details'}
                                </span>
                                {isExpanded ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
                              </Button>
                            </div>
                          </div>
                        </div>

                        {/* Cleared past bills breakdown */}
                        {isExpanded && (
                          <div className="mt-3 pt-3 border-t border-slate-200/80 dark:border-zinc-800/80 space-y-2">
                            <div className="text-xs font-bold text-slate-700 dark:text-zinc-300 flex items-center justify-between">
                              <span>Cleared Invoices Breakdown ({receipt.payments.length} items)</span>
                              <span className="text-[10px] text-slate-400 font-mono">
                                Allocated Payment
                              </span>
                            </div>

                            <div className="rounded-xl border border-slate-200 dark:border-zinc-800 overflow-hidden bg-slate-50/50 dark:bg-zinc-950/40">
                              <table className="w-full text-xs text-left border-collapse font-mono">
                                <thead className="bg-slate-100/80 dark:bg-zinc-800/60 text-slate-500 dark:text-zinc-400 text-[10px] uppercase border-b border-slate-200 dark:border-zinc-800">
                                  <tr>
                                    <th className="py-1.5 px-2.5">Invoice #</th>
                                    <th className="py-1.5 px-2 text-right">Invoice Total</th>
                                    <th className="py-1.5 px-2 text-right">Settled In This Receipt</th>
                                    <th className="py-1.5 px-2.5 text-right">Status</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100 dark:divide-zinc-800/60">
                                  {receipt.payments.map((p) => (
                                    <tr key={p.id} className="hover:bg-slate-100/50 dark:hover:bg-zinc-800/30">
                                      <td className="py-1.5 px-2.5 font-bold text-slate-900 dark:text-white">
                                        {p.invoiceNumber}
                                      </td>
                                      <td className="py-1.5 px-2 text-right text-slate-600 dark:text-zinc-400">
                                        Rs. {Number(p.invoiceTotal).toLocaleString('en-LK', { minimumFractionDigits: 2 })}
                                      </td>
                                      <td className="py-1.5 px-2 text-right font-bold text-emerald-600 dark:text-emerald-400">
                                        - Rs. {Number(p.amount).toLocaleString('en-LK', { minimumFractionDigits: 2 })}
                                      </td>
                                      <td className="py-1.5 px-2.5 text-right">
                                        <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                                          {p.invoiceStatus}
                                        </span>
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            ) : loading ? (
              <div className="py-16 text-center">
                <Loader2 className="size-7 animate-spin mx-auto text-emerald-500 mb-2" />
                <p className="text-xs text-slate-400">Loading complete invoice history...</p>
              </div>
            ) : filteredInvoices.length === 0 ? (
              <div className="py-14 px-4 text-center border border-dashed border-slate-200 dark:border-zinc-800 rounded-2xl bg-slate-50/50 dark:bg-zinc-900/40">
                <FileText className="size-10 text-slate-300 dark:text-zinc-600 mx-auto mb-2.5" />
                <h4 className="text-sm font-bold text-slate-700 dark:text-zinc-300">
                  {invoices.length === 0
                    ? 'No Invoice Records Found'
                    : 'No Invoices Matching Filter'}
                </h4>
                <p className="text-xs text-slate-400 dark:text-zinc-500 mt-1 max-w-sm mx-auto">
                  {invoices.length === 0
                    ? `Customer "${customer?.name}" does not have any recorded invoices yet. Invoices created via POS will automatically appear here.`
                    : 'Try adjusting your search query or filter selection to view customer records.'}
                </p>
              </div>
            ) : (
              filteredInvoices.map((inv) => {
                const creditDue = Math.max(0, Number(inv.totalAmount || 0) - Number(inv.paidAmount || 0));
                const hasReturns = Array.isArray(inv.returns) && inv.returns.length > 0;
                const ageInfo = getInvoiceAgeInfo(inv.createdAt);

                // Extract Cheque Data tied to this invoice
                const invCheques: Array<{
                  chequeNumber: string;
                  bankName: string;
                  chequeDate: string;
                  statusLabel: string;
                }> = [];

                if (Array.isArray(inv.payments)) {
                  inv.payments.forEach((p) => {
                    if (String(p.method).toUpperCase() === 'CHEQUE') {
                      let chqNo = '-';
                      let bName = '-';
                      if (p.reference) {
                        const mNum = /Cheque\s*#?([^\s(]+)/i.exec(p.reference);
                        if (mNum) chqNo = mNum[1];
                        else chqNo = p.reference.replace(/\s*\[Edit:.*?\]$/, '').slice(0, 25);
                        const mBank = /\(([^)]+)\)/.exec(p.reference);
                        if (mBank) bName = mBank[1];
                      }
                      const chqDateStr = p.chequeDate ? String(p.chequeDate).split('T')[0] : String(p.createdAt).split('T')[0];
                      const st = p.chequeStatus || 'PENDING';
                      invCheques.push({
                        chequeNumber: chqNo,
                        bankName: bName,
                        chequeDate: chqDateStr,
                        statusLabel: st === 'CLEARED' ? 'REALIZED' : st === 'BOUNCED' ? 'RETURNED' : st,
                      });
                    }
                  });
                }

                if (invCheques.length === 0 && Array.isArray(inv.cheques)) {
                  inv.cheques.forEach((c: any) => {
                    invCheques.push({
                      chequeNumber: c.chequeNumber || '-',
                      bankName: c.bankName || '-',
                      chequeDate: c.chequeDate ? String(c.chequeDate).split('T')[0] : String(inv.createdAt).split('T')[0],
                      statusLabel: (c.status === 'CLEARED' || c.status === 'REALIZED') ? 'REALIZED' : (c.status === 'BOUNCED' ? 'RETURNED' : (c.status || 'PENDING')),
                    });
                  });
                }

                if (invCheques.length === 0 && String(inv.paymentMethod).toUpperCase() === 'CHEQUE') {
                  invCheques.push({
                    chequeNumber: 'Registered',
                    bankName: '-',
                    chequeDate: String(inv.createdAt).split('T')[0],
                    statusLabel: 'PENDING',
                  });
                }

                return (
                  <div
                    key={inv.id}
                    className="p-2.5 sm:p-3 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/90 hover:border-slate-300 dark:hover:border-zinc-700 transition-all shadow-2xs space-y-2"
                  >
                    {/* Top Row: Invoice #, Type, Date, Status */}
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-mono font-bold text-xs px-2 py-0.5 rounded bg-slate-100 dark:bg-zinc-800 text-slate-900 dark:text-white">
                          #INV{inv.id}
                        </span>
                        {/* Consolidated POS Print for all payments recorded on this invoice */}
                        {((inv.payments && inv.payments.length > 0) || Number(inv.paidAmount) > 0) && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handlePrintInvoiceConsolidatedReceipt(inv);
                            }}
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 transition-colors cursor-pointer shadow-2xs"
                            title="Print 80mm POS Receipt for all payments on this invoice"
                          >
                            <Printer className="size-2.5" />
                            <span>Print</span>
                          </button>
                        )}
                        <span
                          className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                            inv.source === 'POS_WHOLESALE'
                              ? 'bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300'
                              : 'bg-slate-100 text-slate-700 dark:bg-zinc-800 dark:text-zinc-300'
                          }`}
                        >
                          {inv.source === 'POS_WHOLESALE' ? 'Wholesale' : 'Retail'}
                        </span>
                        {hasReturns && (
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300 flex items-center gap-0.5">
                            <RotateCcw className="size-2.5" />
                            Returns ({inv.returns?.length})
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        <span className="text-[11px] text-slate-400 font-mono">
                          {inv.createdAt?.split('T')[0] || '-'}
                        </span>
                        <Badge
                          variant="outline"
                          className={`text-[10px] font-bold uppercase ${
                            inv.paymentMethod === 'CHEQUE' || invCheques.length > 0
                              ? 'border-amber-500 text-amber-600 bg-amber-500/10'
                              : inv.paymentMethod === 'CREDIT' || creditDue > 0
                              ? 'border-rose-500 text-rose-600 bg-rose-500/10'
                              : 'border-emerald-500 text-emerald-600 bg-emerald-500/10'
                          }`}
                        >
                          {inv.paymentMethod}
                        </Badge>
                      </div>
                    </div>

                    {/* Task 2: Prominent Cheque Identification Badge Strip on Invoice Card */}
                    {invCheques.length > 0 && (
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {invCheques.map((cq, idx) => (
                          <div
                            key={idx}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold border border-amber-500/40 bg-amber-500/10 text-amber-900 dark:text-amber-200 shadow-2xs"
                          >
                            <FileText className="size-3 text-amber-600 dark:text-amber-400" />
                            <span className="font-mono font-bold">
                              Chq #{String(cq.chequeNumber || '').replace(/^(?:(?:Chq|Cheque)\s*#?\s*)+/i, '').trim()}
                            </span>
                            {cq.bankName !== '-' && <span className="opacity-80">({cq.bankName})</span>}
                            <span className="text-[10px] opacity-75 font-mono">Due: {cq.chequeDate}</span>
                            <span
                              className={`px-1.5 py-0.2 rounded text-[9px] font-bold uppercase ${
                                cq.statusLabel === 'REALIZED'
                                  ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
                                  : cq.statusLabel === 'RETURNED' || cq.statusLabel === 'BOUNCED'
                                  ? 'bg-rose-500/20 text-rose-700 dark:text-rose-300 border border-rose-500/30'
                                  : 'bg-amber-500/25 text-amber-800 dark:text-amber-200 border border-amber-500/30'
                              }`}
                            >
                              {cq.statusLabel}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Middle Row: Financials + Inline Age Pill */}
                    <div className="grid grid-cols-3 gap-2 py-2 px-2.5 rounded-lg bg-slate-50 dark:bg-zinc-950/60 border border-slate-100 dark:border-zinc-800/60 text-xs">
                      <div>
                        <span className="text-[10px] text-slate-400 uppercase block">Bill Total</span>
                        <span className="font-mono font-bold text-slate-900 dark:text-white block">
                          Rs. {Number(inv.totalAmount).toLocaleString()}
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] text-slate-400 uppercase block">Paid Amount</span>
                        <span className="font-mono font-semibold text-emerald-600 block">
                          Rs. {Number(inv.paidAmount).toLocaleString()}
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] text-slate-400 uppercase block">Balance Due</span>
                        {creditDue > 0 ? (
                          <div className="flex flex-col sm:flex-row sm:items-center gap-1">
                            <span className="font-mono font-bold text-rose-600 dark:text-rose-400 block">
                              - Rs. {creditDue.toLocaleString()}
                            </span>
                            {/* Compact Inline Due Age Pill */}
                            <span
                              className={`inline-flex items-center px-1.5 py-0.2 rounded text-[10px] font-semibold tracking-tight w-fit ${ageInfo.badgeClassName}`}
                              title={`Issued ${ageInfo.days} days ago`}
                            >
                              {ageInfo.label}
                            </span>
                          </div>
                        ) : (
                          <span className="font-mono text-slate-400 block">Settled (Rs. 0.00)</span>
                        )}
                      </div>
                    </div>

                    {/* Task 1: Inline / Expandable Payment Settlement Audit History */}
                    {inv.payments && inv.payments.length > 0 && (
                      <div className="pt-1 border-t border-slate-100 dark:border-zinc-800/60">
                        <div className="flex items-center justify-between">
                          <button
                            type="button"
                            onClick={() => toggleInvoiceExpand(inv.id)}
                            className="text-[11px] font-semibold text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white flex items-center gap-1 cursor-pointer transition-colors"
                          >
                            {expandedInvoices.has(inv.id) ? (
                              <ChevronUp className="size-3.5 text-slate-400" />
                            ) : (
                              <ChevronDown className="size-3.5 text-slate-400" />
                            )}
                            <span>Settlement Audit History</span>
                            <span className="px-1.5 py-0.2 text-[10px] rounded-full bg-slate-100 dark:bg-zinc-800 font-mono font-bold">
                              {inv.payments.length}
                            </span>
                          </button>
                          <span className="text-[10px] text-slate-400 font-mono">
                            Total Settled: Rs. {Number(inv.paidAmount).toLocaleString()}
                          </span>
                        </div>

                        {expandedInvoices.has(inv.id) && (
                          <div className="mt-2 space-y-1.5 bg-slate-50/80 dark:bg-zinc-950/70 p-2 sm:p-2.5 rounded-lg border border-slate-200/60 dark:border-zinc-800/80">
                            {inv.payments.map((p) => {
                              const mBadge = getMethodBadge(p.method);
                              const isChq = String(p.method).toUpperCase() === 'CHEQUE';
                              const chqStatus = p.chequeStatus || 'PENDING';
                              return (
                                <div
                                  key={p.id}
                                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2 rounded-md bg-white dark:bg-zinc-900 border border-slate-100 dark:border-zinc-800 text-xs shadow-2xs"
                                >
                                  <div className="flex items-center gap-2 flex-wrap min-w-0">
                                    <div className="flex items-center gap-1.5">
                                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold border flex items-center gap-1 ${mBadge.className}`}>
                                        {mBadge.icon}
                                        <span>{formatPaymentMethod(p.method)}</span>
                                      </span>
                                      <span className="font-mono font-bold text-slate-900 dark:text-white">
                                        Rs. {Number(p.amount).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                                      </span>
                                    </div>
                                    <span className="text-[11px] text-slate-400 font-mono">
                                      {new Date(p.createdAt).toLocaleDateString()} {new Date(p.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                    </span>
                                    {p.reference && (
                                      <span className="text-[11px] text-slate-600 dark:text-zinc-300 truncate max-w-[220px]" title={p.reference}>
                                        {p.reference}
                                      </span>
                                    )}
                                    {isChq && (
                                      <span
                                        className={`px-1.5 py-0.2 rounded text-[9px] font-bold uppercase ${
                                          chqStatus === 'CLEARED'
                                            ? 'bg-emerald-500/20 text-emerald-600 border border-emerald-500/30'
                                            : chqStatus === 'BOUNCED'
                                            ? 'bg-rose-500/20 text-rose-600 border border-rose-500/30'
                                            : 'bg-amber-500/20 text-amber-600 border border-amber-500/30'
                                        }`}
                                      >
                                        {chqStatus === 'CLEARED' ? 'REALIZED' : chqStatus === 'BOUNCED' ? 'RETURNED' : chqStatus}
                                      </span>
                                    )}
                                  </div>

                                  {/* Action triggers: Print Thermal Receipt, Edit Payment & Delete Payment (Locked for BOUNCED cheques) */}
                                  <div className="flex items-center gap-1 shrink-0 self-end sm:self-center">
                                    <button
                                      type="button"
                                      onClick={() => handlePrintPaymentReceipt(p, customer, `INV-${inv.id}`)}
                                      className="h-6 px-1.5 rounded hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 flex items-center gap-1 font-semibold text-[11px] cursor-pointer transition-colors"
                                      title="Print 80mm Thermal Receipt"
                                    >
                                      <Printer className="size-3" />
                                      <span>Print</span>
                                    </button>
                                    {isChq && chqStatus === 'BOUNCED' ? (
                                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 border border-rose-200/80 dark:border-rose-900/50">
                                        <Lock className="size-2.5" />
                                        <span>Returned • Locked</span>
                                      </span>
                                    ) : (
                                      <>
                                        <button
                                          type="button"
                                          onClick={() => handleInitiateEditPayment(p, inv.id)}
                                          className="h-6 px-1.5 rounded hover:bg-blue-50 dark:hover:bg-blue-950/40 text-blue-600 dark:text-blue-400 flex items-center gap-1 font-semibold text-[11px] cursor-pointer transition-colors"
                                          title="Edit / Adjust Payment Record"
                                        >
                                          <Pencil className="size-3" />
                                          <span>Edit</span>
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => setDeletingPayment(p)}
                                          className="h-6 px-1.5 rounded hover:bg-rose-50 dark:hover:bg-rose-950/40 text-rose-600 dark:text-rose-400 flex items-center gap-1 font-semibold text-[11px] cursor-pointer transition-colors"
                                          title="Void / Reverse Payment Record"
                                        >
                                          <Trash2 className="size-3" />
                                          <span>Void</span>
                                        </button>
                                      </>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Bottom Row: Actions */}
                    <div className="flex items-center justify-between pt-1 gap-2 text-xs">
                      <span className="text-[11px] text-slate-400 truncate max-w-[150px]">
                        {inv.items && inv.items.length > 0
                          ? `${inv.items.length} line item(s)`
                          : 'POS Checkout Order'}
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {/* WhatsApp Receipt / Return Credit Note Trigger */}
                        {customer?.phone && (
                          <button
                            type="button"
                            onClick={() => handleWhatsAppInvoice(inv, activeFilter === 'RETURNS')}
                            className="h-7 px-2 rounded-lg text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 border border-emerald-500/20 flex items-center gap-1 font-semibold text-[11px] cursor-pointer"
                            title={activeFilter === 'RETURNS' ? "WhatsApp Return Credit Note" : "WhatsApp Invoice Receipt"}
                          >
                            <MessageSquare className="size-3" />
                            <span>{activeFilter === 'RETURNS' ? "Credit Note" : "WhatsApp"}</span>
                          </button>
                        )}

                        {/* PDF Download Trigger */}
                        <button
                          type="button"
                          onClick={() => handleDownloadInvoicePdf(inv.id, activeFilter === 'RETURNS')}
                          disabled={downloadingId === inv.id}
                          className="h-7 px-2 rounded-lg text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/40 border border-blue-500/20 flex items-center gap-1 font-semibold text-[11px] cursor-pointer"
                          title={activeFilter === 'RETURNS' ? "Download Return Credit Note PDF" : "Download Invoice PDF"}
                        >
                          {downloadingId === inv.id ? (
                            <Loader2 className="size-3 animate-spin" />
                          ) : (
                            <Download className="size-3" />
                          )}
                          <span>{activeFilter === 'RETURNS' ? "Credit Note PDF" : "PDF"}</span>
                        </button>

                        {/* Quick Settle Trigger if due (Strictly excluded in Returns tab) */}
                        {activeFilter !== 'RETURNS' && creditDue > 0 && onOpenSettlement && customer && (
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onOpenSettlement(customer);
                            }}
                            className="h-7 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-1 font-semibold text-[11px] cursor-pointer shadow-xs"
                            title="Settle this invoice balance"
                          >
                            <Receipt className="size-3" />
                            <span>Settle Due</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Collapsible Upcoming & Realizable Cheques Section (Inside unified scroll body) */}
          {customerCheques.length > 0 && (
            <div className="rounded-xl border border-indigo-200 dark:border-indigo-500/30 bg-indigo-50/70 dark:bg-indigo-950/30 overflow-hidden transition-all">
              {/* Accordion Header Strip Trigger */}
              <button
                type="button"
                onClick={() => setIsChequesExpanded((prev) => !prev)}
                className="w-full px-3.5 sm:px-4 py-2.5 flex items-center justify-between gap-2.5 cursor-pointer pointer-events-auto select-none bg-transparent hover:bg-indigo-100/60 dark:hover:bg-indigo-900/40 transition-colors text-left"
                title="Click to expand/collapse upcoming customer cheques"
                aria-expanded={isChequesExpanded}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <div className="p-1 rounded-md bg-indigo-500/20 text-indigo-600 dark:text-indigo-400 shrink-0">
                    <FileText className="size-3.5" />
                  </div>
                  <span className="font-bold text-xs text-indigo-950 dark:text-indigo-100 truncate">
                    Upcoming / Realizable Cheques
                  </span>
                  <Badge
                    variant="outline"
                    className="text-[10px] font-bold border-indigo-500/40 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 shrink-0"
                  >
                    {customerCheques.filter((c) => c.statusLabel === 'PENDING' && c.status !== 'BOUNCED').length} Pending
                  </Badge>
                </div>

                <div className="flex items-center gap-2 sm:gap-3 shrink-0 text-xs">
                  <div className="hidden sm:flex items-center gap-2 text-[11px] font-mono">
                    <span className="text-slate-500 dark:text-zinc-400">Pending:</span>
                    <span className="font-bold text-indigo-600 dark:text-indigo-400">
                      Rs. {customerCheques.filter((c) => c.statusLabel === 'PENDING' && c.status !== 'BOUNCED').reduce((s, c) => s + c.amount, 0).toLocaleString()}
                    </span>
                    <span className="text-slate-300 dark:text-zinc-700">•</span>
                    <span className="text-slate-500 dark:text-zinc-400">Realized:</span>
                    <span className="font-bold text-emerald-600 dark:text-emerald-400">
                      Rs. {customerCheques.filter((c) => c.statusLabel === 'REALIZED').reduce((s, c) => s + c.amount, 0).toLocaleString()}
                    </span>
                  </div>
                  <div className="p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200 shrink-0">
                    {isChequesExpanded ? (
                      <ChevronUp className="size-4 transition-transform duration-200" />
                    ) : (
                      <ChevronDown className="size-4 transition-transform duration-200" />
                    )}
                  </div>
                </div>
              </button>

              {isChequesExpanded && (
                <div className="w-full p-2.5 space-y-2 border-t border-indigo-200/80 dark:border-indigo-500/30 bg-indigo-50/40 dark:bg-zinc-950/95">
                  {customerCheques.map((chq, i) => {
                    const isPending = chq.statusLabel === 'PENDING' && chq.status !== 'BOUNCED';
                    const isRealized = chq.statusLabel === 'REALIZED';
                    const isBounced = chq.statusLabel === 'RETURNED' || chq.status === 'BOUNCED';

                    return (
                      <div
                        key={chq.paymentId || `${chq.chequeNumber}-${i}`}
                        className="p-2.5 rounded-xl bg-white dark:bg-zinc-900 border border-indigo-100 dark:border-indigo-500/30 text-xs shadow-2xs hover:border-indigo-300 dark:hover:border-indigo-400/50 transition-colors space-y-2"
                      >
                        {/* Top row: Cheque #, Bank Name, Invoice reference & Status Badges */}
                        <div className="flex items-center justify-between gap-2 flex-wrap sm:flex-nowrap">
                          <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                            <span className="font-mono font-bold text-xs px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-500/40">
                              #{chq.chequeNumber}
                            </span>
                            <span className="font-semibold text-slate-900 dark:text-zinc-100 truncate max-w-[150px] sm:max-w-none">
                              {chq.bankName !== '-' ? chq.bankName : 'Bank Cheque'}
                            </span>
                            {chq.invoiceNumber && (
                              Array.isArray(chq.allocations) && chq.allocations.length > 1 ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const cardKey = `${chq.chequeGroupId || chq.chequeNumber}-${i}`;
                                    setExpandedChequeAllocations((prev) => ({
                                      ...prev,
                                      [cardKey]: !prev[cardKey],
                                    }));
                                  }}
                                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-500/15 border border-indigo-200 dark:border-indigo-500/30 text-[10px] text-indigo-700 dark:text-indigo-300 font-mono font-semibold hover:bg-indigo-100 cursor-pointer"
                                  title="Click to view per-invoice cheque allocation breakdown"
                                >
                                  <span>Bills: {chq.invoiceNumber}</span>
                                  {expandedChequeAllocations[`${chq.chequeGroupId || chq.chequeNumber}-${i}`] ? (
                                    <ChevronUp className="size-3 shrink-0" />
                                  ) : (
                                    <ChevronDown className="size-3 shrink-0" />
                                  )}
                                </button>
                              ) : (
                                <span className="text-[10px] text-slate-500 dark:text-zinc-400 font-mono">
                                  for {chq.invoiceNumber}
                                </span>
                              )
                            )}
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                            {/* Due / Maturity Alert Badge */}
                            {isPending && (
                              <span
                                className={`font-semibold text-[10px] px-1.5 py-0.5 rounded border ${
                                  chq.maturityAlert === 'OVERDUE'
                                    ? 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/70 dark:text-rose-300 dark:border-rose-800'
                                    : chq.maturityAlert === 'DUE_THIS_WEEK'
                                    ? 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/70 dark:text-amber-300 dark:border-amber-800'
                                    : 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/70 dark:text-indigo-300 dark:border-indigo-800'
                                }`}
                              >
                                {chq.maturityAlert === 'OVERDUE'
                                  ? 'Overdue'
                                  : chq.maturityAlert === 'DUE_THIS_WEEK'
                                  ? 'Due This Week'
                                  : 'Upcoming'}
                              </span>
                            )}
                            {/* Clearing Status Badge */}
                            <span
                              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold uppercase border ${
                                isRealized
                                  ? 'border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-500/10'
                                  : isBounced
                                  ? 'border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-400 bg-rose-50 dark:bg-rose-500/10'
                                  : 'border-indigo-200 dark:border-indigo-500/40 text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-500/15'
                              }`}
                            >
                              {isBounced && <Lock className="size-2.5" />}
                              <span>{isBounced ? 'Returned • Locked' : chq.statusLabel}</span>
                            </span>
                          </div>
                        </div>

                        {/* Bottom row: Maturity Date, Currency Amount & Realization Actions */}
                        <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100 dark:border-zinc-800/80 flex-wrap sm:flex-nowrap">
                          <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-zinc-400 font-mono">
                            <Calendar className="size-3 text-indigo-600 dark:text-indigo-400 shrink-0" />
                            <span>Maturity: <strong className="text-slate-800 dark:text-zinc-200">{chq.chequeDate}</strong></span>
                          </div>

                          <div className="flex items-center justify-between sm:justify-end gap-2 w-full sm:w-auto flex-wrap sm:flex-nowrap shrink-0">
                            <span className="font-mono font-bold text-slate-900 dark:text-white text-sm">
                              Rs. {chq.amount.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                            </span>

                            {chq.paymentId && isPending && (
                              <div className="flex items-center gap-1.5 flex-wrap sm:flex-nowrap">
                                <button
                                  type="button"
                                  onClick={() => handleUpdateChequeStatus(chq.paymentId!, 'CLEARED')}
                                  className="h-8 px-2.5 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer active:scale-95 transition-all shadow-2xs flex items-center gap-1.5"
                                  title="Mark Cheque as Realized"
                                >
                                  <CheckCircle2 className="size-3.5" />
                                  <span>Realize</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleOpenCancelReplace(chq)}
                                  className="h-8 px-2.5 text-xs font-semibold rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 dark:bg-rose-950/60 dark:hover:bg-rose-900/60 dark:text-rose-300 dark:border-rose-800/80 cursor-pointer active:scale-95 transition-all shadow-2xs flex items-center gap-1.5"
                                  title="Mark Cheque as Returned or Issue Replacement"
                                >
                                  <RotateCcw className="size-3.5" />
                                  <span>Return / Replace</span>
                                </button>
                              </div>
                            )}
                          </div>
                        </div>

                        {Array.isArray(chq.allocations) &&
                          chq.allocations.length > 1 &&
                          expandedChequeAllocations[`${chq.chequeGroupId || chq.chequeNumber}-${i}`] && (
                            <div className="p-2 rounded-lg bg-indigo-50/50 dark:bg-indigo-950/30 border border-indigo-200/70 dark:border-indigo-800/50 space-y-1 text-[11px] font-mono">
                              <div className="text-[10px] font-bold uppercase text-indigo-700 dark:text-indigo-300">
                                Per-Invoice Allocation ({chq.allocations.length} Bills)
                              </div>
                              {chq.allocations.map((alloc, aIdx) => (
                                <div key={alloc.paymentId || `${alloc.orderId}-${aIdx}`} className="flex items-center justify-between gap-2">
                                  <span className="text-slate-700 dark:text-zinc-300">#{alloc.invoiceNumber}</span>
                                  <span className="font-semibold text-slate-900 dark:text-zinc-100">
                                    Rs. {alloc.amount.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}

                        {chq.chequeDescription && (
                          <div
                            className={`text-[11px] px-2.5 py-1.5 rounded-lg border ${
                              isBounced
                                ? 'bg-rose-50/70 dark:bg-rose-950/30 border-rose-200/80 dark:border-rose-900/50 text-rose-800 dark:text-rose-200'
                                : 'bg-slate-50 dark:bg-zinc-950/60 border-slate-200/80 dark:border-zinc-800 text-slate-600 dark:text-zinc-300'
                            }`}
                          >
                            {chq.chequeDescription}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
          </div>

          {/* Modal Footer - Compact Fixed Bottom */}
          <div className="shrink-0 p-3 sm:p-4 border-t border-slate-100 dark:border-zinc-800 bg-white dark:bg-zinc-950 flex items-center justify-between gap-2">
            <Button variant="outline" size="sm" onClick={onClose} className="h-8 text-xs">
              Close
            </Button>

            <div className="flex items-center gap-2">
              {/* Settle Due action is strictly excluded in the Returns tab */}
              {activeFilter !== 'RETURNS' && effectiveOutstanding > 0 && onOpenSettlement && customer && (
                <Button
                  size="sm"
                  onClick={() => {
                    onClose();
                    onOpenSettlement(customer);
                  }}
                  className="h-8 text-xs gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold cursor-pointer shadow-xs"
                >
                  <Receipt className="size-3.5" />
                  Settle Customer Dues (Rs. {effectiveOutstanding.toLocaleString()})
                </Button>
              )}
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Edit Payment Dialog */}
      {editingPayment && (
        <Dialog open={!!editingPayment} onOpenChange={(open) => !open && setEditingPayment(null)}>
          <DialogContent
            onCloseAutoFocus={(e) => e.preventDefault()}
            className="w-full max-w-md p-5 rounded-2xl bg-white dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 shadow-2xl"
          >
            <DialogHeader>
              <DialogTitle className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Pencil className="size-4 text-blue-500" />
                <span>Adjust Payment Record</span>
              </DialogTitle>
              <DialogDescription className="text-xs text-slate-500 dark:text-zinc-400">
                Authorized adjustments automatically synchronize invoice paid amount and customer debt.
              </DialogDescription>
            </DialogHeader>

            <form onSubmit={handleSaveEditPayment} className="space-y-3.5 py-2">
              {(String(editingPayment.method || '').toUpperCase() === 'RETURN_CREDIT' ||
                editMethod === 'RETURN_CREDIT') &&
                editSourceOrderId && (
                  <div className="p-2.5 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800/70 space-y-1.5">
                    <label className="text-xs font-bold text-indigo-800 dark:text-indigo-300 block">
                      Applied Invoice (Reassign Return Credit)
                    </label>
                    <SearchableSelect
                      options={invoices
                        .filter((inv) => {
                          const isCurr = inv.id === editSourceOrderId;
                          const isCancelled = String(inv.status || '').toUpperCase() === 'CANCELLED';
                          const isRet = Boolean((inv as any).isReturnBill) || Number(inv.totalAmount) < 0;
                          const due = Math.max(0, Number(inv.totalAmount || 0) - Number(inv.paidAmount || 0));
                          return isCurr || (!isCancelled && !isRet && due > 0.01);
                        })
                        .map((inv) => {
                          const isCurr = inv.id === editSourceOrderId;
                          const due = Math.max(0, Number(inv.totalAmount || 0) - Number(inv.paidAmount || 0));
                          const dateStr = inv.createdAt ? new Date(inv.createdAt).toISOString().split('T')[0] : '';
                          const invLabel = inv.invoiceNumber || `INV${inv.id}`;
                          return {
                            value: String(inv.id),
                            label: isCurr
                              ? `#${invLabel} (Current) • ${dateStr} • Due: Rs. ${due.toLocaleString()}`
                              : `#${invLabel} • ${dateStr} • Due: Rs. ${due.toLocaleString()}`,
                            keywords: `${invLabel} INV${inv.id} ${inv.id} ${dateStr}`,
                          };
                        })}
                      value={editTargetOrderId}
                      onValueChange={(val) => setEditTargetOrderId(val)}
                      placeholder="Select invoice..."
                      searchPlaceholder="Search invoice #..."
                      usePortal={true}
                      side="bottom"
                      className="h-9 py-0 text-xs flex items-center bg-white dark:bg-zinc-950"
                    />
                    <p className="text-[10.5px] text-indigo-700/80 dark:text-indigo-300/80 leading-snug">
                      Moves this return credit to another unpaid invoice without modifying stock or total customer due.
                    </p>
                  </div>
                )}
              <div>
                <label className="text-xs font-semibold text-slate-700 dark:text-zinc-300 block mb-1">
                  Payment Amount (Rs.) *
                </label>
                <Input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  value={editAmount}
                  onChange={(e) => setEditAmount(e.target.value)}
                  placeholder="0.00"
                  className="h-9 text-sm font-mono font-bold border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-slate-900 dark:text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5 items-end">
                <div>
                  <label className="text-xs font-semibold text-slate-700 dark:text-zinc-300 block mb-1">
                    Payment Method
                  </label>
                  <SearchableSelect
                    options={
                      editMethod === 'RETURN_CREDIT'
                        ? [...PAYMENT_METHOD_OPTIONS, { value: 'RETURN_CREDIT', label: 'Return Credit' }]
                        : PAYMENT_METHOD_OPTIONS
                    }
                    value={editMethod}
                    onValueChange={(val) => setEditMethod(val)}
                    placeholder="Select method..."
                    usePortal={true}
                    side="bottom"
                    className="h-9 py-0 text-xs flex items-center"
                  />
                </div>

                <div>
                  <label className="text-xs font-semibold text-slate-700 dark:text-zinc-300 block mb-1">
                    {editMethod === 'CHEQUE' ? 'Date Received (Payment Date)' : 'Payment Date'}
                  </label>
                  <DatePicker
                    date={parseDateToObj(editDate)}
                    onDateChange={(d) => setEditDate(formatDateToYMD(d))}
                    placeholder="Select payment date"
                    className="h-9 text-xs border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 flex items-center"
                  />
                </div>
              </div>

              {editMethod === 'CHEQUE' && editDate && editDate > formatDateToString(new Date()) && (
                <div className="p-2 rounded-lg border border-amber-300 dark:border-amber-700/70 bg-amber-50 dark:bg-amber-950/30 text-[11px] text-amber-800 dark:text-amber-300 flex items-start gap-1.5">
                  <AlertCircle className="size-3.5 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                  <span>
                    <strong>Payment/Received Date is in the future</strong> — did you mean to enter this in <strong>Cheque Maturity Date</strong>?
                  </span>
                </div>
              )}

              {/* Conditional Cheque Fields */}
              {editMethod === 'CHEQUE' && (
                <div className="p-3 rounded-xl border border-indigo-500/20 dark:border-indigo-500/30 bg-indigo-50/40 dark:bg-indigo-950/20 space-y-2.5">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-indigo-700 dark:text-indigo-300">
                    <FileText className="size-3.5" />
                    <span>Cheque Particulars &amp; Clearing</span>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-slate-600 dark:text-zinc-400 block mb-1">
                      Cheque Number *
                    </label>
                    <Input
                      type="text"
                      value={editChequeNumber}
                      onChange={(e) => setEditChequeNumber(e.target.value)}
                      placeholder="e.g. CHQ-994821"
                      className="h-9 text-xs font-mono border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-slate-900 dark:text-white"
                    />
                  </div>

                  {/* Dual Bank & Town Combobox Selectors */}
                  <ChequeBankTownSelect
                    value={editBankName}
                    bank={editBank}
                    town={editTown}
                    onBankChange={(newBank) => {
                      setEditBank(newBank);
                      const combined = formatBankAndTown(newBank, editTown);
                      setEditBankName(combined);
                    }}
                    onTownChange={(newTown) => {
                      setEditTown(newTown);
                      const combined = formatBankAndTown(editBank, newTown);
                      setEditBankName(combined);
                    }}
                    onChange={(combined) => {
                      setEditBankName(combined);
                      const s = splitBankAndTown(combined);
                      setEditBank(s.bank);
                      setEditTown(s.town);
                    }}
                    size="sm"
                  />

                  <div className="grid grid-cols-2 gap-2.5 items-end">
                    <div>
                      <label className="text-[11px] font-semibold text-slate-600 dark:text-zinc-400 block mb-1">
                        Cheque Maturity Date (Due Date) <span className="text-rose-500">*</span>
                      </label>
                      <DatePicker
                        date={parseDateToObj(editChequeDate)}
                        onDateChange={(d) => setEditChequeDate(formatDateToYMD(d))}
                        placeholder="Select maturity date"
                        className={`h-9 text-xs bg-white dark:bg-zinc-950 flex items-center ${
                          !editChequeDate
                            ? 'border-rose-300 dark:border-rose-700'
                            : 'border-slate-200 dark:border-zinc-800'
                        }`}
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-semibold text-slate-600 dark:text-zinc-400 block mb-1">
                        Clearing Status
                      </label>
                      <SearchableSelect
                        options={CLEARING_STATUS_OPTIONS}
                        value={editChequeStatus}
                        onValueChange={(val) => setEditChequeStatus(val)}
                        placeholder="Select status..."
                        usePortal={true}
                        side="bottom"
                        className="h-9 py-0 text-xs flex items-center"
                      />
                    </div>
                  </div>
                </div>
              )}

              {editMethod !== 'CHEQUE' && (
                <div>
                  <label className="text-xs font-semibold text-slate-700 dark:text-zinc-300 block mb-1">
                    Reference / Slip / Approval Code
                  </label>
                  <Input
                    type="text"
                    value={editReference}
                    onChange={(e) => setEditReference(e.target.value)}
                    placeholder="e.g. Card Approval Code or Slip Ref"
                    className="h-9 text-xs border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-slate-900 dark:text-white"
                  />
                </div>
              )}

              <div>
                <label className="text-xs font-semibold text-slate-700 dark:text-zinc-300 block mb-1">
                  Audit Reason / Note (Optional)
                </label>
                <Input
                  type="text"
                  value={editNote}
                  onChange={(e) => setEditNote(e.target.value)}
                  placeholder="Reason for adjusting payment"
                  className="h-9 text-xs border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-slate-900 dark:text-white"
                />
              </div>

              <DialogFooter className="pt-2 gap-2 sm:gap-0">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setEditingPayment(null)}
                  disabled={isSubmittingEdit}
                  className="h-8 text-xs border-slate-200 dark:border-zinc-800 text-slate-700 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800"
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  disabled={isSubmittingEdit}
                  className="h-8 text-xs bg-blue-600 hover:bg-blue-700 text-white font-semibold"
                >
                  {isSubmittingEdit ? (
                    <>
                      <Loader2 className="size-3.5 animate-spin mr-1" />
                      Updating...
                    </>
                  ) : (
                    'Save Adjustments'
                  )}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}

      {/* Void / Delete Payment Confirmation Dialog */}
      {deletingPayment && (
        <Dialog open={!!deletingPayment} onOpenChange={(open) => !open && setDeletingPayment(null)}>
          <DialogContent className="w-full max-w-sm p-5 rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 shadow-2xl">
            <DialogHeader>
              <DialogTitle className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <AlertTriangle className="size-4 text-rose-500" />
                <span>Void Payment Record?</span>
              </DialogTitle>
              <DialogDescription className="text-xs text-slate-500 dark:text-zinc-400">
                Are you sure you want to void this payment of{' '}
                <strong className="text-slate-900 dark:text-white font-mono">
                  Rs. {Number(deletingPayment.amount).toFixed(2)}
                </strong>
                ? This will restore the balance due on the invoice and increase the customer's outstanding debt.
              </DialogDescription>
            </DialogHeader>

            <DialogFooter className="pt-3 gap-2 sm:gap-0">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setDeletingPayment(null)}
                disabled={isSubmittingDelete}
                className="h-8 text-xs"
              >
                Cancel
              </Button>
              <Button
                size="sm"
                onClick={handleConfirmDeletePayment}
                disabled={isSubmittingDelete}
                className="h-8 text-xs bg-rose-600 hover:bg-rose-700 text-white font-semibold"
              >
                {isSubmittingDelete ? (
                  <>
                    <Loader2 className="size-3.5 animate-spin mr-1" />
                    Voiding...
                  </>
                ) : (
                  'Confirm Void'
                )}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {/* Bounce & Replace Cheque Dialog */}
      {replaceTargetCheque && (
        <Dialog open={!!replaceTargetCheque} onOpenChange={(open) => !open && setReplaceTargetCheque(null)}>
          <DialogContent className="w-full max-w-md p-5 rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 shadow-2xl">
            <DialogHeader>
              <DialogTitle className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <AlertTriangle className="size-4 text-rose-500" />
                <span>Bounce / Replace Cheque #{replaceTargetCheque.chequeNumber}</span>
              </DialogTitle>
              <DialogDescription className="text-xs text-slate-500 dark:text-zinc-400">
                Mark this cheque as returned or cancelled, and optionally register a replacement cheque immediately.
              </DialogDescription>
            </DialogHeader>

            <form onSubmit={handleSubmitCancelReplace} className="space-y-3.5 py-2 text-xs">
              {/* Target Cheque Summary */}
              <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-900 dark:text-rose-200 flex items-center justify-between">
                <div>
                  <span className="font-bold">Cheque #{replaceTargetCheque.chequeNumber}</span>
                  <span className="block text-[11px] opacity-80">
                    {replaceTargetCheque.bankName !== '-' ? replaceTargetCheque.bankName : 'Bank Cheque'} • Maturity: {replaceTargetCheque.chequeDate || 'N/A'}
                  </span>
                </div>
                <span className="font-mono font-bold text-sm">
                  Rs. {replaceTargetCheque.amount.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                </span>
              </div>

              {/* Cancellation Reason */}
              <div>
                <label className="font-semibold text-slate-700 dark:text-zinc-300 block mb-1">
                  Cancellation / Bounce Reason *
                </label>
                <Input
                  required
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  placeholder="e.g. Insufficient funds, signature mismatch, stopped payment"
                  className="h-8 text-xs"
                />
              </div>

              {/* Replacement Checkbox Option */}
              <div className="pt-2 border-t border-slate-100 dark:border-zinc-800">
                <label className="flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={issueReplacement}
                    onChange={(e) => setIssueReplacement(e.target.checked)}
                    className="size-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                  />
                  <span className="font-bold text-slate-800 dark:text-zinc-200">
                    Issue Replacement Cheque Now
                  </span>
                </label>
                <p className="text-[11px] text-slate-400 mt-0.5 ml-6">
                  {issueReplacement
                    ? 'Records new cheque details and recalculates invoice balance atomically.'
                    : 'Invoice paid amount will be reduced by this cheque amount immediately.'}
                </p>
              </div>

              {/* Replacement Cheque Fields */}
              {issueReplacement && (
                <div className="p-3 rounded-xl border border-blue-500/30 bg-blue-500/5 dark:bg-blue-950/20 space-y-2.5">
                  <div className="space-y-2">
                    <div>
                      <label className="text-[11px] font-semibold text-slate-700 dark:text-zinc-300 block mb-1">
                        New Cheque # *
                      </label>
                      <Input
                        required
                        value={replacementChequeNumber}
                        onChange={(e) => setReplacementChequeNumber(e.target.value)}
                        placeholder="e.g. 987654"
                        className="h-8 text-xs font-mono"
                      />
                    </div>
                    {/* Dual Bank Name and Town / Branch Combobox */}
                    <ChequeBankTownSelect
                      value={replacementBankName}
                      onChange={setReplacementBankName}
                      size="sm"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="text-[11px] font-semibold text-slate-700 dark:text-zinc-300 block mb-1">
                        New Amount (Rs.) *
                      </label>
                      <Input
                        type="number"
                        step="0.01"
                        min="0.01"
                        required
                        value={replacementAmount}
                        onChange={(e) => setReplacementAmount(e.target.value)}
                        placeholder="0.00"
                        className="h-8 text-xs font-mono font-bold"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-semibold text-slate-700 dark:text-zinc-300 block mb-1">
                        New Maturity Date *
                      </label>
                      <DatePicker
                        date={parseDateToObj(replacementDate)}
                        onDateChange={(d) => setReplacementDate(formatDateToYMD(d))}
                        placeholder="Select maturity date"
                        className="h-8 text-xs border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                      />
                    </div>
                  </div>
                </div>
              )}

              <DialogFooter className="pt-3 gap-2 sm:gap-0">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setReplaceTargetCheque(null)}
                  disabled={isSubmittingCancelReplace}
                  className="h-8 text-xs"
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  disabled={isSubmittingCancelReplace}
                  className={`h-8 text-xs font-semibold ${
                    issueReplacement
                      ? 'bg-blue-600 hover:bg-blue-700 text-white'
                      : 'bg-rose-600 hover:bg-rose-700 text-white'
                  }`}
                >
                  {isSubmittingCancelReplace ? (
                    <>
                      <Loader2 className="size-3.5 animate-spin mr-1" />
                      Processing...
                    </>
                  ) : issueReplacement ? (
                    'Confirm & Issue Replacement'
                  ) : (
                    'Confirm Cheque Bounce'
                  )}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}

      {/* In-App 3-Column Customer Account & PD Statement Preview Modal */}
      <CustomerPdStatementModal
        open={pdStatementModalOpen}
        onClose={() => setPdStatementModalOpen(false)}
        customerId={customer?.id ?? null}
        customerName={customer?.name}
      />

      {/* Hidden 80mm Thermal Receipt Layout for Settlements */}
      <PrintPaymentReceipt
        receipt={paymentReceiptToPrint}
        payments={consolidatedPaymentsToPrint}
        invoiceNumber={consolidatedReceiptMeta?.invoiceNumber}
        invoiceTotal={consolidatedReceiptMeta?.invoiceTotal}
        remainingBalance={consolidatedReceiptMeta?.remainingBalance}
        previousDue={consolidatedReceiptMeta?.previousDue}
        customerName={consolidatedReceiptMeta?.customerName || customer?.name}
        customerPhone={consolidatedReceiptMeta?.customerPhone || customer?.phone}
        customerCity={(consolidatedReceiptMeta?.customerCity || customer?.city) || undefined}
        customerAddress={(consolidatedReceiptMeta?.customerAddress || customer?.address) || undefined}
        receiptNumber={consolidatedReceiptMeta?.receiptNumber}
        date={consolidatedReceiptMeta?.date}
      />
    </>
  );
};

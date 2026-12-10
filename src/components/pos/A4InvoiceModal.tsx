import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '../ui/dialog';
import { Button } from '../ui/button';
import { Printer, FileDown, X, FileText, Loader2, MessageSquare, Receipt } from 'lucide-react';
import { toast } from 'react-toastify';
import { openWhatsAppChat, generateCustomerInvoiceWhatsAppMessage } from '../../utils/whatsapp';
import { formatCustomerAddressCity, resolveMatchedCustomer } from '../../utils/customerAddress';
import { print80mmThermalReceiptDirectly, getEffectivePrintFormat, type PrintFormat } from '../../utils/print';
import { generate80mmThermalReceiptHtml } from '../../utils/thermalReceipt';
import { parseSizeBreakdownJson, formatSizeBreakdownCompact } from '../../utils/sizeMatrix';
import { formatChequeStatusLabel } from '../../utils/chequeParser';
import { useAuth } from '../../contexts/AuthContext';

export interface InvoiceModalProps {
  open: boolean;
  onClose: () => void;
  order: any;
  autoPrint?: boolean;
  customers?: any[];
  matchedCustomer?: any;
  defaultFormat?: PrintFormat;
}

/**
 * Formats a timestamp into standard 'YYYY-MM-DD' representation (e.g., '2026-10-07')
 * using local system time with leading zero padding for standard alignment across print tables.
 */
const formatReturnDate = (dateInput: string | Date | undefined | null): string => {
  if (!dateInput) return '-';
  const d = new Date(dateInput);
  if (isNaN(d.getTime())) return '-';
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
};
const formatReturnDateTime = formatReturnDate;

/**
 * Normalizes cheque reference text by collapsing duplicated "Chq #" / "Cheque #" prefixes
 * (e.g., "Chq #Chq #549212" -> "Chq #549212").
 */
const sanitizeChequeReference = (rawRef?: string): string | undefined => {
  if (!rawRef) return undefined;
  return rawRef
    .replace(/\b(?:Chq|Cheque)\s*#\s*(?:(?:Chq|Cheque)\s*#\s*)+/gi, 'Chq #')
    .trim();
};

/**
 * Generates official A4 invoice HTML document for printing and preview iframe rendering.
 * Enforces responsive viewport styles and fixed table layouts for mobile screens (<=640px)
 * ensuring zero layout shifts, zero clipping, and 100% fit on mobile screens.
 */
export const generatePrintableInvoiceHtml = (
  order: any,
  matchedCustomer?: any,
  allCustomers?: any[]
): string => {
  if (!order) return '';
  const resolvedCust = resolveMatchedCustomer(order, matchedCustomer, allCustomers);
  const foundCustFromStore = Array.isArray(allCustomers) && (order?.customerId || order?.customer?.id)
    ? allCustomers.find((c) => Number(c.id) === Number(order.customerId || order.customer?.id))
    : null;
  const resolvedCustName = order.customerName || resolvedCust?.name || foundCustFromStore?.name || order.customer?.name || 'Walk-in Customer';
  const resolvedCustPhone = order.customerPhone || resolvedCust?.phone || foundCustFromStore?.phone || order.customer?.phone || '-';
  const resolvedCustAddr = formatCustomerAddressCity(order, resolvedCust || foundCustFromStore, allCustomers);

  const invoiceNo = `INV${order.id || String(Date.now()).slice(-4)}`;
    const dateStr = order.createdAt
      ? new Date(order.createdAt).toISOString().split('T')[0]
      : new Date().toISOString().split('T')[0];
    // Resolve tendered customer cash, change, and credit/balance due accurately
    const total = Number(order.totalAmount || 0);
    const tendered = order.tenderedAmount !== undefined 
      ? Number(order.tenderedAmount) 
      : Number(order.paidAmount || 0);

    // 1. Resolve active payment method label (CASH, CHEQUE, CARD, CREDIT)
    // Detect wholesale transactions cleanly
    const isWholesale = order.source === 'POS_WHOLESALE' || order.orderType === 'WHOLESALE';

    const isReturnBill = Boolean(order.isReturnBill === true || Number(order.totalAmount) < 0);
    const refundedCashAmount = Number(order.refundedCashAmount || 0);
    const creditApplied = Math.max(0, Math.abs(Number(order.totalAmount || 0)) - refundedCashAmount);
    const isCashRefundReturn = isReturnBill && refundedCashAmount > 0 && creditApplied <= 0;
    const trueReturnCreditApplied = creditApplied;
    const returnCreditApplied = creditApplied;

    const paymentMethodLabel = isCashRefundReturn
      ? 'CASH REFUND'
      : (order.paymentMethod
        ? order.paymentMethod.toUpperCase()
        : (isWholesale ? 'WHOLESALE CREDIT' : 'CASH'));

    const invoiceHeading = isReturnBill ? 'RETURN INVOICE' : (isWholesale ? 'WHOLESALE INVOICE' : 'INVOICE');

    const formatPaymentDateTime = (dateVal: any): string => {
      if (!dateVal) return '-';
      try {
        const d = new Date(dateVal);
        if (isNaN(d.getTime())) return '-';
        const year = d.getFullYear();
        const month = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        let hours = d.getHours();
        const minutes = String(d.getMinutes()).padStart(2, '0');
        const ampm = hours >= 12 ? 'PM' : 'AM';
        hours = hours % 12;
        hours = hours ? hours : 12;
        const strHours = String(hours).padStart(2, '0');
        return `${year}-${month}-${day} ${strHours}:${minutes} ${ampm}`;
      } catch {
        return '-';
      }
    };

    // Extract itemized payments from order.payments, splitPayments, or cheques
    interface PaymentHistoryEntry {
      dateTimeStr: string;
      method: string;
      amount: number;
      reference?: string;
      isReturned?: boolean;
      chequeDescription?: string;
    }
    const itemizedPayments: PaymentHistoryEntry[] = [];

    if (Array.isArray(order.payments) && order.payments.length > 0) {
      order.payments.forEach((p: any) => {
        const d = p.paymentDate || p.createdAt || order.createdAt;
        const dateStr = formatPaymentDateTime(d);
        const pMethod = String(p.method || 'CASH').toUpperCase();
        let ref = sanitizeChequeReference(
          p.reference || p.transactionId || (p.notes ? String(p.notes) : undefined)
        );
        if (pMethod === 'CHEQUE' && p.chequeDate) {
          const matDate = new Date(p.chequeDate).toISOString().slice(0, 10);
          if (ref && !ref.includes('Mat:')) {
            ref = `${ref} | Mat: ${matDate}`;
          } else if (!ref) {
            ref = `Mat: ${matDate}`;
          }
        }
        const chqStatusLabel = pMethod === 'CHEQUE' && p.chequeStatus ? formatChequeStatusLabel(p.chequeStatus) : '';
        const isReturned = pMethod === 'CHEQUE' && chqStatusLabel === 'RETURNED';
        const chqDesc = p.chequeDescription ? String(p.chequeDescription).trim() : '';
        if (isReturned) {
          ref = ref ? `${ref} [RETURNED]` : '[RETURNED]';
        }
        if (chqDesc) {
          ref = ref ? `${ref} — ${chqDesc}` : chqDesc;
        }
        itemizedPayments.push({
          dateTimeStr: dateStr,
          method: pMethod,
          amount: Number(p.amount) || 0,
          reference: ref,
          isReturned,
          chequeDescription: chqDesc || undefined,
        });
      });
    }

    if (itemizedPayments.length === 0 && Array.isArray(order.splitPayments) && order.splitPayments.length > 0) {
      order.splitPayments.forEach((s: any) => {
        const d = s.date || order.createdAt;
        const dateStr = formatPaymentDateTime(d);
        let ref = sanitizeChequeReference(s.reference || '') || '';
        if (String(s.method).toUpperCase() === 'CHEQUE') {
          const chq = String(s.chequeNumber || '').replace(/^(?:(?:Chq|Cheque)\s*#?\s*)+/i, '').trim();
          const bName = s.bankName || '';
          const mat = s.chequeDate ? new Date(s.chequeDate).toISOString().slice(0, 10) : '';
          ref = `Chq #${chq || 'N/A'}${bName ? ` | ${bName}` : ''}${mat ? ` | Mat: ${mat}` : ''}`;
        }
        itemizedPayments.push({
          dateTimeStr: dateStr,
          method: String(s.method || 'CASH').toUpperCase(),
          amount: Number(s.amount) || 0,
          reference: ref || undefined,
        });
      });
    }

    // ⭐ 2. World-Class Credit Ledger Synchronization: Prevents Double-Counting on Re-print
    // When paymentMethod is CREDIT and no upfront payment was received, paidAmount is strictly Rs. 0.00
    const rawPaid = Number(order.paidAmount);
    const paidAmount = (!isNaN(rawPaid))
      ? (paymentMethodLabel.includes('CREDIT') && itemizedPayments.length === 0 && rawPaid === 0 ? 0 : rawPaid)
      : (paymentMethodLabel.includes('CREDIT') ? 0 : Math.min(total, tendered));

    // If itemized payments are empty but paidAmount > 0 (e.g. direct cash sale), add entry
    if (itemizedPayments.length === 0 && paidAmount > 0) {
      const dStr = formatPaymentDateTime(order.createdAt);
      itemizedPayments.push({
        dateTimeStr: dStr,
        method: paymentMethodLabel.includes('CREDIT') ? 'CASH' : paymentMethodLabel,
        amount: paidAmount,
      });
    }

    const settledDue = Number(order.settledDueAmount || 0);
    const remainingChange = Math.max(0, Math.round((tendered - paidAmount - settledDue) * 100) / 100);
    const balanceDue = Math.max(0, Math.round((total - paidAmount) * 100) / 100);

    const isCreditOrder = paymentMethodLabel.includes('CREDIT') || balanceDue > 0;
    const currentBillCredit = isCreditOrder ? balanceDue : 0;
    
    // Total live balance recorded in database for this customer with store fallback
    const liveCustRecord = foundCustFromStore || matchedCustomer || resolvedCust;
    const rawOrderCustBal = order.customer?.outstandingBalance !== undefined ? Number(order.customer.outstandingBalance) : null;
    const rawLiveCustBal = liveCustRecord?.outstandingBalance !== undefined ? Number(liveCustRecord.outstandingBalance) : null;

    let authoritativeCustomerBalance = 0;
    if (isReturnBill) {
      if (rawLiveCustBal !== null && rawOrderCustBal !== null && rawLiveCustBal > rawOrderCustBal) {
        authoritativeCustomerBalance = rawLiveCustBal;
      } else if (rawOrderCustBal !== null) {
        authoritativeCustomerBalance = rawOrderCustBal;
      } else if (rawLiveCustBal !== null) {
        authoritativeCustomerBalance = rawLiveCustBal;
      }
    } else {
      authoritativeCustomerBalance = Number(
        order.customer?.outstandingBalance ??
        matchedCustomer?.outstandingBalance ??
        resolvedCust?.outstandingBalance ??
        foundCustFromStore?.outstandingBalance ??
        0
      );
    }

    const updatedBalance = Number(authoritativeCustomerBalance || 0);
    const liveCustomerBalance = updatedBalance;
    
    // When re-printing a saved order, the order's credit is ALREADY included in liveCustomerBalance.
    // Therefore, true prior debt is: live balance MINUS this invoice's credit PLUS any settled due amount.
    const truePreviousDue = Math.max(0, Math.round((liveCustomerBalance - currentBillCredit + settledDue) * 100) / 100);
    const hasCreditLedger = Boolean(order.customerId || order.customer?.id) && (truePreviousDue > 0.01 || settledDue > 0.01 || liveCustomerBalance > 0.01);
    
    // Cumulative total outstanding (Current Bill Credit + True Previous Due - Settled Due)
    const grandTotalCreditDue = Math.max(0, Math.round((currentBillCredit + truePreviousDue - settledDue) * 100) / 100);
    const updatedOutstandingBalance = updatedBalance;
    const prevDue = updatedBalance + creditApplied;
    const previousDueBeforeReturn = prevDue;

    // ⭐ 2. Resolve discount label dynamically based on effective discount percentage or flat mode
    const lineItemDiscountTotal = (order.items || []).reduce((sum: number, it: any) => sum + (Number(it.discountAmount ?? it.discount ?? 0)), 0);
    const discountAmount = Number(order.discountAmount ?? order.discount ?? 0);
    const billDiscountVal = discountAmount > lineItemDiscountTotal && (order.items?.some((i: any) => (i.discountAmount || i.discount) > 0))
      ? discountAmount - lineItemDiscountTotal
      : discountAmount;
    const subtotalVal = Number(order.subtotal || (total + discountAmount) || 0);
    
    const isPercentDiscount = order.discountType === 'PERCENT' || (!order.discountType && Number(order.discountRate) > 0);
    const rawDiscountVal = Number(order.discountValue ?? order.discountRate ?? 0);
    const computedPercent = subtotalVal > 0 ? (billDiscountVal / subtotalVal) * 100 : 0;
    const displayPercent = rawDiscountVal > 0 ? rawDiscountVal : Math.round(computedPercent * 10) / 10;

    let discountDisplay = 'Bill Discount (Rs.):';
    if (billDiscountVal > 0) {
      if (isPercentDiscount && displayPercent > 0) {
        discountDisplay = `Bill Discount (${displayPercent}%):`;
      } else {
        discountDisplay = 'Bill Discount (Rs.):';
      }
    }

    // Clean user note text and extract split payment breakdowns
    let displayNoteText = '';
    let splits: any[] = [];

    if (Array.isArray(order.splitPayments) && order.splitPayments.length > 0) {
      splits = order.splitPayments;
    }

    if (order.notes) {
      try {
        let current = order.notes;
        while (typeof current === 'string' && current.trim().startsWith('{')) {
          current = JSON.parse(current);
        }
        if (typeof current === 'object' && current !== null) {
          displayNoteText = current.userNotes || '';
          if (Array.isArray(current.splitPayments) && current.splitPayments.length > 0 && splits.length === 0) {
            splits = current.splitPayments;
          }
        } else {
          displayNoteText = String(current || '');
        }
      } catch {
        displayNoteText = typeof order.notes === 'string' && order.notes.trim().startsWith('{') ? '' : String(order.notes || '');
      }
    }

    if (typeof displayNoteText === 'string' && displayNoteText.trim().startsWith('{')) {
      displayNoteText = '';
    }

    if (!displayNoteText && typeof order.userNotes === 'string') {
      displayNoteText = order.userNotes;
    }

    // Extract return records for print preview
    let returnsList: any[] = [];
    if (Array.isArray(order.returns) && order.returns.length > 0) {
      returnsList = order.returns;
    } else if (order.notes) {
      try {
        let current = order.notes;
        while (typeof current === 'string' && current.trim().startsWith('{')) {
          current = JSON.parse(current);
        }
        if (typeof current === 'object' && current !== null && Array.isArray(current.returns)) {
          returnsList = current.returns;
        }
      } catch {}
    }

    // Consolidate duplicate return items occurring on the exact same date
    interface ConsolidatedReturnRow {
      returnDateStr: string;
      productName: string;
      variantName?: string;
      reason: string;
      totalQty: number;
      totalRefund: number;
    }

    const consolidatedReturnsMap = new Map<string, ConsolidatedReturnRow>();
    returnsList.forEach((ret: any) => {
      const returnDateStr = formatReturnDate(ret.returnDate || ret.createdAt || ret.date || order.createdAt);
      const retReason = (ret.reason || 'Return').trim();
      (ret.returnedItems || []).forEach((rit: any) => {
        const itemReason = (rit.reason || retReason).trim();
        const variantIdentifier = rit.variantId !== undefined && rit.variantId !== null
          ? String(rit.variantId)
          : (rit.sku || `${rit.productName || rit.name || 'Garment Item'}_${rit.variantName || ''}`);
        const groupKey = `${returnDateStr}_${variantIdentifier}_${itemReason}`;

        const qty = Number(rit.returnQty ?? rit.quantity ?? 1);
        const refundAmt = Number(rit.refundAmount ?? rit.amount ?? 0);

        if (consolidatedReturnsMap.has(groupKey)) {
          const existing = consolidatedReturnsMap.get(groupKey)!;
          existing.totalQty += qty;
          existing.totalRefund += refundAmt;
        } else {
          consolidatedReturnsMap.set(groupKey, {
            returnDateStr,
            productName: rit.productName || rit.name || 'Garment Item',
            variantName: rit.variantName || '',
            reason: itemReason,
            totalQty: qty,
            totalRefund: refundAmt,
          });
        }
      });
    });

    const consolidatedReturns = Array.from(consolidatedReturnsMap.values());
    const hasReturns = returnsList.length > 0 && consolidatedReturns.length > 0;
    let totalReturnRefund = returnsList.reduce((acc: number, r: any) => acc + (Number(r.totalReturnRefund) || 0), 0);
    if (totalReturnRefund === 0 && consolidatedReturns.length > 0) {
      totalReturnRefund = consolidatedReturns.reduce((acc, r) => acc + r.totalRefund, 0);
    }
    const originalBillTotal = order.originalTotalAmount !== undefined
      ? Number(order.originalTotalAmount)
      : (total + totalReturnRefund);

    // Complete Self-Contained A4 Printable Document (Modern Design Matched with Printer Safe Margins)
    const printableDoc = `
      <!DOCTYPE html>
      <html lang="en">
      <head>
        <meta charset="UTF-8">
        <title>${invoiceNo}</title>
        <style>
          /* ⭐ Continuous Roll / Tractor Feed: Auto-Height dynamically fitted to bill contents */
          @page {
            size: auto; /* Strips fixed page height so continuous paper feeds only to the end of bill */
            margin: 0mm 8mm 0mm 8mm; /* Zero top/bottom margins kill browser URL/footer and prevent trailing roll feed */
          }
          * {
            box-sizing: border-box;
            color: #000000 !important;
            background: transparent !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
            font-family: Arial, Helvetica, sans-serif !important;
          }
          html, body {
            margin: 0;
            padding: 0;
            background: #ffffff !important;
            font-size: 11.5px;
            line-height: 1.3;
            height: auto !important; /* Prevents stretching to full A4 page */
            width: 100%;
            overflow-x: hidden;
          }
          table {
            table-layout: fixed;
            width: 100%;
            word-break: break-word;
          }
          .invoice-container {
            width: 100%;
            max-width: 185mm;
            margin: 0 auto;
            padding: 8mm 0 6mm 0;
            /* Container එකට page-break avoid දැමීමෙන් දිග බිල් වල අත්සන් කැපී යයි; එම නිසා එය ඉවත් කරනු ලැබේ */
            height: auto !important;
          }
          
          /* Modern Header Layout */
          .header-section {
            display: flex;
            justify-content: space-between;
            align-items: center;
            margin-bottom: 8px;
          }
          .brand-area {
            display: flex;
            align-items: center;
            gap: 14px;
          }
          .logo {
            width: 82px;
            height: 82px;
            object-fit: contain;
            filter: grayscale(100%);
            flex-shrink: 0;
          }
          .brand-text-block {
            display: flex;
            flex-direction: column;
            justify-content: center;
          }
          .brand-name {
            font-size: 32px;
            font-weight: 900;
            letter-spacing: 2px;
            text-transform: uppercase;
            line-height: 1;
            margin: 0;
          }
          .brand-subtitle {
            font-size: 10px;
            font-weight: 800;
            letter-spacing: 2.5px;
            text-transform: uppercase;
            margin: 3px 0 4px 0;
            color: #111;
          }
          .contact-info {
            font-size: 10.5px;
            color: #222;
            line-height: 1.4;
          }
          .contact-info strong {
            font-weight: bold;
          }
          
          .invoice-title-area {
            text-align: right;
          }
          .invoice-title {
            font-size: 30px;
            font-weight: 300;
            letter-spacing: 4px;
            text-transform: uppercase;
            margin-bottom: 4px;
            line-height: 1;
          }
          .meta-table {
            margin-left: auto;
            border-collapse: collapse;
          }
          .meta-table td {
            padding: 2px 0 2px 10px;
            font-size: 11.5px;
            text-align: right;
            white-space: nowrap;
          }
          .meta-table td:first-child {
            font-weight: bold;
            text-transform: uppercase;
            font-size: 10.5px;
            color: #444;
          }

          /* Divider */
          .main-divider {
            border-top: 1.5px solid #000;
            margin: 8px 0 12px 0;
          }

          /* Customer Info */
          .customer-box {
            display: flex;
            justify-content: space-between;
            align-items: flex-start;
            margin-bottom: 14px;
          }
          .section-title {
            font-size: 10.5px;
            font-weight: bold;
            text-transform: uppercase;
            letter-spacing: 1px;
            border-bottom: 1.5px solid #000;
            display: inline-block;
            padding-bottom: 1px;
            margin-bottom: 4px;
          }
          .customer-details {
            font-size: 12px;
            line-height: 1.35;
          }
          .customer-name {
            font-size: 14px;
            font-weight: bold;
            margin-bottom: 2px;
          }

          /* Items Table: Perfectly Balanced Columns & Generous Gaps */
          .items-table {
            width: 100%;
            table-layout: fixed;
            border-collapse: collapse;
            margin-bottom: 14px;
          }
          .items-table th {
            border-top: 1.5px solid #000;
            border-bottom: 1.5px solid #000;
            padding: 7px 4px;
            font-size: 10.5px;
            font-weight: bold;
            text-transform: uppercase;
            letter-spacing: 0.5px;
          }
          .items-table tr {
            page-break-inside: avoid !important;
            break-inside: avoid !important;
          }
          .items-table td {
            padding: 6px 4px;
            border-bottom: 1px dashed #bbb;
            font-size: 11.5px;
            vertical-align: top;
            word-wrap: break-word;
          }
          .text-right { text-align: right !important; }
          .text-center { text-align: center !important; }
          .text-left { text-align: left !important; }
          .item-desc { font-weight: bold; font-size: 12px; display: block; }
          .item-meta {
            font-size: 10.5px;
            color: #444;
            display: block;
            margin-top: 2px;
            white-space: normal !important;
            word-break: break-word !important;
            overflow-wrap: break-word !important;
            line-height: 1.35;
          }

          /* ⭐ Unified Closing Block: Keeps Financial Summary & Signatures together on the same sheet */
          .invoice-closing-block {
            page-break-inside: avoid !important;
            break-inside: avoid !important;
            page-break-before: auto;
            margin-top: 10px;
            padding-top: 8px;
          }

          /* Summary Box */
          .summary-container {
            display: flex;
            justify-content: flex-end;
            margin-bottom: 8px;
          }
          .summary-table {
            width: 320px;
            table-layout: fixed;
            border-collapse: collapse;
          }
          .summary-table td {
            padding: 3px 0;
            font-size: 11.5px;
          }
          .summary-table .label {
            font-weight: bold;
            color: #000;
            width: 58%;
            text-align: left;
            vertical-align: top;
          }
          .summary-table .value {
            text-align: right;
            font-size: 12px;
            font-weight: bold;
            width: 42%;
            white-space: nowrap;
            vertical-align: top;
          }
          .summary-table .total-row td {
            border-top: 1.5px solid #000;
            border-bottom: 2px solid #000;
            font-size: 14.5px;
            font-weight: 900;
            padding: 5px 0;
          }
          .summary-table .total-row .value {
            font-size: 15.5px;
            font-weight: 900;
          }
          .summary-table .cumulative-row td {
            border-top: 1.5px solid #000;
            border-bottom: 2.5px solid #000;
            font-weight: 900;
            padding: 5px 0;
            font-size: 12.5px;
          }
          .summary-table .cumulative-row .value {
            font-size: 13.5px;
            font-weight: 900;
          }

          /* ⭐ Signatures: Generous vertical gap from totals and above signatures */
          .signatures {
            display: grid;
            grid-template-columns: repeat(4, 1fr);
            gap: 18px;
            margin-top: 55px; /* Ample physical signing room */
            margin-bottom: 22px;
            page-break-inside: avoid !important;
            break-inside: avoid !important;
          }
          .sig-line {
            border-top: 1.2px solid #000;
            text-align: center;
            padding-top: 6px;
            font-size: 9.5px;
            font-weight: bold;
            text-transform: uppercase;
            letter-spacing: 0.5px;
          }

          /* Footer - Safe margin from bottom tear line and generous vertical spacing */
          .footer {
            text-align: center;
            margin-top: 18px;
            border-top: 1.2px solid #000;
            padding-top: 8px;
            padding-bottom: 12mm; /* Safe clearance for sheet / dot matrix roll tear-off */
            page-break-inside: avoid !important;
            break-inside: avoid !important;
          }
          .footer-thanks {
            font-size: 12px;
            font-weight: bold;
            text-transform: uppercase;
            letter-spacing: 1.5px;
            margin-bottom: 2px;
          }
          .footer-policy {
            font-size: 10px;
            color: #222;
          }

          /* Print Pagination Guards: Repeats table headers and prevents row/block splitting */
          @media print {
            thead {
              display: table-header-group;
            }
            tr,
            .item-row,
            .payment-row,
            .return-row,
            .summary-section,
            .signature-section,
            .invoice-footer,
            .signatures,
            .footer {
              break-inside: avoid !important;
              page-break-inside: avoid !important;
            }
          }
          .payment-timestamp {
            white-space: nowrap;
          }

          /* Fluid Screen Mode Override: Dynamic content auto-fit */
          @media screen {
            html, body {
              height: auto !important;
              min-height: auto !important;
              background: #ffffff !important;
            }
            .invoice-container {
              height: auto !important;
              min-height: auto !important;
              padding-bottom: 8px !important;
            }
            .footer {
              padding-bottom: 4px !important;
            }
          }

          /* Responsive Mobile Overrides (Screen width <= 640px) */
          @media screen and (max-width: 640px) {
            body {
              padding: 10px !important;
              font-size: 11px !important;
            }
            .invoice-container {
              padding: 0 !important;
              max-width: 100% !important;
            }
            .invoice-header-title,
            .invoice-title {
              font-size: 18px !important;
            }
            table {
              font-size: 10px !important;
              table-layout: fixed !important;
              width: 100% !important;
              word-break: break-word !important;
            }
            th, td {
              padding: 4px 2px !important;
            }
            .brand-name {
              font-size: 20px !important;
            }
            .brand-subtitle {
              font-size: 8px !important;
            }
            .contact-info {
              font-size: 9px !important;
            }
            .logo {
              width: 50px !important;
              height: 50px !important;
            }
            .summary-table {
              width: 100% !important;
            }
            .summary-container {
              width: 100% !important;
            }
            .signatures {
              gap: 8px !important;
              margin-top: 25px !important;
            }
            .sig-line {
              font-size: 8px !important;
            }
          }
        </style>
      </head>
      <body>
        <div id="invoice-root" class="invoice-container">
          
          <!-- Modern Header with Logo and Brand Details -->
          <div class="header-section">
            <div class="brand-area">
              <img src="/images/logo.jpg" alt="Logo" class="logo" />
              <div class="brand-text-block">
                <h1 class="brand-name">RELIANCE</h1>
                <div class="brand-subtitle">BRANDED MENS CLOTHING</div>
                <div class="contact-info">
                  Mawarala Road, Makandura, Matara.<br/>
                  <strong>Tel:</strong> 041-2268739, 071-1350123<br/>
                  <strong>Web:</strong> relianceapparel.lk
                </div>
              </div>
            </div>
            
            <!-- Header Invoice Details with Dynamic Wholesale Mode Flag -->
            <div class="invoice-title-area">
              <div class="invoice-title invoice-header-title" style="${isWholesale ? 'font-size: 22px; font-weight: 800;' : ''}">
                ${invoiceHeading}
              </div>
              <table class="meta-table">
                <tr>
                  <td>Invoice No:</td>
                  <td style="font-weight: 900; font-size: 13px;">${invoiceNo}</td>
                </tr>
                <tr>
                  <td>Date:</td>
                  <td>${dateStr}</td>
                </tr>
                ${isWholesale ? `
                <tr>
                  <td>Billing Type:</td>
                  <td style="font-weight: bold; text-transform: uppercase;">Wholesale</td>
                </tr>
                ` : ''}
              </table>
            </div>
          </div>

          <div class="main-divider"></div>

          <!-- Customer Info -->
          <div class="customer-box">
            <div style="flex: 1; margin-right: 15px;">
              <div class="section-title">Billed To</div>
              <div class="customer-info-grid" style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin-top: 5px; background: #fafafa; border: 1px solid #e5e7eb; border-radius: 4px; padding: 7px 10px;">
                <div>
                  <div style="font-size: 8.5px; font-weight: 700; color: #6b7280; text-transform: uppercase; letter-spacing: 0.5px;">Customer Name</div>
                  <div class="customer-name" style="font-size: 12px; font-weight: 800; color: #111; margin-top: 2px;">${resolvedCustName}</div>
                </div>
                <div>
                  <div style="font-size: 8.5px; font-weight: 700; color: #6b7280; text-transform: uppercase; letter-spacing: 0.5px;">Contact Phone</div>
                  <div style="font-size: 11.5px; font-weight: 600; color: #111; margin-top: 2px;">${resolvedCustPhone}</div>
                </div>
                <div>
                  <div style="font-size: 8.5px; font-weight: 700; color: #6b7280; text-transform: uppercase; letter-spacing: 0.5px;">Address / City</div>
                  <div style="font-size: 11px; font-weight: 500; color: #111; margin-top: 2px; line-height: 1.3;">${resolvedCustAddr}</div>
                </div>
              </div>
            </div>
            ${(displayNoteText || (splits && splits.length > 0)) ? `
            <div style="max-width: 320px; text-align: right;">
              <div class="section-title">Payment / Note Details</div>
              ${displayNoteText ? `
                <div style="font-size: 11px; font-weight: 600; color: #111; word-break: break-word; line-height: 1.35; margin-top: 2px;">
                  ${displayNoteText}
                </div>
              ` : ''}
              ${splits && splits.length > 0 ? `
                <div style="margin-top: 4px;">
                  <table style="width: 100%; font-size: 9.5px; border-collapse: collapse; text-align: right; border: 1px solid #ccc;">
                    <thead>
                      <tr style="background-color: #f2f2f2; border-bottom: 1px solid #ccc; font-size: 8.5px; text-transform: uppercase;">
                        <th style="text-align: left; padding: 2px 4px;">Method</th>
                        <th style="text-align: left; padding: 2px 4px;">Ref / Chq</th>
                        <th style="text-align: center; padding: 2px 4px;">Date</th>
                        <th style="text-align: right; padding: 2px 4px;">Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${splits.map((s: any) => {
                        const cleanChq = String(s.chequeNumber || '').replace(/^(?:(?:Chq|Cheque)\s*#?\s*)+/i, '').trim();
                        const ref = cleanChq
                          ? `Chq #${cleanChq}${s.bankName ? ` (${s.bankName})` : ''}`
                          : (sanitizeChequeReference(s.reference) || '-');
                        const dateStr = s.date ? new Date(s.date).toISOString().split('T')[0] : (s.chequeDate ? new Date(s.chequeDate).toISOString().split('T')[0] : '-');
                        return `
                          <tr style="border-bottom: 0.5px solid #eee;">
                            <td style="text-align: left; padding: 2px 4px; font-weight: bold;">${s.method || 'CASH'}</td>
                            <td style="text-align: left; padding: 2px 4px; color: #333; max-width: 110px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${ref}</td>
                            <td style="text-align: center; padding: 2px 4px; color: #555;">${dateStr}</td>
                            <td style="text-align: right; padding: 2px 4px; font-weight: bold;">Rs ${Number(s.amount || 0).toLocaleString('en-LK', { minimumFractionDigits: 2 })}</td>
                          </tr>
                        `;
                      }).join('')}
                    </tbody>
                  </table>
                </div>
              ` : ''}
            </div>
            ` : ''}
          </div>

          <!-- Items Table: 100% Balanced Column Proportions -->
          <table class="items-table">
            <thead>
              <tr>
                <th class="text-center nowrap" style="width: 5%;">#</th>
                <th class="text-left nowrap" style="width: 17%;">Style No</th>
                <th class="text-left" style="width: 38%;">Item Description</th>
                <th class="text-right nowrap" style="width: 16%; padding-right: 18px;">Unit Price</th>
                <th class="text-center nowrap" style="width: 8%;">Qty</th>
                <th class="text-right nowrap" style="width: 16%; padding-right: 4px;">Amount</th>
              </tr>
            </thead>
            <tbody>
              ${(order.items || []).map((item: any, idx: number) => {
                const styleNo = item.variant?.sku || item.variant?.styleNo || item.sku || '-';
                const itemSize = item.sizes || item.size || item.selectedSize || item.variant?.sizes || item.variant?.size || '';
                const itemColor = item.colors || item.color || item.selectedColor || item.variant?.colors || item.variant?.color || '';
                const variantDesc = (itemSize || itemColor)
                  ? `Size: ${itemSize || 'FREE'} | Color: ${itemColor || 'Default'}`
                  : '';
                const breakdownFormatted = formatSizeBreakdownCompact(
                  parseSizeBreakdownJson(item.sizeBreakdownJson ?? item.sizeBreakdown),
                  true
                );
                const itemDiscount = Number(item.discount || 0);
                return `
                <tr class="item-row">
                  <td class="text-center font-bold" style="color: #555;">${idx + 1}</td>
                  <td class="font-bold nowrap text-left">${styleNo}</td>
                  <td class="text-left" style="white-space: normal; word-break: break-word;">
                    <span class="item-desc">${item.variant?.product?.name || item.name || 'Garment Item'}</span>
                    ${variantDesc ? `
                      <span class="item-meta">${variantDesc}</span>
                    ` : ''}
                    ${breakdownFormatted ? `
                      <span class="item-meta" style="display: block; color: #374151; font-size: 9.5px; margin-top: 1px;">Breakdown: ${breakdownFormatted}</span>
                    ` : ''}
                    ${itemDiscount > 0 ? `
                      <div style="font-size: 8.5px; color: #059669; font-weight: bold; margin-top: 1px;">
                        (Item Disc: -Rs ${itemDiscount.toLocaleString('en-LK', { minimumFractionDigits: 2 })})
                      </div>
                    ` : ''}
                  </td>
                  <td class="text-right nowrap" style="padding-right: 18px;">Rs ${Number(item.unitPrice).toLocaleString('en-LK', { minimumFractionDigits: 2 })}</td>
                  <td class="text-center nowrap font-bold">${item.quantity}</td>
                  <td class="text-right nowrap font-bold" style="padding-right: 4px;">Rs ${Number(item.price).toLocaleString('en-LK', { minimumFractionDigits: 2 })}</td>
                </tr>
              `;
              }).join('')}
            </tbody>
          </table>

          ${hasReturns ? `
          <div style="margin-bottom: 12px; border: 1px dashed #666; padding: 6px 10px; background-color: #fafafa;">
            <div style="font-size: 10px; font-weight: bold; text-transform: uppercase; margin-bottom: 4px; color: #b91c1c;">
              Item Return Adjustment History (Refund / Credit Deducted: Rs ${totalReturnRefund.toLocaleString('en-LK', { minimumFractionDigits: 2 })})
            </div>
            <table style="width: 100%; font-size: 9.5px; border-collapse: collapse;">
              <thead>
                <tr style="border-bottom: 1px solid #ccc; font-weight: bold; text-transform: uppercase;">
                  <th style="text-align: center; width: 5%; padding: 3px 2px;">#</th>
                  <th style="text-align: left; width: 18%; padding: 3px 4px;">DATE</th>
                  <th style="text-align: left; width: 49%; padding: 3px 4px;">RETURNED ITEM & REASON</th>
                  <th style="text-align: center; width: 10%; padding: 3px 2px;">QTY</th>
                  <th style="text-align: right; width: 18%; padding: 3px 4px;">CREDIT / REFUND</th>
                </tr>
              </thead>
              <tbody>
                ${consolidatedReturns.map((item, idx) => {
                  const varDesc = item.variantName ? ` (${item.variantName})` : '';
                  return `
                    <tr class="return-row" style="border-bottom: 0.5px solid #eee;">
                      <td style="text-align: center; padding: 3px 2px; color: #555;">${idx + 1}</td>
                      <td style="text-align: left; padding: 3px 4px; font-weight: bold; white-space: nowrap;">${item.returnDateStr}</td>
                      <td style="text-align: left; padding: 3px 4px;">${item.productName}${varDesc} <span style="color: #555;">[${item.reason}]</span></td>
                      <td style="text-align: center; padding: 3px 2px; font-weight: bold;">${item.totalQty} pcs</td>
                      <td style="text-align: right; padding: 3px 4px; font-weight: bold; color: #b91c1c;">- Rs ${Number(item.totalRefund).toLocaleString('en-LK', { minimumFractionDigits: 2 })}</td>
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          </div>
          ` : ''}

         <!-- ⭐ Unified Closing Block: Prevents orphan totals or orphan signatures on continuous paper -->
          <div class="invoice-closing-block">
            
            <!-- Financial Summary Section with Cumulative Previous Outstanding -->
            <div class="summary-container summary-section">
              <table class="summary-table">
                <!-- 1. Bill Calculation -->
                <tr>
                  <td class="label">Sub Total</td>
                  <td class="value">Rs ${(isReturnBill ? Math.abs(total) : subtotalVal).toLocaleString('en-LK', { minimumFractionDigits: 2 })}</td>
                </tr>
                ${lineItemDiscountTotal > 0 ? `
                <tr>
                  <td class="label">Item Total Discount</td>
                  <td class="value">- Rs ${lineItemDiscountTotal.toLocaleString('en-LK', { minimumFractionDigits: 2 })}</td>
                </tr>
                ` : ''}
                ${billDiscountVal > 0 ? `
                <tr>
                  <td class="label">${discountDisplay}</td>
                  <td class="value">- Rs ${billDiscountVal.toLocaleString('en-LK', { minimumFractionDigits: 2 })}</td>
                </tr>
                ` : ''}
                ${hasReturns ? `
                <tr>
                  <td class="label">Original Bill Total</td>
                  <td class="value">Rs ${originalBillTotal.toLocaleString('en-LK', { minimumFractionDigits: 2 })}</td>
                </tr>
                <tr>
                  <td class="label" style="color: #b91c1c;">Return Adjustments (Net Credit)</td>
                  <td class="value" style="color: #b91c1c;">- Rs ${totalReturnRefund.toLocaleString('en-LK', { minimumFractionDigits: 2 })}</td>
                </tr>
                ` : ''}
                ${isReturnBill ? `
                <!-- Return Bill Summary -->
                <tr class="total-row">
                  <td class="label">Total Return Value</td>
                  <td class="value">Rs ${Math.abs(Number(order.totalAmount || total)).toLocaleString('en-LK', { minimumFractionDigits: 2 })}</td>
                </tr>
                ${isCashRefundReturn ? `
                <tr style="border-top: 1px dashed #888;">
                  <td class="label" style="padding-top: 5px; font-weight: 700; color: #059669;">Cash Refunded to Customer:</td>
                  <td class="value" style="padding-top: 5px; font-weight: 700; color: #059669;">Rs ${refundedCashAmount.toLocaleString('en-LK', { minimumFractionDigits: 2 })}</td>
                </tr>
                ${updatedBalance > 0 ? `
                <tr>
                  <td class="label" style="padding-top: 2px;">Credit Due (Unchanged):</td>
                  <td class="value" style="padding-top: 2px;">Rs ${updatedBalance.toLocaleString('en-LK', { minimumFractionDigits: 2 })}</td>
                </tr>
                ` : ''}
                ` : `
                <tr style="border-top: 1px dashed #888;">
                  <td class="label" style="padding-top: 5px;">Previous Due (Before Return):</td>
                  <td class="value" style="padding-top: 5px;">Rs ${prevDue.toLocaleString('en-LK', { minimumFractionDigits: 2 })}</td>
                </tr>
                <tr>
                  <td class="label" style="padding-top: 2px; font-weight: 600; color: #059669;">Deducted from Previous Due:</td>
                  <td class="value" style="padding-top: 2px; font-weight: 600; color: #059669;">- Rs ${creditApplied.toLocaleString('en-LK', { minimumFractionDigits: 2 })}</td>
                </tr>
                ${refundedCashAmount > 0 ? `
                <tr>
                  <td class="label" style="font-weight: 600; color: #b91c1c;">Cash Refunded (If Any):</td>
                  <td class="value" style="font-weight: 600; color: #b91c1c;">Rs ${refundedCashAmount.toLocaleString('en-LK', { minimumFractionDigits: 2 })}</td>
                </tr>
                ` : ''}
                <tr class="cumulative-row">
                  <td class="label">Updated Outstanding Balance:</td>
                  <td class="value">Rs ${updatedBalance.toLocaleString('en-LK', { minimumFractionDigits: 2 })}</td>
                </tr>
                `}
                ` : `
                <!-- 3. Net Bill Total -->
                <tr class="total-row">
                  <td class="label">${hasReturns ? 'Net Bill Total (After Returns)' : 'Net Bill Total'}</td>
                  <td class="value">Rs ${total.toLocaleString('en-LK', { minimumFractionDigits: 2 })}</td>
                </tr>

                <!-- 4. Paid Amount (Current Bill) with itemized breakdown -->
                <tr style="border-top: 1px dashed #888;">
                  <td class="label" style="padding-top: 5px; font-weight: bold;">Paid Amount (Current Bill)</td>
                  <td class="value" style="padding-top: 5px; font-weight: bold;">Rs ${paidAmount.toLocaleString('en-LK', { minimumFractionDigits: 2 })}</td>
                </tr>
                ${itemizedPayments.length > 0 ? `
                <tr>
                  <td colspan="2" style="padding: 2px 0 4px 6px; font-size: 9.5px; color: #374151;">
                    ${itemizedPayments.map((p) => `
                      <div class="payment-row" style="display: flex; justify-content: space-between; gap: 8px; padding: 1px 0;${p.isReturned ? ' color: #b91c1c; font-weight: 600;' : ''}">
                        <span><span class="payment-timestamp">&bull; ${p.dateTimeStr}</span> | ${p.method}${p.reference ? ` (${p.reference})` : ''}</span>
                        <span style="font-weight: 600; white-space: nowrap;${p.isReturned ? ' text-decoration: line-through;' : ''}">Rs ${p.amount.toLocaleString('en-LK', { minimumFractionDigits: 2 })}</span>
                      </div>
                    `).join('')}
                  </td>
                </tr>
                ` : ''}
                ${(() => {
                  const returnedChqSum = itemizedPayments.filter((p) => p.isReturned).reduce((s, p) => s + p.amount, 0);
                  return returnedChqSum > 0
                    ? `<tr><td class="label" style="font-size: 10px; color: #b91c1c; font-weight: 600;">Returned Cheque(s)</td><td class="value" style="font-size: 10px; color: #b91c1c; font-weight: 600;">Rs ${returnedChqSum.toLocaleString('en-LK', { minimumFractionDigits: 2 })}</td></tr>`
                    : '';
                })()}
                ${(tendered > paidAmount && !paymentMethodLabel.includes('CREDIT')) ? `
                <tr>
                  <td class="label" style="font-size: 10px; color: #6b7280;">Cash Tendered</td>
                  <td class="value" style="font-size: 10px; color: #6b7280;">Rs ${tendered.toLocaleString('en-LK', { minimumFractionDigits: 2 })}</td>
                </tr>
                <tr>
                  <td class="label" style="font-size: 10px; color: #6b7280;">Change Returned</td>
                  <td class="value" style="font-size: 10px; color: #6b7280;">Rs ${remainingChange.toLocaleString('en-LK', { minimumFractionDigits: 2 })}</td>
                </tr>
                ` : ''}

                <!-- 5. Balance Due (Current Bill) -->
                <tr>
                  <td class="label" style="font-weight: bold; color: ${balanceDue > 0 ? '#b91c1c' : '#111'};">Balance Due (Current Bill)</td>
                  <td class="value" style="font-weight: bold; color: ${balanceDue > 0 ? '#b91c1c' : '#111'};">Rs ${balanceDue.toLocaleString('en-LK', { minimumFractionDigits: 2 })}</td>
                </tr>

                <!-- 6. Previous Due Balance & Total Accumulated Outstanding Due Balance -->
                ${hasCreditLedger ? `
                <tr style="border-top: 1px dashed #888;">
                  <td class="label" style="padding-top: 5px;">Previous Due (Old Bills)</td>
                  <td class="value" style="padding-top: 5px;">Rs ${truePreviousDue.toLocaleString('en-LK', { minimumFractionDigits: 2 })}</td>
                </tr>
                ${settledDue > 0 ? `
                <tr>
                  <td class="label" style="color: #059669;">Settled from Current Payment</td>
                  <td class="value" style="color: #059669;">- Rs ${settledDue.toLocaleString('en-LK', { minimumFractionDigits: 2 })}</td>
                </tr>
                ` : ''}
                <tr class="cumulative-row">
                  <td class="label">Total Outstanding Due Balance</td>
                  <td class="value">Rs ${grandTotalCreditDue.toLocaleString('en-LK', { minimumFractionDigits: 2 })}</td>
                </tr>
                ` : ''}
                `}
              </table>
            </div>

            <!-- Minimalist Signatures Block -->
            <div class="signatures signature-section">
              <div class="sig-line">Customer</div>
              <div class="sig-line">Marketing Officer</div>
              <div class="sig-line">Delivery</div>
              <div class="sig-line">Authorized</div>
            </div>

            <!-- Footer Area -->
            <div class="footer invoice-footer">
              <div class="footer-thanks">Thank you for your business</div>
              <div class="footer-policy">Returns and exchanges are valid only for 7 days with original invoice.</div>
            </div>

          </div>
          
        </div>
      </body>
      </html>
    `;
  return printableDoc;
};

/**
 * Responsive A4 Invoice Preview Modal
 * Renders an adaptive A4 preview paper with headless iframe sandbox,
 * 100% fluid responsive container (eliminating legacy transform-scaling artifacts and horizontal over-scroll drift),
 * clean non-crowded modal header (title & close only), and a single sticky action bar
 * (Close, WhatsApp, PDF, Print) eliminating redundant duplicate controls.
 */
export const A4InvoiceModal: React.FC<InvoiceModalProps> = ({
  open,
  onClose,
  order,
  autoPrint = false,
  customers,
  matchedCustomer,
  defaultFormat,
}) => {
  const { user } = useAuth();
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const isPrintingRef = useRef<boolean>(false);
  const [isDownloadingPdf, setIsDownloadingPdf] = useState<boolean>(false);

  // Resolved effective print format (defaultFormat prop > user preferences / role default)
  const effectiveDefaultFormat = defaultFormat || getEffectivePrintFormat(user?.role);
  const [previewFormat, setPreviewFormat] = useState<PrintFormat>(effectiveDefaultFormat);

  // Synchronize preview format when modal opens or preference changes
  useEffect(() => {
    if (open) {
      setPreviewFormat(defaultFormat || getEffectivePrintFormat(user?.role));
    }
  }, [open, defaultFormat, user?.role, order?.id]);

  const printableDoc = useMemo(() => {
    if (!order) return '';
    if (previewFormat === 'thermal-80mm') {
      return generate80mmThermalReceiptHtml(order, matchedCustomer, customers);
    }
    return generatePrintableInvoiceHtml(order, matchedCustomer, customers);
  }, [order, matchedCustomer, customers, previewFormat]);

  const handlePrint = () => {
    if (previewFormat === 'thermal-80mm') {
      print80mmThermalReceiptDirectly(order, undefined, matchedCustomer, customers);
      return;
    }
    if (!iframeRef.current?.contentWindow) return;
    const iframeWin = iframeRef.current.contentWindow;
    const invoiceNo = `INV${order?.id || String(Date.now()).slice(-4)}`;
    const originalTitle = document.title;
    const suggestedFileName = `Invoice-${invoiceNo}`;
    document.title = suggestedFileName;
    if (iframeWin.document) {
      iframeWin.document.title = suggestedFileName;
    }
    iframeWin.focus();
    iframeWin.print();
    setTimeout(() => {
      document.title = originalTitle;
    }, 1500);
  };

  const handleDownloadPdf = async () => {
    if (!order?.id) {
      handlePrint();
      return;
    }
    try {
      setIsDownloadingPdf(true);
      toast.info(`Generating Invoice #INV${order.id} PDF...`);
      const apiHost = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';
      const token = localStorage.getItem('token') || localStorage.getItem('auth_token') || sessionStorage.getItem('token');
      const response = await fetch(`${apiHost}/orders/invoices/${order.id}/pdf`, {
        method: 'GET',
        credentials: 'include',
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      if (!response.ok) throw new Error('Failed to generate invoice PDF');
      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Invoice-INV${order.id}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
      toast.success(`Invoice #INV${order.id} PDF downloaded!`);
    } catch (err: any) {
      toast.error(err.message || 'Failed to download PDF. Opening print preview instead.');
      handlePrint();
    } finally {
      setIsDownloadingPdf(false);
    }
  };

  const handleWhatsAppShare = () => {
    const cust = resolveMatchedCustomer(order, matchedCustomer, customers);
    const phone = order?.customerPhone || cust?.phone || order?.customer?.phone;
    if (phone) {
      const waMsg = generateCustomerInvoiceWhatsAppMessage(order, cust, customers);
      openWhatsAppChat(phone, waMsg);
    } else {
      const manualPhone = window.prompt('Enter customer mobile number for WhatsApp receipt:');
      if (manualPhone && manualPhone.trim()) {
        const waMsg = generateCustomerInvoiceWhatsAppMessage(order, cust, customers);
        openWhatsAppChat(manualPhone.trim(), waMsg);
      }
    }
  };

  // Safe single-trigger autoPrint handler when opened
  useEffect(() => {
    if (!open || !order || !autoPrint || isPrintingRef.current) return;
    isPrintingRef.current = true;
    const timer = setTimeout(() => {
      handlePrint();
    }, 350);
    return () => clearTimeout(timer);
  }, [open, autoPrint, order?.id]);

  const [iframeHeight, setIframeHeight] = useState<number | null>(null);

  /**
   * Accurately measures the intrinsic content height of the printable invoice document,
   * targeting #invoice-root and setting dynamic auto-fit height without
   * hardcoded minimums or excessive empty white space trailing below.
   */
  const handleIframeLoad = () => {
    try {
      const doc = iframeRef.current?.contentDocument || iframeRef.current?.contentWindow?.document;
      if (doc) {
        // Prevent internal iframe scrollbars so top and bottom are never clipped
        doc.documentElement.style.overflow = 'hidden';
        doc.body.style.overflow = 'hidden';
        doc.documentElement.style.height = 'auto';
        doc.documentElement.style.minHeight = '0px';
        doc.body.style.height = 'auto';
        doc.body.style.minHeight = '0px';

        const measure = () => {
          // Reset internal scroll offsets to guarantee top is completely visible
          doc.documentElement.scrollTop = 0;
          doc.body.scrollTop = 0;
          if (iframeRef.current?.contentWindow) {
            try {
              iframeRef.current.contentWindow.scrollTo(0, 0);
            } catch {}
          }

          const contentEl = doc.getElementById('invoice-root') || doc.body;
          const bodyHeight = doc.body.scrollHeight || doc.body.offsetHeight || 0;
          const docHeight = doc.documentElement.scrollHeight || doc.documentElement.offsetHeight || 0;
          const contentHeight = contentEl.scrollHeight || contentEl.offsetHeight || 0;
          const rectHeight = Math.ceil(contentEl.getBoundingClientRect?.()?.height || 0);

          const measuredHeight = Math.max(bodyHeight, docHeight, contentHeight, rectHeight);

          if (measuredHeight > 0) {
            setIframeHeight(measuredHeight + 16);
          }
        };

        measure();

        // Listen for internal layout changes using ResizeObserver if available
        if (typeof ResizeObserver !== 'undefined' && doc.body) {
          const ro = new ResizeObserver(() => {
            measure();
          });
          ro.observe(doc.body);
        }

        // If images exist inside the iframe, re-measure when they complete loading
        if (doc.images && doc.images.length > 0) {
          for (let i = 0; i < doc.images.length; i++) {
            if (!doc.images[i].complete) {
              doc.images[i].onload = measure;
            }
          }
        }
      }
    } catch {
      // Fallback
    }
  };

  useEffect(() => {
    const handleResize = () => {
      handleIframeLoad();
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Re-measure height when preview format or printable doc changes
  useEffect(() => {
    setIframeHeight(null);
    handleIframeLoad();
    const timer = setTimeout(() => {
      handleIframeLoad();
    }, 120);
    return () => clearTimeout(timer);
  }, [printableDoc, previewFormat]);

  if (!open || !order) return null;

  return (
    <Dialog open={open} onOpenChange={(val) => !val && onClose()}>
      <DialogContent className="w-full max-w-full sm:max-w-4xl max-h-[92vh] h-auto flex flex-col p-0 gap-0 rounded-2xl bg-white dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 shadow-2xl overflow-hidden">
        {/* Compact Modal Header: Clean Title & Format Switcher */}
        <DialogHeader className="flex-shrink-0 px-4 py-3 sm:px-6 sm:py-3.5 border-b border-slate-100 dark:border-zinc-800 bg-white dark:bg-zinc-950 pr-12">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              {previewFormat === 'thermal-80mm' ? (
                <Receipt className="size-4 sm:size-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              ) : (
                <FileText className="size-4 sm:size-5 text-indigo-600 dark:text-indigo-400 shrink-0" />
              )}
              <DialogTitle className="text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate">
                Invoice Preview — #{order?.id ? `INV${order.id}` : 'NEW'}
              </DialogTitle>
            </div>

            {/* Dynamic View Format Selector Pill */}
            <div className="inline-flex items-center gap-1 bg-slate-100 dark:bg-zinc-900 p-0.5 rounded-xl self-start sm:self-auto border border-slate-200/80 dark:border-zinc-800/80 text-xs">
              <button
                type="button"
                onClick={() => setPreviewFormat('thermal-80mm')}
                className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  previewFormat === 'thermal-80mm'
                    ? 'bg-emerald-600 text-white shadow-2xs'
                    : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
                }`}
                title="Preview 80mm portable thermal receipt"
              >
                <Receipt className="size-3" />
                <span>80mm Thermal</span>
              </button>
              <button
                type="button"
                onClick={() => setPreviewFormat('a4')}
                className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  previewFormat === 'a4'
                    ? 'bg-indigo-600 text-white shadow-2xs'
                    : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
                }`}
                title="Preview standard A4 sheet invoice"
              >
                <FileText className="size-3" />
                <span>A4 Sheet</span>
              </button>
            </div>
          </div>
          <DialogDescription className="text-xs text-slate-500 dark:text-zinc-400 hidden sm:block">
            {previewFormat === 'thermal-80mm'
              ? '80mm Thermal receipt preview tailored for Xprinter XP-P801A. "Download PDF" generates official standard A4 format.'
              : 'A4 format preview. Print directly to thermal/laser printer or download as PDF.'}
          </DialogDescription>
        </DialogHeader>

        {/* Modal Body: Scrollable Document Canvas with Full Touch Passthrough */}
        <div 
          className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden p-2 sm:p-4 md:p-6 bg-slate-500/10 dark:bg-zinc-950/40 flex justify-center items-start scrollbar-thin scrollbar-thumb-slate-400 dark:scrollbar-thumb-zinc-600 touch-pan-y"
          style={{ touchAction: 'pan-y', WebkitOverflowScrolling: 'touch' }}
        >
          <div 
            id="invoice-capture-area" 
            className={`w-full bg-white text-black shadow-2xl rounded-sm mx-auto overflow-hidden transition-all duration-200 ${
              previewFormat === 'thermal-80mm' ? 'border border-slate-300' : ''
            }`}
            style={{
              maxWidth: previewFormat === 'thermal-80mm' ? 'min(100%, 340px)' : 'min(100%, 794px)',
            }}
          >
            <iframe
              ref={iframeRef}
              srcDoc={printableDoc}
              onLoad={handleIframeLoad}
              style={{ 
                height: iframeHeight ? `${iframeHeight}px` : (previewFormat === 'thermal-80mm' ? '450px' : '750px'),
                minHeight: '0px',
                width: '100%',
              }}
              scrolling="no"
              title={`Invoice-${order?.id || ''}`}
              className="w-full border-0 bg-white block pointer-events-none select-none"
            />
          </div>
        </div>

        {/* Sticky Action Bar (Unified for Mobile & Desktop - No Duplicates) */}
        <div className="flex-shrink-0 border-t border-slate-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-2.5 sm:px-6 sm:py-3.5 flex flex-wrap sm:flex-nowrap items-center justify-end gap-1.5 sm:gap-2 z-20">
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            className="h-9 px-3 sm:px-4 border-slate-300 dark:border-zinc-700 text-slate-700 dark:text-zinc-300 rounded-xl font-bold text-xs sm:text-sm hover:bg-slate-50 dark:hover:bg-zinc-800 flex-1 sm:flex-initial justify-center cursor-pointer"
          >
            <X className="size-3.5 sm:size-4 mr-1 sm:mr-1.5" />
            <span>Close</span>
          </Button>

          <Button
            type="button"
            variant="outline"
            onClick={handleWhatsAppShare}
            className="h-9 px-3 sm:px-4 border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 font-bold rounded-xl text-xs sm:text-sm gap-1.5 shadow-sm active:scale-[0.98] transition-all cursor-pointer flex-1 sm:flex-initial justify-center inline-flex items-center"
            title="Send receipt to customer via WhatsApp"
          >
            <MessageSquare className="size-3.5 sm:size-4 text-emerald-600 dark:text-emerald-400" />
            <span>WhatsApp</span>
          </Button>

          <Button
            type="button"
            variant="outline"
            disabled={isDownloadingPdf}
            onClick={handleDownloadPdf}
            className="h-9 px-3 sm:px-4 border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-slate-800 dark:text-zinc-200 hover:bg-slate-50 dark:hover:bg-zinc-800 font-bold rounded-xl text-xs sm:text-sm gap-1.5 shadow-sm active:scale-[0.98] transition-all cursor-pointer flex-1 sm:flex-initial justify-center inline-flex items-center"
            title="Download official standard A4 Invoice PDF"
          >
            {isDownloadingPdf ? (
              <Loader2 className="size-3.5 sm:size-4 animate-spin text-emerald-600" />
            ) : (
              <FileDown className="size-3.5 sm:size-4 text-emerald-600" />
            )}
            <span className="hidden sm:inline">Download A4 PDF</span>
            <span className="sm:hidden">PDF</span>
          </Button>

          <Button
            type="button"
            onClick={handlePrint}
            className={`h-9 px-3.5 sm:px-5 font-bold rounded-xl text-xs sm:text-sm gap-1.5 shadow-sm active:scale-[0.98] transition-all cursor-pointer flex-1 sm:flex-initial justify-center inline-flex items-center text-white ${
              previewFormat === 'thermal-80mm'
                ? 'bg-emerald-600 hover:bg-emerald-500'
                : 'bg-indigo-600 hover:bg-indigo-500'
            }`}
            title={previewFormat === 'thermal-80mm' ? 'Print 80mm portable thermal receipt (Bluetooth/USB)' : 'Print standard A4 format invoice'}
          >
            {previewFormat === 'thermal-80mm' ? (
              <Receipt className="size-3.5 sm:size-4" />
            ) : (
              <Printer className="size-3.5 sm:size-4" />
            )}
            <span>{previewFormat === 'thermal-80mm' ? 'Print Receipt' : 'Print A4'}</span>
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};
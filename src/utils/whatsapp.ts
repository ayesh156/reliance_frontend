/**
 * WhatsApp Dispatcher Utility Engine
 * Sanitizes phone numbers to International format and builds structured receipt texts without emojis.
 */
import { formatCustomerAddressCity, resolveMatchedCustomer } from './customerAddress';
import { formatChequeStatusLabel } from './chequeParser';
import { parseSizeBreakdownJson, formatSizeBreakdownCompact } from './sizeMatrix';

export const sanitizeWhatsAppPhone = (phone?: string | null): string | null => {
  if (!phone) return null;
  // Remove +, spaces, dashes, brackets, and non-numeric characters
  let cleaned = phone.replace(/[\s\-\(\)\+]/g, '').trim().replace(/[^0-9]/g, '');
  if (!cleaned) return null;
  // Prepend country code 94 if starting with 0 (e.g. 0771234567 -> 94771234567)
  if (cleaned.startsWith('0')) {
    cleaned = `94${cleaned.slice(1)}`;
  } else if (!cleaned.startsWith('94') && cleaned.length === 9) {
    cleaned = `94${cleaned}`;
  }
  return cleaned.length >= 9 ? cleaned : null;
};

/**
 * Dispatches WhatsApp messaging using native deep-link URI on both Desktop and Mobile devices.
 *
 * - On Desktop (Windows/macOS/Linux):
 *   1. Directly triggers the native protocol: `whatsapp://send?phone=${cleanPhone}&text=${encodedMessage}`
 *   2. Attaches a window blur listener (`window.addEventListener('blur', ...)`).
 *      - If the operating system launches the native WhatsApp Desktop application, the browser window
 *        loses focus (blurs) and any fallback is aborted.
 *      - If after 1800ms the browser window remains focused and active (indicating the Desktop App is not
 *        installed or registered for `whatsapp://`), it gracefully falls back to opening
 *        `https://web.whatsapp.com/send?phone=...` in a new tab.
 *
 * - On Mobile (Android/iOS):
 *   Directly attempts `whatsapp://` URI scheme targeting installed WhatsApp / WhatsApp Business,
 *   with an automatic 1500ms fallback to `https://api.whatsapp.com/send?phone=...` if the document is still active.
 *
 * @param phone Target customer mobile/WhatsApp number
 * @param message Prepared text payload (encoded for transport)
 */
export const openWhatsAppChat = (phone: string, message: string) => {
  const cleanPhone = sanitizeWhatsAppPhone(phone) || '';
  const encodedMessage = encodeURIComponent(message);
  const isMobile = /Android|iPhone|iPad|iPod/i.test(
    typeof navigator !== 'undefined' ? navigator.userAgent : ''
  );

  const nativeUri = `whatsapp://send?phone=${cleanPhone}&text=${encodedMessage}`;

  if (isMobile) {
    // Native application URI scheme targeting installed WhatsApp / WhatsApp Business
    const webFallbackUrl = `https://api.whatsapp.com/send?phone=${cleanPhone}&text=${encodedMessage}`;
    const startTime = Date.now();

    window.location.href = nativeUri;

    // Provide automatic timeout fallback: if custom scheme doesn't open within 1.5 seconds, redirect to web API
    setTimeout(() => {
      // If user navigated away or switched apps, document becomes hidden; if still active after 1500ms, redirect
      if (document.hidden || Date.now() - startTime > 2500) {
        return;
      }
      window.location.href = webFallbackUrl;
    }, 1500);
  } else {
    // Desktop (Windows / macOS / Linux)
    const desktopFallbackUrl = `https://web.whatsapp.com/send?phone=${cleanPhone}&text=${encodedMessage}`;
    let hasBlurred = false;

    const cleanup = () => {
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('pagehide', onBlur);
    };

    const onBlur = () => {
      hasBlurred = true;
      cleanup();
    };

    window.addEventListener('blur', onBlur, { once: true });
    window.addEventListener('pagehide', onBlur, { once: true });

    // Directly attempt native protocol scheme
    window.location.href = nativeUri;

    // Blur detector fallback: if window remains focused and active after 1800ms, open Web WhatsApp in new tab
    setTimeout(() => {
      cleanup();
      const isStillFocused = !hasBlurred && !document.hidden && (typeof document.hasFocus === 'function' ? document.hasFocus() : true);
      if (isStillFocused) {
        window.open(desktopFallbackUrl, '_blank', 'noopener,noreferrer');
      }
    }, 1800);
  }
};

/**
 * Format timestamp to standard 'YYYY-MM-DD' representation (e.g., '2026-10-07')
 * for uniform presentation in customer WhatsApp receipts.
 */
const formatWhatsAppReturnDate = (dateInput: string | Date | undefined | null): string => {
  if (!dateInput) return '-';
  const d = new Date(dateInput);
  if (isNaN(d.getTime())) return '-';
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
};
const formatWhatsAppReturnDateTime = formatWhatsAppReturnDate;

/**
 * 1. Build Customer POS Invoice Receipt (Supports Wholesale/Retail modes, exact timestamps & dynamic Return Adjustments)
 *
 * Dynamic Return Calculations & Formatting:
 * - Detects presence of return events on `order.returns` or structured `order.notes` JSON.
 * - Extracts each return transaction and renders an itemized "*ITEM RETURN ADJUSTMENT HISTORY:*" ledger.
 * - Formats each line entry with return date `[YYYY-MM-DD]`, item name, variant descriptor,
 *   reason, quantity, and negative credit deduction.
 * - Summarizes cumulative "*Total Return Deductions: - Rs. X*".
 * - Reconciles financial summary with "*Original Bill*", "*Net Total Bill*", "*Paid Amount*",
 *   "*This Bill Due*", and live "*Total Outstanding Due*" customer debt.
 */
export const generateCustomerInvoiceWhatsAppMessage = (
  order: any,
  matchedCustomer?: any,
  allCustomers?: any[]
): string => {
  // Case-insensitive check to guarantee wholesale detection across all payloads
  const isWholesale =
    order.source === 'POS_WHOLESALE' ||
    String(order.source || '').toUpperCase().includes('WHOLESALE') ||
    order.orderType === 'WHOLESALE';
  const invoiceNo = order.id ? `INV${order.id}` : 'NEW';

  // Format yyyy-mm-dd with exact current/order time
  const createdDate = order.createdAt ? new Date(order.createdAt) : new Date();
  const yyyy = createdDate.getFullYear();
  const mm = String(createdDate.getMonth() + 1).padStart(2, '0');
  const dd = String(createdDate.getDate()).padStart(2, '0');
  const formattedDate = `${yyyy}-${mm}-${dd}`;
  const formattedTime = createdDate.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });

  const resolvedCust = resolveMatchedCustomer(order, matchedCustomer, allCustomers);
  const custName = order.customerName || resolvedCust?.name || order.customer?.name || 'Valued Customer';
  const custPhone = order.customerPhone || resolvedCust?.phone || order.customer?.phone || '';
  const custAddr = formatCustomerAddressCity(order, resolvedCust, allCustomers);

  const total = Number(order.totalAmount || 0);
  const paid = Number(order.paidAmount || 0);
  const due = Math.max(0, total - paid);
  const totalCustomerDebt = Number(order.customer?.outstandingBalance || 0);
  const discountVal = Number(order.discount || 0);
  const subtotalVal = Number(order.subtotal || (total + discountVal) || 0);

  const isPercent = order.discountType === 'PERCENT' || (!order.discountType && Number(order.discountRate) > 0);
  const rawDiscountVal = Number(order.discountValue ?? order.discountRate ?? 0);
  const percent = isPercent && rawDiscountVal > 0
    ? rawDiscountVal
    : (subtotalVal > 0 && discountVal > 0 ? Math.round((discountVal / subtotalVal) * 100) : 0);
  const discountLabel = isPercent && percent > 0 ? `Discount (${percent}%):` : 'Discount (Rs.):';

  // Resolve payment method label (CASH, CHEQUE, CREDIT)
  const paymentMethod = order.paymentMethod ? String(order.paymentMethod).toUpperCase() : 'CASH';

  // Extract itemized payments from order.payments, splitPayments, or cheques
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

  interface WaPaymentEntry {
    dateTimeStr: string;
    method: string;
    amount: number;
    reference?: string;
    isReturned?: boolean;
  }
  const recordedPayments: WaPaymentEntry[] = [];
  if (Array.isArray(order.payments) && order.payments.length > 0) {
    order.payments.forEach((p: any) => {
      const d = p.paymentDate || p.createdAt || order.createdAt;
      const dateStr = formatPaymentDateTime(d);
      const pMethod = String(p.method || 'CASH').toUpperCase();
      let ref = p.reference || p.transactionId || (p.notes ? String(p.notes) : undefined);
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
        ref = ref ? `${ref} (${chqDesc})` : `(${chqDesc})`;
      }
      recordedPayments.push({
        dateTimeStr: dateStr,
        method: pMethod,
        amount: Number(p.amount) || 0,
        reference: ref,
        isReturned,
      });
    });
  } else if (Array.isArray(order.splitPayments) && order.splitPayments.length > 0) {
    order.splitPayments.forEach((s: any) => {
      const d = s.date || order.createdAt;
      const dateStr = formatPaymentDateTime(d);
      let ref = s.reference || '';
      if (String(s.method).toUpperCase() === 'CHEQUE') {
        const chq = s.chequeNumber || '';
        const bName = s.bankName || '';
        const mat = s.chequeDate ? new Date(s.chequeDate).toISOString().slice(0, 10) : '';
        ref = `Chq #${chq || 'N/A'}${bName ? ` | ${bName}` : ''}${mat ? ` | Mat: ${mat}` : ''}`;
      }
      recordedPayments.push({
        dateTimeStr: dateStr,
        method: String(s.method || 'CASH').toUpperCase(),
        amount: Number(s.amount) || 0,
        reference: ref || undefined,
      });
    });
  }

  const effectivePaid = paymentMethod.includes('CREDIT') && recordedPayments.length === 0 && Number(order.paidAmount || 0) === 0
    ? 0
    : paid;

  if (recordedPayments.length === 0 && effectivePaid > 0) {
    const dStr = formatPaymentDateTime(order.createdAt);
    recordedPayments.push({
      dateTimeStr: dStr,
      method: paymentMethod.includes('CREDIT') ? 'CASH' : paymentMethod,
      amount: effectivePaid,
    });
  }

  // 1. Detect returns from order.returns or structured order.notes JSON
  let returnsList: any[] = [];
  if (Array.isArray(order.returns) && order.returns.length > 0) {
    returnsList = order.returns;
  } else if (order.notes) {
    try {
      let current: any = order.notes;
      while (typeof current === 'string' && current.trim().startsWith('{')) {
        current = JSON.parse(current);
      }
      if (typeof current === 'object' && current !== null && Array.isArray(current.returns)) {
        returnsList = current.returns;
      }
    } catch {
      // Keep empty if unparseable
    }
  }

  // Consolidate duplicate return items occurring on the exact same date with identical variant and reason
  interface ConsolidatedWhatsAppReturnRow {
    returnDateStr: string;
    productName: string;
    variantName?: string;
    sku?: string;
    reason: string;
    totalQty: number;
    totalRefund: number;
  }

  const returnMap = new Map<string, ConsolidatedWhatsAppReturnRow>();
  let totalReturnCredit = 0;

  for (const ret of returnsList) {
    const returnDateStr = formatWhatsAppReturnDate(ret.returnDate || ret.createdAt || ret.date || order.createdAt);
    const retReason = (ret.reason || 'Return').trim();
    totalReturnCredit += Number(ret.totalReturnRefund || 0);

    if (Array.isArray(ret.returnedItems)) {
      for (const item of ret.returnedItems) {
        const itemReason = (item.reason || retReason).trim();
        const variantIdentifier = item.variantId !== undefined && item.variantId !== null
          ? String(item.variantId)
          : (item.sku || `${item.productName || item.name || 'Garment Item'}_${item.variantName || ''}`);
        const groupKey = `${returnDateStr}_${variantIdentifier}_${itemReason}`;

        const qty = Number(item.returnQty ?? item.quantity ?? 1);
        const amt = Number(item.refundAmount ?? item.amount ?? 0);

        if (returnMap.has(groupKey)) {
          const existing = returnMap.get(groupKey)!;
          existing.totalQty += qty;
          existing.totalRefund += amt;
        } else {
          returnMap.set(groupKey, {
            returnDateStr,
            productName: item.productName || item.name || 'Garment Item',
            variantName: item.variantName || '',
            sku: item.sku || '',
            reason: itemReason,
            totalQty: qty,
            totalRefund: amt,
          });
        }
      }
    }
  }

  const consolidatedReturns = Array.from(returnMap.values());
  const hasReturns = returnsList.length > 0 && consolidatedReturns.length > 0;
  if (totalReturnCredit === 0 && consolidatedReturns.length > 0) {
    totalReturnCredit = consolidatedReturns.reduce((acc, r) => acc + r.totalRefund, 0);
  }

  let returnedItemsText = '';
  if (hasReturns) {
    const returnLines = consolidatedReturns.map((item) => {
      const vDesc = item.variantName ? ` (${item.variantName})` : (item.sku ? ` (${item.sku})` : '');
      const amt = Number(item.totalRefund || 0).toLocaleString('en-LK');
      return `• [${item.returnDateStr}] ${item.productName}${vDesc} [${item.reason}] - ${item.totalQty} pcs (- Rs. ${amt})`;
    });

    if (returnLines.length > 0) {
      returnedItemsText = returnLines.join('\n');
    }
  }

  const originalBill = order.originalTotalAmount !== undefined
    ? Number(order.originalTotalAmount)
    : (total + totalReturnCredit);

  let itemsList = '';
  if (Array.isArray(order.items)) {
    itemsList = order.items
      .map((item: any, i: number) => {
        const name = item.variant?.product?.name || item.name || 'Garment Item';
        const size = item.size || item.selectedSize || item.variant?.size || '';
        const color = item.color || item.selectedColor || item.variant?.color || '';
        const meta = size || color ? ` (${size}/${color})` : '';
        const unitPrice = Number(item.unitPrice || (item.quantity ? item.price / item.quantity : 0)).toLocaleString('en-LK');
        const itemDisc = Number(item.discount || 0);
        const discText = itemDisc > 0 ? ` (Disc: -Rs. ${itemDisc.toLocaleString('en-LK')})` : '';
        const lineTotal = Number(item.price || (Number(item.unitPrice || 0) * Number(item.quantity || 1) - itemDisc)).toLocaleString('en-LK');
        const breakdownFormatted = formatSizeBreakdownCompact(
          parseSizeBreakdownJson(item.sizeBreakdownJson ?? item.sizeBreakdown),
          true
        );
        const breakdownLine = breakdownFormatted ? `\n   Breakdown: ${breakdownFormatted}` : '';
        return `${i + 1}. *${name}*${meta}${breakdownLine}\n   ${item.quantity} pcs x Rs. ${unitPrice}${discText} = *Rs. ${lineTotal}*`;
      })
      .join('\n');
  }

  const isReturnBill = Boolean(order.isReturnBill === true || Number(order.totalAmount) < 0);
  const foundCustFromStore = Array.isArray(allCustomers) && (order?.customerId || order?.customer?.id)
    ? allCustomers.find((c) => Number(c.id) === Number(order.customerId || order.customer?.id))
    : null;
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

  const creditApplied = Math.max(0, Math.abs(Number(order.totalAmount || 0)) - (Number(order.refundedCashAmount) || 0));
  const updatedBalance = Number(authoritativeCustomerBalance || 0);
  const prevDue = updatedBalance + creditApplied;
  const trueReturnCreditApplied = creditApplied;
  const returnCreditApplied = creditApplied;
  const refundedCashAmount = Number(order.refundedCashAmount || 0);
  const isCashRefundReturn = isReturnBill && refundedCashAmount > 0 && creditApplied <= 0;
  const customerOutstanding = updatedBalance;
  const prevDueBeforeReturn = prevDue;
  const newOutstandingDue = updatedBalance;

  // Compute transparent Previous Due (Old Bills) breakdown for standard & return-adjusted sales invoices
  const thisBillDue = Math.max(0, Math.round((total - effectivePaid) * 100) / 100);
  const totalOutstanding = Math.max(0, Number(authoritativeCustomerBalance || (due > 0 ? due : 0)));
  const settledDue = Math.max(0, Number(order.settledDueAmount || 0));
  const previousDue =
    (order as any).previousDue !== undefined && (order as any).previousDue !== null
      ? Math.max(0, Number((order as any).previousDue))
      : Math.max(0, Math.round((totalOutstanding - thisBillDue + settledDue) * 100) / 100);

  // Dynamic header based on retail vs wholesale mode
  const titleHeader = isReturnBill
    ? `*RELIANCE CLOTHING - RETURN BILL / CREDIT NOTE*`
    : isWholesale
      ? `*RELIANCE CLOTHING - WHOLESALE INVOICE*`
      : `*RELIANCE CLOTHING - INVOICE RECEIPT*`;

  let text = `${titleHeader}\n`;
  text += `-------------------------------------------\n`;
  text += `*Invoice No:* #${invoiceNo}\n`;
  text += `*Date:* ${formattedDate} (${formattedTime})\n`;
  text += `*Billing Type:* ${isReturnBill ? 'RETURN BILL' : (isWholesale ? 'WHOLESALE' : 'RETAIL')}\n`;
  text += `*Customer:* ${custName}\n`;
  if (custPhone) text += `*Contact:* ${custPhone}\n`;
  if (custAddr && custAddr !== '-') text += `*Address / City:* ${custAddr}\n`;
  text += `*Payment Method:* ${isCashRefundReturn ? 'CASH REFUND' : paymentMethod}\n`;
  text += `-------------------------------------------\n\n`;
  text += isReturnBill ? `*RETURNED ITEMS:*\n` : `*PURCHASED ITEMS:*\n`;
  text += `${itemsList || '- No items recorded -'}\n\n`;

  if (isReturnBill) {
    text += `-------------------------------------------\n`;
    text += `*Total Return Value:* Rs. ${Math.abs(Number(order.totalAmount || 0)).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}\n`;
    if (isCashRefundReturn) {
      text += `*Cash Refunded to Customer:* Rs. ${refundedCashAmount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}\n`;
      if (updatedBalance > 0) {
        text += `*Credit Due (Unchanged):* Rs. ${updatedBalance.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}\n`;
      }
    } else {
      text += `*Previous Due (Before Return):* Rs. ${prevDue.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}\n`;
      text += `*Deducted from Previous Due:* Rs. ${creditApplied.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}\n`;
      if (refundedCashAmount > 0) {
        text += `*Cash Refunded (If Any):* Rs. ${refundedCashAmount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}\n`;
      }
      text += `*New Outstanding Due:* Rs. ${updatedBalance.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}\n`;
    }
  } else if (hasReturns) {
    text += `-------------------------------------------\n`;
    text += `*ITEM RETURN ADJUSTMENT HISTORY:*\n`;
    text += `${returnedItemsText || '- No return items recorded -\n'}\n`;
    text += `*Total Return Deductions:* - Rs. ${totalReturnCredit.toLocaleString('en-LK')}\n`;
    text += `-------------------------------------------\n`;
    text += `*Original Bill:* Rs. ${originalBill.toLocaleString('en-LK')}\n`;
    text += `*Net Total Bill:* Rs. ${total.toLocaleString('en-LK')}\n`;
    text += `*Paid Amount:* Rs. ${effectivePaid.toLocaleString('en-LK')}\n`;
    if (recordedPayments.length > 0) {
      text += `*PAYMENT BREAKDOWN:*\n`;
      recordedPayments.forEach((p) => {
        text += `• ${p.dateTimeStr} | ${p.method}${p.reference ? ` | ${p.reference}` : ''} | Rs. ${p.amount.toLocaleString('en-LK')}\n`;
      });
      const returnedChqSum = recordedPayments.filter((p) => p.isReturned).reduce((s, p) => s + p.amount, 0);
      if (returnedChqSum > 0) {
        text += `*Returned Cheque(s):* Rs. ${returnedChqSum.toLocaleString('en-LK')}\n`;
      }
    }
    text += `*This Bill Due:* Rs. ${due.toLocaleString('en-LK')}\n`;
    if (previousDue > 0) {
      text += `*Previous Due (Old Bills):* Rs. ${previousDue.toLocaleString('en-LK')}\n`;
    }
    if (totalOutstanding > 0) {
      text += `*Total Outstanding Due:* Rs. ${totalOutstanding.toLocaleString('en-LK')}\n`;
    }
  } else {
    text += `-------------------------------------------\n`;
    if (discountVal > 0) {
      text += `*Subtotal:* Rs. ${subtotalVal.toLocaleString('en-LK')}\n`;
      text += `*${discountLabel}* - Rs. ${discountVal.toLocaleString('en-LK')}\n`;
      text += `*Net Total:* Rs. ${total.toLocaleString('en-LK')}\n`;
    } else {
      text += `*Total Bill:* Rs. ${total.toLocaleString('en-LK')}\n`;
    }
    text += `*Paid Amount (${paymentMethod}):* Rs. ${effectivePaid.toLocaleString('en-LK')}\n`;
    if (recordedPayments.length > 0) {
      text += `*PAYMENT BREAKDOWN:*\n`;
      recordedPayments.forEach((p) => {
        text += `• ${p.dateTimeStr} | ${p.method}${p.reference ? ` | ${p.reference}` : ''} | Rs. ${p.amount.toLocaleString('en-LK')}\n`;
      });
      const returnedChqSum = recordedPayments.filter((p) => p.isReturned).reduce((s, p) => s + p.amount, 0);
      if (returnedChqSum > 0) {
        text += `*Returned Cheque(s):* Rs. ${returnedChqSum.toLocaleString('en-LK')}\n`;
      }
    }

    if (due > 0) {
      text += `*This Bill Due (Credit):* Rs. ${due.toLocaleString('en-LK')}\n`;
    }
    if (previousDue > 0) {
      text += `*Previous Due (Old Bills):* Rs. ${previousDue.toLocaleString('en-LK')}\n`;
    }
    if (totalOutstanding > 0 && (totalOutstanding !== due || previousDue > 0)) {
      text += `*Total Outstanding Due:* Rs. ${totalOutstanding.toLocaleString('en-LK')}\n`;
    }
  }

  text += `-------------------------------------------\n`;
  text += `*Store:* Makandura, Matara\n`;
  text += `*Tel:* 041-2268739 / 071-1350123\n`;
  text += `_Thank you for your business with Reliance Clothing!_`;

  return text;
};

/**
 * Standard alias for Order / Invoice WhatsApp Message generator
 */
export const generateOrderWhatsAppMessage = generateCustomerInvoiceWhatsAppMessage;

/**
 * 2. Build Comprehensive Customer Outstanding Account Statement with Detailed Invoice Breakdown
 * 
 * Inspects customer debt ledger, itemized pending invoices, and in-hand unrealized cheques.
 * Formats an elegant WhatsApp summary including uncleared cheques even when outstanding balance is zero.
 * If both balance and pending cheques are cleared, outputs a clean "No Outstanding Dues" statement.
 */
export const generateCustomerDebtSummaryWhatsAppMessage = (
  cust: { name: string; outstandingBalance: number; phone?: string; pendingCheques?: any[]; latestReceipt?: any; masterReceipt?: any; returnBills?: any[] },
  invoices: any[] = [],
  pendingCheques: any[] = [],
  masterReceiptParam?: any,
  returnBillsParam?: any[]
): string => {
  const currentDate = new Date().toISOString().split('T')[0];
  const currentTime = new Date().toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });

  const rawBalance = Number(cust.outstandingBalance || 0);
  const outstandingBal = isNaN(rawBalance) ? 0 : Math.max(0, rawBalance);

  // Extract and normalize pending/unrealized in-hand cheques from arguments or nested properties
  const rawCheques = (pendingCheques && pendingCheques.length > 0)
    ? pendingCheques
    : (Array.isArray(cust.pendingCheques) ? cust.pendingCheques : (Array.isArray((invoices as any)?.pendingCheques) ? (invoices as any).pendingCheques : []));

  const chequesList = rawCheques.map((c: any) => {
    let chqNo = c.chequeNumber || c.number || '';
    let bank = c.bank || c.bankName || '';
    const ref = c.reference || '';

    if (!chqNo && ref) {
      const chqMatch = /Cheque\s*#?([^\s(]+)/i.exec(ref);
      if (chqMatch) {
        chqNo = chqMatch[1];
      } else {
        chqNo = ref.replace(/\s*\[Edit:.*?\]$/, '').slice(0, 25);
      }
    }
    if ((!bank || bank === '-') && ref) {
      const bankMatch = /\(([^)]+)\)/.exec(ref);
      if (bankMatch) {
        bank = bankMatch[1];
      }
    }

    chqNo = String(chqNo || '-').replace(/^#/, '').trim();
    bank = String(bank || '-').trim();

    const rawDate = c.realizeDate || c.chequeDate || c.date || c.createdAt;
    let dateStr = '-';
    if (rawDate) {
      try {
        dateStr = new Date(rawDate).toISOString().split('T')[0];
      } catch {
        dateStr = String(rawDate);
      }
    }

    const amt = Number(c.amount || 0);
    return {
      chequeNumber: chqNo || '-',
      bank: bank || '-',
      realizeDate: dateStr,
      amount: isNaN(amt) ? 0 : amt,
    };
  }).filter((c: any) => c.amount > 0 || c.chequeNumber !== '-');

  const hasPendingCheques = chequesList.length > 0;
  const isZeroBalance = outstandingBal <= 0;
  const hasNoInvoices = !Array.isArray(invoices) || invoices.length === 0;

  let text = `*RELIANCE CLOTHING - OUTSTANDING DUE STATEMENT*\n`;
  text += `-------------------------------------------\n`;
  text += `*Customer:* ${cust.name}\n`;
  if (cust.phone) text += `*Contact:* ${cust.phone}\n`;
  const custAddr = formatCustomerAddressCity(cust);
  if (custAddr && custAddr !== '-') text += `*Address / City:* ${custAddr}\n`;
  text += `*Statement Date:* ${currentDate} (${currentTime})\n`;
  text += `*TOTAL OUTSTANDING BALANCE:* *Rs. ${outstandingBal.toLocaleString('en-LK', { minimumFractionDigits: 2 })}*\n`;
  text += `-------------------------------------------\n\n`;

  // Extract Master Receipts / Full Payment History
  const rawMasterReceipts: any[] = Array.isArray(masterReceiptParam)
    ? masterReceiptParam
    : masterReceiptParam
      ? [masterReceiptParam]
      : Array.isArray((cust as any)?.masterReceipts)
        ? (cust as any).masterReceipts
        : (cust as any)?.masterReceipt
          ? [(cust as any).masterReceipt]
          : (cust as any)?.latestReceipt
            ? [(cust as any).latestReceipt]
            : [];

  const buildFullPaymentHistorySection = (receipts: any[]): string => {
    if (!receipts || receipts.length === 0) return '';
    let section = `*FULL PAYMENT & SETTLEMENT HISTORY (${receipts.length}):*\n`;
    section += `-------------------------------------------\n`;
    receipts.forEach((r: any, idx: number) => {
      const rNum = r.receiptNumber || `REC-${r.id || idx + 1}`;
      let rDateStr = currentDate;
      let rTimeStr = '';
      const rawDate = r.receiptDate || r.createdAt;
      if (rawDate) {
        try {
          const d = new Date(rawDate);
          const y = d.getFullYear();
          const m = String(d.getMonth() + 1).padStart(2, '0');
          const day = String(d.getDate()).padStart(2, '0');
          rDateStr = `${y}-${m}-${day}`;
          rTimeStr = d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });
        } catch { }
      }
      const rAmt = Number(r.totalAmount || 0).toLocaleString('en-LK', { minimumFractionDigits: 2 });
      const rMethod = String(r.paymentMethod || 'CASH').toUpperCase();
      section += `${idx + 1}. *Receipt #${rNum}* | Rs. ${rAmt} [${rMethod}]\n`;
      section += `   *Date:* ${rDateStr}${rTimeStr ? ` (${rTimeStr})` : ''}\n`;
      if (r.reference) {
        section += `   *Reference:* ${r.reference}\n`;
      }
      if (r.notes) {
        section += `   *Notes:* ${r.notes}\n`;
      }
      const payments = Array.isArray(r.payments) ? r.payments : [];
      if (payments.length > 0) {
        section += `   *Settled Invoices Breakdown:*\n`;
        payments.forEach((p: any) => {
          const invNum = p.invoiceNumber || p.order?.invoiceNumber || (p.orderId ? `#INV-${p.orderId}` : 'Bill');
          const pAmt = Number(p.amount || 0).toLocaleString('en-LK', { minimumFractionDigits: 2 });
          section += `     ↳ ${invNum}: Settled Rs. ${pAmt}\n`;
        });
      }
      section += `\n`;
    });
    section += `-------------------------------------------\n`;
    return section;
  };

  // Itemized Invoices Breakdown
  if (Array.isArray(invoices) && invoices.length > 0) {
    text += `*PENDING UNPAID INVOICES (${invoices.length}):*\n`;
    invoices.forEach((inv, i) => {
      const invNo = inv.invoiceNo || inv.invoiceNumber || `INV${inv.id || inv.orderId}`;
      const rawDate = inv.createdAt || inv.date;
      let createdDateTimeStr = currentDate;
      if (rawDate) {
        try {
          const d = new Date(rawDate);
          const yyyy = d.getFullYear();
          const mm = String(d.getMonth() + 1).padStart(2, '0');
          const dd = String(d.getDate()).padStart(2, '0');
          const time = d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });
          createdDateTimeStr = `${yyyy}-${mm}-${dd} ${time}`;
        } catch {
          createdDateTimeStr = String(rawDate);
        }
      }

      const totalVal = Number(inv.totalAmount || inv.total || 0);
      const totalFormatted = totalVal.toLocaleString('en-LK', { minimumFractionDigits: 2 });
      const dueVal = Number(inv.dueAmount || inv.due || (totalVal - Number(inv.paidAmount || inv.paid || 0)) || 0);
      const dueFormatted = dueVal.toLocaleString('en-LK', { minimumFractionDigits: 2 });
      const billingType = inv.source === 'POS_WHOLESALE' ? '[WHOLESALE]' : '[RETAIL]';

      text += `${i + 1}. *Invoice No:* #${invNo} ${billingType}\n`;
      text += `   *Created:* ${createdDateTimeStr}\n`;
      text += `   *Total Bill Price:* Rs. ${totalFormatted}\n`;

      // Extract individual payment records
      const paymentsList: any[] = Array.isArray(inv.payments)
        ? inv.payments
        : Array.isArray(inv.paymentHistory)
          ? inv.paymentHistory
          : [];

      if (paymentsList.length > 0) {
        // Sort chronologically ascending
        const sortedPayments = [...paymentsList].sort((a, b) => {
          const tA = new Date(a.createdAt || a.paidAt || 0).getTime();
          const tB = new Date(b.createdAt || b.paidAt || 0).getTime();
          return tA - tB;
        });

        sortedPayments.forEach((p) => {
          const pRawDate = p.createdAt || p.paidAt || p.date;
          let pDateStr = '-';
          let pTimeStr = '';
          if (pRawDate) {
            try {
              const pd = new Date(pRawDate);
              const py = pd.getFullYear();
              const pm = String(pd.getMonth() + 1).padStart(2, '0');
              const pday = String(pd.getDate()).padStart(2, '0');
              pDateStr = `${py}-${pm}-${pday}`;
              pTimeStr = pd.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });
            } catch { }
          }
          const pAmt = Number(p.amount || 0).toLocaleString('en-LK', { minimumFractionDigits: 2 });
          const pMethod = String(p.method || p.paymentMethod || 'CASH').toUpperCase();
          const pTimeDisplay = pTimeStr ? ` (${pTimeStr})` : '';
          const pRef = p.reference ? ` (${p.reference})` : '';

          if (pMethod === 'RETURN_CREDIT') {
            text += `   ↳ *Paid via Return Credit:* ${pDateStr}${pTimeDisplay}${pRef} | Rs. ${pAmt}\n`;
          } else {
            text += `   ↳ Paid: ${pDateStr}${pTimeDisplay} | Rs. ${pAmt} [${pMethod}]${pRef}\n`;
          }
        });
      } else {
        const paidVal = Number(inv.paidAmount || inv.paid || 0);
        if (paidVal > 0) {
          text += `   ↳ Paid: Rs. ${paidVal.toLocaleString('en-LK', { minimumFractionDigits: 2 })}\n`;
        }
      }

      text += `   *Remaining Due: Rs. ${dueFormatted}*\n\n`;
    });

    // Dedicated Recent Settlement / Total Balance Deduction Summary section
    const totalHistoricalDue = invoices.reduce((sum, inv) => sum + Number(inv.totalAmount || inv.total || 0), 0);
    const totalPaidAcrossBills = invoices.reduce((sum, inv) => sum + Number(inv.paidAmount || inv.paid || 0), 0);
    const netDueBalance = outstandingBal > 0 ? outstandingBal : Math.max(0, totalHistoricalDue - totalPaidAcrossBills);

    text += `*RECENT SETTLEMENT / TOTAL BALANCE DEDUCTION SUMMARY:*\n`;
    text += `-------------------------------------------\n`;

    if (rawMasterReceipts.length > 0) {
      text += buildFullPaymentHistorySection(rawMasterReceipts);
    }

    text += `• Total Historical / Previous Due: Rs. ${totalHistoricalDue.toLocaleString('en-LK', { minimumFractionDigits: 2 })}\n`;
    text += `• Total Paid / Settled Across Bills: - Rs. ${totalPaidAcrossBills.toLocaleString('en-LK', { minimumFractionDigits: 2 })}\n`;
    text += `• *Final Net Outstanding Balance Due: Rs. ${netDueBalance.toLocaleString('en-LK', { minimumFractionDigits: 2 })}*\n`;
    text += `-------------------------------------------\n\n`;
  } else if (isZeroBalance && !hasPendingCheques) {
    // Retain clean "No Outstanding Dues" statement when debt is 0 and no cheques exist
    text += `*ACCOUNT STATUS: NO OUTSTANDING DUES*\n`;
    text += `_All prior invoices, credits, and ledger bills are fully settled._\n\n`;
    if (rawMasterReceipts.length > 0) {
      text += buildFullPaymentHistorySection(rawMasterReceipts);
    }
  } else {
    text += `_All prior invoices are fully settled._\n\n`;
    if (rawMasterReceipts.length > 0) {
      text += buildFullPaymentHistorySection(rawMasterReceipts);
    }
  }

  // Recent Return Bills & Credit Notes Section
  const rawReturnBills: any[] = (returnBillsParam && returnBillsParam.length > 0)
    ? returnBillsParam
    : (Array.isArray((cust as any)?.returnBills)
      ? (cust as any).returnBills
      : (Array.isArray((invoices as any)?.returnBills) ? (invoices as any).returnBills : []));

  if (rawReturnBills.length > 0) {
    text += `*RECENT RETURN BILLS & CREDIT NOTES (${rawReturnBills.length}):*\n`;
    text += `-------------------------------------------\n`;
    rawReturnBills.forEach((rb: any, idx: number) => {
      const invNo = rb.invoiceNumber || `INV${rb.id || idx + 1}`;
      const rawDate = rb.createdAt || rb.date;
      let rDateStr = currentDate;
      if (rawDate) {
        try {
          const d = new Date(rawDate);
          rDateStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        } catch {
          rDateStr = String(rawDate);
        }
      }
      const retVal = Math.abs(Number(rb.totalAmount || 0)).toLocaleString('en-LK', { minimumFractionDigits: 2 });
      text += `${idx + 1}. *Invoice No:* #${invNo.replace(/^#/, '')} | *Date:* ${rDateStr} | *Return Value:* Rs. ${retVal}\n`;
      if (rb.returnCreditApplied > 0) {
        text += `   ↳ *Credit Applied To Invoices:* Rs. ${Number(rb.returnCreditApplied).toLocaleString('en-LK', { minimumFractionDigits: 2 })}\n`;
      }
      if (rb.refundedCashAmount > 0) {
        text += `   ↳ *Cash Refunded:* Rs. ${Number(rb.refundedCashAmount).toLocaleString('en-LK', { minimumFractionDigits: 2 })}\n`;
      }
    });
    text += `-------------------------------------------\n\n`;
  }

  // Pending / Unrealized Cheques Section
  if (hasPendingCheques) {
    const totalChequesAmount = chequesList.reduce((sum: number, c: any) => sum + c.amount, 0);
    text += `*PENDING / UNREALIZED CHEQUES:*\n`;
    chequesList.forEach((c: any) => {
      text += `• Chq #${c.chequeNumber} | ${c.bank} | Realize: ${c.realizeDate} | Rs. ${c.amount.toLocaleString('en-LK', { minimumFractionDigits: 2 })}\n`;
    });
    text += `*Total In-Hand Cheques:* Rs. ${totalChequesAmount.toLocaleString('en-LK', { minimumFractionDigits: 2 })}\n\n`;
  }

  text += `-------------------------------------------\n`;
  if (!isZeroBalance || hasPendingCheques) {
    text += `Please arrange settlement at your earliest convenience.\n`;
  }
  text += `*Bank Transfer / Inquiries:* 041-2268739 / 071-1350123\n`;
  text += `*Store:* Mawarala Road, Makandura, Matara.\n`;
  text += `_Thank you for your valued partnership!_`;

  return text;
};

/**
 * 3. Build Raw Material Stock-In Purchase Notice (To Supplier)
 */
export const generateSupplierStockInWhatsAppMessage = (purchase: any): string => {
  const invNo = purchase.invoiceNumber || `PO-${purchase.id || 'NEW'}`;
  const dateStr = purchase.purchaseDate
    ? new Date(purchase.purchaseDate).toISOString().split('T')[0]
    : new Date().toISOString().split('T')[0];
  const shopName = purchase.shop?.name || 'Supplier Partner';
  const total = Number(purchase.totalAmount || 0);
  const paid = Number(purchase.paidAmount || 0);
  const due = Math.max(0, total - paid);

  let itemsList = '';
  if (Array.isArray(purchase.items)) {
    itemsList = purchase.items
      .map((item: any, i: number) => {
        const name = item.rawMaterialItem?.name || item.name || 'Raw Material';
        const unit = item.rawMaterialItem?.unit || '';
        return `${i + 1}. *${name}*: ${item.quantity} ${unit.toLowerCase()} @ Rs. ${Number(item.pricePerUnit).toLocaleString()} = Rs. ${Number(item.rowTotal).toLocaleString()}`;
      })
      .join('\n');
  }

  const paymentMethod = purchase.paymentMethod ? String(purchase.paymentMethod).toUpperCase() : 'CASH';

  let text = `*RELIANCE MANUFACTURING - MATERIAL STOCK-IN*\n`;
  text += `-------------------------------------------\n`;
  text += `*Supplier:* ${shopName}\n`;
  text += `*Invoice / PO Ref:* ${invNo}\n`;
  text += `*Date:* ${dateStr}\n`;
  text += `*Payment Method:* ${paymentMethod}\n`;
  text += `-------------------------------------------\n\n`;
  text += `*MATERIALS RECEIVED:*\n${itemsList || '- No items list -'}\n\n`;
  text += `-------------------------------------------\n`;
  text += `*Total Invoice Value:* Rs. ${total.toLocaleString()}\n`;
  text += `*Paid Amount:* Rs. ${paid.toLocaleString()}\n`;
  if (due > 0) {
    text += `*Recorded Credit (Due):* Rs. ${due.toLocaleString()}\n`;
  } else {
    text += `*Payment Status:* Fully Settled\n`;
  }
  text += `-------------------------------------------\n`;
  text += `Reliance Manufacturing Division, Makandura.`;

  return text;
};

/**
 * 4. Build Supplier Payable Credit Ledger Statement
 */
export const generateSupplierCreditSummaryWhatsAppMessage = (
  shop: { name: string; creditBalance: number }
): string => {
  let text = `*RELIANCE MANUFACTURING - PAYABLE LEDGER BALANCE*\n`;
  text += `-------------------------------------------\n`;
  text += `*Supplier Shop:* ${shop.name}\n`;
  text += `*As of:* ${new Date().toISOString().split('T')[0]}\n`;
  text += `-------------------------------------------\n\n`;
  text += `*CURRENT OUTSTANDING CREDIT TO PAY:*\n`;
  text += `*Rs. ${Number(shop.creditBalance).toLocaleString()}*\n\n`;
  text += `Payment schedule inquiry and reconciliation confirmation.\n`;
  text += `*Finance Dept:* 041-2268739`;

  return text;
};

/**
 * Safely extracts human-readable user notes from an order notes payload.
 * Handles both plain strings and JSON objects/serialized strings containing system metadata
 * (e.g. `{"userNotes":"...","discountType":"PERCENT"...}`), strictly preventing raw JSON
 * structures from leaking into client-facing WhatsApp receipts.
 *
 * @param notesRaw Raw order notes string or metadata object
 * @returns Sanitized plaintext user notes, or an empty string if absent/empty
 */
export const extractCleanUserNotes = (notesRaw?: any): string => {
  if (!notesRaw) return '';

  // Handle parsed object payload
  if (typeof notesRaw === 'object' && notesRaw !== null) {
    return typeof notesRaw.userNotes === 'string' ? notesRaw.userNotes.trim() : '';
  }

  const trimmed = String(notesRaw).trim();
  if (!trimmed) return '';

  // Check for serialized JSON string payload
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === 'object') {
        if (typeof parsed.userNotes === 'string') {
          return parsed.userNotes.trim();
        }
        // Metadata object without user notes (e.g., only discount settings)
        return '';
      }
    } catch {
      // If parsing fails but looks like serialized JSON containing userNotes or discountType, suppress it
      if (trimmed.includes('"userNotes"') || trimmed.includes('"discountType"')) {
        return '';
      }
      return trimmed;
    }
  }

  // Fallback check against raw JSON text artifacts
  if (trimmed.startsWith('{"') || (trimmed.includes('{"userNotes"') && trimmed.includes('}'))) {
    return '';
  }

  return trimmed;
};

/**
 * 5. Build Formatted Presales Order Summary for Customer WhatsApp Dispatch.
 * Safely parses serialized order notes to extract only plaintext user instructions,
 * preventing JSON metadata leak, and conditionally displays discount breakdowns.
 *
 * @param order Presales order object containing items, customer info, and financials
 * @returns Clean, formatted WhatsApp message string
 */
export const generateSalesOrderWhatsAppMessage = (order: any): string => {
  const createdDate = order.createdAt ? new Date(order.createdAt) : new Date();
  const yyyy = createdDate.getFullYear();
  const mm = String(createdDate.getMonth() + 1).padStart(2, '0');
  const dd = String(createdDate.getDate()).padStart(2, '0');
  const formattedDate = `${yyyy}-${mm}-${dd}`;
  const formattedTime = createdDate.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });

  const orderNo = order.orderNumber || `ORD-${order.id || ''}`;
  const custName = order.customerName || order.customer?.name || 'Valued Customer';
  const subtotal = Number(order.subtotal || 0);
  const discount = Number(order.discount || 0);
  const total = Number(order.totalAmount || (subtotal - discount) || 0);
  const status = String(order.status || 'PENDING').toUpperCase();

  let itemsList = '';
  if (Array.isArray(order.items)) {
    itemsList = order.items
      .map((item: any, i: number) => {
        const name = item.productName || item.variant?.product?.name || 'Garment Item';
        const meta = item.variantName ? ` (${item.variantName})` : (item.sku ? ` (${item.sku})` : '');
        const unitPrice = Number(item.unitPrice || 0).toLocaleString('en-LK');
        const qty = Number(item.quantity || 1);
        const itemDisc = Number(item.discount || 0);
        const discText = itemDisc > 0 ? ` (Disc: -Rs. ${itemDisc.toLocaleString('en-LK')})` : '';
        const lineTotal = Number(item.totalPrice || (qty * (Number(item.unitPrice) || 0) - itemDisc)).toLocaleString('en-LK');
        return `${i + 1}. *${name}*${meta}\n   ${qty} pcs x Rs. ${unitPrice}${discText} = *Rs. ${lineTotal}*`;
      })
      .join('\n');
  }

  let text = `*RELIANCE CLOTHING - PRESALES ORDER*\n`;
  text += `-------------------------------------------\n`;
  text += `*Order No:* #${orderNo}\n`;
  text += `*Date:* ${formattedDate} (${formattedTime})\n`;
  text += `*Status:* ${status}\n`;
  text += `*Customer:* ${custName}\n`;
  if (order.customerPhone || order.customer?.phone) {
    text += `*Contact:* ${order.customerPhone || order.customer?.phone}\n`;
  }
  const custAddr = formatCustomerAddressCity(order);
  if (custAddr && custAddr !== '-') {
    text += `*Address / City:* ${custAddr}\n`;
  }
  if (order.user?.name) {
    text += `*Sales Rep:* ${order.user.name}\n`;
  }
  text += `-------------------------------------------\n\n`;
  text += `*BOOKED ORDER ITEMS:*\n${itemsList || '- No items recorded -'}\n\n`;
  text += `-------------------------------------------\n`;

  // Conditionally render Subtotal and Discount ONLY if an applied discount exists and is > 0
  if (discount > 0) {
    if (subtotal > 0) {
      text += `*Subtotal:* Rs. ${subtotal.toLocaleString('en-LK')}\n`;
    }
    text += `*Discount:* - Rs. ${discount.toLocaleString('en-LK')}\n`;
  }
  text += `*Total Order Value:* *Rs. ${total.toLocaleString('en-LK')}*\n`;

  // Safely extract and render user-entered notes only; suppresses raw JSON metadata
  const userNotes = extractCleanUserNotes(order.notes);
  if (userNotes) {
    text += `*Notes:* ${userNotes}\n`;
  }

  text += `-------------------------------------------\n`;
  text += `*Reliance Clothing*, Makandura, Matara.\n`;
  text += `*Tel:* 041-2268739 / 071-1350123\n`;
  text += `_Thank you for your order! This booking will be processed and dispatched soon._`;

  return text;
};

/**
 * 6. Build Formatted Return Credit Note / Restock Confirmation WhatsApp Message.
 * Formats itemized return adjustments, reasons, credit note reference, and adjusted invoice totals
 * without standard debt notices or due demands.
 *
 * @param order Invoice/order object containing return details, returnedItems, and customer information
 * @returns Clean, formatted WhatsApp Return Credit Note message string
 */
export const generateReturnCreditNoteWhatsAppMessage = (order: any): string => {
  const createdDate = order.createdAt ? new Date(order.createdAt) : new Date();
  const formattedDate = formatWhatsAppReturnDate(createdDate);
  const formattedTime = createdDate.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });

  const invoiceNo = order.invoiceNumber || order.id || '';
  const custName = order.customerName || order.customer?.name || 'Valued Customer';
  const custPhone = order.customerPhone || order.customer?.phone || '';

  // Extract return records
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
    } catch { }
  }

  let totalReturnCredit = 0;
  const returnLines: string[] = [];

  returnsList.forEach((ret: any) => {
    const retDate = formatWhatsAppReturnDate(ret.returnDate || ret.createdAt || ret.date || order.createdAt);
    const retReason = (ret.reason || 'Restock / Return').trim();
    totalReturnCredit += Number(ret.totalReturnRefund || 0);

    if (Array.isArray(ret.returnedItems) && ret.returnedItems.length > 0) {
      ret.returnedItems.forEach((item: any) => {
        const prodName = item.productName || item.name || 'Garment Item';
        const vDesc = item.variantName
          ? ` (${item.variantName})`
          : item.size || item.color
            ? ` (${item.size || ''}/${item.color || ''})`
            : '';
        const qty = Number(item.returnQty ?? item.quantity ?? 1);
        const refundAmt = Number(item.refundAmount ?? item.amount ?? 0);
        const reason = item.reason ? item.reason.trim() : retReason;
        returnLines.push(
          `• [${retDate}] *${prodName}*${vDesc} [${reason}] - ${qty} pcs (- Rs. ${refundAmt.toLocaleString('en-LK')})`
        );
      });
    } else {
      returnLines.push(
        `• [${retDate}] Return Adjustment [${retReason}] - Rs. ${Number(ret.totalReturnRefund || 0).toLocaleString('en-LK')}`
      );
    }
  });

  const netTotal = Number(order.totalAmount || 0);

  let text = `*RELIANCE CLOTHING - RETURN CREDIT NOTE / RESTOCK RECEIPT*\n`;
  text += `-------------------------------------------\n`;
  text += `*Credit Note Ref:* #RET-INV${invoiceNo}\n`;
  text += `*Original Invoice:* #INV${invoiceNo}\n`;
  text += `*Date:* ${formattedDate} (${formattedTime})\n`;
  text += `*Customer:* ${custName}\n`;
  if (custPhone) {
    text += `*Contact:* ${custPhone}\n`;
  }
  const custAddr = formatCustomerAddressCity(order);
  if (custAddr && custAddr !== '-') {
    text += `*Address / City:* ${custAddr}\n`;
  }
  text += `-------------------------------------------\n\n`;
  text += `*RETURNED & RESTOCKED ITEMS:*\n`;
  text += `${returnLines.length > 0 ? returnLines.join('\n') : '- No return line details recorded -\n'}\n\n`;
  text += `-------------------------------------------\n`;
  text += `*Total Return Credit Value:* *Rs. ${totalReturnCredit.toLocaleString('en-LK')}*\n`;
  text += `*Adjusted Net Invoice Amount:* Rs. ${netTotal.toLocaleString('en-LK')}\n`;
  text += `-------------------------------------------\n`;
  text += `*Reliance Clothing*, Makandura, Matara.\n`;
  text += `*Tel:* 041-2268739 / 071-1350123\n`;
  text += `_Official Return Credit Note & Restock receipt issued by Reliance Clothing._`;

  return text;
};

/**
 * 8. Build Creative WhatsApp Product Inquiry Message & Direct Link
 *
 * Generates a creative, structured message to Reliance Clothing's official WhatsApp number:
 * - Header: *RELIANCE BRANDED MENS CLOTHING — PRODUCT INQUIRY*
 * - Product Name & Style/SKU Code
 * - Selected Variant (Size & Color)
 * - Price (Retail Price or Wholesale Price depending on active link tier)
 * - Direct clickable Single Product View URL
 * - Customer inquiry prompt.
 */
export const buildProductWhatsAppUrl = (
  product: any,
  selectedVariant?: any,
  priceTier: 'wholesale' | 'retail' | 'w' | 'r' = 'retail',
  productUrl?: string,
  companyPhone: string = '94711350123',
  quantity: number = 1,
  selectedSizeItems?: Array<{ color?: string; size: string; qty: number; unitPrice: number }>
): string => {
  if (!product) return '';

  const isWholesale = priceTier === 'wholesale' || priceTier === 'w';
  const variant = selectedVariant || product.variants?.[0] || {};
  const safeQty = Math.max(1, Number(quantity) || 1);

  const price = isWholesale
    ? (variant.wholesalePrice || product.wholesalePrice || variant.retailPrice || 0)
    : (variant.retailPrice || product.retailPrice || 0);

  const priceLabel = isWholesale ? 'Wholesale Price' : 'Retail Price';
  const formattedPrice = `Rs. ${Number(price).toLocaleString('en-LK', { minimumFractionDigits: 2 })}`;
  const totalAmount = price * safeQty;
  const formattedTotal = `Rs. ${Number(totalAmount).toLocaleString('en-LK', { minimumFractionDigits: 2 })}`;

  const styleNo = product.searchKey || variant.sku || product.sku || product.itemCode || `REL-${product.id}`;
  const size = variant.size || 'Standard';
  const color = variant.color || 'Original';

  let resolvedUrl = productUrl;
  if (!resolvedUrl && typeof window !== 'undefined') {
    resolvedUrl = `${window.location.origin}/product/${product.id}${isWholesale ? '?tier=w' : '?tier=r'}`;
  }

  const validSizeItems = Array.isArray(selectedSizeItems)
    ? selectedSizeItems.filter((it) => it.qty > 0)
    : [];
  const isMultiSize = validSizeItems.length > 1;
  const computedTotalQty = isMultiSize
    ? validSizeItems.reduce((sum, it) => sum + it.qty, 0)
    : safeQty;
  const computedGrandTotal = isMultiSize
    ? validSizeItems.reduce((sum, it) => sum + it.qty * it.unitPrice, 0)
    : totalAmount;
  const formattedGrandTotal = `Rs. ${Number(computedGrandTotal).toLocaleString('en-LK', { minimumFractionDigits: 2 })}`;

  const greetingLine = `Hello Reliance Atelier! I would like to order ${computedTotalQty} ${computedTotalQty === 1 ? 'piece' : 'pieces'} of [${styleNo}] - ${product.name}. Please confirm availability, size fitting, and order details. Thank you!`;

  const hasDistinctColors = new Set(validSizeItems.map((it) => it.color).filter(Boolean)).size > 1;
  const messageLines = isMultiSize
    ? [
        `*RELIANCE BRANDED MENS CLOTHING — ORDER INQUIRY*`,
        `-------------------------------------------`,
        `*Style / Model No:* ${styleNo}`,
        `*Garment:* ${product.name}`,
        ...(!hasDistinctColors ? [`*Color:* ${validSizeItems[0]?.color || color}`] : []),
        hasDistinctColors ? `*Order Items:*` : `*Order Items:*`,
        ...validSizeItems.map((it) => {
          const prefix = it.color && hasDistinctColors ? `${it.color} — Size ${it.size}` : `Size ${it.size}`;
          return `  • ${prefix}: ${it.qty} ${it.qty === 1 ? 'pc' : 'pcs'} (Rs. ${Number(it.unitPrice).toLocaleString('en-LK', { minimumFractionDigits: 2 })} each)`;
        }),
        `*Total Quantity:* ${computedTotalQty} ${computedTotalQty === 1 ? 'pc' : 'pcs'}`,
        `*Estimated Total:* ${formattedGrandTotal}`,
        `*Product Link:* ${resolvedUrl || '-'}`,
        `-------------------------------------------`,
        greetingLine,
      ]
    : [
        `*RELIANCE BRANDED MENS CLOTHING — ORDER INQUIRY*`,
        `-------------------------------------------`,
        `*Style / Model No:* ${styleNo}`,
        `*Garment:* ${product.name}`,
        `*Quantity:* ${safeQty} ${safeQty === 1 ? 'pc' : 'pcs'}`,
        `*Selected Variant:* Size: ${validSizeItems[0]?.size || size} | Color: ${validSizeItems[0]?.color || color}`,
        `*Unit ${priceLabel}:* ${formattedPrice}`,
        ...(safeQty > 1 ? [`*Estimated Total:* ${formattedTotal}`] : []),
        `*Product Link:* ${resolvedUrl || '-'}`,
        `-------------------------------------------`,
        greetingLine,
      ];

  const fullMessage = messageLines.join('\n');
  const cleanPhone = sanitizeWhatsAppPhone(companyPhone) || '94711350123';
  const encoded = encodeURIComponent(fullMessage);

  return `https://api.whatsapp.com/send?phone=${cleanPhone}&text=${encoded}`;
};

export const openProductWhatsAppInquiry = (
  product: any,
  selectedVariant?: any,
  priceTier: 'wholesale' | 'retail' | 'w' | 'r' = 'retail',
  productUrl?: string,
  companyPhone: string = '94711350123',
  quantity: number = 1,
  selectedSizeItems?: Array<{ color?: string; size: string; qty: number; unitPrice: number }>
) => {
  const url = buildProductWhatsAppUrl(product, selectedVariant, priceTier, productUrl, companyPhone, quantity, selectedSizeItems);
  if (!url) return;

  const isMobile = /Android|iPhone|iPad|iPod/i.test(
    typeof navigator !== 'undefined' ? navigator.userAgent : ''
  );

  const cleanPhone = sanitizeWhatsAppPhone(companyPhone) || '94711350123';
  const encodedText = url.split('&text=')[1] || '';
  const nativeUri = `whatsapp://send?phone=${cleanPhone}&text=${encodedText}`;

  if (isMobile) {
    window.location.href = nativeUri;
    setTimeout(() => {
      window.location.href = url;
    }, 1500);
  } else {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
};

/**
 * Generate Master Receipt / Bulk Payment Settlement WhatsApp Message
 */
export const generateMasterReceiptWhatsAppMessage = (
  cust: { name: string; phone?: string; outstandingBalance?: number },
  receipt: {
    receiptNumber?: string | null;
    totalAmount: number;
    paymentMethod: string;
    reference?: string | null;
    receiptDate: string | Date;
    notes?: string | null;
    payments?: Array<{
      orderId: number;
      amount: number;
      invoiceNumber?: string;
    }>;
  }
): string => {
  const currentDate = new Date(receipt.receiptDate || new Date()).toISOString().split('T')[0];
  let text = `*MASTER RECEIPT / OFFICIAL PAYMENT ACKNOWLEDGEMENT*\n`;
  text += `*RELIANCE CLOTHING - CREDIT MANAGEMENT DIVISION*\n`;
  text += `-------------------------------------------\n`;
  text += `*Customer:* ${cust.name}\n`;
  text += `*Receipt No:* ${receipt.receiptNumber || 'REC'}\n`;
  text += `*Receipt Date:* ${currentDate}\n`;
  text += `*Payment Method:* ${receipt.paymentMethod || 'CASH'}\n`;
  if (receipt.reference) {
    text += `*Reference:* ${receipt.reference}\n`;
  }
  text += `-------------------------------------------\n`;
  text += `*TOTAL AMOUNT RECEIVED:* Rs. ${Number(receipt.totalAmount).toLocaleString('en-LK', { minimumFractionDigits: 2 })}\n`;
  text += `-------------------------------------------\n`;

  if (Array.isArray(receipt.payments) && receipt.payments.length > 0) {
    text += `*CLEARED INVOICES BREAKDOWN:*\n`;
    receipt.payments.forEach((p) => {
      const invNum = p.invoiceNumber || `#INV-${p.orderId}`;
      text += `  • ${invNum}: Cleared Rs. ${Number(p.amount).toLocaleString('en-LK', { minimumFractionDigits: 2 })}\n`;
    });
    text += `-------------------------------------------\n`;
  }

  if (cust.outstandingBalance !== undefined) {
    text += `*Current Remaining Outstanding Due:* Rs. ${Number(cust.outstandingBalance).toLocaleString('en-LK', { minimumFractionDigits: 2 })}\n`;
    text += `-------------------------------------------\n`;
  }

  text += `Thank you for your business!\n`;
  text += `*Finance Hotline:* 041-2268739 / 071-1350123\n`;
  return text;
};



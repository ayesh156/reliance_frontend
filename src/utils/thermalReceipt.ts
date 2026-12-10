import JsBarcode from 'jsbarcode';
import { parseChequeMetadata, formatChequeStatusLabel } from './chequeParser';
import { parseSizeBreakdownJson, formatSizeBreakdownCompact } from './sizeMatrix';

export interface ThermalOrderItem {
  id?: number | string;
  name?: string;
  title?: string;
  productName?: string;
  size?: string;
  color?: string;
  selectedSize?: string;
  selectedColor?: string;
  quantity?: number;
  qty?: number;
  price?: number;
  unitPrice?: number;
  wholesalePrice?: number;
  discount?: number;
  discountType?: 'FIXED' | 'PERCENT' | string;
  discountInput?: number | string;
  discountAmount?: number;
  isReturn?: boolean;
  returnReason?: string;
  variant?: {
    size?: string;
    color?: string;
    product?: {
      name?: string;
    };
  };
  product?: {
    name?: string;
  };
}

export interface ThermalCustomer {
  id?: number | string;
  name?: string;
  phone?: string;
  address?: string;
  city?: string;
  outstandingBalance?: number;
}

export interface ThermalPaymentEntry {
  method?: string;
  amount?: number;
  reference?: string;
  chequeNumber?: string;
  bankName?: string;
  chequeDate?: string | Date;
  chequeStatus?: string;
  fullChequeAmount?: number;
  notes?: string;
  date?: string | Date;
  createdAt?: string | Date;
  paymentDate?: string | Date;
}

export interface ThermalOrder {
  id?: number | string;
  invoiceNumber?: string;
  orderNumber?: string;
  createdAt?: string | Date;
  totalAmount?: number;
  paidAmount?: number;
  tenderedAmount?: number;
  settledDueAmount?: number;
  refundedCashAmount?: number;
  subtotal?: number;
  discount?: number;
  discountAmount?: number;
  discountType?: 'FIXED' | 'PERCENT' | string;
  discountInput?: number | string;
  discountRate?: number;
  discountValue?: number;
  customerName?: string;
  customerPhone?: string;
  customerCity?: string;
  customerAddress?: string;
  userName?: string;
  repName?: string;
  orderType?: 'WHOLESALE' | 'RETAIL' | string;
  source?: string;
  paymentMethod?: string;
  isReturnBill?: boolean;
  isReturnOrder?: boolean;
  user?: {
    id?: number;
    name?: string;
  };
  customer?: ThermalCustomer;
  items?: ThermalOrderItem[];
  payments?: ThermalPaymentEntry[];
  splitPayments?: ThermalPaymentEntry[];
  cheques?: any[];
  matchedCustomer?: any;
}

/**
 * Formats a numeric price/amount for 80mm thermal receipts.
 * Strips trailing `.00` on whole numbers (e.g., 2,890 instead of 2,890.00),
 * rendering two decimal places only when fractional cents exist (e.g., 2,890.50).
 */
export const formatReceiptPrice = (val: number | string | null | undefined): string => {
  const num = Number(val || 0);
  if (isNaN(num)) return '0';
  if (num % 1 === 0) {
    return num.toLocaleString('en-US');
  }
  return num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};

/**
 * Formats line-item or order discount representation for thermal receipt.
 * Appends '%' sign if percentage discount (e.g., "5%"), formats flat numbers via formatReceiptPrice,
 * or displays '-' if zero.
 */
export const formatReceiptDiscount = (
  discountAmt?: number,
  discountType?: string,
  discountInput?: number | string
): string => {
  const isPercent =
    discountType?.toUpperCase() === 'PERCENT' ||
    String(discountInput || '').endsWith('%');

  if (isPercent) {
    const rawPct = typeof discountInput === 'string' ? discountInput.replace('%', '').trim() : discountInput;
    const pct = Number(rawPct);
    if (!isNaN(pct) && pct > 0) {
      return `${pct % 1 === 0 ? pct : pct.toFixed(1)}%`;
    }
  }

  const amt = Number(discountAmt ?? discountInput ?? 0);
  return amt > 0 ? formatReceiptPrice(amt) : '-';
};

/**
 * Formats a timestamp into strict 'YYYY-MM-DD hh:mm A' representation (e.g., '2026-10-23 07:53 PM')
 * using local system time with leading zero padding for standard alignment across thermal POS receipts.
 */
export const formatThermalReceiptDateTime = (dateInput: string | Date | undefined | null): string => {
  const d = dateInput ? new Date(dateInput) : new Date();
  const valid = isNaN(d.getTime()) ? new Date() : d;
  const yyyy = valid.getFullYear();
  const mm = String(valid.getMonth() + 1).padStart(2, '0');
  const dd = String(valid.getDate()).padStart(2, '0');
  let hours = valid.getHours();
  const minutes = String(valid.getMinutes()).padStart(2, '0');
  const ampm = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12;
  hours = hours ? hours : 12;
  const hh = String(hours).padStart(2, '0');
  return `${yyyy}-${mm}-${dd} ${hh}:${minutes} ${ampm}`;
};

/**
 * Generates an SVG CODE128 barcode string representing the invoice number.
 * Tailored for high-contrast, razor-sharp 203 DPI rendering on 80mm thermal printers.
 */
export const generateBarcodeSvg = (text: string): string => {
  if (!text) return '';
  const cleanCode = String(text).trim();

  if (typeof document !== 'undefined') {
    try {
      const svgNode = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      const barcodeFn: any = (JsBarcode as any).default || JsBarcode;
      barcodeFn(svgNode, cleanCode, {
        format: 'CODE128',
        width: 1.8,
        height: 38,
        displayValue: false,
        margin: 0,
        background: 'transparent',
        lineColor: '#000000',
      });
      svgNode.setAttribute('style', 'max-width: 100%; height: 38px; display: block; margin: 0 auto;');
      return svgNode.outerHTML;
    } catch (err) {
      console.warn('JsBarcode SVG generation fallback triggered:', err);
    }
  }

  // Pure SVG barcode fallback
  return `<svg viewBox="0 0 160 36" style="max-width: 100%; height: 36px; display: block; margin: 0 auto;" xmlns="http://www.w3.org/2000/svg">
    <rect width="160" height="36" fill="#fff" />
    <g fill="#000">
      <rect x="4" y="2" width="3" height="32"/>
      <rect x="9" y="2" width="2" height="32"/>
      <rect x="14" y="2" width="4" height="32"/>
      <rect x="21" y="2" width="1" height="32"/>
      <rect x="25" y="2" width="3" height="32"/>
      <rect x="31" y="2" width="2" height="32"/>
      <rect x="36" y="2" width="4" height="32"/>
      <rect x="43" y="2" width="2" height="32"/>
      <rect x="48" y="2" width="3" height="32"/>
      <rect x="54" y="2" width="1" height="32"/>
      <rect x="58" y="2" width="4" height="32"/>
      <rect x="65" y="2" width="2" height="32"/>
      <rect x="70" y="2" width="3" height="32"/>
      <rect x="76" y="2" width="1" height="32"/>
      <rect x="80" y="2" width="4" height="32"/>
      <rect x="87" y="2" width="2" height="32"/>
      <rect x="92" y="2" width="3" height="32"/>
      <rect x="98" y="2" width="2" height="32"/>
      <rect x="103" y="2" width="4" height="32"/>
      <rect x="110" y="2" width="1" height="32"/>
      <rect x="114" y="2" width="3" height="32"/>
      <rect x="120" y="2" width="2" height="32"/>
      <rect x="125" y="2" width="4" height="32"/>
      <rect x="132" y="2" width="2" height="32"/>
      <rect x="137" y="2" width="3" height="32"/>
      <rect x="143" y="2" width="1" height="32"/>
      <rect x="147" y="2" width="4" height="32"/>
      <rect x="154" y="2" width="2" height="32"/>
    </g>
  </svg>`;
};

/**
 * World-Class 80mm English Thermal Receipt Template.
 * Specially tailored for the Xprinter XP-P801A (80mm portable Bluetooth/USB thermal printer).
 * Printable dimensions: 80mm roll width, 72mm effective printable area (576 dots at 203 DPI).
 */
export const generate80mmThermalReceiptHtml = (
  order: ThermalOrder | null | undefined,
  matchedCustomer?: any,
  allCustomers?: any[]
): string => {
  if (!order) return '';

  // Invoice Number Resolution
  const rawId = order.id || order.invoiceNumber || order.orderNumber || '';
  const invoiceNo = order.invoiceNumber
    ? (order.invoiceNumber.startsWith('#') ? order.invoiceNumber : `#${order.invoiceNumber}`)
    : (rawId ? `#INV${rawId}` : '#INV-DRAFT');
  const barcodeValue = String(order.invoiceNumber || (order.id ? `INV${order.id}` : 'INV-DRAFT')).replace('#', '');

  // Date and Time Formatting strictly YYYY-MM-DD hh:mm A
  const dateStr = formatThermalReceiptDateTime(order.createdAt);

  // Billing Type: WHOLESALE or RETAIL
  const isWholesale =
    order.source === 'POS_WHOLESALE' ||
    order.orderType === 'WHOLESALE' ||
    (order as any).type === 'WHOLESALE';
  const billingType = isWholesale ? 'WHOLESALE' : 'RETAIL';

  // Sales Rep Name Resolution
  const salesRepName =
    order.user?.name ||
    order.repName ||
    (order as any).salesRepName ||
    order.userName ||
    '';

  // Customer Details Resolution
  const foundCustFromStore = Array.isArray(allCustomers) && ((order as any)?.customerId || order?.customer?.id)
    ? allCustomers.find((c) => Number(c.id) === Number((order as any)?.customerId || order?.customer?.id))
    : null;
  const liveCustRecord = foundCustFromStore || matchedCustomer || (order as any).matchedCustomer || order.customer;

  const customerName = order.customer?.name || order.customerName || liveCustRecord?.name || 'Walk-in Customer';
  const customerPhone = order.customer?.phone || order.customerPhone || liveCustRecord?.phone || '';
  const customerCityOrRoute =
    order.customer?.city ||
    (order as any).customerCity ||
    (order as any).city ||
    (order as any).route ||
    liveCustRecord?.city ||
    order.customer?.address ||
    '';

  // Financial Figures
  const total = Number(order.totalAmount || 0);
  const isReturnBill = Boolean(order.isReturnBill || order.isReturnOrder || total < 0);
  const billDiscountAmount = Number(order.discountAmount ?? order.discount ?? 0);
  const settledDue = Number(order.settledDueAmount || 0);

  // Authoritative Customer Balance Synchronization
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
    authoritativeCustomerBalance = Number(order.customer?.outstandingBalance ?? liveCustRecord?.outstandingBalance ?? 0);
  }

  const updatedBalance = Number(authoritativeCustomerBalance || 0);

  // Return Bill Ledger Specifics
  const refundedCashAmount = Number(order.refundedCashAmount || 0);
  const creditApplied = Math.abs(total) - refundedCashAmount;
  const previousDueBeforeReturn = updatedBalance + creditApplied;

  // Payments and Paid Amount Resolution
  const rawPaid = Number(order.paidAmount);
  const tendered = order.tenderedAmount !== undefined ? Number(order.tenderedAmount) : rawPaid;
  const paymentMethodLabel = (order.paymentMethod || '').toUpperCase() || (isWholesale ? 'WHOLESALE CREDIT' : 'CASH');

  const paidAmount = !isNaN(rawPaid)
    ? (paymentMethodLabel.includes('CREDIT') && rawPaid === 0 ? 0 : rawPaid)
    : (paymentMethodLabel.includes('CREDIT') ? 0 : Math.min(total, tendered));

  const balanceDue = Math.max(0, Math.round((total - paidAmount) * 100) / 100);
  const changeAmount = Math.max(0, Math.round((tendered - paidAmount - settledDue) * 100) / 100);
  const isCreditOrder = paymentMethodLabel.includes('CREDIT') || balanceDue > 0;
  const currentBillCredit = isCreditOrder ? balanceDue : 0;

  // Previous Due Before Normal Bill
  const previousDueBeforeBill = (order as any).previousDue !== undefined
    ? Math.max(0, Number((order as any).previousDue))
    : Math.max(0, Math.round((updatedBalance - currentBillCredit + settledDue) * 100) / 100);
  const hasCustomerAccount = Boolean((order as any).customerId || order.customer?.id) || customerName !== 'Walk-in Customer';

  // Itemized Payments Construction
  interface ResolvedPayment {
    method: string;
    amount: number;
    reference?: string;
    chequeNumber?: string;
    bankName?: string;
    chequeDate?: string;
    chequeStatus?: string;
    chequeDescription?: string;
    fullChequeAmount?: number;
    residualNotes?: string;
  }
  const itemizedPayments: ResolvedPayment[] = [];

  if (Array.isArray(order.payments) && order.payments.length > 0) {
    order.payments.forEach((p: any) => {
      const amt = Number(p.amount) || 0;
      if (amt > 0) {
        const pMethod = String(p.method || 'CASH').toUpperCase();
        const parsed = parseChequeMetadata(p);
        itemizedPayments.push({
          method: pMethod,
          amount: amt,
          reference: p.reference || (p.notes ? String(p.notes) : undefined),
          chequeNumber: parsed.chequeNumber || p.chequeNumber || undefined,
          bankName: parsed.bankAndTown || p.bankName || undefined,
          chequeDate: parsed.maturityDate || (p.paymentDate ? String(p.paymentDate).split('T')[0] : (p.date ? String(p.date).split('T')[0] : undefined)),
          chequeStatus: parsed.chequeStatus || p.chequeStatus || undefined,
          chequeDescription: p.chequeDescription ? String(p.chequeDescription).trim() : undefined,
          fullChequeAmount: parsed.fullChequeAmount || p.fullChequeAmount || undefined,
          residualNotes: parsed.residualNotes || undefined,
        });
      }
    });
  }

  if (itemizedPayments.length === 0 && Array.isArray(order.splitPayments) && order.splitPayments.length > 0) {
    order.splitPayments.forEach((s) => {
      const amt = Number(s.amount) || 0;
      if (amt > 0) {
        const pMethod = String(s.method || 'CASH').toUpperCase();
        const parsed = parseChequeMetadata(s);
        itemizedPayments.push({
          method: pMethod,
          amount: amt,
          reference: s.reference || undefined,
          chequeNumber: parsed.chequeNumber || s.chequeNumber || undefined,
          bankName: parsed.bankAndTown || s.bankName || undefined,
          chequeDate: parsed.maturityDate || (s.date ? String(s.date).split('T')[0] : undefined),
          chequeStatus: parsed.chequeStatus || s.chequeStatus || undefined,
          fullChequeAmount: parsed.fullChequeAmount || s.fullChequeAmount || undefined,
          residualNotes: parsed.residualNotes || undefined,
        });
      }
    });
  }

  if (itemizedPayments.length === 0 && Array.isArray((order as any).cheques) && (order as any).cheques.length > 0) {
    (order as any).cheques.forEach((c: any) => {
      const amt = Number(c.amount) || 0;
      if (amt > 0 || c.chequeNumber) {
        const parsed = parseChequeMetadata(c);
        itemizedPayments.push({
          method: 'CHEQUE',
          amount: amt,
          chequeNumber: parsed.chequeNumber || c.chequeNumber || undefined,
          bankName: parsed.bankAndTown || c.bankName || undefined,
          chequeDate: parsed.maturityDate || (c.chequeDate ? String(c.chequeDate).split('T')[0] : undefined),
          chequeStatus: parsed.chequeStatus || c.chequeStatus || undefined,
          fullChequeAmount: parsed.fullChequeAmount || c.fullChequeAmount || undefined,
          residualNotes: parsed.residualNotes || undefined,
        });
      }
    });
  }

  if (itemizedPayments.length === 0 && paidAmount > 0) {
    itemizedPayments.push({
      method: paymentMethodLabel.includes('CREDIT') ? 'CASH' : paymentMethodLabel,
      amount: paidAmount,
    });
  }

  // Correlate fullChequeAmount across order.cheques if an overarching cheque object exists
  if (Array.isArray((order as any).cheques)) {
    (order as any).cheques.forEach((c: any) => {
      const cParsed = parseChequeMetadata(c);
      const cNum = cParsed.chequeNumber || c.chequeNumber;
      const cAmt = Number(c.amount) || 0;
      if (cNum && cAmt > 0) {
        itemizedPayments.forEach((ip) => {
          if (ip.chequeNumber && ip.chequeNumber.toLowerCase() === String(cNum).toLowerCase()) {
            if (cAmt > ip.amount) {
              ip.fullChequeAmount = cAmt;
            }
          }
        });
      }
    });
  }

  // 3-Line Items Resolution: Prevents truncation of sizes and long styles
  const items = (order.items || []).map((it: any) => {
    const name =
      it.product?.name ||
      it.variant?.product?.name ||
      it.productName ||
      it.name ||
      it.title ||
      'Item';

    const size = it.size || it.selectedSize || it.variant?.size || '';
    const color = it.color || it.selectedColor || it.variant?.color || '';
    let variantDesc = '';
    if (size && color) {
      variantDesc = `(Size: ${size} / Color: ${color})`;
    } else if (size) {
      variantDesc = `(Size: ${size})`;
    } else if (color) {
      variantDesc = `(Color: ${color})`;
    }

    const qty = Number(it.quantity || it.qty || 1);
    const discount = Number(it.discountAmount ?? it.discount ?? 0);
    const discountType = it.discountType || (String(it.discountInput || '').endsWith('%') ? 'PERCENT' : 'FIXED');
    const discountInput = it.discountInput;
    const isReturnItem = Boolean(
      it.isReturn === true ||
      (it.isReturn !== false && (Number(it.totalPrice) < 0 || (it.price !== undefined && Number(it.price) < 0) || Number(it.quantity) < 0 || Number(it.qty) < 0)) ||
      (isReturnBill && it.isReturn !== false)
    );

    const rate = Number(it.wholesalePrice || it.unitPrice || (it.price ? (Number(it.price) + discount) / Math.abs(qty || 1) : 0));
    const rawLineAmount = it.totalPrice !== undefined ? Number(it.totalPrice) : (it.price !== undefined ? Number(it.price) : (rate * Math.abs(qty)) - discount);
    const amount = isReturnItem ? -Math.abs(rawLineAmount) : Math.abs(rawLineAmount);
    const breakdownFormatted = formatSizeBreakdownCompact(
      parseSizeBreakdownJson((it as any).sizeBreakdownJson ?? (it as any).sizeBreakdown),
      true
    );

    return {
      name,
      variantDesc,
      breakdownFormatted,
      qty: Math.abs(qty),
      rate,
      discount,
      discountType,
      discountInput,
      amount,
      isReturn: isReturnItem,
    };
  });

  const totalItemDiscounts = items.reduce((acc, it) => acc + (Number(it.discount) || 0), 0);
  const grossSubtotal = items.reduce((acc, it) => acc + (it.rate * it.qty), 0) || Number(order.subtotal || (total + totalItemDiscounts + billDiscountAmount) || 0);
  const totalDiscounts = totalItemDiscounts + billDiscountAmount;
  const netBillAmount = isReturnBill ? total : (grossSubtotal - totalDiscounts);

  // Render Strict 3-Line Item Rows
  const itemsRowsHtml = items
    .map(
      (it) => `
      <div style="width: 100%; padding: 4px 0 3px 0; border-bottom: 1px dotted #000000; box-sizing: border-box;">
        <!-- Line 1: Item Name (Bold) with Distinct [RETURN] Tag if returned -->
        <div style="font-weight: 800; font-size: 13px; line-height: 1.25; word-break: break-word; text-align: left; width: 100%; color: #000000 !important;">
          ${it.isReturn ? '<span style="display: inline-block; font-weight: 900; background: #000000; color: #ffffff; padding: 0 4px; font-size: 10px; margin-right: 4px; border-radius: 2px;">[RETURN]</span>' : ''}
          ${it.name}
        </div>
        <!-- Line 2: Size & Color enclosed in brackets (small font, left-aligned) -->
        ${it.variantDesc ? `
        <div style="font-size: 11px; font-weight: 700; text-align: left; width: 100%; margin-top: 1px; color: #000000 !important; word-break: break-word;">
          ${it.variantDesc}
        </div>` : ''}
        ${it.breakdownFormatted ? `
        <div style="font-size: 10px; font-weight: 700; text-align: left; width: 100%; margin-top: 1px; color: #000000 !important; word-break: break-word;">
          Breakdown: ${it.breakdownFormatted}
        </div>` : ''}
        <!-- Line 3: Strict Flex Space-Between (Qty @ Rate on left, Total flush right aligned under TOTAL (RS.)) -->
        <div style="display: flex; justify-content: space-between; align-items: baseline; width: 100%; font-size: 12px; font-weight: 700; margin-top: 2px; color: #000000 !important; box-sizing: border-box;">
          <span style="text-align: left;">
            ${it.qty} @ ${formatReceiptPrice(it.rate)}${it.discount > 0 ? ` <span style="font-size: 10px; font-weight: 700;">(-${formatReceiptDiscount(it.discount, it.discountType, it.discountInput)})</span>` : ''}
          </span>
          <span style="font-weight: 900; text-align: right; white-space: nowrap;">
            ${it.isReturn ? '-' : ''}${formatReceiptPrice(Math.abs(it.amount))}
          </span>
        </div>
      </div>`
    )
    .join('');

  // Itemized Payment Lines HTML with Vertical Particulars Alignment
  const paymentsHtml = itemizedPayments
    .map((p) => {
      const isChq = p.method === 'CHEQUE';
      const chqNum = p.chequeNumber;
      const bName = p.bankName;
      const chqDate = p.chequeDate;
      const ref = p.reference;

      let detailsHtml = '';
      const chqStatusLabel = isChq && p.chequeStatus ? formatChequeStatusLabel(p.chequeStatus) : '';
      const isReturnedChq = isChq && chqStatusLabel === 'RETURNED';
      if (isChq && (chqNum || bName || chqDate || p.chequeStatus || p.chequeDescription || p.residualNotes || (p.fullChequeAmount && p.fullChequeAmount > p.amount))) {
        detailsHtml = `
        <div style="font-size: 10px; line-height: 1.3; font-weight: 700; padding-left: 5px; border-left: 1.5px solid #000000; margin-top: 1.5px; margin-bottom: 2px; width: 100%; box-sizing: border-box;">
          ${chqNum ? `<div class="flex-between"><span>&bull; Cheque #:</span><span style="font-weight: 800; text-align: right; white-space: nowrap;">${chqNum}</span></div>` : ''}
          ${bName ? `<div class="flex-between"><span style="max-width: 45%; white-space: nowrap;">&bull; Bank &amp; Town:</span><span style="font-weight: 800; text-align: right; max-width: 55%; word-break: break-word; overflow: hidden;">${bName}</span></div>` : ''}
          ${chqDate ? `<div class="flex-between"><span>&bull; Pass / Maturity:</span><span style="font-weight: 800; text-align: right; white-space: nowrap;">${chqDate}</span></div>` : ''}
          ${p.chequeStatus ? `<div class="flex-between"><span>&bull; Status:</span><span style="font-weight: 900; text-transform: uppercase; text-align: right;${isReturnedChq ? ' border: 1px solid #000000; color: #000000; background: transparent; padding: 0 3px;' : ''}">${isReturnedChq ? '[RETURNED]' : chqStatusLabel}</span></div>` : ''}
          ${p.chequeDescription ? `<div class="flex-between"><span style="max-width: 40%;">&bull; Note / Reason:</span><span style="font-weight: 800; text-align: right; max-width: 60%; word-break: break-word;">${p.chequeDescription}</span></div>` : ''}
          ${p.fullChequeAmount && p.fullChequeAmount > p.amount ? `
          <div style="border-top: 1px dashed #000000; padding-top: 1.5px; margin-top: 1.5px; width: 100%; box-sizing: border-box;">
            <div class="flex-between"><span>&bull; Full Chq Val:</span><span style="font-weight: 800; text-align: right; white-space: nowrap;">Rs. ${formatReceiptPrice(p.fullChequeAmount)}</span></div>
            <div class="flex-between"><span>&bull; Bill Allocated:</span><span style="font-weight: 800; text-align: right; white-space: nowrap;">Rs. ${formatReceiptPrice(p.amount)}</span></div>
          </div>` : ''}
          ${p.residualNotes ? `<div class="flex-between"><span style="max-width: 40%;">&bull; Details:</span><span style="font-weight: 800; text-align: right; max-width: 60%; word-break: break-word;">${p.residualNotes}</span></div>` : ''}
        </div>`;
      } else if (!isChq && (ref || p.residualNotes)) {
        detailsHtml = `
        <div style="font-size: 9.5px; line-height: 1.3; font-weight: 700; padding-left: 5px; border-left: 1.5px solid #000000; margin-top: 1.5px; margin-bottom: 2px; width: 100%; box-sizing: border-box;">
          <div class="flex-between"><span style="max-width: 40%;">&bull; Ref / Info:</span><span style="font-weight: 800; text-align: right; max-width: 60%; word-break: break-word;">${p.residualNotes || ref}</span></div>
        </div>`;
      }

      return `
      <div style="margin-bottom: 3px; width: 100%; box-sizing: border-box;">
        <div class="flex-between">
          <span style="font-weight: 800;">Paid (${p.method}):</span>
          <span style="font-weight: 900; text-align: right; white-space: nowrap;">${p.amount > 0 ? '+' : ''}${formatReceiptPrice(p.amount)}</span>
        </div>
        ${detailsHtml}
      </div>`;
    })
    .join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>Receipt-${invoiceNo.replace('#', '')}</title>
  <style>
    @page {
      size: 72mm auto;
      margin: 0;
    }
    @media print {
      @page {
        size: 72mm auto;
        margin: 0;
      }
      html, body {
        width: 72mm !important;
        max-width: 72mm !important;
        margin: 0 auto !important;
        padding: 0 !important;
        height: auto !important;
        min-height: 0 !important;
        font-family: 'Courier New', Courier, monospace !important;
        font-size: 11.5px !important;
        font-weight: 700 !important;
        color: #000000 !important;
        background: #ffffff !important;
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
      }
      #invoice-root {
        width: 72mm !important;
        max-width: 72mm !important;
        margin: 0 auto !important;
        padding: 0 2mm !important;
        box-sizing: border-box !important;
        overflow: hidden !important;
        word-break: break-word !important;
        height: auto !important;
        min-height: 0 !important;
      }
    }
    * {
      box-sizing: border-box;
      color: #000000 !important;
      font-family: 'Courier New', Courier, monospace !important;
      font-weight: 700 !important;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    html {
      width: 100%;
      height: auto;
      min-height: 0;
      background: #ffffff;
    }
    body {
      margin: 0 auto;
      padding: 0;
      width: 72mm !important;
      max-width: 72mm !important;
      height: auto;
      min-height: 0;
      font-family: 'Courier New', Courier, monospace;
      font-size: 11.5px;
      font-weight: 700;
      line-height: 1.3;
      color: #000000 !important;
      background-color: #ffffff;
      box-sizing: border-box;
    }
    .text-center { text-align: center; }
    .text-right { text-align: right; }
    .dashed-sep { border-top: 1.5px dashed #000000; margin: 5px 0; width: 100%; }
    .dotted-sep { border-top: 1px dotted #000000; margin: 4px 0; width: 100%; }
    .solid-sep { border-top: 1.5px solid #000000; margin: 4px 0; width: 100%; }
    .double-sep { border-top: 2.5px double #000000; margin: 4px 0; width: 100%; }
    .flex-between {
      width: 100% !important;
      display: flex !important;
      justify-content: space-between !important;
      align-items: baseline !important;
      box-sizing: border-box !important;
    }
    .receipt-logo {
      width: 48px;
      height: 48px;
      object-fit: contain;
      display: block;
      filter: grayscale(100%) contrast(300%) brightness(90%);
    }
  </style>
</head>
<body>
  <div id="invoice-root" style="width: 72mm !important; max-width: 72mm !important; box-sizing: border-box !important; padding: 0 2mm !important; margin: 0 auto; overflow: hidden; word-break: break-word; height: auto; min-height: 0; background: #ffffff;">
    <!-- Header: Centered Flexbox with Logo left & Brand text right -->
    <div style="width: 100%; text-align: center; margin-bottom: 4px;">
      <div style="display: flex; align-items: center; justify-content: center; gap: 10px; margin-bottom: 4px;">
        <img
          src="/images/logo.jpg"
          alt="RELIANCE"
          class="receipt-logo"
          style="width: 48px; height: 48px; object-fit: contain; filter: grayscale(100%) contrast(300%) brightness(90%); flex-shrink: 0; display: block; margin: 0;"
        />
        <div style="display: flex; flex-direction: column; justify-content: center; text-align: left;">
          <div style="font-size: 24px; font-weight: 900; letter-spacing: 2px; line-height: 1; text-transform: uppercase;">
            RELIANCE
          </div>
          <div style="font-size: 10px; font-weight: 800; letter-spacing: 0.8px; text-transform: uppercase; line-height: 1.2; margin-top: 2px;">
            BRANDED MENS CLOTHING
          </div>
        </div>
      </div>
      <div style="font-size: 11px; font-weight: 700; line-height: 1.3; text-align: center;">
        Mawarala Road, Makandura, Matara
      </div>
      <div style="font-size: 11px; font-weight: 700; line-height: 1.3; text-align: center;">
        Hotline: 041-2268739 / 071-1350123
      </div>
      <div style="font-size: 11px; font-weight: 700; line-height: 1.3; text-align: center;">
        Web: relianceapparel.lk
      </div>
    </div>

    <div class="dashed-sep"></div>

    <!-- Invoice & Rep Meta: Tight Single-Line Layout -->
    <div style="width: 100%; font-size: 11.5px; line-height: 1.35; font-weight: 700;">
      <div class="flex-between" style="white-space: nowrap;">
        <span>INVOICE:</span>
        <span style="font-weight: 900; font-size: 12.5px; text-align: right;">${invoiceNo}</span>
      </div>
      <div class="flex-between" style="white-space: nowrap;">
        <span>Date &amp; Time:</span>
        <span style="font-weight: 700; text-align: right;">${dateStr}</span>
      </div>
      ${salesRepName ? `
      <div class="flex-between" style="white-space: nowrap;">
        <span>Sales Rep:</span>
        <span style="font-weight: 800; text-align: right;">${salesRepName}</span>
      </div>` : ''}
      <div class="flex-between" style="white-space: nowrap;">
        <span>Billing Type:</span>
        <span style="font-weight: 800; text-transform: uppercase; text-align: right;">${billingType}</span>
      </div>

      <div class="dotted-sep"></div>

      <div class="flex-between" style="white-space: nowrap;">
        <span>Customer:</span>
        <span style="font-weight: 800; text-align: right; max-width: 65%; overflow: hidden; text-overflow: ellipsis;">${customerName}</span>
      </div>
      ${customerPhone ? `
      <div class="flex-between" style="white-space: nowrap;">
        <span>Phone:</span>
        <span style="font-weight: 700; text-align: right;">${customerPhone}</span>
      </div>` : ''}
      ${customerCityOrRoute ? `
      <div class="flex-between" style="white-space: nowrap;">
        <span>City / Route:</span>
        <span style="text-align: right; max-width: 65%; font-weight: 700; overflow: hidden; text-overflow: ellipsis;">${customerCityOrRoute}</span>
      </div>` : ''}
    </div>

    <div class="dashed-sep"></div>

    <!-- Itemized Items Matrix Header -->
    <div style="width: 100%; display: flex; justify-content: space-between; align-items: center; font-size: 11.5px; font-weight: 800; border-bottom: 1.5px dashed #000000; padding-bottom: 3px; text-transform: uppercase; box-sizing: border-box;">
      <span style="text-align: left;">ITEMS &amp; DETAILS</span>
      <span style="text-align: right; white-space: nowrap;">TOTAL (RS.)</span>
    </div>

    <!-- 3-Line Layout Item Rows -->
    <div style="width: 100%; margin: 2px 0;">
      ${itemsRowsHtml}
    </div>

    <div class="dashed-sep"></div>

    <!-- Strict Financial Ledger Breakdown (No redundant Rs. prefix) -->
    <div style="width: 100%; font-size: 12.5px; line-height: 1.45; font-weight: 700;">
      <div class="flex-between">
        <span>Sub Total (Gross):</span>
        <span style="font-weight: 700; text-align: right; white-space: nowrap;">${formatReceiptPrice(grossSubtotal)}</span>
      </div>
      ${totalDiscounts > 0 ? `
      <div class="flex-between" style="font-weight: 700;">
        <span>Total Discounts:</span>
        <span style="text-align: right; white-space: nowrap;">-${formatReceiptPrice(totalDiscounts)}</span>
      </div>` : ''}
      <div class="flex-between" style="font-size: 13.5px; font-weight: 900; border-top: 1.5px solid #000000; border-bottom: 1.5px solid #000000; padding: 4px 0; margin: 4px 0;">
        <span>NET BILL AMOUNT:</span>
        <span style="text-align: right; white-space: nowrap;">${formatReceiptPrice(netBillAmount)}</span>
      </div>

      ${isReturnBill ? `
      <!-- Return Bill Financial Ledger -->
      ${refundedCashAmount > 0 && creditApplied <= 0 ? `
      <div class="flex-between" style="font-weight: 800;">
        <span>Cash Refunded to Customer:</span>
        <span style="text-align: right; white-space: nowrap;">${formatReceiptPrice(refundedCashAmount)}</span>
      </div>
      ${updatedBalance > 0 ? `
      <div class="flex-between">
        <span>Credit Due (Unchanged):</span>
        <span style="font-weight: 700; text-align: right; white-space: nowrap;">${formatReceiptPrice(updatedBalance)}</span>
      </div>` : ''}
      ` : `
      <div class="flex-between">
        <span>Previous Due (Before Return):</span>
        <span style="font-weight: 700; text-align: right; white-space: nowrap;">${formatReceiptPrice(previousDueBeforeReturn)}</span>
      </div>
      <div class="flex-between" style="font-weight: 800;">
        <span>Deducted (Return Credit):</span>
        <span style="text-align: right; white-space: nowrap;">-${formatReceiptPrice(creditApplied)}</span>
      </div>
      ${refundedCashAmount > 0 ? `
      <div class="flex-between" style="font-weight: 700;">
        <span>Cash Refunded:</span>
        <span style="text-align: right; white-space: nowrap;">${formatReceiptPrice(refundedCashAmount)}</span>
      </div>` : ''}
      <div class="flex-between" style="font-size: 13.5px; font-weight: 900; border-top: 2px solid #000000; padding-top: 4px; margin-top: 4px;">
        <span>UPDATED OUTSTANDING:</span>
        <span style="text-align: right; white-space: nowrap;">${formatReceiptPrice(updatedBalance)}</span>
      </div>
      `}
      ` : `
      <!-- Standard Invoice Financial Ledger -->
      ${hasCustomerAccount ? `
      <div class="flex-between">
        <span>Previous Due (Before Bill):</span>
        <span style="font-weight: 700; text-align: right; white-space: nowrap;">${previousDueBeforeBill > 0 ? `-${formatReceiptPrice(previousDueBeforeBill)}` : '0.00'}</span>
      </div>` : ''}

      ${paymentsHtml}

      ${(() => {
        const returnedChqSum = itemizedPayments
          .filter((p) => p.method === 'CHEQUE' && formatChequeStatusLabel(p.chequeStatus) === 'RETURNED')
          .reduce((s, p) => s + (Number(p.amount) || 0), 0);
        return returnedChqSum > 0
          ? `<div class="flex-between" style="font-weight: 800;"><span>Returned Cheque(s):</span><span style="text-align: right; white-space: nowrap;">${formatReceiptPrice(returnedChqSum)}</span></div>`
          : '';
      })()}

      ${balanceDue > 0 && hasCustomerAccount ? `
      <div class="flex-between" style="font-weight: 700;">
        <span>Bill Credit (Unpaid):</span>
        <span style="text-align: right; white-space: nowrap;">-${formatReceiptPrice(balanceDue)}</span>
      </div>` : ''}

      ${settledDue > 0 ? `
      <div class="flex-between" style="font-weight: 700;">
        <span>Settled from Previous Due:</span>
        <span style="text-align: right; white-space: nowrap;">-${formatReceiptPrice(settledDue)}</span>
      </div>` : ''}

      ${hasCustomerAccount ? `
      <div class="flex-between" style="font-size: 13.5px; font-weight: 900; border-top: 2px solid #000000; padding-top: 4px; margin-top: 4px;">
        <span>UPDATED OUTSTANDING:</span>
        <span style="text-align: right; white-space: nowrap;">${formatReceiptPrice(updatedBalance)}</span>
      </div>` : `
      ${balanceDue > 0 ? `
      <div class="flex-between" style="font-weight: 800;">
        <span>Balance Due:</span>
        <span style="text-align: right; white-space: nowrap;">${formatReceiptPrice(balanceDue)}</span>
      </div>` : ''}
      ${changeAmount > 0 ? `
      <div class="flex-between" style="font-weight: 800;">
        <span>Change:</span>
        <span style="text-align: right; white-space: nowrap;">${formatReceiptPrice(changeAmount)}</span>
      </div>` : ''}
      `}
      `}
    </div>

    ${!isReturnBill && total > 0 && balanceDue <= 0 ? `
    <!-- Bold High-Contrast "PAID IN FULL" Stamp for Fully Settled 80mm POS Bill -->
    <div style="margin: 6px auto; padding: 4px 8px; border: 2.5px solid #000000; outline: 1px solid #000000; outline-offset: -4px; text-align: center; width: 80%; max-width: 220px; box-sizing: border-box;">
      <div style="font-size: 15px; font-weight: 900; letter-spacing: 2px; text-transform: uppercase; line-height: 1.2; color: #000000;">
        PAID IN FULL
      </div>
    </div>` : ''}

    <div class="dashed-sep"></div>

    <!-- Footer: Exchange Policy & Partnership Message (Barcode and duplicate invoice no removed) -->
    <div class="text-center" style="width: 100%; text-align: center; margin-top: 8px;">
      <div style="font-size: 11.5px; font-weight: 800; margin-bottom: 2px;">
        Exchangeable within 7 days with this receipt
      </div>
      <div style="font-size: 12px; font-weight: 900; margin-bottom: 3px;">
        Thank you for your valued partnership!
      </div>
      <div style="font-size: 9.5px; font-weight: 700; margin-top: 4px;">
        System by nebulainfinite.com | 0783233760
      </div>
    </div>
  </div>
</body>
</html>`;
};

/**
 * ============================================================================
 * CONSOLIDATED 80MM POS THERMAL CHEQUE RECEIPT
 * Multi-Invoice Single-Cheque Settlements Breakdown
 * ============================================================================
 */
export const generateConsolidatedChequeReceipt80mmHtml = (
  receipt: any
): string => {
  if (!receipt) return '';

  const receiptNumber = receipt.receiptNumber || (receipt.id ? `REC-${receipt.id}` : 'REC-DRAFT');
  const dateStr = formatThermalReceiptDateTime(receipt.receiptDate || receipt.createdAt || new Date());

  const customerName = receipt.customer?.name || receipt.customerName || 'Customer';
  const customerPhone = receipt.customer?.phone || receipt.customerPhone || '';
  const customerAddress = receipt.customer?.address || receipt.customerAddress || '';

  const totalPaid = Number(receipt.totalAmount || 0);
  const remainingBal = Number(receipt.customer?.outstandingBalance ?? receipt.remainingBalance ?? 0);

  // Parse payment / cheque metadata
  const parsedMeta = parseChequeMetadata(receipt);
  const chqNum = parsedMeta.chequeNumber || receipt.chequeNumber || receipt.reference || '-';
  const bName = parsedMeta.bankAndTown || receipt.bankName || '';
  const chqDate = parsedMeta.maturityDate || (receipt.chequeDate ? String(receipt.chequeDate).split('T')[0] : '');

  // Extract covered invoices
  const paymentsList = Array.isArray(receipt.payments) ? receipt.payments : [];

  const invoiceRowsHtml = paymentsList.map((p: any) => {
    const invNo = p.invoiceNumber || p.order?.invoiceNumber || (p.orderId ? `INV#${p.orderId}` : 'INV');
    const billTotal = Number(p.invoiceTotal || p.order?.totalAmount || 0);
    const paidNow = Number(p.amount || 0);
    const prevPaid = Number(p.invoicePaid || p.order?.paidAmount || 0);
    const dueAfter = Math.max(0, billTotal - (prevPaid > 0 ? prevPaid : paidNow));

    return `
    <tr style="border-bottom: 1px dotted #000000;">
      <td style="padding: 3px 0; text-align: left; font-weight: 800; word-break: break-all;">${invNo}</td>
      <td style="padding: 3px 2px; text-align: right; font-weight: 700;">${formatReceiptPrice(billTotal)}</td>
      <td style="padding: 3px 2px; text-align: right; font-weight: 900;">${formatReceiptPrice(paidNow)}</td>
      <td style="padding: 3px 0; text-align: right; font-weight: 700;">${formatReceiptPrice(dueAfter)}</td>
    </tr>`;
  }).join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>Receipt-${receiptNumber}</title>
  <style>
    @page { size: 72mm auto; margin: 0; }
    @media print {
      html, body {
        width: 72mm !important; max-width: 72mm !important;
        margin: 0 auto !important; padding: 0 !important;
        font-family: 'Courier New', Courier, monospace !important;
        font-size: 11.5px !important; font-weight: 700 !important;
        color: #000000 !important; background: #ffffff !important;
        -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important;
      }
      #receipt-root {
        width: 72mm !important; max-width: 72mm !important;
        margin: 0 auto !important; padding: 0 2mm !important;
        box-sizing: border-box !important;
      }
    }
    * { box-sizing: border-box; color: #000000 !important; font-family: 'Courier New', Courier, monospace !important; font-weight: 700 !important; }
    body {
      margin: 0 auto; padding: 0; width: 72mm !important; max-width: 72mm !important;
      font-size: 11.5px; line-height: 1.3; color: #000000 !important; background-color: #ffffff;
    }
    .text-center { text-align: center; }
    .dashed-sep { border-top: 1.5px dashed #000000; margin: 5px 0; width: 100%; }
    .flex-between { width: 100% !important; display: flex !important; justify-content: space-between !important; align-items: baseline !important; }
    .receipt-logo { width: 44px; height: 44px; object-fit: contain; filter: grayscale(100%) contrast(300%); }
  </style>
</head>
<body>
  <div id="receipt-root" style="width: 72mm !important; max-width: 72mm !important; padding: 0 2mm !important; margin: 0 auto;">
    <!-- Corporate Header -->
    <div style="width: 100%; text-align: center; margin-bottom: 4px;">
      <div style="display: flex; align-items: center; justify-content: center; gap: 8px; margin-bottom: 3px;">
        <img src="/images/logo.jpg" alt="RELIANCE" class="receipt-logo" onerror="this.style.display='none'" />
        <div style="text-align: left;">
          <div style="font-size: 18px; font-weight: 900; letter-spacing: 1.5px; line-height: 1.1;">RELIANCE</div>
          <div style="font-size: 9.5px; font-weight: 700; letter-spacing: 0.8px;">BRANDED MENS CLOTHING</div>
        </div>
      </div>
      <div style="font-size: 9px; line-height: 1.25; font-weight: 700;">
        Mawarala Road, Makandura, Matara<br />
        Hotline: 041-2268739 / 071-1350123
      </div>
      <div style="font-size: 13px; font-weight: 900; margin-top: 4px; padding: 2px 0; border-top: 1.5px solid #000; border-bottom: 1.5px solid #000; letter-spacing: 0.5px;">
        CONSOLIDATED PAYMENT RECEIPT
      </div>
    </div>

    <!-- Receipt Meta -->
    <div style="width: 100%; font-size: 11px; line-height: 1.35; margin: 4px 0;">
      <div class="flex-between">
        <span>Receipt #:</span>
        <span style="font-weight: 800;">${receiptNumber}</span>
      </div>
      <div class="flex-between">
        <span>Date &amp; Time:</span>
        <span style="font-weight: 800;">${dateStr}</span>
      </div>
      <div class="flex-between">
        <span>Customer:</span>
        <span style="font-weight: 800; text-align: right; max-width: 65%; overflow: hidden; text-overflow: ellipsis;">${customerName}</span>
      </div>
      ${customerPhone ? `<div class="flex-between"><span>Phone:</span><span style="font-weight: 700;">${customerPhone}</span></div>` : ''}
      ${customerAddress ? `<div class="flex-between"><span>Address:</span><span style="font-weight: 700; text-align: right; max-width: 65%; overflow: hidden; text-overflow: ellipsis;">${customerAddress}</span></div>` : ''}
    </div>

    <div class="dashed-sep"></div>

    <!-- Payment & Cheque Details Block -->
    <div style="width: 100%; font-size: 11px; line-height: 1.35; margin: 4px 0;">
      <div class="flex-between">
        <span>Payment Method:</span>
        <span style="font-weight: 900; text-transform: uppercase;">${receipt.paymentMethod || 'CHEQUE'}</span>
      </div>
      <div style="font-size: 10px; padding-left: 5px; border-left: 1.5px solid #000; margin: 2px 0;">
        <div class="flex-between"><span>&bull; Cheque #:</span><span style="font-weight: 800;">${chqNum}</span></div>
        ${bName ? `<div class="flex-between"><span>&bull; Bank:</span><span style="font-weight: 800; text-align: right;">${bName}</span></div>` : ''}
        ${chqDate ? `<div class="flex-between"><span>&bull; Maturity Date:</span><span style="font-weight: 800;">${chqDate}</span></div>` : ''}
      </div>
    </div>

    <div class="dashed-sep"></div>

    <!-- Settled Invoices Table -->
    <div style="width: 100%; margin: 4px 0;">
      <div style="font-size: 11px; font-weight: 800; margin-bottom: 3px; text-transform: uppercase;">
        Settled Invoices Breakdown:
      </div>
      <table style="width: 100%; border-collapse: collapse; font-size: 10.5px;">
        <thead>
          <tr style="border-bottom: 1.5px dashed #000000; font-size: 10px; font-weight: 900;">
            <th style="text-align: left; padding: 2px 0;">INV #</th>
            <th style="text-align: right; padding: 2px 2px;">TOTAL</th>
            <th style="text-align: right; padding: 2px 2px;">PAID NOW</th>
            <th style="text-align: right; padding: 2px 0;">DUE</th>
          </tr>
        </thead>
        <tbody>
          ${invoiceRowsHtml || '<tr><td colspan="4" style="text-align: center; padding: 4px 0;">Balance Settlement</td></tr>'}
        </tbody>
      </table>
    </div>

    <div class="dashed-sep"></div>

    <!-- Summary Block -->
    <div style="width: 100%; font-size: 12px; line-height: 1.45; font-weight: 700;">
      <div class="flex-between">
        <span>Invoices Covered:</span>
        <span style="font-weight: 800;">${paymentsList.length || 1} Bill(s)</span>
      </div>
      <div class="flex-between" style="font-size: 13.5px; font-weight: 900; border-top: 1.5px solid #000; border-bottom: 1.5px solid #000; padding: 4px 0; margin: 4px 0;">
        <span>TOTAL PAID (THIS RECEIPT):</span>
        <span style="text-align: right; white-space: nowrap;">${formatReceiptPrice(totalPaid)}</span>
      </div>
      <div class="flex-between" style="font-size: 12.5px; font-weight: 900; padding-top: 2px;">
        <span>CUSTOMER REMAINING DUE:</span>
        <span style="text-align: right; white-space: nowrap;">${formatReceiptPrice(remainingBal)}</span>
      </div>
    </div>

    <!-- 2-Column Signature Section -->
    <div style="display: flex; justify-content: space-between; align-items: flex-end; margin-top: 36px; padding: 0 4px; width: 100%;">
      <div style="text-align: center; width: 45%;">
        <div style="border-top: 1.5px dashed #000; width: 100%; margin-bottom: 3px;"></div>
        <span style="font-size: 9px; font-weight: 800; text-transform: uppercase;">Customer Signature</span>
      </div>
      <div style="text-align: center; width: 45%;">
        <div style="border-top: 1.5px dashed #000; width: 100%; margin-bottom: 3px;"></div>
        <span style="font-size: 9px; font-weight: 800; text-transform: uppercase;">Rep Sign</span>
      </div>
    </div>

    <div class="dashed-sep" style="margin-top: 10px;"></div>

    <!-- Footer -->
    <div class="text-center" style="width: 100%; text-align: center; margin-top: 6px;">
      <div style="font-size: 11.5px; font-weight: 800; margin-bottom: 2px;">
        Payment received with thanks!
      </div>
      <div style="font-size: 9.5px; font-weight: 700; margin-top: 3px;">
        System by nebulainfinite.com | 0783233760
      </div>
    </div>
  </div>
</body>
</html>`;
};

/**
 * ============================================================================
 * DEDICATED CUSTOMER 80MM INVOICE-WISE PAYMENT STATEMENT
 * Full Customer Ledger Breakdown (All Invoices & Payments with Methods)
 * ============================================================================
 */
export const generateCustomerPaymentStatement80mmHtml = (
  statementData: {
    customer: any;
    orders: any[];
  }
): string => {
  if (!statementData || !statementData.customer) return '';

  const { customer, orders = [] } = statementData;
  const printDateStr = formatThermalReceiptDateTime(new Date());

  const customerName = customer.name || 'Valued Customer';
  const customerPhone = customer.phone || '';
  const customerAddress = customer.address || customer.city || '';
  const customerType = customer.type || 'WHOLESALE';

  let totalInvoicedSum = 0;
  let totalPaidSum = 0;
  let methodCash = 0;
  let methodCheque = 0;
  let returnedChequesTotal = 0;
  let methodReturn = 0;
  let methodOther = 0;

  const invoiceBlocksHtml = orders.map((ord: any) => {
    const rawId = ord.invoiceNumber || ord.id;
    const invNo = String(rawId).startsWith('#') ? rawId : `#${rawId}`;
    const invTotal = Number(ord.totalAmount || 0);
    const invPaid = Number(ord.paidAmount || 0);
    const invDue = Math.max(0, invTotal - invPaid);
    const invDate = ord.createdAt ? String(ord.createdAt).split('T')[0] : '';
    const status = ord.status || (invDue <= 0 ? 'PAID' : 'PENDING');

    totalInvoicedSum += invTotal;

    const paymentsList = Array.isArray(ord.payments) ? ord.payments : [];

    const paymentRowsHtml = paymentsList.length > 0
      ? paymentsList.map((p: any) => {
          const amt = Number(p.amount || 0);
          const pMethod = String(p.method || 'CASH').toUpperCase();
          const chqStatusLabel = pMethod === 'CHEQUE' ? formatChequeStatusLabel(p.chequeStatus) : '';
          const isReturnedChq = pMethod === 'CHEQUE' && chqStatusLabel === 'RETURNED';

          if (isReturnedChq) {
            returnedChequesTotal += amt;
          } else {
            totalPaidSum += amt;
            if (pMethod === 'CASH') methodCash += amt;
            else if (pMethod === 'CHEQUE') methodCheque += amt;
            else if (pMethod.includes('RETURN') || pMethod.includes('CREDIT')) methodReturn += amt;
            else methodOther += amt;
          }

          const pDate = p.createdAt ? String(p.createdAt).split('T')[0] : '';
          const parsed = parseChequeMetadata(p);
          const chqNum = parsed.chequeNumber || p.reference;
          const chqDesc = p.chequeDescription ? String(p.chequeDescription).trim() : '';

          const statusTagHtml = pMethod === 'CHEQUE'
            ? (isReturnedChq
                ? ` <span style="border: 1px solid #000000; color: #000000; background: transparent; padding: 0 3px; font-weight: 900; font-size: 9px; white-space: nowrap;">[RETURNED]</span>`
                : ` <span style="font-weight: 800; font-size: 9px; white-space: nowrap;">[${chqStatusLabel}]</span>`)
            : '';

          return `
          <div style="font-size: 10px; line-height: 1.25; margin-left: 6px; padding: 1.5px 0;">
            <div class="flex-between" style="gap: 4px;">
              <span>${pDate} &bull; ${pMethod}:${statusTagHtml}</span>
              <span style="font-weight: 800; white-space: nowrap;${isReturnedChq ? ' text-decoration: line-through;' : ''}">Rs. ${formatReceiptPrice(amt)}</span>
            </div>
            ${chqNum ? `<div style="font-size: 9px; color: #333; margin-left: 8px;">Chq #${chqNum} ${parsed.maturityDate ? '• Due: ' + parsed.maturityDate : ''}</div>` : ''}
            ${chqDesc ? `<div style="font-size: 9px; font-weight: 800; margin-left: 8px; word-break: break-word;">Note: ${chqDesc}</div>` : ''}
          </div>`;
        }).join('')
      : '<div style="font-size: 9.5px; font-style: italic; color: #555; margin-left: 6px; padding: 1px 0;">(No payments recorded)</div>';

    return `
    <div style="margin-bottom: 6px; width: 100%; box-sizing: border-box;">
      <!-- Invoice Header Row -->
      <div style="display: flex; justify-content: space-between; align-items: baseline; font-size: 11px; font-weight: 900; border: 1.5px solid #000000; background: #ffffff; color: #000000 !important; padding: 2px 4px; border-radius: 2px;">
        <span style="color: #000000 !important;">${invNo} • ${invDate}</span>
        <span style="color: #000000 !important;">Rs. ${formatReceiptPrice(invTotal)}</span>
      </div>
      <div style="display: flex; justify-content: space-between; gap: 6px; font-size: 9.5px; font-weight: 800; padding: 2px 3px;">
        <span style="white-space: nowrap;">[${status}]</span>
        <span style="text-align: right; white-space: nowrap;">Paid: Rs. ${formatReceiptPrice(invPaid)} | Bal: Rs. ${formatReceiptPrice(invDue)}</span>
      </div>

      <!-- Payment details nested list -->
      <div style="border-left: 1.5px solid #000; margin-left: 4px; padding-left: 4px; margin-top: 2px;">
        ${paymentRowsHtml}
      </div>

      <div style="border-top: 1px dotted #000; margin: 4px 0;"></div>
    </div>`;
  }).join('');

  const currentOutstanding = Number(customer.outstandingBalance || 0);

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>Statement-${customerName.replace(/[^a-zA-Z0-9]/g, '_')}</title>
  <style>
    @page { size: 72mm auto; margin: 0; }
    @media print {
      html, body {
        width: 72mm !important; max-width: 72mm !important;
        margin: 0 auto !important; padding: 0 !important;
        font-family: 'Courier New', Courier, monospace !important;
        font-size: 11.5px !important; font-weight: 700 !important;
        color: #000000 !important; background: #ffffff !important;
        -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important;
      }
      #statement-root {
        width: 72mm !important; max-width: 72mm !important;
        margin: 0 auto !important; padding: 0 2mm !important;
        box-sizing: border-box !important;
      }
    }
    * { box-sizing: border-box; color: #000000 !important; font-family: 'Courier New', Courier, monospace !important; font-weight: 700 !important; }
    body {
      margin: 0 auto; padding: 0; width: 72mm !important; max-width: 72mm !important;
      font-size: 11.5px; line-height: 1.3; color: #000000 !important; background-color: #ffffff;
    }
    .text-center { text-align: center; }
    .dashed-sep { border-top: 1.5px dashed #000000; margin: 5px 0; width: 100%; }
    .flex-between { width: 100% !important; display: flex !important; justify-content: space-between !important; align-items: baseline !important; }
    .receipt-logo { width: 44px; height: 44px; object-fit: contain; filter: grayscale(100%) contrast(300%); }
  </style>
</head>
<body>
  <div id="statement-root" style="width: 72mm !important; max-width: 72mm !important; padding: 0 2mm !important; margin: 0 auto;">
    <!-- Corporate Header -->
    <div style="width: 100%; text-align: center; margin-bottom: 4px;">
      <div style="display: flex; align-items: center; justify-content: center; gap: 8px; margin-bottom: 3px;">
        <img src="/images/logo.jpg" alt="RELIANCE" class="receipt-logo" onerror="this.style.display='none'" />
        <div style="text-align: left;">
          <div style="font-size: 18px; font-weight: 900; letter-spacing: 1.5px; line-height: 1.1;">RELIANCE</div>
          <div style="font-size: 9.5px; font-weight: 700; letter-spacing: 0.8px;">BRANDED MENS CLOTHING</div>
        </div>
      </div>
      <div style="font-size: 9px; line-height: 1.25; font-weight: 700;">
        Mawarala Road, Makandura, Matara<br />
        Hotline: 041-2268739 / 071-1350123
      </div>
      <div style="font-size: 13px; font-weight: 900; margin-top: 4px; padding: 2px 0; border-top: 1.5px solid #000; border-bottom: 1.5px solid #000; letter-spacing: 0.5px;">
        CUSTOMER PAYMENT STATEMENT
      </div>
    </div>

    <!-- Customer Profile Block -->
    <div style="width: 100%; font-size: 11px; line-height: 1.35; margin: 4px 0;">
      <div class="flex-between">
        <span>Printed At:</span>
        <span style="font-weight: 800;">${printDateStr}</span>
      </div>
      <div class="flex-between">
        <span>Customer:</span>
        <span style="font-weight: 900; text-align: right; max-width: 65%; overflow: hidden; text-overflow: ellipsis;">${customerName}</span>
      </div>
      ${customerPhone ? `<div class="flex-between"><span>Phone:</span><span style="font-weight: 700;">${customerPhone}</span></div>` : ''}
      ${customerAddress ? `<div class="flex-between"><span>Address:</span><span style="font-weight: 700; text-align: right; max-width: 65%; overflow: hidden; text-overflow: ellipsis;">${customerAddress}</span></div>` : ''}
      <div class="flex-between">
        <span>Account Tier:</span>
        <span style="font-weight: 800; text-transform: uppercase;">${customerType}</span>
      </div>
    </div>

    <div class="dashed-sep"></div>

    <!-- Invoice-by-Invoice Ledger -->
    <div style="width: 100%; margin: 4px 0;">
      <div style="font-size: 11px; font-weight: 900; margin-bottom: 4px; text-transform: uppercase;">
        Invoice &amp; Payment History:
      </div>
      ${invoiceBlocksHtml || '<div style="text-align: center; font-size: 11px; padding: 8px 0;">No invoice records found.</div>'}
    </div>

    <div class="dashed-sep"></div>

    <!-- Grand Summary Section -->
    <div style="width: 100%; font-size: 12px; line-height: 1.45; font-weight: 700;">
      <div class="flex-between">
        <span>Total Invoices Count:</span>
        <span style="font-weight: 800;">${orders.length} Invoice(s)</span>
      </div>
      <div class="flex-between">
        <span>Total Invoiced Amount:</span>
        <span style="font-weight: 800;">Rs. ${formatReceiptPrice(totalInvoicedSum)}</span>
      </div>

      <!-- Payment Methods Summary -->
      <div style="font-size: 10.5px; padding: 2px 0 2px 6px; border-left: 1.5px solid #000; margin: 3px 0;">
        <div class="flex-between"><span>&bull; Cash Paid:</span><span style="white-space: nowrap;">Rs. ${formatReceiptPrice(methodCash)}</span></div>
        <div class="flex-between"><span>&bull; Cheque Paid (Valid):</span><span style="white-space: nowrap;">Rs. ${formatReceiptPrice(methodCheque)}</span></div>
        ${returnedChequesTotal > 0 ? `<div class="flex-between" style="font-weight: 900; gap: 4px;"><span style="white-space: nowrap;">&bull; Returned Cheques:</span><span style="white-space: nowrap;">Rs. ${formatReceiptPrice(returnedChequesTotal)}</span></div>` : ''}
        ${methodReturn > 0 ? `<div class="flex-between"><span>&bull; Return Credit:</span><span style="white-space: nowrap;">Rs. ${formatReceiptPrice(methodReturn)}</span></div>` : ''}
        ${methodOther > 0 ? `<div class="flex-between"><span>&bull; Other / Card:</span><span style="white-space: nowrap;">Rs. ${formatReceiptPrice(methodOther)}</span></div>` : ''}
      </div>

      <div class="flex-between" style="font-size: 12px; font-weight: 900; border-top: 1.5px solid #000; padding-top: 3px; margin-top: 3px; gap: 4px;">
        <span style="white-space: nowrap;">TOTAL VALID PAYMENTS:</span>
        <span style="text-align: right; white-space: nowrap;">Rs. ${formatReceiptPrice(totalPaidSum)}</span>
      </div>

      <div class="flex-between" style="font-size: 12.5px; font-weight: 900; border-top: 2px solid #000; border-bottom: 2.5px double #000; padding: 4px 0; margin-top: 4px; gap: 4px;">
        <span style="white-space: nowrap;">CURRENT OUTSTANDING DUE:</span>
        <span style="text-align: right; white-space: nowrap;">Rs. ${formatReceiptPrice(currentOutstanding)}</span>
      </div>
    </div>

    <!-- 2-Column Signature Section -->
    <div style="display: flex; justify-content: space-between; align-items: flex-end; margin-top: 36px; padding: 0 4px; width: 100%;">
      <div style="text-align: center; width: 45%;">
        <div style="border-top: 1.5px dashed #000; width: 100%; margin-bottom: 3px;"></div>
        <span style="font-size: 9px; font-weight: 800; text-transform: uppercase;">Customer Signature</span>
      </div>
      <div style="text-align: center; width: 45%;">
        <div style="border-top: 1.5px dashed #000; width: 100%; margin-bottom: 3px;"></div>
        <span style="font-size: 9px; font-weight: 800; text-transform: uppercase;">Rep Sign</span>
      </div>
    </div>

    <div class="dashed-sep" style="margin-top: 10px;"></div>

    <!-- Footer -->
    <div class="text-center" style="width: 100%; text-align: center; margin-top: 6px;">
      <div style="font-size: 11px; font-weight: 800; margin-bottom: 2px;">
        Official Reliance Account Ledger
      </div>
      <div style="font-size: 9.5px; font-weight: 700; margin-top: 3px;">
        System by nebulainfinite.com | 0783233760
      </div>
    </div>
  </div>
</body>
</html>`;
};

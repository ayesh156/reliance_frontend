import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { formatCustomerAddressCity } from './customerAddress';
import { formatColomboYMD } from './dateUtils';
import {
  loadLogoAsDataUrl,
  drawStandardReportHeader,
  drawStandardReportFooter,
  formatReportTimestamp,
  formatCurrency,
  formatAmountNum,
} from './pdfGenerator';

export { loadLogoAsDataUrl };

// ══════════════════════════════════════════════════════════════════════════════
// 1. DATA CONTRACTS & TYPE DEFINITIONS
// ══════════════════════════════════════════════════════════════════════════════

export interface CustomerDueInvoice {
  id?: string | number;
  invoiceNumber: string;
  createdAt?: string;
  date?: string;
  customerId?: number | null;
  customerName?: string;
  customerPhone?: string;
  subtotal?: number;
  discount?: number;
  totalAmount: number;
  paidAmount: number;
  dueAmount?: number;
  dueBalance?: number;
  isReturnBill?: boolean;
  returnCreditApplied?: number;
  paymentMethod?: string;
  source?: string;
  status?: string;
}

export interface CustomerDueItem {
  invoiceNumber: string;
  date: string;
  invoicedAmt: number;
  paidAmt: number;
  dueBalance: number;
}

export interface CustomerDueGroup {
  customerName: string;
  customerPhone: string;
  customerAddress?: string;
  invoices: CustomerDueItem[];
  totalInvoiced: number;
  totalPaid: number;
  totalDue: number;
}

export interface GenerateCustomerDuesPdfOptions {
  dateRangeLabel?: string;
  generatedBy?: string;
  filename?: string;
  masterReceipt?: {
    receiptNumber?: string | null;
    totalAmount: number;
    paymentMethod: string;
    receiptDate?: string | Date;
    reference?: string | null;
    payments?: Array<{
      orderId: number;
      amount: number;
      invoiceNumber?: string;
    }>;
  };
}

// ══════════════════════════════════════════════════════════════════════════════
// 2. HELPER FUNCTIONS & ASSET PRELOADER (STANDARDIZED)
// ══════════════════════════════════════════════════════════════════════════════

/**
 * Filter invoices where dueBalance > 0 and group strictly by customerId (with case-insensitive fallback).
 * Return bills / negative invoices never create positive dues and instead reduce unapplied dues.
 */
export function filterAndNormalizeDueInvoices(invoices: CustomerDueInvoice[]) {
  const groupMap = new Map<string, {
    customerName: string;
    customerPhone: string;
    customerAddress?: string;
    invoices: CustomerDueItem[];
    totalInvoiced: number;
    totalPaid: number;
    totalDue: number;
    unappliedCreditDeduction: number;
  }>();

  let grandTotalInvoiced = 0;
  let grandTotalPaid = 0;
  let grandTotalDue = 0;
  const flatDueInvoices: CustomerDueItem[] = [];

  for (const inv of invoices) {
    const total = Number(inv.totalAmount || 0);
    const paid = Number(inv.paidAmount || 0);
    const isReturnBill = Boolean(inv.isReturnBill || total < 0);
    const custId = inv.customerId ?? (inv as any).customer?.id ?? null;
    const custName = String(inv.customerName || (inv as any).customer?.name || 'Walk-in Customer').trim();
    const custPhone = String(inv.customerPhone || (inv as any).customer?.phone || '').trim();
    const resolvedAddr = formatCustomerAddressCity(inv);
    const custAddr = resolvedAddr !== '-' ? resolvedAddr : '';
    const groupKey = custId
      ? `id:${Number(custId)}`
      : `name:${custName.toLowerCase()}|||${custPhone.toLowerCase()}`;

    if (isReturnBill) {
      // Return bills never show as positive due; if explicit negative due is passed, deduct from customer group
      const explicitDue = Number(inv.dueBalance ?? inv.dueAmount);
      if (!isNaN(explicitDue) && explicitDue < 0) {
        if (!groupMap.has(groupKey)) {
          groupMap.set(groupKey, {
            customerName: custName,
            customerPhone: custPhone,
            customerAddress: custAddr,
            invoices: [],
            totalInvoiced: 0,
            totalPaid: 0,
            totalDue: 0,
            unappliedCreditDeduction: 0,
          });
        }
        groupMap.get(groupKey)!.unappliedCreditDeduction += Math.abs(explicitDue);
      }
      continue;
    }

    const explicitDue = Number(inv.dueBalance ?? inv.dueAmount);
    const due = Math.round((isNaN(explicitDue) ? Math.max(0, total - paid) : Math.max(0, explicitDue)) * 100) / 100;

    // Strict filter: ONLY include invoices with dueBalance > 0
    if (due <= 0) continue;

    const dateStr = inv.date
      ? formatColomboYMD(inv.date)
      : inv.createdAt
        ? formatColomboYMD(inv.createdAt)
        : '-';

    const item: CustomerDueItem = {
      invoiceNumber: inv.invoiceNumber || 'INV-UNKNOWN',
      date: dateStr,
      invoicedAmt: total,
      paidAmt: paid,
      dueBalance: due,
    };

    flatDueInvoices.push(item);

    if (!groupMap.has(groupKey)) {
      groupMap.set(groupKey, {
        customerName: custName,
        customerPhone: custPhone,
        customerAddress: custAddr,
        invoices: [],
        totalInvoiced: 0,
        totalPaid: 0,
        totalDue: 0,
        unappliedCreditDeduction: 0,
      });
    }

    const group = groupMap.get(groupKey)!;
    group.invoices.push(item);
    group.totalInvoiced += total;
    group.totalPaid += paid;
    group.totalDue += due;
  }

  // Convert map to array, apply any unapplied return credit deductions, filter out settled groups, and sort ASC
  const customerGroups: CustomerDueGroup[] = Array.from(groupMap.values())
    .map((g) => {
      // Sort each customer's invoices chronologically by date, then invoice number
      g.invoices.sort((a, b) => {
        const dateComp = a.date.localeCompare(b.date);
        if (dateComp !== 0) return dateComp;
        return a.invoiceNumber.localeCompare(b.invoiceNumber);
      });

      const netGroupDue = Math.max(0, Math.round((g.totalDue - g.unappliedCreditDeduction) * 100) / 100);

      return {
        customerName: g.customerName,
        customerPhone: g.customerPhone,
        customerAddress: g.customerAddress,
        invoices: g.invoices,
        totalInvoiced: Math.round(g.totalInvoiced * 100) / 100,
        totalPaid: Math.round(g.totalPaid * 100) / 100,
        totalDue: netGroupDue,
      };
    })
    .filter((g) => g.totalDue > 0 && g.invoices.length > 0);

  grandTotalInvoiced = customerGroups.reduce((s, g) => s + g.totalInvoiced, 0);
  grandTotalPaid = customerGroups.reduce((s, g) => s + g.totalPaid, 0);
  grandTotalDue = customerGroups.reduce((s, g) => s + g.totalDue, 0);

  customerGroups.sort((a, b) => a.customerName.localeCompare(b.customerName));

  return {
    customerGroups,
    dueInvoices: flatDueInvoices,
    uniqueCustomersCount: customerGroups.length,
    grandTotalInvoiced: Math.round(grandTotalInvoiced * 100) / 100,
    grandTotalPaid: Math.round(grandTotalPaid * 100) / 100,
    grandTotalDue: Math.round(grandTotalDue * 100) / 100,
  };
}

// ══════════════════════════════════════════════════════════════════════════════
// 3. MASTER CUSTOMER DUES PDF GENERATOR (CUSTOMER-WISE GROUPING)
// ══════════════════════════════════════════════════════════════════════════════

/**
 * Generates the Outstanding Customer Dues PDF report grouped strictly by Customer.
 * Preserves the official header with Reliance logo, monochrome ink-saver cards,
 * and renders dedicated mini-tables for each customer with subtotals.
 */
export async function generateCustomerDuesPdf(
  invoices: CustomerDueInvoice[],
  options: GenerateCustomerDuesPdfOptions = {}
): Promise<jsPDF> {
  const {
    customerGroups,
    uniqueCustomersCount,
    grandTotalInvoiced,
    grandTotalPaid,
    grandTotalDue,
  } = filterAndNormalizeDueInvoices(invoices);

  if (customerGroups.length === 0) {
    throw new Error('No outstanding customer dues found for the selected period (all invoices fully settled).');
  }

  // Pre-load corporate logo asset before PDF document construction
  const logoData = await loadLogoAsDataUrl();

  // A4 portrait in points (matching backend ReportPdfService: 595.28 x 841.89 pt)
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'pt',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth(); // 595.28 pt
  const pageHeight = doc.internal.pageSize.getHeight(); // 841.89 pt
  const startX = 42.5; // 15mm left margin
  const rightMargin = 552.78; // 15mm right margin
  const contentWidth = rightMargin - startX; // 510.28 pt

  const reportTitle = 'OUTSTANDING CUSTOMER DUES REPORT';
  const dateLabel = options.dateRangeLabel || 'All Recorded History';
  const generatedTimestamp = formatReportTimestamp();
  const generatedBy = options.generatedBy || 'System Administrator';

  // ── Master Header Function (100% Visual Parity with Official Reliance Invoice Header) ──
  const drawMasterHeader = (headerTop = 32): number => {
    return drawStandardReportHeader(doc, {
      logoData,
      reportTitle,
      dateRangeLabel: dateLabel,
      generatedTimestamp,
      generatedBy,
      headerTop,
      startX,
      rightMargin,
    });
  };

  let curY = drawMasterHeader(32);

  // ── Summary KPI Metric Boxes (Clean monochrome ink-saver cards) ──
  const kpiCards = [
    { label: 'CUSTOMERS WITH DUES', value: `${uniqueCustomersCount} Customers` },
    { label: 'TOTAL INVOICED', value: formatCurrency(grandTotalInvoiced) },
    { label: 'TOTAL SETTLED', value: formatCurrency(grandTotalPaid) },
    { label: 'OUTSTANDING DUE', value: formatCurrency(grandTotalDue) },
  ];

  const cardGap = 8;
  const cardWidth = (contentWidth - (kpiCards.length - 1) * cardGap) / kpiCards.length;
  const cardHeight = 38;

  kpiCards.forEach((card, idx) => {
    const cardX = startX + idx * (cardWidth + cardGap);
    // Pure white card with clean 0.8px black border
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(0.8);
    doc.rect(cardX, curY, cardWidth, cardHeight, 'FD');

    // Bold black uppercase label
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    doc.setTextColor(0, 0, 0);
    doc.text(card.label, cardX + 6, curY + 12);

    // Bold black metric value
    doc.setFontSize(9.5);
    doc.setTextColor(0, 0, 0);
    doc.text(card.value, cardX + 6, curY + 26);
  });

  curY += cardHeight + 16;

  // ── Dedicated Master Receipt / Full Payment Section (When Present) ──
  if (options.masterReceipt && Number(options.masterReceipt.totalAmount) > 0) {
    const mr = options.masterReceipt;
    const rDateStr = mr.receiptDate
      ? new Date(mr.receiptDate).toISOString().split('T')[0]
      : new Date().toISOString().split('T')[0];

    const mrHead = [
      [
        {
          content: `MASTER RECEIPT / FULL PAYMENT ACKNOWLEDGEMENT (${mr.receiptNumber || 'REC'} - ${rDateStr})`,
          colSpan: 3,
          styles: { halign: 'left', fontStyle: 'bold', fillColor: [240, 253, 244], textColor: [21, 128, 61] },
        },
        {
          content: `Total Paid: Rs. ${formatAmountNum(mr.totalAmount)} (${mr.paymentMethod || 'CASH'})`,
          colSpan: 2,
          styles: { halign: 'right', fontStyle: 'bold', fillColor: [240, 253, 244], textColor: [21, 128, 61] },
        },
      ],
    ];

    const mrBody: any[] = [];
    if (Array.isArray(mr.payments) && mr.payments.length > 0) {
      mr.payments.forEach((p) => {
        mrBody.push([
          { content: p.invoiceNumber || `INV #${p.orderId}`, styles: { fontStyle: 'bold' } },
          { content: 'Cleared Against Debt', colSpan: 2, styles: { textColor: [100, 100, 100] } },
          { content: `Allocated: Rs. ${formatAmountNum(p.amount)}`, colSpan: 2, styles: { halign: 'right', fontStyle: 'bold', textColor: [21, 128, 61] } },
        ]);
      });
    }

    autoTable(doc, {
      startY: curY,
      margin: { left: startX, right: pageWidth - rightMargin },
      theme: 'plain',
      head: mrHead as any,
      body: mrBody,
      headStyles: {
        fontSize: 7.5,
        cellPadding: { top: 4, bottom: 4, left: 4, right: 4 },
        lineColor: [21, 128, 61],
        lineWidth: { top: 0.8, bottom: 0.8, left: 0.8, right: 0.8 },
      },
      bodyStyles: {
        fontSize: 7,
        cellPadding: { top: 3.5, bottom: 3.5, left: 4, right: 4 },
        lineColor: [226, 232, 240],
        lineWidth: { bottom: 0.4 },
      },
    });

    curY = ((doc as any).lastAutoTable?.finalY || curY + 30) + 12;
  }

  // ── Customer-Wise Iteration & Dedicated Mini-Tables ──
  // Proportional 5-column width allocation totaling exactly 510.28 pt (contentWidth):
  // 90 (INV #) + 85 (DATE) + 110 (INVOICED AMT) + 110 (PAID AMT) + 115.28 (DUE BALANCE) = 510.28 pt
  const tableHead = [
    [
      { content: 'INV #', styles: { halign: 'left' } },
      { content: 'DATE', styles: { halign: 'left' } },
      { content: 'INVOICED AMT', styles: { halign: 'right' } },
      { content: 'PAID AMT', styles: { halign: 'right' } },
      { content: 'DUE BALANCE', styles: { halign: 'right' } },
    ],
  ];

  customerGroups.forEach((group, groupIdx) => {
    // Check if remaining page height is sufficient for sub-header + table header + at least 1 row (~75pt)
    if (curY + 75 > 740) {
      doc.addPage();
      drawMasterHeader(35);
      curY = 120;
    }

    // ── Customer Sub-Header ──
    const phoneText = group.customerPhone && group.customerPhone !== '-' ? `  |  Phone: ${group.customerPhone}` : '';
    const addressText = group.customerAddress && group.customerAddress !== '-' ? `  |  Address: ${group.customerAddress}` : '';
    const customerHeading = `Customer: ${group.customerName}${phoneText}${addressText}`;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(0, 0, 0);
    doc.text(customerHeading, startX, curY + 9);

    // Ink-saving crisp subtle hairline rule under the sub-header
    doc.setDrawColor(180, 180, 180);
    doc.setLineWidth(0.6);
    doc.line(startX, curY + 13, rightMargin, curY + 13);

    curY += 17;

    // Mini-table rows for this specific customer
    const tableBody = group.invoices.map((inv) => [
      inv.invoiceNumber,
      inv.date,
      formatAmountNum(inv.invoicedAmt),
      formatAmountNum(inv.paidAmt),
      formatAmountNum(inv.dueBalance),
    ]);

    // Subtotal row showing customer totals
    const tableFoot = [
      [
        {
          content: `CUSTOMER TOTAL DUE (${group.invoices.length} ${group.invoices.length === 1 ? 'INV' : 'INVS'}):`,
          colSpan: 2,
          styles: { halign: 'right', fontStyle: 'bold', textColor: [0, 0, 0] },
        },
        {
          content: formatAmountNum(group.totalInvoiced),
          styles: { halign: 'right', fontStyle: 'bold', textColor: [0, 0, 0] },
        },
        {
          content: formatAmountNum(group.totalPaid),
          styles: { halign: 'right', fontStyle: 'bold', textColor: [0, 0, 0] },
        },
        {
          content: formatCurrency(group.totalDue),
          styles: { halign: 'right', fontStyle: 'bold', textColor: [0, 0, 0] },
        },
      ],
    ];

    autoTable(doc, {
      startY: curY,
      margin: { left: startX, right: pageWidth - rightMargin },
      theme: 'plain',
      head: tableHead as any,
      body: tableBody,
      foot: tableFoot as any,
      headStyles: {
        fillColor: [248, 250, 252], // Minimal off-white shading for high legibility and minimal ink
        textColor: [0, 0, 0],
        fontSize: 7,
        fontStyle: 'bold',
        lineColor: [0, 0, 0],
        lineWidth: { top: 0.8, bottom: 0.8, left: 0, right: 0 },
        cellPadding: { top: 4.5, bottom: 4.5, left: 4, right: 4 },
      },
      bodyStyles: {
        fillColor: [255, 255, 255], // Pure white background to eliminate unnecessary ink usage
        textColor: [0, 0, 0],
        fontSize: 7,
        lineColor: [226, 232, 240], // Light #e2e8f0 row divider
        lineWidth: { bottom: 0.4, top: 0, left: 0, right: 0 },
        cellPadding: { top: 4, bottom: 4, left: 4, right: 4 },
      },
      footStyles: {
        fillColor: [248, 250, 252],
        textColor: [0, 0, 0],
        fontSize: 7.5,
        fontStyle: 'bold',
        lineColor: [0, 0, 0],
        lineWidth: { top: 0.8, bottom: 0.8, left: 0, right: 0 },
        cellPadding: { top: 4.5, bottom: 4.5, left: 4, right: 4 },
      },
      columnStyles: {
        0: { cellWidth: 90, halign: 'left', fontStyle: 'bold' },
        1: { cellWidth: 85, halign: 'left' },
        2: { cellWidth: 110, halign: 'right' },
        3: { cellWidth: 110, halign: 'right' },
        4: { cellWidth: 115.28, halign: 'right', fontStyle: 'bold' },
      },
      pageBreak: 'auto',
      didParseCell: (data) => {
        if (data.section === 'head') {
          if (data.column.index >= 2) {
            data.cell.styles.halign = 'right';
          } else {
            data.cell.styles.halign = 'left';
          }
        }
      },
      didDrawPage: () => {
        drawMasterHeader(32);
      },
    });

    const finalY = (doc as any).lastAutoTable?.finalY || curY + 40;
    // Adequate spacing between current customer's table and next customer's sub-header
    curY = finalY + 16;
  });

  // ── Authorized Sign-off Area (Matching master report template) ──
  let signY = curY + 10;
  const footerNeededHeight = 65;
  if (signY + footerNeededHeight > 750) {
    doc.addPage();
    drawMasterHeader(32);
    signY = 120;
  }

  const signColWidth = (contentWidth - 30) / 3;

  // Prepared By
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.8);
  doc.line(startX, signY + 25, startX + signColWidth, signY + 25);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(0, 0, 0);
  doc.text('PREPARED BY', startX + signColWidth / 2, signY + 34, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.5);
  doc.setTextColor(68, 68, 68);
  doc.text('Finance & Reporting Officer', startX + signColWidth / 2, signY + 44, { align: 'center' });

  // Checked By
  const checkedX = startX + signColWidth + 15;
  doc.line(checkedX, signY + 25, checkedX + signColWidth, signY + 25);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(0, 0, 0);
  doc.text('CHECKED & VERIFIED BY', checkedX + signColWidth / 2, signY + 34, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.5);
  doc.setTextColor(68, 68, 68);
  doc.text('Internal Audit / Accounts', checkedX + signColWidth / 2, signY + 44, { align: 'center' });

  // Authorized By
  const authX = checkedX + signColWidth + 15;
  doc.line(authX, signY + 25, authX + signColWidth, signY + 25);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(0, 0, 0);
  doc.text('AUTHORIZED SIGNATURE', authX + signColWidth / 2, signY + 34, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.5);
  doc.setTextColor(68, 68, 68);
  doc.text('Managing Director / Partner', authX + signColWidth / 2, signY + 44, { align: 'center' });

  // ── Master Page Numbers and Legal Disclaimer ──
  drawStandardReportFooter(doc, 'Outstanding Customer Dues Report', startX, rightMargin);

  const dateTag = formatColomboYMD(new Date());
  const filename = options.filename || `reliance-customer-dues-${dateTag}.pdf`;
  doc.save(filename);

  return doc;
}

export interface TownDuesShopRow {
  id: number;
  name: string;
  phone?: string;
  address?: string;
  monthlySales: number;
  monthlyReturns: number;
  monthlyPaid: number;
  outstandingBalance: number;
}

export interface GenerateTownDuesPdfOptions {
  townName: string;
  dateRangeLabel: string;
  generatedBy?: string;
  shops: TownDuesShopRow[];
}

/**
 * Generates a printable Town-wise Dues & Monthly Sales PDF for field collection reps.
 */
export async function generateTownDuesPdf(options: GenerateTownDuesPdfOptions): Promise<jsPDF> {
  const { townName, dateRangeLabel, generatedBy, shops } = options;
  const sortedShops = [...shops].sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
  );

  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const logoData = await loadLogoAsDataUrl();
  const pageWidth = doc.internal.pageSize.getWidth();
  const startX = 42.5;
  const rightMargin = 552.78;
  const usableWidth = rightMargin - startX;

  let curY = drawStandardReportHeader(doc, {
    logoData,
    reportTitle: `TOWN DUES REPORT - ${townName.toUpperCase()}`,
    dateRangeLabel,
    generatedTimestamp: formatReportTimestamp(),
    generatedBy: generatedBy || 'System Administrator',
    headerTop: 32,
    startX,
    rightMargin,
  });

  const totalSales = sortedShops.reduce((s, r) => s + Number(r.monthlySales || 0), 0);
  const totalReturns = sortedShops.reduce((s, r) => s + Number(r.monthlyReturns || 0), 0);
  const totalPaid = sortedShops.reduce((s, r) => s + Number(r.monthlyPaid || 0), 0);
  const totalOutstanding = sortedShops.reduce((s, r) => s + Number(r.outstandingBalance || 0), 0);

  const kpiCards = [
    { label: 'TOWN / SHOPS', value: `${townName} (${sortedShops.length})` },
    { label: 'MONTHLY SALES', value: formatCurrency(totalSales) },
    { label: 'RETURNS', value: formatCurrency(totalReturns) },
    { label: 'OUTSTANDING DUE', value: formatCurrency(totalOutstanding) },
  ];

  const cardGap = 8;
  const cardW = (usableWidth - cardGap * 3) / 4;
  kpiCards.forEach((card, idx) => {
    const cx = startX + idx * (cardW + cardGap);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(cx, curY, cardW, 38, 4, 4, 'FD');
    doc.setFontSize(7);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(100, 116, 139);
    doc.text(card.label, cx + 8, curY + 13);
    doc.setFontSize(9.5);
    doc.setTextColor(15, 23, 42);
    doc.text(card.value, cx + 8, curY + 29, { maxWidth: cardW - 14 });
  });

  curY += 50;

  const bodyRows = sortedShops.map((s, idx) => [
    String(idx + 1),
    s.name,
    s.phone || '-',
    formatAmountNum(s.monthlySales),
    s.monthlyReturns > 0 ? formatAmountNum(s.monthlyReturns) : '-',
    formatAmountNum(s.monthlyPaid),
    s.outstandingBalance > 0 ? formatAmountNum(s.outstandingBalance) : '0.00',
  ]);

  autoTable(doc, {
    startY: curY,
    margin: { left: startX, right: pageWidth - rightMargin, top: 36, bottom: 45 },
    theme: 'plain',
    head: [[
      { content: '#', styles: { halign: 'center' } },
      { content: 'SHOP NAME', styles: { halign: 'left' } },
      { content: 'PHONE', styles: { halign: 'left' } },
      { content: 'MONTHLY SALES', styles: { halign: 'right' } },
      { content: 'RETURNS', styles: { halign: 'right' } },
      { content: 'PAID', styles: { halign: 'right' } },
      { content: 'OUTSTANDING (RS.)', styles: { halign: 'right' } },
    ]],
    body: bodyRows,
    foot: [[
      '',
      `TOTAL (${sortedShops.length} Shops)`,
      '',
      { content: formatAmountNum(totalSales), styles: { halign: 'right' } },
      { content: totalReturns > 0 ? formatAmountNum(totalReturns) : '-', styles: { halign: 'right' } },
      { content: formatAmountNum(totalPaid), styles: { halign: 'right' } },
      { content: formatAmountNum(totalOutstanding), styles: { halign: 'right' } },
    ]],
    headStyles: {
      fillColor: [248, 250, 252],
      textColor: [30, 41, 59],
      fontSize: 7.5,
      fontStyle: 'bold',
      lineColor: [226, 232, 240],
      lineWidth: { top: 0.8, bottom: 0.8, left: 0, right: 0 },
      cellPadding: { top: 5, bottom: 5, left: 4, right: 4 },
    },
    bodyStyles: {
      textColor: [51, 65, 85],
      fontSize: 8,
      lineColor: [241, 245, 249],
      lineWidth: { bottom: 0.5, top: 0, left: 0, right: 0 },
      cellPadding: { top: 4.5, bottom: 4.5, left: 4, right: 4 },
    },
    footStyles: {
      fillColor: [241, 245, 249],
      textColor: [15, 23, 42],
      fontSize: 8,
      fontStyle: 'bold',
      lineColor: [203, 213, 225],
      lineWidth: { top: 0.8, bottom: 0.8, left: 0, right: 0 },
      cellPadding: { top: 5, bottom: 5, left: 4, right: 4 },
    },
    columnStyles: {
      0: { cellWidth: 24, halign: 'center' },
      1: { cellWidth: 145 },
      2: { cellWidth: 75 },
      3: { cellWidth: 68, halign: 'right' },
      4: { cellWidth: 58, halign: 'right' },
      5: { cellWidth: 65, halign: 'right' },
      6: { cellWidth: 75.28, halign: 'right', fontStyle: 'bold' },
    },
    showHead: 'everyPage',
    showFoot: 'lastPage',
  });

  drawStandardReportFooter(doc, `Town Dues Report - ${townName}`, startX, rightMargin);
  const slug = townName.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  doc.save(`reliance-town-dues-${slug}-${formatColomboYMD(new Date())}.pdf`);
  return doc;
}

export interface ConsolidatedTownGroup {
  town: string;
  isUnassigned?: boolean;
  shops: TownDuesShopRow[];
  monthlySales: number;
  monthlyReturns: number;
  monthlyPaid: number;
  totalOutstanding: number;
}

export interface GenerateConsolidatedTownDuesPdfOptions {
  towns: ConsolidatedTownGroup[];
  dateRangeLabel: string;
  filterScopeLabel?: string;
  generatedBy?: string;
}

/**
 * Generates a single consolidated, Town-wise Sales & Outstanding PDF
 * styled in the official RELIANCE Black Executive Monochrome Template.
 */
export async function generateConsolidatedTownDuesPdf(
  options: GenerateConsolidatedTownDuesPdfOptions
): Promise<jsPDF> {
  const { towns, dateRangeLabel, filterScopeLabel = 'All Shops', generatedBy } = options;

  // Enforce strict ASC Town sorting (Unassigned at bottom) and ASC Shop sorting
  const sortedTowns = [...towns]
    .filter((t) => t.shops && t.shops.length > 0)
    .sort((a, b) => {
      const aUn = Boolean(a.isUnassigned || a.town === 'Unassigned');
      const bUn = Boolean(b.isUnassigned || b.town === 'Unassigned');
      if (aUn !== bUn) return aUn ? 1 : -1;
      return a.town.localeCompare(b.town, undefined, { sensitivity: 'base' });
    })
    .map((t) => ({
      ...t,
      shops: [...t.shops].sort((a, b) =>
        a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
      ),
    }));

  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const logoData = await loadLogoAsDataUrl();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const startX = 42.5;
  const rightMargin = 552.78;
  const usableWidth = rightMargin - startX; // 510.28pt

  const generatedTimestamp = formatReportTimestamp();

  // 1. Executive Monochrome Header
  let curY = drawStandardReportHeader(doc, {
    logoData,
    reportTitle: 'TOWN-WISE SALES & OUTSTANDING REPORT',
    metaRows: [
      { label: 'PERIOD:', value: dateRangeLabel, isBold: true },
      { label: 'SCOPE:', value: filterScopeLabel, isBold: true },
      { label: 'GENERATED:', value: generatedTimestamp, isBold: false },
      { label: 'PRINTED BY:', value: generatedBy || 'System Administrator', isBold: false },
    ],
    headerTop: 32,
    startX,
    rightMargin,
  });

  // Grand Totals
  const totalShops = sortedTowns.reduce((s, t) => s + t.shops.length, 0);
  const grandSales = sortedTowns.reduce(
    (s, t) => s + t.shops.reduce((ss, r) => ss + Number(r.monthlySales || 0), 0),
    0
  );
  const grandReturns = sortedTowns.reduce(
    (s, t) => s + t.shops.reduce((ss, r) => ss + Number(r.monthlyReturns || 0), 0),
    0
  );
  const grandPaid = sortedTowns.reduce(
    (s, t) => s + t.shops.reduce((ss, r) => ss + Number(r.monthlyPaid || 0), 0),
    0
  );
  const grandOutstanding = sortedTowns.reduce(
    (s, t) => s + t.shops.reduce((ss, r) => ss + Number(r.outstandingBalance || 0), 0),
    0
  );

  // 2. Sharp Black-Framed Summary Strip (5 KPI Boxes)
  const kpiCards = [
    { label: 'TOWNS & SHOPS', value: `${sortedTowns.length} Towns • ${totalShops} Shops`, highlight: false },
    { label: 'MONTHLY SALES', value: formatCurrency(grandSales), highlight: false },
    { label: 'TOTAL RETURNS', value: formatCurrency(grandReturns), highlight: false },
    { label: 'TOTAL PAID', value: formatCurrency(grandPaid), highlight: false },
    { label: 'TOTAL OUTSTANDING', value: formatCurrency(grandOutstanding), highlight: true },
  ];

  const cardGap = 6;
  const cardW = (usableWidth - cardGap * 4) / 5;
  const cardH = 38;

  kpiCards.forEach((card, idx) => {
    const cx = startX + idx * (cardW + cardGap);
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(17, 17, 17);
    doc.setLineWidth(card.highlight ? 1.2 : 0.7);
    doc.rect(cx, curY, cardW, cardH, 'FD');

    if (card.highlight) {
      // Crisp 2.5pt solid-black top accent rule (ink-saving, white card body)
      doc.setFillColor(0, 0, 0);
      doc.rect(cx, curY, cardW, 2.5, 'F');
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.2);
    doc.setTextColor(68, 68, 68);
    doc.text(card.label, cx + 6, curY + 13);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(0, 0, 0);
    doc.text(card.value, cx + 6, curY + 28, { maxWidth: cardW - 10 });
  });

  curY += cardH + 14;

  // Column widths summing to 510.28pt
  const colWidths = {
    0: 22,    // #
    1: 148,   // SHOP NAME
    2: 72,    // PHONE
    3: 70,    // MONTHLY SALES
    4: 58,    // RETURNS
    5: 66,    // PAID
    6: 74.28, // OUTSTANDING (RS.)
  };

  // 3. Creative Town-by-Town Topic Sections
  sortedTowns.forEach((townGroup, townIdx) => {
    const townSales = townGroup.shops.reduce((s, r) => s + Number(r.monthlySales || 0), 0);
    const townDue = townGroup.shops.reduce((s, r) => s + Number(r.outstandingBalance || 0), 0);

    // Zero Orphaned Town Headers: ensure room for banner (20pt) + table head (18pt) + >= 1 row (18pt) + buffer
    if (curY + 62 > pageHeight - 48) {
      doc.addPage();
      curY = 36;
    }

    // Ink-Saving Crisp Bordered White Town Topic Header (1.2pt outline + 3pt left black accent)
    const bannerH = 20;
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(17, 17, 17);
    doc.setLineWidth(1.2);
    doc.rect(startX, curY, usableWidth, bannerH, 'FD');

    // 3pt left black accent bar
    doc.setFillColor(0, 0, 0);
    doc.rect(startX, curY, 3, bannerH, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(0, 0, 0);
    const leftTitle = `${townIdx + 1}. ${townGroup.town.toUpperCase()}  •  ${townGroup.shops.length} ${
      townGroup.shops.length === 1 ? 'Shop' : 'Shops'
    }`;
    doc.text(leftTitle, startX + 9, curY + 13);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(0, 0, 0);
    const rightSummary = `Sales: ${formatCurrency(townSales)}   |   Due: ${formatCurrency(townDue)}`;
    doc.text(rightSummary, rightMargin - 8, curY + 13, { align: 'right' });

    curY += bannerH + 2;

    const bodyRows = townGroup.shops.map((s, idx) => {
      const hasDue = Number(s.outstandingBalance || 0) > 0.01;
      const hasRet = Number(s.monthlyReturns || 0) > 0.01;
      return [
        String(idx + 1),
        s.name,
        s.phone || '-',
        formatAmountNum(s.monthlySales),
        {
          content: hasRet ? formatAmountNum(s.monthlyReturns) : '-',
          styles: { textColor: hasRet ? [17, 17, 17] : [102, 102, 102] },
        },
        formatAmountNum(s.monthlyPaid),
        {
          content: hasDue ? formatAmountNum(s.outstandingBalance) : '0.00',
          styles: {
            fontStyle: hasDue ? 'bold' : 'normal',
            textColor: hasDue ? [0, 0, 0] : [102, 102, 102],
          },
        },
      ];
    });

    autoTable(doc, {
      startY: curY,
      margin: { left: startX, right: pageWidth - rightMargin, top: 36, bottom: 45 },
      theme: 'plain',
      head: [[
        { content: '#', styles: { halign: 'left' } },
        { content: 'SHOP NAME', styles: { halign: 'left' } },
        { content: 'PHONE', styles: { halign: 'left' } },
        { content: 'MONTHLY SALES', styles: { halign: 'right' } },
        { content: 'RETURNS', styles: { halign: 'right' } },
        { content: 'PAID', styles: { halign: 'right' } },
        { content: 'OUTSTANDING (RS.)', styles: { halign: 'right' } },
      ]],
      body: bodyRows as any,
      headStyles: {
        fillColor: [255, 255, 255],
        textColor: [0, 0, 0],
        fontSize: 7,
        fontStyle: 'bold',
        lineColor: [34, 34, 34],
        lineWidth: { top: 0.4, bottom: 1.0, left: 0, right: 0 },
        cellPadding: { top: 3.5, bottom: 3.5, left: 4, right: 4 },
      },
      bodyStyles: {
        fillColor: [255, 255, 255],
        textColor: [17, 17, 17],
        fontSize: 7.5,
        lineColor: [226, 226, 226],
        lineWidth: { bottom: 0.4, top: 0, left: 0, right: 0 },
        cellPadding: { top: 3, bottom: 3, left: 4, right: 4 },
      },
      alternateRowStyles: {
        fillColor: [255, 255, 255],
      },
      columnStyles: {
        0: { cellWidth: colWidths[0], halign: 'left' },
        1: { cellWidth: colWidths[1], halign: 'left' },
        2: { cellWidth: colWidths[2], halign: 'left' },
        3: { cellWidth: colWidths[3], halign: 'right' },
        4: { cellWidth: colWidths[4], halign: 'right' },
        5: { cellWidth: colWidths[5], halign: 'right' },
        6: { cellWidth: colWidths[6], halign: 'right' },
      },
      showHead: 'everyPage',
    });

    curY = ((doc as any).lastAutoTable?.finalY || curY + 24) + 10;
  });

  // 4. Grand Total Band at the end of the final town section
  if (curY + 34 > pageHeight - 48) {
    doc.addPage();
    curY = 36;
  }

  autoTable(doc, {
    startY: curY,
    margin: { left: startX, right: pageWidth - rightMargin, top: 36, bottom: 45 },
    theme: 'plain',
    body: [[
      '',
      `GRAND TOTAL (${sortedTowns.length} Towns • ${totalShops} Shops)`,
      '',
      formatAmountNum(grandSales),
      grandReturns > 0 ? formatAmountNum(grandReturns) : '-',
      formatAmountNum(grandPaid),
      formatAmountNum(grandOutstanding),
    ]],
    bodyStyles: {
      fillColor: [255, 255, 255],
      textColor: [0, 0, 0],
      fontSize: 8,
      fontStyle: 'bold',
      lineColor: [0, 0, 0],
      lineWidth: { top: 1.5, bottom: 1.5, left: 1.5, right: 1.5 },
      cellPadding: { top: 5, bottom: 5, left: 4, right: 4 },
    },
    columnStyles: {
      0: { cellWidth: colWidths[0], halign: 'left' },
      1: { cellWidth: colWidths[1], halign: 'left' },
      2: { cellWidth: colWidths[2], halign: 'left' },
      3: { cellWidth: colWidths[3], halign: 'right' },
      4: { cellWidth: colWidths[4], halign: 'right' },
      5: { cellWidth: colWidths[5], halign: 'right' },
      6: { cellWidth: colWidths[6], halign: 'right' },
    },
  });

  // 5. Running Monochrome Footer on Every Page
  const totalPages = (doc as any).internal.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    const footerY = pageHeight - 28;
    doc.setDrawColor(212, 212, 212);
    doc.setLineWidth(0.5);
    doc.line(startX, footerY - 6, rightMargin, footerY - 6);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(85, 85, 85);
    doc.text('Reliance Branded Mens Clothing — Town-Wise Report', startX, footerY + 2);
    doc.text(`Page ${i} of ${totalPages}`, rightMargin, footerY + 2, { align: 'right' });
  }

  const scopeSlug = filterScopeLabel.toLowerCase().includes('outstanding') ? 'outstanding' : 'all-shops';
  doc.save(`reliance-town-wise-report-${scopeSlug}-${formatColomboYMD(new Date())}.pdf`);
  return doc;
}

export const CustomerDuesPdf = {
  generateCustomerDuesPdf,
  generateTownDuesPdf,
  generateConsolidatedTownDuesPdf,
  filterAndNormalizeDueInvoices,
  loadLogoAsDataUrl,
};

export default CustomerDuesPdf;

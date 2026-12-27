import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  BRAND_CONFIG,
  loadLogoAsDataUrl,
  drawStandardReportHeader,
  drawStandardReportSignatures,
  formatReportTimestamp,
  formatAmountNum,
} from './pdfGenerator';

// ══════════════════════════════════════════════════════════════════════════════
// 1. DATA CONTRACTS FOR 3-COLUMN CUSTOMER ACCOUNT & PD CHEQUE STATEMENT
// ══════════════════════════════════════════════════════════════════════════════

export interface CustomerPdBillRow {
  date: string;
  invoiceNumber: string;
  type: 'SALE' | 'RETURN';
  amount: number;
  status: string;
}

export interface CustomerPdPaymentRow {
  date: string;
  method: 'CASH' | 'CARD' | 'BANK' | 'CHEQUE_CLEARED' | 'RETURN_CREDIT';
  reference: string;
  chequeNumber?: string;
  bankName?: string;
  amount: number;
}

export interface CustomerPendingPdChequeRow {
  maturityDate: string;
  receivedDate: string;
  chequeNumber: string;
  bankName: string;
  invoiceNumbersText: string;
  description: string;
  amount: number;
  isOverdue: boolean;
}

export interface CustomerPdStatementData {
  customer: {
    id: number;
    name: string;
    phone: string;
    address: string;
    city: string;
    town?: string;
    creditLimit: number;
    outstandingBalance: number;
  };
  period: {
    firstBillDate: string;
    lastActivityDate: string;
    fromDate: string;
    toDate: string;
  };
  summary: {
    totalBilled: number;
    totalReturns: number;
    netBilled: number;
    totalCashAndCardPaid: number;
    totalClearedCheques: { count: number; amount: number };
    totalPaidAndRealized: number;
    totalPendingPdCheques: { count: number; amount: number };
    totalBouncedCheques: { count: number; amount: number };
    outstandingDue: number;
    openUncoveredDue: number;
  };
  column1Bills: CustomerPdBillRow[];
  column2Payments: CustomerPdPaymentRow[];
  column3PendingPdCheques: CustomerPendingPdChequeRow[];
}

export interface GenerateCustomerPdStatementPdfOptions {
  generatedBy?: string;
  filename?: string;
}

// ══════════════════════════════════════════════════════════════════════════════
// 2. CORPORATE MONOCHROME A4 LANDSCAPE 3-COLUMN PD STATEMENT PDF GENERATOR
// ══════════════════════════════════════════════════════════════════════════════

/**
 * Formats a concise human-readable payment method / cheque label for Panel 2.
 */
function formatPanel2MethodLabel(p: CustomerPdPaymentRow): string {
  if (p.method === 'CHEQUE_CLEARED') {
    const chq = p.chequeNumber && p.chequeNumber !== '-' ? `Chq #${p.chequeNumber}` : 'Cleared Chq';
    const bank = p.bankName && p.bankName !== '-' ? ` (${p.bankName})` : '';
    return `${chq}${bank}`;
  }
  if (p.method === 'RETURN_CREDIT') {
    return `RET CREDIT • ${p.reference}`;
  }
  return `${p.method} • ${p.reference}`;
}

/**
 * Formats a concise cheque # / bank label for Panel 3 (Upcoming PD Cheques).
 */
function formatPanel3ChequeLabel(c: CustomerPendingPdChequeRow): string {
  const chq = c.chequeNumber && c.chequeNumber !== '-' ? `#${c.chequeNumber}` : 'Chq';
  const bank = c.bankName && c.bankName !== '-' ? ` • ${c.bankName}` : '';
  const overdueTag = c.isOverdue ? ' [DUE]' : '';
  return `${chq}${bank}${overdueTag}`;
}

/**
 * Generates and downloads an executive Corporate Monochrome A4 Landscape (297mm x 210mm)
 * 3-Column Customer Account & Post-Dated (PD) Cheque Statement PDF.
 *
 * Layout:
 * - Header & Customer Metadata Banner
 * - 5-Box Monochrome Executive KPI Strip
 * - 3-Column Side-by-Side Ledger Table:
 *     Panel 1: Goods Purchased / Bills
 *     Panel 2: Payments & Realized Cheques
 *     Panel 3: Upcoming PD Cheques (Pending)
 * - Bold Bottom Totals Row across all 3 panels
 * - 3-Column Signature Block & Page X of Y Footer
 */
export async function generateCustomerPdStatementPdf(
  data: CustomerPdStatementData,
  options: GenerateCustomerPdStatementPdfOptions = {}
): Promise<void> {
  const logoData = await loadLogoAsDataUrl();
  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'pt',
    format: 'a4',
    compress: true,
  });

  // A4 Landscape dimensions in pt: 841.89 x 595.28; 10mm margin = 28.35pt
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 28.35;
  const startX = margin;
  const rightMargin = pageWidth - margin;
  const contentWidth = rightMargin - startX; // ~785.19pt (277mm)

  const generatedTimestamp = formatReportTimestamp(new Date());
  const townDisplay = data.customer.town || data.customer.city || '-';
  const phoneTown = `${data.customer.phone || '-'} • ${townDisplay}`;
  const periodLabel = `${data.period.fromDate} to ${data.period.toDate}`;

  // ── 1. CORPORATE HEADER & CUSTOMER METADATA BANNER ──
  let curY = drawStandardReportHeader(doc, {
    logoData,
    reportTitle: 'CUSTOMER ACCOUNT & PD CHEQUE STATEMENT',
    startX,
    rightMargin,
    headerTop: 24,
    metaRows: [
      { label: 'CUSTOMER:', value: data.customer.name || '-', isBold: true },
      { label: 'PHONE / TOWN:', value: phoneTown },
      { label: 'PERIOD:', value: periodLabel },
      { label: 'GENERATED:', value: generatedTimestamp },
      { label: 'PRINTED BY:', value: options.generatedBy || 'System Admin' },
    ],
  });

  curY += 8;

  // ── 2. COMPACT 5-BOX MONOCHROME EXECUTIVE KPI STRIP ──
  const kpiGap = 8;
  const kpiBoxWidth = (contentWidth - kpiGap * 4) / 5;
  const kpiBoxHeight = 40;

  const kpis = [
    {
      label: 'NET BILLED',
      value: `Rs. ${formatAmountNum(data.summary.netBilled)}`,
      sub: `${data.column1Bills.length} Bill(s)`,
    },
    {
      label: 'PAID & REALIZED',
      value: `Rs. ${formatAmountNum(data.summary.totalPaidAndRealized)}`,
      sub: `Cash / ${data.summary.totalClearedCheques.count} Cleared Chq(s)`,
    },
    {
      label: 'PENDING PD CHEQUES',
      value: `Rs. ${formatAmountNum(data.summary.totalPendingPdCheques.amount)}`,
      sub: `${data.summary.totalPendingPdCheques.count} Upcoming Chq(s)`,
    },
    {
      label: 'TOTAL OUTSTANDING',
      value: `Rs. ${formatAmountNum(data.summary.outstandingDue)}`,
      sub: 'Current Ledger Due',
    },
    {
      label: 'OPEN / UNCOVERED DUE',
      value: `Rs. ${formatAmountNum(data.summary.openUncoveredDue)}`,
      sub: 'Due minus PD Chqs',
    },
  ];

  kpis.forEach((kpi, idx) => {
    const bx = startX + idx * (kpiBoxWidth + kpiGap);
    doc.setFillColor(idx === 3 || idx === 4 ? 245 : 252, idx === 3 || idx === 4 ? 245 : 252, idx === 3 || idx === 4 ? 245 : 252);
    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(idx === 3 ? 1.1 : 0.65);
    doc.rect(bx, curY, kpiBoxWidth, kpiBoxHeight, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    doc.setTextColor(75, 75, 75);
    doc.text(kpi.label, bx + 6, curY + 11);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(0, 0, 0);
    doc.text(kpi.value, bx + 6, curY + 24);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.3);
    doc.setTextColor(90, 90, 90);
    doc.text(kpi.sub, bx + 6, curY + 34);
  });

  curY += kpiBoxHeight + 10;

  // ── 3. 3-COLUMN SIDE-BY-SIDE LEDGER TABLE ──
  const maxRows = Math.max(
    data.column1Bills.length,
    data.column2Payments.length,
    data.column3PendingPdCheques.length,
    1
  );

  const tableBody: any[] = [];
  for (let i = 0; i < maxRows; i++) {
    const b = data.column1Bills[i];
    const p = data.column2Payments[i];
    const c = data.column3PendingPdCheques[i];

    const col1 = b
      ? [
          b.date,
          b.type === 'RETURN' ? `${b.invoiceNumber} (RET)` : b.invoiceNumber,
          b.type === 'RETURN'
            ? `-Rs. ${formatAmountNum(Math.abs(b.amount))}`
            : formatAmountNum(b.amount),
        ]
      : i === 0 && data.column1Bills.length === 0
        ? ['-', 'No bills in period', '-']
        : ['', '', ''];

    const col2 = p
      ? [
          p.date,
          formatPanel2MethodLabel(p),
          formatAmountNum(p.amount),
        ]
      : i === 0 && data.column2Payments.length === 0
        ? ['-', 'No realized payments', '-']
        : ['', '', ''];

    const col3 = c
      ? [
          c.maturityDate,
          formatPanel3ChequeLabel(c),
          formatAmountNum(c.amount),
        ]
      : i === 0 && data.column3PendingPdCheques.length === 0
        ? ['-', 'No pending PD cheques', '-']
        : ['', '', ''];

    tableBody.push([...col1, ...col2, ...col3]);
  }

  // Exact column widths summing to contentWidth (785.19pt = 277mm)
  const w0 = 56;
  const w1 = 121;
  const w2 = 78.12; // Panel 1 = 255.12pt (~90mm)
  const w3 = 56;
  const w4 = 126.79;
  const w5 = 78;    // Panel 2 = 260.79pt (~92mm)
  const w6 = 56;
  const w7 = 135.28;
  const w8 = 78;    // Panel 3 = 269.28pt (~95mm)

  autoTable(doc, {
    startY: curY,
    margin: { left: startX, right: margin, bottom: 42 },
    tableWidth: contentWidth,
    theme: 'grid',
    rowPageBreak: 'avoid',
    showHead: 'everyPage',
    showFoot: 'lastPage',
    head: [
      [
        {
          content: '1. GOODS PURCHASED / BILLS',
          colSpan: 3,
          styles: { halign: 'left', fillColor: [20, 20, 20], textColor: [255, 255, 255], fontSize: 7.5, fontStyle: 'bold' },
        },
        {
          content: '2. PAYMENTS & REALIZED CHEQUES',
          colSpan: 3,
          styles: { halign: 'left', fillColor: [20, 20, 20], textColor: [255, 255, 255], fontSize: 7.5, fontStyle: 'bold' },
        },
        {
          content: '3. UPCOMING PD CHEQUES (PENDING)',
          colSpan: 3,
          styles: { halign: 'left', fillColor: [20, 20, 20], textColor: [255, 255, 255], fontSize: 7.5, fontStyle: 'bold' },
        },
      ],
      [
        'DATE', 'INV #', 'AMOUNT (RS.)',
        'DATE', 'METHOD / CHQ #', 'AMOUNT (RS.)',
        'MAT. DATE', 'CHQ # / BANK', 'AMOUNT (RS.)',
      ],
    ],
    body: tableBody,
    foot: [
      [
        { content: 'NET BILLED', colSpan: 2, styles: { halign: 'left', fontStyle: 'bold' } },
        { content: `Rs. ${formatAmountNum(data.summary.netBilled)}`, styles: { halign: 'right', fontStyle: 'bold' } },
        { content: 'TOTAL REALIZED', colSpan: 2, styles: { halign: 'left', fontStyle: 'bold' } },
        { content: `Rs. ${formatAmountNum(data.summary.totalPaidAndRealized)}`, styles: { halign: 'right', fontStyle: 'bold' } },
        {
          content: `PENDING PD (${data.summary.totalPendingPdCheques.count} Chqs)`,
          colSpan: 2,
          styles: { halign: 'left', fontStyle: 'bold' },
        },
        { content: `Rs. ${formatAmountNum(data.summary.totalPendingPdCheques.amount)}`, styles: { halign: 'right', fontStyle: 'bold' } },
      ],
    ],
    styles: {
      font: 'helvetica',
      fontSize: 7,
      cellPadding: { top: 3.5, right: 4, bottom: 3.5, left: 4 },
      textColor: [20, 20, 20],
      lineColor: [185, 185, 185],
      lineWidth: 0.4,
      overflow: 'linebreak',
    },
    headStyles: {
      fillColor: [236, 236, 236],
      textColor: [0, 0, 0],
      fontStyle: 'bold',
      fontSize: 6.8,
      lineColor: [60, 60, 60],
      lineWidth: 0.5,
    },
    footStyles: {
      fillColor: [238, 238, 238],
      textColor: [0, 0, 0],
      fontStyle: 'bold',
      fontSize: 7.5,
      lineColor: [0, 0, 0],
      lineWidth: 0.8,
    },
    alternateRowStyles: {
      fillColor: [250, 250, 250],
    },
    columnStyles: {
      0: { cellWidth: w0, halign: 'left' },
      1: { cellWidth: w1, halign: 'left' },
      2: { cellWidth: w2, halign: 'right', fontStyle: 'bold' },
      3: { cellWidth: w3, halign: 'left' },
      4: { cellWidth: w4, halign: 'left' },
      5: { cellWidth: w5, halign: 'right', fontStyle: 'bold' },
      6: { cellWidth: w6, halign: 'left' },
      7: { cellWidth: w7, halign: 'left' },
      8: { cellWidth: w8, halign: 'right', fontStyle: 'bold' },
    },
    didDrawCell: (hookData) => {
      // Draw crisp heavy vertical divider lines separating Panel 1 | Panel 2 | Panel 3
      if (hookData.column.index === 2 || hookData.column.index === 5) {
        const { cell } = hookData;
        doc.setDrawColor(0, 0, 0);
        doc.setLineWidth(1.2);
        doc.line(cell.x + cell.width, cell.y, cell.x + cell.width, cell.y + cell.height);
      }
    },
  });

  // ── 4. SIGNATURES BLOCK (ENSURE NO ORPHAN OVERFLOW) ──
  const finalTableY = (doc as any).lastAutoTable?.finalY ?? curY + 120;
  let signY = finalTableY + 18;
  if (signY + 68 > pageHeight - 28) {
    doc.addPage();
    signY = 36;
  }

  drawStandardReportSignatures(doc, signY, startX, rightMargin, [
    { role: 'PREPARED BY', desc: 'Accounts & Finance Officer' },
    { role: 'CHECKED BY', desc: 'Internal Audit & Accounts' },
    { role: 'CUSTOMER ACKNOWLEDGEMENT', desc: data.customer.name || 'Customer Signature' },
  ]);

  // ── 5. LANDSCAPE PAGE FOOTER (Page X of Y) ──
  const totalPages = doc.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.5);
    doc.setTextColor(102, 102, 102);
    doc.text(
      `Confidential & Proprietary — ${BRAND_CONFIG.appSuite}. All financial figures are verified against the system ledger.`,
      startX + contentWidth / 2,
      pageHeight - 20,
      { align: 'center' }
    );
    doc.setFontSize(6.8);
    doc.setTextColor(60, 60, 60);
    doc.text(
      `Reliance Customer Account & PD Statement  •  Page ${i} of ${totalPages}`,
      rightMargin,
      pageHeight - 10,
      { align: 'right' }
    );
  }

  const safeCustName = (data.customer.name || 'Customer').replace(/[^a-zA-Z0-9_-]/g, '_');
  const todayStr = new Date().toISOString().slice(0, 10);
  const filename = options.filename || `reliance-pd-statement-${safeCustName}-${todayStr}.pdf`;
  doc.save(filename);
}

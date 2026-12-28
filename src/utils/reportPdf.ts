import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { exportToXlsx } from './excelExport';
import { formatSizeBreakdownCompact, parseSizeBreakdownJson } from './sizeMatrix';
import {
  loadLogoAsDataUrl,
  drawStandardReportHeader,
  drawStandardReportSignatures,
  drawStandardReportFooter,
  formatReportTimestamp,
  formatCurrency,
  formatAmountNum,
  generateFinancialAuditPdf,
  type FinancialAuditExportData,
  type GenerateFinancialAuditPdfOptions,
} from './pdfGenerator';

export {
  loadLogoAsDataUrl,
  drawStandardReportHeader,
  drawStandardReportFooter,
  generateFinancialAuditPdf,
  formatReportTimestamp,
  formatCurrency,
  formatAmountNum,
  type FinancialAuditExportData,
  type GenerateFinancialAuditPdfOptions,
};

// ══════════════════════════════════════════════════════════════════════════════
// 2. CUSTOMER DUES PDF GENERATION (MASTER SALES REPORT STYLING)
// ══════════════════════════════════════════════════════════════════════════════

export {
  generateCustomerDuesPdf,
  filterAndNormalizeDueInvoices,
  type CustomerDueInvoice,
  type CustomerDueGroup,
  type CustomerDueItem,
  type GenerateCustomerDuesPdfOptions,
} from './customerDuesPdf';

import {
  generateCustomerDuesPdf,
  filterAndNormalizeDueInvoices,
} from './customerDuesPdf';
import { parseChequeMetadata } from './chequeParser';
import { formatColomboDateTime } from './dateUtils';

/**
 * Formats a Date or ISO timestamp strictly as YYYY-MM-DD in Asia/Colombo (+05:30)
 * to prevent UTC midnight shifting (e.g. 2026-11-01T00:00:00+05:30 -> 2026-10-31).
 */
export function formatLocalYMD(dt?: string | Date | null): string {
  if (typeof dt === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dt.trim())) {
    return dt.trim();
  }
  const d = dt ? (dt instanceof Date ? dt : new Date(dt)) : new Date();
  const validDate = isNaN(d.getTime()) ? new Date() : d;
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Colombo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(validDate);
}

/**
 * Formats integer piece/roll counts with comma grouping and zero decimal places (no trailing .00).
 */
export function formatIntCount(val: number): string {
  return Math.round(Number(val || 0)).toLocaleString('en-LK', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  });
}


// ══════════════════════════════════════════════════════════════════════════════
// 3. CHEQUE LEDGER PDF GENERATION & ROW INTERCEPTION
// ══════════════════════════════════════════════════════════════════════════════

export interface ChequeRecord {
  id?: string | number;
  chequeNumber?: string;
  bankName?: string;
  chequeDate?: string;
  receivedDate?: string;
  receivedDateYmd?: string;
  createdAt?: string;
  invoiceNumber?: string;
  customerName?: string;
  customerPhone?: string;
  amount: number;
  status?: string;
  statusLabel?: string;
  maturityAlert?: string;
  alert?: string;
  reference?: string;
  chequeDescription?: string;
  description?: string;
}

export interface ChequeLedgerPdfOptions {
  dateRangeLabel?: string;
  generatedBy?: string;
  filename?: string;
  filterNote?: string;
  selectedCustomer?: {
    id?: number;
    name: string;
    phone?: string | null;
    city?: string | null;
    address?: string | null;
  } | null;
}

/**
 * ⭐ Requirement: Intercept row mapping logic when generating Cheque Ledger PDF.
 * If a cheque's status is 'REALIZED' (or 'CLEARED'), explicitly change its display
 * status string to "COMPLETE" in the PDF, replace 'N/A' in the alert column
 * with an empty string "", and format 'DUE_THIS_WEEK' cleanly as 'THIS WEEK'.
 */
export function formatChequeLedgerPdfRows(rawRows: ChequeRecord[]): any[] {
  const sortedRows = [...rawRows].sort((a, b) => {
    const tA = a.chequeDate && a.chequeDate !== '-' ? new Date(a.chequeDate).getTime() : Infinity;
    const tB = b.chequeDate && b.chequeDate !== '-' ? new Date(b.chequeDate).getTime() : Infinity;
    const safeA = isNaN(tA) ? Infinity : tA;
    const safeB = isNaN(tB) ? Infinity : tB;
    if (safeA !== safeB) return safeA - safeB;
    return (Number(a.id) || 0) - (Number(b.id) || 0);
  });

  return sortedRows.map((r) => {
    const rawStatus = String(r.statusLabel || r.status || '').toUpperCase();
    const isRealized = rawStatus === 'REALIZED' || rawStatus === 'CLEARED' || rawStatus === 'COMPLETE';
    const isReturned = rawStatus === 'BOUNCED' || rawStatus === 'RETURNED';

    const displayStatus = isRealized ? 'COMPLETE' : isReturned ? 'RETURNED' : (r.statusLabel || r.status || '-');
    const rawAlert = String(r.alert ?? r.maturityAlert ?? '').trim().toUpperCase();
    let displayAlert = '';
    if (!isRealized && rawAlert && rawAlert !== 'N/A') {
      displayAlert = rawAlert === 'DUE_THIS_WEEK' ? 'THIS WEEK' : rawAlert.replace(/_/g, ' ');
    }

    const rawRcvd = r.receivedDateYmd || r.receivedDate || r.createdAt;
    const formattedRcvd = rawRcvd
      ? (/^\d{4}-\d{2}-\d{2}$/.test(String(rawRcvd).trim())
          ? String(rawRcvd).trim()
          : formatLocalYMD(rawRcvd))
      : '-';

    return {
      ...r,
      chequeNumber: r.chequeNumber || '-',
      bankName: r.bankName || '-',
      chequeDate: r.chequeDate ? String(r.chequeDate).split('T')[0] : '-',
      receivedDateYmd: formattedRcvd,
      invoiceNumber: r.invoiceNumber || '-',
      customerName: r.customerName || 'Walk-in Customer',
      chequeDescription: r.chequeDescription || r.description || '-',
      amount: Number(r.amount || 0),
      status: displayStatus,
      statusLabel: displayStatus,
      displayStatus,
      alert: displayAlert,
      maturityAlert: displayAlert,
    };
  });
}

/**
 * Generates the Cheque Ledger PDF report matching the master monochrome layout.
 */
export async function generateChequeLedgerPdf(
  reportData: {
    summary?: any;
    tableItems?: ChequeRecord[];
    dateFilter?: any;
    selectedCustomer?: {
      id?: number;
      name: string;
      phone?: string | null;
      city?: string | null;
      address?: string | null;
    } | null;
  },
  options: ChequeLedgerPdfOptions = {}
): Promise<jsPDF> {
  const rawRows = reportData.tableItems || [];
  const mappedRows = formatChequeLedgerPdfRows(rawRows);
  const selectedCustomer = options.selectedCustomer || reportData.selectedCustomer || null;

  const logoData = await loadLogoAsDataUrl();

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'pt',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const startX = 42.5;
  const rightMargin = 552.78;
  const contentWidth = rightMargin - startX;

  const reportTitle = 'CHEQUE LEDGER';
  const baseDateLabel = options.dateRangeLabel || reportData.dateFilter?.presetLabel || 'This Year';
  const dateLabel = options.filterNote ? `${baseDateLabel} | Filter: ${options.filterNote}` : baseDateLabel;
  const generatedTimestamp = formatReportTimestamp();
  const generatedBy = options.generatedBy || 'System Administrator';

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

  // Customer scope banner in Corporate Monochrome A4 PDF metadata block
  const customerDetails = selectedCustomer
    ? [selectedCustomer.phone, selectedCustomer.city].filter(Boolean).join(' • ')
    : '';
  const customerMetaLabel = selectedCustomer
    ? customerDetails
      ? `CUSTOMER: ${selectedCustomer.name} (${customerDetails})`
      : `CUSTOMER: ${selectedCustomer.name}`
    : 'CUSTOMER: All Customers';

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(0, 0, 0);
  doc.text(customerMetaLabel, startX, curY);
  curY += 12;

  const summary = reportData.summary || {};
  const kpiCards = [
    { label: 'TOTAL CHEQUES', value: `${summary.totalChequesCount ?? mappedRows.length}` },
    { label: 'PENDING RECEIVABLES', value: formatCurrency(summary.totalPendingAmount || 0) },
    { label: 'REALIZED INFLOW', value: formatCurrency(summary.totalRealizedAmount || 0) },
    { label: 'RETURNED CHEQUES', value: `${summary.bounceCount || 0} (${formatCurrency(summary.totalBouncedAmount || 0)})` },
  ];

  const cardGap = 8;
  const cardWidth = (contentWidth - (kpiCards.length - 1) * cardGap) / kpiCards.length;
  const cardHeight = 38;

  kpiCards.forEach((card, idx) => {
    const cardX = startX + idx * (cardWidth + cardGap);
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(0.8);
    doc.rect(cardX, curY, cardWidth, cardHeight, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    doc.setTextColor(0, 0, 0);
    doc.text(card.label, cardX + 6, curY + 12);

    doc.setFontSize(9.5);
    doc.setTextColor(0, 0, 0);
    doc.text(card.value, cardX + 6, curY + 26);
  });

  curY += cardHeight + 10;

  // Compact legend explaining per-date quantity/return notation
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.5);
  doc.setTextColor(90, 90, 90);
  doc.text('Legend: DATE column shows YYYY-MM-DD (Qty) for dispatches and (-Qty R) for returns.', startX, curY);
  curY += 8;

  const tableData = mappedRows.map((r) => [
    r.chequeNumber,
    r.bankName,
    r.chequeDate,
    r.receivedDateYmd || '-',
    r.invoiceNumber,
    r.customerName,
    r.chequeDescription,
    formatAmountNum(r.amount),
    r.displayStatus,
    r.alert,
  ]);

  const totalAmount = mappedRows.reduce((acc, curr) => acc + (Number(curr.amount) || 0), 0);

  autoTable(doc, {
    startY: curY,
    margin: { left: startX, right: pageWidth - rightMargin, top: 36, bottom: 45 },
    theme: 'plain',
    head: [['CHQ #', 'BANK', 'MAT. DATE', 'RCVD', 'INV #', 'CUSTOMER', 'DESCRIPTION', 'AMOUNT (RS.)', 'STATUS', 'ALERT']],
    body: tableData,
    foot: [
      [
        { content: `TOTAL (${mappedRows.length} CHEQUES)`, colSpan: 7, styles: { halign: 'right', fontStyle: 'bold' } },
        { content: formatAmountNum(totalAmount), styles: { halign: 'right', fontStyle: 'bold' } },
        { content: '', colSpan: 2 },
      ],
    ],
    headStyles: {
      fillColor: [248, 250, 252],
      textColor: [0, 0, 0],
      fontSize: 6.8,
      fontStyle: 'bold',
      lineColor: [0, 0, 0],
      lineWidth: { top: 0.8, bottom: 0.8, left: 0, right: 0 },
      cellPadding: { top: 5, bottom: 5, left: 3, right: 3 },
    },
    bodyStyles: {
      fillColor: [255, 255, 255],
      textColor: [0, 0, 0],
      fontSize: 7,
      lineColor: [226, 232, 240],
      lineWidth: { bottom: 0.4, top: 0, left: 0, right: 0 },
      cellPadding: { top: 4, bottom: 4, left: 3, right: 3 },
    },
    footStyles: {
      fillColor: [248, 250, 252],
      textColor: [0, 0, 0],
      fontSize: 7.5,
      fontStyle: 'bold',
      lineColor: [0, 0, 0],
      lineWidth: { top: 0.8, bottom: 0.8, left: 0, right: 0 },
      cellPadding: { top: 5, bottom: 5, left: 3, right: 3 },
    },
    columnStyles: {
      0: { cellWidth: 46, halign: 'left', fontStyle: 'bold' },
      1: { cellWidth: 38, halign: 'left' },
      2: { cellWidth: 46, halign: 'left' },
      3: { cellWidth: 46, halign: 'left' },
      4: { cellWidth: 38, halign: 'left' },
      5: { cellWidth: 62, halign: 'left' },
      6: { cellWidth: 80.28, halign: 'left' },
      7: { cellWidth: 54, halign: 'right' },
      8: { cellWidth: 48, halign: 'center', fontStyle: 'bold' },
      9: { cellWidth: 52, halign: 'center' },
    },
    rowPageBreak: 'avoid',
    pageBreak: 'auto',
    showHead: 'everyPage',
    showFoot: 'lastPage',
  });

  const lastTableFinalY = (doc as any).lastAutoTable?.finalY || curY + 50;
  let signY = lastTableFinalY + 20;

  if (signY + 65 > 750) {
    doc.addPage();
    signY = 40;
  }

  const signColWidth = (contentWidth - 30) / 3;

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

  drawStandardReportFooter(doc, 'Cheque Ledger Report', startX, rightMargin);

  const dateTag = formatLocalYMD(new Date());
  const customerSlug = selectedCustomer?.name
    ? `-${String(selectedCustomer.name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40)}`
    : '';
  const filename = options.filename || `reliance-cheque-ledger${customerSlug}-${dateTag}.pdf`;
  doc.save(filename);

  return doc;
}

export interface MaterialProductionPdfOptions {
  dateRangeLabel?: string;
  generatedBy?: string;
  filename?: string;
}

/**
 * ══════════════════════════════════════════════════════════════════════════════
 * 4. RAW MATERIAL & PRODUCTION REPORT PDF GENERATION
 * Generates an executive audit PDF using jsPDF and jspdf-autotable.
 * Displays KPI cards (Total Stock, Total Cut, Remaining Balance, Stock Valuation)
 * and an itemized table matching the master monochrome design.
 * ══════════════════════════════════════════════════════════════════════════════
 */
export async function generateMaterialProductionPdf(
  reportData: {
    summary?: any;
    tableItems?: any[];
    dateFilter?: any;
  },
  options: MaterialProductionPdfOptions = {}
): Promise<jsPDF> {
  const rawRows = reportData.tableItems || [];

  // Safeguard: If garment production batch records are passed, delegate to the dedicated 4-stage generator
  if (rawRows.length > 0 && ('productionNo' in rawRows[0] || 'cutQty' in rawRows[0])) {
    return generateGarmentProductionPdf(reportData, options);
  }

  const logoData = await loadLogoAsDataUrl();

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'pt',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const startX = 42.5;
  const rightMargin = 552.78;
  const contentWidth = rightMargin - startX;

  const reportTitle = 'RAW MATERIAL & PRODUCTION CONSUMPTION AUDIT';
  const dateLabel = options.dateRangeLabel || reportData.dateFilter?.presetLabel || 'Current Period';
  const generatedTimestamp = formatReportTimestamp();
  const generatedBy = options.generatedBy || 'System Administrator';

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

  const summary = reportData.summary || {};
  const kpiCards = [
    { label: 'TOTAL STOCK UNITS', value: `${formatAmountNum(summary.totalStockUnits || 0)} Units` },
    { label: 'TOTAL CUT (PERIOD)', value: `${formatAmountNum(summary.totalCutAmount || 0)} Units` },
    { label: 'REMAINING BALANCE', value: `${formatAmountNum(summary.totalRemainingAmount || summary.totalStockUnits || 0)} Units` },
    { label: 'STOCK VALUATION', value: formatCurrency(summary.totalValuation || 0) },
  ];

  const cardGap = 8;
  const cardWidth = (contentWidth - (kpiCards.length - 1) * cardGap) / kpiCards.length;
  const cardHeight = 38;

  kpiCards.forEach((card, idx) => {
    const cardX = startX + idx * (cardWidth + cardGap);
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(0.8);
    doc.rect(cardX, curY, cardWidth, cardHeight, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    doc.setTextColor(0, 0, 0);
    doc.text(card.label, cardX + 6, curY + 12);

    doc.setFontSize(9.5);
    doc.setTextColor(0, 0, 0);
    doc.text(card.value, cardX + 6, curY + 26);
  });

  curY += cardHeight + 10;

  // Compact legend explaining per-date quantity/return notation
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.5);
  doc.setTextColor(90, 90, 90);
  doc.text('Legend: DATE column shows YYYY-MM-DD (Qty) for dispatches and (-Qty R) for returns.', startX, curY);
  curY += 8;

  const tableData = rawRows.map((r) => [
    r.code || '-',
    r.name || 'Raw Material',
    r.unit || 'METERS',
    formatAmountNum(r.cutAmount || r.periodUsage || 0),
    formatAmountNum(r.remainingAmount ?? r.currentStock ?? 0),
    formatAmountNum(r.wasteAmount || r.periodScrap || 0),
    formatAmountNum(r.unitCostAverage || 0),
    formatAmountNum(r.totalValuation || 0),
    r.status || 'Optimal',
  ]);

  const totalCut = rawRows.reduce((acc, curr) => acc + (Number(curr.cutAmount || curr.periodUsage) || 0), 0);
  const totalRemaining = rawRows.reduce((acc, curr) => acc + (Number(curr.remainingAmount ?? curr.currentStock) || 0), 0);
  const totalValuation = rawRows.reduce((acc, curr) => acc + (Number(curr.totalValuation) || 0), 0);

  autoTable(doc, {
    startY: curY,
    margin: { left: startX, right: pageWidth - rightMargin, top: 36, bottom: 45 },
    theme: 'plain',
    head: [['CODE', 'MATERIAL NAME', 'UNIT', 'CUT QTY', 'REMAINING', 'WASTE/SCRAP', 'AVG COST', 'VALUATION (RS.)', 'STATUS']],
    body: tableData,
    foot: [
      [
        { content: `TOTAL (${rawRows.length} MATERIALS)`, colSpan: 3, styles: { halign: 'right', fontStyle: 'bold' } },
        { content: formatAmountNum(totalCut), styles: { halign: 'right', fontStyle: 'bold' } },
        { content: formatAmountNum(totalRemaining), styles: { halign: 'right', fontStyle: 'bold' } },
        { content: '', colSpan: 2 },
        { content: formatAmountNum(totalValuation), styles: { halign: 'right', fontStyle: 'bold' } },
        { content: '' },
      ],
    ],
    headStyles: {
      fillColor: [248, 250, 252],
      textColor: [0, 0, 0],
      fontSize: 7,
      fontStyle: 'bold',
      lineColor: [0, 0, 0],
      lineWidth: { top: 0.8, bottom: 0.8, left: 0, right: 0 },
      cellPadding: { top: 5, bottom: 5, left: 4, right: 4 },
    },
    bodyStyles: {
      fillColor: [255, 255, 255],
      textColor: [0, 0, 0],
      fontSize: 7,
      lineColor: [226, 232, 240],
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
      cellPadding: { top: 5, bottom: 5, left: 4, right: 4 },
    },
    pageBreak: 'auto',
    showHead: 'everyPage',
    showFoot: 'lastPage',
  });

  const finalY = (doc as any).lastAutoTable?.finalY || curY + 100;
  const signY = Math.min(finalY + 30, 740);
  const signColWidth = (contentWidth - 30) / 3;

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
  doc.text('Production & Cutting Supervisor', startX + signColWidth / 2, signY + 44, { align: 'center' });

  const checkedX = startX + signColWidth + 15;
  doc.line(checkedX, signY + 25, checkedX + signColWidth, signY + 25);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(0, 0, 0);
  doc.text('CHECKED & VERIFIED BY', checkedX + signColWidth / 2, signY + 34, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.5);
  doc.setTextColor(68, 68, 68);
  doc.text('Inventory & Stores Officer', checkedX + signColWidth / 2, signY + 44, { align: 'center' });

  const authX = checkedX + signColWidth + 15;
  doc.line(authX, signY + 25, authX + signColWidth, signY + 25);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(0, 0, 0);
  doc.text('AUTHORIZED SIGNATURE', authX + signColWidth / 2, signY + 34, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.5);
  doc.setTextColor(68, 68, 68);
  doc.text('Factory Manager / Partner', authX + signColWidth / 2, signY + 44, { align: 'center' });

  drawStandardReportFooter(doc, 'Material & Production Report', startX, rightMargin);

  const dateTag = formatLocalYMD(new Date());
  const filename = options.filename || `reliance-material-production-${dateTag}.pdf`;
  doc.save(filename);

  return doc;
}

export interface GarmentProductionPdfOptions {
  dateRangeLabel?: string;
  generatedBy?: string;
  filename?: string;
  stageFilter?: string;
  viewMode?: 'active' | 'all';
  productName?: string;
}

export interface ProductionStageColumnDef {
  key: string;
  header: string;
  pdfHeader: string;
  unit?: 'Yard' | 'Pcs' | 'Rolls' | '';
  align?: 'left' | 'center' | 'right';
  isNumeric?: boolean;
  pdfWidth: number;
  getValue: (row: any) => string | number;
  getNumericValue?: (row: any) => number;
}

const fmtDateYmd = (d: any): string => {
  if (!d) return '-';
  return String(d).split('T')[0];
};

const resolveCutYards = (r: any): number => {
  if (r.cutQtyYards !== undefined) return Number(r.cutQtyYards);
  if (r.yaraAllocated !== undefined && Number(r.yaraAllocated) > 0) return Number(r.yaraAllocated);
  if (Array.isArray(r.materialUsages) && r.materialUsages.length > 0) {
    const uSum = r.materialUsages.reduce((s: number, u: any) => s + Number(u.issuedQty || 0), 0);
    if (uSum > 0) return Math.round(uSum * 100) / 100;
  }
  if (Array.isArray(r.cutLogs) && r.cutLogs.length > 0) {
    const cSum = r.cutLogs.reduce((s: number, c: any) => s + Number(c.quantityCut || 0), 0);
    if (cSum > 0) return Math.round(cSum * 100) / 100;
  }
  return Number(r.cutQty ?? r.totalCutUnits ?? 0);
};

const resolveRollsCount = (r: any): number => {
  if (r.rolls !== undefined && Number(r.rolls) > 0) return Number(r.rolls);
  if (Array.isArray(r.materialUsages) && r.materialUsages.length > 0) {
    const sum = r.materialUsages.reduce((s: number, u: any) => s + Number(u.piecesCount ?? u.rolls ?? 0), 0);
    if (sum > 0) return sum;
  }
  return 0;
};

const resolveRawMaterialName = (r: any): string => {
  if (r.rawMaterialName && r.rawMaterialName !== '-') return r.rawMaterialName;
  const names = new Set<string>();
  (r.materialUsages || []).forEach((u: any) => {
    if (u.rawMaterial?.name) names.add(u.rawMaterial.name);
  });
  (r.cutLogs || []).forEach((c: any) => {
    if (c.rawMaterial?.name) names.add(c.rawMaterial.name);
  });
  return names.size > 0 ? Array.from(names).join(', ') : '-';
};

const resolveFinishedQty = (r: any): number => {
  if (r.finishedQty !== undefined && Number(r.finishedQty) > 0) return Number(r.finishedQty);
  const logged = Array.isArray(r.finishLogs) && r.finishLogs.length > 0
    ? r.finishLogs.reduce((acc: number, f: any) => acc + (Number(f.quantityFinished) || 0), 0)
    : 0;
  if (logged > 0) return logged;
  return Number(r.completedQty || 0) > 0 ? Number(r.completedQty) : Number(r.washedQty || 0);
};

const resolveStatusLabel = (r: any): string => {
  if (r.isStockSynced) return 'IN STOCK';
  if (r.status === 'FINISHED_PENDING_STOCK') return 'AWAIT SYNC';
  return r.status || 'CUTTING';
};

/**
 * Shared stage-wise column configuration used across Production Report Table UI,
 * Mobile Cards, Footer Totals, Excel Exports, and PDF Templates.
 * Every stage's `pdfWidth` values sum cleanly to 510.28pt (printable A4 width).
 */
/**
 * Builds a descriptive, conflict-free production export filename reflecting
 * the active stage filter, viewMode ('active' | 'all'), and date range.
 */
export function buildProductionExportFilename(
  stageFilter?: string,
  viewMode: 'active' | 'all' = 'all',
  startDate?: string | Date | null,
  endDate?: string | Date | null,
  ext: 'pdf' | 'xlsx' = 'pdf'
): string {
  const normStage = String(stageFilter || 'ALL STAGES').toUpperCase();
  const stageSlugMap: Record<string, string> = {
    'ALL': 'full-report',
    'ALL STAGES': 'full-report',
    'CUTTING': 'cutting',
    'SEWING LINE': 'sewing-line',
    'SEWING': 'sewing-line',
    'LINE': 'sewing-line',
    'SEWING_SEWN': 'sewn-output',
    'SEWING_WASH_READY': 'wash-ready',
    'WASHING': 'washing',
    'WASH': 'washing',
    'FINISHING / PACKING': 'finishing-packing',
    'FINISHING': 'finishing-packing',
    'PACKING': 'finishing-packing',
    'IN STOCK / COMPLETED': 'completed-stock',
    'COMPLETED': 'completed-stock',
    'IN STOCK': 'completed-stock',
  };
  const stageSlug = stageSlugMap[normStage] || normStage.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const normView = String(viewMode || 'all').toLowerCase() === 'active' ? 'current' : 'all';
  const isUnfilteredAll = stageSlug === 'full-report' && normView === 'all';
  const viewPart = isUnfilteredAll ? '' : `-${normView}`;

  const toYmd = (val?: string | Date | null): string | null => {
    if (!val) return null;
    if (typeof val === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(val.trim())) return val.trim();
    const d = val instanceof Date ? val : new Date(val);
    return isNaN(d.getTime()) ? null : formatLocalYMD(d);
  };

  const todayYmd = formatLocalYMD(new Date());
  const startYmd = toYmd(startDate) || todayYmd;
  const endYmd = toYmd(endDate) || startYmd;
  if (
    normStage === 'FINISHING / PACKING' ||
    normStage === 'FINISHING' ||
    normStage === 'PACKING'
  ) {
    return `reliance-production-finishing-${startYmd}-to-${endYmd}.${ext}`;
  }
  return `reliance-production-${stageSlug}${viewPart}-${startYmd}-to-${endYmd}.${ext}`;
}

export function getProductionStageConfig(stageFilter?: string): {
  stageKey: string;
  stageLabel: string;
  columns: ProductionStageColumnDef[];
} {
  const norm = String(stageFilter || 'ALL STAGES').toUpperCase();

  const colCuttingNo: ProductionStageColumnDef = {
    key: 'cuttingNo',
    header: 'Cutting No',
    pdfHeader: 'CUTTING NO',
    pdfWidth: 55,
    getValue: (r) => r.cuttingNo || r.productionNo || '-',
  };

  const colStyle: ProductionStageColumnDef = {
    key: 'productName',
    header: 'Garment / Style',
    pdfHeader: 'GARMENT / STYLE',
    pdfWidth: 113.28,
    getValue: (r) => {
      const base = r.productName || 'Garment';
      const tps = Array.isArray(r.targetProducts) ? r.targetProducts : [];
      const agg: Record<string, number> = {};
      for (const tp of tps) {
        const bd = parseSizeBreakdownJson(tp?.sizeBreakdown);
        for (const [sz, q] of Object.entries(bd)) {
          agg[sz] = (agg[sz] || 0) + q;
        }
      }
      const compact = formatSizeBreakdownCompact(agg);
      return compact ? `${base}\nSizes: ${compact}` : base;
    },
  };

  const colStatus: ProductionStageColumnDef = {
    key: 'status',
    header: 'Status',
    pdfHeader: 'STATUS',
    align: 'center',
    pdfWidth: 50,
    getValue: (r) => resolveStatusLabel(r),
  };

  if (norm === 'CUTTING') {
    return {
      stageKey: 'CUTTING',
      stageLabel: 'Cutting',
      columns: [
        { ...colCuttingNo, pdfWidth: 60 },
        {
          key: 'cutDate',
          header: 'Cut Date',
          pdfHeader: 'CUT DATE',
          pdfWidth: 55,
          getValue: (r) => fmtDateYmd(r.lastCutDate || r.stageDate || r.productionDate || r.date),
        },
        { ...colStyle, pdfWidth: 120.28 },
        {
          key: 'rawMaterialName',
          header: 'Raw Material / Fabric',
          pdfHeader: 'RAW MATERIAL',
          pdfWidth: 95,
          getValue: (r) => resolveRawMaterialName(r),
        },
        {
          key: 'rolls',
          header: 'Rolls',
          pdfHeader: 'ROLLS',
          unit: 'Rolls',
          align: 'center',
          isNumeric: true,
          pdfWidth: 35,
          getValue: (r) => formatIntCount(resolveRollsCount(r)),
          getNumericValue: (r) => resolveRollsCount(r),
        },
        {
          key: 'cutQtyYards',
          header: 'Cut Qty (Yard)',
          pdfHeader: 'CUT (YARD)',
          unit: 'Yard',
          align: 'center',
          isNumeric: true,
          pdfWidth: 50,
          getValue: (r) => formatAmountNum(resolveCutYards(r)),
          getNumericValue: (r) => resolveCutYards(r),
        },
        {
          key: 'lineIntakeQty',
          header: 'Sent to Line (Pcs)',
          pdfHeader: 'SENT LINE',
          unit: 'Pcs',
          align: 'center',
          isNumeric: true,
          pdfWidth: 45,
          getValue: (r) => formatIntCount(Number(r.lineIntakeQty ?? r.lineSentQty ?? 0)),
          getNumericValue: (r) => Number(r.lineIntakeQty ?? r.lineSentQty ?? 0),
        },
        colStatus,
      ],
    };
  }

  if (norm === 'SEWING_SEWN') {
    return {
      stageKey: 'SEWING_SEWN',
      stageLabel: 'Daily Sewn Output',
      columns: [
        {
          key: 'sewnDateTime',
          header: 'Date & Time',
          pdfHeader: 'DATE & TIME',
          pdfWidth: 86,
          getValue: (r) => r.sewnDateTime || formatColomboDateTime(r.timestamp),
        },
        { ...colCuttingNo, pdfWidth: 62 },
        {
          key: 'garmentName',
          header: 'Garment / Style',
          pdfHeader: 'GARMENT / STYLE',
          pdfWidth: 128.28,
          getValue: (r) => r.garmentName || r.productName || '-',
        },
        {
          key: 'operatorName',
          header: 'Operator',
          pdfHeader: 'OPERATOR',
          pdfWidth: 68,
          getValue: (r) => r.operatorName || 'Supervisor',
        },
        {
          key: 'sewnQty',
          header: 'Sewn Qty (Pcs)',
          pdfHeader: 'SEWN QTY',
          unit: 'Pcs',
          align: 'right',
          isNumeric: true,
          pdfWidth: 54,
          getValue: (r) => formatIntCount(Number(r.sewnQty ?? r.quantity ?? 0)),
          getNumericValue: (r) => Number(r.sewnQty ?? r.quantity ?? 0),
        },
        {
          key: 'dayTotalQty',
          header: 'Day Total (Pcs)',
          pdfHeader: 'DAY TOTAL',
          unit: 'Pcs',
          align: 'right',
          pdfWidth: 56,
          getValue: (r) => formatIntCount(Number(r.dayTotalQty || 0)),
        },
        {
          key: 'cumulativeTotalQty',
          header: 'Cumulative (Pcs)',
          pdfHeader: 'CUMULATIVE',
          unit: 'Pcs',
          align: 'right',
          pdfWidth: 56,
          getValue: (r) => formatIntCount(Number(r.cumulativeTotalQty || 0)),
        },
      ],
    };
  }

  if (norm === 'SEWING_WASH_READY') {
    return {
      stageKey: 'SEWING_WASH_READY',
      stageLabel: 'Sewing Line — Ready for Wash',
      columns: [
        { ...colCuttingNo, pdfWidth: 60 },
        {
          key: 'activityDate',
          header: 'Activity Date',
          pdfHeader: 'ACT DATE',
          pdfWidth: 55,
          getValue: (r) => fmtDateYmd(r.lineActivityDate || r.stageDate || r.productionDate || r.date),
        },
        { ...colStyle, pdfWidth: 160.28 },
        {
          key: 'lineIntakeQty',
          header: 'Line Intake (Pcs)',
          pdfHeader: 'LINE INTAKE',
          unit: 'Pcs',
          align: 'center',
          isNumeric: true,
          pdfWidth: 55,
          getValue: (r) => formatIntCount(Number(r.lineIntakeQty ?? r.lineSentQty ?? 0)),
          getNumericValue: (r) => Number(r.lineIntakeQty ?? r.lineSentQty ?? 0),
        },
        {
          key: 'washReadyQty',
          header: 'Sewn / Wash Ready (Pcs)',
          pdfHeader: 'SEWN / WASH READY',
          unit: 'Pcs',
          align: 'center',
          isNumeric: true,
          pdfWidth: 75,
          getValue: (r) => {
            const sewn = Number(r.sewnQty || 0);
            const sentWash = Number(r.sentToWashQty || 0);
            return formatIntCount(r.washReadyQty !== undefined ? Number(r.washReadyQty) : Math.max(0, sewn - sentWash));
          },
          getNumericValue: (r) => {
            const sewn = Number(r.sewnQty || 0);
            const sentWash = Number(r.sentToWashQty || 0);
            return r.washReadyQty !== undefined ? Number(r.washReadyQty) : Math.max(0, sewn - sentWash);
          },
        },
        {
          key: 'sentToWashQty',
          header: 'Sent to Wash (Pcs)',
          pdfHeader: 'SENT WASH',
          unit: 'Pcs',
          align: 'center',
          isNumeric: true,
          pdfWidth: 55,
          getValue: (r) => formatIntCount(Number(r.sentToWashQty || 0)),
          getNumericValue: (r) => Number(r.sentToWashQty || 0),
        },
        colStatus,
      ],
    };
  }

  if (norm === 'SEWING LINE' || norm === 'SEWING' || norm === 'LINE') {
    return {
      stageKey: 'SEWING LINE',
      stageLabel: 'Sewing Line',
      columns: [
        { ...colCuttingNo, pdfWidth: 60 },
        {
          key: 'activityDate',
          header: 'Activity Date',
          pdfHeader: 'ACT DATE',
          pdfWidth: 55,
          getValue: (r) => fmtDateYmd(r.lineActivityDate || r.stageDate || r.productionDate || r.date),
        },
        { ...colStyle, pdfWidth: 130.28 },
        {
          key: 'lineIntakeQty',
          header: 'Line Intake (Pcs)',
          pdfHeader: 'LINE INTAKE',
          unit: 'Pcs',
          align: 'center',
          isNumeric: true,
          pdfWidth: 50,
          getValue: (r) => formatIntCount(Number(r.lineIntakeQty ?? r.lineSentQty ?? 0)),
          getNumericValue: (r) => Number(r.lineIntakeQty ?? r.lineSentQty ?? 0),
        },
        {
          key: 'sewnQty',
          header: 'Sewn / Wash Ready (Pcs)',
          pdfHeader: 'SEWN / WASH READY',
          unit: 'Pcs',
          align: 'center',
          isNumeric: true,
          pdfWidth: 70,
          getValue: (r) => formatIntCount(Number(r.sewnQty || 0)),
          getNumericValue: (r) => Number(r.sewnQty || 0),
        },
        {
          key: 'sentToWashQty',
          header: 'Sent to Wash (Pcs)',
          pdfHeader: 'SENT WASH',
          unit: 'Pcs',
          align: 'center',
          isNumeric: true,
          pdfWidth: 48,
          getValue: (r) => formatIntCount(Number(r.sentToWashQty || 0)),
          getNumericValue: (r) => Number(r.sentToWashQty || 0),
        },
        {
          key: 'remainingToSew',
          header: 'Remaining to Sew (Pcs)',
          pdfHeader: 'REM SEW',
          unit: 'Pcs',
          align: 'center',
          isNumeric: true,
          pdfWidth: 47,
          getValue: (r) => {
            const intake = Number(r.lineIntakeQty ?? r.lineSentQty ?? 0);
            const sewn = Number(r.sewnQty || 0);
            const rem = r.remainingToSew !== undefined ? Number(r.remainingToSew) : Math.max(0, intake - sewn);
            return formatIntCount(rem);
          },
          getNumericValue: (r) => {
            const intake = Number(r.lineIntakeQty ?? r.lineSentQty ?? 0);
            const sewn = Number(r.sewnQty || 0);
            return r.remainingToSew !== undefined ? Number(r.remainingToSew) : Math.max(0, intake - sewn);
          },
        },
        colStatus,
      ],
    };
  }

  if (norm === 'WASHING' || norm === 'WASH') {
    return {
      stageKey: 'WASHING',
      stageLabel: 'Washing',
      columns: [
        { ...colCuttingNo, pdfWidth: 65 },
        {
          key: 'washDate',
          header: 'Wash Date',
          pdfHeader: 'WASH DATE',
          pdfWidth: 60,
          getValue: (r) => fmtDateYmd(r.washDate || r.stageDate || r.productionDate || r.date),
        },
        { ...colStyle, pdfWidth: 165.28 },
        {
          key: 'sentToWashQty',
          header: 'Sent to Wash (Pcs)',
          pdfHeader: 'SENT WASH',
          unit: 'Pcs',
          align: 'center',
          isNumeric: true,
          pdfWidth: 58,
          getValue: (r) => formatIntCount(Number(r.sentToWashQty || 0)),
          getNumericValue: (r) => Number(r.sentToWashQty || 0),
        },
        {
          key: 'washedQty',
          header: 'Washed / Returned (Pcs)',
          pdfHeader: 'WASHED',
          unit: 'Pcs',
          align: 'center',
          isNumeric: true,
          pdfWidth: 56,
          getValue: (r) => formatIntCount(Number(r.washedQty || 0)),
          getNumericValue: (r) => Number(r.washedQty || 0),
        },
        {
          key: 'pendingAtWash',
          header: 'Pending at Wash (Pcs)',
          pdfHeader: 'PENDING',
          unit: 'Pcs',
          align: 'center',
          isNumeric: true,
          pdfWidth: 56,
          getValue: (r) => {
            const sent = Number(r.sentToWashQty || 0);
            const washed = Number(r.washedQty || 0);
            return formatIntCount(r.pendingAtWash !== undefined ? Number(r.pendingAtWash) : Math.max(0, sent - washed));
          },
          getNumericValue: (r) => {
            const sent = Number(r.sentToWashQty || 0);
            const washed = Number(r.washedQty || 0);
            return r.pendingAtWash !== undefined ? Number(r.pendingAtWash) : Math.max(0, sent - washed);
          },
        },
        colStatus,
      ],
    };
  }

  if (norm === 'FINISHING / PACKING' || norm === 'FINISHING' || norm === 'PACKING') {
    return {
      stageKey: 'FINISHING / PACKING',
      stageLabel: 'Finishing / Packing',
      columns: [
        {
          key: 'dateTime',
          header: 'Date & Time',
          pdfHeader: 'DATE & TIME',
          pdfWidth: 86,
          getValue: (r) =>
            r?.dateDisplay && r?.timeDisplay
              ? `${r.dateDisplay} ${r.timeDisplay}`
              : fmtDateYmd(r?.date || r?.finishingDate),
        },
        {
          key: 'productName',
          header: 'Garment / Style',
          pdfHeader: 'GARMENT / STYLE',
          pdfWidth: 175.28,
          getValue: (r) => (r?.sku ? `${r.productName || 'Garment'} (${r.sku})` : r?.productName || 'Garment'),
        },
        {
          key: 'actionType',
          header: 'Action',
          pdfHeader: 'ACTION',
          align: 'center',
          pdfWidth: 50,
          getValue: (r) => String(r?.actionType || 'IRON').toUpperCase(),
        },
        {
          key: 'ironedQty',
          header: 'Ironed (Pcs)',
          pdfHeader: 'IRONED',
          unit: 'Pcs',
          align: 'right',
          isNumeric: true,
          pdfWidth: 56,
          getValue: (r) => Number(r?.ironedQty || 0).toLocaleString('en-LK'),
          getNumericValue: (r) => Number(r?.ironedQty || 0),
        },
        {
          key: 'packedQty',
          header: 'Packed (Pcs)',
          pdfHeader: 'PACKED',
          unit: 'Pcs',
          align: 'right',
          isNumeric: true,
          pdfWidth: 56,
          getValue: (r) => Number(r?.packedQty || 0).toLocaleString('en-LK'),
          getNumericValue: (r) => Number(r?.packedQty || 0),
        },
        {
          key: 'quantity',
          header: 'Total Qty (Pcs)',
          pdfHeader: 'QTY (PCS)',
          unit: 'Pcs',
          align: 'right',
          isNumeric: true,
          pdfWidth: 63,
          getValue: (r) => Number(r?.quantity || 0).toLocaleString('en-LK'),
          getNumericValue: (r) => Number(r?.quantity || 0),
        },
      ],
    };
  }

  if (norm === 'IN STOCK / COMPLETED' || norm === 'COMPLETED' || norm === 'IN STOCK') {
    return {
      stageKey: 'IN STOCK / COMPLETED',
      stageLabel: 'In Stock / Completed',
      columns: [
        { ...colCuttingNo, pdfWidth: 65 },
        {
          key: 'completionDate',
          header: 'Completion Date',
          pdfHeader: 'COMP DATE',
          pdfWidth: 60,
          getValue: (r) => fmtDateYmd(r.completionDate || r.stockSyncedAt || r.lastFinishDate || r.stageDate || r.productionDate || r.date),
        },
        { ...colStyle, pdfWidth: 165.28 },
        {
          key: 'cutQtyYards',
          header: 'Cut Qty (Yard)',
          pdfHeader: 'CUT (YARD)',
          unit: 'Yard',
          align: 'center',
          isNumeric: true,
          pdfWidth: 58,
          getValue: (r) => formatAmountNum(resolveCutYards(r)),
          getNumericValue: (r) => resolveCutYards(r),
        },
        {
          key: 'finishedQty',
          header: 'Finished Qty (Pcs)',
          pdfHeader: 'FINISHED',
          unit: 'Pcs',
          align: 'center',
          isNumeric: true,
          pdfWidth: 56,
          getValue: (r) => formatIntCount(resolveFinishedQty(r)),
          getNumericValue: (r) => resolveFinishedQty(r),
        },
        {
          key: 'syncedToStockQty',
          header: 'Synced to Stock (Pcs)',
          pdfHeader: 'SYNCED',
          unit: 'Pcs',
          align: 'center',
          isNumeric: true,
          pdfWidth: 56,
          getValue: (r) => formatIntCount(r.syncedToStockQty !== undefined ? Number(r.syncedToStockQty) : (r.isStockSynced ? resolveFinishedQty(r) : 0)),
          getNumericValue: (r) => (r.syncedToStockQty !== undefined ? Number(r.syncedToStockQty) : (r.isStockSynced ? resolveFinishedQty(r) : 0)),
        },
        colStatus,
      ],
    };
  }

  // Default: ALL STAGES
  return {
    stageKey: 'ALL STAGES',
    stageLabel: 'All Stages',
    columns: [
      colCuttingNo,
      {
        key: 'date',
        header: 'Date',
        pdfHeader: 'DATE',
        pdfWidth: 52,
        getValue: (r) => fmtDateYmd(r.stageDate || r.productionDate || r.date),
      },
      {
        key: 'productName',
        header: 'Garment / Style',
        pdfHeader: 'GARMENT / STYLE',
        pdfWidth: 109.28,
        getValue: (r) =>
          r.rowType === 'FINISHING' && r.sku
            ? `${r.productName || 'Garment'} (${r.sku})`
            : r.productName || r.product?.name || '-',
      },
      {
        key: 'cutQtyYards',
        header: 'Cut Qty (Yard)',
        pdfHeader: 'CUT (YARD)',
        unit: 'Yard',
        align: 'center',
        isNumeric: true,
        pdfWidth: 48,
        getValue: (r) => (r.rowType === 'FINISHING' ? '—' : formatAmountNum(resolveCutYards(r))),
        getNumericValue: (r) => (r.rowType === 'FINISHING' ? 0 : resolveCutYards(r)),
      },
      {
        key: 'lineIntakeQty',
        header: 'Line Intake (Pcs)',
        pdfHeader: 'LINE IN',
        unit: 'Pcs',
        align: 'center',
        isNumeric: true,
        pdfWidth: 48,
        getValue: (r) =>
          r.rowType === 'FINISHING' ? '—' : formatIntCount(Number(r.lineIntakeQty ?? r.lineSentQty ?? 0)),
        getNumericValue: (r) =>
          r.rowType === 'FINISHING' ? 0 : Number(r.lineIntakeQty ?? r.lineSentQty ?? 0),
      },
      {
        key: 'sewnQty',
        header: 'Sewn / Wash Ready (Pcs)',
        pdfHeader: 'SEWN / WASH READY',
        unit: 'Pcs',
        align: 'center',
        isNumeric: true,
        pdfWidth: 50,
        getValue: (r) => (r.rowType === 'FINISHING' ? '—' : formatIntCount(Number(r.sewnQty || 0))),
        getNumericValue: (r) => (r.rowType === 'FINISHING' ? 0 : Number(r.sewnQty || 0)),
      },
      {
        key: 'washedQty',
        header: 'Washed (Pcs)',
        pdfHeader: 'WASHED',
        unit: 'Pcs',
        align: 'center',
        isNumeric: true,
        pdfWidth: 46,
        getValue: (r) => (r.rowType === 'FINISHING' ? '—' : formatIntCount(Number(r.washedQty || 0))),
        getNumericValue: (r) => (r.rowType === 'FINISHING' ? 0 : Number(r.washedQty || 0)),
      },
      {
        key: 'finishedQty',
        header: 'Finishing (Pcs)',
        pdfHeader: 'FINISHING',
        unit: 'Pcs',
        align: 'center',
        isNumeric: true,
        pdfWidth: 52,
        getValue: (r) => {
          if (r.rowType === 'FINISHING') {
            return formatIntCount(Number(r.quantity ?? r.finishedQty ?? 0));
          }
          const finVal = resolveFinishedQty(r);
          return finVal > 0 ? formatIntCount(finVal) : '—';
        },
        getNumericValue: (r) => (r.rowType === 'FINISHING' ? 0 : resolveFinishedQty(r)),
      },
      colStatus,
    ],
  };
}

/**
 * Merges ProductionOrder batch rows and FinishingLog (`IRON` / `PACK`) items into a single
 * chronologically sorted list (newest first) for the unified `All Stages` report view,
 * PDF, and Excel exports.
 */
export function buildUnifiedAllStagesRows(batchRows: any[] = [], finishingItems: any[] = []): any[] {
  const mappedBatches = (batchRows || []).map((b) => ({
    ...b,
    rowType: 'BATCH' as const,
  }));

  const mappedFinishing = (finishingItems || []).map((fin) => {
    const act = String(fin?.actionType || 'IRON').toUpperCase();
    return {
      ...fin,
      rowType: 'FINISHING' as const,
      cuttingNo: 'FINISHING',
      productionNo: 'FINISHING',
      stageDate: fin?.dateDisplay || (fin?.date ? String(fin.date).slice(0, 10) : ''),
      productionDate: fin?.date || fin?.dateDisplay || '',
      actionType: act,
      status: `FIN • ${act}`,
      finishedQty: Number(fin?.quantity || 0),
      syncedToStockQty: 0,
      cutQtyYards: 0,
      lineIntakeQty: 0,
      sewnQty: 0,
      washedQty: 0,
    };
  });

  const combined = [...mappedBatches, ...mappedFinishing];
  combined.sort((a, b) => {
    const tsA = new Date(a.productionDate || a.stageDate || a.createdAt || a.date || 0).getTime() || 0;
    const tsB = new Date(b.productionDate || b.stageDate || b.createdAt || b.date || 0).getTime() || 0;
    return tsB - tsA;
  });

  return combined;
}

/**
 * Stage filter helper to match production batches across the 6 pipeline stages.
 * - 'all' (Historical Audit Mode, default): matches ALL batches that performed work in the stage,
 *   including progressed and COMPLETED batches.
 * - 'active' (Active Only Mode): matches ONLY batches currently pending/in-progress in that stage.
 */
export function matchProductionStage(row: any, stage?: string, viewMode: 'active' | 'all' = 'all'): boolean {
  const status = String(row.status || '').toUpperCase();
  const isStockSynced = Boolean(row.isStockSynced);
  const cutYards = resolveCutYards(row);
  const lineIntake = Number(row.lineIntakeQty ?? row.lineSentQty ?? 0);
  const sewn = Number(row.sewnQty || 0);
  const sentWash = Number(row.sentToWashQty || 0);
  const washed = Number(row.washedQty || 0);
  const finished = resolveFinishedQty(row);
  const logs: any[] = Array.isArray(row.activityLogs) ? row.activityLogs : [];

  const hasLineLog = logs.some((l) => {
    const act = String(l?.action || '').toUpperCase();
    const stg = String(l?.stage || '').toUpperCase();
    return stg === 'LINE' || ['SEND_TO_LINE', 'LINE_INTAKE', 'LOG_SEWN', 'SEWN', 'SEND_TO_WASH'].includes(act);
  });
  const hasWashLog = logs.some((l) => {
    const act = String(l?.action || '').toUpperCase();
    const stg = String(l?.stage || '').toUpperCase();
    return stg === 'WASHING' || act.includes('WASH');
  });
  const hasFinishLog =
    (Array.isArray(row.finishLogs) && row.finishLogs.length > 0) ||
    logs.some((l) => {
      const act = String(l?.action || '').toUpperCase();
      const stg = String(l?.stage || '').toUpperCase();
      return stg === 'FINISHING' || act.includes('FINISH') || act === 'STOCK_SYNC' || act === 'FINALIZED';
    });

  const normStage = String(stage || 'ALL STAGES').toUpperCase();

  if (viewMode === 'active') {
    const isClosed = isStockSynced || status === 'COMPLETED' || status === 'CANCELLED';
    const remCutting =
      row.remainingAtCutting !== undefined
        ? Number(row.remainingAtCutting)
        : isClosed
        ? 0
        : lineIntake > 0
        ? Math.max(0, Number(row.cutQty || row.targetQuantity || 0) - lineIntake)
        : status === 'CUTTING' || cutYards > 0
        ? Math.max(1, Number(row.cutQty || row.targetQuantity || cutYards || 1))
        : 0;
    const remSewing =
      row.remainingAtSewingLine !== undefined
        ? Number(row.remainingAtSewingLine)
        : !isClosed && (lineIntake > 0 || sewn > 0 || hasLineLog || status === 'SEWING' || status === 'LINE')
        ? Math.max(0, Math.max(lineIntake, sewn) - sentWash)
        : 0;
    const remWash =
      row.remainingAtWash !== undefined
        ? Number(row.remainingAtWash)
        : isClosed
        ? 0
        : sentWash > 0
        ? Math.max(0, sentWash - washed)
        : status === 'WASHING'
        ? Math.max(0, Number(row.targetQuantity || sewn || 0) - washed)
        : 0;
    const remIroning =
      row.remainingAtIroning !== undefined
        ? Number(row.remainingAtIroning)
        : isClosed
        ? 0
        : status === 'FINISHING' || finished > 0
        ? Math.max(0, washed - finished)
        : 0;
    const remPacking =
      row.remainingAtPacking !== undefined
        ? Number(row.remainingAtPacking)
        : isClosed
        ? 0
        : status === 'FINISHED_PENDING_STOCK' || (!isStockSynced && finished > 0)
        ? Math.max(1, finished)
        : 0;

    if (normStage === 'ALL' || normStage === 'ALL STAGES') {
      return remCutting >= 1 || remSewing >= 1 || remWash >= 1 || remIroning >= 1 || remPacking >= 1;
    }
    switch (normStage) {
      case 'CUTTING':
        return remCutting >= 1;
      case 'SEWING LINE':
      case 'SEWING':
      case 'LINE':
        return remSewing >= 1;
      case 'SEWING_SEWN':
        return sewn > 0 && !isClosed;
      case 'SEWING_WASH_READY':
        return Number(row.cumulativeWashReadyQty ?? Math.max(0, sewn - sentWash)) >= 1;
      case 'WASHING':
      case 'WASH':
        return remWash >= 1;
      case 'IRONING':
        return remIroning >= 1;
      case 'FINISHING / PACKING':
      case 'FINISHING':
      case 'PACKING':
        return remIroning >= 1 || remPacking >= 1;
      case 'IN STOCK / COMPLETED':
      case 'COMPLETED':
      case 'IN STOCK':
        return isStockSynced || status === 'COMPLETED';
      default:
        return remCutting >= 1 || remSewing >= 1 || remWash >= 1 || remIroning >= 1 || remPacking >= 1;
    }
  }

  // Default: 'all' (Historical Stage-Activity Audit Mode — includes COMPLETED & progressed batches)
  if (!stage || normStage === 'ALL' || normStage === 'ALL STAGES') return true;

  switch (normStage) {
    case 'CUTTING':
      return cutYards > 0 || Number(row.cutQty || 0) > 0 || (Array.isArray(row.cutLogs) && row.cutLogs.length > 0) || status === 'CUTTING';
    case 'SEWING LINE':
    case 'SEWING':
    case 'LINE':
      return lineIntake > 0 || sewn > 0 || hasLineLog || status === 'SEWING' || status === 'LINE';
    case 'SEWING_SEWN':
      return sewn > 0;
    case 'SEWING_WASH_READY':
      return Math.max(0, sewn - sentWash) > 0;
    case 'WASHING':
    case 'WASH':
      return sentWash > 0 || washed > 0 || hasWashLog || status === 'WASHING';
    case 'FINISHING / PACKING':
    case 'FINISHING':
    case 'PACKING':
      return finished > 0 || hasFinishLog || isStockSynced || status === 'FINISHING' || status === 'FINISHED_PENDING_STOCK' || status === 'COMPLETED';
    case 'IN STOCK / COMPLETED':
    case 'COMPLETED':
    case 'IN STOCK':
      return isStockSynced || status === 'COMPLETED';
    default:
      return true;
  }
}

/**
 * ══════════════════════════════════════════════════════════════════════════════
 * 5. GARMENT PRODUCTION REPORT PDF GENERATION (4 PRODUCTION STAGES)
 * Generates an executive audit PDF using jsPDF and jspdf-autotable matching
 * the true 4-stage pipeline: Cutting (cutQty), Sewing & Wash WIP (cutQty - washedQty),
 * and Finishing Output (washedQty / completedQty) with Stock Sync status.
 * ══════════════════════════════════════════════════════════════════════════════
 */
export async function generateGarmentProductionPdf(
  reportData: {
    summary?: any;
    tableItems?: any[];
    finishingItems?: any[];
    stageJourney?: Array<{
      stageKey: string;
      label: string;
      batchCount: number;
      inputQty: number;
      outputQty: number;
      wipQty: number;
      unit: string;
      completionPercent: number;
    }>;
    selectedProductName?: string;
    finishingSummary?: {
      totalIronedQty?: number;
      totalPackedQty?: number;
      totalFinishingOutput?: number;
      recordCount?: number;
    };
    dateFilter?: any;
  },
  options: GarmentProductionPdfOptions = {}
): Promise<jsPDF> {
  const stageFilter = options.stageFilter;
  const viewMode = options.viewMode || 'all';
  const initialRows = reportData.tableItems || [];
  const normStageCheck = String(stageFilter || 'ALL STAGES').toUpperCase().trim();
  const isAllStagesInput = !normStageCheck || normStageCheck === 'ALL' || normStageCheck === 'ALL STAGES';
  const hasFinishingInTable = initialRows.some((r) => r?.rowType === 'FINISHING');
  const rawRows =
    isAllStagesInput && !hasFinishingInTable && Array.isArray(reportData.finishingItems) && reportData.finishingItems.length > 0
      ? buildUnifiedAllStagesRows(
          initialRows.filter((r) => matchProductionStage(r, stageFilter, viewMode)),
          reportData.finishingItems
        )
      : initialRows.filter((r) => r?.rowType === 'FINISHING' || matchProductionStage(r, stageFilter, viewMode));
  const logoData = await loadLogoAsDataUrl();

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'pt',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const startX = 42.5;
  const rightMargin = 552.78;
  const contentWidth = rightMargin - startX;

  const stageConfig = getProductionStageConfig(stageFilter);
  const viewModeLabel = viewMode === 'active' ? 'CURRENT' : 'ALL';
  const normStageUpper = String(stageFilter || 'ALL STAGES').toUpperCase();
  const isFinishingStage =
    normStageUpper === 'FINISHING / PACKING' ||
    normStageUpper === 'FINISHING' ||
    normStageUpper === 'PACKING';

  const shortStageTitleMap: Record<string, string> = {
    'ALL': '',
    'ALL STAGES': '',
    'CUTTING': 'CUTTING',
    'SEWING LINE': 'SEWING',
    'SEWING': 'SEWING',
    'LINE': 'SEWING',
    'SEWING_SEWN': 'SEWN',
    'SEWING_WASH_READY': 'WASH READY',
    'WASHING': 'WASHING',
    'WASH': 'WASHING',
    'FINISHING / PACKING': 'FINISHING',
    'FINISHING': 'FINISHING',
    'PACKING': 'FINISHING',
    'IN STOCK / COMPLETED': 'COMPLETED',
    'COMPLETED': 'COMPLETED',
    'IN STOCK': 'COMPLETED',
  };
  const shortStageTag = shortStageTitleMap[normStageUpper] ?? stageConfig.stageLabel.toUpperCase();
  const reportTitle = isFinishingStage
    ? 'PRODUCTION AUDIT [FINISHING]'
    : shortStageTag
    ? `PRODUCTION AUDIT [${shortStageTag} • ${viewModeLabel}]`
    : `PRODUCTION AUDIT [${viewModeLabel}]`;
  const dateLabel = options.dateRangeLabel || reportData.dateFilter?.presetLabel || 'Current Period';
  const generatedTimestamp = formatReportTimestamp();
  const generatedBy = options.generatedBy || 'System Administrator';
  const selectedProductLabel = options.productName || reportData.selectedProductName || 'All Products';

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
      metaRows: [
        { label: 'PERIOD', value: dateLabel, isBold: true },
        { label: 'PRODUCT', value: selectedProductLabel, isBold: true },
        { label: 'STAGE', value: stageConfig.stageLabel },
        { label: 'GENERATED', value: generatedTimestamp },
        { label: 'PRINTED BY', value: generatedBy },
      ],
    });
  };

  let curY = drawMasterHeader(32);

  // Dedicated Finishing / Packing A4 PDF branch backed directly by FinishingLog (IRON / PACK) rows
  if (isFinishingStage) {
    const finRows = initialRows;
    const totalIronedQty = finRows.reduce((s, r) => s + Number(r.ironedQty || 0), 0);
    const totalPackedQty = finRows.reduce((s, r) => s + Number(r.packedQty || 0), 0);
    const totalFinishingOutput = totalIronedQty + totalPackedQty;

    const finKpiCards = [
      { label: '1. FINISHING RECORDS', value: `${finRows.length} Entries` },
      { label: '2. TOTAL IRONED', value: `${totalIronedQty.toLocaleString('en-LK')} Pcs` },
      { label: '3. TOTAL PACKED', value: `${totalPackedQty.toLocaleString('en-LK')} Pcs` },
      { label: '4. TOTAL FINISHING OUTPUT', value: `${totalFinishingOutput.toLocaleString('en-LK')} Pcs` },
    ];

    const cardGap = 8;
    const cardHeight = 36;
    const cardWidth = (contentWidth - (finKpiCards.length - 1) * cardGap) / finKpiCards.length;

    finKpiCards.forEach((card, idx) => {
      const cardX = startX + idx * (cardWidth + cardGap);
      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(0, 0, 0);
      doc.setLineWidth(0.8);
      doc.rect(cardX, curY, cardWidth, cardHeight, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.5);
      doc.setTextColor(0, 0, 0);
      doc.text(card.label, cardX + 5, curY + 11);

      doc.setFontSize(9.5);
      doc.setTextColor(0, 0, 0);
      doc.text(card.value, cardX + 5, curY + 24);

      if ((card as any).sub) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6);
        doc.setTextColor(71, 85, 105);
        doc.text(String((card as any).sub), cardX + 5, curY + 32);
      }
    });

    curY += cardHeight + 10;

  // Compact legend explaining per-date quantity/return notation
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.5);
  doc.setTextColor(90, 90, 90);
  doc.text('Legend: DATE column shows YYYY-MM-DD (Qty) for dispatches and (-Qty R) for returns.', startX, curY);
  curY += 8;

    const finBody = finRows.map((r, idx) => [
      String(idx + 1),
      r.dateDisplay && r.timeDisplay
        ? `${r.dateDisplay} ${r.timeDisplay}`
        : String(r.date || '').slice(0, 10),
      r.sku ? `${r.productName || 'Garment'} (${r.sku})` : r.productName || 'Garment',
      String(r.actionType || 'IRON').toUpperCase(),
      Number(r.ironedQty || 0).toLocaleString('en-LK'),
      Number(r.packedQty || 0).toLocaleString('en-LK'),
      {
        content: Number(r.quantity || 0).toLocaleString('en-LK'),
        styles: { fontStyle: 'bold' as const },
      },
    ]);

    const finFoot = [
      { content: '', styles: { halign: 'center' as const, fontStyle: 'bold' as const } },
      { content: 'TOTAL', styles: { halign: 'left' as const, fontStyle: 'bold' as const } },
      { content: `${finRows.length} Records`, styles: { halign: 'left' as const, fontStyle: 'bold' as const } },
      { content: '', styles: { halign: 'center' as const, fontStyle: 'bold' as const } },
      { content: totalIronedQty.toLocaleString('en-LK'), styles: { halign: 'right' as const, fontStyle: 'bold' as const } },
      { content: totalPackedQty.toLocaleString('en-LK'), styles: { halign: 'right' as const, fontStyle: 'bold' as const } },
      { content: totalFinishingOutput.toLocaleString('en-LK'), styles: { halign: 'right' as const, fontStyle: 'bold' as const } },
    ];

    autoTable(doc, {
      startY: curY,
      margin: { left: startX, right: pageWidth - rightMargin, top: 36, bottom: 45 },
      theme: 'plain',
      head: [['#', 'DATE & TIME', 'GARMENT / STYLE', 'ACTION', 'IRONED', 'PACKED', 'QTY (PCS)']],
      body: finBody,
      foot: [finFoot],
      headStyles: {
        fillColor: [248, 250, 252],
        textColor: [0, 0, 0],
        fontSize: 6.5,
        fontStyle: 'bold',
        lineColor: [0, 0, 0],
        lineWidth: { top: 0.8, bottom: 0.8, left: 0, right: 0 },
        cellPadding: { top: 4, bottom: 4, left: 3, right: 3 },
      },
      bodyStyles: {
        fillColor: [255, 255, 255],
        textColor: [0, 0, 0],
        fontSize: 6.8,
        lineColor: [226, 232, 240],
        lineWidth: { bottom: 0.4, top: 0, left: 0, right: 0 },
        cellPadding: { top: 4, bottom: 4, left: 3, right: 3 },
      },
      footStyles: {
        fillColor: [248, 250, 252],
        textColor: [0, 0, 0],
        fontSize: 7,
        fontStyle: 'bold',
        lineColor: [0, 0, 0],
        lineWidth: { top: 0.8, bottom: 0.8, left: 0, right: 0 },
        cellPadding: { top: 4, bottom: 4, left: 3, right: 3 },
      },
      columnStyles: {
        0: { cellWidth: 24, halign: 'center' },
        1: { cellWidth: 86, halign: 'left' },
        2: { cellWidth: 175.28, halign: 'left' },
        3: { cellWidth: 50, halign: 'center', fontStyle: 'bold' },
        4: { cellWidth: 56, halign: 'right' },
        5: { cellWidth: 56, halign: 'right' },
        6: { cellWidth: 63, halign: 'right' },
      },
      showHead: 'everyPage',
      showFoot: 'lastPage',
      rowPageBreak: 'avoid',
    });

    drawStandardReportFooter(doc, 'Garment Production Report (Finishing / Packing)', startX, rightMargin);

    const filename =
      options.filename ||
      buildProductionExportFilename(
        stageFilter,
        viewMode,
        reportData.dateFilter?.startDate,
        reportData.dateFilter?.endDate,
        'pdf'
      );
    doc.save(filename);
    return doc;
  }

  const summary = reportData.summary || {};
  const isSubsetFiltered =
    viewMode === 'active' ||
    (Boolean(stageFilter) && normStageUpper !== 'ALL' && normStageUpper !== 'ALL STAGES');

  // 6-Stage Production Funnel dynamic aggregations (recomputed from rawRows when subset-filtered)
  const totalCutPieces = !isSubsetFiltered && (summary.totalCutPieces !== undefined || summary.totalMaterialsCut !== undefined)
    ? Number(summary.totalCutPieces ?? summary.totalMaterialsCut ?? 0)
    : rawRows.reduce((s, r) => s + Number(r.cutQtyYards ?? r.cutQty ?? r.totalCutUnits ?? 0), 0);
  const inSewingWip = !isSubsetFiltered && summary.inSewingWip !== undefined
    ? Number(summary.inSewingWip)
    : rawRows.reduce((s, r) => {
        if (r.status === 'CANCELLED' || r.status === 'COMPLETED' || r.isStockSynced) return s;
        if (r.lineWipQty !== undefined) return s + Number(r.lineWipQty || 0);
        const intake = Number(r.lineIntakeQty ?? r.lineSentQty ?? 0);
        const sewn = Number(r.sewnQty || 0);
        const sentWash = Number(r.sentToWashQty || 0);
        return s + Math.max(0, Math.max(intake, sewn) - sentWash);
      }, 0);
  const totalLineIntake = !isSubsetFiltered && summary.totalLineIntake !== undefined
    ? Number(summary.totalLineIntake)
    : rawRows.reduce((s, r) => s + Number(r.lineIntakeQty ?? r.lineSentQty ?? 0), 0);
  const totalSewnOutput = !isSubsetFiltered && summary.totalSewnOutput !== undefined
    ? Number(summary.totalSewnOutput)
    : rawRows.reduce((s, r) => s + Number(r.sewnQty || 0), 0);
  const totalWashReadyOnLine = rawRows.reduce((s, r) => {
    const hasLineWip = r.lineWipQty !== undefined
      ? Number(r.lineWipQty || 0) > 0
      : (r.status !== 'CANCELLED' && r.status !== 'COMPLETED' && !r.isStockSynced && Math.max(0, Math.max(Number(r.lineIntakeQty ?? r.lineSentQty ?? 0), Number(r.sewnQty || 0)) - Number(r.sentToWashQty || 0)) > 0);
    if (!hasLineWip) return s;
    const sewn = Number(r.sewnQty || 0);
    const sentWash = Number(r.sentToWashQty || 0);
    return s + Number(r.cumulativeWashReadyQty ?? r.washReadyQty ?? Math.max(0, sewn - sentWash));
  }, 0);
  const totalWashReady = rawRows.reduce((s, r) => {
    const sewn = Number(r.sewnQty || 0);
    const sentWash = Number(r.sentToWashQty || 0);
    return s + Number(r.washReadyQty ?? Math.max(0, sewn - sentWash));
  }, 0);

  const isActiveMode = viewMode === 'active';
  const card2Label = isActiveMode ? '2. IN SEWING LINE (WIP)' : '2. TOTAL LINE INTAKE';
  const card2Value = isActiveMode ? inSewingWip : totalLineIntake;
  const card3Label = isActiveMode ? '3. SEWN / WASH READY (ON LINE)' : '3. SEWN OUTPUT / WASH READY';
  const card3Value = isActiveMode
    ? totalWashReadyOnLine
    : normStageUpper === 'SEWING_WASH_READY'
    ? totalWashReady
    : totalSewnOutput;
  const inWashTotal = isActiveMode
    ? rawRows.reduce((s, r) => {
        const sentWash = Number(r.sentToWashQty || 0);
        const washed = Number(r.washedQty || 0);
        return s + Number(r.remainingAtWash ?? r.pendingAtWash ?? Math.max(0, sentWash - washed));
      }, 0)
    : !isSubsetFiltered && summary.inWashTotal !== undefined
    ? Number(summary.inWashTotal)
    : rawRows.reduce((s, r) => s + Math.max(Number(r.sentToWashQty || 0), Number(r.washedQty || 0)), 0);
  const card4Label = isActiveMode ? '4. IN WASH / PENDING (WIP)' : '4. IN WASH / WASHED';
  const isAllStagesPdf = !normStageUpper || normStageUpper === 'ALL' || normStageUpper === 'ALL STAGES';
  const finSummary = reportData.finishingSummary || {};
  const finItems = Array.isArray(reportData.finishingItems) ? reportData.finishingItems : [];
  const totalIronedForCard = Number(summary.totalIronedQty ?? finSummary.totalIronedQty ?? 0);
  const totalPackedForCard = Number(summary.totalPackedQty ?? finSummary.totalPackedQty ?? 0);
  const authoritativeFinishingOutput =
    summary.ironedAndPacked !== undefined
      ? Number(summary.ironedAndPacked)
      : finSummary.totalFinishingOutput !== undefined
      ? Number(finSummary.totalFinishingOutput)
      : totalIronedForCard + totalPackedForCard;

  const ironedAndPacked = isAllStagesPdf
    ? authoritativeFinishingOutput
    : !isSubsetFiltered && (summary.ironedAndPacked !== undefined || summary.completedQuantity !== undefined)
    ? Number(summary.ironedAndPacked ?? summary.completedQuantity ?? 0)
    : rawRows.reduce((s, r) => {
        const logged = Array.isArray(r.finishLogs) && r.finishLogs.length > 0
          ? r.finishLogs.reduce((acc: number, f: any) => acc + (Number(f.quantityFinished) || 0), 0)
          : 0;
        const finished = logged > 0
          ? logged
          : (Number(r.completedQty || 0) > 0 ? Number(r.completedQty) : Number(r.washedQty || 0));
        return s + finished;
      }, 0);
  const fullyFinishedSynced = !isSubsetFiltered && (summary.fullyFinishedSynced !== undefined || summary.syncedToInventory !== undefined)
    ? Number(summary.fullyFinishedSynced ?? summary.syncedToInventory ?? 0)
    : rawRows.reduce((s, r) => {
        const isSynced = Boolean(r.isStockSynced) && r.status !== 'CANCELLED';
        const finished = Number(r.completedQty || 0) > 0 ? Number(r.completedQty) : Number(r.washedQty || 0);
        return isSynced ? s + finished : s;
      }, 0);

  // 6-Stage Production Funnel KPI Cards (rendered in 2 rows of 3)
  const kpiCards = [
    { label: '1. TOTAL CUT QTY (YARD)', value: `${formatAmountNum(totalCutPieces)} Yards` },
    { label: card2Label, value: `${formatIntCount(card2Value)} Pcs` },
    { label: card3Label, value: `${formatIntCount(card3Value)} Pcs` },
    { label: card4Label, value: `${formatIntCount(inWashTotal)} Pcs` },
    { label: '5. TOTAL IRONED', value: `${formatIntCount(totalIronedForCard)} Pcs` },
    { label: '6. TOTAL PACKED', value: `${formatIntCount(totalPackedForCard)} Pcs` },
  ];

  const cardGap = 8;
  const cardHeight = 36;
  const chunkSize = 3;

  for (let i = 0; i < kpiCards.length; i += chunkSize) {
    const chunk = kpiCards.slice(i, i + chunkSize);
    const cardWidth = (contentWidth - (chunk.length - 1) * cardGap) / chunk.length;

    chunk.forEach((card, idx) => {
      const cardX = startX + idx * (cardWidth + cardGap);
      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(0, 0, 0);
      doc.setLineWidth(0.8);
      doc.rect(cardX, curY, cardWidth, cardHeight, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.5);
      doc.setTextColor(0, 0, 0);
      doc.text(card.label, cardX + 5, curY + 11);

      doc.setFontSize(9.5);
      doc.setTextColor(0, 0, 0);
      doc.text(card.value, cardX + 5, curY + 24);

      if ((card as any).sub) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6);
        doc.setTextColor(71, 85, 105);
        doc.text(String((card as any).sub), cardX + 5, curY + 32);
      }
    });

    curY += cardHeight + 6;
  }

  curY += 8;

  // Stage-Wise Pipeline Summary Table (rendered whenever stageJourney is available)
  if (Array.isArray(reportData.stageJourney) && reportData.stageJourney.length > 0) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(0, 0, 0);
    doc.text(`STAGE-WISE PRODUCTION PIPELINE SUMMARY (${selectedProductLabel.toUpperCase()})`, startX, curY);
    curY += 6;

    const journeyRows = reportData.stageJourney.map((st, idx) => [
      `${idx + 1}. ${st.label}`,
      String(st.batchCount || 0),
      `${st.unit === 'Yards' ? formatAmountNum(st.inputQty || 0) : formatIntCount(st.inputQty || 0)} ${st.unit}`,
      `${st.unit === 'Yards' ? formatAmountNum(st.outputQty || 0) : formatIntCount(st.outputQty || 0)} ${st.unit}`,
      `${formatIntCount(st.wipQty || 0)} Pcs`,
      `${Number(st.completionPercent || 0).toFixed(1)}%`,
    ]);

    autoTable(doc, {
      startY: curY,
      margin: { left: startX, right: pageWidth - rightMargin, top: 36, bottom: 45 },
      theme: 'plain',
      head: [['STAGE', 'BATCHES', 'INPUT', 'OUTPUT', 'WIP', 'COMPLETION %']],
      body: journeyRows,
      headStyles: {
        fillColor: [241, 245, 249],
        textColor: [0, 0, 0],
        fontSize: 6.4,
        fontStyle: 'bold',
        lineColor: [0, 0, 0],
        lineWidth: { top: 0.6, bottom: 0.6, left: 0, right: 0 },
        cellPadding: { top: 3.5, bottom: 3.5, left: 3, right: 3 },
      },
      bodyStyles: {
        fillColor: [255, 255, 255],
        textColor: [0, 0, 0],
        fontSize: 6.8,
        lineColor: [226, 232, 240],
        lineWidth: { bottom: 0.4, top: 0, left: 0, right: 0 },
        cellPadding: { top: 3, bottom: 3, left: 3, right: 3 },
      },
      columnStyles: {
        0: { cellWidth: 130, halign: 'left', fontStyle: 'bold' },
        1: { cellWidth: 60, halign: 'center' },
        2: { cellWidth: 80, halign: 'right' },
        3: { cellWidth: 80, halign: 'right', fontStyle: 'bold' },
        4: { cellWidth: 75, halign: 'right' },
        5: { cellWidth: 85.28, halign: 'right', fontStyle: 'bold' },
      },
      rowPageBreak: 'avoid',
      pageBreak: 'auto',
    });

    curY = ((doc as any).lastAutoTable?.finalY || curY + 70) + 10;
  }

  // Resolve dynamic stage-wise columns for the selected stage
  const stageCols = stageConfig.columns;

  const tableData = rawRows.map((r) => stageCols.map((col) => String(col.getValue(r))));

  const batchOnlyRows = rawRows.filter((r) => r?.rowType !== 'FINISHING');
  const finishingOnlyRows = rawRows.filter((r) => r?.rowType === 'FINISHING');
  const finIronSum = finishingOnlyRows.reduce((acc, r) => acc + Number(r.ironedQty || 0), 0);
  const finPackSum = finishingOnlyRows.reduce((acc, r) => acc + Number(r.packedQty || 0), 0);

  const footRow = stageCols.map((col, idx) => {
    if (idx === 0) {
      return { content: 'TOTAL', styles: { halign: 'left' as const, fontStyle: 'bold' as const } };
    }
    if (col.isNumeric && col.getNumericValue) {
      const colSum = batchOnlyRows.reduce((acc, r) => acc + col.getNumericValue!(r), 0);
      if (isAllStagesPdf && col.key === 'finishedQty') {
        return {
          content: `Ironed: ${finIronSum.toLocaleString('en-LK')}\nPacked: ${finPackSum.toLocaleString('en-LK')}`,
          styles: { halign: (col.align || 'center') as any, fontStyle: 'bold' as const },
        };
      }
      const formattedSum = col.key === 'cutQtyYards' ? formatAmountNum(colSum) : formatIntCount(colSum);
      return { content: formattedSum, styles: { halign: (col.align || 'center') as any, fontStyle: 'bold' as const } };
    }
    if (col.key === 'status') {
      const statusSummary =
        isAllStagesPdf && finishingOnlyRows.length > 0
          ? `${batchOnlyRows.length} Batches • ${finishingOnlyRows.length} Fin.`
          : `${batchOnlyRows.length} Batches`;
      return { content: statusSummary, styles: { halign: 'center' as const, fontStyle: 'bold' as const } };
    }
    return { content: '', styles: { halign: 'center' as const, fontStyle: 'bold' as const } };
  });

  const dynamicColumnStyles: Record<number, any> = {};
  stageCols.forEach((col, idx) => {
    dynamicColumnStyles[idx] = {
      cellWidth: col.pdfWidth,
      ...(col.align ? { halign: col.align } : {}),
    };
  });

  autoTable(doc, {
    startY: curY,
    margin: { left: startX, right: pageWidth - rightMargin, top: 36, bottom: 45 },
    theme: 'plain',
    head: [stageCols.map((c) => c.pdfHeader)],
    body: tableData,
    foot: [footRow],
    headStyles: {
      fillColor: [248, 250, 252],
      textColor: [0, 0, 0],
      fontSize: 6.5,
      fontStyle: 'bold',
      lineColor: [0, 0, 0],
      lineWidth: { top: 0.8, bottom: 0.8, left: 0, right: 0 },
      cellPadding: { top: 4, bottom: 4, left: 3, right: 3 },
    },
    bodyStyles: {
      fillColor: [255, 255, 255],
      textColor: [0, 0, 0],
      fontSize: 6.5,
      lineColor: [226, 232, 240],
      lineWidth: { bottom: 0.4, top: 0, left: 0, right: 0 },
      cellPadding: { top: 3.5, bottom: 3.5, left: 3, right: 3 },
    },
    footStyles: {
      fillColor: [248, 250, 252],
      textColor: [0, 0, 0],
      fontSize: 7,
      fontStyle: 'bold',
      lineColor: [0, 0, 0],
      lineWidth: { top: 0.8, bottom: 0.8, left: 0, right: 0 },
      cellPadding: { top: 4, bottom: 4, left: 3, right: 3 },
    },
    columnStyles: dynamicColumnStyles,
    showHead: 'everyPage',
    showFoot: 'lastPage',
    rowPageBreak: 'avoid',
  });

  // Render page footers strictly once after table pagination completes
  drawStandardReportFooter(doc, `Garment Production Report (${stageConfig.stageLabel})`, startX, rightMargin);

  const filename =
    options.filename ||
    buildProductionExportFilename(
      stageFilter,
      viewMode,
      reportData.dateFilter?.startDate,
      reportData.dateFilter?.endDate,
      'pdf'
    );
  doc.save(filename);

  return doc;
}

// ══════════════════════════════════════════════════════════════════════════════
// 5B. SEWING LINE WASH READY DISPATCH REPORT PDF GENERATION
// ══════════════════════════════════════════════════════════════════════════════

export interface WashReadyDispatchRow {
  productionNo: string;
  garmentName: string;
  lastSewnDate: string; // YYYY-MM-DD in Asia/Colombo (+05:30)
  daysWaiting: number;
  sewnQty: number;
  washSentQty: number;
  washReadyQty: number;
}

/**
 * Formats the current date and time in Asia/Colombo (+05:30) timezone
 * for the Wash Ready Dispatch Report metadata and filename.
 */
function getColomboReportDateMeta(now: Date = new Date()): {
  ymd: string;
  timestamp: string;
} {
  const ymd = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Colombo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);

  const timeParts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Colombo',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(now);

  return {
    ymd,
    timestamp: `${ymd} ${timeParts}`,
  };
}

/**
 * Generates a factory-ready A4 portrait PDF dispatch sheet listing every garment
 * batch sewn and awaiting dispatch to the Wash Plant as of today (Asia/Colombo +05:30).
 * Reuses the exact corporate letterhead, monochrome summary strip, auto-repeated
 * table headers, 3-column handover sign-off, and single-draw page footers.
 */
export async function generateWashReadyDispatchPdf(
  rows: WashReadyDispatchRow[],
  user?: { name?: string | null; role?: string | null } | null
): Promise<jsPDF> {
  const logoData = await loadLogoAsDataUrl();
  const { ymd: todayColomboYMD, timestamp: generatedColomboTimestamp } = getColomboReportDateMeta();

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'pt',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const startX = 42.5;
  const rightMargin = 552.78;
  const contentWidth = rightMargin - startX;

  const printedBy = user?.name
    ? `${user.name} (${user.role || 'Staff'})`
    : 'System Administrator';

  // Page-1-only corporate letterhead with collision-free right-column title & metadata
  let curY = drawStandardReportHeader(doc, {
    logoData,
    reportTitle: 'WASH READY DISPATCH REPORT',
    metaRows: [
      { label: 'DISPATCH DATE:', value: todayColomboYMD, isBold: true },
      { label: 'GENERATED:', value: generatedColomboTimestamp, isBold: false },
      { label: 'PRINTED BY:', value: printedBy, isBold: false },
    ],
    headerTop: 32,
    startX,
    rightMargin,
  });

  // Aggregate summary totals strictly from the provided unpaginated wash-ready rows
  const totalWashReadyQty = rows.reduce((sum, r) => sum + Number(r.washReadyQty || 0), 0);
  const totalSewnQty = rows.reduce((sum, r) => sum + Number(r.sewnQty || 0), 0);
  const totalWashSentQty = rows.reduce((sum, r) => sum + Number(r.washSentQty || 0), 0);

  // 4-Card Executive Summary Strip (Page 1, Monochrome Crisp Borders)
  const kpiCards = [
    { label: '1. WASH-READY BATCHES', value: `${rows.length} Batches` },
    { label: '2. TOTAL WASH READY', value: `${totalWashReadyQty.toLocaleString('en-LK')} Pcs` },
    { label: '3. TOTAL SEWN (LISTED)', value: `${totalSewnQty.toLocaleString('en-LK')} Pcs` },
    { label: '4. DISPATCH DATE', value: todayColomboYMD },
  ];

  const cardGap = 8;
  const cardHeight = 36;
  const cardWidth = (contentWidth - (kpiCards.length - 1) * cardGap) / kpiCards.length;

  kpiCards.forEach((card, idx) => {
    const cardX = startX + idx * (cardWidth + cardGap);
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(0.8);
    doc.rect(cardX, curY, cardWidth, cardHeight, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    doc.setTextColor(0, 0, 0);
    doc.text(card.label, cardX + 5, curY + 11);

    doc.setFontSize(9.5);
    doc.setTextColor(0, 0, 0);
    doc.text(card.value, cardX + 5, curY + 24);
  });

  curY += cardHeight + 10;

  // Compact legend explaining per-date quantity/return notation
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.5);
  doc.setTextColor(90, 90, 90);
  doc.text('Legend: DATE column shows YYYY-MM-DD (Qty) for dispatches and (-Qty R) for returns.', startX, curY);
  curY += 8;

  // Factory-ready dispatch table rows (SEWN -> WASH READY -> SENT WASH -> CHECK)
  const tableBody = rows.map((row, idx) => {
    const dateLabel =
      row.daysWaiting > 0
        ? `${row.lastSewnDate} (${row.daysWaiting}d)`
        : row.lastSewnDate;
    return [
      String(idx + 1),
      row.productionNo,
      row.garmentName,
      dateLabel,
      Number(row.sewnQty || 0).toLocaleString('en-LK'),
      {
        content: Number(row.washReadyQty || 0).toLocaleString('en-LK'),
        styles: { fontStyle: 'bold' as const },
      },
      Number(row.washSentQty || 0).toLocaleString('en-LK'),
      '[  ]',
    ];
  });

  // Bottom TOTAL row aligned with SEWN -> WASH READY -> SENT WASH column order
  const footRow = [
    { content: '', styles: { halign: 'center' as const, fontStyle: 'bold' as const } },
    { content: 'TOTAL', styles: { halign: 'left' as const, fontStyle: 'bold' as const } },
    { content: `${rows.length} Batches`, styles: { halign: 'left' as const, fontStyle: 'bold' as const } },
    { content: '', styles: { halign: 'center' as const, fontStyle: 'bold' as const } },
    { content: totalSewnQty.toLocaleString('en-LK'), styles: { halign: 'right' as const, fontStyle: 'bold' as const } },
    { content: totalWashReadyQty.toLocaleString('en-LK'), styles: { halign: 'right' as const, fontStyle: 'bold' as const } },
    { content: totalWashSentQty.toLocaleString('en-LK'), styles: { halign: 'right' as const, fontStyle: 'bold' as const } },
    { content: '', styles: { halign: 'center' as const, fontStyle: 'bold' as const } },
  ];

  autoTable(doc, {
    startY: curY,
    margin: { left: startX, right: pageWidth - rightMargin, top: 36, bottom: 45 },
    theme: 'plain',
    head: [[
      '#',
      'CUTTING NO',
      'GARMENT / STYLE',
      'LAST SEWN DATE',
      'SEWN',
      'WASH READY',
      'SENT WASH',
      'CHECK',
    ]],
    body: tableBody,
    foot: [footRow],
    headStyles: {
      fillColor: [248, 250, 252],
      textColor: [0, 0, 0],
      fontSize: 6.5,
      fontStyle: 'bold',
      lineColor: [0, 0, 0],
      lineWidth: { top: 0.8, bottom: 0.8, left: 0, right: 0 },
      cellPadding: { top: 4, bottom: 4, left: 3, right: 3 },
    },
    bodyStyles: {
      fillColor: [255, 255, 255],
      textColor: [0, 0, 0],
      fontSize: 6.8,
      lineColor: [226, 232, 240],
      lineWidth: { bottom: 0.4, top: 0, left: 0, right: 0 },
      cellPadding: { top: 4, bottom: 4, left: 3, right: 3 },
    },
    footStyles: {
      fillColor: [248, 250, 252],
      textColor: [0, 0, 0],
      fontSize: 7,
      fontStyle: 'bold',
      lineColor: [0, 0, 0],
      lineWidth: { top: 0.8, bottom: 0.8, left: 0, right: 0 },
      cellPadding: { top: 4, bottom: 4, left: 3, right: 3 },
    },
    columnStyles: {
      0: { cellWidth: 24, halign: 'center' },
      1: { cellWidth: 68, halign: 'left', fontStyle: 'bold' },
      2: { cellWidth: 142.28, halign: 'left' },
      3: { cellWidth: 78, halign: 'center' },
      4: { cellWidth: 46, halign: 'right' },
      5: { cellWidth: 58, halign: 'right' },
      6: { cellWidth: 52, halign: 'right' },
      7: { cellWidth: 42, halign: 'center' },
    },
    showHead: 'everyPage',
    showFoot: 'lastPage',
  });

  // 3-Column Factory Handover Sign-Off Block after table
  let signY = ((doc as any).lastAutoTable?.finalY ?? curY + 40) + 24;
  if (signY + 60 > pageHeight - 45) {
    doc.addPage();
    signY = 48;
  }

  drawStandardReportSignatures(doc, signY, startX, rightMargin, [
    { role: 'SEWING FLOOR SUPERVISOR', desc: 'Prepared & Counted By' },
    { role: 'DISPATCH / TRANSPORT', desc: 'Lorry / Bundle Handover' },
    { role: 'WASH PLANT RECEIVER', desc: 'Received & Verified By' },
  ]);

  // Render page footers strictly once per page after pagination completes
  drawStandardReportFooter(doc, 'Wash Ready Dispatch Report', startX, rightMargin);

  doc.save(`reliance-wash-ready-report-${todayColomboYMD}.pdf`);

  return doc;
}

// ══════════════════════════════════════════════════════════════════════════════
// 5. SALES & INVOICES PDF GENERATION (WITH ROLE-BASED MAPPING)
// ══════════════════════════════════════════════════════════════════════════════

export interface SalesPdfRecord {
  id?: string | number;
  invoiceNumber?: string;
  createdAt?: string;
  customerName?: string;
  userRole?: string;
  role?: string;
  customerType?: string;
  source?: string;
  subtotal?: number;
  discount?: number;
  totalAmount?: number;
  paidAmount?: number;
  dueAmount?: number;
  paymentMethod?: string;
}

export interface SalesPdfOptions {
  dateRangeLabel?: string;
  generatedBy?: string;
  filename?: string;
}

/**
 * Format sales rows replacing Customer Type with User Role.
 * Maps row.userRole instead of row.customerType, cleanly defaulting to 'SYSTEM'.
 */
export function formatSalesPdfRows(rawRows: SalesPdfRecord[]): any[] {
  return rawRows
    .filter((row) => !(row as any).isReturnBill && Number(row.totalAmount || 0) >= 0)
    .map((row) => {
      const role = String(row.userRole || row.role || 'SYSTEM').toUpperCase();
      const dueVal = Math.max(0, Number(row.dueAmount || 0));
      return [
        row.invoiceNumber || '-',
        row.createdAt ? formatLocalYMD(row.createdAt) : '-',
        row.customerName || 'Walk-in Customer',
        role,
        formatAmountNum(row.subtotal || 0),
        Number(row.discount || 0) > 0 ? `-${formatAmountNum(row.discount || 0)}` : '-',
        formatAmountNum(row.totalAmount || 0),
        formatAmountNum(row.paidAmount || 0),
        dueVal > 0 ? formatAmountNum(dueVal) : '-',
        row.paymentMethod || 'CASH',
      ];
    });
}

/**
 * Generates executive Sales & Invoices PDF report with ROLE column alignment.
 */
export async function generateSalesPdf(
  data: { tableItems?: SalesPdfRecord[]; summary?: any },
  options: SalesPdfOptions = {}
): Promise<jsPDF> {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'pt',
    format: 'a4',
  });

  const logoData = await loadLogoAsDataUrl();
  const pageWidth = doc.internal.pageSize.getWidth();
  const startX = 42.5;
  const rightMargin = 552.78;

  const reportTitle = 'SALES & INVOICES REPORT';
  const dateLabel = options.dateRangeLabel || 'Current Period';
  const generatedTimestamp = formatReportTimestamp();
  const generatedBy = options.generatedBy || 'System Administrator';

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

  const curY = drawMasterHeader(32);
  const rows = formatSalesPdfRows(data.tableItems || []);

  autoTable(doc, {
    startY: curY,
    margin: { left: startX, right: pageWidth - rightMargin, top: 36, bottom: 45 },
    theme: 'plain',
    head: [[
      { content: 'INV #', styles: { halign: 'left' } },
      { content: 'DATE', styles: { halign: 'left' } },
      { content: 'CUSTOMER', styles: { halign: 'left' } },
      { content: 'ROLE', styles: { halign: 'center' } },
      { content: 'SUBTOTAL', styles: { halign: 'right' } },
      { content: 'DISC', styles: { halign: 'right' } },
      { content: 'NET TOTAL', styles: { halign: 'right' } },
      { content: 'PAID', styles: { halign: 'right' } },
      { content: 'DUE', styles: { halign: 'right' } },
      { content: 'METHOD', styles: { halign: 'center' } },
    ]],
    body: rows,
    headStyles: {
      fillColor: [248, 250, 252],
      textColor: [30, 41, 59],
      fontSize: 7.5,
      fontStyle: 'bold',
      lineColor: [226, 232, 240],
      lineWidth: { top: 0.8, bottom: 0.8, left: 0, right: 0 },
      cellPadding: { top: 4, bottom: 4, left: 3, right: 3 },
    },
    bodyStyles: {
      fillColor: [255, 255, 255],
      textColor: [51, 65, 85],
      fontSize: 7,
      lineColor: [241, 245, 249],
      lineWidth: { bottom: 0.4, top: 0, left: 0, right: 0 },
      cellPadding: { top: 3.5, bottom: 3.5, left: 3, right: 3 },
    },
    columnStyles: {
      0: { cellWidth: 55 },
      1: { cellWidth: 50 },
      2: { cellWidth: 95 },
      3: { cellWidth: 45, halign: 'center', fontStyle: 'bold' },
      4: { cellWidth: 50, halign: 'right' },
      5: { cellWidth: 38, halign: 'right' },
      6: { cellWidth: 55, halign: 'right', fontStyle: 'bold' },
      7: { cellWidth: 50, halign: 'right' },
      8: { cellWidth: 50, halign: 'right' },
      9: { cellWidth: 42, halign: 'center' },
    },
    showHead: 'everyPage',
  });

  // Render page footers strictly once after table pagination completes
  drawStandardReportFooter(doc, 'Sales & Invoices Report', startX, rightMargin);

  const filename = options.filename || `reliance-sales-report-${formatReportTimestamp(new Date()).replace(/[: ]/g, '-')}.pdf`;
  doc.save(filename);
  return doc;
}

// ══════════════════════════════════════════════════════════════════════════════
// 7. CUSTOMER / REP STATEMENT OF ACCOUNT PDF GENERATOR (DUPLICATE PRINTING)
// ══════════════════════════════════════════════════════════════════════════════

export interface StatementPdfCustomer {
  id?: number;
  name: string;
  phone?: string;
  address?: string;
  city?: string;
  type?: string;
  outstandingBalance?: number;
}

export interface StatementPdfInvoice {
  orderId?: number;
  id?: number;
  invoiceNumber?: string;
  createdAt?: string | Date;
  date?: string | Date;
  source?: string;
  totalAmount: number;
  paidAmount: number;
  dueAmount?: number;
  paymentMethod?: string;
  payments?: any[];
  paymentHistory?: any[];
  cheques?: any[];
  notes?: string;
  reference?: string;
  chequeDescription?: string;
  description?: string;
}

export interface StatementPdfCheque {
  id?: number;
  chequeNumber: string;
  bankName: string;
  chequeDate: string;
  amount: number;
  status?: string;
  invoiceNumber?: string;
  invoiceNumbers?: string[];
}

export interface StatementPdfOptions {
  autoPrint?: boolean;
  filename?: string;
  generatedBy?: string;
}

/**
 * Aggressively extracts a clean numeric cheque number from any raw cheque field,
 * reference text, or payment note string by stripping non-numeric prefixes and prioritizing
 * 4-8 digit sequences (e.g. "000080").
 */
export const extractCleanChequeNumber = (...sources: any[]): string => {
  for (const src of sources) {
    if (!src || src === '-' || src === 'undefined' || src === 'null') continue;
    const str = String(src).trim();
    if (!str || str === '-') continue;

    // Remove ISO dates (e.g. 2027-01-05) so calendar years are never mistakenly captured as cheque numbers
    const withoutDates = str.replace(/\b\d{4}-\d{2}-\d{2}\b/g, ' ');

    // 1. Explicit prefix pattern: "Chq #000080", "Cheque: 000080", "Cheque #000080"
    const explicitPrefixMatch = /(?:Cheque|Chq)\s*#?:?\s*([A-Za-z0-9-]+)/i.exec(withoutDates);
    if (explicitPrefixMatch && explicitPrefixMatch[1]) {
      const candidate = explicitPrefixMatch[1].trim();
      if (!/^(?:Bank|Date|Mat|-)$/i.test(candidate)) {
        const digits = candidate.replace(/\D/g, '');
        if (digits.length >= 4) {
          return digits;
        }
      }
    }

    // 2. Standalone 4 to 8 digit sequence (standard Sri Lankan cheque number format e.g. "000080", "143006")
    const digitsMatch = /\b(\d{4,8})\b/.exec(withoutDates);
    if (digitsMatch && digitsMatch[1]) {
      return digitsMatch[1];
    }

    // 3. Fallback: Any 3+ digits found in the source string
    const anyDigitsMatch = /(\d{3,8})/.exec(withoutDates);
    if (anyDigitsMatch && anyDigitsMatch[1]) {
      return anyDigitsMatch[1];
    }

    // 4. Fallback for alphanumeric cheque codes without digits - MUST contain at least one digit
    const cleaned = withoutDates
      .replace(/^(?:Chq|Cheque)\s*#?/gi, '')
      .replace(/^#+/, '')
      .replace(/[^a-zA-Z0-9-]/g, '')
      .replace(/^-+|-+$/g, '')
      .trim();
    if (cleaned && cleaned !== '-' && cleaned.length >= 3 && /\d/.test(cleaned)) {
      return cleaned;
    }
  }
  return '-';
};

/**
 * Normalizes bank name from candidate fields, stripping prefixes, hyphens, and noise.
 * If multiple representations exist, prioritizes cleaner, capitalized bank names.
 */
export const extractCleanBankName = (...sources: any[]): string => {
  for (const src of sources) {
    if (!src || src === '-' || src === 'undefined' || src === 'null') continue;
    let str = String(src).trim();
    if (!str || str === '-') continue;

    let candidate = '';

    // Check for explicit "Bank: ..." or "Branch: ..."
    const bankColonMatch = /(?:Bank|Branch):\s*([^|\n]+)/i.exec(str);
    if (bankColonMatch && bankColonMatch[1]) {
      candidate = bankColonMatch[1].trim();
    } else {
      // Check for parenthesized bank name e.g. "(Sampath Bank - Wariyapola)"
      const parenMatch = /\(([^)]+)\)/.exec(str);
      if (parenMatch && parenMatch[1] && !/^\d+$/.test(parenMatch[1])) {
        candidate = parenMatch[1].trim();
      } else {
        // Check for text following leading cheque digits e.g. "000080 sampath bank - wariyapola"
        const afterDigitsMatch = /^\s*\d{4,8}\s+([A-Za-z0-9\s&/.-]+)$/i.exec(str);
        if (afterDigitsMatch && afterDigitsMatch[1]) {
          candidate = afterDigitsMatch[1].trim();
        } else {
          // If this is an explicit bank property (not a long generic memo/sentence)
          const isExplicitField = !/(?:settlement|payment|invoice|bill|cash|card|due|transfer)/i.test(str);
          if (isExplicitField && (/(?:Bank|Branch|BOC|HNB|NSB|NDB|Commercial|Sampath|Seylan|DFCC|Peoples|Nations)/i.test(str) || str.length < 35)) {
            candidate = str;
          }
        }
      }
    }

    if (candidate) {
      // Strip leading/trailing punctuation and keywords
      candidate = candidate
        .replace(/^(?:Bank|Branch)[:\s-]*/i, '')
        .replace(/^[-\s|]+/, '')
        .replace(/[-\s|]+$/, '')
        .trim();

      if (candidate && candidate !== '-' && !/^\d+$/.test(candidate)) {
        // Capitalize first letter of each word if lowercase
        if (candidate === candidate.toLowerCase()) {
          candidate = candidate
            .split(/\s+/)
            .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
            .join(' ')
            .replace(/\s*-\s*/g, ' - ');
        }
        return candidate;
      }
    }
  }
  return '-';
};

/**
 * Normalizes maturity/realization date to YYYY-MM-DD.
 */
export const extractCleanMaturityDate = (...sources: any[]): string => {
  for (const src of sources) {
    if (!src || src === '-' || src === 'undefined' || src === 'null') continue;
    const str = String(src).trim();
    if (!str || str === '-') continue;

    // Look for YYYY-MM-DD
    const isoMatch = /(\d{4}-\d{2}-\d{2})/.exec(str);
    if (isoMatch && isoMatch[1]) {
      return isoMatch[1];
    }

    try {
      const d = new Date(str);
      if (!isNaN(d.getTime())) {
        return formatLocalYMD(d);
      }
    } catch {}
  }
  return '-';
};

/**
 * Normalizes cheque number and bank name to produce a bulletproof deduplication key for statement grouping.
 * Strips all prefixes ("Chq", "Cheque", "#", spaces) and extracts clean raw numeric cheque numbers
 * across explicitly stored fields and raw reference/memo strings.
 */
export const normalizeChequeGrouping = (
  rawCheque: any
): { cleanChequeNo: string; cleanBank: string; groupKey: string; maturityDate: string } => {
  const parsed = parseChequeMetadata(rawCheque);

  const cleanChequeNo = extractCleanChequeNumber(
    rawCheque.chequeNumber,
    rawCheque.number,
    rawCheque.chqNo,
    parsed.chequeNumber,
    rawCheque.reference,
    rawCheque.notes
  );

  const cleanBank = extractCleanBankName(
    parsed.bankAndTown,
    rawCheque.bankName,
    rawCheque.bank,
    rawCheque.branch,
    rawCheque.reference,
    rawCheque.notes
  );

  const maturityDate = extractCleanMaturityDate(
    parsed.maturityDate,
    rawCheque.realizeDate,
    rawCheque.chequeDate,
    rawCheque.date,
    rawCheque.paymentDate,
    rawCheque.reference,
    rawCheque.notes
  );

  // Group key: strict deduplication on raw numeric cheque number
  let groupKey = '';
  if (cleanChequeNo && cleanChequeNo !== '-') {
    groupKey = `CHQ_${cleanChequeNo.toLowerCase()}`;
  } else {
    groupKey = `RAW_${rawCheque.id || rawCheque.orderId || Math.random()}`;
  }

  return {
    cleanChequeNo,
    cleanBank,
    groupKey,
    maturityDate,
  };
};

/**
 * Generates an official Customer / Rep Statement of Account PDF
 * with tight 8pt font layout, grouped multi-bill cheque settlements, Old vs. New balance separation,
 * distinct Customer and Rep signature blocks, and dynamic "PAID IN FULL" stamping.
 */
export async function generateStatementPdf(
  customer: StatementPdfCustomer,
  invoices: StatementPdfInvoice[] = [],
  cheques: StatementPdfCheque[] = [],
  options: StatementPdfOptions = {}
): Promise<jsPDF> {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'pt',
    format: 'a4',
  });

  const logoData = await loadLogoAsDataUrl();
  const pageWidth = doc.internal.pageSize.getWidth();
  const startX = 42.5;
  const rightMargin = 552.78;
  const contentWidth = rightMargin - startX;

  // 1. Group / aggregate cheques by normalized groupKey
  const groupedChequesMap = new Map<string, {
    chequeNumber: string;
    bankName: string;
    chequeDate: string;
    amount: number;
    invoiceNumbers: string[];
    invoiceNumber: string;
    _seenPaymentIds?: Set<any>;
  }>();

  // Combine directly provided cheques list with any pending cheque payments on invoice objects
  const allChequeCandidates: any[] = [];
  const preAggregatedChequeNos = new Set<string>();

  if (Array.isArray(cheques) && cheques.length > 0) {
    for (const c of cheques) {
      allChequeCandidates.push(c);
      const { cleanChequeNo } = normalizeChequeGrouping(c);
      if (cleanChequeNo && cleanChequeNo !== '-') {
        preAggregatedChequeNos.add(cleanChequeNo.toLowerCase());
      }
    }
  }

  for (const inv of invoices) {
    const invPayments = Array.isArray(inv.payments) && inv.payments.length > 0
      ? inv.payments
      : (Array.isArray(inv.paymentHistory) ? inv.paymentHistory : []);
    for (const p of invPayments) {
      const pMethod = String(p.method || p.paymentMethod || '').toUpperCase();
      const pStatus = String(p.chequeStatus || p.status || 'PENDING').toUpperCase();
      if (
        (pMethod === 'CHEQUE' || p.chequeNumber || (p.reference && /(?:Chq|Cheque|\b\d{4,}\b)/i.test(p.reference))) &&
        pStatus !== 'CLEARED' &&
        pStatus !== 'BOUNCED'
      ) {
        const { cleanChequeNo } = normalizeChequeGrouping(p);
        // Avoid duplicate inclusion if already captured via the pre-aggregated cheques array
        if (cleanChequeNo !== '-' && preAggregatedChequeNos.has(cleanChequeNo.toLowerCase())) {
          continue;
        }
        allChequeCandidates.push({
          ...p,
          invoiceNumber: inv.invoiceNumber || `INV-${inv.orderId || inv.id}`,
        });
      }
    }
  }

  for (const rawChq of allChequeCandidates) {
    const { cleanChequeNo, cleanBank, groupKey, maturityDate } = normalizeChequeGrouping(rawChq);

    // Strict deduplication: resolve target entry by cleanChequeNo or groupKey
    let targetKey = groupKey;
    if (cleanChequeNo !== '-') {
      for (const [existingKey, existingVal] of groupedChequesMap.entries()) {
        if (existingVal.chequeNumber.toLowerCase() === cleanChequeNo.toLowerCase()) {
          targetKey = existingKey;
          break;
        }
      }
    }

    const rawInvs = rawChq.invoiceNumbers || (rawChq.invoiceNumber ? [rawChq.invoiceNumber] : []);
    const invNumbers = rawInvs
      .map((inv: string) => String(inv).replace(/^#+/, '').trim())
      .filter(Boolean);

    const chqAmt = Number(rawChq.amount || 0);

    const existing = groupedChequesMap.get(targetKey);
    if (existing) {
      const paymentId = rawChq.id || (rawChq as any).paymentId;
      const alreadyCounted = paymentId && existing._seenPaymentIds?.has(paymentId);
      if (!alreadyCounted) {
        existing.amount = Math.round((existing.amount + chqAmt) * 100) / 100;
        if (paymentId && existing._seenPaymentIds) {
          existing._seenPaymentIds.add(paymentId);
        }
      }
      for (const invNo of invNumbers) {
        if (!existing.invoiceNumbers.includes(invNo)) {
          existing.invoiceNumbers.push(invNo);
        }
      }
      existing.invoiceNumber = existing.invoiceNumbers.join(', ');

      // Retain or upgrade to richer/more descriptive bank name
      if ((!existing.bankName || existing.bankName === '-') && cleanBank !== '-') {
        existing.bankName = cleanBank;
      } else if (cleanBank !== '-' && cleanBank.length > existing.bankName.length) {
        existing.bankName = cleanBank;
      }

      // Retain or populate maturity date
      if ((!existing.chequeDate || existing.chequeDate === '-') && maturityDate !== '-') {
        existing.chequeDate = maturityDate;
      }
    } else {
      const seenIds = new Set<any>();
      if (rawChq.id || (rawChq as any).paymentId) seenIds.add(rawChq.id || (rawChq as any).paymentId);

      groupedChequesMap.set(targetKey, {
        chequeNumber: cleanChequeNo,
        bankName: cleanBank,
        chequeDate: maturityDate,
        amount: isNaN(chqAmt) ? 0 : chqAmt,
        invoiceNumbers: [...invNumbers],
        invoiceNumber: invNumbers.join(', '),
        _seenPaymentIds: seenIds,
      });
    }
  }

  const consolidatedCheques = Array.from(groupedChequesMap.values()).filter(
    (c) => c.amount > 0 || (c.chequeNumber && c.chequeNumber !== '-')
  );

  // 2. Old vs. New Balance calculations
  const currentBillsDue = invoices.reduce((s, b) => {
    const total = Number(b.totalAmount || 0);
    const paid = Number(b.paidAmount || 0);
    return s + Number(b.dueAmount !== undefined ? b.dueAmount : Math.max(0, total - paid));
  }, 0);

  const customerTotalDue = Number(customer.outstandingBalance || 0);
  const totalNetOutstanding = customerTotalDue > 0 ? customerTotalDue : Math.max(0, currentBillsDue);
  const previousOldBalance = Math.max(0, Math.round((totalNetOutstanding - currentBillsDue) * 100) / 100);

  const currentDate = formatLocalYMD(new Date());

  // 3. Render Single Copy (Standard Official A4 Statement Layout)
  let curY = 32;

  // Corporate Header
  if (logoData) {
    try {
      doc.addImage(logoData, 'JPEG', startX, curY - 2, 48, 48);
    } catch {}
  }
  const brandX = logoData ? startX + 58 : startX;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.setTextColor(0, 0, 0);
  doc.text('RELIANCE', brandX, curY + 10);

  doc.setFontSize(6.5);
  doc.text('BRANDED MENS CLOTHING', brandX, curY + 19);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.setTextColor(50, 50, 50);
  doc.text('Mawarala Road, Makandura, Matara. | Tel: 041-2268739, 071-1350123', brandX, curY + 28);
  doc.text('Web: relianceapparel.lk', brandX, curY + 36);

  // Title & Clean Metadata Header
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(0, 0, 0);
  doc.text('STATEMENT OF ACCOUNT', rightMargin, curY + 10, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(80, 80, 80);
  doc.text(`DATE: ${currentDate}`, rightMargin, curY + 24, { align: 'right' });
  doc.text(`TYPE: ${customer.type || 'RETAIL'}`, rightMargin, curY + 34, { align: 'right' });
    doc.setFontSize(7);
    doc.setTextColor(80, 80, 80);
    doc.text(`DATE: ${currentDate}`, rightMargin, curY + 37, { align: 'right' });
    doc.text(`TYPE: ${customer.type || 'RETAIL'}`, rightMargin, curY + 45, { align: 'right' });

    // Divider
    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(1);
    doc.line(startX, curY + 52, rightMargin, curY + 52);

    // Customer Info & Summary Pill
    const custTop = curY + 60;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(0, 0, 0);
    doc.text('STATEMENT ISSUED TO:', startX, custTop);

    doc.setFontSize(9.5);
    doc.text(customer.name || 'Valued Customer', startX, custTop + 12);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(50, 50, 50);
    doc.text(customer.address || customer.city || 'No registered address', startX, custTop + 22);
    doc.text(`Contact: ${customer.phone || '-'}`, startX, custTop + 31);

    // Outstanding Pill on Right
    const pillW = 140;
    const pillH = 34;
    const pillX = rightMargin - pillW;
    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(0.8);
    doc.rect(pillX, custTop, pillW, pillH);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    doc.setTextColor(80, 80, 80);
    doc.text('TOTAL OUTSTANDING BALANCE', pillX + pillW / 2, custTop + 10, { align: 'center' });
    doc.setFontSize(10);
    if (totalNetOutstanding > 0) {
      doc.setTextColor(185, 28, 28);
    } else {
      doc.setTextColor(21, 128, 61);
    }
    doc.text(`Rs. ${totalNetOutstanding.toLocaleString('en-LK', { minimumFractionDigits: 2 })}`, pillX + pillW / 2, custTop + 24, { align: 'center' });

    curY = custTop + 44;

    // Invoices Table (Condensed Commercial Layout with Multi-Bill Payment Sub-Rows)
    const invoiceRows: any[] = [];
    invoices.forEach((inv, idx) => {
      const invNo = inv.invoiceNumber || `INV-${inv.orderId || inv.id || idx + 1}`;
      const rawDate = inv.createdAt || inv.date;
      let dStr = '-';
      if (rawDate) {
        try {
          const d = new Date(rawDate);
          dStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        } catch {
          dStr = String(rawDate);
        }
      }
      const bType = inv.source === 'POS_WHOLESALE' ? 'WHOLESALE' : 'RETAIL';
      const bTotal = Number(inv.totalAmount || 0);
      const bPaid = Number(inv.paidAmount || 0);
      const bDue = Number(inv.dueAmount !== undefined ? inv.dueAmount : Math.max(0, bTotal - bPaid));
      const dueStr = bDue <= 0 ? '0.00 (PAID)' : `Rs. ${bDue.toLocaleString('en-LK', { minimumFractionDigits: 2 })}`;

      // Primary Invoice Header Row
      invoiceRows.push([
        String(idx + 1),
        invNo,
        dStr,
        bType,
        `Rs. ${bTotal.toLocaleString('en-LK')}`,
        `Rs. ${bPaid.toLocaleString('en-LK')}`,
        dueStr,
      ]);

      // Render Itemized Payment Settlement Lines for this specific bill
      const paymentsList = Array.isArray(inv.payments) && inv.payments.length > 0
        ? inv.payments
        : (Array.isArray(inv.paymentHistory) ? inv.paymentHistory : []);

      if (paymentsList.length > 0) {
        paymentsList.forEach((p: any) => {
          const pRawDate = p.createdAt || p.paidAt || p.date || p.paymentDate;
          let pDateStr = '-';
          if (pRawDate) {
            try {
              const pd = new Date(pRawDate);
              pDateStr = `${pd.getFullYear()}-${String(pd.getMonth() + 1).padStart(2, '0')}-${String(pd.getDate()).padStart(2, '0')}`;
            } catch {}
          }
          const pMethod = String(p.method || p.paymentMethod || 'CASH').toUpperCase();
          const pAmt = Number(p.amount || 0).toLocaleString('en-LK', { minimumFractionDigits: 2 });
          const parsed = parseChequeMetadata(p);

          const normChq = String(parsed.chequeNumber || p.chequeNumber || '').replace(/^#/, '').trim().toUpperCase();
          const normBnk = String(parsed.bankAndTown || p.bankName || '').trim().toUpperCase();
          const matchedGroupChq = normChq
            ? Array.from(groupedChequesMap.values()).find(
                (g) => g.chequeNumber.toUpperCase() === normChq && (!normBnk || g.bankName.toUpperCase().includes(normBnk) || normBnk.includes(g.bankName.toUpperCase()))
              )
            : null;

          const fullChequeAmt = p.fullChequeAmount || parsed.fullChequeAmount || (matchedGroupChq && matchedGroupChq.amount > Number(p.amount || 0) ? matchedGroupChq.amount : undefined);

          let paymentLine = '';
          if (pMethod === 'RETURN_CREDIT') {
            const refText = p.reference ? ` (${p.reference})` : '';
            paymentLine = `  • Return Credit: ${pDateStr}${refText} | Applied to Bill: Rs. ${pAmt}`;
          } else if (pMethod === 'CHEQUE') {
            const chqNumLabel = parsed.chequeNumber ? `Chq #${parsed.chequeNumber}` : 'Cheque';
            const bankLabel = parsed.bankAndTown ? ` (${parsed.bankAndTown})` : '';
            const matLabel = parsed.maturityDate ? ` | Mat: ${parsed.maturityDate}` : '';
            const multiBillNote = fullChequeAmt && fullChequeAmt > Number(p.amount || 0)
              ? ` [Shared Cheque Total: Rs. ${Number(fullChequeAmt).toLocaleString('en-LK', { minimumFractionDigits: 2 })}]`
              : '';
            paymentLine = `  • Payment: ${pDateStr} | CHEQUE: ${chqNumLabel}${bankLabel}${matLabel} | Applied to Bill: Rs. ${pAmt}${multiBillNote}`;
          } else {
            const refStr = p.reference || parsed.residualNotes ? ` (${p.reference || parsed.residualNotes})` : '';
            paymentLine = `  • Payment: ${pDateStr} | ${pMethod}${refStr} | Applied to Bill: Rs. ${pAmt}`;
          }

          invoiceRows.push([
            {
              content: paymentLine,
              colSpan: 7,
              styles: {
                fontSize: 6.8,
                textColor: pMethod === 'RETURN_CREDIT' ? [107, 33, 168] : [55, 65, 81],
                fontStyle: 'italic',
                cellPadding: { top: 1.5, bottom: 2, left: 24, right: 6 },
                fillColor: [248, 250, 252],
                lineWidth: { bottom: 0.3, top: 0, left: 0, right: 0 },
                lineColor: [226, 232, 240],
              },
            },
          ]);
        });
      } else if (bPaid > 0) {
        // Fallback: If payments array is not directly on the invoice, check if consolidatedCheques lists this invoice
        const matchingChq = consolidatedCheques.find((c) => c.invoiceNumbers && c.invoiceNumbers.includes(invNo));
        if (matchingChq) {
          const pAmt = bPaid.toLocaleString('en-LK', { minimumFractionDigits: 2 });
          const multiBillNote = matchingChq.amount > bPaid
            ? ` [Shared Cheque Total: Rs. ${matchingChq.amount.toLocaleString('en-LK', { minimumFractionDigits: 2 })}]`
            : '';
          const chqNumLabel = matchingChq.chequeNumber ? `Chq #${matchingChq.chequeNumber}` : 'Cheque';
          const bankLabel = matchingChq.bankName ? ` (${matchingChq.bankName})` : '';
          const matLabel = matchingChq.chequeDate ? ` | Mat: ${matchingChq.chequeDate}` : '';
          const paymentLine = `  • Payment: ${dStr} | CHEQUE: ${chqNumLabel}${bankLabel}${matLabel} | Applied to Bill: Rs. ${pAmt}${multiBillNote}`;

          invoiceRows.push([
            {
              content: paymentLine,
              colSpan: 7,
              styles: {
                fontSize: 6.8,
                textColor: [55, 65, 81],
                fontStyle: 'italic',
                cellPadding: { top: 1.5, bottom: 2, left: 24, right: 6 },
                fillColor: [248, 250, 252],
                lineWidth: { bottom: 0.3, top: 0, left: 0, right: 0 },
                lineColor: [226, 232, 240],
              },
            },
          ]);
        }
      }
    });

    autoTable(doc, {
      startY: curY,
      margin: { left: startX, right: pageWidth - rightMargin },
      head: [['#', 'INVOICE NO', 'DATE', 'BILL TYPE', 'BILL TOTAL', 'PAID', 'DUE AMOUNT']],
      body: invoiceRows.length > 0 ? invoiceRows : [['-', 'No recorded invoices', '-', '-', '-', '-', '-']],
      theme: 'plain',
      styles: {
        overflow: 'linebreak',
        cellPadding: 2,
        fontSize: 7.5,
        valign: 'middle',
      },
      headStyles: {
        fillColor: [248, 250, 252],
        textColor: [0, 0, 0],
        fontSize: 7.5,
        fontStyle: 'bold',
        lineColor: [0, 0, 0],
        lineWidth: { top: 0.8, bottom: 0.8, left: 0, right: 0 },
        cellPadding: { top: 3.5, bottom: 3.5, left: 3, right: 3 },
      },
      bodyStyles: {
        textColor: [30, 41, 59],
        fontSize: 7.5,
        lineColor: [226, 232, 240],
        lineWidth: { bottom: 0.4, top: 0, left: 0, right: 0 },
        cellPadding: { top: 3, bottom: 3, left: 3, right: 3 },
      },
      columnStyles: {
        0: { cellWidth: 20, halign: 'center' },
        1: { cellWidth: 85, fontStyle: 'bold' },
        2: { cellWidth: 75 },
        3: { cellWidth: 70 },
        4: { cellWidth: 85, halign: 'right' },
        5: { cellWidth: 85, halign: 'right' },
        6: { cellWidth: 90.28, halign: 'right', fontStyle: 'bold' },
      },
    });

    curY = (doc as any).lastAutoTable?.finalY || curY + 60;

    // Distinct Old vs. New Balance Reconciliation Section
    curY += 8;
    const balBoxW = 280;
    const balBoxH = 68;
    const balBoxX = rightMargin - balBoxW;

    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(0.8);
    doc.rect(balBoxX, curY, balBoxW, balBoxH);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(0, 0, 0);
    doc.text('BALANCE RECONCILIATION SUMMARY', balBoxX + balBoxW / 2, curY + 10, { align: 'center' });

    doc.line(balBoxX + 8, curY + 15, rightMargin - 8, curY + 15);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(50, 50, 50);
    doc.text('Current Bill Total (Active Dues):', balBoxX + 10, curY + 26);
    doc.setFont('helvetica', 'bold');
    doc.text(`Rs. ${currentBillsDue.toLocaleString('en-LK', { minimumFractionDigits: 2 })}`, rightMargin - 10, curY + 26, { align: 'right' });

    doc.setFont('helvetica', 'normal');
    doc.text('Previous Old Balance (Carried Forward):', balBoxX + 10, curY + 38);
    doc.setFont('helvetica', 'bold');
    doc.text(`Rs. ${previousOldBalance.toLocaleString('en-LK', { minimumFractionDigits: 2 })}`, rightMargin - 10, curY + 38, { align: 'right' });

    doc.line(balBoxX + 8, curY + 44, rightMargin - 8, curY + 44);

    doc.setFontSize(8);
    doc.text('Total Net Outstanding:', balBoxX + 10, curY + 56);
    doc.setFontSize(8.5);
    if (totalNetOutstanding > 0) {
      doc.setTextColor(185, 28, 28);
    } else {
      doc.setTextColor(21, 128, 61);
    }
    doc.text(`Rs. ${totalNetOutstanding.toLocaleString('en-LK', { minimumFractionDigits: 2 })}`, rightMargin - 10, curY + 56, { align: 'right' });

    // Dynamic "PAID IN FULL" Stamp
    if (totalNetOutstanding <= 0) {
      doc.saveGraphicsState();
      const stampX = startX + 35;
      const stampY = curY + 14;
      const stampW = 135;
      const stampH = 32;

      doc.setDrawColor(0, 0, 0);
      doc.setLineWidth(2);
      doc.rect(stampX, stampY, stampW, stampH);
      doc.setLineWidth(0.6);
      doc.rect(stampX + 2, stampY + 2, stampW - 4, stampH - 4);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(13);
      doc.setTextColor(0, 0, 0);
      doc.text('PAID IN FULL', stampX + stampW / 2, stampY + 20, { align: 'center' });
      doc.restoreGraphicsState();
    }

    curY += balBoxH + 10;

    // Grouped Pending Cheques Table (When Present)
    if (consolidatedCheques.length > 0) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(0, 0, 0);
      doc.text('PENDING / UNCLEARED CHEQUES IN HAND', startX, curY);
      curY += 5;

      const chqRows = consolidatedCheques.map((c, i) => {
        const invsJoined = c.invoiceNumbers && c.invoiceNumbers.length > 0
          ? c.invoiceNumbers.join(', ')
          : (c.invoiceNumber || '');
        const invsSuffix = invsJoined ? ` (${invsJoined})` : '';
        const bankPart = c.bankName && c.bankName !== '-' ? ` | Bank: ${c.bankName}` : '';
        const descriptionCell = `Cheque #${c.chequeNumber}${bankPart}${invsSuffix}`;

        return [
          String(i + 1),
          descriptionCell,
          c.bankName || '-',
          c.chequeDate || '-',
          `Rs. ${c.amount.toLocaleString('en-LK', { minimumFractionDigits: 2 })}`,
        ];
      });

      autoTable(doc, {
        startY: curY,
        margin: { left: startX, right: pageWidth - rightMargin },
        head: [['#', 'CHEQUE DETAILS & INVOICES', 'BANK', 'REALIZATION DATE', 'AMOUNT']],
        body: chqRows,
        theme: 'plain',
        styles: {
          overflow: 'linebreak',
          cellPadding: 2,
          fontSize: 7.5,
          valign: 'top',
        },
        headStyles: {
          fillColor: [248, 250, 252],
          textColor: [0, 0, 0],
          fontSize: 7.5,
          fontStyle: 'bold',
          lineColor: [0, 0, 0],
          lineWidth: { top: 0.8, bottom: 0.8, left: 0, right: 0 },
          cellPadding: { top: 3, bottom: 3, left: 3, right: 3 },
        },
        bodyStyles: {
          textColor: [30, 41, 59],
          fontSize: 7.5,
          lineColor: [226, 232, 240],
          lineWidth: { bottom: 0.4, top: 0, left: 0, right: 0 },
          cellPadding: { top: 2.5, bottom: 2.5, left: 3, right: 3 },
          overflow: 'linebreak',
        },
        columnStyles: {
          0: { cellWidth: 20, halign: 'center' },
          1: { cellWidth: 180, fontStyle: 'bold', overflow: 'linebreak' },
          2: { cellWidth: 105, overflow: 'linebreak' },
          3: { cellWidth: 105, overflow: 'linebreak' },
          4: { cellWidth: 100.28, halign: 'right', fontStyle: 'bold' },
        },
      });

      curY = (doc as any).lastAutoTable?.finalY || curY + 40;
    }

    // Pinned Signatures at Bottom of Page
    const sigY = 745;
    const sigBoxW = 180;
    const custX = startX + 15;
    const repX = rightMargin - sigBoxW - 15;

    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(0.8);
    doc.setLineDashPattern([2, 2], 0);

    // Customer Signature Dotted Line
    doc.line(custX, sigY, custX + sigBoxW, sigY);
    // Authorized Rep Signature Dotted Line
    doc.line(repX, sigY, repX + sigBoxW, sigY);

    doc.setLineDashPattern([], 0);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(0, 0, 0);
    doc.text('Customer Signature', custX + sigBoxW / 2, sigY + 9, { align: 'center' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.5);
    doc.setTextColor(100, 100, 100);
    doc.text('Goods & statement received in good order', custX + sigBoxW / 2, sigY + 18, { align: 'center' });

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(0, 0, 0);
    doc.text('Authorized Rep Signature', repX + sigBoxW / 2, sigY + 9, { align: 'center' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.5);
    doc.setTextColor(100, 100, 100);
    doc.text('Reliance Sales / Credit Representative', repX + sigBoxW / 2, sigY + 18, { align: 'center' });

    // Footer Legal Text
    doc.setLineWidth(0.6);
    doc.line(startX, 780, rightMargin, 780);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.setTextColor(0, 0, 0);
    doc.text('RELIANCE CLOTHING - CREDIT MANAGEMENT DIVISION', startX + contentWidth / 2, 788, { align: 'center' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.5);
    doc.setTextColor(100, 100, 100);
    doc.text('Please verify all listed invoice dues. For settlement receipts, contact our finance hotline: 041-2268739.', startX + contentWidth / 2, 797, { align: 'center' });

  if (options.autoPrint) {
    doc.autoPrint({ variant: 'non-conform' });
  }

  if (options.filename) {
    doc.save(options.filename);
  }

  return doc;
}

// ══════════════════════════════════════════════════════════════════════════════
// 11. MATERIAL AUDIT & USAGE REPORT (A4 PDF & EXCEL)
// ══════════════════════════════════════════════════════════════════════════════

export interface MaterialAuditMaterialInfo {
  id: number;
  name: string;
  code?: string | null;
  unit: string;
  currentStock: number;
}

export interface MaterialAuditMovementRow {
  id: number;
  movementType: 'STOCK_IN' | 'PRODUCTION_USE' | 'SCRAP_RETURN' | 'DAMAGE_WASTE' | 'AUDIT_ADJUST';
  quantity: number;
  previousStock: number;
  newStock: number;
  reference: string | null;
  referenceCode?: string;
  itemDescription?: string;
  piecesCut?: number | null;
  eventDate?: string;
  createdAt: string;
  unit?: string;
}

export interface MaterialAuditSummary {
  totalIn: number;
  totalPurchasedIn?: number;
  openingAdjustIn?: number;
  cutRollbackAdjustIn?: number;
  totalAdjustmentsIn?: number;
  totalAdjustmentsOut?: number;
  grossOut?: number;
  returnedFromCutting?: number;
  totalOut: number;
  totalScrapReturned: number;
  totalPiecesCut: number;
  netChange: number;
  actualBalance?: number;
  availableStock?: number;
  deficitQty?: number;
  currentStock: number;
  unit: string;
}

export interface MaterialAuditDateRange {
  startDate?: string;
  endDate?: string;
  filterType?: string;
}

/**
 * Formats movement type enums into clean human-readable labels for PDF and Excel exports.
 */
function formatMovementTypeLabel(type: MaterialAuditMovementRow['movementType']): string {
  switch (type) {
    case 'STOCK_IN':
      return 'Stock In (PO)';
    case 'PRODUCTION_USE':
      return 'Production Use';
    case 'SCRAP_RETURN':
      return 'Scrap Return';
    case 'DAMAGE_WASTE':
      return 'Damage / Waste';
    case 'AUDIT_ADJUST':
      return 'Audit Adjust';
    default:
      return type;
  }
}

/**
 * Builds the standardized filename stem for Material Audit PDF and Excel exports.
 */
function buildMaterialAuditFilenameStem(
  material: MaterialAuditMaterialInfo,
  dateRange?: MaterialAuditDateRange
): string {
  const code = (material.code || `RM-${material.id}`).replace(/[^a-zA-Z0-9_-]/g, '');
  const start = dateRange?.startDate || 'all';
  const end = dateRange?.endDate || formatLocalYMD(new Date());
  return `reliance-material-audit-${code}-${start}-to-${end}`;
}

/**
 * Generates and downloads a corporate monochrome A4 Portrait Material Audit & Usage Report PDF.
 * Includes Page-1-only letterhead, 4-card KPI strip, enriched movement table with Garment/Supplier
 * and Pieces Cut, lastPage TOTAL footer, and single-draw page numbers.
 */
export async function generateMaterialAuditPdf(
  material: MaterialAuditMaterialInfo,
  movements: MaterialAuditMovementRow[],
  summary: MaterialAuditSummary,
  dateRange: MaterialAuditDateRange = {},
  user?: string
): Promise<jsPDF> {
  const logoData = await loadLogoAsDataUrl();

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'pt',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const startX = 42.5;
  const rightMargin = 552.78;
  const contentWidth = rightMargin - startX;
  const unit = summary.unit || material.unit || 'YARDS';

  const dateRangeLabel =
    dateRange.startDate && dateRange.endDate
      ? `${dateRange.startDate} to ${dateRange.endDate}`
      : dateRange.startDate
        ? `From ${dateRange.startDate}`
        : dateRange.endDate
          ? `Up to ${dateRange.endDate}`
          : 'All Dates';

  const generatedTimestamp = formatReportTimestamp();
  const generatedBy = user || 'System Administrator';

  let curY = drawStandardReportHeader(doc, {
    logoData,
    reportTitle: 'MATERIAL AUDIT & USAGE REPORT',
    dateRangeLabel,
    generatedTimestamp,
    generatedBy,
    metaRows: [
      { label: 'MATERIAL:', value: `${material.name} (${material.code || `RM-${material.id}`})`, isBold: true },
      { label: 'UNIT:', value: unit },
    ],
    headerTop: 32,
    startX,
    rightMargin,
  });

  // 4-Card Summary Strip
  const fmtQty = (val: number) =>
    (Math.round(((Number(val) || 0) + Number.EPSILON) * 100) / 100).toLocaleString('en-LK', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });

  const actualBalance = summary.actualBalance ?? summary.currentStock ?? 0;
  const deficitQty = summary.deficitQty ?? (actualBalance < 0 ? Math.abs(actualBalance) : 0);
  const purchasedIn = Number(summary.totalIn || 0);
  const openingAdjIn = Number(summary.openingAdjustIn || 0);
  const returnedFromCutting = Number(summary.returnedFromCutting || 0);
  const grossOut = Number(summary.grossOut ?? summary.totalOut);

  const kpiCards: Array<{ label: string; value: string; sub?: string }> = [
    {
      label: '1. PURCHASED (+IN)',
      value: `+${fmtQty(purchasedIn)} ${unit}`,
      sub: openingAdjIn > 0 ? `Opening/Adj: +${fmtQty(openingAdjIn)} ${unit}` : undefined,
    },
    {
      label: '2. CUTTING USED (-OUT)',
      value: `-${fmtQty(summary.totalOut)} ${unit}`,
      sub:
        returnedFromCutting > 0
          ? `Gross: ${fmtQty(grossOut)} • Ret: -${fmtQty(returnedFromCutting)}`
          : undefined,
    },
    { label: '3. TOTAL PIECES CUT', value: `${Number(summary.totalPiecesCut || 0).toLocaleString()} Pcs` },
    deficitQty > 0
      ? {
          label: '4. STOCK DEFICIT',
          value: `-${fmtQty(deficitQty)} ${unit}`,
          sub: `Available: 0.00 ${unit}`,
        }
      : { label: '4. AVAILABLE STOCK', value: `${fmtQty(actualBalance)} ${unit}` },
  ];

  const cardGap = 8;
  const cardWidth = (contentWidth - (kpiCards.length - 1) * cardGap) / kpiCards.length;
  const cardHeight = 40;

  kpiCards.forEach((card, idx) => {
    const cardX = startX + idx * (cardWidth + cardGap);
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(0.8);
    doc.rect(cardX, curY, cardWidth, cardHeight, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    doc.setTextColor(70, 70, 70);
    doc.text(card.label, cardX + 6, curY + 11);

    doc.setFontSize(9);
    doc.setTextColor(0, 0, 0);
    doc.text(card.value, cardX + 6, curY + 24);

    if (card.sub) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.2);
      doc.setTextColor(95, 95, 95);
      doc.text(card.sub, cardX + 6, curY + 34);
    }
  });

  curY += cardHeight + 12;

  const tableRows = movements.map((m, idx) => {
    const isDeduction = m.movementType === 'PRODUCTION_USE' || m.movementType === 'DAMAGE_WASTE';
    const dateStr = formatColomboDateTime(m.eventDate || m.createdAt);

    const desc = (m.itemDescription || m.reference || '-').trim();
    const rawRef = (m.referenceCode || '').trim();
    const shouldAppendRef =
      rawRef.length > 0 &&
      rawRef !== '-' &&
      !desc.toUpperCase().includes(rawRef.toUpperCase());
    const refCode = shouldAppendRef ? ` [${rawRef}]` : '';
    const qtyStr = `${isDeduction ? '-' : '+'}${fmtQty(m.quantity)} ${m.unit || unit}`;
    const pcsStr =
      m.movementType === 'PRODUCTION_USE' && m.piecesCut && m.piecesCut > 0
        ? `${m.piecesCut.toLocaleString()} Pcs`
        : '—';
    const stockStr = `${fmtQty(m.previousStock)} -> ${fmtQty(m.newStock)}`;

    return [
      String(idx + 1),
      dateStr,
      formatMovementTypeLabel(m.movementType),
      `${desc}${refCode}`,
      qtyStr,
      pcsStr,
      stockStr,
    ];
  });

  autoTable(doc, {
    startY: curY,
    margin: { left: startX, right: pageWidth - rightMargin, top: 36, bottom: 45 },
    theme: 'plain',
    head: [['#', 'DATE', 'TYPE', 'GARMENT / SUPPLIER & REF', 'QTY (UNIT)', 'PIECES CUT', 'STOCK (PREV -> NEW)']],
    body: tableRows,
    foot: [
      [
        { content: `TOTAL (${movements.length} Logs)`, colSpan: 4, styles: { halign: 'right', fontStyle: 'bold' } },
        {
          content:
            openingAdjIn > 0
              ? `+${fmtQty(purchasedIn)} / -${fmtQty(summary.totalOut)} ${unit}\nOpen/Adj: +${fmtQty(openingAdjIn)} ${unit}`
              : `+${fmtQty(purchasedIn)} / -${fmtQty(summary.totalOut)} ${unit}`,
          styles: { halign: 'right', fontStyle: 'bold' },
        },
        {
          content: `${Number(summary.totalPiecesCut || 0).toLocaleString()} Pcs`,
          styles: { halign: 'right', fontStyle: 'bold' },
        },
        {
          content:
            deficitQty > 0
              ? `Deficit: -${fmtQty(deficitQty)} ${unit}`
              : `${fmtQty(actualBalance)} ${unit}`,
          styles: { halign: 'right', fontStyle: 'bold' },
        },
      ],
    ],
    headStyles: {
      fillColor: [248, 250, 252],
      textColor: [0, 0, 0],
      fontSize: 6.5,
      fontStyle: 'bold',
      lineColor: [0, 0, 0],
      lineWidth: { top: 0.8, bottom: 0.8, left: 0, right: 0 },
      cellPadding: { top: 4, bottom: 4, left: 3, right: 3 },
    },
    bodyStyles: {
      fillColor: [255, 255, 255],
      textColor: [0, 0, 0],
      fontSize: 6.5,
      lineColor: [226, 232, 240],
      lineWidth: { bottom: 0.4, top: 0, left: 0, right: 0 },
      cellPadding: { top: 3.5, bottom: 3.5, left: 3, right: 3 },
      overflow: 'linebreak',
    },
    footStyles: {
      fillColor: [248, 250, 252],
      textColor: [0, 0, 0],
      fontSize: 7,
      fontStyle: 'bold',
      lineColor: [0, 0, 0],
      lineWidth: { top: 0.8, bottom: 0.8, left: 0, right: 0 },
      cellPadding: { top: 4.5, bottom: 4.5, left: 3, right: 3 },
    },
    columnStyles: {
      0: { cellWidth: 22, halign: 'center' },
      1: { cellWidth: 68, halign: 'left' },
      2: { cellWidth: 68, halign: 'center' },
      3: { cellWidth: 152.28, halign: 'left' },
      4: { cellWidth: 72, halign: 'right', fontStyle: 'bold' },
      5: { cellWidth: 50, halign: 'right' },
      6: { cellWidth: 78, halign: 'right' },
    },
    pageBreak: 'auto',
    showHead: 'everyPage',
    showFoot: 'lastPage',
  });

  drawStandardReportFooter(doc, 'Material Audit & Usage Report', startX, rightMargin);

  const filename = `${buildMaterialAuditFilenameStem(material, dateRange)}.pdf`;
  doc.save(filename);

  return doc;
}

/**
 * Exports the filtered Material Audit & Usage Log as a native `.xlsx` workbook
 * with auto-fit column widths, string-locked dates/codes, and formatted quantities.
 */
export function exportMaterialAuditExcel(
  material: MaterialAuditMaterialInfo,
  movements: MaterialAuditMovementRow[],
  dateRange: MaterialAuditDateRange = {},
  summary?: MaterialAuditSummary
): void {
  const unit = material.unit || 'YARDS';

  const headers = [
    '#',
    'Date',
    'Type',
    'Reference Code',
    'Garment / Supplier',
    'Quantity',
    'Unit',
    'Pieces Cut',
    'Previous Stock',
    'New Stock',
    'Raw Reference Notes',
  ];

  const rows = movements.map((m, idx) => {
    const isDeduction = m.movementType === 'PRODUCTION_USE' || m.movementType === 'DAMAGE_WASTE';
    const dateStr = formatColomboDateTime(m.eventDate || m.createdAt);
    const signedQty = isDeduction ? -Math.abs(Number(m.quantity || 0)) : Math.abs(Number(m.quantity || 0));

    return [
      idx + 1,
      String(dateStr),
      formatMovementTypeLabel(m.movementType),
      String(m.referenceCode || '-'),
      String(m.itemDescription || m.reference || '-'),
      signedQty,
      String(m.unit || unit),
      m.movementType === 'PRODUCTION_USE' && m.piecesCut ? Number(m.piecesCut) : '',
      Number(m.previousStock ?? 0),
      Number(m.newStock ?? 0),
      String(m.reference || ''),
    ];
  });

  const summaryRows: (string | number)[][] = [];
  if (summary) {
    const openingQty = Number(summary.openingAdjustIn || 0);
    const returnedQty = Number(summary.returnedFromCutting || 0);
    const grossQty = Number(summary.grossOut ?? summary.totalOut);
    summaryRows.push([]);
    summaryRows.push([
      '',
      '',
      'SUMMARY',
      'Purchased (+In)',
      '',
      Number(summary.totalIn || 0),
      unit,
      '',
      '',
      '',
      '',
    ]);
    if (openingQty > 0) {
      summaryRows.push([
        '',
        '',
        'SUMMARY',
        'Opening / Adjustment (+)',
        '',
        openingQty,
        unit,
        '',
        '',
        '',
        '',
      ]);
    }
    summaryRows.push([
      '',
      '',
      'SUMMARY',
      returnedQty > 0
        ? `Used in Cutting (-Out) [Gross: ${grossQty.toFixed(2)}, Returned: -${returnedQty.toFixed(2)}]`
        : 'Used in Cutting (-Out)',
      '',
      -Math.abs(Number(summary.totalOut || 0)),
      unit,
      Number(summary.totalPiecesCut || 0),
      '',
      '',
      '',
    ]);
  }

  exportToXlsx({
    filename: `${buildMaterialAuditFilenameStem(material, dateRange)}.xlsx`,
    sheetName: 'Material Audit',
    headers,
    rows,
    summaryRows,
    textColumns: [1, 2, 3, 4, 6, 10],
    currencyColumns: [5, 8, 9],
    integerColumns: [0, 7],
    minColWidths: [6, 22, 22, 18, 28, 14, 10, 12, 16, 16, 26],
  });
}

// ══════════════════════════════════════════════════════════════════════════════
// 12. DAILY SEWN OUTPUT REPORT (FACTORY SEWING REGISTER — A4 PDF & EXCEL)
// ══════════════════════════════════════════════════════════════════════════════

export interface DailySewnLogRow {
  id: number;
  productionOrderId: number;
  cuttingNo: string;
  garmentName: string;
  productName?: string;
  sku?: string;
  operatorName: string;
  sewnQty: number;
  quantity?: number;
  sewnDate: string;
  sewnDateTime: string;
  timestamp: string;
  dayTotalQty: number;
  cumulativeTotalQty: number;
}

export interface DailySewnLogSummary {
  totalSewnQty: number;
  totalEntries: number;
  activeDaysCount: number;
  uniqueStylesCount: number;
  uniqueBatchesCount: number;
  startDate?: string;
  endDate?: string;
}

export interface DailySewnPdfFilters {
  startDate?: string;
  endDate?: string;
  styleLabel?: string;
}

/**
 * Generates and downloads a factory-register-accurate Daily Sewn Output Report (A4 Portrait PDF).
 * Sorts entries chronologically (Date ASC) so Day Total and Cumulative Total increment naturally
 * top-to-bottom like the physical sewing register book.
 */
export async function generateDailySewnOutputPdf(
  rows: DailySewnLogRow[],
  summary: DailySewnLogSummary,
  filters: DailySewnPdfFilters = {},
  user?: string
): Promise<jsPDF> {
  const logoData = await loadLogoAsDataUrl();

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'pt',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const startX = 42.5;
  const rightMargin = 552.78;
  const contentWidth = rightMargin - startX;

  const startYmd = filters.startDate || summary.startDate || 'all';
  const endYmd = filters.endDate || summary.endDate || formatLocalYMD(new Date());
  const dateRangeLabel =
    filters.startDate && filters.endDate
      ? `${filters.startDate} to ${filters.endDate}`
      : filters.startDate
        ? `From ${filters.startDate}`
        : `${startYmd} to ${endYmd}`;

  let curY = drawStandardReportHeader(doc, {
    logoData,
    reportTitle: 'DAILY SEWN OUTPUT REPORT',
    dateRangeLabel,
    generatedTimestamp: formatReportTimestamp(),
    generatedBy: user || 'System Administrator',
    metaRows: [
      { label: 'STYLE / GARMENT:', value: filters.styleLabel || 'All Styles', isBold: true },
    ],
    headerTop: 32,
    startX,
    rightMargin,
  });

  // Sort chronologically ASC for register-style cumulative running total
  const chronological = [...rows].sort((a, b) => {
    const ta = new Date(a.timestamp).getTime();
    const tb = new Date(b.timestamp).getTime();
    if (ta !== tb) return ta - tb;
    return a.id - b.id;
  });

  // Recompute dayTotal & cumulativeTotal cleanly on the passed rows (handles filtered style views)
  const dayTotals = new Map<string, number>();
  for (const r of chronological) {
    const q = Number(r.sewnQty ?? r.quantity ?? 0);
    dayTotals.set(r.sewnDate, (dayTotals.get(r.sewnDate) || 0) + q);
  }
  const dayCumulative = new Map<string, number>();
  let runningCum = 0;
  for (const d of Array.from(dayTotals.keys()).sort()) {
    runningCum += dayTotals.get(d) || 0;
    dayCumulative.set(d, runningCum);
  }

  const totalSewnQty = runningCum || Number(summary.totalSewnQty || 0);
  const totalEntries = chronological.length;
  const activeDaysCount = dayTotals.size || Number(summary.activeDaysCount || 0);
  const uniqueStylesCount =
    new Set(chronological.map((r) => r.garmentName || r.productName).filter(Boolean)).size ||
    Number(summary.uniqueStylesCount || 0);
  const uniqueBatchesCount =
    new Set(chronological.map((r) => r.productionOrderId).filter(Boolean)).size ||
    Number(summary.uniqueBatchesCount || 0);

  const kpiCards = [
    { label: '1. TOTAL SEWN OUTPUT', value: `${totalSewnQty.toLocaleString()} Pcs` },
    { label: '2. SEWN LOG ENTRIES', value: `${totalEntries} Logs` },
    { label: '3. ACTIVE SEWING DAYS', value: `${activeDaysCount} Days` },
    { label: '4. STYLES / BATCHES', value: `${uniqueStylesCount} Styles • ${uniqueBatchesCount} Cuts` },
  ];

  const cardGap = 8;
  const cardWidth = (contentWidth - (kpiCards.length - 1) * cardGap) / kpiCards.length;
  const cardHeight = 36;

  kpiCards.forEach((card, idx) => {
    const cardX = startX + idx * (cardWidth + cardGap);
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(0.8);
    doc.rect(cardX, curY, cardWidth, cardHeight, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    doc.setTextColor(70, 70, 70);
    doc.text(card.label, cardX + 6, curY + 12);

    doc.setFontSize(9);
    doc.setTextColor(0, 0, 0);
    doc.text(card.value, cardX + 6, curY + 26);
  });

  curY += cardHeight + 12;

  const tableRows = chronological.map((r, idx) => {
    const qty = Number(r.sewnQty ?? r.quantity ?? 0);
    const dayTot = dayTotals.get(r.sewnDate) ?? r.dayTotalQty ?? qty;
    const cumTot = dayCumulative.get(r.sewnDate) ?? r.cumulativeTotalQty ?? qty;
    const styleDesc = r.sku ? `${r.garmentName || r.productName} (${r.sku})` : (r.garmentName || r.productName || '-');

    return [
      String(idx + 1),
      r.sewnDateTime || formatColomboDateTime(r.timestamp),
      r.cuttingNo || '-',
      styleDesc,
      r.operatorName || 'Supervisor',
      qty.toLocaleString(),
      dayTot.toLocaleString(),
      cumTot.toLocaleString(),
    ];
  });

  autoTable(doc, {
    startY: curY,
    margin: { left: startX, right: pageWidth - rightMargin, top: 36, bottom: 45 },
    theme: 'plain',
    head: [['#', 'DATE & TIME', 'CUTTING NO', 'GARMENT / STYLE', 'OPERATOR', 'SEWN QTY', 'DAY TOTAL', 'CUMULATIVE']],
    body: tableRows,
    foot: [
      [
        { content: `TOTAL (${totalEntries} Entries)`, colSpan: 5, styles: { halign: 'right', fontStyle: 'bold' } },
        { content: `${totalSewnQty.toLocaleString()} Pcs`, styles: { halign: 'right', fontStyle: 'bold' } },
        { content: `${activeDaysCount} Days`, styles: { halign: 'right', fontStyle: 'bold' } },
        { content: `${totalSewnQty.toLocaleString()} Pcs`, styles: { halign: 'right', fontStyle: 'bold' } },
      ],
    ],
    headStyles: {
      fillColor: [248, 250, 252],
      textColor: [0, 0, 0],
      fontSize: 6.5,
      fontStyle: 'bold',
      lineColor: [0, 0, 0],
      lineWidth: { top: 0.8, bottom: 0.8, left: 0, right: 0 },
      cellPadding: { top: 4, bottom: 4, left: 3, right: 3 },
    },
    bodyStyles: {
      fillColor: [255, 255, 255],
      textColor: [0, 0, 0],
      fontSize: 6.5,
      lineColor: [226, 232, 240],
      lineWidth: { bottom: 0.4, top: 0, left: 0, right: 0 },
      cellPadding: { top: 3.5, bottom: 3.5, left: 3, right: 3 },
      overflow: 'linebreak',
    },
    footStyles: {
      fillColor: [248, 250, 252],
      textColor: [0, 0, 0],
      fontSize: 7,
      fontStyle: 'bold',
      lineColor: [0, 0, 0],
      lineWidth: { top: 0.8, bottom: 0.8, left: 0, right: 0 },
      cellPadding: { top: 4.5, bottom: 4.5, left: 3, right: 3 },
    },
    columnStyles: {
      0: { cellWidth: 22, halign: 'center' },
      1: { cellWidth: 82, halign: 'left' },
      2: { cellWidth: 60, halign: 'left', fontStyle: 'bold' },
      3: { cellWidth: 116.28, halign: 'left' },
      4: { cellWidth: 68, halign: 'left' },
      5: { cellWidth: 52, halign: 'right', fontStyle: 'bold' },
      6: { cellWidth: 54, halign: 'right' },
      7: { cellWidth: 56, halign: 'right', fontStyle: 'bold' },
    },
    pageBreak: 'auto',
    showHead: 'everyPage',
    showFoot: 'lastPage',
  });

  drawStandardReportFooter(doc, 'Daily Sewn Output Report', startX, rightMargin);

  doc.save(`reliance-daily-sewn-report-${startYmd}-to-${endYmd}.pdf`);
  return doc;
}

// ══════════════════════════════════════════════════════════════════════════════
// 8. CUSTOMER DIRECTORY & DUE BALANCES CORPORATE A4 PDF
// ══════════════════════════════════════════════════════════════════════════════

export interface CustomerDirectoryRow {
  id: number;
  name: string;
  type: 'WHOLESALE' | 'RETAIL' | string;
  phone?: string | null;
  address?: string | null;
  city?: string | null;
  fullAddress?: string | null;
  nic?: string | null;
  repName?: string | null;
  creditLimit?: number;
  totalInvoices?: number;
  unpaidInvoicesCount?: number;
  totalBilled?: number;
  outstandingBalance: number;
}

export interface CustomersDirectoryPdfOptions {
  filterLabel?: string;
  generatedBy?: string;
  filename?: string;
}

/**
 * Generates the official Reliance Corporate A4 PDF for the Customers & Due Balances report.
 * Includes Page-1-only corporate letterhead, 4-card executive KPI strip, full unpaginated
 * customer directory table with wrapped addresses, TOTAL footer row, and Colombo-local filename.
 */
export async function generateCustomersDirectoryPdf(
  rows: CustomerDirectoryRow[],
  options: CustomersDirectoryPdfOptions = {}
): Promise<jsPDF> {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const startX = 42.5;
  const pageWidth = doc.internal.pageSize.getWidth();
  const rightMargin = pageWidth - startX;
  const contentWidth = rightMargin - startX; // 510.28pt

  const logoData = await loadLogoAsDataUrl();
  const generatedTimestamp = formatReportTimestamp(new Date());
  const filterLabel = options.filterLabel || 'All Active Customers';
  const generatedBy = options.generatedBy || 'System Administrator';

  let curY = drawStandardReportHeader(doc, {
    logoData,
    reportTitle: 'CUSTOMER DIRECTORY & DUE REPORT',
    generatedTimestamp,
    generatedBy,
    startX,
    rightMargin,
    metaRows: [
      { label: 'FILTER', value: filterLabel, isBold: true },
      { label: 'GENERATED', value: generatedTimestamp },
      { label: 'PRINTED BY', value: generatedBy },
    ],
  });

  // Compute authoritative totals from the complete filtered list
  const totalCustomers = rows.length;
  const customersWithDueCount = rows.filter((r) => Number(r.outstandingBalance || 0) > 0).length;
  const settledCustomersCount = totalCustomers - customersWithDueCount;
  const totalOutstandingDue = rows.reduce((sum, r) => sum + Number(r.outstandingBalance || 0), 0);
  const totalBilledVolume = rows.reduce((sum, r) => sum + Number(r.totalBilled || 0), 0);

  // 4-Card Executive Summary Strip
  const kpiCards = [
    {
      label: 'TOTAL CUSTOMERS',
      value: String(totalCustomers),
    },
    {
      label: 'ACCOUNTS WITH DUE',
      value: `${customersWithDueCount} Due (${settledCustomersCount} Settled)`,
    },
    {
      label: 'TOTAL DUE BALANCE',
      value: formatCurrency(totalOutstandingDue),
    },
    {
      label: 'TOTAL BILLED',
      value: formatCurrency(totalBilledVolume),
    },
  ];

  const cardGap = 8;
  const cardWidth = (contentWidth - (kpiCards.length - 1) * cardGap) / kpiCards.length;
  const cardHeight = 36;

  kpiCards.forEach((card, idx) => {
    const cardX = startX + idx * (cardWidth + cardGap);
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(0.8);
    doc.rect(cardX, curY, cardWidth, cardHeight, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    doc.setTextColor(70, 70, 70);
    doc.text(card.label, cardX + 6, curY + 12);

    doc.setFontSize(8.5);
    doc.setTextColor(0, 0, 0);
    doc.text(card.value, cardX + 6, curY + 26, { maxWidth: cardWidth - 12 });
  });

  curY += cardHeight + 12;

  const tableRows = rows.map((r, idx) => {
    const addrText =
      r.fullAddress && r.fullAddress !== '-'
        ? r.fullAddress
        : [r.address, r.city].filter(Boolean).join(', ') || '-';
    const dueBills = Number(r.unpaidInvoicesCount || 0);
    const dueAmt = Number(r.outstandingBalance || 0);

    return [
      String(idx + 1),
      r.name || '-',
      r.phone || '-',
      addrText,
      dueBills > 0 ? String(dueBills) : '0',
      formatAmountNum(dueAmt),
    ];
  });

  autoTable(doc, {
    startY: curY,
    margin: { left: startX, right: pageWidth - rightMargin, top: 36, bottom: 45 },
    theme: 'plain',
    head: [['#', 'CUSTOMER NAME', 'MOBILE NO', 'ADDRESS / CITY', 'DUE BILLS', 'DUE BALANCE (RS.)']],
    body: tableRows,
    foot: [
      [
        {
          content: `TOTAL (${totalCustomers} Customers)`,
          colSpan: 4,
          styles: { halign: 'right', fontStyle: 'bold' },
        },
        {
          content: `${customersWithDueCount} Due`,
          styles: { halign: 'center', fontStyle: 'bold' },
        },
        {
          content: `Rs. ${formatAmountNum(totalOutstandingDue)}`,
          styles: { halign: 'right', fontStyle: 'bold' },
        },
      ],
    ],
    headStyles: {
      fillColor: [248, 250, 252],
      textColor: [0, 0, 0],
      fontSize: 6.5,
      fontStyle: 'bold',
      lineColor: [0, 0, 0],
      lineWidth: { top: 0.8, bottom: 0.8, left: 0, right: 0 },
      cellPadding: { top: 4, bottom: 4, left: 3, right: 3 },
    },
    bodyStyles: {
      fillColor: [255, 255, 255],
      textColor: [0, 0, 0],
      fontSize: 6.8,
      lineColor: [226, 232, 240],
      lineWidth: { bottom: 0.4, top: 0, left: 0, right: 0 },
      cellPadding: { top: 3.5, bottom: 3.5, left: 3, right: 3 },
      overflow: 'linebreak',
    },
    footStyles: {
      fillColor: [248, 250, 252],
      textColor: [0, 0, 0],
      fontSize: 7,
      fontStyle: 'bold',
      lineColor: [0, 0, 0],
      lineWidth: { top: 0.8, bottom: 0.8, left: 0, right: 0 },
      cellPadding: { top: 4.5, bottom: 4.5, left: 3, right: 3 },
    },
    columnStyles: {
      0: { cellWidth: 22, halign: 'center' },
      1: { cellWidth: 138, halign: 'left', fontStyle: 'bold' },
      2: { cellWidth: 72, halign: 'left' },
      3: { cellWidth: 154.28, halign: 'left' },
      4: { cellWidth: 44, halign: 'center' },
      5: { cellWidth: 80, halign: 'right', fontStyle: 'bold' },
    },
    rowPageBreak: 'avoid',
    pageBreak: 'auto',
    showHead: 'everyPage',
    showFoot: 'lastPage',
  });

  drawStandardReportFooter(doc, 'Customer Directory & Due Report', startX, rightMargin);

  const dateTag = formatLocalYMD(new Date());
  const filename = options.filename || `reliance-customers-due-report-${dateTag}.pdf`;
  doc.save(filename);
  return doc;
}

/**
 * Exports Daily Sewn Output Register rows as a native `.xlsx` workbook
 * with auto-fit column widths, string-locked dates/codes/SKUs, and integer piece counts.
 */
export function exportDailySewnExcel(
  rows: DailySewnLogRow[],
  filters: DailySewnPdfFilters = {}
): void {
  const chronological = [...rows].sort((a, b) => {
    const ta = new Date(a.timestamp).getTime();
    const tb = new Date(b.timestamp).getTime();
    if (ta !== tb) return ta - tb;
    return a.id - b.id;
  });

  const dayTotals = new Map<string, number>();
  for (const r of chronological) {
    const q = Number(r.sewnQty ?? r.quantity ?? 0);
    dayTotals.set(r.sewnDate, (dayTotals.get(r.sewnDate) || 0) + q);
  }
  const dayCumulative = new Map<string, number>();
  let runningCum = 0;
  for (const d of Array.from(dayTotals.keys()).sort()) {
    runningCum += dayTotals.get(d) || 0;
    dayCumulative.set(d, runningCum);
  }

  const headers = [
    '#',
    'Date & Time',
    'Sewn Date',
    'Cutting No',
    'Garment / Style',
    'SKU',
    'Operator',
    'Sewn Qty (Pcs)',
    'Day Total (Pcs)',
    'Cumulative Total (Pcs)',
  ];

  const dataRows = chronological.map((r, idx) => {
    const qty = Number(r.sewnQty ?? r.quantity ?? 0);
    return [
      idx + 1,
      String(r.sewnDateTime || formatColomboDateTime(r.timestamp)),
      String(r.sewnDate || ''),
      String(r.cuttingNo || ''),
      String(r.garmentName || r.productName || '-'),
      String(r.sku || '-'),
      String(r.operatorName || 'Supervisor'),
      qty,
      Number(dayTotals.get(r.sewnDate) ?? r.dayTotalQty ?? qty),
      Number(dayCumulative.get(r.sewnDate) ?? r.cumulativeTotalQty ?? qty),
    ];
  });

  const footerRow = [
    '',
    '',
    '',
    'TOTAL',
    `${chronological.length} Entries`,
    '',
    '',
    runningCum,
    `${dayTotals.size} Days`,
    runningCum,
  ];

  const startYmd = filters.startDate || 'all';
  const endYmd = filters.endDate || formatLocalYMD(new Date());

  exportToXlsx({
    filename: `reliance-daily-sewn-report-${startYmd}-to-${endYmd}.xlsx`,
    sheetName: 'Daily Sewn Output',
    headers,
    rows: dataRows,
    footerRow,
    textColumns: [1, 2, 3, 4, 5, 6],
    integerColumns: [0, 7, 8, 9],
    minColWidths: [6, 22, 14, 16, 26, 16, 18, 16, 16, 22],
  });
}

export interface ProductShopDateEntry {
  date: string;
  soldQty: number;
  returnedQty: number;
  netQty: number;
  invoiceNumbers?: string[];
}

export interface ProductShopGroupShopRow {
  customerId?: number | null;
  shopName: string;
  phone?: string;
  town?: string;
  invoiceCount: number;
  invoiceNumbers?: string[];
  sizeBreakdown?: Record<string, number>;
  sizeBreakdownText?: string;
  soldQty: number;
  returnedQty: number;
  netQty: number;
  sharePercent?: number;
  netValue: number;
  saleDates?: string[];
  saleDateText?: string;
  dateEntries?: ProductShopDateEntry[];
  dateBreakdownLines?: string[];
  dateBreakdownText?: string;
  firstPurchaseDate?: string;
  lastPurchaseDate?: string;
}

export interface ProductShopGroup {
  productId: number;
  productName: string;
  styleCode?: string;
  category?: string;
  totalShops: number;
  totalInvoices: number;
  totalSoldQty: number;
  totalReturnedQty: number;
  totalNetQty: number;
  totalNetValue: number;
  shops: ProductShopGroupShopRow[];
}

export interface ProductShopDistributionPdfOptions {
  dateRangeLabel?: string;
  productName?: string;
  sizeFilter?: string;
  generatedBy?: string;
  filename?: string;
}

/**
 * Generates the official corporate monochrome A4 PDF for the Product Shop Distribution report.
 * Renders a Product-First Grouped Distribution Ledger where each product has a shaded
 * monochrome banner followed by its shop-wise breakdown table, % share, Product Subtotal,
 * Grand Total Summary bar, and 3-column executive sign-off footer.
 */
export async function generateProductShopDistributionPdf(
  productGroups: ProductShopGroup[],
  options: ProductShopDistributionPdfOptions = {}
): Promise<jsPDF> {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  // Use printer-safe 10mm (28.35pt) left/right margins so NET VALUE (RS.) never clips on physical A4 prints
  const startX = 28.35;
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const rightMargin = pageWidth - startX;
  const contentWidth = rightMargin - startX; // ~538.58pt (190mm)

  const logoData = await loadLogoAsDataUrl();
  const generatedTimestamp = formatReportTimestamp(new Date());
  const dateLabel = options.dateRangeLabel || 'This Month';
  const productLabel = options.productName || 'All Products';
  const generatedBy = options.generatedBy || 'System Administrator';

  const metaRows: Array<{ label: string; value: string; isBold?: boolean }> = [
    { label: 'PERIOD', value: dateLabel, isBold: true },
    {
      label: 'PRODUCT',
      value: options.sizeFilter && options.sizeFilter !== 'ALL' ? `${productLabel} (Size ${options.sizeFilter})` : productLabel,
      isBold: true,
    },
    { label: 'GENERATED', value: generatedTimestamp },
    { label: 'PRINTED BY', value: generatedBy },
  ];

  let curY = drawStandardReportHeader(doc, {
    logoData,
    reportTitle: 'PRODUCT SHOP DISTRIBUTION REPORT',
    generatedTimestamp,
    generatedBy,
    startX,
    rightMargin,
    metaRows,
  });

  // Compute authoritative grand totals across all filtered product groups
  const totalProducts = productGroups.length;
  const uniqueShopKeys = new Set<string>();
  let totalSoldQty = 0;
  let totalReturnedQty = 0;
  let totalNetQty = 0;
  let totalRevenue = 0;

  for (const g of productGroups) {
    totalSoldQty += Number(g.totalSoldQty || 0);
    totalReturnedQty += Number(g.totalReturnedQty || 0);
    totalNetQty += Number(g.totalNetQty || 0);
    totalRevenue += Number(g.totalNetValue || 0);
    for (const s of g.shops || []) {
      uniqueShopKeys.add(s.customerId ? `C:${s.customerId}` : `W:${String(s.shopName || '').toLowerCase()}`);
    }
  }
  const uniqueShops = uniqueShopKeys.size;

  // 4-Card Monochrome KPI Strip
  const kpiCards = [
    { label: 'PRODUCTS MOVED', value: `${totalProducts} Products` },
    { label: 'SHOPS SUPPLIED', value: `${uniqueShops} Shops` },
    { label: 'NET QTY DISPATCHED', value: `${totalNetQty.toLocaleString('en-LK')} Pcs (Sold: ${totalSoldQty})` },
    { label: 'NET SALES VALUE', value: formatCurrency(totalRevenue) },
  ];

  const cardGap = 8;
  const cardWidth = (contentWidth - (kpiCards.length - 1) * cardGap) / kpiCards.length;
  const cardHeight = 36;

  kpiCards.forEach((card, idx) => {
    const cardX = startX + idx * (cardWidth + cardGap);
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(0.8);
    doc.rect(cardX, curY, cardWidth, cardHeight, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    doc.setTextColor(70, 70, 70);
    doc.text(card.label, cardX + 6, curY + 12);

    doc.setFontSize(8.2);
    doc.setTextColor(0, 0, 0);
    doc.text(card.value, cardX + 6, curY + 26, { maxWidth: cardWidth - 12 });
  });

  curY += cardHeight + 10;

  // Compact legend explaining per-date quantity/return notation
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.5);
  doc.setTextColor(90, 90, 90);
  doc.text('Legend: DATE column shows YYYY-MM-DD (Qty) for dispatches and (-Qty R) for returns.', startX, curY);
  curY += 8;

  // Render each Product Group as its own shaded monochrome header banner + shop table
  productGroups.forEach((group, gIdx) => {
    // Prevent orphaned product header at bottom of page
    if (curY > pageHeight - 130) {
      doc.addPage();
      curY = 36;
    }

    const bannerHeight = 20;
    doc.setFillColor(241, 245, 249);
    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(0.8);
    doc.rect(startX, curY, contentWidth, bannerHeight, 'FD');

    const leftTitle = `${gIdx + 1}. ${group.productName}${group.styleCode ? ` (${group.styleCode})` : ''}`;
    const rightSummary = `${group.totalShops} ${group.totalShops === 1 ? 'Shop' : 'Shops'}  |  Sold: ${group.totalSoldQty}  |  Ret: ${group.totalReturnedQty}  |  Net: ${group.totalNetQty} Pcs  |  ${formatCurrency(group.totalNetValue)}`;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(0, 0, 0);
    doc.text(leftTitle, startX + 6, curY + 13, { maxWidth: 235 });

    doc.setFontSize(6.8);
    doc.text(rightSummary, rightMargin - 6, curY + 13, { align: 'right' });

    curY += bannerHeight;

    // Preserve backend chronological Date ASC order for both shops and per-date entries
    const shopRows = (group.shops || []).map((s, sIdx) => {
      const invList = Array.isArray(s.invoiceNumbers) ? s.invoiceNumbers : [];
      const invDisplay =
        invList.length > 3
          ? `${invList.slice(0, 3).join(', ')} (+${invList.length - 3})`
          : invList.join(', ') || `${s.invoiceCount || 0} Inv`;
      const sizeText = s.sizeBreakdownText && s.sizeBreakdownText.trim() ? s.sizeBreakdownText : '-';
      const shareStr = `${Number(s.sharePercent || 0).toFixed(1)}%`;
      const dateCell =
        Array.isArray(s.dateEntries) && s.dateEntries.length > 0
          ? s.dateEntries
              .map((entry) => {
                if (entry.soldQty > 0 && entry.returnedQty > 0) {
                  return `${entry.date} (+${entry.soldQty}/-${entry.returnedQty} R)`;
                }
                if (entry.returnedQty > 0) {
                  return `${entry.date} (-${entry.returnedQty} R)`;
                }
                return `${entry.date} (${entry.soldQty})`;
              })
              .join('\n')
          : Array.isArray(s.saleDates) && s.saleDates.length > 0
          ? s.saleDates.join('\n')
          : s.lastPurchaseDate || '-';

      return [
        String(sIdx + 1),
        s.shopName || 'Walk-in Customer',
        dateCell,
        s.town || '-',
        invDisplay,
        sizeText,
        String(s.soldQty || 0),
        s.returnedQty > 0 ? String(s.returnedQty) : '-',
        String(s.netQty || 0),
        shareStr,
        formatAmountNum(s.netValue || 0),
      ];
    });

    autoTable(doc, {
      startY: curY,
      margin: { left: startX, right: pageWidth - rightMargin, top: 36, bottom: 45 },
      theme: 'plain',
      head: [['#', 'SHOP / CUSTOMER', 'DATE', 'TOWN', 'INVOICES', 'SIZE BREAKDOWN', 'SOLD', 'RET', 'NET QTY', 'SHARE', 'NET VALUE (RS.)']],
      body: shopRows,
      foot: [
        [
          {
            content: `Product Subtotal (${group.totalShops} ${group.totalShops === 1 ? 'Shop' : 'Shops'})`,
            colSpan: 6,
            styles: { halign: 'right', fontStyle: 'bold' },
          },
          { content: String(group.totalSoldQty), styles: { halign: 'right', fontStyle: 'bold' } },
          { content: group.totalReturnedQty > 0 ? String(group.totalReturnedQty) : '0', styles: { halign: 'right', fontStyle: 'bold' } },
          { content: String(group.totalNetQty), styles: { halign: 'right', fontStyle: 'bold' } },
          { content: '100%', styles: { halign: 'center', fontStyle: 'bold' } },
          { content: formatAmountNum(group.totalNetValue), styles: { halign: 'right', fontStyle: 'bold' } },
        ],
      ],
      headStyles: {
        fillColor: [248, 250, 252],
        textColor: [0, 0, 0],
        fontSize: 6.2,
        fontStyle: 'bold',
        lineColor: [0, 0, 0],
        lineWidth: { top: 0.4, bottom: 0.6, left: 0, right: 0 },
        cellPadding: { top: 3.5, bottom: 3.5, left: 2, right: 2 },
      },
      bodyStyles: {
        fillColor: [255, 255, 255],
        textColor: [0, 0, 0],
        fontSize: 6.8,
        lineColor: [226, 232, 240],
        lineWidth: { bottom: 0.4, top: 0, left: 0, right: 0 },
        cellPadding: { top: 3.5, bottom: 3.5, left: 2, right: 2 },
        overflow: 'linebreak',
      },
      footStyles: {
        fillColor: [248, 250, 252],
        textColor: [0, 0, 0],
        fontSize: 6.8,
        fontStyle: 'bold',
        lineColor: [0, 0, 0],
        lineWidth: { top: 0.6, bottom: 0.8, left: 0, right: 0 },
        cellPadding: { top: 4, bottom: 4, left: 2, right: 2 },
      },
      columnStyles: {
        0: { cellWidth: 18, halign: 'center' },
        1: { cellWidth: 78, halign: 'left', fontStyle: 'bold' },
        2: { cellWidth: 80, halign: 'left' },
        3: { cellWidth: 48, halign: 'left' },
        4: { cellWidth: 52, halign: 'left' },
        5: { cellWidth: contentWidth - 480, halign: 'left' },
        6: { cellWidth: 28, halign: 'right' },
        7: { cellWidth: 25, halign: 'right' },
        8: { cellWidth: 34, halign: 'right', fontStyle: 'bold' },
        9: { cellWidth: 35, halign: 'center' },
        10: { cellWidth: 82, halign: 'right', fontStyle: 'bold' },
      },
      rowPageBreak: 'avoid',
      pageBreak: 'auto',
      showHead: 'everyPage',
      showFoot: 'lastPage',
    });

    curY = ((doc as any).lastAutoTable?.finalY || curY + 40) + 12;
  });

  // Bold Monochrome Grand Total Summary Bar right above sign-off footer
  if (curY > pageHeight - 115) {
    doc.addPage();
    curY = 36;
  }
  const grandBarHeight = 22;
  doc.setFillColor(226, 232, 240);
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(1);
  doc.rect(startX, curY, contentWidth, grandBarHeight, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.4);
  doc.setTextColor(0, 0, 0);
  doc.text(`GRAND TOTAL SUMMARY (${totalProducts} Products • ${uniqueShops} Shops)`, startX + 6, curY + 14);
  doc.text(
    `Sold: ${totalSoldQty.toLocaleString('en-LK')}  |  Ret: ${totalReturnedQty.toLocaleString('en-LK')}  |  Net: ${totalNetQty.toLocaleString('en-LK')} Pcs  |  ${formatCurrency(totalRevenue)}`,
    rightMargin - 6,
    curY + 14,
    { align: 'right' }
  );

  drawStandardReportFooter(doc, 'Product Shop Distribution Report', startX, rightMargin);

  const dateTag = formatLocalYMD(new Date());
  const filename = options.filename || `reliance-product-shop-distribution-${dateTag}.pdf`;
  doc.save(filename);
  return doc;
}

export const ReportPdf = {
  generateCustomerDuesPdf,
  filterAndNormalizeDueInvoices,
  generateChequeLedgerPdf,
  formatChequeLedgerPdfRows,
  generateSalesPdf,
  formatSalesPdfRows,
  generateMaterialProductionPdf,
  generateGarmentProductionPdf,
  generateMaterialAuditPdf,
  exportMaterialAuditExcel,
  generateDailySewnOutputPdf,
  exportDailySewnExcel,
  generateCustomersDirectoryPdf,
  generateProductShopDistributionPdf,
  generateFinancialAuditPdf,
  generateStatementPdf,
  drawStandardReportHeader,
  drawStandardReportFooter,
};

export default ReportPdf;

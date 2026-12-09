export type ExcelCellValue = string | number | boolean | null | undefined;

export interface ExportToXlsxOptions {
  /** Target download filename (automatically normalized to end with .xlsx). */
  filename: string;
  /** Worksheet tab name (truncated to Excel's 31-character limit). */
  sheetName: string;
  /** Column header labels for row 1. */
  headers: string[];
  /** Data rows matching the column order of `headers`. */
  rows: ExcelCellValue[][];
  /** Optional bottom summary/totals row appended after `rows`. */
  footerRow?: ExcelCellValue[];
  /** Optional extra summary rows appended after `rows` (or after `footerRow`). */
  summaryRows?: ExcelCellValue[][];
  /** 0-based column indices forced to text ('s' / '@') to prevent scientific notation or leading-zero loss. */
  textColumns?: number[];
  /** 0-based column indices formatted as currency/2-decimal numbers ('#,##0.00'). */
  currencyColumns?: number[];
  /** 0-based column indices formatted as whole integers ('#,##0'). */
  integerColumns?: number[];
  /** Minimum column widths (`wch`) per column index so headers and values never clip. */
  minColWidths?: number[];
  /** Maximum column width (`wch`) cap (defaults to 54). */
  maxColWidth?: number;
}

/**
 * Generates and downloads a native `.xlsx` workbook via SheetJS (`xlsx`) with:
 * - String-locked text cells (`t: 's'`, `z: '@'`) for dates, codes, invoices, cheques, phones, NICs, and SKUs
 * - Explicit numeric formatting (`#,##0.00` for currency/decimals, `#,##0` for integers)
 * - Auto-fit column widths (`ws['!cols']`) bounded by `minColWidths` and `maxColWidth`
 */
export async function exportToXlsx({
  filename,
  sheetName,
  headers,
  rows,
  footerRow,
  summaryRows,
  textColumns = [],
  currencyColumns = [],
  integerColumns = [],
  minColWidths = [],
  maxColWidth = 54,
}: ExportToXlsxOptions): Promise<void> {
  // Load heavy SheetJS library on-demand only when exporting an Excel workbook
  const XLSX = await import('xlsx');

  const aoa: ExcelCellValue[][] = [headers, ...rows];
  if (footerRow && footerRow.length > 0) {
    aoa.push(footerRow);
  }
  if (summaryRows && summaryRows.length > 0) {
    aoa.push(...summaryRows);
  }

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  const textColSet = new Set(textColumns);
  const currencyColSet = new Set(currencyColumns);
  const integerColSet = new Set(integerColumns);
  const lastRowIdx = aoa.length - 1;

  for (let r = 1; r <= lastRowIdx; r++) {
    for (const c of textColSet) {
      const addr = XLSX.utils.encode_cell({ r, c });
      const cell = ws[addr];
      if (cell) {
        cell.t = 's';
        cell.v = String(cell.v ?? '');
        cell.z = '@';
      }
    }
    for (const c of currencyColSet) {
      const addr = XLSX.utils.encode_cell({ r, c });
      const cell = ws[addr];
      if (cell && typeof cell.v === 'number') {
        cell.t = 'n';
        cell.z = '#,##0.00';
      }
    }
    for (const c of integerColSet) {
      const addr = XLSX.utils.encode_cell({ r, c });
      const cell = ws[addr];
      if (cell && typeof cell.v === 'number') {
        cell.t = 'n';
        cell.z = '#,##0';
      }
    }
  }

  // Compute generous content-aware column widths so headers and values never clip in Excel
  ws['!cols'] = headers.map((header, colIdx) => {
    let maxLen = String(header).length;
    for (let r = 1; r < aoa.length; r++) {
      const rawVal = aoa[r]?.[colIdx];
      let displayLen: number;
      if (currencyColSet.has(colIdx) && typeof rawVal === 'number') {
        displayLen = rawVal.toLocaleString('en-US', {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        }).length;
      } else if (integerColSet.has(colIdx) && typeof rawVal === 'number') {
        displayLen = rawVal.toLocaleString('en-US', {
          maximumFractionDigits: 0,
        }).length;
      } else {
        displayLen = String(rawVal ?? '').length;
      }
      if (displayLen > maxLen) {
        maxLen = displayLen;
      }
    }
    const minW = minColWidths[colIdx] || 14;
    return { wch: Math.min(maxColWidth, Math.max(minW, maxLen + 4)) };
  });

  const wb = XLSX.utils.book_new();
  const safeSheetName = (sheetName || 'Report').replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 31) || 'Report';
  XLSX.utils.book_append_sheet(wb, ws, safeSheetName);

  const safeFilename = filename.toLowerCase().endsWith('.xlsx') ? filename : `${filename}.xlsx`;
  XLSX.writeFile(wb, safeFilename);
}


import { jsPDF } from 'jspdf';
import autoTable, { type CellInput, type Styles } from 'jspdf-autotable';
import type { SystemSettings } from '../types/erp';
import { hexToRgbTuple, resolveThemeAccentScale } from './theme';

export type PdfColumnAlign = 'left' | 'center' | 'right';

export interface PdfColumn<T = Record<string, unknown>> {
  header: string;
  key?: string;
  align?: PdfColumnAlign;
  width?: number;
  minWidth?: number;
  format?: (row: T, index: number) => string | number | null | undefined;
}

export interface PdfMetadataItem {
  label: string;
  value: string;
}

export interface PdfKpiItem {
  label: string;
  value: string;
  sublabel?: string;
  tone?: 'default' | 'accent' | 'positive' | 'warning' | 'danger';
}

export interface PdfSection<T = Record<string, unknown>> {
  title?: string;
  subtitle?: string;
  columns: PdfColumn<T>[];
  rows: T[];
  footerRow?: (string | number)[];
  emptyMessage?: string;
}

export interface PdfTableExportOptions<T = Record<string, unknown>> {
  title: string;
  subtitle?: string;
  moduleLabel?: string;
  filename: string;
  orientation?: 'auto' | 'portrait' | 'landscape';
  metadata?: PdfMetadataItem[];
  kpis?: PdfKpiItem[];
  columns?: PdfColumn<T>[];
  rows?: T[];
  footerRow?: (string | number)[];
  sections?: PdfSection<any>[];
  notes?: string;
  returnBytes?: boolean;
}

export interface PdfDocumentPartyBlock {
  heading: string;
  lines: string[];
}

export interface PdfDocumentTotalLine {
  label: string;
  value: string;
  emphasis?: boolean;
}

export interface PdfDocumentExportOptions<T = Record<string, unknown>> {
  title: string;
  documentRef: string;
  status?: string;
  moduleLabel?: string;
  subtitle?: string;
  filename: string;
  leftBlock: PdfDocumentPartyBlock;
  rightBlock: PdfDocumentPartyBlock;
  columns: PdfColumn<T>[];
  rows: T[];
  totals: PdfDocumentTotalLine[];
  notes?: string;
  returnBytes?: boolean;
}

let activeCompanyContext: Partial<SystemSettings> = {
  app_name: 'KSCAT-ERP',
  company_name: 'KS Cross Asia Technologies Inc.',
  company_email: '',
  company_phone: '',
  company_address: '',
  tax_id: '',
  default_currency: 'USD',
};

export function setPdfCompanyContext(settings?: SystemSettings | null): void {
  if (!settings) return;
  activeCompanyContext = {
    ...activeCompanyContext,
    ...settings,
  };
}

export function getPdfCompanyContext(): Partial<SystemSettings> {
  return activeCompanyContext;
}

function getPdfAccentRgb(): [number, number, number] {
  const { scale } = resolveThemeAccentScale(
    activeCompanyContext.theme_preset,
    activeCompanyContext.theme_accent
  );
  return hexToRgbTuple(scale[700]);
}

function getPdfAccentSoftRgb(): [number, number, number] {
  const { scale } = resolveThemeAccentScale(
    activeCompanyContext.theme_preset,
    activeCompanyContext.theme_accent
  );
  return hexToRgbTuple(scale[50]);
}

export function normalizePdfText(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  return String(raw)
    .replace(/\u2014/g, '-')
    .replace(/\u2013/g, '-')
    .replace(/\u2192/g, '->')
    .replace(/\u2190/g, '<-')
    .replace(/\u2022/g, '*')
    .replace(/\u20AC/g, 'EUR ')
    .replace(/\u20B1/g, 'PHP ')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u00A0/g, ' ')
    .replace(/[^\x09\x0A\x0D\x20-\xFF]/g, '');
}

export function sanitizePdfFilename(filename: string): string {
  const trimmed = String(filename || 'report')
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, '-');
  const base = trimmed.toLowerCase().endsWith('.pdf') ? trimmed : `${trimmed}.pdf`;
  return base || 'report.pdf';
}

function formatGeneratedTimestamp(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${d} ${hh}:${mm}`;
}

function resolveOrientation(
  requested: 'auto' | 'portrait' | 'landscape' | undefined,
  sections: PdfSection<any>[]
): 'portrait' | 'landscape' {
  if (requested === 'portrait' || requested === 'landscape') return requested;
  const maxCols = sections.reduce((max, s) => Math.max(max, s.columns.length), 0);
  return maxCols >= 7 ? 'landscape' : 'portrait';
}

function drawLetterhead(
  doc: jsPDF,
  opts: { title: string; subtitle?: string; moduleLabel?: string; rightBadge?: string }
): number {
  const pageWidth = doc.internal.pageSize.getWidth();
  const marginX = 14;
  const company = activeCompanyContext;
  const companyName = normalizePdfText(company.company_name || 'KS Cross Asia Technologies Inc.');
  const appName = normalizePdfText(company.app_name || 'KSCAT-ERP');
  const moduleLine = normalizePdfText(opts.moduleLabel ? `${appName} · ${opts.moduleLabel}` : appName);

  // Left corporate block
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(24, 24, 27);
  doc.text(companyName, marginX, 14);

  const accentRgb = getPdfAccentRgb();
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(accentRgb[0], accentRgb[1], accentRgb[2]);
  doc.text(moduleLine, marginX, 18.8);

  const contactBits = [
    company.company_address ? normalizePdfText(company.company_address) : '',
    company.company_email ? normalizePdfText(company.company_email) : '',
    company.company_phone ? normalizePdfText(company.company_phone) : '',
    company.tax_id ? `Tax ID: ${normalizePdfText(company.tax_id)}` : '',
  ].filter(Boolean);

  let leftEndY = 21;
  if (contactBits.length > 0) {
    doc.setFontSize(7.5);
    doc.setTextColor(113, 113, 122);
    const contactLine = contactBits.join(' · ');
    const wrapped = doc.splitTextToSize(contactLine, (pageWidth - marginX * 2) * 0.54) as string[];
    doc.text(wrapped.slice(0, 2), marginX, 23);
    leftEndY = 23 + Math.min(wrapped.length, 2) * 3.4;
  }

  // Right document title block
  const rightX = pageWidth - marginX;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13.5);
  doc.setTextColor(24, 24, 27);
  const titleLines = doc.splitTextToSize(
    normalizePdfText(opts.title),
    (pageWidth - marginX * 2) * 0.44
  ) as string[];
  doc.text(titleLines.slice(0, 2), rightX, 14, { align: 'right' });

  let rightY = 14 + Math.min(titleLines.length, 2) * 4.8;
  if (opts.rightBadge) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(accentRgb[0], accentRgb[1], accentRgb[2]);
    doc.text(normalizePdfText(opts.rightBadge), rightX, rightY, { align: 'right' });
    rightY += 4;
  }
  if (opts.subtitle) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(82, 82, 91);
    const subLines = doc.splitTextToSize(
      normalizePdfText(opts.subtitle),
      (pageWidth - marginX * 2) * 0.44
    ) as string[];
    doc.text(subLines.slice(0, 2), rightX, rightY, { align: 'right' });
    rightY += Math.min(subLines.length, 2) * 3.5;
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(113, 113, 122);
  doc.text(`Generated ${formatGeneratedTimestamp()}`, rightX, rightY + 0.5, { align: 'right' });

  const dividerY = Math.max(leftEndY, rightY + 2) + 2;
  doc.setDrawColor(accentRgb[0], accentRgb[1], accentRgb[2]);
  doc.setLineWidth(0.7);
  doc.line(marginX, dividerY, pageWidth - marginX, dividerY);

  return dividerY + 4.5;
}

function drawContinuationHeader(doc: jsPDF, title: string): void {
  const pageWidth = doc.internal.pageSize.getWidth();
  const marginX = 14;
  const companyName = normalizePdfText(activeCompanyContext.company_name || 'KSCAT-ERP');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(82, 82, 91);
  doc.text(normalizePdfText(title), marginX, 11.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(113, 113, 122);
  doc.text(companyName, pageWidth - marginX, 11.5, { align: 'right' });

  doc.setDrawColor(228, 228, 231);
  doc.setLineWidth(0.25);
  doc.line(marginX, 13.5, pageWidth - marginX, 13.5);
}

function drawFooters(doc: jsPDF): void {
  const pageCount = doc.getNumberOfPages();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 14;
  const companyName = normalizePdfText(activeCompanyContext.company_name || 'KS Cross Asia Technologies Inc.');
  const appName = normalizePdfText(activeCompanyContext.app_name || 'KSCAT-ERP');

  for (let i = 1; i <= pageCount; i += 1) {
    doc.setPage(i);
    const footerY = pageHeight - 9.5;
    doc.setDrawColor(228, 228, 231);
    doc.setLineWidth(0.25);
    doc.line(marginX, footerY - 3.5, pageWidth - marginX, footerY - 3.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(113, 113, 122);
    doc.text(`${appName} · ${companyName} · Confidential Business Documentation`, marginX, footerY);
    doc.text(`Page ${i} of ${pageCount}`, pageWidth - marginX, footerY, { align: 'right' });
  }
}

function drawMetadataStrip(doc: jsPDF, startY: number, items: PdfMetadataItem[]): number {
  const clean = items.filter((item) => item.value !== undefined && item.value !== null && String(item.value).trim() !== '');
  if (clean.length === 0) return startY;

  const pageWidth = doc.internal.pageSize.getWidth();
  const marginX = 14;
  const usableWidth = pageWidth - marginX * 2;
  const cols = Math.min(4, Math.max(2, clean.length));
  const rows = Math.ceil(clean.length / cols);
  const colWidth = usableWidth / cols;
  const rowHeight = 8.5;
  const boxHeight = rows * rowHeight + 3;

  doc.setFillColor(250, 250, 250);
  doc.setDrawColor(228, 228, 231);
  doc.setLineWidth(0.25);
  doc.roundedRect(marginX, startY, usableWidth, boxHeight, 1.5, 1.5, 'FD');

  clean.forEach((item, idx) => {
    const r = Math.floor(idx / cols);
    const c = idx % cols;
    const x = marginX + c * colWidth + 3;
    const y = startY + r * rowHeight + 4.2;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    doc.setTextColor(113, 113, 122);
    doc.text(normalizePdfText(item.label).toUpperCase(), x, y);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(24, 24, 27);
    const valLines = doc.splitTextToSize(normalizePdfText(item.value), colWidth - 5) as string[];
    doc.text(valLines[0] || '-', x, y + 3.6);
  });

  return startY + boxHeight + 4;
}

function drawKpiRow(doc: jsPDF, startY: number, kpis: PdfKpiItem[]): number {
  if (!kpis.length) return startY;
  const items = kpis.slice(0, 4);
  const pageWidth = doc.internal.pageSize.getWidth();
  const marginX = 14;
  const gap = 3;
  const usableWidth = pageWidth - marginX * 2;
  const cardWidth = (usableWidth - gap * (items.length - 1)) / items.length;
  const cardHeight = items.some((k) => k.sublabel) ? 17.5 : 14;

  items.forEach((kpi, idx) => {
    const x = marginX + idx * (cardWidth + gap);
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(228, 228, 231);
    doc.setLineWidth(0.25);
    doc.roundedRect(x, startY, cardWidth, cardHeight, 1.5, 1.5, 'FD');

    const accentRgb = getPdfAccentRgb();
    const toneColor: [number, number, number] =
      kpi.tone === 'accent'
        ? accentRgb
        : kpi.tone === 'positive'
          ? [4, 120, 87]
          : kpi.tone === 'warning'
            ? [180, 83, 9]
            : kpi.tone === 'danger'
              ? [185, 28, 28]
              : [39, 39, 42];

    doc.setFillColor(toneColor[0], toneColor[1], toneColor[2]);
    doc.rect(x, startY, cardWidth, 0.9, 'F');

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(113, 113, 122);
    const labelText = doc.splitTextToSize(normalizePdfText(kpi.label), cardWidth - 5) as string[];
    doc.text(labelText[0] || '', x + 2.8, startY + 4.8);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(toneColor[0], toneColor[1], toneColor[2]);
    const valText = doc.splitTextToSize(normalizePdfText(kpi.value), cardWidth - 5) as string[];
    doc.text(valText[0] || '-', x + 2.8, startY + 10.2);

    if (kpi.sublabel) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.8);
      doc.setTextColor(113, 113, 122);
      const subText = doc.splitTextToSize(normalizePdfText(kpi.sublabel), cardWidth - 5) as string[];
      doc.text(subText[0] || '', x + 2.8, startY + 14.5);
    }
  });

  return startY + cardHeight + 5;
}

function buildColumnStyles<T>(columns: PdfColumn<T>[]): Record<number, Partial<Styles>> {
  const styles: Record<number, Partial<Styles>> = {};
  columns.forEach((col, idx) => {
    const colStyle: Partial<Styles> = {
      halign: col.align ?? 'left',
    };
    if (col.width) colStyle.cellWidth = col.width;
    if (col.minWidth) colStyle.minCellWidth = col.minWidth;
    styles[idx] = colStyle;
  });
  return styles;
}

function extractCellText<T>(row: T, col: PdfColumn<T>, rowIndex: number): string {
  if (col.format) {
    return normalizePdfText(col.format(row, rowIndex) ?? '-');
  }
  if (col.key && row && typeof row === 'object') {
    const val = (row as Record<string, unknown>)[col.key];
    return normalizePdfText(val ?? '-');
  }
  return '-';
}

function buildFooterCells<T>(
  columns: PdfColumn<T>[],
  footerRow?: (string | number)[]
): CellInput[][] | undefined {
  if (!footerRow || footerRow.length === 0) return undefined;
  return [
    columns.map((col, idx) => ({
      content: normalizePdfText(footerRow[idx] ?? ''),
      styles: {
        halign: col.align ?? 'left',
        fontStyle: 'bold',
      },
    })),
  ];
}

export function exportTableToPdf<T = Record<string, unknown>>(
  options: PdfTableExportOptions<T>
): Uint8Array | void {
  const resolvedSections: PdfSection<any>[] =
    options.sections && options.sections.length > 0
      ? options.sections
      : [
          {
            columns: options.columns ?? [],
            rows: options.rows ?? [],
            footerRow: options.footerRow,
          },
        ];

  const orientation = resolveOrientation(options.orientation, resolvedSections);
  const doc = new jsPDF({
    orientation,
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const marginX = 14;
  let cursorY = drawLetterhead(doc, {
    title: options.title,
    subtitle: options.subtitle,
    moduleLabel: options.moduleLabel,
  });

  if (options.metadata && options.metadata.length > 0) {
    cursorY = drawMetadataStrip(doc, cursorY, options.metadata);
  }
  if (options.kpis && options.kpis.length > 0) {
    cursorY = drawKpiRow(doc, cursorY, options.kpis);
  }

  const pageHeight = doc.internal.pageSize.getHeight();
  const pageWidth = doc.internal.pageSize.getWidth();

  resolvedSections.forEach((sec, secIdx) => {
    if (secIdx > 0 && cursorY > pageHeight - 40) {
      doc.addPage();
      drawContinuationHeader(doc, options.title);
      cursorY = 20;
    }

    if (sec.title) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(24, 24, 27);
      doc.text(normalizePdfText(sec.title), marginX, cursorY);
      cursorY += 4.2;
    }
    if (sec.subtitle) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(113, 113, 122);
      doc.text(normalizePdfText(sec.subtitle), marginX, cursorY);
      cursorY += 4;
    }

    const headRow: CellInput[] = sec.columns.map((col) => ({
      content: normalizePdfText(col.header),
      styles: { halign: col.align ?? 'left' },
    }));

    const bodyRows: CellInput[][] =
      sec.rows.length > 0
        ? sec.rows.map((row, rowIdx) =>
            sec.columns.map((col) => extractCellText(row, col, rowIdx))
          )
        : [
            [
              {
                content: normalizePdfText(sec.emptyMessage || 'No records matching the selected filters.'),
                colSpan: Math.max(1, sec.columns.length),
                styles: { halign: 'center', textColor: [113, 113, 122], fontStyle: 'italic' },
              },
            ],
          ];

    autoTable(doc, {
      startY: cursorY,
      head: [headRow],
      body: bodyRows,
      foot: sec.rows.length > 0 ? buildFooterCells(sec.columns, sec.footerRow) : undefined,
      showHead: 'everyPage',
      showFoot: 'lastPage',
      rowPageBreak: 'avoid',
      margin: { left: marginX, right: marginX, top: 20, bottom: 16 },
      theme: 'grid',
      styles: {
        font: 'helvetica',
        fontSize: orientation === 'landscape' ? 7.8 : 8,
        textColor: [24, 24, 27],
        lineColor: [228, 228, 231],
        lineWidth: 0.2,
        cellPadding: { top: 2.2, right: 2.4, bottom: 2.2, left: 2.4 },
        overflow: 'linebreak',
      },
      headStyles: {
        fillColor: [24, 24, 27],
        textColor: [255, 255, 255],
        fontStyle: 'bold',
        fontSize: orientation === 'landscape' ? 7.6 : 7.8,
        lineColor: [24, 24, 27],
        lineWidth: 0.2,
        cellPadding: { top: 2.5, right: 2.4, bottom: 2.5, left: 2.4 },
      },
      alternateRowStyles: {
        fillColor: [250, 250, 250],
      },
      footStyles: {
        fillColor: [244, 244, 245],
        textColor: [24, 24, 27],
        fontStyle: 'bold',
        lineColor: [212, 212, 216],
        lineWidth: 0.25,
      },
      columnStyles: buildColumnStyles(sec.columns),
      didDrawPage: (data) => {
        if (data.pageNumber > 1) {
          drawContinuationHeader(doc, options.title);
        }
      },
    });

    const finalY = (doc as jsPDF & { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? cursorY + 12;
    cursorY = finalY + 7;
  });

  if (options.notes && options.notes.trim()) {
    if (cursorY > pageHeight - 26) {
      doc.addPage();
      drawContinuationHeader(doc, options.title);
      cursorY = 20;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(63, 63, 70);
    doc.text('Notes', marginX, cursorY);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(113, 113, 122);
    const wrappedNotes = doc.splitTextToSize(
      normalizePdfText(options.notes),
      pageWidth - marginX * 2
    ) as string[];
    doc.text(wrappedNotes, marginX, cursorY + 4);
  }

  drawFooters(doc);

  if (options.returnBytes) {
    return new Uint8Array(doc.output('arraybuffer'));
  }
  doc.save(sanitizePdfFilename(options.filename));
}

export function exportStructuredDocumentToPdf<T = Record<string, unknown>>(
  options: PdfDocumentExportOptions<T>
): Uint8Array | void {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const marginX = 14;
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const badge = options.status
    ? `${options.documentRef} · ${options.status.toUpperCase()}`
    : options.documentRef;

  let cursorY = drawLetterhead(doc, {
    title: options.title,
    subtitle: options.subtitle,
    moduleLabel: options.moduleLabel,
    rightBadge: badge,
  });

  // Two-column party & document metadata block
  const halfWidth = (pageWidth - marginX * 2 - 4) / 2;
  const leftLines = options.leftBlock.lines.filter(Boolean).map(normalizePdfText);
  const rightLines = options.rightBlock.lines.filter(Boolean).map(normalizePdfText);
  const blockRows = Math.max(leftLines.length, rightLines.length, 1);
  const blockHeight = 7 + blockRows * 4.4 + 2;

  [
    { x: marginX, block: options.leftBlock, lines: leftLines },
    { x: marginX + halfWidth + 4, block: options.rightBlock, lines: rightLines },
  ].forEach(({ x, block, lines }) => {
    doc.setFillColor(250, 250, 250);
    doc.setDrawColor(228, 228, 231);
    doc.setLineWidth(0.25);
    doc.roundedRect(x, cursorY, halfWidth, blockHeight, 1.5, 1.5, 'FD');

    const docAccentRgb = getPdfAccentRgb();
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(docAccentRgb[0], docAccentRgb[1], docAccentRgb[2]);
    doc.text(normalizePdfText(block.heading).toUpperCase(), x + 3, cursorY + 4.6);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);
    doc.setTextColor(24, 24, 27);
    lines.forEach((line, idx) => {
      const clipped = doc.splitTextToSize(line, halfWidth - 6) as string[];
      doc.text(clipped[0] || '', x + 3, cursorY + 9.2 + idx * 4.4);
    });
  });

  cursorY += blockHeight + 5;

  const headRow: CellInput[] = options.columns.map((col) => ({
    content: normalizePdfText(col.header),
    styles: { halign: col.align ?? 'left' },
  }));

  const bodyRows: CellInput[][] =
    options.rows.length > 0
      ? options.rows.map((row, rowIdx) =>
          options.columns.map((col) => extractCellText(row, col, rowIdx))
        )
      : [
          [
            {
              content: 'No line items recorded.',
              colSpan: Math.max(1, options.columns.length),
              styles: { halign: 'center', textColor: [113, 113, 122], fontStyle: 'italic' },
            },
          ],
        ];

  autoTable(doc, {
    startY: cursorY,
    head: [headRow],
    body: bodyRows,
    showHead: 'everyPage',
    rowPageBreak: 'avoid',
    margin: { left: marginX, right: marginX, top: 20, bottom: 16 },
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 8.2,
      textColor: [24, 24, 27],
      lineColor: [228, 228, 231],
      lineWidth: 0.2,
      cellPadding: { top: 2.4, right: 2.5, bottom: 2.4, left: 2.5 },
      overflow: 'linebreak',
    },
    headStyles: {
      fillColor: [24, 24, 27],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 8,
      lineColor: [24, 24, 27],
    },
    alternateRowStyles: {
      fillColor: [250, 250, 250],
    },
    columnStyles: buildColumnStyles(options.columns),
    didDrawPage: (data) => {
      if (data.pageNumber > 1) {
        drawContinuationHeader(doc, `${options.title} · ${options.documentRef}`);
      }
    },
  });

  const tableEndY =
    (doc as jsPDF & { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? cursorY + 15;
  let totalsStartY = tableEndY + 5;

  if (totalsStartY + options.totals.length * 6.5 > pageHeight - 22) {
    doc.addPage();
    drawContinuationHeader(doc, `${options.title} · ${options.documentRef}`);
    totalsStartY = 20;
  }

  const totalsWidth = 82;
  const totalsAccentRgb = getPdfAccentRgb();
  const totalsSoftRgb = getPdfAccentSoftRgb();
  autoTable(doc, {
    startY: totalsStartY,
    margin: { left: pageWidth - marginX - totalsWidth, right: marginX, bottom: 16 },
    tableWidth: totalsWidth,
    theme: 'grid',
    body: options.totals.map((t) => [
      {
        content: normalizePdfText(t.label),
        styles: {
          fontStyle: t.emphasis ? 'bold' : 'normal',
          textColor: t.emphasis ? totalsAccentRgb : [63, 63, 70],
          fillColor: t.emphasis ? totalsSoftRgb : [255, 255, 255],
        },
      },
      {
        content: normalizePdfText(t.value),
        styles: {
          halign: 'right',
          fontStyle: 'bold',
          textColor: t.emphasis ? totalsAccentRgb : [24, 24, 27],
          fillColor: t.emphasis ? totalsSoftRgb : [255, 255, 255],
        },
      },
    ]),
    styles: {
      font: 'helvetica',
      fontSize: 8.5,
      lineColor: [228, 228, 231],
      lineWidth: 0.2,
      cellPadding: { top: 2.2, right: 2.6, bottom: 2.2, left: 2.6 },
    },
  });

  const totalsEndY =
    (doc as jsPDF & { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? totalsStartY + 24;

  if (options.notes && options.notes.trim()) {
    let notesY = totalsEndY + 6;
    if (notesY > pageHeight - 24) {
      doc.addPage();
      drawContinuationHeader(doc, `${options.title} · ${options.documentRef}`);
      notesY = 20;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(63, 63, 70);
    doc.text('Payment Terms & Notes', marginX, notesY);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(113, 113, 122);
    const wrapped = doc.splitTextToSize(
      normalizePdfText(options.notes),
      pageWidth - marginX * 2
    ) as string[];
    doc.text(wrapped, marginX, notesY + 4);
  }

  drawFooters(doc);

  if (options.returnBytes) {
    return new Uint8Array(doc.output('arraybuffer'));
  }
  doc.save(sanitizePdfFilename(options.filename));
}

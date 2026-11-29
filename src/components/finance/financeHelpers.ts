import { formatCurrency, formatDate } from '../../lib/format';
import { exportStructuredDocumentToPdf } from '../../lib/pdfExport';
import type { DocumentLine, Invoice } from '../../types/erp';

export function escapeHtml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function parseDocumentLines(raw?: string): DocumentLine[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as DocumentLine[]) : [];
  } catch {
    return [];
  }
}

export function formatMoneyWithCode(amount: number, currencyCode = 'USD'): string {
  const code = (currencyCode || 'USD').toUpperCase();
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: code,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(Number.isFinite(amount) ? amount : 0);
  } catch {
    return `${code} ${formatCurrency(amount).replace('$', '')}`;
  }
}

export function downloadCsvBlob(filename: string, csv: string): void {
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function downloadInvoiceStatement(inv: Invoice): void {
  const lines = parseDocumentLines(inv.lines_json);
  const ccy = (inv.currency || 'USD').toUpperCase();
  const remaining = Math.max(0, (inv.total_ttc || 0) - (inv.amount_paid || 0));
  const titleLabel =
    inv.invoice_kind === 'credit_note'
      ? inv.invoice_type === 'supplier'
        ? 'Supplier Credit Note'
        : 'Customer Credit Note'
      : inv.invoice_type === 'supplier'
        ? 'Supplier Bill Statement'
        : 'Customer Invoice';

  exportStructuredDocumentToPdf({
    title: titleLabel,
    documentRef: inv.ref,
    status: inv.status,
    moduleLabel: 'Finance & Accounting',
    subtitle: `Currency: ${ccy} · FX Rate: ${Number(inv.exchange_rate || 1).toFixed(4)}`,
    filename: `${inv.ref}-statement.pdf`,
    leftBlock: {
      heading: inv.invoice_type === 'supplier' ? 'Vendor / Supplier' : 'Bill To',
      lines: [
        `${inv.party_name} (${inv.party_ref})`,
        `Project: ${inv.project_ref ? `${inv.project_ref} - ${inv.project_title || ''}` : 'General Operating'}`,
        inv.source_ref ? `Source Ref: ${inv.source_ref}` : '',
      ],
    },
    rightBlock: {
      heading: 'Document Schedule',
      lines: [
        `Issue Date: ${formatDate(inv.issue_date)}`,
        `Due Date: ${formatDate(inv.due_date)}`,
        `FX Rate (vs Base): ${Number(inv.exchange_rate || 1).toFixed(4)}`,
      ],
    },
    columns: [
      {
        header: 'Line Description',
        format: (l: DocumentLine) => `${l.ref ? `${l.ref} - ` : ''}${l.label}`,
      },
      { header: 'Qty', align: 'right', format: (l: DocumentLine) => String(l.qty ?? 0) },
      {
        header: 'Unit Price',
        align: 'right',
        format: (l: DocumentLine) => formatMoneyWithCode(Number(l.unitPrice) || 0, ccy),
      },
      { header: 'Disc %', align: 'right', format: (l: DocumentLine) => `${l.discountPct || 0}%` },
      { header: 'Tax %', align: 'right', format: (l: DocumentLine) => `${l.taxRate || 0}%` },
      {
        header: 'Net Amount',
        align: 'right',
        format: (l: DocumentLine) => {
          const ht =
            (Number(l.qty) || 0) *
            (Number(l.unitPrice) || 0) *
            (1 - (Number(l.discountPct) || 0) / 100);
          return formatMoneyWithCode(ht, ccy);
        },
      },
    ],
    rows: lines,
    totals: [
      { label: 'Subtotal (Excl. Tax)', value: formatMoneyWithCode(inv.subtotal_ht, ccy) },
      { label: 'Tax Total', value: formatMoneyWithCode(inv.tax_total, ccy) },
      { label: 'Total (Incl. Tax)', value: formatMoneyWithCode(inv.total_ttc, ccy), emphasis: true },
      { label: 'Settled / Paid', value: formatMoneyWithCode(inv.amount_paid, ccy) },
      { label: 'Remaining Balance Due', value: formatMoneyWithCode(remaining, ccy), emphasis: remaining > 0.01 },
    ],
    notes: inv.notes || undefined,
  });
}

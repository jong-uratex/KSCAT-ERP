import type { FormEvent } from 'react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { normalizePdfText, sanitizePdfFilename } from '../../lib/pdfExport';
import type { EventGuestForm, EventGuestFormField } from '../../types/erp';

export const STANDARD_PHOTO_FIELDS: EventGuestFormField[] = [
  { id: 'fld_date', key: 'date', label: 'Date', type: 'date', required: true, placeholder: 'YYYY-MM-DD', tall: false },
  { id: 'fld_company', key: 'company_name', label: 'Company Name', type: 'text', required: true, placeholder: 'Company or organization name', tall: false },
  { id: 'fld_last_name', key: 'last_name', label: 'Last Name', type: 'text', required: true, placeholder: 'Family name / surname', tall: false },
  { id: 'fld_first_name', key: 'first_name', label: 'First Name', type: 'text', required: true, placeholder: 'Given name', tall: false },
  { id: 'fld_contact_no', key: 'contact_no', label: 'Contact no.', type: 'tel', required: false, placeholder: '+63 9XX XXX XXXX', tall: false },
  { id: 'fld_email', key: 'email', label: 'Email', type: 'email', required: false, placeholder: 'guest@company.com', tall: false },
  { id: 'fld_position', key: 'position', label: 'Position', type: 'text', required: false, placeholder: 'Job title / role', tall: false },
  { id: 'fld_contact_person', key: 'contact_person', label: 'Contact Person In KSCAT', type: 'text', required: false, placeholder: 'Attending KSCAT representative', tall: false },
  {
    id: 'fld_interest',
    key: 'interest_notes',
    label: 'Interest in Products / Discussion',
    type: 'textarea',
    required: false,
    placeholder: 'Products discussed, process equipment, automation needs, or follow-up notes',
    tall: true,
  },
];

export function parseGuestFormFields(fieldsJson?: string | null): EventGuestFormField[] {
  if (!fieldsJson) return STANDARD_PHOTO_FIELDS;
  try {
    const parsed = JSON.parse(fieldsJson);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed as EventGuestFormField[];
    }
  } catch {
    // fallback to standard format
  }
  return STANDARD_PHOTO_FIELDS;
}

export interface ClientSheetDraft {
  event_name: string;
  event_date_display: string;
  venue?: string;
  sheet_title: string;
  company_subtitle: string;
  show_logo: number | boolean;
  title_color: string;
  date_color: string;
  fields: EventGuestFormField[];
}

interface ClientInformationSheetProps {
  sheet: ClientSheetDraft;
  mode: 'preview' | 'fill';
  values?: Record<string, string>;
  onChangeValue?: (key: string, value: string) => void;
  onSubmit?: (e: FormEvent) => void;
  submitting?: boolean;
  submitLabel?: string;
  onClear?: () => void;
  readOnlyHint?: boolean;
}

export function ClientInformationSheet({
  sheet,
  mode,
  values = {},
  onChangeValue,
  onSubmit,
  submitting = false,
  submitLabel = 'Save Guest Entry',
  onClear,
  readOnlyHint = false,
}: ClientInformationSheetProps) {
  const showLogo = Boolean(sheet.show_logo);
  const titleColor = sheet.title_color || '#EAB308';
  const dateColor = sheet.date_color || '#1D4ED8';

  const sheetTable = (
    <div className="w-full max-w-[760px] mx-auto bg-white text-zinc-900 border border-zinc-300 shadow-sm rounded-sm px-5 py-6 sm:px-9 sm:py-8">
      {/* Top-right corporate logo & legal subtitle */}
      {(showLogo || sheet.company_subtitle) && (
        <div className="flex justify-end mb-2">
          <div className="flex flex-col items-end text-right">
            {showLogo && (
              <img
                src="/assets/aistudio/kscat_logo_5a3936b7.png"
                alt="Company Logo"
                referrerPolicy="no-referrer"
                className="h-9 sm:h-11 w-auto object-contain"
              />
            )}
            {sheet.company_subtitle && (
              <div className="mt-0.5 text-[9px] sm:text-[10px] font-bold tracking-wider text-zinc-800 uppercase">
                {sheet.company_subtitle}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Centered Event Title & Event Date matching reference photo */}
      <div className="text-center mb-4">
        <h2
          className="text-2xl sm:text-4xl font-black uppercase tracking-wide leading-tight"
          style={{
            color: titleColor,
            WebkitTextStroke: '1px rgba(66, 32, 6, 0.55)',
            paintOrder: 'stroke fill',
          }}
        >
          {sheet.event_name || 'EVENT NAME'}
        </h2>
        <div
          className="mt-1 text-base sm:text-xl font-extrabold uppercase tracking-wide"
          style={{ color: dateColor }}
        >
          {sheet.event_date_display || 'EVENT DATES'}
        </div>
        {sheet.venue && (
          <div className="mt-0.5 text-[11px] font-medium text-zinc-500">{sheet.venue}</div>
        )}
      </div>

      {/* Main Ruled Sheet Box */}
      <div className="border-2 border-zinc-900">
        <div className="border-b-2 border-zinc-900 py-2 px-4 text-center bg-white">
          <div
            className="text-base sm:text-xl tracking-wide text-zinc-900 uppercase font-normal"
            style={{ fontFamily: 'Georgia, "Times New Roman", Times, serif' }}
          >
            {sheet.sheet_title || 'CLIENT INFORMATION SHEET'}
          </div>
        </div>

        <table className="w-full border-collapse table-fixed">
          <tbody>
            {sheet.fields.map((field, idx) => {
              const isLast = idx === sheet.fields.length - 1;
              const isTall = Boolean(field.tall || field.type === 'textarea');
              const val = values[field.key] ?? '';
              return (
                <tr
                  key={field.id}
                  className={!isLast ? 'border-b border-zinc-900' : ''}
                >
                  <th
                    scope="row"
                    className={`w-[41%] border-r border-zinc-900 px-3 py-2 font-normal text-[13px] sm:text-[15px] text-zinc-900 align-middle ${
                      isTall ? 'text-center py-6 leading-snug' : 'text-left'
                    }`}
                    style={{ fontFamily: 'Georgia, "Times New Roman", Times, serif' }}
                  >
                    <span>{field.label}</span>
                    {field.required && mode === 'fill' && (
                      <span className="ml-1 text-red-600 font-sans text-xs font-semibold" title="Required">
                        *
                      </span>
                    )}
                  </th>
                  <td className="w-[59%] p-0 align-stretch bg-white">
                    {mode === 'preview' ? (
                      <div
                        className={`px-3 py-2 flex items-center text-xs text-zinc-400 italic ${
                          isTall ? 'min-h-[104px] items-start pt-3' : 'min-h-[38px]'
                        }`}
                      >
                        {readOnlyHint ? field.placeholder || '' : ''}
                      </div>
                    ) : field.type === 'textarea' || isTall ? (
                      <textarea
                        rows={4}
                        required={field.required}
                        value={val}
                        onChange={(e) => onChangeValue?.(field.key, e.target.value)}
                        placeholder={field.placeholder || ''}
                        className="w-full min-h-[104px] px-3 py-2.5 text-sm text-zinc-900 bg-transparent placeholder:text-zinc-400 focus:bg-amber-50/40 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-orange-600 resize-y"
                      />
                    ) : field.type === 'select' ? (
                      <select
                        required={field.required}
                        value={val}
                        onChange={(e) => onChangeValue?.(field.key, e.target.value)}
                        className="w-full min-h-[38px] px-3 py-2 text-sm text-zinc-900 bg-transparent focus:bg-amber-50/40 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-orange-600"
                      >
                        <option value="">Select...</option>
                        {(field.options ?? []).map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type={field.type === 'date' ? 'date' : field.type === 'email' ? 'email' : field.type === 'tel' ? 'tel' : 'text'}
                        required={field.required}
                        value={val}
                        onChange={(e) => onChangeValue?.(field.key, e.target.value)}
                        placeholder={field.placeholder || ''}
                        className={`w-full min-h-[38px] px-3 py-2 text-sm text-zinc-900 bg-transparent placeholder:text-zinc-400 focus:bg-amber-50/40 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-orange-600 ${
                          field.type === 'date' ? 'font-mono' : ''
                        }`}
                      />
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );

  if (mode === 'preview') {
    return sheetTable;
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      {sheetTable}
      <div className="w-full max-w-[760px] mx-auto flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-zinc-500 dark:text-zinc-400">
          Fields marked with <span className="text-red-600 font-semibold">*</span> are required before submitting.
        </p>
        <div className="flex items-center gap-2">
          {onClear && (
            <button
              type="button"
              onClick={onClear}
              className="px-4 py-2 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 whitespace-nowrap shrink-0"
            >
              Reset Fields
            </button>
          )}
          <button
            type="submit"
            disabled={submitting}
            className="px-5 py-2.5 rounded-lg bg-orange-700 hover:bg-orange-800 disabled:opacity-60 text-white text-xs font-semibold whitespace-nowrap shrink-0"
          >
            {submitting ? 'Saving...' : submitLabel}
          </button>
        </div>
      </div>
    </form>
  );
}

function hexToRgbTuple(hex: string, fallback: [number, number, number]): [number, number, number] {
  const clean = String(hex || '').replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return fallback;
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

async function loadLogoBase64(): Promise<string | null> {
  try {
    const res = await fetch('/assets/aistudio/kscat_logo_5a3936b7.png');
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

export async function exportClientInformationSheetPdf(
  form: Pick<
    EventGuestForm,
    | 'ref'
    | 'event_name'
    | 'event_date_display'
    | 'venue'
    | 'sheet_title'
    | 'company_subtitle'
    | 'show_logo'
    | 'title_color'
    | 'date_color'
    | 'fields_json'
  >
): Promise<void> {
  const fields = parseGuestFormFields(form.fields_json);
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 16;
  const contentWidth = pageWidth - margin * 2;

  let cursorY = 14;

  // Top-right logo & legal subtitle
  if (form.show_logo) {
    const logoDataUrl = await loadLogoBase64();
    if (logoDataUrl) {
      try {
        doc.addImage(logoDataUrl, 'PNG', pageWidth - margin - 46, cursorY, 46, 12);
        cursorY += 13.5;
      } catch {
        // skip image if decoding fails
      }
    }
  }
  if (form.company_subtitle) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(39, 39, 42);
    doc.text(normalizePdfText(form.company_subtitle).toUpperCase(), pageWidth - margin, cursorY + 2, {
      align: 'right',
    });
    cursorY += 8;
  } else {
    cursorY += 6;
  }

  // Centered Event Name
  const titleRgb = hexToRgbTuple(form.title_color, [234, 179, 8]);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(22);
  doc.setTextColor(titleRgb[0], titleRgb[1], titleRgb[2]);
  doc.setDrawColor(66, 32, 6);
  doc.setLineWidth(0.35);
  doc.text(normalizePdfText(form.event_name || 'EVENT').toUpperCase(), pageWidth / 2, cursorY + 4, {
    align: 'center',
    renderingMode: 'fillThenStroke',
  });
  cursorY += 11;

  // Centered Date Display
  const dateRgb = hexToRgbTuple(form.date_color, [29, 78, 216]);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13.5);
  doc.setTextColor(dateRgb[0], dateRgb[1], dateRgb[2]);
  doc.text(normalizePdfText(form.event_date_display || '').toUpperCase(), pageWidth / 2, cursorY + 2, {
    align: 'center',
  });
  cursorY += 6;

  if (form.venue) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text(normalizePdfText(form.venue), pageWidth / 2, cursorY + 1, { align: 'center' });
    cursorY += 5;
  } else {
    cursorY += 2;
  }

  // Sheet header bar + 2-column ruled grid using Times/Serif font to mirror paper sheet
  const sheetTitle = normalizePdfText(form.sheet_title || 'CLIENT INFORMATION SHEET').toUpperCase();
  doc.setDrawColor(24, 24, 27);
  doc.setLineWidth(0.5);
  doc.rect(margin, cursorY, contentWidth, 10);
  doc.setFont('times', 'normal');
  doc.setFontSize(13);
  doc.setTextColor(24, 24, 27);
  doc.text(sheetTitle, pageWidth / 2, cursorY + 6.8, { align: 'center' });
  cursorY += 10;

  const body = fields.map((fld) => [normalizePdfText(fld.label), '']);

  autoTable(doc, {
    startY: cursorY,
    margin: { left: margin, right: margin, bottom: 16 },
    tableWidth: contentWidth,
    theme: 'grid',
    body,
    styles: {
      font: 'times',
      fontSize: 11.5,
      textColor: [24, 24, 27],
      lineColor: [24, 24, 27],
      lineWidth: 0.35,
      fillColor: [255, 255, 255],
      valign: 'middle',
      cellPadding: { top: 3, right: 3.5, bottom: 3, left: 3.5 },
    },
    columnStyles: {
      0: { cellWidth: contentWidth * 0.41, halign: 'left' },
      1: { cellWidth: contentWidth * 0.59, halign: 'left' },
    },
    didParseCell(data) {
      if (data.section === 'body') {
        const fld = fields[data.row.index];
        const isTall = Boolean(fld?.tall || fld?.type === 'textarea');
        data.cell.styles.minCellHeight = isTall ? 34 : 11;
        if (isTall && data.column.index === 0) {
          data.cell.styles.halign = 'center';
        }
      }
    },
  });

  const safeName = sanitizePdfFilename(`${form.event_name || form.ref}-client-information-sheet`);
  doc.save(`${safeName}.pdf`);
}

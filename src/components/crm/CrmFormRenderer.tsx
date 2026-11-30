import { useEffect, useState, type FormEvent } from 'react';
import { Loader2, Pencil } from 'lucide-react';
import type { CrmWebFormField } from '../../types/erp';

export function parseCrmFormFields(fieldsJson?: string): CrmWebFormField[] {
  if (!fieldsJson) return [];
  try {
    const parsed = JSON.parse(fieldsJson);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((item, idx) => ({
      id: String(item?.id || `field_${idx + 1}`),
      key: String(item?.key || `field_${idx + 1}`),
      label: String(item?.label || `Field ${idx + 1}`),
      type: item?.type || 'text',
      required: Boolean(item?.required),
      placeholder: String(item?.placeholder || ''),
      options: Array.isArray(item?.options) ? item.options.map(String) : undefined,
      width: item?.width === 'half' ? 'half' : 'full',
      crmMapping: item?.crmMapping || 'none',
    }));
  } catch {
    return [];
  }
}

export function sanitizeAccentHex(color?: string): string {
  const raw = String(color ?? '').trim();
  return /^#[0-9a-fA-F]{6}$/.test(raw) ? raw : '#18181B';
}

interface CrmFormRendererProps {
  headline: string;
  description?: string;
  submitLabel?: string;
  accentColor?: string;
  themeMode?: 'light' | 'dark' | 'auto';
  borderRadius?: 'sharp' | 'rounded' | 'soft';
  fields: CrmWebFormField[];
  values: Record<string, string | boolean>;
  onChange: (key: string, value: string | boolean) => void;
  onSubmit: (e: FormEvent) => void;
  submitting?: boolean;
  previewOnly?: boolean;
  errorMessage?: string;
  onEditField?: (fieldId: string) => void;
  activeEditFieldId?: string | null;
}

export function CrmFormRenderer({
  headline,
  description = '',
  submitLabel = 'Submit',
  accentColor = '#18181B',
  themeMode = 'light',
  borderRadius = 'rounded',
  fields,
  values,
  onChange,
  onSubmit,
  submitting = false,
  previewOnly = false,
  errorMessage = '',
  onEditField,
  activeEditFieldId = null,
}: CrmFormRendererProps) {
  const [systemDark, setSystemDark] = useState(false);

  useEffect(() => {
    if (themeMode !== 'auto' || typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    setSystemDark(mq.matches);
    const listener = (ev: MediaQueryListEvent) => setSystemDark(ev.matches);
    mq.addEventListener('change', listener);
    return () => mq.removeEventListener('change', listener);
  }, [themeMode]);

  const isDark = themeMode === 'dark' || (themeMode === 'auto' && systemDark);
  const safeAccent = sanitizeAccentHex(accentColor);

  const cardRadiusClass =
    borderRadius === 'sharp' ? 'rounded-sm' : borderRadius === 'soft' ? 'rounded-2xl' : 'rounded-lg';
  const inputRadiusClass =
    borderRadius === 'sharp' ? 'rounded-sm' : borderRadius === 'soft' ? 'rounded-xl' : 'rounded-md';

  const cardSurface = isDark
    ? 'bg-zinc-900 text-zinc-100 border-zinc-800'
    : 'bg-white text-zinc-900 border-zinc-300';
  const mutedText = isDark ? 'text-zinc-400' : 'text-zinc-600';
  const labelText = isDark ? 'text-zinc-200' : 'text-zinc-800';
  const inputSurface = isDark
    ? 'bg-zinc-950 text-zinc-100 border-zinc-800 placeholder:text-zinc-500'
    : 'bg-white text-zinc-900 border-zinc-300 placeholder:text-zinc-400';

  return (
    <div className={`border p-6 sm:p-7 ${cardRadiusClass} ${cardSurface}`}>
      <div className="mb-5">
        <h2 className="text-lg font-semibold tracking-tight leading-snug">{headline || 'Form'}</h2>
        {description && <p className={`mt-1.5 text-xs leading-relaxed ${mutedText}`}>{description}</p>}
      </div>

      {errorMessage && (
        <div
          role="alert"
          className={`mb-4 px-3 py-2.5 text-xs border ${inputRadiusClass} ${
            isDark
              ? 'bg-red-950/60 border-red-900 text-red-200'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          {errorMessage}
        </div>
      )}

      <form onSubmit={onSubmit} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {fields.length === 0 ? (
          <div
            className={`sm:col-span-2 py-8 text-center text-xs border border-dashed ${inputRadiusClass} ${mutedText} ${
              isDark ? 'border-zinc-800' : 'border-zinc-200'
            }`}
          >
            Add an element on the left to build your form.
          </div>
        ) : (
          fields.map((fld) => {
            const rawVal = values[fld.key];
            const strVal = typeof rawVal === 'string' ? rawVal : '';
            const boolVal = Boolean(rawVal);
            const spanClass = fld.width === 'half' ? 'sm:col-span-1' : 'sm:col-span-2';
            const isSelected = Boolean(onEditField && activeEditFieldId === fld.id);

            return (
              <div
                key={fld.id}
                className={`${spanClass} group/field relative ${
                  onEditField
                    ? `rounded-lg p-1.5 -m-1.5 transition-colors ${
                        isSelected
                          ? 'ring-2 ring-orange-600/80 bg-orange-50/40 dark:bg-orange-950/20'
                          : 'hover:ring-1 hover:ring-zinc-300 dark:hover:ring-zinc-700'
                      }`
                    : ''
                }`}
              >
                {onEditField && (
                  <button
                    type="button"
                    onClick={() => onEditField(fld.id)}
                    title={`Edit ${fld.label}`}
                    aria-label={`Edit ${fld.label}`}
                    className={`absolute top-1.5 right-1.5 z-10 p-1.5 rounded-md border shadow-xs transition-opacity ${
                      isDark
                        ? 'bg-zinc-800 border-zinc-700 text-zinc-200 hover:bg-zinc-700'
                        : 'bg-white border-zinc-200 text-zinc-700 hover:bg-zinc-50'
                    } ${isSelected ? 'opacity-100' : 'opacity-0 group-hover/field:opacity-100 focus:opacity-100'}`}
                  >
                    <Pencil className="w-3 h-3" />
                  </button>
                )}

                {fld.type === 'checkbox' ? (
                  <label className="flex items-start gap-2.5 cursor-pointer select-none pr-6">
                    <input
                      type="checkbox"
                      checked={boolVal}
                      required={!previewOnly && fld.required}
                      onChange={(e) => onChange(fld.key, e.target.checked)}
                      style={{ accentColor: safeAccent }}
                      className="mt-0.5 h-4 w-4 rounded border-zinc-300"
                    />
                    <span className={`text-xs leading-relaxed ${labelText}`}>
                      {fld.label}
                      {fld.required && <span className="text-red-600 ml-0.5">*</span>}
                    </span>
                  </label>
                ) : (
                  <div>
                    <label className={`block text-xs font-medium mb-1.5 pr-6 ${labelText}`}>
                      {fld.label}
                      {fld.required && <span className="text-red-600 ml-0.5">*</span>}
                    </label>
                    {fld.type === 'textarea' ? (
                      <textarea
                        rows={3}
                        value={strVal}
                        required={!previewOnly && fld.required}
                        placeholder={fld.placeholder}
                        onChange={(e) => onChange(fld.key, e.target.value)}
                        style={{ outlineColor: safeAccent }}
                        className={`w-full px-3 py-2 text-sm border focus:outline-2 focus:outline-offset-0 transition-colors ${inputRadiusClass} ${inputSurface}`}
                      />
                    ) : fld.type === 'select' ? (
                      <select
                        value={strVal}
                        required={!previewOnly && fld.required}
                        onChange={(e) => onChange(fld.key, e.target.value)}
                        style={{ outlineColor: safeAccent }}
                        className={`w-full px-3 py-2 text-sm border focus:outline-2 focus:outline-offset-0 transition-colors ${inputRadiusClass} ${inputSurface}`}
                      >
                        <option value="">{fld.placeholder || 'Select an option...'}</option>
                        {(fld.options ?? []).map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type={fld.type || 'text'}
                        value={strVal}
                        required={!previewOnly && fld.required}
                        placeholder={fld.placeholder}
                        onChange={(e) => onChange(fld.key, e.target.value)}
                        style={{ outlineColor: safeAccent }}
                        className={`w-full px-3 py-2 text-sm border focus:outline-2 focus:outline-offset-0 transition-colors ${inputRadiusClass} ${inputSurface}`}
                      />
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}

        <div className="sm:col-span-2 pt-1 flex items-center justify-between gap-3">
          <button
            type="submit"
            disabled={submitting || fields.length === 0}
            style={{ backgroundColor: safeAccent }}
            className={`px-5 py-2.5 text-xs font-semibold text-white inline-flex items-center gap-2 transition-opacity hover:opacity-90 disabled:opacity-60 whitespace-nowrap shrink-0 ${inputRadiusClass}`}
          >
            {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>{submitting ? 'Submitting...' : submitLabel || 'Submit'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}

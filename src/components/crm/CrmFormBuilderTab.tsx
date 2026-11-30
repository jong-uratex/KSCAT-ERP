import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Code2,
  Copy,
  ExternalLink,
  Eye,
  FileDown,
  Globe,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Save,
  Search,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { formatDate } from '../../lib/format';
import { exportTableToPdf } from '../../lib/pdfExport';
import type {
  CrmFieldMapping,
  CrmFieldType,
  CrmWebForm,
  CrmWebFormField,
  CrmWebSubmission,
} from '../../types/erp';
import { ConfirmDeleteModal, Modal } from '../Modal';
import { StatusText } from '../StatusText';
import { CrmFormRenderer, parseCrmFormFields, sanitizeAccentHex } from './CrmFormRenderer';

interface CrmFormBuilderTabProps {
  canWrite: boolean;
  canDelete: boolean;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
  onOpenPartyCard: (partyId: number) => void;
  onDirectoryUpdated: () => void;
  onFormCountChange?: (count: number) => void;
}

const ACCENT_SWATCHES = ['#C2410C', '#0F766E', '#1D4ED8', '#7C3AED', '#BE123C', '#18181B'];

const FIELD_TYPES: Array<{ value: CrmFieldType; label: string }> = [
  { value: 'text', label: 'Short Text' },
  { value: 'email', label: 'Email' },
  { value: 'tel', label: 'Phone' },
  { value: 'textarea', label: 'Long Text' },
  { value: 'select', label: 'Dropdown' },
  { value: 'checkbox', label: 'Checkbox' },
  { value: 'number', label: 'Number' },
  { value: 'date', label: 'Date' },
  { value: 'url', label: 'Website URL' },
];

const CRM_MAPPINGS: Array<{ value: CrmFieldMapping; label: string }> = [
  { value: 'none', label: 'Custom Field (Not Mapped)' },
  { value: 'company_name', label: 'Company / Organization' },
  { value: 'full_name', label: 'Contact Full Name' },
  { value: 'contact_first_name', label: 'Contact First Name' },
  { value: 'contact_last_name', label: 'Contact Last Name' },
  { value: 'email', label: 'Email Address' },
  { value: 'phone', label: 'Phone Number' },
  { value: 'job_title', label: 'Job Title / Role' },
  { value: 'city', label: 'City' },
  { value: 'country', label: 'Country' },
  { value: 'website', label: 'Website URL' },
  { value: 'notes', label: 'Append to CRM Notes' },
];

const TEMPLATE_PRESETS: Record<'quote' | 'product' | 'partner', CrmWebFormField[]> = {
  quote: [
    { id: 'f_company', key: 'company_name', label: 'Company / Organization', type: 'text', required: true, placeholder: 'Acme Industries', crmMapping: 'company_name' },
    { id: 'f_name', key: 'full_name', label: 'Your Full Name', type: 'text', required: true, placeholder: 'Jane Doe', crmMapping: 'full_name' },
    { id: 'f_email', key: 'email', label: 'Work Email', type: 'email', required: true, placeholder: 'jane@acme.com', crmMapping: 'email' },
    { id: 'f_phone', key: 'phone', label: 'Phone Number', type: 'tel', required: false, placeholder: '+1 555 014 8800', crmMapping: 'phone' },
    { id: 'f_interest', key: 'interest_area', label: 'Area of Interest', type: 'select', required: true, placeholder: 'Select a solution...', options: ['Custom Fabrication', 'Turnkey Automation', 'Equipment Supply', 'Maintenance & Support'], crmMapping: 'notes' },
    { id: 'f_message', key: 'message', label: 'Project Scope & Requirements', type: 'textarea', required: false, placeholder: 'Share timeline, deliverables, or target specifications...', crmMapping: 'notes' },
  ],
  product: [
    { id: 'f_name', key: 'full_name', label: 'Full Name', type: 'text', required: true, placeholder: 'Alex Rivera', crmMapping: 'full_name' },
    { id: 'f_email', key: 'email', label: 'Business Email', type: 'email', required: true, placeholder: 'alex@company.com', crmMapping: 'email' },
    { id: 'f_company', key: 'company_name', label: 'Company Name', type: 'text', required: false, placeholder: 'Company Ltd.', crmMapping: 'company_name' },
    { id: 'f_qty', key: 'estimated_units', label: 'Estimated Order Quantity', type: 'number', required: false, placeholder: '10', crmMapping: 'notes' },
    { id: 'f_notes', key: 'notes', label: 'Product Specifications / Questions', type: 'textarea', required: true, placeholder: 'Tell us which model or catalog item you need pricing for...', crmMapping: 'notes' },
  ],
  partner: [
    { id: 'f_company', key: 'company_name', label: 'Partner Organization', type: 'text', required: true, placeholder: 'Regional Distributors Co.', crmMapping: 'company_name' },
    { id: 'f_name', key: 'full_name', label: 'Primary Contact Name', type: 'text', required: true, placeholder: 'Morgan Lee', crmMapping: 'full_name' },
    { id: 'f_title', key: 'job_title', label: 'Role / Title', type: 'text', required: true, placeholder: 'Head of Alliances', crmMapping: 'job_title' },
    { id: 'f_email', key: 'email', label: 'Work Email', type: 'email', required: true, placeholder: 'alliances@partner.com', crmMapping: 'email' },
    { id: 'f_website', key: 'website', label: 'Company Website', type: 'url', required: false, placeholder: 'https://partner.com', crmMapping: 'website' },
    { id: 'f_country', key: 'country', label: 'Territory / Country', type: 'text', required: true, placeholder: 'Singapore', crmMapping: 'country' },
    { id: 'f_notes', key: 'notes', label: 'Distribution Capabilities', type: 'textarea', required: false, placeholder: 'Briefly describe your market coverage and customer base...', crmMapping: 'notes' },
  ],
};

function toSnakeKey(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
}

function toSlug(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

function safeOriginHref(url?: string): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

export function CrmFormBuilderTab({
  canWrite,
  canDelete,
  onNotify,
  onOpenPartyCard,
  onDirectoryUpdated,
  onFormCountChange,
}: CrmFormBuilderTabProps) {
  const [forms, setForms] = useState<CrmWebForm[]>([]);
  const [submissions, setSubmissions] = useState<CrmWebSubmission[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedFormId, setSelectedFormId] = useState<number | null>(null);
  const [subView, setSubView] = useState<'builder' | 'embed' | 'leads'>('builder');

  // Editor draft state for selected form
  const [draftName, setDraftName] = useState('');
  const [draftSlug, setDraftSlug] = useState('');
  const [draftHeadline, setDraftHeadline] = useState('');
  const [draftDescription, setDraftDescription] = useState('');
  const [draftSubmitLabel, setDraftSubmitLabel] = useState('Send Inquiry');
  const [draftSuccessMessage, setDraftSuccessMessage] = useState('');
  const [draftRedirectUrl, setDraftRedirectUrl] = useState('');
  const [draftPartyType, setDraftPartyType] = useState<'prospect' | 'customer' | 'supplier' | 'customer_supplier'>('prospect');
  const [draftAutoCreate, setDraftAutoCreate] = useState(true);
  const [draftAccentColor, setDraftAccentColor] = useState('#C2410C');
  const [draftThemeMode, setDraftThemeMode] = useState<'light' | 'dark' | 'auto'>('light');
  const [draftBorderRadius, setDraftBorderRadius] = useState<'sharp' | 'rounded' | 'soft'>('rounded');
  const [draftAllowedOrigins, setDraftAllowedOrigins] = useState('*');
  const [draftFields, setDraftFields] = useState<CrmWebFormField[]>([]);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);

  // Live preview state
  const [previewValues, setPreviewValues] = useState<Record<string, string | boolean>>({});
  const [previewDone, setPreviewDone] = useState(false);

  // Embed tab options
  const [iframeHeight, setIframeHeight] = useState<'520' | '620' | '760'>('620');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Create modal
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newHeadline, setNewHeadline] = useState('');
  const [newPreset, setNewPreset] = useState<'quote' | 'product' | 'partner'>('quote');
  const [newPartyType, setNewPartyType] = useState<'prospect' | 'customer' | 'supplier' | 'customer_supplier'>('prospect');
  const [newAutoCreate, setNewAutoCreate] = useState(true);
  const [creating, setCreating] = useState(false);

  // Leads filters & detail modal
  const [leadFormFilter, setLeadFormFilter] = useState<string>('all');
  const [leadStatusFilter, setLeadStatusFilter] = useState<'all' | 'new' | 'reviewed' | 'converted' | 'archived'>('all');
  const [leadSearch, setLeadSearch] = useState('');
  const [inspectLead, setInspectLead] = useState<CrmWebSubmission | null>(null);
  const [convertingId, setConvertingId] = useState<number | null>(null);

  // Delete modal
  const [deleteTarget, setDeleteTarget] = useState<{
    endpoint: string;
    label: string;
    warning?: string;
    kind: 'form' | 'submission';
  } | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  async function loadForms(preserveSelection = true) {
    setLoading(true);
    try {
      const res = await apiRequest<{ forms: CrmWebForm[]; submissions: CrmWebSubmission[] }>('/api/crm-forms');
      setForms(res.forms);
      setSubmissions(res.submissions);
      onFormCountChange?.(res.forms.length);
      setSelectedFormId((prev) => {
        if (preserveSelection && prev && res.forms.some((f) => f.id === prev)) return prev;
        return res.forms[0]?.id ?? null;
      });
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to load web forms.', 'error');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadForms(false);
  }, []);

  const selectedForm = useMemo(
    () => forms.find((f) => f.id === selectedFormId) ?? null,
    [forms, selectedFormId]
  );

  useEffect(() => {
    if (!selectedForm) return;
    setDraftName(selectedForm.name);
    setDraftSlug(selectedForm.slug);
    setDraftHeadline(selectedForm.headline);
    setDraftDescription(selectedForm.description || '');
    setDraftSubmitLabel(selectedForm.submit_label || 'Send Inquiry');
    setDraftSuccessMessage(selectedForm.success_message || '');
    setDraftRedirectUrl(selectedForm.redirect_url || '');
    setDraftPartyType(selectedForm.default_party_type || 'prospect');
    setDraftAutoCreate(selectedForm.auto_create_crm === 1);
    setDraftAccentColor(sanitizeAccentHex(selectedForm.accent_color));
    setDraftThemeMode(selectedForm.theme_mode || 'light');
    setDraftBorderRadius(selectedForm.border_radius || 'rounded');
    setDraftAllowedOrigins(selectedForm.allowed_origins || '*');
    setDraftFields(parseCrmFormFields(selectedForm.fields_json));
    setDirty(false);
    setPreviewValues({});
    setPreviewDone(false);
  }, [selectedForm?.id, selectedForm?.updated_at]);

  function updateField(idx: number, patch: Partial<CrmWebFormField>) {
    setDraftFields((prev) =>
      prev.map((f, i) => {
        if (i !== idx) return f;
        const next = { ...f, ...patch };
        if (patch.type === 'select' && (!next.options || next.options.length === 0)) {
          next.options = ['Option 1', 'Option 2'];
        }
        return next;
      })
    );
    setDirty(true);
  }

  function addField(preset?: Partial<CrmWebFormField>) {
    const uid = `f_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
    const nextIdx = draftFields.length + 1;
    const nextField: CrmWebFormField = {
      id: uid,
      key: preset?.key || `custom_field_${nextIdx}`,
      label: preset?.label || `Custom Field ${nextIdx}`,
      type: preset?.type || 'text',
      required: preset?.required ?? false,
      placeholder: preset?.placeholder || '',
      options: preset?.options,
      crmMapping: preset?.crmMapping || 'none',
    };
    setDraftFields((prev) => [...prev, nextField]);
    setDirty(true);
  }

  function moveField(idx: number, dir: -1 | 1) {
    const target = idx + dir;
    if (target < 0 || target >= draftFields.length) return;
    setDraftFields((prev) => {
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      copy.splice(target, 0, item);
      return copy;
    });
    setDirty(true);
  }

  function removeField(idx: number) {
    setDraftFields((prev) => prev.filter((_, i) => i !== idx));
    setDirty(true);
  }

  async function handleSaveForm(e?: FormEvent) {
    if (e) e.preventDefault();
    if (!selectedForm) return;
    if (draftFields.length === 0) {
      onNotify('Add at least one field before saving.', 'error');
      return;
    }
    setSaving(true);
    try {
      const updated = await apiRequest<CrmWebForm>(`/api/crm-forms/${selectedForm.id}`, {
        method: 'PUT',
        body: {
          name: draftName,
          slug: draftSlug,
          headline: draftHeadline,
          description: draftDescription,
          submitLabel: draftSubmitLabel,
          successMessage: draftSuccessMessage,
          redirectUrl: draftRedirectUrl,
          defaultPartyType: draftPartyType,
          autoCreateCrm: draftAutoCreate,
          accentColor: draftAccentColor,
          themeMode: draftThemeMode,
          borderRadius: draftBorderRadius,
          allowedOrigins: draftAllowedOrigins,
          fields: draftFields,
        },
      });
      setForms((prev) => prev.map((f) => (f.id === updated.id ? updated : f)));
      setDirty(false);
      onNotify(`Saved web form "${updated.name}".`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to save form.', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleCreateForm(e: FormEvent) {
    e.preventDefault();
    if (!newName.trim()) return;
    setCreating(true);
    try {
      const created = await apiRequest<CrmWebForm>('/api/crm-forms', {
        method: 'POST',
        body: {
          name: newName.trim(),
          headline: newHeadline.trim() || newName.trim(),
          defaultPartyType: newPartyType,
          autoCreateCrm: newAutoCreate,
          fields: TEMPLATE_PRESETS[newPreset],
        },
      });
      setCreateOpen(false);
      setNewName('');
      setNewHeadline('');
      await loadForms(false);
      setSelectedFormId(created.id);
      setSubView('builder');
      onNotify(`Created web form "${created.name}".`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to create form.', 'error');
    } finally {
      setCreating(false);
    }
  }

  async function handleDuplicateForm() {
    if (!selectedForm) return;
    try {
      const copy = await apiRequest<CrmWebForm>('/api/crm-forms', {
        method: 'POST',
        body: {
          name: `${selectedForm.name} (Copy)`,
          headline: selectedForm.headline,
          description: selectedForm.description,
          submitLabel: selectedForm.submit_label,
          successMessage: selectedForm.success_message,
          redirectUrl: selectedForm.redirect_url,
          defaultPartyType: selectedForm.default_party_type,
          autoCreateCrm: selectedForm.auto_create_crm === 1,
          accentColor: selectedForm.accent_color,
          themeMode: selectedForm.theme_mode,
          borderRadius: selectedForm.border_radius,
          allowedOrigins: selectedForm.allowed_origins,
          fields: parseCrmFormFields(selectedForm.fields_json),
        },
      });
      await loadForms(false);
      setSelectedFormId(copy.id);
      onNotify(`Duplicated "${selectedForm.name}".`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to duplicate form.', 'error');
    }
  }

  async function handleToggleStatus() {
    if (!selectedForm) return;
    const nextStatus = selectedForm.status === 'active' ? 'paused' : 'active';
    try {
      const updated = await apiRequest<CrmWebForm>(`/api/crm-forms/${selectedForm.id}`, {
        method: 'PUT',
        body: { status: nextStatus },
      });
      setForms((prev) => prev.map((f) => (f.id === updated.id ? updated : f)));
      onNotify(nextStatus === 'active' ? 'Web form activated.' : 'Web form paused.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Status update failed.', 'error');
    }
  }

  async function handleStatusChange(subId: number, nextStatus: CrmWebSubmission['lead_status']) {
    try {
      const updated = await apiRequest<CrmWebSubmission>(`/api/crm-form-submissions/${subId}`, {
        method: 'PATCH',
        body: { leadStatus: nextStatus },
      });
      setSubmissions((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
      if (inspectLead?.id === updated.id) setInspectLead(updated);
      onNotify(`Submission ${updated.ref} marked as ${nextStatus}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Status update failed.', 'error');
    }
  }

  async function handleConvertSubmission(subId: number) {
    setConvertingId(subId);
    try {
      const res = await apiRequest<{
        ok: boolean;
        alreadyConverted?: boolean;
        party: { id: number; ref: string; name: string };
        submission: CrmWebSubmission;
      }>(`/api/crm-form-submissions/${subId}/convert`, { method: 'POST', body: {} });
      setSubmissions((prev) => prev.map((s) => (s.id === res.submission.id ? res.submission : s)));
      if (inspectLead?.id === res.submission.id) setInspectLead(res.submission);
      onDirectoryUpdated();
      onNotify(
        res.alreadyConverted
          ? `Lead already linked to ${res.party.ref} (${res.party.name}).`
          : `Added ${res.party.name} (${res.party.ref}) to CRM directory.`
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Conversion failed.', 'error');
    } finally {
      setConvertingId(null);
    }
  }

  async function executeDelete() {
    if (!deleteTarget) return;
    setDeleteLoading(true);
    setDeleteError('');
    try {
      await apiRequest(deleteTarget.endpoint, { method: 'DELETE' });
      onNotify(`${deleteTarget.label} deleted.`);
      if (deleteTarget.kind === 'submission' && inspectLead) setInspectLead(null);
      setDeleteTarget(null);
      await loadForms(deleteTarget.kind === 'submission');
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Delete failed.');
    } finally {
      setDeleteLoading(false);
    }
  }

  function copyText(id: string, text: string) {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(text).then(() => {
        setCopiedId(id);
        window.setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 2000);
      });
    }
  }

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const activeSlug = draftSlug || selectedForm?.slug || 'website-quote-request';
  const scriptSnippet = `<!-- Place where the CRM form should appear -->
<div id="kscat-form-${activeSlug}"></div>
<script src="${origin}/api/public/crm-forms/${activeSlug}/embed.js" async></script>`;

  const iframeSnippet = `<iframe
  id="kscat-iframe-${activeSlug}"
  src="${origin}/?crm-form=${activeSlug}&embed=1"
  title="${draftHeadline || selectedForm?.headline || 'Inquiry Form'}"
  style="width:100%;max-width:680px;height:${iframeHeight}px;border:0;background:transparent;"
  loading="lazy"
></iframe>
<script>
  window.addEventListener('message', function (ev) {
    if (ev.data && ev.data.type === 'kscat-crm-form-resize' && ev.data.slug === '${activeSlug}') {
      var el = document.getElementById('kscat-iframe-${activeSlug}');
      if (el) el.style.height = (ev.data.height + 16) + 'px';
    }
  });
</script>`;

  const directUrl = `${origin}/?crm-form=${activeSlug}`;

  const apiSamplePayload = useMemo(() => {
    const sample: Record<string, string | boolean> = {};
    for (const f of draftFields) {
      if (f.type === 'checkbox') sample[f.key] = true;
      else if (f.type === 'email') sample[f.key] = 'lead@example.com';
      else if (f.type === 'tel') sample[f.key] = '+1 555 019 2000';
      else if (f.type === 'select' && f.options?.length) sample[f.key] = f.options[0];
      else sample[f.key] = f.placeholder || `Sample ${f.label}`;
    }
    return sample;
  }, [draftFields]);

  const apiSnippet = `fetch('${origin}/api/public/crm-forms/${activeSlug}/submit', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    sourceUrl: window.location.href,
    responses: ${JSON.stringify(apiSamplePayload, null, 6).replace(/\n/g, '\n    ')}
  })
})
  .then((res) => res.json())
  .then((data) => console.log('Lead ref:', data.ref));`;

  const filteredSubmissions = useMemo(() => {
    const q = leadSearch.trim().toLowerCase();
    return submissions.filter((s) => {
      if (leadFormFilter !== 'all' && String(s.form_id) !== leadFormFilter) return false;
      if (leadStatusFilter !== 'all' && s.lead_status !== leadStatusFilter) return false;
      if (!q) return true;
      return (
        s.ref.toLowerCase().includes(q) ||
        s.company_name.toLowerCase().includes(q) ||
        s.contact_name.toLowerCase().includes(q) ||
        s.email.toLowerCase().includes(q) ||
        s.source_origin.toLowerCase().includes(q) ||
        (s.form_name || '').toLowerCase().includes(q)
      );
    });
  }, [submissions, leadFormFilter, leadStatusFilter, leadSearch]);

  const newLeadCount = useMemo(() => submissions.filter((s) => s.lead_status === 'new').length, [submissions]);
  const convertedCount = useMemo(() => submissions.filter((s) => s.lead_status === 'converted').length, [submissions]);

  function handleExportLeadsPdf() {
    const today = new Date().toISOString().slice(0, 10);
    exportTableToPdf({
      title: 'CRM Web Form Submissions',
      subtitle: 'Embedded Website & External App Lead Captures',
      moduleLabel: 'CRM & Directory',
      filename: `kscat-web-leads-${today}.pdf`,
      orientation: 'landscape',
      metadata: [
        { label: 'Form Filter', value: leadFormFilter === 'all' ? 'All Web Forms' : (forms.find((f) => String(f.id) === leadFormFilter)?.name ?? 'Filtered') },
        { label: 'Status Filter', value: leadStatusFilter.toUpperCase() },
        { label: 'Leads Exported', value: String(filteredSubmissions.length) },
      ],
      columns: [
        { header: 'Lead Ref', key: 'ref', width: 24 },
        { header: 'Web Form', format: (s: CrmWebSubmission) => s.form_name || '-' },
        { header: 'Organization', key: 'company_name' },
        { header: 'Contact', key: 'contact_name' },
        { header: 'Email', key: 'email' },
        { header: 'Source Origin', key: 'source_origin' },
        { header: 'CRM Ref', format: (s: CrmWebSubmission) => s.third_party_ref || 'Pending', width: 22 },
        { header: 'Status', format: (s: CrmWebSubmission) => s.lead_status.toUpperCase(), width: 20 },
      ],
      rows: filteredSubmissions,
    });
    onNotify('Web leads PDF exported.');
  }

  if (loading) {
    return <div className="p-8 text-center text-sm text-zinc-500">Loading embeddable CRM web forms...</div>;
  }

  return (
    <div className="divide-y divide-zinc-200 dark:divide-zinc-800">
      {/* Top Form Selector & Sub-view Strip */}
      <div className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3 min-w-0">
          {forms.length > 0 && (
            <div className="flex items-center gap-2">
              <label htmlFor="crm-form-selector" className="text-xs font-medium text-zinc-500 whitespace-nowrap">
                Active Form
              </label>
              <select
                id="crm-form-selector"
                value={selectedFormId ?? ''}
                onChange={(e) => setSelectedFormId(Number(e.target.value))}
                className="px-3 py-1.5 text-xs font-medium rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100 max-w-[260px]"
              >
                {forms.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.ref} — {f.name} ({f.status})
                  </option>
                ))}
              </select>
            </div>
          )}

          {selectedForm && <StatusText status={selectedForm.status} />}

          <div className="flex items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
            <span>{forms.length} Forms</span>
            <span aria-hidden="true">·</span>
            <span>{submissions.length} Submissions</span>
            <span aria-hidden="true">·</span>
            <span>{convertedCount} Synced to CRM</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center p-1 rounded-lg bg-zinc-100 dark:bg-zinc-800">
            <button
              type="button"
              onClick={() => setSubView('builder')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                subView === 'builder'
                  ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 shadow-xs'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
              }`}
            >
              Builder &amp; Preview
            </button>
            <button
              type="button"
              onClick={() => setSubView('embed')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                subView === 'embed'
                  ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 shadow-xs'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
              }`}
            >
              <Code2 className="w-3.5 h-3.5" />
              <span>Embed &amp; API</span>
            </button>
            <button
              type="button"
              onClick={() => setSubView('leads')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                subView === 'leads'
                  ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 shadow-xs'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
              }`}
            >
              Captured Leads ({submissions.length}{newLeadCount > 0 ? ` · ${newLeadCount} new` : ''})
            </button>
          </div>

          {canWrite && (
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="px-3.5 py-2 rounded-lg bg-orange-700 hover:bg-orange-800 text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New Web Form</span>
            </button>
          )}
        </div>
      </div>

      {/* Empty state if no forms exist */}
      {forms.length === 0 ? (
        <div className="p-12 text-center space-y-3">
          <Globe className="w-8 h-8 text-zinc-400 mx-auto" />
          <div>
            <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">No Embeddable CRM Forms Yet</p>
            <p className="mt-1 text-xs text-zinc-500 max-w-md mx-auto">
              Create a customizable lead capture form to embed on your company website, landing pages, or external web applications.
            </p>
          </div>
          {canWrite && (
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="px-4 py-2 rounded-lg bg-orange-700 hover:bg-orange-800 text-white text-xs font-medium inline-flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Create First Web Form</span>
            </button>
          )}
        </div>
      ) : subView === 'builder' && selectedForm ? (
        /* SUB-VIEW 1: BUILDER & LIVE PREVIEW */
        <div className="p-4 sm:p-6 grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Left Column: Settings & Field Designer */}
          <form onSubmit={handleSaveForm} className="xl:col-span-7 space-y-6">
            {/* Action Header */}
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-zinc-200 dark:border-zinc-800">
              <div>
                <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">Form Configuration</h3>
                <p className="text-xs text-zinc-500">
                  Slug <span className="font-mono text-zinc-700 dark:text-zinc-300">/{draftSlug}</span> ·{' '}
                  {dirty ? 'Unsaved changes' : 'All changes saved'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {canWrite && (
                  <>
                    <button
                      type="button"
                      onClick={handleDuplicateForm}
                      className="px-3 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>Duplicate</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleToggleStatus}
                      className="px-3 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      {selectedForm.status === 'active' ? (
                        <>
                          <Pause className="w-3.5 h-3.5" />
                          <span>Pause</span>
                        </>
                      ) : (
                        <>
                          <Play className="w-3.5 h-3.5" />
                          <span>Activate</span>
                        </>
                      )}
                    </button>
                  </>
                )}
                {canDelete && (
                  <button
                    type="button"
                    onClick={() =>
                      setDeleteTarget({
                        endpoint: `/api/crm-forms/${selectedForm.id}`,
                        label: `${selectedForm.ref} (${selectedForm.name})`,
                        warning: 'Deleting this form also removes its captured web submissions.',
                        kind: 'form',
                      })
                    }
                    className="px-3 py-1.5 rounded-lg border border-red-200 dark:border-red-900 text-xs font-medium text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete</span>
                  </button>
                )}
                {canWrite && (
                  <button
                    type="submit"
                    disabled={saving}
                    className="px-4 py-1.5 rounded-lg bg-orange-700 hover:bg-orange-800 disabled:opacity-60 text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{saving ? 'Saving...' : 'Save Changes'}</span>
                  </button>
                )}
              </div>
            </div>

            {/* Section 1: Form Copy & CRM Sync */}
            <div className="space-y-4">
              <h4 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">01. Copy &amp; CRM Routing</h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">Internal Form Name</label>
                  <input
                    type="text"
                    required
                    disabled={!canWrite}
                    value={draftName}
                    onChange={(e) => {
                      setDraftName(e.target.value);
                      setDirty(true);
                    }}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">Embed URL Slug</label>
                  <input
                    type="text"
                    required
                    disabled={!canWrite}
                    value={draftSlug}
                    onChange={(e) => {
                      setDraftSlug(toSlug(e.target.value));
                      setDirty(true);
                    }}
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">Public Headline</label>
                  <input
                    type="text"
                    required
                    disabled={!canWrite}
                    value={draftHeadline}
                    onChange={(e) => {
                      setDraftHeadline(e.target.value);
                      setDirty(true);
                    }}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">Submit Button Label</label>
                  <input
                    type="text"
                    disabled={!canWrite}
                    value={draftSubmitLabel}
                    onChange={(e) => {
                      setDraftSubmitLabel(e.target.value);
                      setDirty(true);
                    }}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">Form Description</label>
                  <textarea
                    rows={2}
                    disabled={!canWrite}
                    value={draftDescription}
                    onChange={(e) => {
                      setDraftDescription(e.target.value);
                      setDirty(true);
                    }}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">Confirmation Message</label>
                  <input
                    type="text"
                    disabled={!canWrite}
                    value={draftSuccessMessage}
                    onChange={(e) => {
                      setDraftSuccessMessage(e.target.value);
                      setDirty(true);
                    }}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">Optional Redirect URL</label>
                  <input
                    type="url"
                    disabled={!canWrite}
                    value={draftRedirectUrl}
                    onChange={(e) => {
                      setDraftRedirectUrl(e.target.value);
                      setDirty(true);
                    }}
                    placeholder="https://yoursite.com/thank-you"
                    className="w-full px-3 py-2 text-xs rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">Target CRM Record Type</label>
                  <select
                    disabled={!canWrite}
                    value={draftPartyType}
                    onChange={(e) => {
                      setDraftPartyType(e.target.value as typeof draftPartyType);
                      setDirty(true);
                    }}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                  >
                    <option value="prospect">Prospect</option>
                    <option value="customer">Customer</option>
                    <option value="supplier">Supplier</option>
                    <option value="customer_supplier">Customer &amp; Supplier</option>
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Allowed Embed Origins <span className="font-normal text-zinc-500">(comma-separated URLs, or * for any website)</span>
                  </label>
                  <input
                    type="text"
                    disabled={!canWrite}
                    value={draftAllowedOrigins}
                    onChange={(e) => {
                      setDraftAllowedOrigins(e.target.value);
                      setDirty(true);
                    }}
                    placeholder="* or https://www.yourcompany.com, https://app.yourcompany.com"
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="inline-flex items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={!canWrite}
                      checked={draftAutoCreate}
                      onChange={(e) => {
                        setDraftAutoCreate(e.target.checked);
                        setDirty(true);
                      }}
                      className="rounded border-zinc-300"
                    />
                    <span>Automatically create Third Party &amp; Primary Contact in CRM when submitted</span>
                  </label>
                </div>
              </div>
            </div>

            {/* Section 2: Appearance */}
            <div className="pt-5 border-t border-zinc-200 dark:border-zinc-800 space-y-4">
              <h4 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">02. Appearance &amp; Embed Styling</h4>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">Accent Color</label>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {ACCENT_SWATCHES.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        disabled={!canWrite}
                        onClick={() => {
                          setDraftAccentColor(hex);
                          setDirty(true);
                        }}
                        aria-label={`Select accent color ${hex}`}
                        style={{ backgroundColor: hex }}
                        className={`w-6 h-6 rounded-md border transition-transform ${
                          draftAccentColor.toLowerCase() === hex.toLowerCase()
                            ? 'ring-2 ring-offset-2 ring-zinc-900 dark:ring-zinc-100 border-white'
                            : 'border-zinc-300 dark:border-zinc-700'
                        }`}
                      />
                    ))}
                    <input
                      type="text"
                      disabled={!canWrite}
                      value={draftAccentColor}
                      onChange={(e) => {
                        setDraftAccentColor(e.target.value);
                        setDirty(true);
                      }}
                      className="w-20 px-2 py-1 text-xs font-mono rounded-md border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">Embed Surface Theme</label>
                  <div className="inline-flex items-center p-1 rounded-lg bg-zinc-100 dark:bg-zinc-800">
                    {(['light', 'dark', 'auto'] as const).map((t) => (
                      <button
                        key={t}
                        type="button"
                        disabled={!canWrite}
                        onClick={() => {
                          setDraftThemeMode(t);
                          setDirty(true);
                        }}
                        className={`px-2.5 py-1 text-xs font-medium rounded-md capitalize whitespace-nowrap ${
                          draftThemeMode === t
                            ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 shadow-xs'
                            : 'text-zinc-600 dark:text-zinc-400'
                        }`}
                      >
                        {t}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">Corner Style</label>
                  <div className="inline-flex items-center p-1 rounded-lg bg-zinc-100 dark:bg-zinc-800">
                    {(['sharp', 'rounded', 'soft'] as const).map((r) => (
                      <button
                        key={r}
                        type="button"
                        disabled={!canWrite}
                        onClick={() => {
                          setDraftBorderRadius(r);
                          setDirty(true);
                        }}
                        className={`px-2.5 py-1 text-xs font-medium rounded-md capitalize whitespace-nowrap ${
                          draftBorderRadius === r
                            ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 shadow-xs'
                            : 'text-zinc-600 dark:text-zinc-400'
                        }`}
                      >
                        {r}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* Section 3: Field Designer */}
            <div className="pt-5 border-t border-zinc-200 dark:border-zinc-800 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                    03. Form Fields &amp; CRM Mapping ({draftFields.length})
                  </h4>
                  <p className="text-[11px] text-zinc-500">
                    Configure inputs, validation rules, and which CRM directory property each field populates.
                  </p>
                </div>
                {canWrite && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        addField({
                          key: 'website',
                          label: 'Website',
                          type: 'url',
                          placeholder: 'https://company.com',
                          crmMapping: 'website',
                        })
                      }
                      className="px-2.5 py-1.5 rounded-md border border-zinc-200 dark:border-zinc-700 text-[11px] font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 whitespace-nowrap"
                    >
                      + Website
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        addField({
                          key: 'country',
                          label: 'Country',
                          type: 'text',
                          placeholder: 'United States',
                          crmMapping: 'country',
                        })
                      }
                      className="px-2.5 py-1.5 rounded-md border border-zinc-200 dark:border-zinc-700 text-[11px] font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 whitespace-nowrap"
                    >
                      + Country
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        addField({
                          key: 'marketing_consent',
                          label: 'I agree to receive follow-up communications regarding this inquiry.',
                          type: 'checkbox',
                          required: true,
                          crmMapping: 'none',
                        })
                      }
                      className="px-2.5 py-1.5 rounded-md border border-zinc-200 dark:border-zinc-700 text-[11px] font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 whitespace-nowrap"
                    >
                      + Consent
                    </button>
                    <button
                      type="button"
                      onClick={() => addField()}
                      className="px-3 py-1.5 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Field</span>
                    </button>
                  </div>
                )}
              </div>

              <div className="divide-y divide-zinc-200 dark:divide-zinc-800 border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-hidden">
                {draftFields.map((fld, idx) => (
                  <div key={fld.id} className="p-3.5 bg-zinc-50/50 dark:bg-zinc-950/30 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs text-zinc-500 tabular-nums">
                        <span className="font-mono font-semibold text-zinc-700 dark:text-zinc-300">
                          {String(idx + 1).padStart(2, '0')}
                        </span>
                        <span>·</span>
                        <span className="font-mono text-[11px]">{fld.key}</span>
                      </div>
                      {canWrite && (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => moveField(idx, -1)}
                            aria-label="Move field up"
                            className="p-1 rounded text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 disabled:opacity-30"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === draftFields.length - 1}
                            onClick={() => moveField(idx, 1)}
                            aria-label="Move field down"
                            className="p-1 rounded text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 disabled:opacity-30"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => removeField(idx)}
                            aria-label="Remove field"
                            className="p-1 rounded text-zinc-500 hover:text-red-600"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                      <div className="sm:col-span-5">
                        <label className="block text-[11px] text-zinc-500 mb-1">Field Label</label>
                        <input
                          type="text"
                          disabled={!canWrite}
                          value={fld.label}
                          onChange={(e) => updateField(idx, { label: e.target.value })}
                          className="w-full px-2.5 py-1.5 text-xs rounded-md border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900"
                        />
                      </div>
                      <div className="sm:col-span-3">
                        <label className="block text-[11px] text-zinc-500 mb-1">Input Type</label>
                        <select
                          disabled={!canWrite}
                          value={fld.type}
                          onChange={(e) => updateField(idx, { type: e.target.value as CrmFieldType })}
                          className="w-full px-2.5 py-1.5 text-xs rounded-md border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900"
                        >
                          {FIELD_TYPES.map((t) => (
                            <option key={t.value} value={t.value}>
                              {t.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="sm:col-span-4">
                        <label className="block text-[11px] text-zinc-500 mb-1">CRM Field Mapping</label>
                        <select
                          disabled={!canWrite}
                          value={fld.crmMapping || 'none'}
                          onChange={(e) => updateField(idx, { crmMapping: e.target.value as CrmFieldMapping })}
                          className="w-full px-2.5 py-1.5 text-xs rounded-md border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900"
                        >
                          {CRM_MAPPINGS.map((m) => (
                            <option key={m.value} value={m.value}>
                              {m.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="sm:col-span-4">
                        <label className="block text-[11px] text-zinc-500 mb-1">API Key</label>
                        <input
                          type="text"
                          disabled={!canWrite}
                          value={fld.key}
                          onChange={(e) => updateField(idx, { key: toSnakeKey(e.target.value) })}
                          className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900"
                        />
                      </div>
                      <div className="sm:col-span-6">
                        <label className="block text-[11px] text-zinc-500 mb-1">Placeholder</label>
                        <input
                          type="text"
                          disabled={!canWrite || fld.type === 'checkbox'}
                          value={fld.placeholder}
                          onChange={(e) => updateField(idx, { placeholder: e.target.value })}
                          className="w-full px-2.5 py-1.5 text-xs rounded-md border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 disabled:opacity-50"
                        />
                      </div>
                      <div className="sm:col-span-2 flex items-end pb-1.5">
                        <label className="inline-flex items-center gap-1.5 text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer">
                          <input
                            type="checkbox"
                            disabled={!canWrite}
                            checked={fld.required}
                            onChange={(e) => updateField(idx, { required: e.target.checked })}
                            className="rounded border-zinc-300"
                          />
                          <span>Required</span>
                        </label>
                      </div>
                      {fld.type === 'select' && (
                        <div className="sm:col-span-12">
                          <label className="block text-[11px] text-zinc-500 mb-1">Dropdown Options (comma-separated)</label>
                          <input
                            type="text"
                            disabled={!canWrite}
                            value={(fld.options ?? []).join(', ')}
                            onChange={(e) =>
                              updateField(idx, {
                                options: e.target.value
                                  .split(',')
                                  .map((o) => o.trim())
                                  .filter(Boolean),
                              })
                            }
                            className="w-full px-2.5 py-1.5 text-xs rounded-md border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900"
                          />
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </form>

          {/* Right Column: Live Embed Preview */}
          <div className="xl:col-span-5 xl:sticky xl:top-20 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">Live Widget Preview</h3>
                <p className="text-xs text-zinc-500">Matches what visitors see on your website.</p>
              </div>
              <a
                href={`/?crm-form=${encodeURIComponent(selectedForm.slug)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Open Live Form</span>
              </a>
            </div>

            <div className="p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-100/80 dark:bg-zinc-950">
              {previewDone ? (
                <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-6 text-center space-y-3">
                  <Check className="w-8 h-8 text-emerald-600 mx-auto" />
                  <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">Preview Submission Triggered</p>
                  <p className="text-xs text-zinc-600 dark:text-zinc-400">
                    {draftSuccessMessage || 'Thank you! Our team has received your inquiry.'}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setPreviewDone(false);
                      setPreviewValues({});
                    }}
                    className="px-3.5 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs font-medium inline-flex items-center gap-1.5"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Reset Preview</span>
                  </button>
                </div>
              ) : (
                <CrmFormRenderer
                  headline={draftHeadline}
                  description={draftDescription}
                  submitLabel={draftSubmitLabel}
                  accentColor={draftAccentColor}
                  themeMode={draftThemeMode}
                  borderRadius={draftBorderRadius}
                  fields={draftFields}
                  values={previewValues}
                  onChange={(k, v) => setPreviewValues((prev) => ({ ...prev, [k]: v }))}
                  onSubmit={(e) => {
                    e.preventDefault();
                    setPreviewDone(true);
                  }}
                  previewOnly
                />
              )}
            </div>
          </div>
        </div>
      ) : subView === 'embed' && selectedForm ? (
        /* SUB-VIEW 2: EMBED & API SNIPPETS */
        <div className="p-4 sm:p-6 space-y-6">
          {selectedForm.status !== 'active' && (
            <div className="p-3.5 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-900 dark:text-amber-200">
              <span>
                This form is currently <strong>paused</strong>. External websites will receive an unavailable notice until you activate it.
              </span>
              {canWrite && (
                <button
                  type="button"
                  onClick={handleToggleStatus}
                  className="px-3 py-1.5 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-xs font-medium whitespace-nowrap"
                >
                  Activate Form Now
                </button>
              )}
            </div>
          )}

          {dirty && (
            <div className="p-3 rounded-xl border border-orange-200 dark:border-orange-900 bg-orange-50 dark:bg-orange-950/30 flex flex-wrap items-center justify-between gap-3 text-xs text-orange-900 dark:text-orange-200">
              <span>You have unsaved changes in the Builder tab. Save them so live embeds reflect your latest fields.</span>
              {canWrite && (
                <button
                  type="button"
                  onClick={() => handleSaveForm()}
                  className="px-3 py-1.5 rounded-lg bg-orange-700 hover:bg-orange-800 text-white text-xs font-medium whitespace-nowrap"
                >
                  Save Changes
                </button>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Method 1: Script Widget */}
            <div className="border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    1. Drop-In Website Widget (&lt;script&gt;)
                  </h3>
                  <p className="mt-1 text-xs text-zinc-500">
                    Shadow-DOM isolated widget that inherits zero CSS conflicts on WordPress, Webflow, Shopify, or custom HTML sites.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => copyText('script', scriptSnippet)}
                  className="px-3 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 hover:bg-zinc-50 dark:hover:bg-zinc-800"
                >
                  {copiedId === 'script' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedId === 'script' ? 'Copied' : 'Copy Code'}</span>
                </button>
              </div>
              <pre className="p-3.5 rounded-lg bg-zinc-950 text-zinc-100 text-[11px] font-mono overflow-x-auto leading-relaxed">
                <code>{scriptSnippet}</code>
              </pre>
            </div>

            {/* Method 2: Responsive Iframe */}
            <div className="border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    2. Responsive &lt;iframe&gt; Embed
                  </h3>
                  <p className="mt-1 text-xs text-zinc-500">
                    Sandboxed embed with automatic height resizing via <span className="font-mono">postMessage</span>.
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <select
                    value={iframeHeight}
                    onChange={(e) => setIframeHeight(e.target.value as '520' | '620' | '760')}
                    aria-label="Iframe fallback height"
                    className="px-2 py-1.5 text-xs font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                  >
                    <option value="520">520px</option>
                    <option value="620">620px</option>
                    <option value="760">760px</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => copyText('iframe', iframeSnippet)}
                    className="px-3 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap hover:bg-zinc-50 dark:hover:bg-zinc-800"
                  >
                    {copiedId === 'iframe' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedId === 'iframe' ? 'Copied' : 'Copy Code'}</span>
                  </button>
                </div>
              </div>
              <pre className="p-3.5 rounded-lg bg-zinc-950 text-zinc-100 text-[11px] font-mono overflow-x-auto leading-relaxed">
                <code>{iframeSnippet}</code>
              </pre>
            </div>

            {/* Method 3: Direct Public Link */}
            <div className="border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    3. Direct Shareable Form URL
                  </h3>
                  <p className="mt-1 text-xs text-zinc-500">
                    Link directly from email signatures, social bios, QR codes, or website navigation buttons.
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => copyText('url', directUrl)}
                    className="px-3 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap hover:bg-zinc-50 dark:hover:bg-zinc-800"
                  >
                    {copiedId === 'url' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedId === 'url' ? 'Copied' : 'Copy URL'}</span>
                  </button>
                  <a
                    href={directUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3 py-1.5 rounded-lg bg-orange-700 hover:bg-orange-800 text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Open</span>
                  </a>
                </div>
              </div>
              <div className="px-3.5 py-2.5 rounded-lg bg-zinc-100 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs font-mono text-zinc-800 dark:text-zinc-200 break-all">
                {directUrl}
              </div>
            </div>

            {/* Method 4: Headless Web App JSON API */}
            <div className="border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    4. Web App Headless JSON API (React / Next.js / Mobile)
                  </h3>
                  <p className="mt-1 text-xs text-zinc-500">
                    Post directly from your own custom frontend UI with full CORS support.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => copyText('api', apiSnippet)}
                  className="px-3 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 hover:bg-zinc-50 dark:hover:bg-zinc-800"
                >
                  {copiedId === 'api' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedId === 'api' ? 'Copied' : 'Copy Fetch'}</span>
                </button>
              </div>
              <pre className="p-3.5 rounded-lg bg-zinc-950 text-zinc-100 text-[11px] font-mono overflow-x-auto leading-relaxed">
                <code>{apiSnippet}</code>
              </pre>
            </div>
          </div>
        </div>
      ) : (
        /* SUB-VIEW 3: CAPTURED WEB LEADS */
        <div>
          <div className="p-4 sm:px-5 border-b border-zinc-200 dark:border-zinc-800 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <select
                value={leadFormFilter}
                onChange={(e) => setLeadFormFilter(e.target.value)}
                aria-label="Filter leads by web form"
                className="px-3 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              >
                <option value="all">All Web Forms ({submissions.length})</option>
                {forms.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name} ({f.submission_count ?? 0})
                  </option>
                ))}
              </select>

              <div className="inline-flex items-center p-1 rounded-lg bg-zinc-100 dark:bg-zinc-800/70">
                {(['all', 'new', 'reviewed', 'converted', 'archived'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setLeadStatusFilter(st)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md capitalize transition-colors whitespace-nowrap ${
                      leadStatusFilter === st
                        ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 shadow-xs'
                        : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900'
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-2.5">
              <div className="relative flex-1 sm:w-64">
                <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={leadSearch}
                  onChange={(e) => setLeadSearch(e.target.value)}
                  placeholder="Search lead, company, origin..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                />
              </div>
              <button
                type="button"
                onClick={handleExportLeadsPdf}
                className="px-3 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <FileDown className="w-3.5 h-3.5" />
                <span>Export PDF</span>
              </button>
            </div>
          </div>

          {filteredSubmissions.length === 0 ? (
            <div className="p-12 text-center">
              <p className="text-sm font-medium text-zinc-800 dark:text-zinc-200">No web submissions match this filter</p>
              <p className="mt-1 text-xs text-zinc-500">
                Embed a form on your website or open the live form link to capture new CRM leads.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-950/50 text-xs text-zinc-500">
                    <th className="py-3 px-4 font-medium">Lead Ref</th>
                    <th className="py-3 px-4 font-medium">Organization &amp; Contact</th>
                    <th className="py-3 px-4 font-medium">Form &amp; Origin</th>
                    <th className="py-3 px-4 font-medium">CRM Record</th>
                    <th className="py-3 px-4 font-medium">Status</th>
                    <th className="py-3 px-4 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                  {filteredSubmissions.map((sub) => {
                    const originHref = safeOriginHref(sub.source_origin);
                    return (
                      <tr key={sub.id} className="hover:bg-zinc-50 dark:hover:bg-zinc-800/40 transition-colors">
                        <td className="py-3 px-4 align-top">
                          <div className="font-mono text-xs font-medium text-orange-700 dark:text-orange-400 tabular-nums">
                            {sub.ref}
                          </div>
                          <div className="text-[11px] text-zinc-500 tabular-nums">{formatDate(sub.created_at)}</div>
                        </td>
                        <td className="py-3 px-4 align-top">
                          <div className="font-medium text-xs text-zinc-900 dark:text-zinc-100">
                            {sub.company_name || sub.contact_name || 'Anonymous Inquiry'}
                          </div>
                          <div className="text-xs text-zinc-600 dark:text-zinc-400">
                            {[sub.contact_name, sub.job_title].filter(Boolean).join(' · ') || '—'}
                          </div>
                          <div className="text-[11px] text-zinc-500">
                            {[sub.email, sub.phone].filter(Boolean).join(' · ') || '—'}
                          </div>
                        </td>
                        <td className="py-3 px-4 align-top text-xs">
                          <div className="font-medium text-zinc-800 dark:text-zinc-200">{sub.form_name || sub.form_ref}</div>
                          {originHref ? (
                            <a
                              href={originHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-[11px] text-zinc-500 hover:text-orange-700 dark:hover:text-orange-400 underline truncate block max-w-[220px]"
                            >
                              {sub.source_origin}
                            </a>
                          ) : (
                            <div className="text-[11px] text-zinc-500 truncate max-w-[220px]">
                              {sub.source_origin || 'Direct submission'}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 align-top text-xs">
                          {sub.third_party_id ? (
                            <button
                              type="button"
                              onClick={() => onOpenPartyCard(sub.third_party_id!)}
                              className="text-left group"
                            >
                              <div className="font-mono font-medium text-orange-700 dark:text-orange-400 group-hover:underline">
                                {sub.third_party_ref}
                              </div>
                              <div className="text-[11px] text-zinc-500 truncate max-w-[160px]">
                                {sub.third_party_name}
                              </div>
                            </button>
                          ) : canWrite ? (
                            <button
                              type="button"
                              disabled={convertingId === sub.id}
                              onClick={() => handleConvertSubmission(sub.id)}
                              className="px-2.5 py-1 rounded-md border border-orange-300 dark:border-orange-800 text-[11px] font-medium text-orange-700 dark:text-orange-300 hover:bg-orange-50 dark:hover:bg-orange-950/40 inline-flex items-center gap-1 whitespace-nowrap disabled:opacity-50"
                            >
                              <UserPlus className="w-3 h-3" />
                              <span>{convertingId === sub.id ? 'Adding...' : 'Add to CRM'}</span>
                            </button>
                          ) : (
                            <span className="text-xs text-zinc-400">Unlinked</span>
                          )}
                        </td>
                        <td className="py-3 px-4 align-top">
                          {canWrite ? (
                            <select
                              value={sub.lead_status}
                              onChange={(e) =>
                                handleStatusChange(sub.id, e.target.value as CrmWebSubmission['lead_status'])
                              }
                              aria-label={`Lead status for ${sub.ref}`}
                              className="px-2 py-1 text-xs rounded-md border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                            >
                              <option value="new">New Lead</option>
                              <option value="reviewed">Reviewed</option>
                              <option value="converted">Converted</option>
                              <option value="archived">Archived</option>
                            </select>
                          ) : (
                            <StatusText status={sub.lead_status} />
                          )}
                        </td>
                        <td className="py-3 px-4 align-top text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setInspectLead(sub)}
                              title="Inspect submission"
                              aria-label={`Inspect ${sub.ref}`}
                              className="p-1.5 rounded-md text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                            {canDelete && (
                              <button
                                type="button"
                                onClick={() =>
                                  setDeleteTarget({
                                    endpoint: `/api/crm-form-submissions/${sub.id}`,
                                    label: `${sub.ref} (${sub.company_name || sub.contact_name || 'Submission'})`,
                                    kind: 'submission',
                                  })
                                }
                                title="Delete submission"
                                aria-label={`Delete ${sub.ref}`}
                                className="p-1.5 rounded-md text-zinc-500 hover:text-red-600 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Create New Web Form Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="New Embeddable CRM Web Form"
        subtitle="Create a lead capture form to embed on your website, landing pages, or web apps."
      >
        <form onSubmit={handleCreateForm} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">Form Name</label>
            <input
              type="text"
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="e.g., Website Contact & Quote Form"
              className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">Public Headline</label>
            <input
              type="text"
              value={newHeadline}
              onChange={(e) => setNewHeadline(e.target.value)}
              placeholder="e.g., Request a Project Quote"
              className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">Starter Template</label>
              <select
                value={newPreset}
                onChange={(e) => setNewPreset(e.target.value as typeof newPreset)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              >
                <option value="quote">Contact &amp; Quote Request</option>
                <option value="product">Product Pricing Inquiry</option>
                <option value="partner">Partner / Reseller Application</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">CRM Classification</label>
              <select
                value={newPartyType}
                onChange={(e) => setNewPartyType(e.target.value as typeof newPartyType)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              >
                <option value="prospect">Prospect</option>
                <option value="customer">Customer</option>
                <option value="supplier">Supplier</option>
                <option value="customer_supplier">Customer &amp; Supplier</option>
              </select>
            </div>
          </div>
          <label className="inline-flex items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer">
            <input
              type="checkbox"
              checked={newAutoCreate}
              onChange={(e) => setNewAutoCreate(e.target.checked)}
              className="rounded border-zinc-300"
            />
            <span>Automatically create CRM Third Party &amp; Primary Contact on submit</span>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="px-4 py-2 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={creating}
              className="px-4 py-2 rounded-lg bg-orange-700 hover:bg-orange-800 disabled:opacity-60 text-white text-xs font-medium"
            >
              {creating ? 'Creating...' : 'Create Web Form'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Inspect Web Submission Modal */}
      <Modal
        open={Boolean(inspectLead)}
        onClose={() => setInspectLead(null)}
        title={inspectLead ? `${inspectLead.ref} — Web Lead Details` : ''}
        subtitle={
          inspectLead
            ? `${inspectLead.form_name || inspectLead.form_ref} · Captured ${formatDate(inspectLead.created_at)}`
            : ''
        }
        maxWidthClass="max-w-xl"
      >
        {inspectLead && (
          <div className="space-y-5">
            <div className="grid grid-cols-2 gap-3 text-xs border-b border-zinc-200 dark:border-zinc-800 pb-4">
              <div>
                <div className="text-zinc-500">Organization</div>
                <div className="mt-0.5 font-medium text-zinc-900 dark:text-zinc-100">{inspectLead.company_name || '—'}</div>
              </div>
              <div>
                <div className="text-zinc-500">Contact</div>
                <div className="mt-0.5 font-medium text-zinc-900 dark:text-zinc-100">{inspectLead.contact_name || '—'}</div>
              </div>
              <div>
                <div className="text-zinc-500">Email</div>
                <div className="mt-0.5 text-zinc-800 dark:text-zinc-200">{inspectLead.email || '—'}</div>
              </div>
              <div>
                <div className="text-zinc-500">Phone</div>
                <div className="mt-0.5 font-mono text-zinc-800 dark:text-zinc-200">{inspectLead.phone || '—'}</div>
              </div>
              <div className="col-span-2">
                <div className="text-zinc-500">Source URL / Origin</div>
                <div className="mt-0.5 font-mono text-[11px] text-zinc-700 dark:text-zinc-300 break-all">
                  {inspectLead.source_origin || 'Direct link submission'}
                </div>
              </div>
            </div>

            <div>
              <h4 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 mb-2">Submitted Responses</h4>
              <div className="divide-y divide-zinc-100 dark:divide-zinc-800 border border-zinc-200 dark:border-zinc-800 rounded-lg text-xs">
                {(() => {
                  let parsed: Record<string, unknown> = {};
                  try {
                    parsed = JSON.parse(inspectLead.responses_json || '{}');
                  } catch {
                    parsed = {};
                  }
                  const entries = Object.entries(parsed);
                  if (entries.length === 0) {
                    return <div className="p-3 text-zinc-500">No structured response payload recorded.</div>;
                  }
                  const matchedForm = forms.find((f) => f.id === inspectLead.form_id);
                  const fieldLabels = new Map(
                    parseCrmFormFields(matchedForm?.fields_json).map((fld) => [fld.key, fld.label])
                  );
                  return entries.map(([k, v]) => (
                    <div key={k} className="px-3 py-2.5 flex flex-col sm:flex-row sm:justify-between gap-1">
                      <span className="text-zinc-500 font-medium">{fieldLabels.get(k) || k}</span>
                      <span className="text-zinc-900 dark:text-zinc-100 sm:text-right whitespace-pre-wrap">
                        {String(v || '—')}
                      </span>
                    </div>
                  ));
                })()}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-zinc-200 dark:border-zinc-800">
              {inspectLead.third_party_id ? (
                <button
                  type="button"
                  onClick={() => {
                    const pid = inspectLead.third_party_id!;
                    setInspectLead(null);
                    onOpenPartyCard(pid);
                  }}
                  className="px-3.5 py-2 rounded-lg border border-orange-300 dark:border-orange-800 text-xs font-medium text-orange-700 dark:text-orange-300 hover:bg-orange-50 dark:hover:bg-orange-950/40 inline-flex items-center gap-1.5"
                >
                  <span>Open CRM Record ({inspectLead.third_party_ref})</span>
                </button>
              ) : canWrite ? (
                <button
                  type="button"
                  disabled={convertingId === inspectLead.id}
                  onClick={() => handleConvertSubmission(inspectLead.id)}
                  className="px-4 py-2 rounded-lg bg-orange-700 hover:bg-orange-800 text-white text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-60"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>{convertingId === inspectLead.id ? 'Converting...' : 'Add to CRM Directory'}</span>
                </button>
              ) : (
                <span />
              )}
              <button
                type="button"
                onClick={() => setInspectLead(null)}
                className="px-4 py-2 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs font-medium"
              >
                Close
              </button>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        itemLabel={deleteTarget?.label ?? ''}
        warning={deleteTarget?.warning}
        loading={deleteLoading}
        error={deleteError}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={executeDelete}
      />
    </div>
  );
}

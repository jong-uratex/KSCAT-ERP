import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  Check,
  Code2,
  Copy,
  CopyPlus,
  ExternalLink,
  Eye,
  FileDown,
  Globe,
  GripVertical,
  Pause,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Save,
  Search,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { formatDateRangeLabel, matchesDateRange } from '../../lib/dateRange';
import { formatDate } from '../../lib/format';
import { exportTableToPdf } from '../../lib/pdfExport';
import type {
  CrmFieldMapping,
  CrmFieldType,
  CrmWebForm,
  CrmWebFormField,
  CrmWebSubmission,
} from '../../types/erp';
import { DateRangeFilterToolbar } from '../DateRangeFilterToolbar';
import { ConfirmDeleteModal, Modal } from '../Modal';
import { FeatureGuide } from '../FeatureGuide';
import { StatusText } from '../StatusText';
import { CrmFormRenderer, parseCrmFormFields, sanitizeAccentHex } from './CrmFormRenderer';

const LIST_SECTION_GUIDES: Record<'forms' | 'submissions', { title: string; description: string }> = {
  forms: {
    title: 'Web Forms Directory',
    description: 'Create and manage embeddable contact or quote forms, toggle active status, or click any form to customize fields and publish.',
  },
  submissions: {
    title: 'Captured Website Leads',
    description: 'Review form submissions from external websites and applications, update lead stages, or convert qualified inquiries into CRM records.',
  },
};

const EDITOR_TAB_GUIDES: Record<'elements' | 'appearance' | 'settings' | 'publish' | 'submissions', { title: string; description: string }> = {
  elements: {
    title: 'Form Elements & CRM Field Mapping',
    description: 'Add, reorder, or configure form fields and map each input to CRM company, contact, or notes attributes.',
  },
  appearance: {
    title: 'Theme & Branding Customization',
    description: 'Adjust the form headline, intro text, accent color, card border radius, and submit button copy.',
  },
  settings: {
    title: 'Confirmation & Security Settings',
    description: 'Set post-submit confirmation messages, redirect URLs, notification emails, and allowed embed origin domains.',
  },
  publish: {
    title: 'Embed Code & API Integration',
    description: 'Copy the HTML script snippet, responsive iframe embed, direct hosted link, or JSON submission endpoint for your site.',
  },
  submissions: {
    title: 'Form-Scoped Submissions',
    description: 'Inspect leads submitted through this specific form and convert new contacts directly into your CRM directory.',
  },
};

interface CrmFormBuilderTabProps {
  canWrite: boolean;
  canDelete: boolean;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
  onOpenPartyCard: (partyId: number) => void;
  onDirectoryUpdated: () => void;
  onFormCountChange?: (count: number) => void;
}

const ACCENT_SWATCHES = ['#18181B', '#C2410C', '#0F766E', '#1D4ED8', '#7C3AED', '#BE123C'];

const FIELD_TYPE_LABELS: Record<CrmFieldType, string> = {
  text: 'Short text',
  email: 'Email',
  tel: 'Phone',
  textarea: 'Textarea',
  select: 'Dropdown',
  checkbox: 'Checkbox',
  number: 'Number',
  date: 'Date',
  url: 'Website URL',
};

const FIELD_TYPES: Array<{ value: CrmFieldType; label: string }> = [
  { value: 'text', label: 'Short text' },
  { value: 'email', label: 'Email' },
  { value: 'tel', label: 'Phone' },
  { value: 'textarea', label: 'Textarea' },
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

interface ElementCatalogItem {
  group: 'contact' | 'input';
  key: string;
  label: string;
  type: CrmFieldType;
  placeholder: string;
  required?: boolean;
  options?: string[];
  width?: 'full' | 'half';
  crmMapping: CrmFieldMapping;
}

const ELEMENT_CATALOG: ElementCatalogItem[] = [
  { group: 'contact', key: 'email', label: 'Email address', type: 'email', placeholder: 'name@company.com', required: true, crmMapping: 'email' },
  { group: 'contact', key: 'full_name', label: 'Full name', type: 'text', placeholder: 'Jane Doe', required: true, crmMapping: 'full_name' },
  { group: 'contact', key: 'first_name', label: 'First name', type: 'text', placeholder: 'Jane', width: 'half', crmMapping: 'contact_first_name' },
  { group: 'contact', key: 'last_name', label: 'Last name', type: 'text', placeholder: 'Doe', width: 'half', crmMapping: 'contact_last_name' },
  { group: 'contact', key: 'phone', label: 'Phone number', type: 'tel', placeholder: '+1 555 014 8800', crmMapping: 'phone' },
  { group: 'contact', key: 'company_name', label: 'Company name', type: 'text', placeholder: 'Acme Industries', crmMapping: 'company_name' },
  { group: 'contact', key: 'job_title', label: 'Job title', type: 'text', placeholder: 'Operations Manager', crmMapping: 'job_title' },
  { group: 'contact', key: 'website', label: 'Website URL', type: 'url', placeholder: 'https://company.com', crmMapping: 'website' },
  { group: 'contact', key: 'city', label: 'City', type: 'text', placeholder: 'Singapore', width: 'half', crmMapping: 'city' },
  { group: 'contact', key: 'country', label: 'Country', type: 'text', placeholder: 'Singapore', width: 'half', crmMapping: 'country' },
  { group: 'input', key: 'short_text', label: 'Text field', type: 'text', placeholder: 'Enter response...', crmMapping: 'none' },
  { group: 'input', key: 'message', label: 'Message / Notes', type: 'textarea', placeholder: 'How can our team help you?', crmMapping: 'notes' },
  { group: 'input', key: 'topic', label: 'Dropdown select', type: 'select', placeholder: 'Select an option...', options: ['Sales & Quotes', 'Product Support', 'Partnership'], crmMapping: 'notes' },
  { group: 'input', key: 'quantity', label: 'Number', type: 'number', placeholder: '0', crmMapping: 'none' },
  { group: 'input', key: 'preferred_date', label: 'Date picker', type: 'date', placeholder: '', crmMapping: 'none' },
  { group: 'input', key: 'consent', label: 'I agree to receive follow-up communications.', type: 'checkbox', placeholder: '', required: true, crmMapping: 'none' },
];

const STARTER_TEMPLATES: Record<'contact' | 'quote' | 'partner', CrmWebFormField[]> = {
  contact: [
    { id: 'f_email', key: 'email', label: 'Email', type: 'email', required: true, placeholder: '', crmMapping: 'email', width: 'full' },
  ],
  quote: [
    { id: 'f_company', key: 'company_name', label: 'Company / Organization', type: 'text', required: true, placeholder: 'Acme Industries', crmMapping: 'company_name', width: 'full' },
    { id: 'f_name', key: 'full_name', label: 'Full name', type: 'text', required: true, placeholder: 'Jane Doe', crmMapping: 'full_name', width: 'half' },
    { id: 'f_email', key: 'email', label: 'Work email', type: 'email', required: true, placeholder: 'jane@acme.com', crmMapping: 'email', width: 'half' },
    { id: 'f_phone', key: 'phone', label: 'Phone number', type: 'tel', required: false, placeholder: '+1 555 014 8800', crmMapping: 'phone', width: 'full' },
    { id: 'f_interest', key: 'interest_area', label: 'Area of interest', type: 'select', required: true, placeholder: 'Select a solution...', options: ['Custom Fabrication', 'Turnkey Automation', 'Equipment Supply', 'Maintenance & Support'], crmMapping: 'notes', width: 'full' },
    { id: 'f_message', key: 'message', label: 'Project scope & notes', type: 'textarea', required: false, placeholder: 'Tell us about your requirements...', crmMapping: 'notes', width: 'full' },
  ],
  partner: [
    { id: 'f_company', key: 'company_name', label: 'Partner organization', type: 'text', required: true, placeholder: 'Regional Distributors Co.', crmMapping: 'company_name', width: 'full' },
    { id: 'f_name', key: 'full_name', label: 'Contact name', type: 'text', required: true, placeholder: 'Morgan Lee', crmMapping: 'full_name', width: 'half' },
    { id: 'f_email', key: 'email', label: 'Work email', type: 'email', required: true, placeholder: 'alliances@partner.com', crmMapping: 'email', width: 'half' },
    { id: 'f_website', key: 'website', label: 'Website', type: 'url', required: false, placeholder: 'https://partner.com', crmMapping: 'website', width: 'half' },
    { id: 'f_country', key: 'country', label: 'Territory / Country', type: 'text', required: true, placeholder: 'Singapore', crmMapping: 'country', width: 'half' },
    { id: 'f_notes', key: 'notes', label: 'Capabilities', type: 'textarea', required: false, placeholder: 'Describe your distribution coverage...', crmMapping: 'notes', width: 'full' },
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

  // Two-level navigation: 'list' (Forms & Submissions index) vs 'editor' (Hulk-style form editor)
  const [viewMode, setViewMode] = useState<'list' | 'editor'>('list');
  const [listSection, setListSection] = useState<'forms' | 'submissions'>('forms');
  const [formSearch, setFormSearch] = useState('');

  // Editor state
  const [selectedFormId, setSelectedFormId] = useState<number | null>(null);
  const [editorTab, setEditorTab] = useState<'elements' | 'appearance' | 'settings' | 'publish' | 'submissions'>('elements');
  const [elementPanel, setElementPanel] = useState<'list' | 'edit' | 'catalog'>('list');
  const [editingFieldId, setEditingFieldId] = useState<string | null>(null);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [interactivePreview, setInteractivePreview] = useState(false);

  // Form draft fields
  const [draftName, setDraftName] = useState('');
  const [draftSlug, setDraftSlug] = useState('');
  const [draftHeadline, setDraftHeadline] = useState('');
  const [draftDescription, setDraftDescription] = useState('');
  const [draftSubmitLabel, setDraftSubmitLabel] = useState('Submit');
  const [draftSuccessMessage, setDraftSuccessMessage] = useState('');
  const [draftRedirectUrl, setDraftRedirectUrl] = useState('');
  const [draftPartyType, setDraftPartyType] = useState<'prospect' | 'customer' | 'supplier' | 'customer_supplier'>('prospect');
  const [draftAutoCreate, setDraftAutoCreate] = useState(true);
  const [draftAccentColor, setDraftAccentColor] = useState('#18181B');
  const [draftThemeMode, setDraftThemeMode] = useState<'light' | 'dark' | 'auto'>('light');
  const [draftBorderRadius, setDraftBorderRadius] = useState<'sharp' | 'rounded' | 'soft'>('rounded');
  const [draftAllowedOrigins, setDraftAllowedOrigins] = useState('*');
  const [draftFields, setDraftFields] = useState<CrmWebFormField[]>([]);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);

  // Live preview state
  const [previewValues, setPreviewValues] = useState<Record<string, string | boolean>>({});
  const [previewDone, setPreviewDone] = useState(false);

  // Publish / Embed state
  const [iframeHeight, setIframeHeight] = useState<'520' | '620' | '760'>('620');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Create modal
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newHeadline, setNewHeadline] = useState('');
  const [newPreset, setNewPreset] = useState<'contact' | 'quote' | 'partner'>('quote');
  const [newPartyType, setNewPartyType] = useState<'prospect' | 'customer' | 'supplier' | 'customer_supplier'>('prospect');
  const [newAutoCreate, setNewAutoCreate] = useState(true);
  const [creating, setCreating] = useState(false);

  // Submissions filters & inspect modal
  const [leadFormFilter, setLeadFormFilter] = useState<string>('all');
  const [leadStatusFilter, setLeadStatusFilter] = useState<'all' | 'new' | 'reviewed' | 'converted' | 'archived'>('all');
  const [leadSearch, setLeadSearch] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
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
    setDraftSubmitLabel(selectedForm.submit_label || 'Submit');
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

  function openFormEditor(formId: number, initialTab: typeof editorTab = 'elements') {
    setSelectedFormId(formId);
    setEditorTab(initialTab);
    setElementPanel('list');
    setEditingFieldId(null);
    setInteractivePreview(false);
    setViewMode('editor');
  }

  function updateFieldById(id: string, patch: Partial<CrmWebFormField>) {
    setDraftFields((prev) =>
      prev.map((f) => {
        if (f.id !== id) return f;
        const next = { ...f, ...patch };
        if (patch.type === 'select' && (!next.options || next.options.length === 0)) {
          next.options = ['Option 1', 'Option 2'];
        }
        return next;
      })
    );
    setDirty(true);
  }

  function addCatalogElement(item: ElementCatalogItem) {
    const existingKeys = new Set(draftFields.map((f) => f.key));
    let candidateKey = item.key;
    let suffix = 2;
    while (existingKeys.has(candidateKey)) {
      candidateKey = `${item.key}_${suffix}`;
      suffix += 1;
    }
    const uid = `f_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
    const nextField: CrmWebFormField = {
      id: uid,
      key: candidateKey,
      label: item.label,
      type: item.type,
      required: Boolean(item.required),
      placeholder: item.placeholder,
      options: item.options ? [...item.options] : undefined,
      width: item.width || 'full',
      crmMapping: item.crmMapping,
    };
    setDraftFields((prev) => [...prev, nextField]);
    setEditingFieldId(uid);
    setElementPanel('edit');
    setDirty(true);
  }

  function duplicateElement(idx: number) {
    const source = draftFields[idx];
    if (!source) return;
    const existingKeys = new Set(draftFields.map((f) => f.key));
    let candidateKey = `${source.key}_copy`;
    let suffix = 2;
    while (existingKeys.has(candidateKey)) {
      candidateKey = `${source.key}_copy_${suffix}`;
      suffix += 1;
    }
    const uid = `f_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
    const clone: CrmWebFormField = {
      ...source,
      id: uid,
      key: candidateKey,
      label: `${source.label} (Copy)`,
      options: source.options ? [...source.options] : undefined,
    };
    setDraftFields((prev) => {
      const next = [...prev];
      next.splice(idx + 1, 0, clone);
      return next;
    });
    setDirty(true);
  }

  function removeElement(id: string) {
    setDraftFields((prev) => prev.filter((f) => f.id !== id));
    if (editingFieldId === id) {
      setEditingFieldId(null);
      setElementPanel('list');
    }
    setDirty(true);
  }

  function reorderElements(fromIdx: number, toIdx: number) {
    if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0 || fromIdx >= draftFields.length || toIdx >= draftFields.length) {
      return;
    }
    setDraftFields((prev) => {
      const copy = [...prev];
      const [moved] = copy.splice(fromIdx, 1);
      copy.splice(toIdx, 0, moved);
      return copy;
    });
    setDirty(true);
  }

  async function handleSaveForm() {
    if (!selectedForm) return;
    if (draftFields.length === 0) {
      onNotify('Add at least one element before saving.', 'error');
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
      onNotify(`Saved form "${updated.name}".`);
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
          submitLabel: 'Submit',
          accentColor: '#18181B',
          defaultPartyType: newPartyType,
          autoCreateCrm: newAutoCreate,
          fields: STARTER_TEMPLATES[newPreset],
        },
      });
      setCreateOpen(false);
      setNewName('');
      setNewHeadline('');
      await loadForms(false);
      openFormEditor(created.id, 'elements');
      onNotify(`Created form "${created.name}".`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to create form.', 'error');
    } finally {
      setCreating(false);
    }
  }

  async function handleDuplicateForm(formToCopy: CrmWebForm) {
    try {
      const copy = await apiRequest<CrmWebForm>('/api/crm-forms', {
        method: 'POST',
        body: {
          name: `${formToCopy.name} (Copy)`,
          headline: formToCopy.headline,
          description: formToCopy.description,
          submitLabel: formToCopy.submit_label,
          successMessage: formToCopy.success_message,
          redirectUrl: formToCopy.redirect_url,
          defaultPartyType: formToCopy.default_party_type,
          autoCreateCrm: formToCopy.auto_create_crm === 1,
          accentColor: formToCopy.accent_color,
          themeMode: formToCopy.theme_mode,
          borderRadius: formToCopy.border_radius,
          allowedOrigins: formToCopy.allowed_origins,
          fields: parseCrmFormFields(formToCopy.fields_json),
        },
      });
      await loadForms(false);
      setSelectedFormId(copy.id);
      onNotify(`Duplicated "${formToCopy.name}".`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to duplicate form.', 'error');
    }
  }

  async function handleToggleStatus(formTarget: CrmWebForm) {
    const nextStatus = formTarget.status === 'active' ? 'paused' : 'active';
    try {
      const updated = await apiRequest<CrmWebForm>(`/api/crm-forms/${formTarget.id}`, {
        method: 'PUT',
        body: { status: nextStatus },
      });
      setForms((prev) => prev.map((f) => (f.id === updated.id ? updated : f)));
      onNotify(nextStatus === 'active' ? 'Form activated.' : 'Form paused.');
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
      if (deleteTarget.kind === 'form') setViewMode('list');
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

  const editingField = useMemo(
    () => draftFields.find((f) => f.id === editingFieldId) ?? null,
    [draftFields, editingFieldId]
  );

  const filteredForms = useMemo(() => {
    const q = formSearch.trim().toLowerCase();
    if (!q) return forms;
    return forms.filter(
      (f) =>
        f.name.toLowerCase().includes(q) ||
        f.ref.toLowerCase().includes(q) ||
        f.slug.toLowerCase().includes(q)
    );
  }, [forms, formSearch]);

  const filteredSubmissions = useMemo(() => {
    const q = leadSearch.trim().toLowerCase();
    const activeFormFilter = viewMode === 'editor' && selectedForm ? String(selectedForm.id) : leadFormFilter;
    return submissions.filter((s) => {
      if (activeFormFilter !== 'all' && String(s.form_id) !== activeFormFilter) return false;
      if (leadStatusFilter !== 'all' && s.lead_status !== leadStatusFilter) return false;
      if (!matchesDateRange(s.created_at, dateFrom, dateTo)) return false;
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
  }, [submissions, viewMode, selectedForm, leadFormFilter, leadStatusFilter, leadSearch, dateFrom, dateTo]);

  const formScopedSubmissionCount = useMemo(
    () => (selectedForm ? submissions.filter((s) => s.form_id === selectedForm.id).length : 0),
    [submissions, selectedForm]
  );

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const activeSlug = draftSlug || selectedForm?.slug || 'website-quote-request';
  const scriptSnippet = `<div id="kscat-form-${activeSlug}"></div>
<script src="${origin}/api/public/crm-forms/${activeSlug}/embed.js" async></script>`;

  const iframeSnippet = `<iframe
  id="kscat-iframe-${activeSlug}"
  src="${origin}/?crm-form=${activeSlug}&embed=1"
  title="${draftHeadline || selectedForm?.headline || 'Form'}"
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

  function handleExportLeadsPdf() {
    const today = new Date().toISOString().slice(0, 10);
    exportTableToPdf({
      title: 'CRM Web Form Submissions',
      subtitle: 'Embedded Website & External App Lead Captures',
      moduleLabel: 'CRM & Directory',
      filename: `kscat-web-leads-${today}.pdf`,
      orientation: 'landscape',
      metadata: [
        {
          label: 'Scope',
          value:
            viewMode === 'editor' && selectedForm
              ? selectedForm.name
              : leadFormFilter === 'all'
                ? 'All Forms'
                : (forms.find((f) => String(f.id) === leadFormFilter)?.name ?? 'Filtered'),
        },
        { label: 'Status Filter', value: leadStatusFilter.toUpperCase() },
        { label: 'Date Range', value: formatDateRangeLabel(dateFrom, dateTo) },
        { label: 'Leads Exported', value: String(filteredSubmissions.length) },
      ],
      columns: [
        { header: 'Lead Ref', key: 'ref', width: 24 },
        { header: 'Form', format: (s: CrmWebSubmission) => s.form_name || '-' },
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

  function renderSubmissionsTable() {
    return (
      <div>
        <div className="p-4 sm:px-5 border-b border-zinc-200 dark:border-zinc-800 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            {viewMode === 'list' && (
              <select
                value={leadFormFilter}
                onChange={(e) => setLeadFormFilter(e.target.value)}
                aria-label="Filter submissions by form"
                className="px-3 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              >
                <option value="all">All Forms ({submissions.length})</option>
                {forms.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name} ({f.submission_count ?? 0})
                  </option>
                ))}
              </select>
            )}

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
                placeholder="Search lead, company, email..."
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

        <div className="px-4 sm:px-5 py-2.5 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-950/30">
          <DateRangeFilterToolbar
            compact
            scopeLabel="Captured Date"
            dateFrom={dateFrom}
            dateTo={dateTo}
            onChange={(from, to) => {
              setDateFrom(from);
              setDateTo(to);
            }}
            filteredCount={filteredSubmissions.length}
            totalCount={viewMode === 'editor' && selectedForm ? formScopedSubmissionCount : submissions.length}
          />
        </div>

        {filteredSubmissions.length === 0 ? (
          <div className="p-12 text-center">
            <p className="text-sm font-medium text-zinc-800 dark:text-zinc-200">
              {dateFrom || dateTo || leadSearch || leadStatusFilter !== 'all'
                ? 'No submissions match your active filters'
                : 'No form submissions yet'}
            </p>
            <p className="mt-1 text-xs text-zinc-500">
              {dateFrom || dateTo || leadSearch || leadStatusFilter !== 'all'
                ? 'Adjust or clear the date range, status, or search filter to view captured leads.'
                : 'Publish your embed code or share the direct link to start receiving leads in CRM.'}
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
    );
  }

  if (loading) {
    return <div className="p-8 text-center text-sm text-zinc-500">Loading web form builder...</div>;
  }

  return (
    <div>
      {viewMode === 'list' ? (
        /* LEVEL 1: FORMS & SUBMISSIONS INDEX */
        <div className="divide-y divide-zinc-200 dark:divide-zinc-800">
          <div className="p-4 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <div className="inline-flex items-center p-1 rounded-lg bg-zinc-100 dark:bg-zinc-800">
                <button
                  type="button"
                  onClick={() => setListSection('forms')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                    listSection === 'forms'
                      ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 shadow-xs'
                      : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                  }`}
                >
                  Forms ({forms.length})
                </button>
                <button
                  type="button"
                  onClick={() => setListSection('submissions')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                    listSection === 'submissions'
                      ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 shadow-xs'
                      : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                  }`}
                >
                  Submissions ({submissions.length})
                </button>
              </div>
              <div className="text-xs text-zinc-500">
                Build embeddable contact &amp; quote forms for websites and web applications.
              </div>
            </div>

            <div className="flex items-center gap-2.5">
              {listSection === 'forms' && forms.length > 0 && (
                <div className="relative flex-1 sm:w-56">
                  <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    value={formSearch}
                    onChange={(e) => setFormSearch(e.target.value)}
                    placeholder="Search forms..."
                    className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                  />
                </div>
              )}
              {canWrite && (
                <button
                  type="button"
                  onClick={() => setCreateOpen(true)}
                  className="px-4 py-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 dark:bg-orange-700 dark:hover:bg-orange-800 text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Create form</span>
                </button>
              )}
            </div>
          </div>

          <div className="px-4 sm:px-5 py-3">
            <FeatureGuide
              title={LIST_SECTION_GUIDES[listSection].title}
              description={LIST_SECTION_GUIDES[listSection].description}
            />
          </div>

          {listSection === 'submissions' ? (
            renderSubmissionsTable()
          ) : filteredForms.length === 0 ? (
            <div className="p-12 text-center space-y-3">
              <Globe className="w-8 h-8 text-zinc-400 mx-auto" />
              <div>
                <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  {forms.length === 0 ? 'No Web Forms Created Yet' : 'No Forms Match Your Search'}
                </p>
                <p className="mt-1 text-xs text-zinc-500 max-w-md mx-auto">
                  Create a contact or quote form with drag-and-drop elements and embed it anywhere via script or iframe.
                </p>
              </div>
              {canWrite && forms.length === 0 && (
                <button
                  type="button"
                  onClick={() => setCreateOpen(true)}
                  className="px-4 py-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 dark:bg-orange-700 dark:hover:bg-orange-800 text-white text-xs font-medium inline-flex items-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Create form</span>
                </button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-950/50 text-xs text-zinc-500">
                    <th className="py-3 px-4 font-medium">Form Name</th>
                    <th className="py-3 px-4 font-medium">Embed Slug</th>
                    <th className="py-3 px-4 font-medium text-right">Submissions</th>
                    <th className="py-3 px-4 font-medium text-right">CRM Synced</th>
                    <th className="py-3 px-4 font-medium">Status</th>
                    <th className="py-3 px-4 font-medium">Updated</th>
                    <th className="py-3 px-4 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                  {filteredForms.map((f) => (
                    <tr
                      key={f.id}
                      onClick={() => openFormEditor(f.id, 'elements')}
                      className="cursor-pointer hover:bg-zinc-50 dark:hover:bg-zinc-800/40 transition-colors"
                    >
                      <td className="py-3 px-4">
                        <div className="font-medium text-xs text-zinc-900 dark:text-zinc-100">{f.name}</div>
                        <div className="text-[11px] font-mono text-zinc-500">{f.ref} · {parseCrmFormFields(f.fields_json).length} elements</div>
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-zinc-600 dark:text-zinc-400">
                        /{f.slug}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-xs text-right text-zinc-900 dark:text-zinc-100">
                        {f.submission_count ?? 0}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-xs text-right text-zinc-600 dark:text-zinc-400">
                        {f.converted_count ?? 0}
                      </td>
                      <td className="py-3 px-4">
                        <StatusText status={f.status} />
                      </td>
                      <td className="py-3 px-4 text-xs text-zinc-500 tabular-nums">
                        {formatDate(f.updated_at)}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openFormEditor(f.id, 'elements')}
                            title="Edit form elements"
                            aria-label={`Edit ${f.name}`}
                            className="p-1.5 rounded-md text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openFormEditor(f.id, 'publish')}
                            title="Publish & embed code"
                            aria-label={`Publish ${f.name}`}
                            className="p-1.5 rounded-md text-zinc-500 hover:text-orange-700 dark:hover:text-orange-400 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                          >
                            <Code2 className="w-3.5 h-3.5" />
                          </button>
                          {canWrite && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleDuplicateForm(f)}
                                title="Duplicate form"
                                aria-label={`Duplicate ${f.name}`}
                                className="p-1.5 rounded-md text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                              >
                                <CopyPlus className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleToggleStatus(f)}
                                title={f.status === 'active' ? 'Pause form' : 'Activate form'}
                                aria-label={f.status === 'active' ? `Pause ${f.name}` : `Activate ${f.name}`}
                                className="p-1.5 rounded-md text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                              >
                                {f.status === 'active' ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                              </button>
                            </>
                          )}
                          {canDelete && (
                            <button
                              type="button"
                              onClick={() =>
                                setDeleteTarget({
                                  endpoint: `/api/crm-forms/${f.id}`,
                                  label: `${f.ref} (${f.name})`,
                                  warning: 'Deleting this form also removes its captured web submissions.',
                                  kind: 'form',
                                })
                              }
                              title="Delete form"
                              aria-label={`Delete ${f.name}`}
                              className="p-1.5 rounded-md text-zinc-500 hover:text-red-600 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : selectedForm ? (
        /* LEVEL 2: HULK-STYLE FORM BUILDER WORKSPACE */
        <div className="bg-zinc-50/70 dark:bg-zinc-950/40">
          {/* Top Breadcrumb + Save Bar */}
          <div className="px-5 py-3.5 bg-white dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setViewMode('list')}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Forms</span>
              </button>
              <span className="text-zinc-300 dark:text-zinc-700">/</span>
              <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 truncate max-w-[260px]">
                {draftName || selectedForm.name}
              </span>
              <StatusText status={selectedForm.status} />
              <span className="text-xs text-zinc-400 hidden sm:inline">
                {dirty ? 'Unsaved changes' : 'Saved'}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <a
                href={directUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Open live</span>
              </a>
              {canWrite && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleSaveForm}
                  className="px-4 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 dark:bg-orange-700 dark:hover:bg-orange-800 disabled:opacity-60 text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{saving ? 'Saving...' : 'Save'}</span>
                </button>
              )}
            </div>
          </div>

          {/* Hulk-Style 4-Tab Bar (+ Submissions) */}
          <div className="px-5 pt-4 pb-2 flex flex-wrap items-center gap-1.5">
            {(
              [
                { key: 'elements', label: 'Elements' },
                { key: 'appearance', label: 'Appearance' },
                { key: 'settings', label: 'Settings' },
                { key: 'publish', label: 'Publish' },
                { key: 'submissions', label: `Submissions (${formScopedSubmissionCount})` },
              ] as const
            ).map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => setEditorTab(t.key)}
                className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                  editorTab === t.key
                    ? 'bg-zinc-200/80 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100'
                    : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200 hover:bg-zinc-200/40 dark:hover:bg-zinc-800/40'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="px-5 pb-3">
            <FeatureGuide
              title={EDITOR_TAB_GUIDES[editorTab].title}
              description={EDITOR_TAB_GUIDES[editorTab].description}
            />
          </div>

          {/* Main Workspace Area */}
          {editorTab === 'publish' ? (
            <div className="p-5 space-y-5">
              {selectedForm.status !== 'active' && (
                <div className="p-3.5 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-900 dark:text-amber-200">
                  <span>
                    This form is currently <strong>paused</strong>. External websites cannot submit until it is activated.
                  </span>
                  {canWrite && (
                    <button
                      type="button"
                      onClick={() => handleToggleStatus(selectedForm)}
                      className="px-3 py-1.5 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-xs font-medium whitespace-nowrap"
                    >
                      Activate Form
                    </button>
                  )}
                </div>
              )}

              {dirty && (
                <div className="p-3 rounded-xl border border-orange-200 dark:border-orange-900 bg-orange-50 dark:bg-orange-950/30 flex flex-wrap items-center justify-between gap-3 text-xs text-orange-900 dark:text-orange-200">
                  <span>You have unsaved changes. Save before copying embed snippets if you changed the slug or fields.</span>
                  {canWrite && (
                    <button
                      type="button"
                      onClick={handleSaveForm}
                      className="px-3 py-1.5 rounded-lg bg-orange-700 hover:bg-orange-800 text-white text-xs font-medium whitespace-nowrap"
                    >
                      Save Now
                    </button>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                        1. Embed Widget (&lt;script&gt;)
                      </h3>
                      <p className="mt-1 text-xs text-zinc-500">
                        Paste into your website HTML, Shopify theme, WordPress, or Webflow embed block.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => copyText('script', scriptSnippet)}
                      className="px-3 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 hover:bg-zinc-50 dark:hover:bg-zinc-800"
                    >
                      {copiedId === 'script' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedId === 'script' ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                  <pre className="p-3.5 rounded-lg bg-zinc-950 text-zinc-100 text-[11px] font-mono overflow-x-auto leading-relaxed">
                    <code>{scriptSnippet}</code>
                  </pre>
                </div>

                <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                        2. Responsive &lt;iframe&gt; Embed
                      </h3>
                      <p className="mt-1 text-xs text-zinc-500">
                        Isolated iframe with automatic <span className="font-mono">postMessage</span> height sizing.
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
                        <span>{copiedId === 'iframe' ? 'Copied' : 'Copy'}</span>
                      </button>
                    </div>
                  </div>
                  <pre className="p-3.5 rounded-lg bg-zinc-950 text-zinc-100 text-[11px] font-mono overflow-x-auto leading-relaxed">
                    <code>{iframeSnippet}</code>
                  </pre>
                </div>

                <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                        3. Direct Shareable Form URL
                      </h3>
                      <p className="mt-1 text-xs text-zinc-500">
                        Share via email campaigns, navigation links, or QR codes.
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
                        className="px-3 py-1.5 rounded-lg bg-zinc-900 dark:bg-orange-700 text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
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

                <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                        4. Web App Headless JSON API
                      </h3>
                      <p className="mt-1 text-xs text-zinc-500">
                        Submit directly from React, Next.js, or custom web apps with full CORS support.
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
          ) : editorTab === 'submissions' ? (
            <div className="bg-white dark:bg-zinc-900 border-t border-zinc-200 dark:border-zinc-800">
              {renderSubmissionsTable()}
            </div>
          ) : (
            /* TWO-COLUMN HULK SPLIT: LEFT CONFIG CARD + RIGHT FORM PREVIEW CARD */
            <div className="p-5 grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* LEFT PANEL */}
              <div className="lg:col-span-5 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 shadow-2xs">
                {editorTab === 'elements' && elementPanel === 'list' && (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">Form elements</h3>
                      <span className="text-xs text-zinc-500 tabular-nums">{draftFields.length} fields</span>
                    </div>

                    <div className="space-y-2.5">
                      {draftFields.map((fld, idx) => (
                        <div
                          key={fld.id}
                          draggable={canWrite}
                          onDragStart={() => setDragIndex(idx)}
                          onDragOver={(e) => e.preventDefault()}
                          onDrop={() => {
                            if (dragIndex !== null) reorderElements(dragIndex, idx);
                            setDragIndex(null);
                          }}
                          onDragEnd={() => setDragIndex(null)}
                          className={`group flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg border transition-colors ${
                            dragIndex === idx
                              ? 'border-orange-500 bg-orange-50/40 dark:bg-orange-950/20'
                              : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950/60 hover:border-zinc-300 dark:hover:border-zinc-700'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span
                              title="Drag to reorder"
                              className="text-zinc-400 hover:text-zinc-600 cursor-grab active:cursor-grabbing shrink-0"
                            >
                              <GripVertical className="w-4 h-4" />
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingFieldId(fld.id);
                                setElementPanel('edit');
                              }}
                              className="text-left text-xs font-medium text-zinc-800 dark:text-zinc-200 truncate hover:text-zinc-950 dark:hover:text-white"
                            >
                              {fld.label}{' '}
                              <span className="font-normal text-zinc-500">
                                ({FIELD_TYPE_LABELS[fld.type] || fld.type})
                              </span>
                              {fld.required && <span className="text-red-600 ml-0.5">*</span>}
                            </button>
                          </div>

                          {canWrite && (
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingFieldId(fld.id);
                                  setElementPanel('edit');
                                }}
                                title="Edit element"
                                aria-label={`Edit ${fld.label}`}
                                className="p-1.5 rounded-md text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => duplicateElement(idx)}
                                title="Duplicate element"
                                aria-label={`Duplicate ${fld.label}`}
                                className="p-1.5 rounded-md text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                              >
                                <CopyPlus className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => removeElement(fld.id)}
                                title="Remove element"
                                aria-label={`Remove ${fld.label}`}
                                className="p-1.5 rounded-md text-red-600/80 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/40"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>

                    {canWrite && (
                      <button
                        type="button"
                        onClick={() => setElementPanel('catalog')}
                        className="w-full py-2.5 px-4 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-zinc-50 dark:hover:bg-zinc-800 text-xs font-medium text-zinc-800 dark:text-zinc-200 inline-flex items-center justify-center gap-1.5 shadow-2xs"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add element</span>
                      </button>
                    )}
                  </div>
                )}

                {editorTab === 'elements' && elementPanel === 'catalog' && (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between gap-2 pb-3 border-b border-zinc-200 dark:border-zinc-800">
                      <button
                        type="button"
                        onClick={() => setElementPanel('list')}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white"
                      >
                        <ArrowLeft className="w-3.5 h-3.5" />
                        <span>Back to elements</span>
                      </button>
                      <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">Add element</span>
                    </div>

                    <div className="space-y-3">
                      <div className="text-[11px] font-medium text-zinc-500">Contact &amp; CRM Elements</div>
                      <div className="grid grid-cols-2 gap-2">
                        {ELEMENT_CATALOG.filter((c) => c.group === 'contact').map((item) => (
                          <button
                            key={item.key}
                            type="button"
                            onClick={() => addCatalogElement(item)}
                            className="px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-950/60 hover:border-zinc-400 dark:hover:border-zinc-600 text-left transition-colors"
                          >
                            <div className="text-xs font-medium text-zinc-900 dark:text-zinc-100">{item.label}</div>
                            <div className="text-[11px] text-zinc-500">{FIELD_TYPE_LABELS[item.type]}</div>
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-3 pt-2">
                      <div className="text-[11px] font-medium text-zinc-500">Input Elements</div>
                      <div className="grid grid-cols-2 gap-2">
                        {ELEMENT_CATALOG.filter((c) => c.group === 'input').map((item) => (
                          <button
                            key={item.key}
                            type="button"
                            onClick={() => addCatalogElement(item)}
                            className="px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-950/60 hover:border-zinc-400 dark:hover:border-zinc-600 text-left transition-colors"
                          >
                            <div className="text-xs font-medium text-zinc-900 dark:text-zinc-100 truncate">{item.label}</div>
                            <div className="text-[11px] text-zinc-500">{FIELD_TYPE_LABELS[item.type]}</div>
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {editorTab === 'elements' && elementPanel === 'edit' && editingField && (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between gap-2 pb-3 border-b border-zinc-200 dark:border-zinc-800">
                      <button
                        type="button"
                        onClick={() => setElementPanel('list')}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white"
                      >
                        <ArrowLeft className="w-3.5 h-3.5" />
                        <span>Back to elements</span>
                      </button>
                      <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">Edit element</span>
                    </div>

                    <div className="space-y-3.5">
                      <div>
                        <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">Label</label>
                        <input
                          type="text"
                          disabled={!canWrite}
                          value={editingField.label}
                          onChange={(e) => updateFieldById(editingField.id, { label: e.target.value })}
                          className="w-full px-3 py-2 text-xs rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">Element type</label>
                          <select
                            disabled={!canWrite}
                            value={editingField.type}
                            onChange={(e) => updateFieldById(editingField.id, { type: e.target.value as CrmFieldType })}
                            className="w-full px-3 py-2 text-xs rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                          >
                            {FIELD_TYPES.map((t) => (
                              <option key={t.value} value={t.value}>
                                {t.label}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">Width</label>
                          <div className="grid grid-cols-2 p-1 rounded-lg bg-zinc-100 dark:bg-zinc-800">
                            {(['full', 'half'] as const).map((w) => (
                              <button
                                key={w}
                                type="button"
                                disabled={!canWrite}
                                onClick={() => updateFieldById(editingField.id, { width: w })}
                                className={`py-1 text-xs font-medium rounded-md capitalize ${
                                  (editingField.width || 'full') === w
                                    ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 shadow-2xs'
                                    : 'text-zinc-600 dark:text-zinc-400'
                                }`}
                              >
                                {w}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>

                      {editingField.type !== 'checkbox' && (
                        <div>
                          <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">Placeholder</label>
                          <input
                            type="text"
                            disabled={!canWrite}
                            value={editingField.placeholder}
                            onChange={(e) => updateFieldById(editingField.id, { placeholder: e.target.value })}
                            className="w-full px-3 py-2 text-xs rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                          />
                        </div>
                      )}

                      {editingField.type === 'select' && (
                        <div>
                          <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                            Dropdown options (comma-separated)
                          </label>
                          <input
                            type="text"
                            disabled={!canWrite}
                            value={(editingField.options ?? []).join(', ')}
                            onChange={(e) =>
                              updateFieldById(editingField.id, {
                                options: e.target.value
                                  .split(',')
                                  .map((o) => o.trim())
                                  .filter(Boolean),
                              })
                            }
                            className="w-full px-3 py-2 text-xs rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                          />
                        </div>
                      )}

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                        <div>
                          <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">CRM Field Mapping</label>
                          <select
                            disabled={!canWrite}
                            value={editingField.crmMapping || 'none'}
                            onChange={(e) => updateFieldById(editingField.id, { crmMapping: e.target.value as CrmFieldMapping })}
                            className="w-full px-3 py-2 text-xs rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                          >
                            {CRM_MAPPINGS.map((m) => (
                              <option key={m.value} value={m.value}>
                                {m.label}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">API Key</label>
                          <input
                            type="text"
                            disabled={!canWrite}
                            value={editingField.key}
                            onChange={(e) => updateFieldById(editingField.id, { key: toSnakeKey(e.target.value) })}
                            className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                          />
                        </div>
                      </div>

                      <div className="pt-1 flex items-center justify-between gap-3">
                        <label className="inline-flex items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer">
                          <input
                            type="checkbox"
                            disabled={!canWrite}
                            checked={editingField.required}
                            onChange={(e) => updateFieldById(editingField.id, { required: e.target.checked })}
                            className="rounded border-zinc-300"
                          />
                          <span>Required field</span>
                        </label>
                        <button
                          type="button"
                          onClick={() => setElementPanel('list')}
                          className="px-3.5 py-1.5 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-medium"
                        >
                          Done
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {editorTab === 'appearance' && (
                  <div className="space-y-4">
                    <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">Appearance</h3>

                    <div>
                      <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">Form Title / Headline</label>
                      <input
                        type="text"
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
                      <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">Description</label>
                      <textarea
                        rows={2}
                        disabled={!canWrite}
                        value={draftDescription}
                        onChange={(e) => {
                          setDraftDescription(e.target.value);
                          setDirty(true);
                        }}
                        placeholder="Optional introductory copy above the form fields..."
                        className="w-full px-3 py-2 text-xs rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">Submit button text</label>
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

                    <div>
                      <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">Button &amp; focus accent</label>
                      <div className="flex items-center gap-2 flex-wrap">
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
                            className={`w-6 h-6 rounded-md border ${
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
                          className="w-24 px-2.5 py-1 text-xs font-mono rounded-md border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3 pt-1">
                      <div>
                        <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">Surface theme</label>
                        <div className="grid grid-cols-3 p-1 rounded-lg bg-zinc-100 dark:bg-zinc-800">
                          {(['light', 'dark', 'auto'] as const).map((t) => (
                            <button
                              key={t}
                              type="button"
                              disabled={!canWrite}
                              onClick={() => {
                                setDraftThemeMode(t);
                                setDirty(true);
                              }}
                              className={`py-1 text-xs font-medium rounded-md capitalize ${
                                draftThemeMode === t
                                  ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 shadow-2xs'
                                  : 'text-zinc-600 dark:text-zinc-400'
                              }`}
                            >
                              {t}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">Corner style</label>
                        <div className="grid grid-cols-3 p-1 rounded-lg bg-zinc-100 dark:bg-zinc-800">
                          {(['sharp', 'rounded', 'soft'] as const).map((r) => (
                            <button
                              key={r}
                              type="button"
                              disabled={!canWrite}
                              onClick={() => {
                                setDraftBorderRadius(r);
                                setDirty(true);
                              }}
                              className={`py-1 text-xs font-medium rounded-md capitalize ${
                                draftBorderRadius === r
                                  ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 shadow-2xs'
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
                )}

                {editorTab === 'settings' && (
                  <div className="space-y-4">
                    <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">Settings</h3>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">Internal form name</label>
                        <input
                          type="text"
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
                        <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">Embed URL slug</label>
                        <input
                          type="text"
                          disabled={!canWrite}
                          value={draftSlug}
                          onChange={(e) => {
                            setDraftSlug(toSlug(e.target.value));
                            setDirty(true);
                          }}
                          className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">After-submit message</label>
                      <textarea
                        rows={2}
                        disabled={!canWrite}
                        value={draftSuccessMessage}
                        onChange={(e) => {
                          setDraftSuccessMessage(e.target.value);
                          setDirty(true);
                        }}
                        className="w-full px-3 py-2 text-xs rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">Optional redirect URL</label>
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
                        <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">Target CRM classification</label>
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
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                        Allowed embed origins <span className="font-normal text-zinc-500">(* or comma-separated domains)</span>
                      </label>
                      <input
                        type="text"
                        disabled={!canWrite}
                        value={draftAllowedOrigins}
                        onChange={(e) => {
                          setDraftAllowedOrigins(e.target.value);
                          setDirty(true);
                        }}
                        className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                      />
                    </div>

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
                      <span>Automatically create Third Party &amp; Primary Contact in CRM on submit</span>
                    </label>

                    <div className="pt-4 border-t border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2">
                      {canWrite && (
                        <button
                          type="button"
                          onClick={() => handleToggleStatus(selectedForm)}
                          className="px-3 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs font-medium inline-flex items-center gap-1.5 hover:bg-zinc-50 dark:hover:bg-zinc-800"
                        >
                          {selectedForm.status === 'active' ? (
                            <>
                              <Pause className="w-3.5 h-3.5" />
                              <span>Pause form</span>
                            </>
                          ) : (
                            <>
                              <Play className="w-3.5 h-3.5" />
                              <span>Activate form</span>
                            </>
                          )}
                        </button>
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
                          className="px-3 py-1.5 rounded-lg border border-red-200 dark:border-red-900 text-xs font-medium text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 inline-flex items-center gap-1.5"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Delete form</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* RIGHT PANEL: HULK-STYLE FORM PREVIEW */}
              <div className="lg:col-span-7 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 shadow-2xs space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">Form preview</h3>
                    <p className="mt-0.5 text-xs text-zinc-500">
                      {interactivePreview
                        ? 'Interactive test mode — submit to verify confirmation feedback.'
                        : 'Hover a field and click the pencil to edit it.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setInteractivePreview((v) => !v);
                      setPreviewDone(false);
                    }}
                    className={`px-3 py-1.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                      interactivePreview
                        ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-100'
                        : 'border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800'
                    }`}
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>{interactivePreview ? 'Exit preview' : 'Preview'}</span>
                  </button>
                </div>

                <div className="border border-zinc-200 dark:border-zinc-800 rounded-lg p-5 sm:p-8 bg-zinc-50/40 dark:bg-zinc-950/40">
                  {previewDone ? (
                    <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-6 text-center space-y-3">
                      <Check className="w-8 h-8 text-emerald-600 mx-auto" />
                      <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">Preview Submitted</p>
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
                      onEditField={
                        canWrite && !interactivePreview
                          ? (fieldId) => {
                              setEditorTab('elements');
                              setEditingFieldId(fieldId);
                              setElementPanel('edit');
                            }
                          : undefined
                      }
                      activeEditFieldId={elementPanel === 'edit' ? editingFieldId : null}
                    />
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      ) : null}

      {/* Create New Web Form Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create new form"
        subtitle="Start from a minimal contact field or a pre-built CRM template."
      >
        <form onSubmit={handleCreateForm} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">Form name</label>
            <input
              type="text"
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="e.g., Contact Us Form"
              className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">Public heading</label>
            <input
              type="text"
              value={newHeadline}
              onChange={(e) => setNewHeadline(e.target.value)}
              placeholder="e.g., Form"
              className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">Starter template</label>
              <select
                value={newPreset}
                onChange={(e) => setNewPreset(e.target.value as typeof newPreset)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              >
                <option value="contact">Blank / Minimal Email Form</option>
                <option value="quote">Contact &amp; Quote Request</option>
                <option value="partner">Partner / Reseller Application</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">CRM classification</label>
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
              className="px-4 py-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 dark:bg-orange-700 dark:hover:bg-orange-800 disabled:opacity-60 text-white text-xs font-medium"
            >
              {creating ? 'Creating...' : 'Create form'}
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

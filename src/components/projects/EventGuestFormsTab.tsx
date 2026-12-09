import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  ClipboardCopy,
  Copy,
  Download,
  FileDown,
  Maximize2,
  Minimize2,
  PencilLine,
  Plus,
  RotateCcw,
  Save,
  Search,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { apiRequest, can } from '../../lib/api';
import { formatDateRangeLabel, matchesDateRange } from '../../lib/dateRange';
import { formatDate } from '../../lib/format';
import { exportTableToPdf } from '../../lib/pdfExport';
import type {
  EventGuestForm,
  EventGuestFormField,
  EventGuestSubmission,
  GuestFormFieldType,
  OrgEvent,
  PermissionMap,
} from '../../types/erp';
import { DateRangeFilterToolbar } from '../DateRangeFilterToolbar';
import { Modal } from '../Modal';
import { FeatureGuide } from '../FeatureGuide';
import { StatusText } from '../StatusText';

const GUEST_FORM_MODE_GUIDES: Record<BuilderSubMode, { title: string; description: string }> = {
  collect: {
    title: 'Client Information Sheet Entry',
    description: 'Record trade show or booth visitor details using the live registration sheet format, or launch full-screen Booth Kiosk Mode.',
  },
  builder: {
    title: 'Sheet Layout & Field Customizer',
    description: 'Customize the event banner, colors, company subtitle, and custom table rows, or download a printable blank PDF sheet.',
  },
  submissions: {
    title: 'Collected Guest Leads',
    description: 'Search, review, and export registered event guests to CSV/PDF, or convert attendees into CRM customer records.',
  },
};
import {
  ClientInformationSheet,
  exportClientInformationSheetPdf,
  parseGuestFormFields,
  STANDARD_PHOTO_FIELDS,
} from './ClientInformationSheet';

interface EventGuestFormsTabProps {
  permissions: PermissionMap;
  orgEvents: OrgEvent[];
  createModalOpen: boolean;
  onCloseCreateModal: () => void;
  onOpenCreateModal: () => void;
  onCountChange?: (count: number) => void;
  refreshKey?: number;
  onPromptDelete: (endpoint: string, label: string, warning?: string, onAfterDelete?: () => void) => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

type BuilderSubMode = 'collect' | 'builder' | 'submissions';

const TITLE_COLOR_PRESETS = [
  { label: 'Expo Gold', hex: '#EAB308' },
  { label: 'KSCAT Orange', hex: '#C2410C' },
  { label: 'Emerald', hex: '#059669' },
  { label: 'Charcoal', hex: '#18181B' },
];

const DATE_COLOR_PRESETS = [
  { label: 'Royal Blue', hex: '#1D4ED8' },
  { label: 'Navy Slate', hex: '#1E293B' },
  { label: 'Crimson', hex: '#B91C1C' },
  { label: 'Zinc Gray', hex: '#3F3F46' },
];

export function EventGuestFormsTab({
  permissions,
  orgEvents,
  createModalOpen,
  onCloseCreateModal,
  onOpenCreateModal,
  onCountChange,
  refreshKey = 0,
  onPromptDelete,
  onNotify,
}: EventGuestFormsTabProps) {
  const canWrite = can(permissions, 'projects', 'write');
  const canDelete = can(permissions, 'projects', 'delete');
  const canConvertCrm = canWrite && can(permissions, 'crm', 'write');

  const [forms, setForms] = useState<EventGuestForm[]>([]);
  const [submissions, setSubmissions] = useState<EventGuestSubmission[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedFormId, setSelectedFormId] = useState<number | null>(null);
  const [subMode, setSubMode] = useState<BuilderSubMode>('collect');

  // Form Builder draft state for selected form
  const [draftEventName, setDraftEventName] = useState('');
  const [draftDateDisplay, setDraftDateDisplay] = useState('');
  const [draftStartDate, setDraftStartDate] = useState('');
  const [draftEndDate, setDraftEndDate] = useState('');
  const [draftVenue, setDraftVenue] = useState('');
  const [draftOrgEventId, setDraftOrgEventId] = useState('');
  const [draftSheetTitle, setDraftSheetTitle] = useState('CLIENT INFORMATION SHEET');
  const [draftSubtitle, setDraftSubtitle] = useState('KS CROSS ASIA TECHNOLOGIES INC.');
  const [draftShowLogo, setDraftShowLogo] = useState(true);
  const [draftTitleColor, setDraftTitleColor] = useState('#EAB308');
  const [draftDateColor, setDraftDateColor] = useState('#1D4ED8');
  const [draftStatus, setDraftStatus] = useState<'active' | 'archived'>('active');
  const [draftFields, setDraftFields] = useState<EventGuestFormField[]>(STANDARD_PHOTO_FIELDS);
  const [savingBuilder, setSavingBuilder] = useState(false);

  // Live Collect Guest Data state
  const [guestValues, setGuestValues] = useState<Record<string, string>>({
    date: new Date().toISOString().slice(0, 10),
  });
  const [submittingGuest, setSubmittingGuest] = useState(false);
  const [kioskFullscreen, setKioskFullscreen] = useState(false);
  const [copiedSlug, setCopiedSlug] = useState<string | null>(null);

  // Create New Event Form modal state
  const [newName, setNewName] = useState('');
  const [newDateDisplay, setNewDateDisplay] = useState('');
  const [newStartDate, setNewStartDate] = useState('');
  const [newEndDate, setNewEndDate] = useState('');
  const [newVenue, setNewVenue] = useState('');
  const [newOrgEventId, setNewOrgEventId] = useState('');
  const [newSheetTitle, setNewSheetTitle] = useState('CLIENT INFORMATION SHEET');
  const [newSubtitle, setNewSubtitle] = useState('KS CROSS ASIA TECHNOLOGIES INC.');
  const [creatingForm, setCreatingForm] = useState(false);

  // Guest Submissions filters & actions
  const [subSearch, setSubSearch] = useState('');
  const [subStatusFilter, setSubStatusFilter] = useState<string>('all');
  const [subDateFrom, setSubDateFrom] = useState('');
  const [subDateTo, setSubDateTo] = useState('');
  const [convertingId, setConvertingId] = useState<number | null>(null);

  async function loadGuestForms(preferredId?: number | null) {
    setLoading(true);
    try {
      const res = await apiRequest<{ forms: EventGuestForm[]; submissions: EventGuestSubmission[] }>(
        '/api/event-guest-forms'
      );
      setForms(res.forms);
      setSubmissions(res.submissions);
      onCountChange?.(res.forms.length);
      if (preferredId && res.forms.some((f) => f.id === preferredId)) {
        setSelectedFormId(preferredId);
      } else if (res.forms.length > 0 && (!selectedFormId || !res.forms.some((f) => f.id === selectedFormId))) {
        setSelectedFormId(res.forms[0].id);
      } else if (res.forms.length === 0) {
        setSelectedFormId(null);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to load event guest forms.', 'error');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadGuestForms();
  }, [refreshKey]);

  const activeForm = useMemo(
    () => forms.find((f) => f.id === selectedFormId) ?? forms[0] ?? null,
    [forms, selectedFormId]
  );

  // Sync builder draft whenever activeForm changes
  useEffect(() => {
    if (!activeForm) return;
    setDraftEventName(activeForm.event_name);
    setDraftDateDisplay(activeForm.event_date_display);
    setDraftStartDate(activeForm.event_start_date || '');
    setDraftEndDate(activeForm.event_end_date || '');
    setDraftVenue(activeForm.venue || '');
    setDraftOrgEventId(activeForm.org_event_id ? String(activeForm.org_event_id) : '');
    setDraftSheetTitle(activeForm.sheet_title || 'CLIENT INFORMATION SHEET');
    setDraftSubtitle(activeForm.company_subtitle ?? 'KS CROSS ASIA TECHNOLOGIES INC.');
    setDraftShowLogo(Boolean(activeForm.show_logo));
    setDraftTitleColor(activeForm.title_color || '#EAB308');
    setDraftDateColor(activeForm.date_color || '#1D4ED8');
    setDraftStatus(activeForm.status);
    setDraftFields(parseGuestFormFields(activeForm.fields_json));
    setGuestValues({ date: new Date().toISOString().slice(0, 10) });
  }, [activeForm?.id, activeForm?.updated_at]);

  const activeFields = useMemo(
    () => (activeForm ? parseGuestFormFields(activeForm.fields_json) : STANDARD_PHOTO_FIELDS),
    [activeForm?.fields_json]
  );

  const eventSubmissions = useMemo(() => {
    if (!activeForm) return [];
    const q = subSearch.trim().toLowerCase();
    return submissions.filter((s) => {
      if (s.form_id !== activeForm.id) return false;
      if (subStatusFilter !== 'all' && s.lead_status !== subStatusFilter) return false;
      if (!matchesDateRange(s.submitted_date || s.created_at, subDateFrom, subDateTo)) return false;
      if (!q) return true;
      return (
        s.ref.toLowerCase().includes(q) ||
        s.company_name.toLowerCase().includes(q) ||
        s.first_name.toLowerCase().includes(q) ||
        s.last_name.toLowerCase().includes(q) ||
        s.email.toLowerCase().includes(q) ||
        s.contact_no.toLowerCase().includes(q) ||
        s.position.toLowerCase().includes(q) ||
        s.contact_person.toLowerCase().includes(q) ||
        s.interest_notes.toLowerCase().includes(q)
      );
    });
  }, [submissions, activeForm?.id, subSearch, subStatusFilter, subDateFrom, subDateTo]);

  const allEventSubsCount = useMemo(
    () => (activeForm ? submissions.filter((s) => s.form_id === activeForm.id) : []),
    [submissions, activeForm?.id]
  );

  async function handleCreateForm(e: FormEvent) {
    e.preventDefault();
    if (!newName.trim()) return;
    setCreatingForm(true);
    try {
      const created = await apiRequest<EventGuestForm>('/api/event-guest-forms', {
        method: 'POST',
        body: {
          orgEventId: newOrgEventId ? Number(newOrgEventId) : null,
          eventName: newName.trim(),
          eventDateDisplay: newDateDisplay.trim() || newName.trim(),
          eventStartDate: newStartDate,
          eventEndDate: newEndDate,
          venue: newVenue.trim(),
          sheetTitle: newSheetTitle.trim() || 'CLIENT INFORMATION SHEET',
          companySubtitle: newSubtitle.trim(),
          showLogo: true,
          titleColor: '#EAB308',
          dateColor: '#1D4ED8',
          fields: STANDARD_PHOTO_FIELDS,
        },
      });
      onCloseCreateModal();
      setNewName('');
      setNewDateDisplay('');
      setNewStartDate('');
      setNewEndDate('');
      setNewVenue('');
      setNewOrgEventId('');
      onNotify(`Created event guest form ${created.ref} using the Client Information Sheet template.`);
      await loadGuestForms(created.id);
      setSubMode('builder');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to create guest form.', 'error');
    } finally {
      setCreatingForm(false);
    }
  }

  async function handleSaveBuilder(e?: FormEvent) {
    e?.preventDefault();
    if (!activeForm) return;
    setSavingBuilder(true);
    try {
      await apiRequest(`/api/event-guest-forms/${activeForm.id}`, {
        method: 'PUT',
        body: {
          orgEventId: draftOrgEventId ? Number(draftOrgEventId) : null,
          eventName: draftEventName.trim(),
          eventDateDisplay: draftDateDisplay.trim(),
          eventStartDate: draftStartDate,
          eventEndDate: draftEndDate,
          venue: draftVenue.trim(),
          sheetTitle: draftSheetTitle.trim() || 'CLIENT INFORMATION SHEET',
          companySubtitle: draftSubtitle.trim(),
          showLogo: draftShowLogo,
          titleColor: draftTitleColor,
          dateColor: draftDateColor,
          status: draftStatus,
          fields: draftFields,
        },
      });
      onNotify(`Saved form layout for ${draftEventName.trim() || activeForm.event_name}.`);
      await loadGuestForms(activeForm.id);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to save form design.', 'error');
    } finally {
      setSavingBuilder(false);
    }
  }

  async function handleDuplicateForm(form: EventGuestForm) {
    try {
      const cloned = await apiRequest<EventGuestForm>(`/api/event-guest-forms/${form.id}/duplicate`, {
        method: 'POST',
        body: {
          eventName: `${form.event_name} (Next Event)`,
          eventDateDisplay: form.event_date_display,
        },
      });
      onNotify(`Duplicated sheet as ${cloned.ref}. Customize the event title and dates.`);
      await loadGuestForms(cloned.id);
      setSubMode('builder');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to duplicate event form.', 'error');
    }
  }

  async function handleSubmitGuest(e: FormEvent) {
    e.preventDefault();
    if (!activeForm) return;
    setSubmittingGuest(true);
    try {
      const created = await apiRequest<EventGuestSubmission>(
        `/api/event-guest-forms/${activeForm.id}/submissions`,
        {
          method: 'POST',
          body: {
            responses: guestValues,
            source: kioskFullscreen ? 'public_kiosk' : 'staff_entry',
          },
        }
      );
      onNotify(`Guest ${created.first_name || created.company_name || created.ref} saved to ${activeForm.event_name}.`);
      setGuestValues({ date: new Date().toISOString().slice(0, 10) });
      await loadGuestForms(activeForm.id);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to save guest entry.', 'error');
    } finally {
      setSubmittingGuest(false);
    }
  }

  async function handleUpdateLeadStatus(subId: number, leadStatus: EventGuestSubmission['lead_status']) {
    try {
      await apiRequest(`/api/event-guest-submissions/${subId}`, {
        method: 'PUT',
        body: { leadStatus },
      });
      onNotify('Guest lead status updated.');
      await loadGuestForms(activeForm?.id);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to update lead status.', 'error');
    }
  }

  async function handleConvertToCrm(sub: EventGuestSubmission) {
    setConvertingId(sub.id);
    try {
      const res = await apiRequest<{ party: { ref: string; name: string }; alreadyConverted?: boolean }>(
        `/api/event-guest-submissions/${sub.id}/convert-crm`,
        { method: 'POST', body: {} }
      );
      onNotify(
        res.alreadyConverted
          ? `Already linked to CRM Third Party ${res.party.ref}.`
          : `Converted ${sub.company_name || sub.first_name} to CRM Prospect ${res.party.ref}.`
      );
      await loadGuestForms(activeForm?.id);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'CRM conversion failed.', 'error');
    } finally {
      setConvertingId(null);
    }
  }

  async function handleCopyKioskLink(form: EventGuestForm) {
    const url = `${window.location.origin}/?guest-form=${encodeURIComponent(form.slug)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedSlug(form.slug);
      onNotify('Shareable event guest kiosk link copied to clipboard.');
      window.setTimeout(() => setCopiedSlug((prev) => (prev === form.slug ? null : prev)), 2500);
    } catch {
      onNotify(`Share link: ${url}`);
    }
  }

  async function handleDownloadBlankSheetPdf(form: EventGuestForm) {
    try {
      const isEditingActive = subMode === 'builder' && form.id === activeForm?.id;
      await exportClientInformationSheetPdf({
        ref: form.ref,
        event_name: isEditingActive ? draftEventName : form.event_name,
        event_date_display: isEditingActive ? draftDateDisplay : form.event_date_display,
        venue: isEditingActive ? draftVenue : form.venue,
        sheet_title: isEditingActive ? draftSheetTitle : form.sheet_title,
        company_subtitle: isEditingActive ? draftSubtitle : form.company_subtitle,
        show_logo: isEditingActive ? (draftShowLogo ? 1 : 0) : form.show_logo,
        title_color: isEditingActive ? draftTitleColor : form.title_color,
        date_color: isEditingActive ? draftDateColor : form.date_color,
        fields_json: isEditingActive ? JSON.stringify(draftFields) : form.fields_json,
      });
      onNotify('Blank Client Information Sheet PDF downloaded.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to generate sheet PDF.', 'error');
    }
  }

  function handleExportSubmissionsPdf() {
    if (!activeForm) return;
    exportTableToPdf({
      title: `${activeForm.event_name} — Guest Leads Register`,
      subtitle: `${activeForm.event_date_display}${activeForm.venue ? ` · ${activeForm.venue}` : ''}`,
      moduleLabel: 'Projects & Events',
      filename: `${activeForm.slug}-guest-leads`,
      orientation: 'landscape',
      metadata: [
        { label: 'Form Ref', value: activeForm.ref },
        { label: 'Event Dates', value: activeForm.event_date_display },
        { label: 'Lead Filter', value: subStatusFilter === 'all' ? 'All Statuses' : subStatusFilter },
        { label: 'Date Filter', value: formatDateRangeLabel(subDateFrom, subDateTo) },
      ],
      kpis: [
        { label: 'Total Collected', value: String(allEventSubsCount.length) },
        { label: 'Filtered Rows', value: String(eventSubmissions.length), tone: 'accent' },
        {
          label: 'Converted to CRM',
          value: String(allEventSubsCount.filter((s) => s.lead_status === 'converted_crm').length),
          tone: 'positive',
        },
        {
          label: 'New / Pending Follow-Up',
          value: String(allEventSubsCount.filter((s) => s.lead_status === 'new').length),
          tone: 'warning',
        },
      ],
      columns: [
        { header: 'Ref', key: 'ref', minWidth: 24 },
        { header: 'Date', format: (r) => r.submitted_date, minWidth: 22 },
        { header: 'Company Name', key: 'company_name', minWidth: 38 },
        {
          header: 'Guest Name',
          format: (r) => [r.first_name, r.last_name].filter(Boolean).join(' ') || '—',
          minWidth: 32,
        },
        { header: 'Position', format: (r) => r.position || '—', minWidth: 28 },
        { header: 'Contact No.', format: (r) => r.contact_no || '—', minWidth: 26 },
        { header: 'Email', format: (r) => r.email || '—', minWidth: 38 },
        { header: 'KSCAT Contact', format: (r) => r.contact_person || '—', minWidth: 26 },
        { header: 'Interest / Discussion', format: (r) => r.interest_notes || '—', minWidth: 52 },
        { header: 'Status', format: (r) => r.lead_status.replace(/_/g, ' '), minWidth: 22 },
      ],
      rows: eventSubmissions,
    });
    onNotify(`Exported ${eventSubmissions.length} guest record(s) to PDF.`);
  }

  function handleExportSubmissionsCsv() {
    if (!activeForm) return;
    const escapeCell = (v: unknown) => {
      let s = String(v ?? '');
      if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
      return `"${s.replace(/"/g, '""')}"`;
    };
    const headers = [
      'Ref',
      'Date',
      'Company Name',
      'Last Name',
      'First Name',
      'Contact no.',
      'Email',
      'Position',
      'Contact Person In KSCAT',
      'Interest in Products / Discussion',
      'Lead Status',
      'Source',
    ];
    const csvLines = [
      headers.map(escapeCell).join(','),
      ...eventSubmissions.map((s) =>
        [
          s.ref,
          s.submitted_date,
          s.company_name,
          s.last_name,
          s.first_name,
          s.contact_no,
          s.email,
          s.position,
          s.contact_person,
          s.interest_notes,
          s.lead_status,
          s.source,
        ]
          .map(escapeCell)
          .join(',')
      ),
    ];
    const blob = new Blob([csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeForm.slug}-guest-leads.csv`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify(`Exported ${eventSubmissions.length} guest record(s) to CSV.`);
  }

  // Field Builder helper mutations
  function addBuilderField() {
    const idx = draftFields.length + 1;
    const key = `custom_field_${Date.now().toString().slice(-4)}`;
    setDraftFields((prev) => [
      ...prev,
      {
        id: `fld_${Date.now()}`,
        key,
        label: `Custom Field ${idx}`,
        type: 'text',
        required: false,
        placeholder: '',
        tall: false,
      },
    ]);
  }

  function updateBuilderField(id: string, patch: Partial<EventGuestFormField>) {
    setDraftFields((prev) =>
      prev.map((f) => {
        if (f.id !== id) return f;
        const next = { ...f, ...patch };
        if (patch.label !== undefined && f.id.startsWith('fld_17')) {
          const derivedKey = patch.label
            .trim()
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '_')
            .replace(/^_+|_+$/g, '');
          if (derivedKey) next.key = derivedKey;
        }
        if (patch.type === 'select' && (!next.options || next.options.length === 0)) {
          next.options = ['Option A', 'Option B'];
        }
        return next;
      })
    );
  }

  function moveBuilderField(index: number, delta: -1 | 1) {
    const target = index + delta;
    if (target < 0 || target >= draftFields.length) return;
    setDraftFields((prev) => {
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(target, 0, item);
      return copy;
    });
  }

  function removeBuilderField(id: string) {
    if (draftFields.length <= 1) {
      onNotify('A guest form must keep at least one field.', 'error');
      return;
    }
    setDraftFields((prev) => prev.filter((f) => f.id !== id));
  }

  if (loading) {
    return (
      <div className="p-8 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-center text-sm text-zinc-500">
        Loading event guest forms...
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Fullscreen Kiosk Overlay */}
      {kioskFullscreen && activeForm && (
        <div className="fixed inset-0 z-50 bg-zinc-100 overflow-y-auto py-6 px-4">
          <div className="max-w-[780px] mx-auto space-y-4">
            <div className="flex items-center justify-between gap-4">
              <div className="text-xs text-zinc-600 font-medium">
                Booth Kiosk Mode · {activeForm.event_name} ({activeForm.ref})
              </div>
              <button
                type="button"
                onClick={() => setKioskFullscreen(false)}
                className="px-3.5 py-1.5 rounded-lg bg-zinc-900 text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Minimize2 className="w-3.5 h-3.5" />
                <span>Exit Kiosk</span>
              </button>
            </div>
            <ClientInformationSheet
              sheet={{
                event_name: activeForm.event_name,
                event_date_display: activeForm.event_date_display,
                venue: activeForm.venue,
                sheet_title: activeForm.sheet_title,
                company_subtitle: activeForm.company_subtitle,
                show_logo: activeForm.show_logo,
                title_color: activeForm.title_color,
                date_color: activeForm.date_color,
                fields: activeFields,
              }}
              mode="fill"
              values={guestValues}
              onChangeValue={(key, val) => setGuestValues((prev) => ({ ...prev, [key]: val }))}
              onSubmit={handleSubmitGuest}
              submitting={submittingGuest}
              submitLabel="Submit Guest Sheet"
              onClear={() => setGuestValues({ date: new Date().toISOString().slice(0, 10) })}
            />
          </div>
        </div>
      )}

      {forms.length === 0 ? (
        <div className="p-10 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-center space-y-3">
          <Users className="w-8 h-8 text-orange-600 mx-auto" />
          <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
            No Event Guest Forms Created Yet
          </h3>
          <p className="text-xs text-zinc-500 max-w-md mx-auto">
            Create a Client Information Sheet for every trade show, expo, or corporate event the company attends to collect structured guest data.
          </p>
          {canWrite && (
            <button
              type="button"
              onClick={onOpenCreateModal}
              className="px-4 py-2 rounded-lg bg-orange-700 hover:bg-orange-800 text-white text-xs font-medium inline-flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Create First Event Form</span>
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left Event Forms Directory */}
          <div className="lg:col-span-3 space-y-3">
            {forms.map((f) => {
              const selected = activeForm?.id === f.id;
              const guestCount = submissions.filter((s) => s.form_id === f.id).length;
              return (
                <div
                  key={f.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => setSelectedFormId(f.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedFormId(f.id);
                    }
                  }}
                  className={`p-4 rounded-xl border transition-colors cursor-pointer ${
                    selected
                      ? 'border-orange-600 bg-white dark:bg-zinc-900 ring-1 ring-orange-600/20'
                      : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:border-zinc-300 dark:hover:border-zinc-700'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-mono text-orange-700 dark:text-orange-400">{f.ref}</span>
                    <StatusText status={f.status} />
                  </div>
                  <div className="mt-1.5 text-sm font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                    {f.event_name}
                  </div>
                  <div className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400 truncate">
                    {f.event_date_display}
                  </div>
                  <div className="mt-2.5 flex items-center justify-between text-[11px] text-zinc-500 tabular-nums font-mono">
                    <span>{guestCount} guest(s)</span>
                    <span>{parseGuestFormFields(f.fields_json).length} fields</span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Right Workspace */}
          {activeForm && (
            <div className="lg:col-span-9 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 sm:p-6 space-y-5">
              {/* Top Event Form Header & Utility Actions */}
              <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 pb-4 border-b border-zinc-200 dark:border-zinc-800">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500">
                    <span className="font-mono text-orange-700 dark:text-orange-400">{activeForm.ref}</span>
                    <span aria-hidden="true">·</span>
                    <StatusText status={activeForm.status} />
                    {activeForm.org_event_ref && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>Linked: {activeForm.org_event_ref}</span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{allEventSubsCount.length} collected</span>
                  </div>
                  <h3 className="mt-1 text-lg font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                    {activeForm.event_name}
                  </h3>
                  <div className="text-xs text-zinc-500 dark:text-zinc-400">
                    {activeForm.event_date_display}
                    {activeForm.venue ? ` · ${activeForm.venue}` : ''}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleCopyKioskLink(activeForm)}
                    className="px-3 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    {copiedSlug === activeForm.slug ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <ClipboardCopy className="w-3.5 h-3.5" />
                    )}
                    <span>{copiedSlug === activeForm.slug ? 'Link Copied' : 'Copy Kiosk Link'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleDownloadBlankSheetPdf(activeForm)}
                    className="px-3 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <FileDown className="w-3.5 h-3.5" />
                    <span>Blank Sheet PDF</span>
                  </button>

                  {canWrite && (
                    <button
                      type="button"
                      onClick={() => handleDuplicateForm(activeForm)}
                      className="px-3 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                      title="Clone this form format for another event"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>Duplicate</span>
                    </button>
                  )}

                  {canDelete && (
                    <button
                      type="button"
                      onClick={() =>
                        onPromptDelete(
                          `/api/event-guest-forms/${activeForm.id}`,
                          `${activeForm.ref} (${activeForm.event_name})`,
                          'Deleting this event form will also remove all collected guest submissions attached to it.',
                          () => setSelectedFormId(null)
                        )
                      }
                      className="p-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 text-zinc-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 shrink-0"
                      title="Delete event guest form"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {/* Sub-mode Segmented Switcher */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-zinc-100 dark:bg-zinc-800">
                  <button
                    type="button"
                    onClick={() => setSubMode('collect')}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                      subMode === 'collect'
                        ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 shadow-xs'
                        : 'text-zinc-600 dark:text-zinc-400'
                    }`}
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>Collect Guest Data</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSubMode('builder')}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                      subMode === 'builder'
                        ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 shadow-xs'
                        : 'text-zinc-600 dark:text-zinc-400'
                    }`}
                  >
                    <PencilLine className="w-3.5 h-3.5" />
                    <span>Form Builder</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSubMode('submissions')}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                      subMode === 'submissions'
                        ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 shadow-xs'
                        : 'text-zinc-600 dark:text-zinc-400'
                    }`}
                  >
                    <Users className="w-3.5 h-3.5" />
                    <span>Guest Submissions ({allEventSubsCount.length})</span>
                  </button>
                </div>

                {subMode === 'collect' && (
                  <button
                    type="button"
                    onClick={() => setKioskFullscreen(true)}
                    className="px-3 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <Maximize2 className="w-3.5 h-3.5" />
                    <span>Booth Kiosk Mode</span>
                  </button>
                )}
              </div>

              <FeatureGuide
                title={GUEST_FORM_MODE_GUIDES[subMode].title}
                description={GUEST_FORM_MODE_GUIDES[subMode].description}
              />

              {/* 1. COLLECT GUEST DATA */}
              {subMode === 'collect' && (
                <div className="rounded-lg bg-zinc-50 dark:bg-zinc-950/60 border border-zinc-200 dark:border-zinc-800 p-4 sm:p-6">
                  {!canWrite ? (
                    <ClientInformationSheet
                      sheet={{
                        event_name: activeForm.event_name,
                        event_date_display: activeForm.event_date_display,
                        venue: activeForm.venue,
                        sheet_title: activeForm.sheet_title,
                        company_subtitle: activeForm.company_subtitle,
                        show_logo: activeForm.show_logo,
                        title_color: activeForm.title_color,
                        date_color: activeForm.date_color,
                        fields: activeFields,
                      }}
                      mode="preview"
                      readOnlyHint
                    />
                  ) : (
                    <ClientInformationSheet
                      sheet={{
                        event_name: activeForm.event_name,
                        event_date_display: activeForm.event_date_display,
                        venue: activeForm.venue,
                        sheet_title: activeForm.sheet_title,
                        company_subtitle: activeForm.company_subtitle,
                        show_logo: activeForm.show_logo,
                        title_color: activeForm.title_color,
                        date_color: activeForm.date_color,
                        fields: activeFields,
                      }}
                      mode="fill"
                      values={guestValues}
                      onChangeValue={(key, val) => setGuestValues((prev) => ({ ...prev, [key]: val }))}
                      onSubmit={handleSubmitGuest}
                      submitting={submittingGuest}
                      submitLabel="Save Guest Entry"
                      onClear={() => setGuestValues({ date: new Date().toISOString().slice(0, 10) })}
                    />
                  )}
                </div>
              )}

              {/* 2. FORM BUILDER (Split Editor + Live Sheet Preview) */}
              {subMode === 'builder' && (
                <form onSubmit={handleSaveBuilder} className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
                  {/* Builder Controls */}
                  <div className="xl:col-span-5 space-y-5">
                    <div className="space-y-3">
                      <h4 className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 uppercase tracking-wider">
                        Event Header & Sheet Branding
                      </h4>
                      <div>
                        <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                          Event Name
                        </label>
                        <input
                          type="text"
                          required
                          disabled={!canWrite}
                          value={draftEventName}
                          onChange={(e) => setDraftEventName(e.target.value)}
                          placeholder="e.g. WOFEX MANILA"
                          className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                            Event Dates Display
                          </label>
                          <input
                            type="text"
                            required
                            disabled={!canWrite}
                            value={draftDateDisplay}
                            onChange={(e) => setDraftDateDisplay(e.target.value)}
                            placeholder="6-9 AUGUST 2025"
                            className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                            Status
                          </label>
                          <select
                            disabled={!canWrite}
                            value={draftStatus}
                            onChange={(e) => setDraftStatus(e.target.value as 'active' | 'archived')}
                            className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                          >
                            <option value="active">Active</option>
                            <option value="archived">Archived</option>
                          </select>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                            Venue / Exhibition Hall
                          </label>
                          <input
                            type="text"
                            disabled={!canWrite}
                            value={draftVenue}
                            onChange={(e) => setDraftVenue(e.target.value)}
                            placeholder="SMX Convention Center"
                            className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                            Link to Org Event
                          </label>
                          <select
                            disabled={!canWrite}
                            value={draftOrgEventId}
                            onChange={(e) => setDraftOrgEventId(e.target.value)}
                            className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                          >
                            <option value="">Standalone Event</option>
                            {orgEvents.map((oe) => (
                              <option key={oe.id} value={oe.id}>
                                {oe.ref} · {oe.title}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                            Sheet Title
                          </label>
                          <input
                            type="text"
                            disabled={!canWrite}
                            value={draftSheetTitle}
                            onChange={(e) => setDraftSheetTitle(e.target.value)}
                            className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                            Company Header Subtitle
                          </label>
                          <input
                            type="text"
                            disabled={!canWrite}
                            value={draftSubtitle}
                            onChange={(e) => setDraftSubtitle(e.target.value)}
                            className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-3 items-center">
                        <div>
                          <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                            Event Title Color
                          </label>
                          <div className="flex items-center gap-1.5">
                            {TITLE_COLOR_PRESETS.map((c) => (
                              <button
                                key={c.hex}
                                type="button"
                                disabled={!canWrite}
                                onClick={() => setDraftTitleColor(c.hex)}
                                title={c.label}
                                className={`w-6 h-6 rounded border ${
                                  draftTitleColor.toLowerCase() === c.hex.toLowerCase()
                                    ? 'border-zinc-900 dark:border-white ring-2 ring-orange-500/40'
                                    : 'border-zinc-300 dark:border-zinc-700'
                                }`}
                                style={{ backgroundColor: c.hex }}
                              />
                            ))}
                          </div>
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                            Event Date Color
                          </label>
                          <div className="flex items-center gap-1.5">
                            {DATE_COLOR_PRESETS.map((c) => (
                              <button
                                key={c.hex}
                                type="button"
                                disabled={!canWrite}
                                onClick={() => setDraftDateColor(c.hex)}
                                title={c.label}
                                className={`w-6 h-6 rounded border ${
                                  draftDateColor.toLowerCase() === c.hex.toLowerCase()
                                    ? 'border-zinc-900 dark:border-white ring-2 ring-orange-500/40'
                                    : 'border-zinc-300 dark:border-zinc-700'
                                }`}
                                style={{ backgroundColor: c.hex }}
                              />
                            ))}
                          </div>
                        </div>
                      </div>

                      <label className="flex items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer">
                        <input
                          type="checkbox"
                          disabled={!canWrite}
                          checked={draftShowLogo}
                          onChange={(e) => setDraftShowLogo(e.target.checked)}
                          className="rounded border-zinc-300 text-orange-600 focus:ring-orange-500"
                        />
                        <span>Display Company Logo in top-right corner</span>
                      </label>
                    </div>

                    <div className="pt-4 border-t border-zinc-200 dark:border-zinc-800 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <h4 className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 uppercase tracking-wider">
                          Sheet Rows ({draftFields.length})
                        </h4>
                        {canWrite && (
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setDraftFields(STANDARD_PHOTO_FIELDS)}
                              className="px-2.5 py-1 rounded border border-zinc-300 dark:border-zinc-700 text-[11px] font-medium text-zinc-600 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 inline-flex items-center gap-1 whitespace-nowrap"
                              title="Restore the 9-row WOFEX Client Information Sheet format"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>Photo Default</span>
                            </button>
                            <button
                              type="button"
                              onClick={addBuilderField}
                              className="px-2.5 py-1 rounded bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-[11px] font-medium inline-flex items-center gap-1 whitespace-nowrap"
                            >
                              <Plus className="w-3 h-3" />
                              <span>Add Row</span>
                            </button>
                          </div>
                        )}
                      </div>

                      <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1">
                        {draftFields.map((fld, idx) => (
                          <div
                            key={fld.id}
                            className="p-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-950/60 space-y-2"
                          >
                            <div className="flex items-center gap-2">
                              <input
                                type="text"
                                disabled={!canWrite}
                                value={fld.label}
                                onChange={(e) => updateBuilderField(fld.id, { label: e.target.value })}
                                className="flex-1 min-w-0 px-2.5 py-1 text-xs font-medium rounded border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900"
                              />
                              <select
                                disabled={!canWrite}
                                value={fld.type}
                                onChange={(e) =>
                                  updateBuilderField(fld.id, {
                                    type: e.target.value as GuestFormFieldType,
                                    tall: e.target.value === 'textarea' ? true : fld.tall,
                                  })
                                }
                                className="px-2 py-1 text-xs rounded border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900"
                              >
                                <option value="text">Text</option>
                                <option value="date">Date</option>
                                <option value="tel">Phone</option>
                                <option value="email">Email</option>
                                <option value="textarea">Large Notes</option>
                                <option value="select">Dropdown</option>
                              </select>
                              {canWrite && (
                                <div className="flex items-center gap-0.5 shrink-0">
                                  <button
                                    type="button"
                                    disabled={idx === 0}
                                    onClick={() => moveBuilderField(idx, -1)}
                                    className="p-1 text-zinc-500 hover:text-zinc-900 disabled:opacity-30"
                                    title="Move up"
                                  >
                                    <ArrowUp className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={idx === draftFields.length - 1}
                                    onClick={() => moveBuilderField(idx, 1)}
                                    className="p-1 text-zinc-500 hover:text-zinc-900 disabled:opacity-30"
                                    title="Move down"
                                  >
                                    <ArrowDown className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => removeBuilderField(fld.id)}
                                    className="p-1 text-zinc-400 hover:text-red-600"
                                    title="Remove field"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              )}
                            </div>

                            {fld.type === 'select' && (
                              <input
                                type="text"
                                disabled={!canWrite}
                                value={(fld.options ?? []).join(', ')}
                                onChange={(e) =>
                                  updateBuilderField(fld.id, {
                                    options: e.target.value
                                      .split(',')
                                      .map((s) => s.trim())
                                      .filter(Boolean),
                                  })
                                }
                                placeholder="Dropdown options (comma-separated)"
                                className="w-full px-2.5 py-1 text-[11px] rounded border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900"
                              />
                            )}

                            <div className="flex items-center gap-4 text-[11px] text-zinc-600 dark:text-zinc-400">
                              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                                <input
                                  type="checkbox"
                                  disabled={!canWrite}
                                  checked={fld.required}
                                  onChange={(e) => updateBuilderField(fld.id, { required: e.target.checked })}
                                />
                                <span>Required</span>
                              </label>
                              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                                <input
                                  type="checkbox"
                                  disabled={!canWrite}
                                  checked={Boolean(fld.tall)}
                                  onChange={(e) => updateBuilderField(fld.id, { tall: e.target.checked })}
                                />
                                <span>Tall Box Row</span>
                              </label>
                            </div>
                          </div>
                        ))}
                      </div>

                      {canWrite && (
                        <button
                          type="submit"
                          disabled={savingBuilder}
                          className="w-full py-2.5 px-4 rounded-lg bg-orange-700 hover:bg-orange-800 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                        >
                          <Save className="w-3.5 h-3.5" />
                          <span>{savingBuilder ? 'Saving Form Design...' : 'Save Form Design'}</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Live Paper Sheet Format Preview */}
                  <div className="xl:col-span-7 rounded-lg bg-zinc-100 dark:bg-zinc-950/60 border border-zinc-200 dark:border-zinc-800 p-4 sm:p-6 space-y-3">
                    <div className="flex items-center justify-between text-xs text-zinc-500">
                      <span>Live Client Information Sheet Format Preview</span>
                      <span className="font-mono">{draftFields.length} rows</span>
                    </div>
                    <ClientInformationSheet
                      sheet={{
                        event_name: draftEventName,
                        event_date_display: draftDateDisplay,
                        venue: draftVenue,
                        sheet_title: draftSheetTitle,
                        company_subtitle: draftSubtitle,
                        show_logo: draftShowLogo,
                        title_color: draftTitleColor,
                        date_color: draftDateColor,
                        fields: draftFields,
                      }}
                      mode="preview"
                      readOnlyHint
                    />
                  </div>
                </form>
              )}

              {/* 3. COLLECTED GUEST SUBMISSIONS REGISTER */}
              {subMode === 'submissions' && (
                <div className="space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2 flex-1">
                      <div className="relative flex-1 min-w-[200px] max-w-xs">
                        <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={subSearch}
                          onChange={(e) => setSubSearch(e.target.value)}
                          placeholder="Search company, guest, contact, interest..."
                          className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                        />
                      </div>
                      <select
                        value={subStatusFilter}
                        onChange={(e) => setSubStatusFilter(e.target.value)}
                        className="px-3 py-1.5 text-xs rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                      >
                        <option value="all">All Statuses</option>
                        <option value="new">New</option>
                        <option value="contacted">Contacted</option>
                        <option value="qualified">Qualified</option>
                        <option value="converted_crm">Converted to CRM</option>
                        <option value="archived">Archived</option>
                      </select>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={handleExportSubmissionsCsv}
                        disabled={eventSubmissions.length === 0}
                        className="px-3 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 disabled:opacity-50 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Export CSV</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleExportSubmissionsPdf}
                        disabled={eventSubmissions.length === 0}
                        className="px-3 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 disabled:opacity-50 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                      >
                        <FileDown className="w-3.5 h-3.5" />
                        <span>Export PDF</span>
                      </button>
                    </div>
                  </div>

                  <DateRangeFilterToolbar
                    scopeLabel="Visit / Submit Date"
                    dateFrom={subDateFrom}
                    dateTo={subDateTo}
                    onChange={(from, to) => {
                      setSubDateFrom(from);
                      setSubDateTo(to);
                    }}
                    filteredCount={eventSubmissions.length}
                    totalCount={allEventSubsCount.length}
                  />

                  {eventSubmissions.length === 0 ? (
                    <div className="py-12 text-center border border-dashed border-zinc-200 dark:border-zinc-800 rounded-lg space-y-2">
                      <p className="text-xs text-zinc-500">
                        {allEventSubsCount.length === 0
                          ? 'No guests have been recorded for this event yet.'
                          : 'No guest entries match your current search or filter.'}
                      </p>
                      {canWrite && allEventSubsCount.length === 0 && (
                        <button
                          type="button"
                          onClick={() => setSubMode('collect')}
                          className="px-3.5 py-1.5 rounded-lg bg-orange-700 text-white text-xs font-medium"
                        >
                          Record First Guest
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="overflow-x-auto border border-zinc-200 dark:border-zinc-800 rounded-lg">
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-950/50 text-zinc-500">
                            <th className="py-2.5 px-3 font-medium">Date / Ref</th>
                            <th className="py-2.5 px-3 font-medium">Company Name</th>
                            <th className="py-2.5 px-3 font-medium">Guest & Position</th>
                            <th className="py-2.5 px-3 font-medium">Contact</th>
                            <th className="py-2.5 px-3 font-medium">KSCAT Contact</th>
                            <th className="py-2.5 px-3 font-medium">Interest / Discussion</th>
                            <th className="py-2.5 px-3 font-medium">Lead Status</th>
                            <th className="py-2.5 px-3 font-medium text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                          {eventSubmissions.map((s) => (
                            <tr key={s.id} className="hover:bg-zinc-50 dark:hover:bg-zinc-800/40 align-top">
                              <td className="py-3 px-3 whitespace-nowrap">
                                <div className="font-mono text-zinc-900 dark:text-zinc-100 tabular-nums">
                                  {formatDate(s.submitted_date)}
                                </div>
                                <div className="text-[11px] font-mono text-zinc-500">
                                  {s.ref} · {s.source === 'public_kiosk' ? 'Kiosk' : 'Staff'}
                                </div>
                              </td>
                              <td className="py-3 px-3 font-medium text-zinc-900 dark:text-zinc-100">
                                {s.company_name || '—'}
                              </td>
                              <td className="py-3 px-3">
                                <div className="font-medium text-zinc-900 dark:text-zinc-100">
                                  {[s.first_name, s.last_name].filter(Boolean).join(' ') || '—'}
                                </div>
                                <div className="text-[11px] text-zinc-500">{s.position || '—'}</div>
                              </td>
                              <td className="py-3 px-3">
                                <div className="font-mono text-zinc-800 dark:text-zinc-200">{s.contact_no || '—'}</div>
                                <div className="text-[11px] text-zinc-500">{s.email || '—'}</div>
                              </td>
                              <td className="py-3 px-3 text-zinc-700 dark:text-zinc-300">{s.contact_person || '—'}</td>
                              <td className="py-3 px-3 max-w-[240px] text-zinc-600 dark:text-zinc-400">
                                <div className="line-clamp-3">{s.interest_notes || '—'}</div>
                              </td>
                              <td className="py-3 px-3 whitespace-nowrap">
                                {canWrite ? (
                                  <select
                                    value={s.lead_status}
                                    onChange={(e) =>
                                      handleUpdateLeadStatus(s.id, e.target.value as EventGuestSubmission['lead_status'])
                                    }
                                    className="px-2 py-1 text-xs rounded border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                                  >
                                    <option value="new">New</option>
                                    <option value="contacted">Contacted</option>
                                    <option value="qualified">Qualified</option>
                                    <option value="converted_crm">Converted CRM</option>
                                    <option value="archived">Archived</option>
                                  </select>
                                ) : (
                                  <StatusText status={s.lead_status} />
                                )}
                                {s.converted_party_ref && (
                                  <div className="mt-1 text-[11px] font-mono text-emerald-700 dark:text-emerald-400">
                                    CRM: {s.converted_party_ref}
                                  </div>
                                )}
                              </td>
                              <td className="py-3 px-3 text-right whitespace-nowrap">
                                <div className="inline-flex items-center justify-end gap-1.5">
                                  {canConvertCrm && !s.converted_party_id && (
                                    <button
                                      type="button"
                                      disabled={convertingId === s.id}
                                      onClick={() => handleConvertToCrm(s)}
                                      className="px-2.5 py-1 rounded border border-zinc-300 dark:border-zinc-700 text-[11px] font-medium text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 whitespace-nowrap"
                                    >
                                      {convertingId === s.id ? 'Converting...' : 'To CRM'}
                                    </button>
                                  )}
                                  {canDelete && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        onPromptDelete(
                                          `/api/event-guest-submissions/${s.id}`,
                                          `${s.ref} (${s.company_name || s.first_name || 'Guest'})`
                                        )
                                      }
                                      className="p-1.5 rounded text-zinc-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
                                      title="Delete guest entry"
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
              )}
            </div>
          )}
        </div>
      )}

      {/* Create New Event Guest Form Modal */}
      <Modal
        open={createModalOpen}
        onClose={onCloseCreateModal}
        title="New Event Guest Form"
        subtitle="Pre-configured with the 9-row Client Information Sheet format."
      >
        <form onSubmit={handleCreateForm} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">Event Name</label>
            <input
              type="text"
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="e.g. WOFEX MANILA 2026"
              className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                Event Dates Banner Text
              </label>
              <input
                type="text"
                required
                value={newDateDisplay}
                onChange={(e) => setNewDateDisplay(e.target.value)}
                placeholder="e.g. 6-9 AUGUST 2026"
                className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                Linked Org Event (Optional)
              </label>
              <select
                value={newOrgEventId}
                onChange={(e) => setNewOrgEventId(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              >
                <option value="">Standalone Event</option>
                {orgEvents.map((oe) => (
                  <option key={oe.id} value={oe.id}>
                    {oe.ref} · {oe.title}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">Start Date</label>
              <input
                type="date"
                value={newStartDate}
                onChange={(e) => setNewStartDate(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">End Date</label>
              <input
                type="date"
                value={newEndDate}
                onChange={(e) => setNewEndDate(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">Venue / Location</label>
            <input
              type="text"
              value={newVenue}
              onChange={(e) => setNewVenue(e.target.value)}
              placeholder="SMX Convention Center, Manila"
              className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">Sheet Title</label>
              <input
                type="text"
                value={newSheetTitle}
                onChange={(e) => setNewSheetTitle(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">Company Subtitle</label>
              <input
                type="text"
                value={newSubtitle}
                onChange={(e) => setNewSubtitle(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onCloseCreateModal}
              className="px-4 py-2 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={creatingForm}
              className="px-4 py-2 rounded-lg bg-orange-700 hover:bg-orange-800 disabled:opacity-60 text-white text-xs font-medium"
            >
              {creatingForm ? 'Creating...' : 'Create Event Form'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

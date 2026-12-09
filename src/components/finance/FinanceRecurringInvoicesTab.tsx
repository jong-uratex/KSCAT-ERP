import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  Download,
  FileDown,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Zap,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { formatDateRangeLabel, matchesDateRange } from '../../lib/dateRange';
import { formatCurrency, formatDate } from '../../lib/format';
import { exportTableToPdf } from '../../lib/pdfExport';
import type {
  CurrencyPeriodRateItem,
  CurrencyRateItem,
  DocumentLine,
  ProductItem,
  Project,
  RecurringBillingFrequency,
  RecurringInvoiceItem,
  RecurringInvoicesPayload,
  TaxRateItem,
  ThirdParty,
} from '../../types/erp';
import { Modal } from '../Modal';
import { DateRangeFilterToolbar } from '../DateRangeFilterToolbar';
import { StatusText } from '../StatusText';
import {
  downloadCsvBlob,
  formatMoneyWithCode,
  parseDocumentLines,
} from './financeHelpers';

interface FinanceRecurringInvoicesTabProps {
  thirdParties: ThirdParty[];
  products: ProductItem[];
  projects: Project[];
  currencies: CurrencyRateItem[];
  periodRates?: CurrencyPeriodRateItem[];
  baseCurrencyCode?: string;
  taxRates: TaxRateItem[];
  canWrite: boolean;
  canValidate: boolean;
  canDelete: boolean;
  refreshTick?: number;
  onReloadBilling: () => Promise<void>;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
  onPromptDelete: (url: string, title: string, itemLabel: string, warning?: string) => void;
}

const CYCLE_LABELS: Record<RecurringBillingFrequency, string> = {
  weekly: 'Weekly (7d)',
  biweekly: 'Bi-Weekly (14d)',
  monthly: 'Monthly',
  quarterly: 'Quarterly (3m)',
  semi_annual: 'Semi-Annual (6m)',
  annual: 'Annual (12m)',
};

const EMPTY_LINE: DocumentLine = {
  productId: null,
  ref: '',
  label: '',
  qty: 1,
  unitPrice: 0,
  discountPct: 0,
  taxRate: 20,
};

export function FinanceRecurringInvoicesTab({
  thirdParties,
  products,
  projects,
  currencies,
  periodRates = [],
  baseCurrencyCode = 'USD',
  taxRates,
  canWrite,
  canValidate,
  canDelete,
  refreshTick = 0,
  onReloadBilling,
  onNotify,
  onPromptDelete,
}: FinanceRecurringInvoicesTabProps) {
  const [payload, setPayload] = useState<RecurringInvoicesPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [runningDue, setRunningDue] = useState(false);
  const [generatingId, setGeneratingId] = useState<number | null>(null);
  const [exporting, setExporting] = useState(false);

  // Filters & scheduler effective date
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'customer' | 'supplier'>('all');
  const [frequencyFilter, setFrequencyFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [schedulerDate, setSchedulerDate] = useState(() => new Date().toISOString().slice(0, 10));

  // Create / Edit Template Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<RecurringInvoiceItem | null>(null);
  const [fType, setFType] = useState<'customer' | 'supplier'>('customer');
  const [fPartyId, setFPartyId] = useState('');
  const [fProjectId, setFProjectId] = useState('');
  const [fTitle, setFTitle] = useState('');
  const [fFreq, setFFreq] = useState<RecurringBillingFrequency>('monthly');
  const [fStartDate, setFStartDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [fNextRunDate, setFNextRunDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [fEndDate, setFEndDate] = useState('');
  const [fDueDays, setFDueDays] = useState('30');
  const [fMaxOcc, setFMaxOcc] = useState('');
  const [fCurrency, setFCurrency] = useState(baseCurrencyCode || 'USD');
  const [fAutoSchedule, setFAutoSchedule] = useState(true);
  const [fAutoValidate, setFAutoValidate] = useState(false);
  const [fStatus, setFStatus] = useState<'active' | 'paused' | 'ended'>('active');
  const [fLines, setFLines] = useState<DocumentLine[]>([{ ...EMPTY_LINE }]);
  const [fNotes, setFNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const buildQueryString = useCallback(() => {
    const params = new URLSearchParams();
    if (typeFilter !== 'all') params.set('invoiceType', typeFilter);
    if (statusFilter !== 'all') params.set('status', statusFilter);
    if (frequencyFilter !== 'all') params.set('frequency', frequencyFilter);
    if (search.trim()) params.set('q', search.trim());
    if (schedulerDate) params.set('asOfDate', schedulerDate);
    const qs = params.toString();
    return qs ? `?${qs}` : '';
  }, [typeFilter, statusFilter, frequencyFilter, search, schedulerDate]);

  const loadRecurring = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await apiRequest<RecurringInvoicesPayload>(
        `/api/finance/recurring-invoices${buildQueryString()}`
      );
      setPayload(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load recurring invoice schedules.');
    } finally {
      setLoading(false);
    }
  }, [buildQueryString]);

  useEffect(() => {
    loadRecurring();
  }, [loadRecurring, refreshTick]);

  const eligibleParties = useMemo(() => {
    return thirdParties.filter((tp) => {
      if (fType === 'customer') return tp.party_type === 'customer' || tp.party_type === 'customer_supplier';
      return tp.party_type === 'supplier' || tp.party_type === 'customer_supplier';
    });
  }, [thirdParties, fType]);

  const liveLineTotals = useMemo(() => {
    let subtotalHt = 0;
    let taxTotal = 0;
    for (const l of fLines) {
      const lineNet = (Number(l.qty) || 0) * (Number(l.unitPrice) || 0) * (1 - (Number(l.discountPct) || 0) / 100);
      subtotalHt += lineNet;
      taxTotal += lineNet * ((Number(l.taxRate) || 0) / 100);
    }
    subtotalHt = Math.round(subtotalHt * 100) / 100;
    taxTotal = Math.round(taxTotal * 100) / 100;
    const totalTtc = Math.round((subtotalHt + taxTotal) * 100) / 100;
    return { subtotalHt, taxTotal, totalTtc };
  }, [fLines]);

  const previewFxRate = useMemo(() => {
    const clean = fCurrency.toUpperCase();
    if (clean === baseCurrencyCode.toUpperCase()) return 1;
    const pMatch = periodRates.find(
      (r) => r.currency_code.toUpperCase() === clean && r.effective_from <= fNextRunDate && r.effective_to >= fNextRunDate
    );
    if (pMatch && pMatch.exchange_rate > 0) return pMatch.exchange_rate;
    const spot = currencies.find((c) => c.code.toUpperCase() === clean);
    return spot && spot.exchange_rate > 0 ? spot.exchange_rate : 1;
  }, [fCurrency, fNextRunDate, baseCurrencyCode, periodRates, currencies]);

  function openCreateModal() {
    const today = new Date().toISOString().slice(0, 10);
    const defaultCustomer =
      thirdParties.find((tp) => tp.party_type === 'customer' || tp.party_type === 'customer_supplier') ??
      thirdParties[0];
    const firstProd = products.find((p) => p.product_type === 'service') ?? products[0];
    setEditing(null);
    setFType('customer');
    setFPartyId(defaultCustomer ? String(defaultCustomer.id) : '');
    setFProjectId('');
    setFTitle('');
    setFFreq('monthly');
    setFStartDate(today);
    setFNextRunDate(today);
    setFEndDate('');
    setFDueDays('30');
    setFMaxOcc('');
    setFCurrency(baseCurrencyCode || 'USD');
    setFAutoSchedule(true);
    setFAutoValidate(false);
    setFStatus('active');
    setFLines(
      firstProd
        ? [
            {
              productId: firstProd.id,
              ref: firstProd.ref,
              label: firstProd.name,
              qty: 1,
              unitPrice: firstProd.sell_price,
              discountPct: 0,
              taxRate: firstProd.tax_rate,
            },
          ]
        : [{ ...EMPTY_LINE }]
    );
    setFNotes('');
    setModalOpen(true);
  }

  function openEditModal(item: RecurringInvoiceItem) {
    const parsed = parseDocumentLines(item.lines_json);
    setEditing(item);
    setFType(item.invoice_type);
    setFPartyId(String(item.third_party_id));
    setFProjectId(item.project_id ? String(item.project_id) : '');
    setFTitle(item.title);
    setFFreq(item.frequency);
    setFStartDate(item.start_date || item.next_run_date);
    setFNextRunDate(item.next_run_date);
    setFEndDate(item.end_date || '');
    setFDueDays(String(item.due_days ?? 30));
    setFMaxOcc(item.max_occurrences ? String(item.max_occurrences) : '');
    setFCurrency(item.currency || baseCurrencyCode || 'USD');
    setFAutoSchedule(Number(item.auto_schedule ?? 1) === 1);
    setFAutoValidate(Number(item.auto_validate ?? 0) === 1);
    setFStatus(item.status);
    setFLines(parsed.length > 0 ? parsed : [{ ...EMPTY_LINE, label: item.title, unitPrice: item.total_ttc }]);
    setFNotes(item.notes || '');
    setModalOpen(true);
  }

  function handleSelectLineProduct(idx: number, prodIdStr: string) {
    const prod = products.find((p) => p.id === Number(prodIdStr));
    setFLines((prev) =>
      prev.map((l, i) => {
        if (i !== idx) return l;
        if (!prod) return { ...l, productId: null };
        return {
          ...l,
          productId: prod.id,
          ref: prod.ref,
          label: prod.name,
          unitPrice: fType === 'supplier' ? prod.cost_price : prod.sell_price,
          taxRate: prod.tax_rate,
        };
      })
    );
  }

  async function handleSaveTemplate(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const body = {
        invoiceType: fType,
        thirdPartyId: Number(fPartyId),
        projectId: fProjectId ? Number(fProjectId) : null,
        title: fTitle,
        frequency: fFreq,
        startDate: fStartDate,
        endDate: fEndDate,
        nextRunDate: fNextRunDate,
        dueDays: Number(fDueDays) || 0,
        maxOccurrences: fMaxOcc.trim() ? Number(fMaxOcc) : null,
        currency: fCurrency,
        autoSchedule: fAutoSchedule,
        autoValidate: fAutoValidate,
        status: fStatus,
        lines: fLines,
        notes: fNotes,
      };
      if (editing) {
        await apiRequest(`/api/finance/recurring-invoices/${editing.id}`, {
          method: 'PUT',
          body,
        });
        onNotify(`Recurring template ${editing.ref} updated.`);
      } else {
        await apiRequest('/api/finance/recurring-invoices', {
          method: 'POST',
          body,
        });
        onNotify('Recurring billing template created.');
      }
      setModalOpen(false);
      await Promise.all([loadRecurring(), onReloadBilling()]);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to save recurring template.', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleGenerateSingle(item: RecurringInvoiceItem) {
    setGeneratingId(item.id);
    try {
      const res = await apiRequest<{
        invoice: { ref: string };
        nextRunDate: string;
        message: string;
      }>(`/api/finance/recurring-invoices/${item.id}/generate`, {
        method: 'POST',
        body: { issueDate: schedulerDate },
      });
      onNotify(`${res.message} Next run scheduled for ${formatDate(res.nextRunDate)}.`);
      await Promise.all([loadRecurring(), onReloadBilling()]);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to generate invoice.', 'error');
    } finally {
      setGeneratingId(null);
    }
  }

  async function handleRunDueScheduler() {
    setRunningDue(true);
    try {
      const res = await apiRequest<{
        runDate: string;
        processedCount: number;
        skippedCount: number;
        generated: Array<{ templateRef: string; invoice: { ref: string } }>;
      }>('/api/finance/recurring-invoices/run-due', {
        method: 'POST',
        body: {
          asOfDate: schedulerDate,
          invoiceType: typeFilter,
        },
      });
      if (res.processedCount === 0) {
        onNotify(`No active auto-scheduled templates were due on or before ${formatDate(res.runDate)}.`);
      } else {
        onNotify(
          `Auto-scheduler generated ${res.processedCount} invoice(s) as of ${formatDate(res.runDate)}.`
        );
      }
      await Promise.all([loadRecurring(), onReloadBilling()]);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Auto-scheduler execution failed.', 'error');
    } finally {
      setRunningDue(false);
    }
  }

  async function handleToggleStatus(item: RecurringInvoiceItem) {
    const nextStatus = item.status === 'active' ? 'paused' : 'active';
    try {
      await apiRequest(`/api/finance/recurring-invoices/${item.id}`, {
        method: 'PUT',
        body: { status: nextStatus },
      });
      onNotify(`Schedule ${item.ref} set to ${nextStatus}.`);
      await Promise.all([loadRecurring(), onReloadBilling()]);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to update schedule status.', 'error');
    }
  }

  async function handleExportCsv() {
    setExporting(true);
    try {
      const res = await apiRequest<{ filename: string; csv: string }>(
        `/api/finance/recurring-invoices/export${buildQueryString()}`
      );
      downloadCsvBlob(res.filename, res.csv);
      onNotify('Recurring billing schedules CSV downloaded.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to export CSV.', 'error');
    } finally {
      setExporting(false);
    }
  }

  function handleExportPdf() {
    if (!payload || !summary) return;
    const today = new Date().toISOString().slice(0, 10);
    exportTableToPdf({
      title: 'Recurring Billing Schedules & Execution Log',
      subtitle: 'Automated Invoice Templates, Cycle Cadence & MRR Summary',
      moduleLabel: 'Finance · Recurring Billing',
      filename: `kscat-recurring-invoices-${today}.pdf`,
      orientation: 'landscape',
      metadata: [
        { label: 'Scope', value: typeFilter === 'all' ? 'Customer & Supplier' : typeFilter.toUpperCase() },
        { label: 'Frequency', value: frequencyFilter === 'all' ? 'All Cycles' : frequencyFilter },
        { label: 'Status', value: statusFilter === 'all' ? 'All Statuses' : statusFilter },
        { label: 'Scheduler Date', value: formatDate(schedulerDate) },
      ],
      kpis: [
        { label: 'Monthly Recurring (MRR)', value: formatCurrency(summary.monthlyRecurringRevenueBase), sublabel: `ARR: ${formatCurrency(summary.annualizedRunRateBase)}`, tone: 'accent' },
        { label: 'Active Templates', value: String(summary.activeCount), sublabel: `${summary.autoScheduledCount} auto-scheduled` },
        { label: 'Due for Scheduling', value: String(summary.dueNowCount), tone: summary.dueNowCount > 0 ? 'warning' : 'positive' },
        { label: 'Invoices Generated', value: String(summary.totalGeneratedCount), sublabel: `${summary.autoValidateCount} auto-validate` },
      ],
      sections: [
        {
          title: `Recurring Billing Templates (${filteredTemplates.length})`,
          columns: [
            { header: 'Ref', key: 'ref', width: 22 },
            { header: 'Template Title', key: 'title' },
            { header: 'Counterparty', key: 'party_name' },
            { header: 'Cycle', format: (t: RecurringInvoiceItem) => CYCLE_LABELS[t.frequency] || t.frequency, width: 24 },
            { header: 'Next Run', format: (t: RecurringInvoiceItem) => formatDate(t.next_run_date), width: 22 },
            { header: 'Amount', align: 'right', format: (t: RecurringInvoiceItem) => formatMoneyWithCode(t.total_ttc, t.currency) },
            { header: 'Runs', align: 'right', format: (t: RecurringInvoiceItem) => String(t.occurrences_count ?? 0), width: 14 },
            { header: 'Status', format: (t: RecurringInvoiceItem) => t.status.toUpperCase(), width: 20 },
          ],
          rows: filteredTemplates,
        },
        ...(filteredRuns.length > 0
          ? [
              {
                title: `Recent Execution Runs (${filteredRuns.length})`,
                columns: [
                  { header: 'Template Ref', key: 'recurring_ref', width: 24 },
                  { header: 'Generated Invoice', key: 'invoice_ref', width: 26 },
                  { header: 'Counterparty', format: (r: typeof filteredRuns[number]) => r.party_name || '-' },
                  { header: 'Run Date', format: (r: typeof filteredRuns[number]) => formatDate(r.scheduled_date), width: 24 },
                  { header: 'Trigger', key: 'trigger_mode', width: 24 },
                  { header: 'Amount', align: 'right' as const, format: (r: typeof filteredRuns[number]) => formatMoneyWithCode(r.amount_ttc, r.currency) },
                ],
                rows: filteredRuns,
              },
            ]
          : []),
      ],
    });
    onNotify('Recurring Billing PDF report downloaded.');
  }

  function resetFilters() {
    setSearch('');
    setTypeFilter('all');
    setFrequencyFilter('all');
    setStatusFilter('all');
    setDateFrom('');
    setDateTo('');
  }

  const summary = payload?.summary;
  const rawTemplates = payload?.templates ?? [];
  const rawRuns = payload?.runs ?? [];
  const filteredTemplates = useMemo(
    () => rawTemplates.filter((t) => matchesDateRange(t.next_run_date, dateFrom, dateTo)),
    [rawTemplates, dateFrom, dateTo]
  );
  const filteredRuns = useMemo(
    () => rawRuns.filter((r) => matchesDateRange(r.scheduled_date || r.executed_at, dateFrom, dateTo)),
    [rawRuns, dateFrom, dateTo]
  );
  const hasFilters =
    Boolean(search.trim()) ||
    typeFilter !== 'all' ||
    frequencyFilter !== 'all' ||
    statusFilter !== 'all' ||
    Boolean(dateFrom) ||
    Boolean(dateTo);

  return (
    <div className="space-y-5">
      {/* 4-Column KPI Summary Strip */}
      {loading && !payload ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[0, 1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 animate-pulse space-y-2"
            >
              <div className="h-3 w-28 rounded bg-zinc-200 dark:bg-zinc-800" />
              <div className="h-7 w-32 rounded bg-zinc-200 dark:bg-zinc-800" />
              <div className="h-3 w-40 rounded bg-zinc-100 dark:bg-zinc-800/70" />
            </div>
          ))}
        </div>
      ) : error && !payload ? (
        <div className="rounded-xl border border-red-200 dark:border-red-900/60 bg-white dark:bg-zinc-900 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
            <div>
              <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Recurring Invoices Unavailable
              </div>
              <p className="text-xs text-zinc-500 mt-0.5">{error}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={loadRecurring}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 whitespace-nowrap shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Retry
          </button>
        </div>
      ) : summary ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4">
            <div className="text-xs text-zinc-500">Monthly Recurring Revenue (MRR)</div>
            <div className="text-2xl font-semibold font-mono tabular-nums text-zinc-900 dark:text-zinc-100 mt-1">
              {formatCurrency(summary.monthlyRecurringRevenueBase)}
            </div>
            <div className="text-xs text-zinc-500 mt-1.5 font-mono tabular-nums">
              ARR: {formatCurrency(summary.annualizedRunRateBase)}
            </div>
          </div>

          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4">
            <div className="text-xs text-zinc-500">Active Billing Templates</div>
            <div className="text-2xl font-semibold font-mono tabular-nums text-zinc-900 dark:text-zinc-100 mt-1">
              {summary.activeCount}
            </div>
            <div className="text-xs text-zinc-500 mt-1.5">
              {summary.autoScheduledCount} auto-scheduled · {summary.pausedCount} paused · {summary.endedCount} ended
            </div>
          </div>

          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-zinc-500">Due for Scheduling</span>
              <span
                className={`text-[11px] font-medium whitespace-nowrap ${
                  summary.dueNowCount > 0
                    ? 'text-amber-700 dark:text-amber-400'
                    : 'text-emerald-700 dark:text-emerald-400'
                }`}
              >
                {summary.dueNowCount > 0 ? 'Batch Due' : 'Up to Date'}
              </span>
            </div>
            <div
              className={`text-2xl font-semibold font-mono tabular-nums mt-1 ${
                summary.dueNowCount > 0
                  ? 'text-amber-700 dark:text-amber-400'
                  : 'text-zinc-900 dark:text-zinc-100'
              }`}
            >
              {summary.dueNowCount}
            </div>
            <div className="text-xs text-zinc-500 mt-1.5">
              As of {formatDate(schedulerDate)}
            </div>
          </div>

          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4">
            <div className="text-xs text-zinc-500">Invoices Generated</div>
            <div className="text-2xl font-semibold font-mono tabular-nums text-zinc-900 dark:text-zinc-100 mt-1">
              {summary.totalGeneratedCount}
            </div>
            <div className="text-xs text-zinc-500 mt-1.5">
              {summary.autoValidateCount} template(s) auto-validate to AR
            </div>
          </div>
        </div>
      ) : null}

      {/* Filter & Automatic Scheduler Control Bar */}
      <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Recurring Invoice Templates &amp; Automated Billing Cycles
            </h2>
            <p className="text-xs text-zinc-500">
              Define multi-line customer billing templates, set payment terms and cycle cadence, and trigger due schedules in batch.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 px-2.5 py-1 bg-zinc-50/70 dark:bg-zinc-950/60">
              <CalendarClock className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
              <span className="text-[11px] text-zinc-500 whitespace-nowrap">Run Date</span>
              <input
                type="date"
                value={schedulerDate}
                onChange={(e) => setSchedulerDate(e.target.value)}
                aria-label="Scheduler effective run date"
                className="bg-transparent text-xs font-mono text-zinc-900 dark:text-zinc-100 focus:outline-none"
              />
            </div>

            {canWrite && (
              <button
                type="button"
                onClick={handleRunDueScheduler}
                disabled={runningDue}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-900 dark:border-zinc-100 bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-medium hover:opacity-90 whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                <Zap className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {runningDue
                    ? 'Running...'
                    : `Run Due Scheduler${summary && summary.dueNowCount > 0 ? ` (${summary.dueNowCount})` : ''}`}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={handleExportCsv}
              disabled={exporting || !payload}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5 shrink-0" />
              <span>{exporting ? 'Exporting...' : 'Export CSV'}</span>
            </button>

            <button
              type="button"
              onClick={handleExportPdf}
              disabled={!payload}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <FileDown className="w-3.5 h-3.5 shrink-0" />
              <span>Export PDF</span>
            </button>

            {canWrite && (
              <button
                type="button"
                onClick={openCreateModal}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-orange-700 hover:bg-orange-800 text-white text-xs font-medium whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5 shrink-0" />
                <span>New Recurring Template</span>
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search ref, template, customer..."
              aria-label="Search recurring templates"
              className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs text-zinc-900 dark:text-zinc-100"
            />
          </div>

          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as 'all' | 'customer' | 'supplier')}
            aria-label="Filter by ledger type"
            className="px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs text-zinc-900 dark:text-zinc-100"
          >
            <option value="all">All Template Types</option>
            <option value="customer">Customer Recurring Invoices</option>
            <option value="supplier">Supplier Recurring Bills</option>
          </select>

          <select
            value={frequencyFilter}
            onChange={(e) => setFrequencyFilter(e.target.value)}
            aria-label="Filter by billing cycle"
            className="px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs text-zinc-900 dark:text-zinc-100"
          >
            <option value="all">All Billing Cycles</option>
            {(Object.keys(CYCLE_LABELS) as RecurringBillingFrequency[]).map((key) => (
              <option key={key} value={key}>
                {CYCLE_LABELS[key]}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-2">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter by schedule status"
              className="flex-1 px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs text-zinc-900 dark:text-zinc-100"
            >
              <option value="all">All Schedule States</option>
              <option value="due_now">Due Now</option>
              <option value="active">Active</option>
              <option value="paused">Paused</option>
              <option value="ended">Ended</option>
            </select>
            {hasFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 whitespace-nowrap shrink-0"
              >
                Reset
              </button>
            )}
          </div>
        </div>

        <DateRangeFilterToolbar
          dateFrom={dateFrom}
          dateTo={dateTo}
          onChange={(from, to) => {
            setDateFrom(from);
            setDateTo(to);
          }}
          scopeLabel="Next Run / Execution Date"
          filteredCount={filteredTemplates.length}
          totalCount={rawTemplates.length}
          compact
          className="pt-2 border-t border-zinc-100 dark:border-zinc-800/80"
        />
      </div>

      {/* Recurring Templates Table */}
      <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-zinc-50 dark:bg-zinc-950/60 border-b border-zinc-200 dark:border-zinc-800 text-xs text-zinc-500">
            <tr>
              <th className="text-left px-4 py-2.5 font-medium">Template · Scope</th>
              <th className="text-left px-4 py-2.5 font-medium">Customer · Project</th>
              <th className="text-left px-4 py-2.5 font-medium">Billing Cycle · Automation</th>
              <th className="text-left px-4 py-2.5 font-medium whitespace-nowrap">Next Scheduled Run</th>
              <th className="text-right px-4 py-2.5 font-medium whitespace-nowrap">Cycle Amount</th>
              <th className="text-left px-4 py-2.5 font-medium whitespace-nowrap">Occurrences</th>
              <th className="text-left px-4 py-2.5 font-medium whitespace-nowrap">Status</th>
              <th className="text-right px-4 py-2.5 font-medium whitespace-nowrap">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
            {filteredTemplates.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-4 py-10 text-center">
                  <div className="inline-flex flex-col items-center gap-2 text-zinc-500">
                    <span className="text-xs">
                      {hasFilters
                        ? 'No recurring templates match your active filters.'
                        : 'No recurring invoice templates configured yet.'}
                    </span>
                    {hasFilters ? (
                      <button
                        type="button"
                        onClick={resetFilters}
                        className="px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800"
                      >
                        Clear Filters
                      </button>
                    ) : canWrite ? (
                      <button
                        type="button"
                        onClick={openCreateModal}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-orange-700 hover:bg-orange-800 text-white text-xs font-medium"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Create First Recurring Template
                      </button>
                    ) : null}
                  </div>
                </td>
              </tr>
            ) : (
              filteredTemplates.map((t) => {
                const lines = parseDocumentLines(t.lines_json);
                const isDue = Boolean(t.is_due);
                return (
                  <tr key={t.id} className="hover:bg-zinc-50/70 dark:hover:bg-zinc-800/40 transition-colors">
                    <td className="px-4 py-2.5">
                      <div className="flex items-center gap-1.5 text-xs">
                        <span className="font-mono font-semibold text-orange-700 dark:text-orange-400">
                          {t.ref}
                        </span>
                        <span className="text-zinc-400" aria-hidden="true">·</span>
                        <span className="text-[11px] text-zinc-500 capitalize">
                          {t.invoice_type === 'customer' ? 'Customer AR' : 'Supplier AP'}
                        </span>
                      </div>
                      <div className="text-xs font-medium text-zinc-900 dark:text-zinc-100">
                        {t.title}
                      </div>
                      <div className="text-[11px] text-zinc-500">
                        {lines.length} line(s)
                        {t.last_generated_ref ? ` · Last: ${t.last_generated_ref}` : ''}
                      </div>
                    </td>

                    <td className="px-4 py-2.5">
                      <div className="text-xs text-zinc-900 dark:text-zinc-100">{t.party_name}</div>
                      <div className="text-[11px] text-zinc-500">
                        <span className="font-mono">{t.party_ref}</span>
                        {t.project_ref ? ` · ${t.project_ref}` : ''}
                      </div>
                    </td>

                    <td className="px-4 py-2.5">
                      <div className="text-xs font-medium text-zinc-800 dark:text-zinc-200">
                        {CYCLE_LABELS[t.frequency] || t.frequency}
                        <span className="text-zinc-400 font-normal"> · Net {t.due_days ?? 30}d</span>
                      </div>
                      <div className="text-[11px] text-zinc-500">
                        {Number(t.auto_schedule ?? 1) === 1 ? 'Auto-Scheduled' : 'Manual Trigger Only'}
                        {' · '}
                        {Number(t.auto_validate ?? 0) === 1 ? 'Auto-Validate' : 'Draft Review'}
                      </div>
                    </td>

                    <td className="px-4 py-2.5 whitespace-nowrap">
                      <div className="font-mono tabular-nums text-xs text-zinc-900 dark:text-zinc-100">
                        {formatDate(t.next_run_date)}
                      </div>
                      <div
                        className={`text-[11px] font-medium ${
                          isDue
                            ? 'text-amber-700 dark:text-amber-400'
                            : t.end_date
                              ? 'text-zinc-500'
                              : 'text-zinc-400'
                        }`}
                      >
                        {isDue
                          ? 'Due for Generation'
                          : t.end_date
                            ? `Ends ${formatDate(t.end_date)}`
                            : 'Ongoing Cycle'}
                      </div>
                    </td>

                    <td className="px-4 py-2.5 text-right whitespace-nowrap">
                      <div className="font-mono tabular-nums text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                        {formatMoneyWithCode(t.total_ttc, t.currency)}
                      </div>
                      {t.currency !== baseCurrencyCode && t.base_total_ttc !== undefined && (
                        <div className="text-[11px] font-mono tabular-nums text-zinc-500">
                          ≈ {formatMoneyWithCode(t.base_total_ttc, baseCurrencyCode)}
                        </div>
                      )}
                    </td>

                    <td className="px-4 py-2.5 font-mono tabular-nums text-xs text-zinc-700 dark:text-zinc-300 whitespace-nowrap">
                      {t.max_occurrences
                        ? `${t.occurrences_count ?? 0} / ${t.max_occurrences}`
                        : `${t.occurrences_count ?? 0} run(s)`}
                    </td>

                    <td className="px-4 py-2.5 whitespace-nowrap">
                      <StatusText status={t.status} />
                    </td>

                    <td className="px-4 py-2.5 text-right whitespace-nowrap space-x-2">
                      {canWrite && t.status !== 'ended' && (
                        <button
                          type="button"
                          onClick={() => handleGenerateSingle(t)}
                          disabled={generatingId === t.id}
                          className="text-xs font-medium text-orange-700 dark:text-orange-400 hover:underline disabled:opacity-50 align-middle"
                        >
                          {generatingId === t.id ? 'Generating...' : 'Generate Now'}
                        </button>
                      )}
                      {canWrite && t.status !== 'ended' && (
                        <button
                          type="button"
                          onClick={() => handleToggleStatus(t)}
                          title={t.status === 'active' ? 'Pause schedule' : 'Resume schedule'}
                          aria-label={`Toggle ${t.ref}`}
                          className="text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 inline-flex items-center align-middle"
                        >
                          {t.status === 'active' ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                        </button>
                      )}
                      {canWrite && (
                        <button
                          type="button"
                          onClick={() => openEditModal(t)}
                          title="Edit template"
                          aria-label={`Edit ${t.ref}`}
                          className="text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 inline-flex items-center align-middle"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {canDelete && (
                        <button
                          type="button"
                          onClick={() =>
                            onPromptDelete(
                              `/api/finance/recurring-invoices/${t.id}`,
                              'Delete Recurring Schedule',
                              `${t.ref} — ${t.title}`
                            )
                          }
                          title="Delete template"
                          aria-label={`Delete ${t.ref}`}
                          className="text-zinc-400 hover:text-red-600 inline-flex items-center align-middle"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Scheduled Execution History Log */}
      <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden">
        <div className="px-4 py-3 border-b border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
              Scheduled Billing Run Log ({filteredRuns.length})
            </h3>
            <p className="text-[11px] text-zinc-500">
              Complete audit history of automatic scheduler runs and manual template generations ({formatDateRangeLabel(dateFrom, dateTo)}).
            </p>
          </div>
          <button
            type="button"
            onClick={loadRecurring}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 whitespace-nowrap"
          >
            <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-zinc-50 dark:bg-zinc-950/60 border-b border-zinc-200 dark:border-zinc-800 text-zinc-500">
              <tr>
                <th className="text-left px-4 py-2 font-medium whitespace-nowrap">Executed At</th>
                <th className="text-left px-4 py-2 font-medium whitespace-nowrap">Template</th>
                <th className="text-left px-4 py-2 font-medium whitespace-nowrap">Invoice Generated</th>
                <th className="text-left px-4 py-2 font-medium whitespace-nowrap">Trigger Mode</th>
                <th className="text-right px-4 py-2 font-medium whitespace-nowrap">Amount</th>
                <th className="text-left px-4 py-2 font-medium">Execution Summary</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
              {filteredRuns.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-zinc-500">
                    No recurring invoice executions match the selected range.
                  </td>
                </tr>
              ) : (
                filteredRuns.map((run) => (
                  <tr key={run.id} className="hover:bg-zinc-50/70 dark:hover:bg-zinc-800/40">
                    <td className="px-4 py-2 font-mono tabular-nums whitespace-nowrap text-zinc-600 dark:text-zinc-400">
                      {formatDate(run.executed_at.slice(0, 10))}
                    </td>
                    <td className="px-4 py-2 whitespace-nowrap">
                      <span className="font-mono font-medium text-zinc-800 dark:text-zinc-200">
                        {run.recurring_ref}
                      </span>
                      {run.party_name && (
                        <span className="text-zinc-500"> · {run.party_name}</span>
                      )}
                    </td>
                    <td className="px-4 py-2 whitespace-nowrap">
                      <span className="font-mono font-semibold text-orange-700 dark:text-orange-400">
                        {run.invoice_ref || '—'}
                      </span>
                      <span className="text-zinc-400"> · </span>
                      <StatusText status={run.invoice_status} />
                    </td>
                    <td className="px-4 py-2 whitespace-nowrap text-zinc-700 dark:text-zinc-300">
                      {run.trigger_mode === 'auto_schedule' ? 'Auto-Scheduler' : 'Manual Trigger'}
                    </td>
                    <td className="px-4 py-2 text-right font-mono tabular-nums font-medium text-zinc-900 dark:text-zinc-100 whitespace-nowrap">
                      {formatMoneyWithCode(run.amount_ttc, run.currency)}
                    </td>
                    <td className="px-4 py-2 text-zinc-600 dark:text-zinc-400">
                      <span className="inline-flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        <span>{run.message}</span>
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create / Edit Recurring Template & Schedule Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Edit Recurring Template ${editing.ref}` : 'Create Recurring Billing Template'}
        maxWidthClass="max-w-3xl"
      >
        <form onSubmit={handleSaveTemplate} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                Template &amp; Contract Title
              </label>
              <input
                type="text"
                value={fTitle}
                onChange={(e) => setFTitle(e.target.value)}
                required
                placeholder="e.g., Monthly Cloud Telemetry SLA"
                className="w-full h-9 px-3 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                Ledger Type
              </label>
              <select
                value={fType}
                onChange={(e) => {
                  const nextType = e.target.value as 'customer' | 'supplier';
                  setFType(nextType);
                  const match = thirdParties.find((tp) =>
                    nextType === 'customer'
                      ? tp.party_type === 'customer' || tp.party_type === 'customer_supplier'
                      : tp.party_type === 'supplier' || tp.party_type === 'customer_supplier'
                  );
                  if (match) setFPartyId(String(match.id));
                }}
                className="w-full h-9 px-2.5 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs"
              >
                <option value="customer">Customer Invoice (AR)</option>
                <option value="supplier">Supplier Bill (AP)</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                {fType === 'customer' ? 'Customer' : 'Supplier'}
              </label>
              <select
                value={fPartyId}
                onChange={(e) => setFPartyId(e.target.value)}
                required
                className="w-full h-9 px-2.5 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs"
              >
                <option value="">Select party...</option>
                {(eligibleParties.length > 0 ? eligibleParties : thirdParties).map((tp) => (
                  <option key={tp.id} value={tp.id}>
                    {tp.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                Project (Optional)
              </label>
              <select
                value={fProjectId}
                onChange={(e) => setFProjectId(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs"
              >
                <option value="">None</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.ref} — {p.title}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                Billing Currency
              </label>
              <select
                value={fCurrency}
                onChange={(e) => setFCurrency(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs"
              >
                {currencies.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code} — {c.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                Billing Cycle
              </label>
              <select
                value={fFreq}
                onChange={(e) => setFFreq(e.target.value as RecurringBillingFrequency)}
                className="w-full h-9 px-2.5 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs"
              >
                {(Object.keys(CYCLE_LABELS) as RecurringBillingFrequency[]).map((key) => (
                  <option key={key} value={key}>
                    {CYCLE_LABELS[key]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                Start Date
              </label>
              <input
                type="date"
                value={fStartDate}
                onChange={(e) => setFStartDate(e.target.value)}
                required
                className="w-full h-9 px-2.5 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                Next Run Date
              </label>
              <input
                type="date"
                value={fNextRunDate}
                onChange={(e) => setFNextRunDate(e.target.value)}
                required
                className="w-full h-9 px-2.5 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                End Date (Optional)
              </label>
              <input
                type="date"
                value={fEndDate}
                onChange={(e) => setFEndDate(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                Payment Terms (Due Days)
              </label>
              <input
                type="number"
                min="0"
                max="365"
                value={fDueDays}
                onChange={(e) => setFDueDays(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                Max Cycles (Optional)
              </label>
              <input
                type="number"
                min="1"
                placeholder="Unlimited"
                value={fMaxOcc}
                onChange={(e) => setFMaxOcc(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                Schedule Status
              </label>
              <select
                value={fStatus}
                onChange={(e) => setFStatus(e.target.value as 'active' | 'paused' | 'ended')}
                className="w-full h-9 px-2.5 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs"
              >
                <option value="active">Active</option>
                <option value="paused">Paused</option>
                <option value="ended">Ended</option>
              </select>
            </div>
          </div>

          {/* Automation Checkboxes */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50/60 dark:bg-zinc-950/40 p-3">
            <label className="flex items-start gap-2.5 cursor-pointer text-xs">
              <input
                type="checkbox"
                checked={fAutoSchedule}
                onChange={(e) => setFAutoSchedule(e.target.checked)}
                className="mt-0.5 rounded border-zinc-300 dark:border-zinc-700"
              />
              <div>
                <div className="font-medium text-zinc-900 dark:text-zinc-100">
                  Include in Automatic Scheduler Runs
                </div>
                <div className="text-[11px] text-zinc-500">
                  Eligible for batch generation whenever Next Run Date is reached.
                </div>
              </div>
            </label>

            <label className={`flex items-start gap-2.5 text-xs ${canValidate ? 'cursor-pointer' : 'opacity-60'}`}>
              <input
                type="checkbox"
                checked={fAutoValidate}
                disabled={!canValidate}
                onChange={(e) => setFAutoValidate(e.target.checked)}
                className="mt-0.5 rounded border-zinc-300 dark:border-zinc-700"
              />
              <div>
                <div className="font-medium text-zinc-900 dark:text-zinc-100">
                  Auto-Validate Generated Invoices
                </div>
                <div className="text-[11px] text-zinc-500">
                  {canValidate
                    ? 'Automatically finalize into open AR/AP instead of leaving as draft.'
                    : 'Requires billing validation permission.'}
                </div>
              </div>
            </label>
          </div>

          {/* Multi-Line Template Items */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                Invoice Template Line Items
              </span>
              <button
                type="button"
                onClick={() => setFLines((prev) => [...prev, { ...EMPTY_LINE }])}
                className="inline-flex items-center gap-1 text-xs font-medium text-orange-700 dark:text-orange-400 hover:underline"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Line
              </button>
            </div>

            <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 divide-y divide-zinc-100 dark:divide-zinc-800">
              {fLines.map((line, idx) => (
                <div key={idx} className="p-2.5 grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
                  <div className="sm:col-span-3">
                    <label className="block text-[10px] text-zinc-500 mb-0.5">Catalog Item</label>
                    <select
                      value={line.productId ?? ''}
                      onChange={(e) => handleSelectLineProduct(idx, e.target.value)}
                      className="w-full h-8 px-2 rounded-md border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs"
                    >
                      <option value="">Custom line...</option>
                      {products.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.ref} — {p.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block text-[10px] text-zinc-500 mb-0.5">Description</label>
                    <input
                      type="text"
                      required
                      value={line.label}
                      onChange={(e) =>
                        setFLines((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, label: e.target.value } : item))
                        )
                      }
                      className="w-full h-8 px-2 rounded-md border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[10px] text-zinc-500 mb-0.5">Qty</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      required
                      value={line.qty}
                      onChange={(e) =>
                        setFLines((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, qty: Number(e.target.value) || 0 } : item))
                        )
                      }
                      className="w-full h-8 px-2 rounded-md border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs font-mono"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[10px] text-zinc-500 mb-0.5">Unit Price</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      required
                      value={line.unitPrice}
                      onChange={(e) =>
                        setFLines((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, unitPrice: Number(e.target.value) || 0 } : item))
                        )
                      }
                      className="w-full h-8 px-2 rounded-md border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs font-mono"
                    />
                  </div>
                  <div className="sm:col-span-1">
                    <label className="block text-[10px] text-zinc-500 mb-0.5">Tax %</label>
                    <select
                      value={line.taxRate}
                      onChange={(e) =>
                        setFLines((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, taxRate: Number(e.target.value) || 0 } : item))
                        )
                      }
                      className="w-full h-8 px-1.5 rounded-md border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs font-mono"
                    >
                      {taxRates.length > 0 ? (
                        taxRates.map((tr) => (
                          <option key={tr.id} value={tr.rate}>
                            {tr.rate}%
                          </option>
                        ))
                      ) : (
                        <>
                          <option value={0}>0%</option>
                          <option value={10}>10%</option>
                          <option value={20}>20%</option>
                        </>
                      )}
                    </select>
                  </div>
                  <div className="sm:col-span-1 text-right">
                    {fLines.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setFLines((prev) => prev.filter((_, i) => i !== idx))}
                        aria-label={`Remove line ${idx + 1}`}
                        className="h-8 px-2 text-zinc-400 hover:text-red-600 inline-flex items-center justify-center"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-xs">
              <div className="text-zinc-500">
                {fCurrency !== baseCurrencyCode && (
                  <span>
                    Base {baseCurrencyCode} est. (@ {previewFxRate.toFixed(4)}):{' '}
                    <span className="font-mono font-medium text-zinc-800 dark:text-zinc-200">
                      {formatMoneyWithCode(liveLineTotals.totalTtc / (previewFxRate || 1), baseCurrencyCode)}
                    </span>
                  </span>
                )}
              </div>
              <div className="flex items-center gap-4 font-mono tabular-nums">
                <span className="text-zinc-500">
                  Net: {formatMoneyWithCode(liveLineTotals.subtotalHt, fCurrency)}
                </span>
                <span className="text-zinc-500">
                  Tax: {formatMoneyWithCode(liveLineTotals.taxTotal, fCurrency)}
                </span>
                <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                  Total: {formatMoneyWithCode(liveLineTotals.totalTtc, fCurrency)}
                </span>
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1">
              Invoice Notes / Contract Clause
            </label>
            <input
              type="text"
              value={fNotes}
              onChange={(e) => setFNotes(e.target.value)}
              placeholder="Included automatically on every generated invoice..."
              className="w-full h-9 px-3 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="h-9 px-3 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="h-9 px-4 rounded-lg bg-orange-700 hover:bg-orange-800 text-white text-xs font-medium disabled:opacity-50"
            >
              {saving ? 'Saving...' : editing ? 'Save Changes' : 'Create Recurring Template'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

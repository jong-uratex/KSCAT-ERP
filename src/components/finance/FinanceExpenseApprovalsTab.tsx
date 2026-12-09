import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Bell,
  CheckCheck,
  CheckCircle2,
  ClipboardCheck,
  Download,
  Eye,
  FileDown,
  Pencil,
  Plus,
  Search,
  Send,
  Trash2,
  Wallet,
  XCircle,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { formatDateRangeLabel, matchesDateRange } from '../../lib/dateRange';
import { formatCurrency, formatDate, formatDateTime } from '../../lib/format';
import { exportTableToPdf } from '../../lib/pdfExport';
import type {
  CurrencyPeriodRateItem,
  ExpenseApprovalsPayload,
  ExpenseReportItem,
  WorkflowNotificationEvent,
  WorkflowNotificationItem,
} from '../../types/erp';
import { Modal } from '../Modal';
import { DateRangeFilterToolbar } from '../DateRangeFilterToolbar';
import { StatusText } from '../StatusText';
import { downloadCsvBlob, formatMoneyWithCode } from './financeHelpers';

interface FinanceExpenseApprovalsTabProps {
  canWrite: boolean;
  canValidate: boolean;
  canDelete: boolean;
  periodRates?: CurrencyPeriodRateItem[];
  baseCurrencyCode?: string;
  refreshTick?: number;
  onReload: () => Promise<void>;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
  onPromptDelete: (url: string, title: string, itemLabel: string, warning?: string) => void;
}

const EXPENSE_CATEGORIES = [
  'Travel & Lodging',
  'Field Supplies & Calibration',
  'Software & Cloud Tools',
  'Meals & Client Entertainment',
  'Freight & Courier',
  'Training & Certification',
  'Other Operating',
];

const EVENT_LABELS: Record<WorkflowNotificationEvent, { label: string; toneClass: string }> = {
  expense_submitted: {
    label: 'Approval Requested',
    toneClass: 'text-orange-700 dark:text-orange-400',
  },
  expense_approved: {
    label: 'Approved',
    toneClass: 'text-emerald-700 dark:text-emerald-400',
  },
  expense_rejected: {
    label: 'Rejected',
    toneClass: 'text-red-700 dark:text-red-400',
  },
  expense_paid: {
    label: 'Reimbursed',
    toneClass: 'text-emerald-700 dark:text-emerald-400',
  },
};

export function FinanceExpenseApprovalsTab({
  canWrite,
  canValidate,
  canDelete,
  periodRates = [],
  baseCurrencyCode = 'USD',
  refreshTick = 0,
  onReload,
  onNotify,
  onPromptDelete,
}: FinanceExpenseApprovalsTabProps) {
  const [payload, setPayload] = useState<ExpenseApprovalsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('all');
  const [deptFilter, setDeptFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [showNotifications, setShowNotifications] = useState(true);

  // Submit / Edit Expense Modal
  const [formModal, setFormModal] = useState(false);
  const [editingExp, setEditingExp] = useState<ExpenseReportItem | null>(null);
  const [expEmpId, setExpEmpId] = useState('');
  const [expDept, setExpDept] = useState('Operations');
  const [expCat, setExpCat] = useState('Travel & Lodging');
  const [expDate, setExpDate] = useState(new Date().toISOString().slice(0, 10));
  const [expCurrency, setExpCurrency] = useState(baseCurrencyCode);
  const [expFxRate, setExpFxRate] = useState('1');
  const [expAmount, setExpAmount] = useState('250');
  const [expTax, setExpTax] = useState('0');
  const [expMerchant, setExpMerchant] = useState('');
  const [expReceipt, setExpReceipt] = useState('');
  const [expProjectId, setExpProjectId] = useState('');
  const [expDesc, setExpDesc] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Review / Decision Modal
  const [reviewExp, setReviewExp] = useState<ExpenseReportItem | null>(null);
  const [decisionNotes, setDecisionNotes] = useState('');
  const [deciding, setDeciding] = useState(false);

  const loadApprovals = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (statusFilter !== 'all') qs.set('status', statusFilter);
      if (deptFilter !== 'all') qs.set('department', deptFilter);
      if (search.trim()) qs.set('q', search.trim());
      const res = await apiRequest<ExpenseApprovalsPayload>(
        `/api/finance/expense-approvals${qs.toString() ? `?${qs.toString()}` : ''}`
      );
      setPayload(res);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to load expense approval workflow.', 'error');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, deptFilter, search, onNotify]);

  useEffect(() => {
    loadApprovals();
  }, [loadApprovals, refreshTick]);

  const baseCcy = payload?.baseCurrency?.code || baseCurrencyCode;
  const employees = payload?.employees ?? [];
  const currencies = payload?.currencies ?? [];
  const projects = payload?.projects ?? [];
  const departmentHeads = payload?.departmentHeads ?? [];
  const expenses = payload?.expenses ?? [];
  const filteredExpenses = useMemo(
    () => expenses.filter((e) => matchesDateRange(e.expense_date, dateFrom, dateTo)),
    [expenses, dateFrom, dateTo]
  );
  const notifications = payload?.notifications ?? [];
  const summary = payload?.summary;

  const deptHeadMap = useMemo(() => {
    const m = new Map<string, { headName: string; headEmail: string }>();
    for (const d of departmentHeads) {
      m.set(d.department, { headName: d.headName, headEmail: d.headEmail });
    }
    return m;
  }, [departmentHeads]);

  function resolvePeriodFxRate(code: string, dateStr: string): number {
    const clean = code.toUpperCase();
    if (clean === baseCcy.toUpperCase()) return 1;
    const periodMatch = periodRates.find(
      (r) =>
        r.currency_code.toUpperCase() === clean &&
        r.effective_from <= dateStr &&
        r.effective_to >= dateStr
    );
    if (periodMatch && periodMatch.exchange_rate > 0) return periodMatch.exchange_rate;
    const spot = currencies.find((c) => c.code.toUpperCase() === clean);
    return spot && spot.exchange_rate > 0 ? spot.exchange_rate : 1;
  }

  function openCreateExpense() {
    const firstEmp = employees[0];
    const today = new Date().toISOString().slice(0, 10);
    setEditingExp(null);
    setExpEmpId(firstEmp ? String(firstEmp.id) : '');
    setExpDept(firstEmp?.department || 'Operations');
    setExpCat('Travel & Lodging');
    setExpDate(today);
    setExpCurrency(baseCcy);
    setExpFxRate('1');
    setExpAmount('250');
    setExpTax('0');
    setExpMerchant('');
    setExpReceipt('');
    setExpProjectId('');
    setExpDesc('');
    setFormModal(true);
  }

  function openEditExpense(item: ExpenseReportItem) {
    setEditingExp(item);
    setExpEmpId(String(item.employee_id));
    setExpDept(item.department || 'Operations');
    setExpCat(item.category);
    setExpDate(item.expense_date);
    setExpCurrency((item.currency || baseCcy).toUpperCase());
    setExpFxRate(String(item.exchange_rate && item.exchange_rate > 0 ? item.exchange_rate : 1));
    setExpAmount(String(item.amount));
    setExpTax(String(item.tax_amount || 0));
    setExpMerchant(item.merchant || '');
    setExpReceipt(item.receipt_ref || '');
    setExpProjectId(item.project_id ? String(item.project_id) : '');
    setExpDesc(item.description || '');
    setFormModal(true);
  }

  async function saveExpense(action: 'submit' | 'draft', e?: FormEvent) {
    if (e) e.preventDefault();
    setSubmitting(true);
    try {
      const body = {
        employeeId: Number(expEmpId),
        department: expDept,
        category: expCat,
        expenseDate: expDate,
        currency: expCurrency,
        exchangeRate: Number(expFxRate) || 1,
        amount: Number(expAmount),
        taxAmount: Number(expTax) || 0,
        merchant: expMerchant,
        receiptRef: expReceipt,
        projectId: expProjectId ? Number(expProjectId) : null,
        description: expDesc,
        action,
      };
      if (editingExp) {
        await apiRequest(`/api/finance/expense-approvals/${editingExp.id}`, { method: 'PUT', body });
        if (action === 'submit') {
          await apiRequest(`/api/finance/expense-approvals/${editingExp.id}/submit`, { method: 'POST', body: {} });
          onNotify(`Expense ${editingExp.ref} updated and submitted to ${expDept} head.`);
        } else {
          onNotify(`Expense draft ${editingExp.ref} updated.`);
        }
      } else {
        const res = await apiRequest<{ expense: ExpenseReportItem; notification: WorkflowNotificationItem | null }>(
          '/api/finance/expense-approvals',
          { method: 'POST', body }
        );
        if (action === 'submit') {
          const target = res.notification?.recipient_email || 'department head';
          onNotify(`Submitted ${res.expense.ref}; automated notification sent to ${target}.`);
        } else {
          onNotify(`Saved expense draft ${res.expense.ref}.`);
        }
      }
      setFormModal(false);
      setEditingExp(null);
      await loadApprovals();
      await onReload();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to save expense report.', 'error');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSubmitExisting(item: ExpenseReportItem) {
    try {
      const res = await apiRequest<{ expense: ExpenseReportItem; notification: WorkflowNotificationItem | null }>(
        `/api/finance/expense-approvals/${item.id}/submit`,
        { method: 'POST', body: {} }
      );
      onNotify(
        `Submitted ${item.ref} for approval; automated alert sent to ${res.notification?.recipient_email || 'department head'}.`
      );
      await loadApprovals();
      await onReload();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to submit expense report.', 'error');
    }
  }

  async function handleDecision(status: 'approved' | 'rejected' | 'paid') {
    if (!reviewExp) return;
    if (status === 'rejected' && !decisionNotes.trim()) {
      onNotify('Please enter a rejection reason so the employee receives actionable feedback.', 'error');
      return;
    }
    setDeciding(true);
    try {
      const res = await apiRequest<{ expense: ExpenseReportItem; notification: WorkflowNotificationItem | null }>(
        `/api/finance/expense-approvals/${reviewExp.id}/decide`,
        {
          method: 'POST',
          body: { status, decisionNotes: decisionNotes.trim() },
        }
      );
      const actionLabel = status === 'paid' ? 'reimbursed' : status;
      onNotify(
        `Expense ${reviewExp.ref} ${actionLabel}; employee notification sent to ${res.notification?.recipient_email || 'submitter'}.`
      );
      setReviewExp(null);
      setDecisionNotes('');
      await loadApprovals();
      await onReload();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Decision failed.', 'error');
    } finally {
      setDeciding(false);
    }
  }

  async function handleMarkNotificationRead(id: number) {
    try {
      await apiRequest(`/api/finance/expense-approvals/notifications/${id}/read`, { method: 'POST', body: {} });
      await loadApprovals();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to mark notification read.', 'error');
    }
  }

  async function handleMarkAllRead() {
    try {
      await apiRequest('/api/finance/expense-approvals/notifications/read-all', { method: 'POST', body: {} });
      onNotify('All workflow notifications marked as read.');
      await loadApprovals();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to clear notifications.', 'error');
    }
  }

  async function handleExportCsv() {
    try {
      const qs = new URLSearchParams();
      if (statusFilter !== 'all') qs.set('status', statusFilter);
      if (deptFilter !== 'all') qs.set('department', deptFilter);
      if (search.trim()) qs.set('q', search.trim());
      const res = await apiRequest<{ filename: string; csv: string }>(
        `/api/finance/expense-approvals/export${qs.toString() ? `?${qs.toString()}` : ''}`
      );
      downloadCsvBlob(res.filename, res.csv);
      onNotify('Expense approvals CSV exported.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'CSV export failed.', 'error');
    }
  }

  function handleExportPdf() {
    const today = new Date().toISOString().slice(0, 10);
    const totalBase = filteredExpenses.reduce((s, e) => s + (e.base_amount || 0), 0);
    exportTableToPdf({
      title: 'Expense Approval Register',
      subtitle: 'Employee Expense Claims, Department Head Decisions & Reimbursements',
      moduleLabel: 'Finance · Expense Approvals',
      filename: `kscat-expense-approvals-${today}.pdf`,
      orientation: 'landscape',
      metadata: [
        { label: 'Date Range', value: formatDateRangeLabel(dateFrom, dateTo) },
        { label: 'Status Filter', value: statusFilter === 'all' ? 'All Statuses' : statusFilter.toUpperCase() },
        { label: 'Department', value: deptFilter === 'all' ? 'All Departments' : deptFilter },
        { label: 'Base Currency', value: baseCcy.toUpperCase() },
        { label: 'Search Filter', value: search.trim() || 'None' },
      ],
      kpis: [
        { label: 'Pending Review', value: `${summary?.submittedCount ?? 0} claims`, sublabel: formatCurrency(summary?.pendingAmountBase ?? 0), tone: 'accent' },
        { label: 'Approved Unpaid', value: formatCurrency(summary?.approvedUnpaidBase ?? 0), sublabel: `${summary?.approvedUnpaidCount ?? 0} approved`, tone: 'positive' },
        { label: 'Paid / Reimbursed', value: formatCurrency(summary?.paidTotalBase ?? 0), sublabel: `${summary?.paidCount ?? 0} settled` },
        { label: 'Rejected Claims', value: String(summary?.rejectedCount ?? 0), tone: (summary?.rejectedCount ?? 0) > 0 ? 'danger' : 'default' },
      ],
      columns: [
        { header: 'Ref', key: 'ref', width: 22 },
        { header: 'Date', format: (e: ExpenseReportItem) => formatDate(e.expense_date), width: 22 },
        { header: 'Employee', key: 'employee_name' },
        { header: 'Department', key: 'department', width: 24 },
        { header: 'Category / Merchant', format: (e: ExpenseReportItem) => `${e.category}${e.merchant ? ` - ${e.merchant}` : ''}` },
        { header: 'Orig. Amount', align: 'right', format: (e: ExpenseReportItem) => formatMoneyWithCode(e.amount, e.currency) },
        { header: `Base (${baseCcy})`, align: 'right', format: (e: ExpenseReportItem) => formatCurrency(e.base_amount ?? e.amount) },
        { header: 'Status', format: (e: ExpenseReportItem) => e.status.toUpperCase(), width: 22 },
      ],
      rows: filteredExpenses,
      footerRow: [
        'Totals',
        '',
        `${filteredExpenses.length} Claims`,
        '',
        '',
        '',
        formatCurrency(totalBase),
        '',
      ],
    });
    onNotify('Expense Approvals PDF downloaded.');
  }

  function inspectFromNotification(notif: WorkflowNotificationItem) {
    const match = expenses.find((e) => e.id === notif.entity_id || e.ref === notif.entity_ref);
    if (match) {
      setReviewExp(match);
      setDecisionNotes(match.decision_notes || '');
      if (notif.is_read === 0) {
        void handleMarkNotificationRead(notif.id);
      }
    } else {
      setStatusFilter('all');
      setDeptFilter('all');
      setSearch(notif.entity_ref);
    }
  }

  const selectedDeptHead = deptHeadMap.get(expDept);
  const convertedBasePreview = (Number(expAmount) || 0) / (Number(expFxRate) || 1);

  return (
    <div className="space-y-5">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4">
          <div className="text-[11px] font-medium uppercase tracking-wider text-orange-700 dark:text-orange-400">
            Pending Dept Head Review
          </div>
          <div className="mt-1 text-lg font-semibold font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
            {summary?.submittedCount ?? 0} claims
          </div>
          <div className="text-[11px] font-mono tabular-nums text-zinc-500">
            {formatCurrency(summary?.pendingAmountBase ?? 0)} awaiting decision
          </div>
        </div>
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4">
          <div className="text-[11px] font-medium uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
            Approved Awaiting Payout
          </div>
          <div className="mt-1 text-lg font-semibold font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
            {formatCurrency(summary?.approvedUnpaidBase ?? 0)}
          </div>
          <div className="text-[11px] font-mono tabular-nums text-zinc-500">
            {summary?.approvedUnpaidCount ?? 0} approved · {summary?.rejectedCount ?? 0} rejected
          </div>
        </div>
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4">
          <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
            Reimbursed / Paid Total
          </div>
          <div className="mt-1 text-lg font-semibold font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
            {formatCurrency(summary?.paidTotalBase ?? 0)}
          </div>
          <div className="text-[11px] font-mono tabular-nums text-zinc-500">
            {summary?.paidCount ?? 0} settled claims ({baseCcy})
          </div>
        </div>
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4">
          <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
            Unread Workflow Alerts
          </div>
          <div className="mt-1 text-lg font-semibold font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
            {summary?.unreadNotificationsCount ?? 0}
          </div>
          <div className="text-[11px] text-zinc-500">
            Automated submission &amp; decision triggers
          </div>
        </div>
      </div>

      {/* Filter & Actions Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[260px]">
          <div className="relative flex-1 min-w-[200px] max-w-xs">
            <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search ref, employee, merchant, receipt..."
              className="w-full h-9 pl-8 pr-3 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-orange-500/30"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter by approval status"
            className="h-9 px-2.5 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs text-zinc-800 dark:text-zinc-200"
          >
            <option value="all">All Statuses</option>
            <option value="submitted">Submitted (Needs Review)</option>
            <option value="draft">Draft</option>
            <option value="approved">Approved</option>
            <option value="rejected">Rejected</option>
            <option value="paid">Paid / Reimbursed</option>
          </select>
          <select
            value={deptFilter}
            onChange={(e) => setDeptFilter(e.target.value)}
            aria-label="Filter by department"
            className="h-9 px-2.5 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs text-zinc-800 dark:text-zinc-200"
          >
            <option value="all">All Departments</option>
            {departmentHeads.map((d) => (
              <option key={d.department} value={d.department}>
                {d.department}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowNotifications((v) => !v)}
            className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
              showNotifications
                ? 'border-orange-500 bg-orange-50 dark:bg-orange-950/30 text-orange-700 dark:text-orange-400'
                : 'border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800'
            }`}
          >
            <Bell className="w-3.5 h-3.5 shrink-0" />
            <span>Notifications ({summary?.unreadNotificationsCount ?? 0} unread)</span>
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5 shrink-0" />
            <span>Export CSV</span>
          </button>
          <button
            type="button"
            onClick={handleExportPdf}
            disabled={filteredExpenses.length === 0}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <FileDown className="w-3.5 h-3.5 shrink-0" />
            <span>Export PDF</span>
          </button>
          {canWrite && (
            <button
              type="button"
              onClick={openCreateExpense}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-orange-700 hover:bg-orange-800 text-white text-xs font-medium whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5 shrink-0" />
              <span>Submit Expense Report</span>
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
        scopeLabel="Expense Date"
        filteredCount={filteredExpenses.length}
        totalCount={expenses.length}
      />

      {/* Automated Notification Triggers Feed */}
      {showNotifications && (
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden">
          <div className="px-5 py-3.5 border-b border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Automated Approval Notifications
              </h3>
              <p className="text-xs text-zinc-500">
                Triggered automatically on report submission to department heads and upon approval, rejection, or payout back to submitters.
              </p>
            </div>
            {(summary?.unreadNotificationsCount ?? 0) > 0 && (
              <button
                type="button"
                onClick={handleMarkAllRead}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 whitespace-nowrap shrink-0"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                <span>Mark All Read</span>
              </button>
            )}
          </div>
          <div className="divide-y divide-zinc-100 dark:divide-zinc-800 max-h-64 overflow-y-auto">
            {notifications.slice(0, 12).map((n) => {
              const eventMeta = EVENT_LABELS[n.event_type] ?? {
                label: n.event_type,
                toneClass: 'text-zinc-600 dark:text-zinc-300',
              };
              const isUnread = Number(n.is_read) === 0;
              return (
                <div
                  key={n.id}
                  className={`px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs ${
                    isUnread ? 'bg-orange-50/40 dark:bg-orange-950/10' : ''
                  }`}
                >
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`font-semibold ${eventMeta.toneClass}`}>{eventMeta.label}</span>
                      <span className="font-mono text-zinc-400">·</span>
                      <span className="font-medium text-zinc-900 dark:text-zinc-100">{n.title}</span>
                      {isUnread && (
                        <span className="font-mono text-[10px] uppercase tracking-wider text-orange-700 dark:text-orange-400 font-semibold">
                          Unread
                        </span>
                      )}
                    </div>
                    <p className="text-zinc-600 dark:text-zinc-400">{n.message}</p>
                    <div className="text-[11px] font-mono text-zinc-400">
                      To: {n.recipient_email} ({n.recipient_role === 'department_head' ? 'Dept Head' : 'Employee'}) ·{' '}
                      {formatDateTime(n.created_at)}
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => inspectFromNotification(n)}
                      className="inline-flex items-center gap-1 font-medium text-orange-700 dark:text-orange-400 hover:underline"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>Inspect {n.entity_ref}</span>
                    </button>
                    {isUnread && (
                      <button
                        type="button"
                        onClick={() => handleMarkNotificationRead(n.id)}
                        className="text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 font-medium"
                      >
                        Dismiss
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
            {notifications.length === 0 && (
              <div className="py-6 text-center text-xs text-zinc-500">
                No workflow notifications recorded yet. Submit or review an expense claim to trigger automated alerts.
              </div>
            )}
          </div>
        </div>
      )}

      {/* Expense Approval Queue Table */}
      <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Expense Approval Queue &amp; Audit Trail
            </h3>
            <p className="text-xs text-zinc-500">
              Multi-currency expenses automatically convert to {baseCcy} and feed approved fiscal budgets.
            </p>
          </div>
          <div className="text-xs font-mono text-zinc-500">{filteredExpenses.length} matching records</div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-950/50 text-zinc-500">
                <th className="py-3 px-4 font-medium">Ref · Date</th>
                <th className="py-3 px-4 font-medium">Employee · Department</th>
                <th className="py-3 px-4 font-medium">Category · Merchant</th>
                <th className="py-3 px-4 font-medium text-right">Amount</th>
                <th className="py-3 px-4 font-medium">Dept Head / Reviewer</th>
                <th className="py-3 px-4 font-medium">Status</th>
                <th className="py-3 px-4 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {loading && !payload ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-zinc-500">
                    Loading expense approval workflow...
                  </td>
                </tr>
              ) : (
                filteredExpenses.map((exp) => {
                  const ccy = (exp.currency || baseCcy).toUpperCase();
                  const baseAmt = exp.base_amount && exp.base_amount > 0 ? exp.base_amount : exp.amount;
                  const canEditOrSubmit = canWrite && (exp.status === 'draft' || exp.status === 'rejected');
                  const canReview = canValidate && (exp.status === 'submitted' || exp.status === 'approved');
                  return (
                    <tr key={exp.id} className="hover:bg-zinc-50/70 dark:hover:bg-zinc-800/30">
                      <td className="py-3 px-4 font-mono">
                        <div className="font-medium text-orange-700 dark:text-orange-400">{exp.ref}</div>
                        <div className="text-[11px] text-zinc-500">{formatDate(exp.expense_date)}</div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-zinc-900 dark:text-zinc-100">{exp.employee_name}</div>
                        <div className="text-[11px] text-zinc-500">{exp.department}</div>
                      </td>
                      <td className="py-3 px-4 max-w-xs">
                        <div className="font-medium text-zinc-800 dark:text-zinc-200">{exp.category}</div>
                        <div className="text-[11px] text-zinc-500 truncate">
                          {exp.merchant || exp.description}
                          {exp.receipt_ref ? ` · Receipt ${exp.receipt_ref}` : ''}
                          {exp.project_ref ? ` · ${exp.project_ref}` : ''}
                        </div>
                        {exp.decision_notes && (
                          <div className="text-[11px] text-zinc-500 italic truncate">
                            Note: {exp.decision_notes}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-right">
                        <div className="font-semibold text-zinc-900 dark:text-zinc-100">
                          {formatMoneyWithCode(exp.amount, ccy)}
                        </div>
                        {ccy !== baseCcy.toUpperCase() && (
                          <div className="text-[11px] text-zinc-500">
                            ≈ {formatCurrency(baseAmt)} @ {(exp.exchange_rate || 1).toFixed(4)}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <div className="text-zinc-700 dark:text-zinc-300 font-mono text-[11px]">
                          {exp.reviewed_by || exp.approved_by || exp.department_head_email || '—'}
                        </div>
                        <div className="text-[11px] text-zinc-400">
                          {exp.reviewed_at
                            ? `Reviewed ${formatDate(exp.reviewed_at)}`
                            : exp.submitted_at
                              ? `Submitted ${formatDate(exp.submitted_at)}`
                              : 'Pending submission'}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <StatusText status={exp.status} />
                      </td>
                      <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                        {canReview && (
                          <button
                            type="button"
                            onClick={() => {
                              setReviewExp(exp);
                              setDecisionNotes(exp.decision_notes || '');
                            }}
                            className="inline-flex items-center gap-1 font-medium text-orange-700 dark:text-orange-400 hover:underline align-middle"
                          >
                            <ClipboardCheck className="w-3.5 h-3.5" />
                            <span>{exp.status === 'approved' ? 'Payout' : 'Review'}</span>
                          </button>
                        )}
                        {!canReview && (
                          <button
                            type="button"
                            onClick={() => {
                              setReviewExp(exp);
                              setDecisionNotes(exp.decision_notes || '');
                            }}
                            title="Inspect expense details"
                            aria-label={`Inspect ${exp.ref}`}
                            className="text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 inline-flex items-center align-middle"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {canEditOrSubmit && (
                          <button
                            type="button"
                            onClick={() => handleSubmitExisting(exp)}
                            className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-400 hover:underline align-middle"
                          >
                            <Send className="w-3.5 h-3.5" />
                            <span>Submit</span>
                          </button>
                        )}
                        {canEditOrSubmit && (
                          <button
                            type="button"
                            onClick={() => openEditExpense(exp)}
                            title="Edit expense report"
                            aria-label={`Edit ${exp.ref}`}
                            className="text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 inline-flex items-center align-middle"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {canDelete && exp.status !== 'paid' && (
                          <button
                            type="button"
                            onClick={() =>
                              onPromptDelete(
                                `/api/finance/expense-approvals/${exp.id}`,
                                'Delete Expense Report',
                                `${exp.ref} — ${exp.employee_name}`,
                                'Deleting this expense report also removes its linked workflow notifications.'
                              )
                            }
                            title="Delete expense report"
                            aria-label={`Delete ${exp.ref}`}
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
              {!loading && expenses.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-zinc-500">
                    No expense reports match the current filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Submit / Edit Expense Report Modal */}
      <Modal
        open={formModal}
        onClose={() => setFormModal(false)}
        title={editingExp ? `Edit Expense ${editingExp.ref}` : 'Submit Employee Expense Report'}
        subtitle="Submitting automatically alerts the assigned department head for approval."
        maxWidthClass="max-w-xl"
      >
        <form onSubmit={(e) => void saveExpense('submit', e)} className="space-y-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1">Employee</label>
              <select
                value={expEmpId}
                onChange={(e) => {
                  const id = e.target.value;
                  setExpEmpId(id);
                  const found = employees.find((emp) => String(emp.id) === id);
                  if (found?.department) setExpDept(found.department);
                }}
                required
                className="w-full h-9 px-2.5 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs"
              >
                {employees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.full_name} ({emp.department})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1">Department</label>
              <select
                value={expDept}
                onChange={(e) => setExpDept(e.target.value)}
                required
                className="w-full h-9 px-2.5 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs"
              >
                {departmentHeads.map((d) => (
                  <option key={d.department} value={d.department}>
                    {d.department}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {selectedDeptHead && (
            <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950/60 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-zinc-600 dark:text-zinc-400">Assigned Department Head Approver</span>
              <span className="font-mono text-zinc-900 dark:text-zinc-100">
                {selectedDeptHead.headName} ({selectedDeptHead.headEmail})
              </span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1">Category</label>
              <select
                value={expCat}
                onChange={(e) => setExpCat(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs"
              >
                {EXPENSE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1">Expense Date</label>
              <input
                type="date"
                value={expDate}
                onChange={(e) => {
                  const nextDate = e.target.value;
                  setExpDate(nextDate);
                  if (expCurrency.toUpperCase() !== baseCcy.toUpperCase()) {
                    setExpFxRate(String(resolvePeriodFxRate(expCurrency, nextDate)));
                  }
                }}
                required
                className="w-full h-9 px-2.5 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1">Currency</label>
              <select
                value={expCurrency}
                onChange={(e) => {
                  const nextCcy = e.target.value;
                  setExpCurrency(nextCcy);
                  setExpFxRate(String(resolvePeriodFxRate(nextCcy, expDate)));
                }}
                className="w-full h-9 px-2.5 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs"
              >
                {currencies.length > 0 ? (
                  currencies.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.code} ({c.symbol})
                    </option>
                  ))
                ) : (
                  <option value={baseCcy}>{baseCcy}</option>
                )}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                FX Rate (/{baseCcy})
              </label>
              <input
                type="number"
                step="0.0001"
                min="0.0001"
                value={expFxRate}
                disabled={expCurrency.toUpperCase() === baseCcy.toUpperCase()}
                onChange={(e) => setExpFxRate(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs font-mono disabled:opacity-60"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                Amount ({expCurrency})
              </label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                value={expAmount}
                onChange={(e) => setExpAmount(e.target.value)}
                required
                className="w-full h-9 px-2.5 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1">Tax Included</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={expTax}
                onChange={(e) => setExpTax(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs font-mono"
              />
            </div>
          </div>

          {expCurrency.toUpperCase() !== baseCcy.toUpperCase() && (
            <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950/60 px-3 py-2 flex items-center justify-between text-xs">
              <span className="text-zinc-600 dark:text-zinc-400">Converted Base Reporting Amount ({baseCcy})</span>
              <span className="font-mono tabular-nums font-semibold text-zinc-900 dark:text-zinc-100">
                {formatCurrency(convertedBasePreview)}
              </span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1">Merchant / Vendor</label>
              <input
                type="text"
                value={expMerchant}
                onChange={(e) => setExpMerchant(e.target.value)}
                placeholder="Airline, Hotel, Supplier..."
                className="w-full h-9 px-3 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1">Receipt Ref</label>
              <input
                type="text"
                value={expReceipt}
                onChange={(e) => setExpReceipt(e.target.value)}
                placeholder="RCPT-..."
                className="w-full h-9 px-3 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1">Project (Optional)</label>
              <select
                value={expProjectId}
                onChange={(e) => setExpProjectId(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs"
              >
                <option value="">General Operating</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.ref} — {p.title}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1">Business Justification / Description</label>
            <textarea
              rows={2}
              value={expDesc}
              onChange={(e) => setExpDesc(e.target.value)}
              required
              placeholder="Describe the business purpose and items purchased..."
              className="w-full p-2.5 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs"
            />
          </div>

          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setFormModal(false)}
              className="h-9 px-3 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs font-medium"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => void saveExpense('draft')}
              className="h-9 px-3.5 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-medium text-zinc-800 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 disabled:opacity-50"
            >
              Save Draft
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-orange-700 hover:bg-orange-800 text-white text-xs font-medium disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{submitting ? 'Submitting...' : 'Submit for Approval'}</span>
            </button>
          </div>
        </form>
      </Modal>

      {/* Department Head Review & Decision Modal */}
      <Modal
        open={Boolean(reviewExp)}
        onClose={() => setReviewExp(null)}
        title={reviewExp ? `Expense Review — ${reviewExp.ref}` : 'Expense Review'}
        subtitle={
          reviewExp
            ? `${reviewExp.employee_name} · ${reviewExp.department} · Submitted ${formatDate(reviewExp.submitted_at || reviewExp.expense_date)}`
            : undefined
        }
        maxWidthClass="max-w-lg"
      >
        {reviewExp && (
          <div className="space-y-4">
            <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-950/60 p-4 space-y-2.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-zinc-500">Status</span>
                <StatusText status={reviewExp.status} />
              </div>
              <div className="flex items-center justify-between">
                <span className="text-zinc-500">Claim Amount</span>
                <span className="font-mono tabular-nums font-semibold text-zinc-900 dark:text-zinc-100">
                  {formatMoneyWithCode(reviewExp.amount, reviewExp.currency || baseCcy)}
                  {(reviewExp.currency || baseCcy).toUpperCase() !== baseCcy.toUpperCase() && (
                    <span className="text-zinc-500 font-normal">
                      {' '}
                      (Base {formatCurrency(reviewExp.base_amount || reviewExp.amount)})
                    </span>
                  )}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-zinc-500">Category · Merchant</span>
                <span className="text-zinc-900 dark:text-zinc-100">
                  {reviewExp.category}
                  {reviewExp.merchant ? ` · ${reviewExp.merchant}` : ''}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-zinc-500">Receipt · Project</span>
                <span className="font-mono text-zinc-700 dark:text-zinc-300">
                  {reviewExp.receipt_ref || 'None'}
                  {reviewExp.project_ref ? ` · ${reviewExp.project_ref}` : ''}
                </span>
              </div>
              <div className="pt-2 border-t border-zinc-200 dark:border-zinc-800">
                <div className="text-zinc-500 mb-1">Business Justification</div>
                <p className="text-zinc-800 dark:text-zinc-200">{reviewExp.description || '—'}</p>
              </div>
            </div>

            {canValidate && reviewExp.status !== 'paid' && (
              <div className="space-y-2">
                <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400">
                  Department Head Decision Notes (Required when rejecting)
                </label>
                <textarea
                  rows={2}
                  value={decisionNotes}
                  onChange={(e) => setDecisionNotes(e.target.value)}
                  placeholder="Approval notes, policy exception memo, or rejection reason..."
                  className="w-full p-2.5 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs"
                />
                <div className="text-[11px] text-zinc-500">
                  Automated decision notification will be dispatched to{' '}
                  <span className="font-mono text-zinc-700 dark:text-zinc-300">
                    {reviewExp.submitted_by_email || reviewExp.employee_email || 'employee'}
                  </span>
                  .
                </div>
              </div>
            )}

            {(!canValidate || reviewExp.status === 'paid') && reviewExp.decision_notes && (
              <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 p-3 text-xs">
                <div className="text-zinc-500 mb-1">Reviewer Decision Notes</div>
                <div className="text-zinc-800 dark:text-zinc-200">{reviewExp.decision_notes}</div>
              </div>
            )}

            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setReviewExp(null)}
                className="h-9 px-3 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs font-medium"
              >
                Close
              </button>
              {canValidate && reviewExp.status === 'submitted' && (
                <>
                  <button
                    type="button"
                    disabled={deciding}
                    onClick={() => void handleDecision('rejected')}
                    className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-400 text-xs font-medium disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    <span>Reject</span>
                  </button>
                  <button
                    type="button"
                    disabled={deciding}
                    onClick={() => void handleDecision('approved')}
                    className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-medium disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Approve</span>
                  </button>
                </>
              )}
              {canValidate && (reviewExp.status === 'approved' || reviewExp.status === 'submitted') && (
                <button
                  type="button"
                  disabled={deciding}
                  onClick={() => void handleDecision('paid')}
                  className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-orange-700 hover:bg-orange-800 text-white text-xs font-medium disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <Wallet className="w-3.5 h-3.5" />
                  <span>Mark Reimbursed / Paid</span>
                </button>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

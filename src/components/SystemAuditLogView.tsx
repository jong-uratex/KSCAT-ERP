import { useCallback, useEffect, useState } from 'react';
import { ArrowDownUp, Download, FileDown, RefreshCw, RotateCcw, Search } from 'lucide-react';
import { apiRequest, can } from '../lib/api';
import { formatDateTime } from '../lib/format';
import { exportTableToPdf } from '../lib/pdfExport';
import type { AuditChangeDiff, AuditLogEntry, PermissionMap } from '../types/erp';
import { Modal } from './Modal';
import { StatusText } from './StatusText';

interface AuditSummary {
  total: number;
  admin_count: number;
  security_count: number;
  system_config_count: number;
  auth_count: number;
  config_count: number;
  permission_count: number;
  deletion_count: number;
  alert_count: number;
}

interface SystemAuditLogViewProps {
  permissions: PermissionMap;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

type AuditCategory = 'all' | 'admin' | 'security' | 'system' | 'authentication' | 'deletions';
type AuditSeverity = 'all' | 'info' | 'warning' | 'critical';

const ADMIN_ACTIONS = new Set([
  'CREATE_USER',
  'UPDATE_USER',
  'DELETE_USER',
  'ADMIN_UNLOCK_USER',
  'ADMIN_RESET_MFA',
  'ADMIN_DEACTIVATE_USER',
  'ADMIN_REACTIVATE_USER',
  'CREATE_ROLE',
  'UPDATE_ROLE_PERMISSIONS',
  'DELETE_ROLE',
  'WORKSPACE_BOOTSTRAP',
  'PERMISSION_DENIED',
  'EXPORT_AUDIT_LOGS',
]);

const SECURITY_ACTIONS = new Set([
  'UPDATE_SECURITY_POLICY',
  'UPDATE_ROLE_PERMISSIONS',
  'CREATE_ROLE',
  'DELETE_ROLE',
  'ADMIN_RESET_MFA',
  'ADMIN_UNLOCK_USER',
  'ADMIN_DEACTIVATE_USER',
  'MFA_ENROLLED',
  'MFA_DISABLED',
  'MFA_RECOVERY_USED',
  'MFA_RECOVERY_REGENERATED',
  'ACCOUNT_LOCKED',
  'LOGIN_FAILED',
  'MFA_FAILED',
  'MFA_RECOVERY_FAILED',
  'SESSION_REVOKED',
  'PERMISSION_DENIED',
]);

const SYSTEM_CONFIG_ACTIONS = new Set([
  'UPDATE_SYSTEM_SETTINGS',
  'ENABLE_MODULE',
  'DISABLE_MODULE',
  'UPDATE_INTEGRATION',
  'CREATE_CURRENCY',
  'UPDATE_CURRENCY',
  'DELETE_CURRENCY',
  'CREATE_TAX_RATE',
  'UPDATE_TAX_RATE',
  'DELETE_TAX_RATE',
  'CREATE_FISCAL_PERIOD',
  'TOGGLE_FISCAL_PERIOD',
  'DELETE_FISCAL_PERIOD',
  'UPSERT_PERIOD_EXCHANGE_RATE',
  'DELETE_PERIOD_EXCHANGE_RATE',
]);

const AUTH_ACTIONS = new Set([
  'LOGIN_SUCCESS',
  'LOGIN_FAILED',
  'LOGIN_MFA_SUCCESS',
  'MFA_FAILED',
  'MFA_RECOVERY_USED',
  'MFA_RECOVERY_FAILED',
  'MFA_ENROLLED',
  'MFA_DISABLED',
  'MFA_RECOVERY_REGENERATED',
  'ACCOUNT_LOCKED',
  'LOGOUT',
  'SESSION_REVOKED',
  'CHANGE_PASSWORD',
]);

function classifyEvent(log: AuditLogEntry): string {
  if (log.action === 'UPDATE_SECURITY_POLICY' || SECURITY_ACTIONS.has(log.action)) {
    if (log.action === 'LOGIN_FAILED' || log.action === 'MFA_FAILED' || log.action === 'ACCOUNT_LOCKED') {
      return 'Security Alert';
    }
    return 'Security Config';
  }
  if (log.action === 'UPDATE_INTEGRATION' && (log.entity_ref === 'ldap' || log.entity_ref === 'payment_gateways')) {
    return 'Security Config';
  }
  if (SYSTEM_CONFIG_ACTIONS.has(log.action)) return 'System Config';
  if (ADMIN_ACTIONS.has(log.action)) return 'Admin Action';
  if (log.action.startsWith('DELETE_')) return 'Deletion';
  if (AUTH_ACTIONS.has(log.action)) return 'Authentication';
  return 'Operational';
}

function parseChangeDiffs(raw?: string): AuditChangeDiff[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function formatDiffValue(val: unknown): string {
  if (val === null || val === undefined || val === '') return '—';
  if (typeof val === 'boolean') return val ? 'Enabled' : 'Disabled';
  if (typeof val === 'object') return JSON.stringify(val);
  return String(val);
}

export function SystemAuditLogView({ permissions, onNotify }: SystemAuditLogViewProps) {
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [modules, setModules] = useState<string[]>([]);
  const [actors, setActors] = useState<string[]>([]);
  const [totalFiltered, setTotalFiltered] = useState(0);
  const [summary, setSummary] = useState<AuditSummary>({
    total: 0,
    admin_count: 0,
    security_count: 0,
    system_config_count: 0,
    auth_count: 0,
    config_count: 0,
    permission_count: 0,
    deletion_count: 0,
    alert_count: 0,
  });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [exporting, setExporting] = useState(false);

  const [category, setCategory] = useState<AuditCategory>('all');
  const [moduleFilter, setModuleFilter] = useState<string>('all');
  const [actorFilter, setActorFilter] = useState<string>('all');
  const [severity, setSeverity] = useState<AuditSeverity>('all');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [sortOrder, setSortOrder] = useState<'desc' | 'asc'>('desc');
  const [limit, setLimit] = useState<number>(250);
  const [search, setSearch] = useState('');
  const [selectedEvent, setSelectedEvent] = useState<AuditLogEntry | null>(null);

  const canExport = can(permissions, 'audit', 'export');
  const hasActiveFilters =
    category !== 'all' ||
    moduleFilter !== 'all' ||
    actorFilter !== 'all' ||
    severity !== 'all' ||
    Boolean(dateFrom) ||
    Boolean(dateTo) ||
    Boolean(search.trim());

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const qs = new URLSearchParams({
        category,
        module: moduleFilter,
        actor: actorFilter,
        severity,
        dateFrom,
        dateTo,
        sort: sortOrder,
        search: search.trim(),
        limit: String(limit),
      });
      const res = await apiRequest<{
        logs: AuditLogEntry[];
        totalFiltered?: number;
        modules?: string[];
        actors?: string[];
        summary: AuditSummary;
      }>(`/api/admin/audit-logs?${qs.toString()}`);
      setLogs(res.logs);
      setTotalFiltered(res.totalFiltered ?? res.logs.length);
      if (Array.isArray(res.modules)) setModules(res.modules);
      if (Array.isArray(res.actors)) setActors(res.actors);
      if (res.summary) setSummary(res.summary);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to load audit logs.';
      setLoadError(msg);
      onNotify(msg, 'error');
    } finally {
      setLoading(false);
    }
  }, [category, moduleFilter, actorFilter, severity, dateFrom, dateTo, sortOrder, search, limit, onNotify]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      loadLogs();
    }, 150);
    return () => window.clearTimeout(timer);
  }, [loadLogs]);

  async function handleExportCsv() {
    setExporting(true);
    try {
      const qs = new URLSearchParams({
        category,
        module: moduleFilter,
        actor: actorFilter,
        severity,
        dateFrom,
        dateTo,
        sort: sortOrder,
        search: search.trim(),
      });
      const res = await apiRequest<{ csv: string; count: number }>(
        `/api/admin/audit-logs/export?${qs.toString()}`
      );
      const blob = new Blob([res.csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `kscat-audit-logs-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      onNotify(`Exported ${res.count} audit record(s) to CSV.`);
      await loadLogs();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Audit log export failed.', 'error');
    } finally {
      setExporting(false);
    }
  }

  function handleExportPdf() {
    const today = new Date().toISOString().slice(0, 10);
    exportTableToPdf({
      title: 'System Audit & Security Trail',
      subtitle: 'Administrative Actions, Security Policies & Configuration History',
      moduleLabel: 'Administration & Security',
      filename: `kscat-audit-logs-${today}.pdf`,
      orientation: 'landscape',
      metadata: [
        { label: 'Category', value: category === 'all' ? 'All Events' : category.toUpperCase() },
        { label: 'Module', value: moduleFilter === 'all' ? 'All Modules' : moduleFilter },
        { label: 'Actor Filter', value: actorFilter === 'all' ? 'All Actors' : actorFilter },
        { label: 'Date / Severity', value: `${dateFrom || 'Any'} to ${dateTo || 'Now'} (${severity})` },
      ],
      kpis: [
        { label: 'Total Recorded Events', value: String(summary.total) },
        { label: 'Critical Admin Actions', value: String(summary.admin_count) },
        { label: 'Security Config Changes', value: String(summary.security_count), tone: 'accent' },
        { label: 'System Updates & Alerts', value: `${summary.system_config_count} / ${summary.alert_count}`, tone: summary.alert_count > 0 ? 'warning' : 'default' },
      ],
      columns: [
        { header: 'Timestamp', format: (l: AuditLogEntry) => formatDateTime(l.created_at), width: 32 },
        { header: 'Actor', format: (l: AuditLogEntry) => l.user_email || 'system', width: 38 },
        { header: 'Classification', format: (l: AuditLogEntry) => classifyEvent(l), width: 26 },
        { header: 'Action', key: 'action', width: 34 },
        { header: 'Target', format: (l: AuditLogEntry) => `${l.module}${l.entity_ref ? ` / ${l.entity_ref}` : ''}`, width: 30 },
        { header: 'Severity', format: (l: AuditLogEntry) => (l.severity || 'info').toUpperCase(), width: 18 },
        {
          header: 'Details & Field Changes',
          format: (l: AuditLogEntry) => {
            const diffs = parseChangeDiffs(l.changes_json);
            if (diffs.length === 0) return l.details || '-';
            const diffSummary = diffs
              .slice(0, 3)
              .map((d) => `${d.field}: ${formatDiffValue(d.before)} -> ${formatDiffValue(d.after)}`)
              .join('; ');
            return `${l.details ? `${l.details} | ` : ''}${diffSummary}`;
          },
        },
      ],
      rows: logs,
      notes: `Showing ${logs.length} of ${totalFiltered} matching audit event(s).`,
    });
    onNotify(`Exported ${logs.length} audit event(s) to PDF.`);
  }

  function resetFilters() {
    setCategory('all');
    setModuleFilter('all');
    setActorFilter('all');
    setSeverity('all');
    setDateFrom('');
    setDateTo('');
    setSearch('');
  }

  const selectedDiffs = selectedEvent ? parseChangeDiffs(selectedEvent.changes_json) : [];

  return (
    <div className="space-y-5">
      {/* 4-Column Audit Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900">
          <div className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
            Total Audit Events
          </div>
          <div className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
            {summary.total}
          </div>
          <div className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
            Recorded activity across ERP modules
          </div>
        </div>

        <div className="p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900">
          <div className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
            Critical Admin Actions
          </div>
          <div className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
            {summary.admin_count}
          </div>
          <div className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
            User accounts, RBAC roles, unlocks
          </div>
        </div>

        <div className="p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900">
          <div className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
            Security Config Changes
          </div>
          <div className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
            {summary.security_count}
          </div>
          <div className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
            Lockout policy, MFA, RBAC &amp; LDAP
          </div>
        </div>

        <div className="p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900">
          <div className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
            System Updates · Alerts
          </div>
          <div className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
            {summary.system_config_count} · {summary.alert_count}
          </div>
          <div className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
            System defaults · Warning &amp; critical events
          </div>
        </div>
      </div>

      {/* Category & Filter Toolbar */}
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex flex-wrap items-center p-1 rounded-lg bg-zinc-100 dark:bg-zinc-800/80">
            {(
              [
                { key: 'all', label: 'All Events' },
                { key: 'admin', label: 'Critical Admin' },
                { key: 'security', label: 'Security Config' },
                { key: 'system', label: 'System Config' },
                { key: 'authentication', label: 'Authentication' },
                { key: 'deletions', label: 'Deletions' },
              ] as const
            ).map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => setCategory(item.key)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  category === item.key
                    ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 shadow-xs'
                    : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="text-xs font-mono tabular-nums text-zinc-500 dark:text-zinc-400 whitespace-nowrap">
            Showing {logs.length} of {totalFiltered} matching events
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[220px] sm:max-w-xs">
            <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-2.5 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search actor, action, target, field, IP..."
              aria-label="Search audit logs"
              className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-orange-600"
            />
          </div>

          <select
            value={actorFilter}
            onChange={(e) => setActorFilter(e.target.value)}
            aria-label="Filter by administrator or actor"
            className="px-2.5 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-800 dark:text-zinc-200 max-w-[180px]"
          >
            <option value="all">All Actors</option>
            {actors.map((actorEmail) => (
              <option key={actorEmail} value={actorEmail.toLowerCase()}>
                {actorEmail}
              </option>
            ))}
          </select>

          <select
            value={moduleFilter}
            onChange={(e) => setModuleFilter(e.target.value)}
            aria-label="Filter by module"
            className="px-2.5 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-800 dark:text-zinc-200"
          >
            <option value="all">All Modules</option>
            {modules.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>

          <select
            value={severity}
            onChange={(e) => setSeverity(e.target.value as AuditSeverity)}
            aria-label="Filter by severity"
            className="px-2.5 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-800 dark:text-zinc-200"
          >
            <option value="all">All Severities</option>
            <option value="info">Info</option>
            <option value="warning">Warning</option>
            <option value="critical">Critical</option>
          </select>

          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            aria-label="From date"
            title="Start date (UTC)"
            className="px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-800 dark:text-zinc-200"
          />

          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            aria-label="To date"
            title="End date (UTC)"
            className="px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-800 dark:text-zinc-200"
          />

          <select
            value={limit}
            onChange={(e) => setLimit(Number(e.target.value))}
            aria-label="Result limit"
            className="px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-800 dark:text-zinc-200"
          >
            <option value={50}>50 rows</option>
            <option value={100}>100 rows</option>
            <option value={250}>250 rows</option>
            <option value={500}>500 rows</option>
          </select>

          <button
            type="button"
            onClick={() => setSortOrder((s) => (s === 'desc' ? 'asc' : 'desc'))}
            className="px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <ArrowDownUp className="w-3.5 h-3.5 shrink-0" />
            <span>{sortOrder === 'desc' ? 'Newest First' : 'Oldest First'}</span>
          </button>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5 shrink-0" />
              <span>Clear Filters</span>
            </button>
          )}

          <button
            type="button"
            onClick={loadLogs}
            disabled={loading}
            className="px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-60"
            aria-label="Refresh audit logs"
          >
            <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>

          {canExport && (
            <>
              <button
                type="button"
                disabled={exporting || logs.length === 0}
                onClick={handleExportCsv}
                className="px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5 shrink-0" />
                <span>{exporting ? 'Exporting...' : 'Export CSV'}</span>
              </button>
              <button
                type="button"
                disabled={logs.length === 0}
                onClick={handleExportPdf}
                className="px-3.5 py-1.5 rounded-lg bg-orange-700 hover:bg-orange-800 disabled:opacity-50 text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <FileDown className="w-3.5 h-3.5 shrink-0" />
                <span>Export PDF</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Chronological Audit Table */}
      <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden">
        {loadError && !loading ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-red-700 dark:text-red-400">{loadError}</p>
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
              Could not retrieve audit records from the server.
            </p>
            <button
              type="button"
              onClick={loadLogs}
              className="mt-4 px-4 py-2 rounded-lg bg-orange-700 hover:bg-orange-800 text-white text-xs font-medium whitespace-nowrap shrink-0"
            >
              Retry
            </button>
          </div>
        ) : loading ? (
          <div className="divide-y divide-zinc-100 dark:divide-zinc-800">
            {[1, 2, 3, 4, 5, 6].map((i) => (
              <div key={i} className="h-11 px-4 flex items-center gap-4 animate-pulse">
                <div className="h-3 w-32 bg-zinc-200 dark:bg-zinc-800 rounded" />
                <div className="h-3 w-28 bg-zinc-200 dark:bg-zinc-800 rounded" />
                <div className="h-3 w-40 bg-zinc-200 dark:bg-zinc-800 rounded" />
                <div className="h-3 flex-1 bg-zinc-100 dark:bg-zinc-800/70 rounded" />
              </div>
            ))}
          </div>
        ) : logs.length === 0 ? (
          <div className="p-12 text-center">
            <p className="text-sm font-medium text-zinc-800 dark:text-zinc-200">
              No audit log entries match the current filters
            </p>
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
              Try clearing your search query or adjusting the category, actor, date range, and severity filters.
            </p>
            <button
              type="button"
              onClick={resetFilters}
              className="mt-4 px-3.5 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 whitespace-nowrap shrink-0"
            >
              Reset Filters
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-950/50 text-zinc-500 dark:text-zinc-400">
                  <th className="py-2.5 px-4 font-medium">Timestamp</th>
                  <th className="py-2.5 px-4 font-medium">Classification</th>
                  <th className="py-2.5 px-4 font-medium">Actor · Source IP</th>
                  <th className="py-2.5 px-4 font-medium">Action · Module</th>
                  <th className="py-2.5 px-4 font-medium">Change Summary &amp; Details</th>
                  <th className="py-2.5 px-4 font-medium text-right">Severity</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {logs.map((log) => {
                  const diffs = parseChangeDiffs(log.changes_json);
                  return (
                    <tr
                      key={log.id}
                      onClick={() => setSelectedEvent(log)}
                      className="cursor-pointer hover:bg-zinc-50 dark:hover:bg-zinc-800/40 transition-colors"
                    >
                      <td className="py-2.5 px-4 font-mono tabular-nums text-zinc-500 dark:text-zinc-400 whitespace-nowrap">
                        {formatDateTime(log.created_at)}
                      </td>
                      <td className="py-2.5 px-4 text-zinc-700 dark:text-zinc-300 whitespace-nowrap">
                        {classifyEvent(log)}
                      </td>
                      <td className="py-2.5 px-4">
                        <div className="font-medium text-zinc-900 dark:text-zinc-100">
                          {log.user_email}
                        </div>
                        <div className="text-[11px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                          {log.ip_address || 'internal'}
                        </div>
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <div className="font-mono font-medium text-zinc-800 dark:text-zinc-200">
                          {log.action}
                        </div>
                        <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                          {log.module}
                          {log.entity_ref ? ` · ${log.entity_ref}` : ''}
                        </div>
                      </td>
                      <td className="py-2.5 px-4 text-zinc-600 dark:text-zinc-400 max-w-md">
                        <div className="truncate">{log.details || '—'}</div>
                        {diffs.length > 0 && (
                          <div className="mt-0.5 text-[11px] font-mono text-zinc-500 dark:text-zinc-400 truncate">
                            {diffs.length} field{diffs.length === 1 ? '' : 's'} changed ·{' '}
                            {diffs.map((d) => d.field).join(', ')}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        <StatusText status={log.severity} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Audit Event Inspection Modal */}
      <Modal
        open={Boolean(selectedEvent)}
        onClose={() => setSelectedEvent(null)}
        title={selectedEvent ? `Audit Event #${selectedEvent.id} — ${selectedEvent.action}` : ''}
        subtitle={
          selectedEvent
            ? `${classifyEvent(selectedEvent)} · ${formatDateTime(selectedEvent.created_at)}`
            : ''
        }
        maxWidthClass={selectedDiffs.length > 0 ? 'max-w-2xl' : 'max-w-xl'}
      >
        {selectedEvent && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 gap-4 pb-4 border-b border-zinc-200 dark:border-zinc-800">
              <div>
                <div className="text-zinc-500 dark:text-zinc-400">Actor Email</div>
                <div className="mt-0.5 font-medium text-zinc-900 dark:text-zinc-100">
                  {selectedEvent.user_email}
                </div>
              </div>
              <div>
                <div className="text-zinc-500 dark:text-zinc-400">Source IP Address</div>
                <div className="mt-0.5 font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
                  {selectedEvent.ip_address || 'internal'}
                </div>
              </div>
              <div>
                <div className="text-zinc-500 dark:text-zinc-400">Module · Entity Ref</div>
                <div className="mt-0.5 font-mono text-zinc-900 dark:text-zinc-100">
                  {selectedEvent.module}
                  {selectedEvent.entity_ref ? ` · ${selectedEvent.entity_ref}` : ''}
                </div>
              </div>
              <div>
                <div className="text-zinc-500 dark:text-zinc-400">Severity</div>
                <div className="mt-0.5">
                  <StatusText status={selectedEvent.severity} />
                </div>
              </div>
            </div>

            <div>
              <div className="text-zinc-500 dark:text-zinc-400 mb-1">Recorded Event Details</div>
              <div className="p-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 text-zinc-800 dark:text-zinc-200 leading-relaxed">
                {selectedEvent.details || 'No additional event metadata.'}
              </div>
            </div>

            {selectedDiffs.length > 0 && (
              <div>
                <div className="text-zinc-500 dark:text-zinc-400 mb-1.5">
                  Configuration &amp; State Changes ({selectedDiffs.length})
                </div>
                <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 overflow-hidden">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 text-zinc-500 dark:text-zinc-400">
                        <th className="py-2 px-3 font-medium">Setting / Field</th>
                        <th className="py-2 px-3 font-medium">Previous Value</th>
                        <th className="py-2 px-3 font-medium">New Value</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                      {selectedDiffs.map((diff, idx) => (
                        <tr key={`${diff.field}-${idx}`}>
                          <td className="py-2 px-3 font-mono font-medium text-zinc-800 dark:text-zinc-200">
                            {diff.field}
                          </td>
                          <td className="py-2 px-3 font-mono tabular-nums text-zinc-500 dark:text-zinc-400 break-all">
                            {formatDiffValue(diff.before)}
                          </td>
                          <td className="py-2 px-3 font-mono tabular-nums text-zinc-900 dark:text-zinc-100 break-all">
                            {formatDiffValue(diff.after)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            <div className="text-[11px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
              UTC Timestamp: {selectedEvent.created_at}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

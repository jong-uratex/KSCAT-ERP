import { useEffect, useState } from 'react';
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowRight, PackageCheck } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatCurrency, formatDate, formatDateTime } from '../lib/format';
import type { DashboardPayload } from '../types/erp';
import { ModuleHeader } from './FeatureGuide';
import { DateRangeFilterToolbar } from './DateRangeFilterToolbar';
import { StatusText } from './StatusText';

interface DashboardViewProps {
  onNavigate: (moduleKey: string) => void;
}

type TrendChartMode = 'revenue' | 'cashflow';
type OpsChartMode = 'projects' | 'guests';

function formatCompactMoney(val: number): string {
  const abs = Math.abs(val);
  if (abs >= 1_000_000) return `$${(val / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `$${(val / 1_000).toFixed(abs >= 10_000 ? 0 : 1)}k`;
  return `$${Math.round(val)}`;
}

interface RevenueTooltipProps {
  active?: boolean;
  payload?: Array<{
    payload: DashboardPayload['revenueTrends'][number];
  }>;
  mode: TrendChartMode;
}

function RevenueTrendTooltip({ active, payload, mode }: RevenueTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const pt = payload[0]?.payload;
  if (!pt) return null;

  return (
    <div className="rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3.5 py-2.5 shadow-lg text-xs min-w-[205px]">
      <div className="font-semibold text-zinc-900 dark:text-zinc-100">{pt.label}</div>
      <div className="text-[11px] font-mono text-zinc-500 mb-2">{pt.month}</div>
      <div className="space-y-1.5 border-t border-zinc-100 dark:border-zinc-800 pt-2">
        {mode === 'revenue' ? (
          <>
            <div className="flex items-center justify-between gap-4">
              <span className="text-zinc-500">Billed Revenue</span>
              <span className="font-mono tabular-nums font-semibold text-orange-700 dark:text-orange-400">
                {formatCurrency(pt.billedRevenue)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-4">
              <span className="text-zinc-500">Collected Inflow</span>
              <span className="font-mono tabular-nums font-medium text-emerald-700 dark:text-emerald-400">
                {formatCurrency(pt.collectedInflow)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-4">
              <span className="text-zinc-500">Costs / Outflow</span>
              <span className="font-mono tabular-nums text-zinc-700 dark:text-zinc-300">
                {formatCurrency(pt.expensesOutflow)}
              </span>
            </div>
          </>
        ) : (
          <>
            <div className="flex items-center justify-between gap-4">
              <span className="text-zinc-500">Cash Inflow</span>
              <span className="font-mono tabular-nums font-semibold text-orange-700 dark:text-orange-400">
                {formatCurrency(pt.collectedInflow)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-4">
              <span className="text-zinc-500">Cash Outflow</span>
              <span className="font-mono tabular-nums text-zinc-700 dark:text-zinc-300">
                {formatCurrency(pt.expensesOutflow)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-4">
              <span className="text-zinc-500">Net Bank Flow</span>
              <span
                className={`font-mono tabular-nums font-semibold ${
                  pt.netCashflow >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'
                }`}
              >
                {formatCurrency(pt.netCashflow)}
              </span>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

type ProjectChartRow = Omit<DashboardPayload['projectProgressChart'][number], 'ref'> & {
  projectRef: string;
};

interface ProjectTooltipProps {
  active?: boolean;
  payload?: Array<{
    payload: ProjectChartRow;
  }>;
}

function ProjectProgressTooltip({ active, payload }: ProjectTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0]?.payload;
  if (!item) return null;
  return (
    <div className="rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3.5 py-2.5 shadow-lg text-xs max-w-[240px]">
      <div className="font-mono text-[11px] text-orange-700 dark:text-orange-400">{item.projectRef}</div>
      <div className="font-semibold text-zinc-900 dark:text-zinc-100 leading-snug">{item.title}</div>
      <div className="text-[11px] text-zinc-500 mt-0.5">{item.customerName}</div>
      <div className="mt-2 pt-2 border-t border-zinc-100 dark:border-zinc-800 space-y-1">
        <div className="flex justify-between gap-4">
          <span className="text-zinc-500">Completion</span>
          <span className="font-mono tabular-nums font-semibold text-zinc-900 dark:text-zinc-100">
            {item.progress}%
          </span>
        </div>
        <div className="flex justify-between gap-4">
          <span className="text-zinc-500">Budget</span>
          <span className="font-mono tabular-nums text-zinc-800 dark:text-zinc-200">
            {formatCurrency(item.budgetAmount)}
          </span>
        </div>
        <div className="flex justify-between gap-4">
          <span className="text-zinc-500">Due Date</span>
          <span className="font-mono tabular-nums text-zinc-600 dark:text-zinc-400">
            {formatDate(item.dueDate)}
          </span>
        </div>
      </div>
    </div>
  );
}

interface GuestTooltipProps {
  active?: boolean;
  payload?: Array<{
    payload: DashboardPayload['guestPipelineByEvent'][number];
  }>;
}

function GuestEventTooltip({ active, payload }: GuestTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0]?.payload;
  if (!item) return null;
  return (
    <div className="rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3.5 py-2.5 shadow-lg text-xs min-w-[195px]">
      <div className="font-semibold text-zinc-900 dark:text-zinc-100">{item.eventName}</div>
      <div className="mt-2 pt-2 border-t border-zinc-100 dark:border-zinc-800 space-y-1">
        <div className="flex justify-between gap-4">
          <span className="text-amber-700 dark:text-amber-400">Pending Follow-Up</span>
          <span className="font-mono tabular-nums font-semibold">{item.pending}</span>
        </div>
        <div className="flex justify-between gap-4">
          <span className="text-orange-700 dark:text-orange-400">Contacted / Qualified</span>
          <span className="font-mono tabular-nums font-medium">{item.reviewed}</span>
        </div>
        <div className="flex justify-between gap-4">
          <span className="text-emerald-700 dark:text-emerald-400">Converted to CRM</span>
          <span className="font-mono tabular-nums font-medium">{item.converted}</span>
        </div>
        <div className="flex justify-between gap-4 border-t border-zinc-100 dark:border-zinc-800 pt-1">
          <span className="text-zinc-500">Total Collected</span>
          <span className="font-mono tabular-nums font-semibold">{item.total}</span>
        </div>
      </div>
    </div>
  );
}

export function DashboardView({ onNavigate }: DashboardViewProps) {
  const [data, setData] = useState<DashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [trendMode, setTrendMode] = useState<TrendChartMode>('revenue');
  const [opsMode, setOpsMode] = useState<OpsChartMode>('projects');
  const [isDark, setIsDark] = useState(false);
  const [accentHex, setAccentHex] = useState('#ea580c');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  useEffect(() => {
    const syncThemeAttrs = () => {
      const root = document.documentElement;
      setIsDark(root.classList.contains('dark'));
      const cssAccent = getComputedStyle(root).getPropertyValue('--erp-accent-hex').trim();
      if (cssAccent) setAccentHex(cssAccent);
    };
    syncThemeAttrs();
    const obs = new MutationObserver(syncThemeAttrs);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style'] });
    return () => obs.disconnect();
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    const qs = new URLSearchParams();
    if (dateFrom) qs.set('dateFrom', dateFrom);
    if (dateTo) qs.set('dateTo', dateTo);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    apiRequest<DashboardPayload>(`/api/dashboard${suffix}`)
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load dashboard.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [dateFrom, dateTo]);

  if (loading && !data) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-28 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 animate-pulse"
            />
          ))}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-24 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 animate-pulse"
            />
          ))}
        </div>
        <div className="h-80 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 animate-pulse" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="p-6 rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-sm text-red-700 dark:text-red-300">
        {error || 'Dashboard data unavailable.'}
      </div>
    );
  }

  const gridStroke = isDark ? '#27272A' : '#E4E4E7';
  const tickColor = isDark ? '#A1A1AA' : '#71717A';
  const revenueTrends = data.revenueTrends ?? [];
  const projectProgressChart: ProjectChartRow[] = (data.projectProgressChart ?? []).map(
    ({ ref: projectRef, ...rest }) => ({ ...rest, projectRef })
  );
  const guestPipelineByEvent = data.guestPipelineByEvent ?? [];
  const pendingGuests = data.pendingGuests ?? [];

  return (
    <div className="space-y-6">
      <ModuleHeader
        title="Executive Operations Dashboard"
        description="Monitor live treasury cash, open receivables and payables, active projects, pending event guest leads, and 6-month financial trends."
      />
      <DateRangeFilterToolbar
        dateFrom={dateFrom}
        dateTo={dateTo}
        onChange={(from, to) => {
          setDateFrom(from);
          setDateTo(to);
        }}
        scopeLabel="Dashboard Period"
      />
      {/* Primary 4-Column Financial KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="p-5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900">
          <div className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
            Treasury Cash Balance
          </div>
          <div className="mt-2 text-2xl font-semibold font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
            {formatCurrency(data.kpis.cashBalance)}
          </div>
          <div className="mt-1.5 text-xs text-zinc-500 dark:text-zinc-400">
            Active checking, reserve & cash boxes
          </div>
        </div>

        <div className="p-5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900">
          <div className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
            Open Customer Receivables
          </div>
          <div className="mt-2 text-2xl font-semibold font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
            {formatCurrency(data.kpis.openReceivables)}
          </div>
          <div className="mt-1.5 text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
            Total billed: {formatCurrency(data.kpis.totalBilled)}
          </div>
        </div>

        <div className="p-5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900">
          <div className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
            Open Proposals Pipeline
          </div>
          <div className="mt-2 text-2xl font-semibold font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
            {formatCurrency(data.kpis.openProposalsValue)}
          </div>
          <div className="mt-1.5 text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
            {data.kpis.openProposalsCount} active commercial quote(s)
          </div>
        </div>

        <div className="p-5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900">
          <div className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
            Supplier Payables Due
          </div>
          <div className="mt-2 text-2xl font-semibold font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
            {formatCurrency(data.kpis.openPayables)}
          </div>
          <div className="mt-1.5 text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
            {data.lowStock.length} SKU(s) below min stock threshold
          </div>
        </div>
      </div>

      {/* Summary Analytics Strip: Active Projects, Pending Guest Registrations & Revenue Trend */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="p-5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Active Projects</span>
            <button
              type="button"
              onClick={() => onNavigate('projects')}
              className="text-xs font-medium text-orange-700 dark:text-orange-400 hover:underline inline-flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              <span>Projects</span>
              <ArrowRight className="w-3 h-3" />
            </button>
          </div>
          <div className="flex items-baseline gap-3">
            <span className="text-2xl font-semibold font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
              {data.kpis.activeProjectsCount}
            </span>
            <span className="text-xs font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
              {data.kpis.avgProjectProgress}% avg completion
            </span>
          </div>
          <div className="text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
            {formatCurrency(data.kpis.activeProjectsBudget)} active budget · {data.kpis.completedProjectsCount} completed
          </div>
        </div>

        <div className="p-5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
              Pending Guest Registrations
            </span>
            <button
              type="button"
              onClick={() => onNavigate('projects')}
              className="text-xs font-medium text-orange-700 dark:text-orange-400 hover:underline inline-flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              <span>Guest Forms</span>
              <ArrowRight className="w-3 h-3" />
            </button>
          </div>
          <div className="flex items-baseline gap-3">
            <span className="text-2xl font-semibold font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
              {data.kpis.pendingGuestRegistrations}
            </span>
            <span
              className={`text-xs font-medium ${
                data.kpis.pendingGuestRegistrations > 0
                  ? 'text-amber-700 dark:text-amber-400'
                  : 'text-emerald-700 dark:text-emerald-400'
              }`}
            >
              {data.kpis.pendingGuestRegistrations > 0 ? 'Awaiting follow-up' : 'All reviewed'}
            </span>
          </div>
          <div className="text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
            {data.kpis.totalGuestRegistrations} collected · {data.kpis.convertedGuestRegistrations} in CRM ·{' '}
            {data.kpis.activeGuestFormsCount} active form(s)
          </div>
        </div>

        <div className="p-5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
              Latest Period Billed Revenue
            </span>
            <button
              type="button"
              onClick={() => onNavigate('billing')}
              className="text-xs font-medium text-orange-700 dark:text-orange-400 hover:underline inline-flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              <span>Finance</span>
              <ArrowRight className="w-3 h-3" />
            </button>
          </div>
          <div className="flex items-baseline gap-3">
            <span className="text-2xl font-semibold font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
              {formatCurrency(data.kpis.monthlyRevenueCurrent)}
            </span>
            {data.kpis.revenueGrowthPct !== null && (
              <span
                className={`text-xs font-mono tabular-nums font-medium ${
                  data.kpis.revenueGrowthPct >= 0
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-red-700 dark:text-red-400'
                }`}
              >
                {data.kpis.revenueGrowthPct >= 0 ? `+${data.kpis.revenueGrowthPct}%` : `${data.kpis.revenueGrowthPct}%`} MoM
              </span>
            )}
          </div>
          <div className="text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
            Prior period: {formatCurrency(data.kpis.monthlyRevenuePrevious)}
          </div>
        </div>
      </div>

      {/* Recharts Summary Analytics Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Revenue & Cashflow Trends (Recharts ComposedChart) */}
        <div className="lg:col-span-7 p-6 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
            <div>
              <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
                Revenue & Cashflow Trends
              </h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                6-month billing revenue, collected inflows, and operating outflows
              </p>
            </div>

            <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-zinc-100 dark:bg-zinc-800 self-start sm:self-auto">
              <button
                type="button"
                onClick={() => setTrendMode('revenue')}
                className={`px-3 py-1 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors ${
                  trendMode === 'revenue'
                    ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 shadow-xs'
                    : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                }`}
              >
                Revenue Trends
              </button>
              <button
                type="button"
                onClick={() => setTrendMode('cashflow')}
                className={`px-3 py-1 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors ${
                  trendMode === 'cashflow'
                    ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 shadow-xs'
                    : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                }`}
              >
                Treasury Cashflow
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-5 text-xs text-zinc-600 dark:text-zinc-400 mb-3">
            {trendMode === 'revenue' ? (
              <>
                <span className="inline-flex items-center gap-2">
                  <span className="w-3 h-0.5 bg-orange-600 inline-block" />
                  <span>Billed Revenue</span>
                </span>
                <span className="inline-flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-xs bg-emerald-600 inline-block" />
                  <span>Collected Inflow</span>
                </span>
                <span className="inline-flex items-center gap-2">
                  <span className="w-3 h-0.5 bg-zinc-500 inline-block" />
                  <span>Costs / Outflow</span>
                </span>
              </>
            ) : (
              <>
                <span className="inline-flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-xs bg-orange-600 inline-block" />
                  <span>Cash Inflows</span>
                </span>
                <span className="inline-flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-xs bg-zinc-400 dark:bg-zinc-600 inline-block" />
                  <span>Cash Outflows</span>
                </span>
                <span className="inline-flex items-center gap-2">
                  <span className="w-3 h-0.5 bg-emerald-600 inline-block" />
                  <span>Net Cashflow</span>
                </span>
              </>
            )}
          </div>

          {revenueTrends.length === 0 ? (
            <div className="py-16 text-center text-sm text-zinc-500 dark:text-zinc-400">
              No revenue or treasury entries recorded yet.
            </div>
          ) : (
            <div className="h-[265px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={revenueTrends} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="revAreaFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor={accentHex} stopOpacity={0.22} />
                      <stop offset="95%" stopColor={accentHex} stopOpacity={0.01} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={gridStroke} />
                  <XAxis
                    dataKey="label"
                    tick={{ fill: tickColor, fontSize: 11 }}
                    axisLine={{ stroke: gridStroke }}
                    tickLine={false}
                  />
                  <YAxis
                    tickFormatter={formatCompactMoney}
                    tick={{ fill: tickColor, fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                    width={54}
                  />
                  <Tooltip content={<RevenueTrendTooltip mode={trendMode} />} />
                  {trendMode === 'revenue' ? (
                    <>
                      <Bar
                        dataKey="collectedInflow"
                        name="Collected Inflow"
                        fill="#16A34A"
                        barSize={18}
                        radius={[3, 3, 0, 0]}
                      />
                      <Area
                        type="monotone"
                        dataKey="billedRevenue"
                        name="Billed Revenue"
                        stroke={accentHex}
                        strokeWidth={2.5}
                        fill="url(#revAreaFill)"
                        dot={{ r: 3.5, fill: accentHex, strokeWidth: 0 }}
                        activeDot={{ r: 5 }}
                      />
                      <Line
                        type="monotone"
                        dataKey="expensesOutflow"
                        name="Costs / Outflow"
                        stroke={isDark ? '#A1A1AA' : '#52525B'}
                        strokeWidth={2}
                        strokeDasharray="4 4"
                        dot={{ r: 2.5 }}
                      />
                    </>
                  ) : (
                    <>
                      <Bar
                        dataKey="collectedInflow"
                        name="Cash Inflows"
                        fill={accentHex}
                        barSize={16}
                        radius={[3, 3, 0, 0]}
                      />
                      <Bar
                        dataKey="expensesOutflow"
                        name="Cash Outflows"
                        fill={isDark ? '#52525B' : '#A1A1AA'}
                        barSize={16}
                        radius={[3, 3, 0, 0]}
                      />
                      <Line
                        type="monotone"
                        dataKey="netCashflow"
                        name="Net Cashflow"
                        stroke="#16A34A"
                        strokeWidth={2.25}
                        dot={{ r: 3, fill: '#16A34A' }}
                      />
                    </>
                  )}
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* Right: Active Projects Progress & Guest Registrations Pipeline (Recharts BarChart) */}
        <div className="lg:col-span-5 p-6 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 flex flex-col">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
            <div>
              <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
                {opsMode === 'projects' ? 'Active Projects Progress' : 'Guest Registrations by Event'}
              </h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                {opsMode === 'projects'
                  ? 'Completion % across active & on-hold engagements'
                  : 'Pending follow-up vs reviewed & CRM-converted leads'}
              </p>
            </div>

            <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-zinc-100 dark:bg-zinc-800 self-start sm:self-auto">
              <button
                type="button"
                onClick={() => setOpsMode('projects')}
                className={`px-3 py-1 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors ${
                  opsMode === 'projects'
                    ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 shadow-xs'
                    : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                }`}
              >
                Projects
              </button>
              <button
                type="button"
                onClick={() => setOpsMode('guests')}
                className={`px-3 py-1 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors ${
                  opsMode === 'guests'
                    ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 shadow-xs'
                    : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                }`}
              >
                Guest Leads
              </button>
            </div>
          </div>

          {opsMode === 'projects' ? (
            projectProgressChart.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center py-12 text-center space-y-2">
                <p className="text-sm text-zinc-500">No active projects found.</p>
                <button
                  type="button"
                  onClick={() => onNavigate('projects')}
                  className="text-xs font-medium text-orange-700 dark:text-orange-400 hover:underline"
                >
                  Create a project
                </button>
              </div>
            ) : (
              <div className="flex-1 flex flex-col justify-between">
                <div className="flex flex-wrap items-center gap-4 text-xs text-zinc-600 dark:text-zinc-400 mb-3">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-xs bg-emerald-600 inline-block" />
                    <span>70%+ Complete</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-xs bg-orange-600 inline-block" />
                    <span>In Progress</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-xs bg-amber-600 inline-block" />
                    <span>On Hold / Early</span>
                  </span>
                </div>

                <div className="h-[245px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={projectProgressChart}
                      layout="vertical"
                      margin={{ top: 4, right: 18, left: 6, bottom: 4 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke={gridStroke} />
                      <XAxis
                        type="number"
                        domain={[0, 100]}
                        tickFormatter={(v) => `${v}%`}
                        tick={{ fill: tickColor, fontSize: 11 }}
                        axisLine={{ stroke: gridStroke }}
                        tickLine={false}
                      />
                      <YAxis
                        type="category"
                        dataKey="shortTitle"
                        width={126}
                        tick={{ fill: tickColor, fontSize: 11 }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip content={<ProjectProgressTooltip />} />
                      <Bar dataKey="progress" barSize={20} radius={[0, 4, 4, 0]}>
                        {projectProgressChart.map((entry) => {
                          const fill =
                            entry.status === 'on_hold' || entry.progress < 25
                              ? '#D97706'
                              : entry.progress >= 70
                                ? '#16A34A'
                                : accentHex;
                          return <Cell key={entry.id} fill={fill} />;
                        })}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )
          ) : guestPipelineByEvent.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center py-12 text-center space-y-2">
              <p className="text-sm text-zinc-500">No active event guest forms yet.</p>
              <button
                type="button"
                onClick={() => onNavigate('projects')}
                className="text-xs font-medium text-orange-700 dark:text-orange-400 hover:underline"
              >
                Open Event Guest Forms
              </button>
            </div>
          ) : (
            <div className="flex-1 flex flex-col justify-between">
              <div className="flex flex-wrap items-center gap-4 text-xs text-zinc-600 dark:text-zinc-400 mb-3">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-xs bg-amber-600 inline-block" />
                  <span>Pending</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-xs bg-orange-600 inline-block" />
                  <span>Reviewed</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-xs bg-emerald-600 inline-block" />
                  <span>CRM Converted</span>
                </span>
              </div>

              <div className="h-[245px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={guestPipelineByEvent}
                    margin={{ top: 6, right: 12, left: -12, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={gridStroke} />
                    <XAxis
                      dataKey="shortName"
                      tick={{ fill: tickColor, fontSize: 11 }}
                      axisLine={{ stroke: gridStroke }}
                      tickLine={false}
                    />
                    <YAxis
                      allowDecimals={false}
                      tick={{ fill: tickColor, fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip content={<GuestEventTooltip />} />
                    <Bar dataKey="pending" stackId="guests" fill="#D97706" barSize={28} />
                    <Bar dataKey="reviewed" stackId="guests" fill={accentHex} barSize={28} />
                    <Bar
                      dataKey="converted"
                      stackId="guests"
                      fill="#16A34A"
                      barSize={28}
                      radius={[4, 4, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Watchlist Row: Pending Guest Registrations + Stock Replenishment Alerts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="p-6 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900">
          <div className="flex items-start justify-between gap-3 mb-4">
            <div>
              <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
                Pending Event Guest Follow-Ups
              </h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Recent trade show and event client sheets awaiting review or CRM conversion
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('projects')}
              className="text-xs font-medium text-orange-700 dark:text-orange-400 hover:underline whitespace-nowrap shrink-0"
            >
              Guest Forms
            </button>
          </div>
          {pendingGuests.length === 0 ? (
            <p className="py-8 text-sm text-center text-zinc-500">
              All event guest submissions have been reviewed.
            </p>
          ) : (
            <div className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {pendingGuests.map((g) => (
                <div key={g.id} className="py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-zinc-900 dark:text-zinc-100 truncate">
                      {g.company_name || [g.first_name, g.last_name].filter(Boolean).join(' ') || g.ref}
                    </div>
                    <div className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                      {[g.first_name, g.last_name].filter(Boolean).join(' ')} · {g.event_name}
                      {g.contact_person ? ` · KSCAT: ${g.contact_person}` : ''}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-xs font-mono tabular-nums text-amber-700 dark:text-amber-400 font-medium">
                      {g.ref}
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-zinc-500">
                      {formatDate(g.submitted_date)}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Low Stock Alert Panel */}
        <div className="p-6 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 flex flex-col">
          <div className="flex items-start justify-between gap-3 mb-4">
            <div>
              <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
                Stock Replenishment Alerts
              </h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Tracked physical SKUs that have fallen below their minimum reorder threshold
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('inventory')}
              className="text-xs font-medium text-orange-700 dark:text-orange-400 hover:underline whitespace-nowrap shrink-0"
            >
              Inventory
            </button>
          </div>

          {data.lowStock.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center py-8 text-center">
              <PackageCheck className="w-8 h-8 text-emerald-600 mb-2" />
              <p className="text-sm font-medium text-zinc-800 dark:text-zinc-200">All SKUs Nominal</p>
              <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                Every tracked physical product meets its minimum stock threshold.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {data.lowStock.map((item) => (
                <div key={item.id} className="py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-zinc-900 dark:text-zinc-100 truncate">
                      {item.name}
                    </div>
                    <div className="text-xs font-mono text-zinc-500 dark:text-zinc-400">
                      {item.ref} · Min {item.min_stock}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-sm font-mono tabular-nums font-semibold text-red-700 dark:text-red-400">
                      {item.total_stock}
                    </div>
                    <div className="text-[11px] text-zinc-500">in stock</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Bottom Grids: Pending Invoices + Audit Feed */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="p-6 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900">
          <div className="flex items-start justify-between gap-3 mb-4">
            <div>
              <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
                Pending Invoices & Bills
              </h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Unpaid customer invoices and supplier bills sorted by due balance
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('billing')}
              className="text-xs font-medium text-orange-700 dark:text-orange-400 hover:underline shrink-0"
            >
              View All
            </button>
          </div>
          {data.pendingInvoices.length === 0 ? (
            <p className="py-8 text-sm text-center text-zinc-500">No pending invoices.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-zinc-200 dark:border-zinc-800 text-xs text-zinc-500 dark:text-zinc-400">
                    <th className="pb-2.5 font-medium">Ref</th>
                    <th className="pb-2.5 font-medium">Third Party</th>
                    <th className="pb-2.5 font-medium">Due</th>
                    <th className="pb-2.5 font-medium text-right">Balance</th>
                    <th className="pb-2.5 font-medium text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                  {data.pendingInvoices.map((inv) => (
                    <tr key={inv.id} className="hover:bg-zinc-50 dark:hover:bg-zinc-800/50">
                      <td className="py-2.5 font-mono text-xs font-medium text-zinc-900 dark:text-zinc-100">
                        {inv.ref}
                      </td>
                      <td className="py-2.5 text-xs text-zinc-700 dark:text-zinc-300 truncate max-w-[160px]">
                        {inv.party_name}
                      </td>
                      <td className="py-2.5 font-mono tabular-nums text-xs text-zinc-500 dark:text-zinc-400">
                        {formatDate(inv.due_date)}
                      </td>
                      <td className="py-2.5 font-mono tabular-nums text-xs text-right font-medium text-zinc-900 dark:text-zinc-100">
                        {formatCurrency(inv.total_ttc - inv.amount_paid)}
                      </td>
                      <td className="py-2.5 text-right">
                        <StatusText status={inv.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="p-6 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900">
          <div className="flex items-start justify-between gap-3 mb-4">
            <div>
              <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
                Recent Activity & Security Events
              </h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Latest administrative updates, authentication events, and configuration changes
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('settings')}
              className="text-xs font-medium text-orange-700 dark:text-orange-400 hover:underline shrink-0"
            >
              Audit Log
            </button>
          </div>
          {data.recentLogs.length === 0 ? (
            <p className="py-8 text-sm text-center text-zinc-500">No recent events.</p>
          ) : (
            <div className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {data.recentLogs.map((log) => (
                <div key={log.id} className="py-2.5 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-zinc-900 dark:text-zinc-100">
                      {log.action.replace(/_/g, ' ')}
                      {log.entity_ref ? ` · ${log.entity_ref}` : ''}
                    </div>
                    <div className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                      {log.user_email} — {log.details}
                    </div>
                  </div>
                  <span className="text-[11px] font-mono tabular-nums text-zinc-400 whitespace-nowrap shrink-0">
                    {formatDateTime(log.created_at)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

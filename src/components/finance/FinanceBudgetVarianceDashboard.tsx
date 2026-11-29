import { useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AlertCircle, AlertTriangle, BarChart3, CheckCircle2, Eye, Plus } from 'lucide-react';
import { formatCurrency } from '../../lib/format';
import type { FiscalBudgetAlertStatus, FiscalBudgetItem } from '../../types/erp';

type ChartGrouping = 'line' | 'category' | 'department';

interface FinanceBudgetVarianceDashboardProps {
  budgets: FiscalBudgetItem[];
  loading: boolean;
  hasFilters: boolean;
  canWrite: boolean;
  onInspectBudget: (budget: FiscalBudgetItem) => void;
  onFilterCategory: (category: string) => void;
  onResetFilters: () => void;
  onCreateBudget: () => void;
}

interface ChartDatum {
  key: string;
  label: string;
  fullName: string;
  subtitle: string;
  planned: number;
  actual: number;
  variance: number;
  remaining: number;
  utilizationPct: number;
  alertStatus: FiscalBudgetAlertStatus;
  count: number;
  budgetItem?: FiscalBudgetItem;
}

const ALERT_META: Record<
  FiscalBudgetAlertStatus,
  {
    label: string;
    fillLight: string;
    fillDark: string;
    textClass: string;
    barClass: string;
  }
> = {
  over_budget: {
    label: 'Over Budget',
    fillLight: '#DC2626',
    fillDark: '#EF4444',
    textClass: 'text-red-700 dark:text-red-400',
    barClass: 'bg-red-600 dark:bg-red-500',
  },
  warning: {
    label: 'Approaching Cap',
    fillLight: '#D97706',
    fillDark: '#F59E0B',
    textClass: 'text-amber-700 dark:text-amber-400',
    barClass: 'bg-amber-500 dark:bg-amber-400',
  },
  on_track: {
    label: 'On Track',
    fillLight: '#16A34A',
    fillDark: '#22C55E',
    textClass: 'text-emerald-700 dark:text-emerald-400',
    barClass: 'bg-emerald-600 dark:bg-emerald-500',
  },
};

function truncateLabel(value: string, max = 16): string {
  if (value.length <= max) return value;
  return `${value.slice(0, max - 1)}…`;
}

function formatAxisCompact(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1_000_000) return `$${(value / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `$${(value / 1_000).toFixed(abs >= 10_000 ? 0 : 1)}k`;
  return `$${value}`;
}

function resolveGroupAlertStatus(items: FiscalBudgetItem[], planned: number, actual: number): FiscalBudgetAlertStatus {
  const utilization = planned > 0 ? (actual / planned) * 100 : actual > 0 ? 100 : 0;
  if (items.some((i) => i.alert_status === 'over_budget') || utilization >= 100) {
    return 'over_budget';
  }
  if (items.some((i) => i.alert_status === 'warning') || utilization >= 85) {
    return 'warning';
  }
  return 'on_track';
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: ChartDatum }>;
  grouping: ChartGrouping;
}

function BudgetVarianceTooltip({ active, payload, grouping }: CustomTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const datum = payload[0]?.payload;
  if (!datum) return null;
  const meta = ALERT_META[datum.alertStatus];

  return (
    <div className="rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3.5 py-2.5 shadow-lg text-xs max-w-[260px]">
      <div className="font-semibold text-zinc-900 dark:text-zinc-100 leading-snug">
        {datum.fullName}
      </div>
      <div className="text-[11px] text-zinc-500 mt-0.5">{datum.subtitle}</div>

      <div className="mt-2.5 pt-2 border-t border-zinc-100 dark:border-zinc-800 space-y-1.5">
        <div className="flex items-center justify-between gap-4">
          <span className="text-zinc-500">Planned Budget</span>
          <span className="font-mono tabular-nums font-medium text-zinc-800 dark:text-zinc-200">
            {formatCurrency(datum.planned)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-zinc-500">Actual Spend</span>
          <span className="font-mono tabular-nums font-semibold text-zinc-900 dark:text-zinc-100">
            {formatCurrency(datum.actual)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-zinc-500">{datum.variance > 0 ? 'Overrun' : 'Headroom'}</span>
          <span className={`font-mono tabular-nums font-semibold ${meta.textClass}`}>
            {datum.variance > 0
              ? `+${formatCurrency(datum.variance)}`
              : formatCurrency(Math.max(0, datum.remaining))}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4 pt-1 border-t border-zinc-100 dark:border-zinc-800">
          <span className="text-zinc-500">Utilization</span>
          <span className={`font-mono tabular-nums font-semibold ${meta.textClass}`}>
            {datum.utilizationPct.toFixed(1)}% · {meta.label}
          </span>
        </div>
      </div>

      {grouping !== 'department' && (
        <div className="mt-2 pt-1.5 border-t border-zinc-100 dark:border-zinc-800 text-[10px] text-zinc-400">
          {grouping === 'line'
            ? 'Click bar to inspect ledger breakdown'
            : 'Click bar to filter budgets by category'}
        </div>
      )}
    </div>
  );
}

export function FinanceBudgetVarianceDashboard({
  budgets,
  loading,
  hasFilters,
  canWrite,
  onInspectBudget,
  onFilterCategory,
  onResetFilters,
  onCreateBudget,
}: FinanceBudgetVarianceDashboardProps) {
  const [grouping, setGrouping] = useState<ChartGrouping>('line');
  const [alertsOnlyChart, setAlertsOnlyChart] = useState(false);
  const [isDark, setIsDark] = useState(() =>
    typeof document !== 'undefined' && document.documentElement.classList.contains('dark')
  );

  useEffect(() => {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return;
    const root = document.documentElement;
    const syncTheme = () => setIsDark(root.classList.contains('dark'));
    syncTheme();
    const observer = new MutationObserver(syncTheme);
    observer.observe(root, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, []);

  const scopedBudgets = useMemo(() => {
    if (!alertsOnlyChart) return budgets;
    return budgets.filter((b) => b.alert_status !== 'on_track');
  }, [budgets, alertsOnlyChart]);

  const chartData = useMemo<ChartDatum[]>(() => {
    if (grouping === 'line') {
      return [...scopedBudgets]
        .sort((a, b) => b.utilization_pct - a.utilization_pct || b.planned_amount - a.planned_amount)
        .slice(0, 12)
        .map((b) => ({
          key: String(b.id),
          label: truncateLabel(b.name, 15),
          fullName: `${b.ref} — ${b.name}`,
          subtitle: `${b.period_code} · ${b.category} · ${b.department}`,
          planned: Math.round(b.planned_amount * 100) / 100,
          actual: Math.round(b.actual_amount * 100) / 100,
          variance: Math.round(b.variance_amount * 100) / 100,
          remaining: Math.round(b.remaining_amount * 100) / 100,
          utilizationPct: b.utilization_pct,
          alertStatus: b.alert_status,
          count: 1,
          budgetItem: b,
        }));
    }

    const bucketMap = new Map<string, FiscalBudgetItem[]>();
    for (const b of scopedBudgets) {
      const groupName =
        grouping === 'category'
          ? b.category || 'Uncategorized'
          : b.department || 'General';
      const existing = bucketMap.get(groupName);
      if (existing) existing.push(b);
      else bucketMap.set(groupName, [b]);
    }

    return Array.from(bucketMap.entries())
      .map(([groupName, items]) => {
        const planned = Math.round(items.reduce((s, r) => s + r.planned_amount, 0) * 100) / 100;
        const actual = Math.round(items.reduce((s, r) => s + r.actual_amount, 0) * 100) / 100;
        const variance = Math.round((actual - planned) * 100) / 100;
        const remaining = Math.round((planned - actual) * 100) / 100;
        const utilizationPct = planned > 0 ? Math.round((actual / planned) * 1000) / 10 : actual > 0 ? 100 : 0;
        const alertStatus = resolveGroupAlertStatus(items, planned, actual);
        return {
          key: groupName,
          label: truncateLabel(groupName, 16),
          fullName: groupName,
          subtitle: `${items.length} budget line(s)`,
          planned,
          actual,
          variance,
          remaining,
          utilizationPct,
          alertStatus,
          count: items.length,
        };
      })
      .sort((a, b) => b.utilizationPct - a.utilizationPct || b.planned - a.planned);
  }, [scopedBudgets, grouping]);

  const watchlistBudgets = useMemo(() => {
    return [...budgets]
      .sort((a, b) => {
        const rank = (s: FiscalBudgetAlertStatus) =>
          s === 'over_budget' ? 0 : s === 'warning' ? 1 : 2;
        const diff = rank(a.alert_status) - rank(b.alert_status);
        if (diff !== 0) return diff;
        return b.utilization_pct - a.utilization_pct;
      })
      .slice(0, 6);
  }, [budgets]);

  const alertBreakdown = useMemo(() => {
    let over = 0;
    let warn = 0;
    let track = 0;
    for (const b of budgets) {
      if (b.alert_status === 'over_budget') over += 1;
      else if (b.alert_status === 'warning') warn += 1;
      else track += 1;
    }
    return { over, warn, track };
  }, [budgets]);

  function handleBarActivate(datum?: ChartDatum) {
    if (!datum) return;
    if (grouping === 'line' && datum.budgetItem) {
      onInspectBudget(datum.budgetItem);
    } else if (grouping === 'category') {
      onFilterCategory(datum.fullName);
    }
  }

  const plannedFill = isDark ? '#475569' : '#CBD5E1';
  const gridStroke = isDark ? '#27272A' : '#E4E4E7';
  const axisTickColor = isDark ? '#A1A1AA' : '#52525B';

  if (loading && budgets.length === 0) {
    return (
      <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 animate-pulse space-y-4">
        <div className="flex items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="h-4 w-56 rounded bg-zinc-200 dark:bg-zinc-800" />
            <div className="h-3 w-72 rounded bg-zinc-100 dark:bg-zinc-800/70" />
          </div>
          <div className="h-8 w-52 rounded-lg bg-zinc-100 dark:bg-zinc-800" />
        </div>
        <div className="h-[300px] w-full rounded-lg bg-zinc-100 dark:bg-zinc-800/50" />
      </div>
    );
  }

  return (
    <section
      aria-label="Budget vs Actual Variance Dashboard"
      className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden"
    >
      {/* Top Bar: Title + Grouping Controls */}
      <div className="px-4 py-3.5 border-b border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-orange-700 dark:text-orange-400 shrink-0" />
            <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Planned Budget vs. Actual Spend Comparison
            </h2>
          </div>
          <div className="text-xs text-zinc-500 mt-0.5 flex flex-wrap items-center gap-x-2">
            <span>{budgets.length} allocation(s) evaluated</span>
            <span aria-hidden="true">·</span>
            <span>{alertBreakdown.over} over budget</span>
            <span aria-hidden="true">·</span>
            <span>{alertBreakdown.warn} warning</span>
            <span aria-hidden="true">·</span>
            <span>{alertBreakdown.track} on track</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setAlertsOnlyChart((prev) => !prev)}
            className={`px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              alertsOnlyChart
                ? 'border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300'
                : 'border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800'
            }`}
          >
            {alertsOnlyChart ? 'Showing Variance Alerts' : 'Highlight Alerts Only'}
          </button>

          <div
            role="group"
            aria-label="Chart grouping mode"
            className="inline-flex items-center gap-1 p-1 rounded-lg bg-zinc-100 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
          >
            {(
              [
                { id: 'line', label: 'Budget Lines' },
                { id: 'category', label: 'By Category' },
                { id: 'department', label: 'By Dept' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setGrouping(opt.id)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  grouping === opt.id
                    ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 shadow-xs'
                    : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {budgets.length === 0 ? (
        <div className="px-6 py-12 text-center space-y-2.5">
          <div className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
            {hasFilters
              ? 'No fiscal budgets match your active filter criteria.'
              : 'No fiscal period budgets configured yet.'}
          </div>
          <p className="text-xs text-zinc-500 max-w-md mx-auto">
            Create a fiscal period budget or clear active filters to visualize planned ceilings against actual subledger outflows.
          </p>
          <div className="pt-1">
            {hasFilters ? (
              <button
                type="button"
                onClick={onResetFilters}
                className="px-3.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800"
              >
                Reset Filters
              </button>
            ) : canWrite ? (
              <button
                type="button"
                onClick={onCreateBudget}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-orange-700 hover:bg-orange-800 text-white text-xs font-medium"
              >
                <Plus className="w-3.5 h-3.5" />
                Create First Budget
              </button>
            ) : null}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12">
          {/* Left 8 Columns: Recharts Bar Chart + Color Legend */}
          <div className="xl:col-span-8 p-4 space-y-3 min-w-0">
            {/* Color-Coded Variance Legend (explicit text labels, never color-only) */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-zinc-600 dark:text-zinc-400">
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="w-2.5 h-2.5 rounded-xs shrink-0"
                    style={{ backgroundColor: plannedFill }}
                  />
                  <span>Planned Budget</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="w-2.5 h-2.5 rounded-xs shrink-0"
                    style={{
                      backgroundColor: isDark
                        ? ALERT_META.on_track.fillDark
                        : ALERT_META.on_track.fillLight,
                    }}
                  />
                  <span>Actual · On Track</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="w-2.5 h-2.5 rounded-xs shrink-0"
                    style={{
                      backgroundColor: isDark
                        ? ALERT_META.warning.fillDark
                        : ALERT_META.warning.fillLight,
                    }}
                  />
                  <span>Actual · Approaching Cap</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="w-2.5 h-2.5 rounded-xs shrink-0"
                    style={{
                      backgroundColor: isDark
                        ? ALERT_META.over_budget.fillDark
                        : ALERT_META.over_budget.fillLight,
                    }}
                  />
                  <span>Actual · Over Budget</span>
                </span>
              </div>
              {grouping === 'line' && budgets.length > 12 && !alertsOnlyChart && (
                <span className="text-[11px] text-zinc-500">
                  Showing top 12 allocations by utilization
                </span>
              )}
            </div>

            {chartData.length === 0 ? (
              <div className="h-[300px] flex flex-col items-center justify-center text-center border border-dashed border-zinc-200 dark:border-zinc-800 rounded-lg px-4">
                <CheckCircle2 className="w-6 h-6 text-emerald-600 dark:text-emerald-400 mb-2" />
                <div className="text-xs font-medium text-zinc-900 dark:text-zinc-100">
                  No Variance Alerts in Current Scope
                </div>
                <p className="text-xs text-zinc-500 mt-1">
                  All fiscal budgets in this view are currently within threshold limits.
                </p>
                <button
                  type="button"
                  onClick={() => setAlertsOnlyChart(false)}
                  className="mt-3 px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800"
                >
                  Show All Allocations
                </button>
              </div>
            ) : (
              <div className="h-[310px] w-full min-w-0">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={chartData}
                    margin={{ top: 10, right: 12, left: 4, bottom: 20 }}
                    barGap={4}
                    barCategoryGap="22%"
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      vertical={false}
                      stroke={gridStroke}
                    />
                    <XAxis
                      dataKey="label"
                      tick={{ fill: axisTickColor, fontSize: 11 }}
                      axisLine={{ stroke: gridStroke }}
                      tickLine={false}
                      interval={0}
                      angle={chartData.length > 6 ? -18 : 0}
                      textAnchor={chartData.length > 6 ? 'end' : 'middle'}
                      height={chartData.length > 6 ? 48 : 30}
                    />
                    <YAxis
                      tickFormatter={formatAxisCompact}
                      tick={{ fill: axisTickColor, fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      width={56}
                    />
                    <ReferenceLine y={0} stroke={gridStroke} />
                    <Tooltip
                      cursor={{ fill: isDark ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.04)' }}
                      content={<BudgetVarianceTooltip grouping={grouping} />}
                    />
                    <Bar
                      dataKey="planned"
                      name="Planned Budget"
                      fill={plannedFill}
                      radius={[4, 4, 0, 0]}
                      maxBarSize={32}
                      onClick={(_, index) => handleBarActivate(chartData[index])}
                      className={grouping !== 'department' ? 'cursor-pointer' : undefined}
                    />
                    <Bar
                      dataKey="actual"
                      name="Actual Spend"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={32}
                      onClick={(_, index) => handleBarActivate(chartData[index])}
                      className={grouping !== 'department' ? 'cursor-pointer' : undefined}
                    >
                      {chartData.map((entry) => {
                        const meta = ALERT_META[entry.alertStatus];
                        return (
                          <Cell
                            key={`cell-${entry.key}`}
                            fill={isDark ? meta.fillDark : meta.fillLight}
                          />
                        );
                      })}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          {/* Right 4 Columns: Priority Variance Watchlist (Hairline-separated, zero nested cards) */}
          <div className="xl:col-span-4 border-t xl:border-t-0 xl:border-l border-zinc-200 dark:border-zinc-800 flex flex-col">
            <div className="px-4 py-3 border-b border-zinc-100 dark:border-zinc-800 flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                Variance Watchlist
              </span>
              <span className="text-[11px] text-zinc-500">
                Highest utilization first
              </span>
            </div>

            <div className="divide-y divide-zinc-100 dark:divide-zinc-800/80 flex-1 overflow-y-auto max-h-[340px]">
              {watchlistBudgets.map((b) => {
                const meta = ALERT_META[b.alert_status];
                const barWidth = Math.min(100, Math.max(0, b.utilization_pct));
                return (
                  <button
                    key={`watch-${b.id}`}
                    type="button"
                    onClick={() => onInspectBudget(b)}
                    className="w-full text-left px-4 py-2.5 hover:bg-zinc-50 dark:hover:bg-zinc-800/40 transition-colors space-y-1.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          {b.alert_status === 'over_budget' ? (
                            <AlertCircle className="w-3.5 h-3.5 text-red-600 dark:text-red-400 shrink-0" />
                          ) : b.alert_status === 'warning' ? (
                            <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                          ) : (
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                          )}
                          <span className="text-xs font-medium text-zinc-900 dark:text-zinc-100 truncate">
                            {b.name}
                          </span>
                        </div>
                        <div className="text-[11px] text-zinc-500 mt-0.5 truncate">
                          <span className="font-mono">{b.ref}</span>
                          <span aria-hidden="true"> · </span>
                          <span>{b.period_code}</span>
                          <span aria-hidden="true"> · </span>
                          <span className={meta.textClass}>{meta.label}</span>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className={`text-xs font-mono tabular-nums font-semibold ${meta.textClass}`}>
                          {b.utilization_pct.toFixed(1)}%
                        </div>
                        <div className="text-[11px] font-mono tabular-nums text-zinc-500">
                          {b.variance_amount > 0
                            ? `+${formatCurrency(b.variance_amount)}`
                            : `${formatCurrency(b.remaining_amount)} left`}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <div className="h-1.5 flex-1 rounded-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden">
                        <div
                          className={`h-full rounded-full ${meta.barClass}`}
                          style={{ width: `${barWidth}%` }}
                        />
                      </div>
                      <span className="inline-flex items-center gap-1 text-[10px] font-medium text-zinc-400 shrink-0">
                        <Eye className="w-2.5 h-2.5" />
                        Inspect
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

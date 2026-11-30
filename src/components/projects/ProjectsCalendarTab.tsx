import { useMemo, useState, type DragEvent, type FormEvent } from 'react';
import {
  Calendar as CalendarIcon,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  FileDown,
  Flag,
  GripVertical,
  Plus,
} from 'lucide-react';
import { apiRequest, can } from '../../lib/api';
import { formatCurrency, formatDate } from '../../lib/format';
import { exportTableToPdf } from '../../lib/pdfExport';
import type { AgendaEvent, PermissionMap, Project, ProjectTask } from '../../types/erp';
import { Modal } from '../Modal';
import { StatusText } from '../StatusText';

interface ProjectsCalendarTabProps {
  permissions: PermissionMap;
  projects: Project[];
  tasks: ProjectTask[];
  agendaEvents: AgendaEvent[];
  showAgendaEvents: boolean;
  onReload: () => Promise<void>;
  onJumpToProject: (projectId: number) => void;
  onQuickAddAgendaOnDate?: (dateStr: string) => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

type CalendarViewMode = 'month' | 'week';
type CalendarFilterKind = 'all' | 'milestone' | 'task' | 'agenda';

interface CalendarItem {
  uid: string;
  kind: 'milestone' | 'task' | 'agenda';
  id: number;
  ref: string;
  title: string;
  dateStr: string; // YYYY-MM-DD or ''
  timeSuffix: string; // e.g. 'T09:00:00' for agenda events
  status: string;
  subtitle: string;
  projectId?: number;
  projectRef?: string;
  priority?: 'low' | 'medium' | 'high';
  progress?: number;
  budgetAmount?: number;
  assigneeOrOwner?: string;
  location?: string;
}

interface DragPayload {
  uid: string;
  kind: CalendarItem['kind'];
  id: number;
  ref: string;
  title: string;
  oldDate: string;
  timeSuffix: string;
}

const WEEKDAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function parseIsoDate(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

function addDays(dateStr: string, days: number): string {
  const dt = parseIsoDate(dateStr);
  dt.setDate(dt.getDate() + days);
  return toIsoDate(dt);
}

function getMondayOfWeek(d: Date): Date {
  const copy = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const day = copy.getDay(); // 0=Sun..6=Sat
  const diff = day === 0 ? -6 : 1 - day;
  copy.setDate(copy.getDate() + diff);
  return copy;
}

function buildMonthGridDays(year: number, monthIndex: number): Array<{ dateStr: string; inCurrentMonth: boolean }> {
  const firstOfMonth = new Date(year, monthIndex, 1);
  const startMonday = getMondayOfWeek(firstOfMonth);
  const days: Array<{ dateStr: string; inCurrentMonth: boolean }> = [];
  for (let i = 0; i < 42; i += 1) {
    const cur = new Date(startMonday.getFullYear(), startMonday.getMonth(), startMonday.getDate() + i);
    days.push({
      dateStr: toIsoDate(cur),
      inCurrentMonth: cur.getMonth() === monthIndex,
    });
  }
  return days;
}

function buildWeekDays(anchor: Date): Array<{ dateStr: string; inCurrentMonth: boolean }> {
  const monday = getMondayOfWeek(anchor);
  const days: Array<{ dateStr: string; inCurrentMonth: boolean }> = [];
  for (let i = 0; i < 7; i += 1) {
    const cur = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i);
    days.push({
      dateStr: toIsoDate(cur),
      inCurrentMonth: cur.getMonth() === anchor.getMonth(),
    });
  }
  return days;
}

export function ProjectsCalendarTab({
  permissions,
  projects,
  tasks,
  agendaEvents,
  showAgendaEvents,
  onReload,
  onJumpToProject,
  onQuickAddAgendaOnDate,
  onNotify,
}: ProjectsCalendarTabProps) {
  const canWrite = can(permissions, 'projects', 'write');
  const canLogTime = can(permissions, 'projects', 'log_time') || canWrite;

  const todayStr = toIsoDate(new Date());
  const [cursorDate, setCursorDate] = useState<Date>(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate());
  });
  const [viewMode, setViewMode] = useState<CalendarViewMode>('month');
  const [kindFilter, setKindFilter] = useState<CalendarFilterKind>('all');
  const [projectFilter, setProjectFilter] = useState<string>('all');

  const [draggingItem, setDraggingItem] = useState<DragPayload | null>(null);
  const [dragOverDate, setDragOverDate] = useState<string | null>(null);
  const [reschedulingUid, setReschedulingUid] = useState<string | null>(null);

  // Quick Inspect / Reschedule Modal
  const [selectedItem, setSelectedItem] = useState<CalendarItem | null>(null);
  const [modalDate, setModalDate] = useState('');
  const [modalStatus, setModalStatus] = useState('');
  const [modalSaving, setModalSaving] = useState(false);

  // Quick Add Task Deadline Modal from Day Cell
  const [quickTaskDate, setQuickTaskDate] = useState<string | null>(null);
  const [qtProjectId, setQtProjectId] = useState<string>(() => (projects[0] ? String(projects[0].id) : ''));
  const [qtTitle, setQtTitle] = useState('');
  const [qtAssignee, setQtAssignee] = useState('');
  const [qtPriority, setQtPriority] = useState<'low' | 'medium' | 'high'>('medium');
  const [qtSaving, setQtSaving] = useState(false);

  const projectMap = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);

  const allItems = useMemo<CalendarItem[]>(() => {
    const items: CalendarItem[] = [];

    for (const p of projects) {
      if (projectFilter !== 'all' && String(p.id) !== projectFilter) continue;
      items.push({
        uid: `milestone-${p.id}`,
        kind: 'milestone',
        id: p.id,
        ref: p.ref,
        title: `${p.title} (Milestone)`,
        dateStr: (p.due_date || '').slice(0, 10),
        timeSuffix: '',
        status: p.status,
        subtitle: p.customer_name || 'Internal Initiative',
        projectId: p.id,
        projectRef: p.ref,
        progress: p.progress,
        budgetAmount: p.budget_amount,
      });
    }

    for (const t of tasks) {
      if (projectFilter !== 'all' && String(t.project_id) !== projectFilter) continue;
      const parent = projectMap.get(t.project_id);
      items.push({
        uid: `task-${t.id}`,
        kind: 'task',
        id: t.id,
        ref: t.ref,
        title: t.title,
        dateStr: (t.due_date || '').slice(0, 10),
        timeSuffix: '',
        status: t.status,
        subtitle: parent ? `${parent.ref} · ${t.assignee_name}` : t.assignee_name,
        projectId: t.project_id,
        projectRef: parent?.ref,
        priority: t.priority,
        progress: t.progress,
        assigneeOrOwner: t.assignee_name,
      });
    }

    if (showAgendaEvents && projectFilter === 'all') {
      for (const ev of agendaEvents) {
        const datePart = (ev.start_at || '').slice(0, 10);
        const timePart = ev.start_at && ev.start_at.length > 10 ? ev.start_at.slice(10) : 'T09:00:00';
        items.push({
          uid: `agenda-${ev.id}`,
          kind: 'agenda',
          id: ev.id,
          ref: ev.event_type.toUpperCase(),
          title: ev.title,
          dateStr: datePart,
          timeSuffix: timePart,
          status: ev.event_type,
          subtitle: ev.location || ev.organizer || 'Shared Agenda',
          assigneeOrOwner: ev.organizer,
          location: ev.location,
        });
      }
    }

    return items.filter((it) => kindFilter === 'all' || it.kind === kindFilter);
  }, [projects, tasks, agendaEvents, showAgendaEvents, projectFilter, kindFilter, projectMap]);

  const scheduledByDate = useMemo(() => {
    const map = new Map<string, CalendarItem[]>();
    for (const item of allItems) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(item.dateStr)) continue;
      const arr = map.get(item.dateStr) ?? [];
      arr.push(item);
      map.set(item.dateStr, arr);
    }
    return map;
  }, [allItems]);

  const unscheduledItems = useMemo(
    () => allItems.filter((it) => !/^\d{4}-\d{2}-\d{2}$/.test(it.dateStr)),
    [allItems]
  );

  const visibleDays = useMemo(() => {
    return viewMode === 'month'
      ? buildMonthGridDays(cursorDate.getFullYear(), cursorDate.getMonth())
      : buildWeekDays(cursorDate);
  }, [viewMode, cursorDate]);

  const visibleSummary = useMemo(() => {
    const visibleDates = new Set(visibleDays.map((d) => d.dateStr));
    const visibleItems = allItems.filter((it) => visibleDates.has(it.dateStr));
    return {
      milestones: visibleItems.filter((i) => i.kind === 'milestone').length,
      tasks: visibleItems.filter((i) => i.kind === 'task').length,
      agenda: visibleItems.filter((i) => i.kind === 'agenda').length,
      overdue: visibleItems.filter(
        (i) => i.kind !== 'agenda' && i.status !== 'done' && i.status !== 'completed' && i.dateStr < todayStr
      ).length,
      visibleItems,
    };
  }, [visibleDays, allItems, todayStr]);

  function canDragItem(item: CalendarItem): boolean {
    if (item.kind === 'task') return canLogTime;
    return canWrite;
  }

  function navigatePeriod(delta: -1 | 1) {
    setCursorDate((prev) => {
      if (viewMode === 'month') {
        return new Date(prev.getFullYear(), prev.getMonth() + delta, 1);
      }
      return new Date(prev.getFullYear(), prev.getMonth(), prev.getDate() + delta * 7);
    });
  }

  function jumpToday() {
    const now = new Date();
    setCursorDate(new Date(now.getFullYear(), now.getMonth(), now.getDate()));
  }

  async function rescheduleItemToDate(payload: DragPayload, targetDate: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(targetDate)) return;
    if (payload.oldDate === targetDate) return;

    setReschedulingUid(payload.uid);
    try {
      if (payload.kind === 'task') {
        await apiRequest(`/api/tasks/${payload.id}`, {
          method: 'PUT',
          body: { dueDate: targetDate },
        });
        onNotify(`Rescheduled task ${payload.ref} deadline to ${formatDate(targetDate)}.`);
      } else if (payload.kind === 'milestone') {
        await apiRequest(`/api/projects/${payload.id}`, {
          method: 'PUT',
          body: { dueDate: targetDate },
        });
        onNotify(`Moved project milestone ${payload.ref} to ${formatDate(targetDate)}.`);
      } else if (payload.kind === 'agenda') {
        const nextIso = `${targetDate}${payload.timeSuffix || 'T09:00:00'}`;
        await apiRequest(`/api/agenda-events/${payload.id}`, {
          method: 'PUT',
          body: { startAt: nextIso, endAt: nextIso },
        });
        onNotify(`Rescheduled agenda event "${payload.title}" to ${formatDate(targetDate)}.`);
      }
      await onReload();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to reschedule item.', 'error');
    } finally {
      setReschedulingUid(null);
    }
  }

  function handleItemDragStart(e: DragEvent<HTMLElement>, item: CalendarItem) {
    if (!canDragItem(item)) {
      e.preventDefault();
      return;
    }
    const payload: DragPayload = {
      uid: item.uid,
      kind: item.kind,
      id: item.id,
      ref: item.ref,
      title: item.title,
      oldDate: item.dateStr,
      timeSuffix: item.timeSuffix,
    };
    setDraggingItem(payload);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('application/json', JSON.stringify(payload));
  }

  function handleDayDragOver(e: DragEvent<HTMLDivElement>, dateStr: string) {
    if (!draggingItem) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dragOverDate !== dateStr) {
      setDragOverDate(dateStr);
    }
  }

  async function handleDayDrop(e: DragEvent<HTMLDivElement>, targetDate: string) {
    e.preventDefault();
    setDragOverDate(null);
    let payload: DragPayload | null = draggingItem;
    if (!payload) {
      try {
        const raw = e.dataTransfer.getData('application/json');
        if (raw) payload = JSON.parse(raw) as DragPayload;
      } catch {
        payload = null;
      }
    }
    setDraggingItem(null);
    if (!payload) return;
    await rescheduleItemToDate(payload, targetDate);
  }

  function openItemInspector(item: CalendarItem) {
    setSelectedItem(item);
    setModalDate(item.dateStr || todayStr);
    setModalStatus(item.status);
  }

  async function handleModalSave(e: FormEvent) {
    e.preventDefault();
    if (!selectedItem || !modalDate) return;
    setModalSaving(true);
    try {
      if (selectedItem.kind === 'task') {
        const nextProg =
          modalStatus === 'done' ? 100 : modalStatus === 'todo' ? 0 : selectedItem.progress ?? 50;
        await apiRequest(`/api/tasks/${selectedItem.id}`, {
          method: 'PUT',
          body: {
            dueDate: modalDate,
            status: modalStatus,
            progress: nextProg,
          },
        });
        onNotify(`Updated task ${selectedItem.ref} deadline (${formatDate(modalDate)}).`);
      } else if (selectedItem.kind === 'milestone') {
        await apiRequest(`/api/projects/${selectedItem.id}`, {
          method: 'PUT',
          body: {
            dueDate: modalDate,
            status: modalStatus,
          },
        });
        onNotify(`Updated project milestone ${selectedItem.ref} (${formatDate(modalDate)}).`);
      } else if (selectedItem.kind === 'agenda') {
        const nextIso = `${modalDate}${selectedItem.timeSuffix || 'T09:00:00'}`;
        await apiRequest(`/api/agenda-events/${selectedItem.id}`, {
          method: 'PUT',
          body: { startAt: nextIso, endAt: nextIso },
        });
        onNotify(`Updated agenda event to ${formatDate(modalDate)}.`);
      }
      setSelectedItem(null);
      await onReload();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to save schedule update.', 'error');
    } finally {
      setModalSaving(false);
    }
  }

  function openQuickTaskModal(dateStr: string) {
    setQuickTaskDate(dateStr);
    setQtProjectId(projectFilter !== 'all' ? projectFilter : projects[0] ? String(projects[0].id) : '');
    setQtTitle('');
    setQtAssignee('');
    setQtPriority('medium');
  }

  async function handleQuickAddTask(e: FormEvent) {
    e.preventDefault();
    if (!quickTaskDate || !qtProjectId || !qtTitle.trim()) return;
    setQtSaving(true);
    try {
      await apiRequest(`/api/projects/${Number(qtProjectId)}/tasks`, {
        method: 'POST',
        body: {
          title: qtTitle.trim(),
          assigneeName: qtAssignee.trim(),
          priority: qtPriority,
          estimatedHours: 8,
          dueDate: quickTaskDate,
        },
      });
      onNotify(`Scheduled new task on ${formatDate(quickTaskDate)}.`);
      setQuickTaskDate(null);
      await onReload();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to create task.', 'error');
    } finally {
      setQtSaving(false);
    }
  }

  function handleExportSchedulePdf() {
    const periodHeading =
      viewMode === 'month'
        ? `${MONTH_NAMES[cursorDate.getMonth()]} ${cursorDate.getFullYear()}`
        : `Week of ${formatDate(visibleDays[0].dateStr)}`;
    const sorted = [...visibleSummary.visibleItems].sort((a, b) => a.dateStr.localeCompare(b.dateStr));
    exportTableToPdf({
      title: `Projects & Deadlines Schedule — ${periodHeading}`,
      subtitle: 'Project milestones, task deadlines, and agenda events',
      moduleLabel: 'Projects & Agenda',
      filename: `project-schedule-${cursorDate.getFullYear()}-${String(cursorDate.getMonth() + 1).padStart(2, '0')}`,
      orientation: 'landscape',
      metadata: [
        { label: 'View', value: viewMode === 'month' ? 'Monthly Grid' : 'Weekly Focus' },
        { label: 'Filter', value: kindFilter === 'all' ? 'All Items' : kindFilter },
      ],
      kpis: [
        { label: 'Milestones', value: String(visibleSummary.milestones), tone: 'accent' },
        { label: 'Task Deadlines', value: String(visibleSummary.tasks) },
        { label: 'Agenda Events', value: String(visibleSummary.agenda) },
        {
          label: 'Overdue Open',
          value: String(visibleSummary.overdue),
          tone: visibleSummary.overdue > 0 ? 'danger' : 'positive',
        },
      ],
      columns: [
        { header: 'Due Date', key: 'dateStr', minWidth: 24 },
        { header: 'Type', format: (r) => (r.kind === 'milestone' ? 'Milestone' : r.kind === 'task' ? 'Task' : 'Agenda'), minWidth: 22 },
        { header: 'Ref', key: 'ref', minWidth: 24 },
        { header: 'Title', key: 'title', minWidth: 54 },
        { header: 'Project / Context', key: 'subtitle', minWidth: 44 },
        { header: 'Progress', format: (r) => (r.progress !== undefined ? `${r.progress}%` : '—'), align: 'right', minWidth: 20 },
        { header: 'Status', format: (r) => r.status.replace(/_/g, ' '), minWidth: 22 },
      ],
      rows: sorted,
    });
    onNotify(`Exported ${sorted.length} scheduled item(s) to PDF.`);
  }

  const headerTitle =
    viewMode === 'month'
      ? `${MONTH_NAMES[cursorDate.getMonth()]} ${cursorDate.getFullYear()}`
      : `${formatDate(visibleDays[0].dateStr)} — ${formatDate(visibleDays[6].dateStr)}`;

  return (
    <div className="space-y-4">
      {/* Calendar Toolbar */}
      <div className="p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex items-center rounded-lg border border-zinc-200 dark:border-zinc-700 overflow-hidden">
            <button
              type="button"
              onClick={() => navigatePeriod(-1)}
              aria-label="Previous period"
              className="p-2 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={jumpToday}
              className="px-3 py-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-200 border-x border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 whitespace-nowrap"
            >
              Today
            </button>
            <button
              type="button"
              onClick={() => navigatePeriod(1)}
              aria-label="Next period"
              className="p-2 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <h3 className="text-base sm:text-lg font-semibold text-zinc-900 dark:text-zinc-100 whitespace-nowrap">
            {headerTitle}
          </h3>

          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-zinc-100 dark:bg-zinc-800">
            <button
              type="button"
              onClick={() => setViewMode('month')}
              className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap ${
                viewMode === 'month'
                  ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 shadow-xs'
                  : 'text-zinc-600 dark:text-zinc-400'
              }`}
            >
              Month
            </button>
            <button
              type="button"
              onClick={() => setViewMode('week')}
              className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap ${
                viewMode === 'week'
                  ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 shadow-xs'
                  : 'text-zinc-600 dark:text-zinc-400'
              }`}
            >
              Week
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-zinc-100 dark:bg-zinc-800">
            {(
              [
                { key: 'all', label: 'All' },
                { key: 'milestone', label: 'Milestones' },
                { key: 'task', label: 'Tasks' },
                ...(showAgendaEvents ? [{ key: 'agenda', label: 'Agenda' }] : []),
              ] as Array<{ key: CalendarFilterKind; label: string }>
            ).map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => setKindFilter(opt.key)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap ${
                  kindFilter === opt.key
                    ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 shadow-xs'
                    : 'text-zinc-600 dark:text-zinc-400'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <select
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
            aria-label="Filter by project"
            className="px-3 py-1.5 text-xs rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 max-w-[200px]"
          >
            <option value="all">All Projects ({projects.length})</option>
            {projects.map((pr) => (
              <option key={pr.id} value={pr.id}>
                {pr.ref} · {pr.title}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={handleExportSchedulePdf}
            className="px-3 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <FileDown className="w-3.5 h-3.5" />
            <span>Export PDF</span>
          </button>
        </div>
      </div>

      {/* Period Summary & Drag-and-Drop Guide */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-1 text-xs text-zinc-600 dark:text-zinc-400">
        <div className="flex flex-wrap items-center gap-5">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-orange-600 inline-block" />
            <span>Project Milestone ({visibleSummary.milestones})</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-blue-600 inline-block" />
            <span>Task Deadline ({visibleSummary.tasks})</span>
          </span>
          {showAgendaEvents && (
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-emerald-600 inline-block" />
              <span>Agenda Event ({visibleSummary.agenda})</span>
            </span>
          )}
          {visibleSummary.overdue > 0 && (
            <span className="font-mono tabular-nums text-red-700 dark:text-red-400 font-medium">
              {visibleSummary.overdue} overdue in view
            </span>
          )}
        </div>
        <span className="text-[11px] text-zinc-500">
          {canLogTime
            ? 'Drag any milestone, task, or event onto another day to reschedule.'
            : 'Click any item to inspect schedule details.'}
        </span>
      </div>

      <div className={`grid gap-5 items-start ${unscheduledItems.length > 0 ? 'grid-cols-1 xl:grid-cols-12' : 'grid-cols-1'}`}>
        {/* Calendar Grid */}
        <div
          className={`${
            unscheduledItems.length > 0 ? 'xl:col-span-9' : ''
          } rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden`}
        >
          {/* Weekday Headers */}
          <div className="grid grid-cols-7 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/80 dark:bg-zinc-950/60">
            {WEEKDAY_LABELS.map((day, idx) => (
              <div
                key={day}
                className={`py-2.5 px-3 text-xs font-medium text-zinc-500 dark:text-zinc-400 ${
                  idx < 6 ? 'border-r border-zinc-200/70 dark:border-zinc-800' : ''
                }`}
              >
                {day}
              </div>
            ))}
          </div>

          {/* Day Cells */}
          <div className="grid grid-cols-7">
            {visibleDays.map((cell, idx) => {
              const items = scheduledByDate.get(cell.dateStr) ?? [];
              const isToday = cell.dateStr === todayStr;
              const isDropActive = dragOverDate === cell.dateStr;
              const dayNum = Number(cell.dateStr.slice(8, 10));
              const isRightEdge = (idx + 1) % 7 === 0;
              const isLastRow = viewMode === 'week' || idx >= visibleDays.length - 7;

              return (
                <div
                  key={cell.dateStr}
                  onDragOver={(e) => handleDayDragOver(e, cell.dateStr)}
                  onDragLeave={() => {
                    if (dragOverDate === cell.dateStr) setDragOverDate(null);
                  }}
                  onDrop={(e) => handleDayDrop(e, cell.dateStr)}
                  className={`group p-2 flex flex-col gap-1.5 transition-colors ${
                    viewMode === 'week' ? 'min-h-[340px]' : 'min-h-[124px]'
                  } ${!isRightEdge ? 'border-r border-zinc-200/70 dark:border-zinc-800' : ''} ${
                    !isLastRow ? 'border-b border-zinc-200/70 dark:border-zinc-800' : ''
                  } ${
                    isDropActive
                      ? 'bg-orange-50/80 dark:bg-orange-950/30 ring-2 ring-inset ring-orange-500'
                      : !cell.inCurrentMonth && viewMode === 'month'
                        ? 'bg-zinc-50/60 dark:bg-zinc-950/40'
                        : 'bg-white dark:bg-zinc-900'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span
                      className={`inline-flex items-center justify-center text-xs font-mono tabular-nums ${
                        isToday
                          ? 'w-6 h-6 rounded-md bg-orange-700 text-white font-semibold'
                          : cell.inCurrentMonth || viewMode === 'week'
                            ? 'text-zinc-800 dark:text-zinc-200 font-medium'
                            : 'text-zinc-400 dark:text-zinc-600'
                      }`}
                    >
                      {dayNum}
                    </span>

                    {canWrite && projects.length > 0 && (
                      <button
                        type="button"
                        onClick={() => openQuickTaskModal(cell.dateStr)}
                        title={`Schedule task on ${formatDate(cell.dateStr)}`}
                        className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-0.5 rounded text-zinc-400 hover:text-orange-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-opacity"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="space-y-1.5 flex-1">
                    {items.map((item) => {
                      const draggable = canDragItem(item);
                      const isDone = item.status === 'done' || item.status === 'completed';
                      const isOverdue = !isDone && item.kind !== 'agenda' && item.dateStr < todayStr;
                      const isSaving = reschedulingUid === item.uid;

                      const cardStyle =
                        item.kind === 'milestone'
                          ? 'border-orange-200 dark:border-orange-900/70 bg-orange-50/90 dark:bg-orange-950/30 text-orange-950 dark:text-orange-100'
                          : item.kind === 'agenda'
                            ? 'border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/80 dark:bg-emerald-950/30 text-emerald-950 dark:text-emerald-100'
                            : isDone
                              ? 'border-zinc-200 dark:border-zinc-800 bg-zinc-100/80 dark:bg-zinc-800/60 text-zinc-500 dark:text-zinc-400 line-through'
                              : isOverdue
                                ? 'border-red-200 dark:border-red-900/80 bg-red-50/90 dark:bg-red-950/30 text-red-950 dark:text-red-100'
                                : 'border-blue-200 dark:border-blue-900/70 bg-blue-50/80 dark:bg-blue-950/30 text-blue-950 dark:text-blue-100';

                      return (
                        <div
                          key={item.uid}
                          draggable={draggable}
                          onDragStart={(e) => handleItemDragStart(e, item)}
                          onDragEnd={() => {
                            setDraggingItem(null);
                            setDragOverDate(null);
                          }}
                          onClick={() => openItemInspector(item)}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              openItemInspector(item);
                            }
                          }}
                          className={`rounded-md border px-2 py-1.5 text-[11px] leading-tight transition-opacity select-none ${cardStyle} ${
                            draggable ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'
                          } ${isSaving ? 'opacity-50' : ''}`}
                        >
                          <div className="flex items-start justify-between gap-1">
                            <div className="flex items-center gap-1 min-w-0 font-mono text-[10px] opacity-80">
                              {item.kind === 'milestone' ? (
                                <Flag className="w-3 h-3 shrink-0" />
                              ) : item.kind === 'agenda' ? (
                                <CalendarIcon className="w-3 h-3 shrink-0" />
                              ) : isDone ? (
                                <CheckCircle2 className="w-3 h-3 shrink-0" />
                              ) : (
                                <Clock className="w-3 h-3 shrink-0" />
                              )}
                              <span className="truncate">{item.ref}</span>
                            </div>
                            {draggable && (
                              <GripVertical className="w-3 h-3 shrink-0 opacity-40" aria-hidden="true" />
                            )}
                          </div>
                          <div className="mt-0.5 font-medium line-clamp-2">{item.title}</div>
                          {viewMode === 'week' && (
                            <div className="mt-1 text-[10px] opacity-75 truncate">
                              {item.subtitle}
                              {item.progress !== undefined ? ` · ${item.progress}%` : ''}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Unscheduled Deadlines Rail (drag onto calendar day to schedule) */}
        {unscheduledItems.length > 0 && (
          <div className="xl:col-span-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 space-y-3">
            <div>
              <h4 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 uppercase tracking-wider">
                Unscheduled ({unscheduledItems.length})
              </h4>
              <p className="text-[11px] text-zinc-500 mt-0.5">
                Drag an item onto any calendar date to set its deadline.
              </p>
            </div>
            <div className="space-y-2 max-h-[540px] overflow-y-auto pr-1">
              {unscheduledItems.map((item) => {
                const draggable = canDragItem(item);
                return (
                  <div
                    key={item.uid}
                    draggable={draggable}
                    onDragStart={(e) => handleItemDragStart(e, item)}
                    onDragEnd={() => {
                      setDraggingItem(null);
                      setDragOverDate(null);
                    }}
                    onClick={() => openItemInspector(item)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        openItemInspector(item);
                      }
                    }}
                    className={`p-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-950/60 hover:border-orange-500 transition-colors ${
                      draggable ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-zinc-500">
                      <span>{item.ref}</span>
                      <span className="capitalize">{item.kind}</span>
                    </div>
                    <div className="mt-1 text-xs font-medium text-zinc-900 dark:text-zinc-100">{item.title}</div>
                    <div className="mt-0.5 text-[11px] text-zinc-500 truncate">{item.subtitle}</div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Reschedule & Item Detail Modal */}
      <Modal
        open={Boolean(selectedItem)}
        onClose={() => setSelectedItem(null)}
        title={selectedItem ? `${selectedItem.ref} — ${selectedItem.title}` : ''}
        subtitle={selectedItem?.subtitle}
      >
        {selectedItem && (
          <form onSubmit={handleModalSave} className="space-y-4">
            <div className="p-3.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950/60 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-zinc-500">Item Type</span>
                <span className="font-medium capitalize text-zinc-900 dark:text-zinc-100">
                  {selectedItem.kind === 'milestone'
                    ? 'Project Milestone'
                    : selectedItem.kind === 'task'
                      ? 'Task Deadline'
                      : 'Shared Agenda Event'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-zinc-500">Current Status</span>
                <StatusText status={selectedItem.status} />
              </div>
              {selectedItem.progress !== undefined && (
                <div className="flex items-center justify-between">
                  <span className="text-zinc-500">Progress</span>
                  <span className="font-mono tabular-nums font-medium">{selectedItem.progress}%</span>
                </div>
              )}
              {selectedItem.budgetAmount !== undefined && (
                <div className="flex items-center justify-between">
                  <span className="text-zinc-500">Project Budget</span>
                  <span className="font-mono tabular-nums font-medium">
                    {formatCurrency(selectedItem.budgetAmount)}
                  </span>
                </div>
              )}
              {selectedItem.location && (
                <div className="flex items-center justify-between">
                  <span className="text-zinc-500">Location</span>
                  <span className="text-zinc-900 dark:text-zinc-100">{selectedItem.location}</span>
                </div>
              )}
            </div>

            {canDragItem(selectedItem) && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                      Scheduled Date
                    </label>
                    <input
                      type="date"
                      required
                      value={modalDate}
                      onChange={(e) => setModalDate(e.target.value)}
                      className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                    />
                  </div>
                  {selectedItem.kind !== 'agenda' && (
                    <div>
                      <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                        Status
                      </label>
                      <select
                        value={modalStatus}
                        onChange={(e) => setModalStatus(e.target.value)}
                        className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                      >
                        {selectedItem.kind === 'task' ? (
                          <>
                            <option value="todo">To Do</option>
                            <option value="in_progress">In Progress</option>
                            <option value="review">Review</option>
                            <option value="done">Done</option>
                          </>
                        ) : (
                          <>
                            <option value="draft">Draft</option>
                            <option value="active">Active</option>
                            <option value="on_hold">On Hold</option>
                            <option value="completed">Completed</option>
                          </>
                        )}
                      </select>
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="text-zinc-500">Quick shift:</span>
                  <button
                    type="button"
                    onClick={() => setModalDate((d) => addDays(d || todayStr, 1))}
                    className="px-2.5 py-1 rounded border border-zinc-300 dark:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-800"
                  >
                    +1 Day
                  </button>
                  <button
                    type="button"
                    onClick={() => setModalDate((d) => addDays(d || todayStr, 7))}
                    className="px-2.5 py-1 rounded border border-zinc-300 dark:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-800"
                  >
                    +1 Week
                  </button>
                  <button
                    type="button"
                    onClick={() => setModalDate(todayStr)}
                    className="px-2.5 py-1 rounded border border-zinc-300 dark:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-800"
                  >
                    Today
                  </button>
                </div>
              </>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              {selectedItem.projectId ? (
                <button
                  type="button"
                  onClick={() => {
                    const pid = selectedItem.projectId!;
                    setSelectedItem(null);
                    onJumpToProject(pid);
                  }}
                  className="px-3.5 py-2 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800"
                >
                  Open in Projects & Tasks
                </button>
              ) : (
                <span />
              )}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedItem(null)}
                  className="px-4 py-2 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs font-medium"
                >
                  Close
                </button>
                {canDragItem(selectedItem) && (
                  <button
                    type="submit"
                    disabled={modalSaving}
                    className="px-4 py-2 rounded-lg bg-orange-700 hover:bg-orange-800 disabled:opacity-60 text-white text-xs font-medium"
                  >
                    {modalSaving ? 'Saving...' : 'Save Schedule'}
                  </button>
                )}
              </div>
            </div>
          </form>
        )}
      </Modal>

      {/* Quick Schedule Task Modal */}
      <Modal
        open={Boolean(quickTaskDate)}
        onClose={() => setQuickTaskDate(null)}
        title={quickTaskDate ? `Schedule Task Deadline — ${formatDate(quickTaskDate)}` : 'Schedule Task'}
      >
        <form onSubmit={handleQuickAddTask} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">Project</label>
            <select
              required
              value={qtProjectId}
              onChange={(e) => setQtProjectId(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.ref} · {p.title}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">Task Title</label>
            <input
              type="text"
              required
              value={qtTitle}
              onChange={(e) => setQtTitle(e.target.value)}
              placeholder="Deliverable or milestone task"
              className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">Assignee</label>
              <input
                type="text"
                value={qtAssignee}
                onChange={(e) => setQtAssignee(e.target.value)}
                placeholder="Team Lead"
                className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">Priority</label>
              <select
                value={qtPriority}
                onChange={(e) => setQtPriority(e.target.value as 'low' | 'medium' | 'high')}
                className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
              </select>
            </div>
          </div>
          <div className="flex items-center justify-between pt-2">
            {onQuickAddAgendaOnDate && quickTaskDate ? (
              <button
                type="button"
                onClick={() => {
                  const dt = quickTaskDate;
                  setQuickTaskDate(null);
                  onQuickAddAgendaOnDate(dt);
                }}
                className="text-xs font-medium text-orange-700 dark:text-orange-400 hover:underline"
              >
                Or add Shared Agenda event
              </button>
            ) : (
              <span />
            )}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setQuickTaskDate(null)}
                className="px-4 py-2 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={qtSaving}
                className="px-4 py-2 rounded-lg bg-orange-700 hover:bg-orange-800 disabled:opacity-60 text-white text-xs font-medium"
              >
                {qtSaving ? 'Scheduling...' : 'Add Task Deadline'}
              </button>
            </div>
          </div>
        </form>
      </Modal>
    </div>
  );
}

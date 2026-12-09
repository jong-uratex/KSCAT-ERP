export type DateRangePreset = 'all' | 'today' | 'week' | 'month' | 'custom';

export interface DateRangeValue {
  dateFrom: string;
  dateTo: string;
}

export function getLocalIsoDate(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getPresetDateBounds(
  preset: DateRangePreset,
  referenceDate: Date = new Date(),
): DateRangeValue {
  if (preset === 'all' || preset === 'custom') {
    return { dateFrom: '', dateTo: '' };
  }

  const base = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate(),
  );

  if (preset === 'today') {
    const iso = getLocalIsoDate(base);
    return { dateFrom: iso, dateTo: iso };
  }

  if (preset === 'week') {
    // Monday-to-Sunday calendar week in local time
    const dayOfWeek = base.getDay();
    const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
    const monday = new Date(base);
    monday.setDate(base.getDate() + diffToMonday);
    const sunday = new Date(monday);
    sunday.setDate(monday.getDate() + 6);
    return {
      dateFrom: getLocalIsoDate(monday),
      dateTo: getLocalIsoDate(sunday),
    };
  }

  // 'month'
  const firstDay = new Date(base.getFullYear(), base.getMonth(), 1);
  const lastDay = new Date(base.getFullYear(), base.getMonth() + 1, 0);
  return {
    dateFrom: getLocalIsoDate(firstDay),
    dateTo: getLocalIsoDate(lastDay),
  };
}

export function extractIsoDatePart(value?: string | null): string {
  if (!value) return '';
  const trimmed = String(value).trim();
  if (!trimmed) return '';
  const leadingIso = /^(\d{4}-\d{2}-\d{2})/.exec(trimmed);
  if (leadingIso) {
    return leadingIso[1];
  }
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    return '';
  }
  return getLocalIsoDate(parsed);
}

export function matchesDateRange(
  value: string | null | undefined,
  dateFrom: string,
  dateTo: string,
): boolean {
  if (!dateFrom && !dateTo) return true;
  const iso = extractIsoDatePart(value);
  if (!iso) return false;
  if (dateFrom && iso < dateFrom) return false;
  if (dateTo && iso > dateTo) return false;
  return true;
}

export function matchesAnyDateInRange(
  values: Array<string | null | undefined>,
  dateFrom: string,
  dateTo: string,
): boolean {
  if (!dateFrom && !dateTo) return true;
  return values.some((val) => matchesDateRange(val, dateFrom, dateTo));
}

export function overlapsDateRange(
  startValue: string | null | undefined,
  endValue: string | null | undefined,
  dateFrom: string,
  dateTo: string,
): boolean {
  if (!dateFrom && !dateTo) return true;
  const startIso = extractIsoDatePart(startValue);
  const endIso = extractIsoDatePart(endValue);
  if (!startIso && !endIso) return false;
  if (!startIso || !endIso) {
    return matchesDateRange(startIso || endIso, dateFrom, dateTo);
  }
  const rangeStart = startIso <= endIso ? startIso : endIso;
  const rangeEnd = startIso <= endIso ? endIso : startIso;
  const effFrom = dateFrom || '0000-01-01';
  const effTo = dateTo || '9999-12-31';
  return rangeEnd >= effFrom && rangeStart <= effTo;
}

export function inferDatePreset(
  dateFrom: string,
  dateTo: string,
  referenceDate: Date = new Date(),
): DateRangePreset {
  if (!dateFrom && !dateTo) return 'all';
  for (const candidate of ['today', 'week', 'month'] as const) {
    const bounds = getPresetDateBounds(candidate, referenceDate);
    if (bounds.dateFrom === dateFrom && bounds.dateTo === dateTo) {
      return candidate;
    }
  }
  return 'custom';
}

export function formatDateRangeLabel(dateFrom: string, dateTo: string): string {
  if (!dateFrom && !dateTo) return 'All dates';
  if (dateFrom && dateTo) {
    return dateFrom === dateTo ? dateFrom : `${dateFrom} → ${dateTo}`;
  }
  if (dateFrom) return `From ${dateFrom}`;
  return `Up to ${dateTo}`;
}

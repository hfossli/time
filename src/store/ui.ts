/** View state: which view, which date, dialogs, preferences (persisted to localStorage). */

import type { Entry, Note } from '../../shared/types.ts';
import {
  currentPeriod,
  type DayRange,
  monthRange,
  periodAround,
  periodKind,
  shiftRange,
  yearRange,
} from '../lib/period.ts';
import {
  addDays,
  type CalendarUnit,
  dayKey,
  fromDayKey,
  localeWeekStart,
  rangeOf,
  type Range,
  shift,
  startOfDay,
} from '../lib/time.ts';
import { type ColumnKey, COLUMNS, DEFAULT_SORT, type SortState } from '../lib/table.ts';
import type { ReportColumnKey } from '../lib/report.ts';
import type { Slot } from '../lib/track.ts';
import { isTheme, nextTheme, type Theme } from '../lib/theme.ts';
import { createStore } from './createStore.ts';
import { blockedByPast } from './past.ts';
import { leaveTrail } from './trail.ts';

export type ViewKind = 'month' | 'week' | 'day' | 'table' | 'reports';
export type { Theme } from '../lib/theme.ts';

/** What the track dialog opens with: new time on some days, an existing entry, or an existing note. */
export type TrackInit =
  | {
      kind: 'new';
      slots: Slot[];
      mode?: 'entry' | 'note';
      /** What the time is for, e.g. from a calendar event (instead of what was used last). */
      prefill?: { description: string; projectId: string | null };
    }
  | { kind: 'entry'; entry: Entry; mode?: 'entry' | 'note' }
  /** Several entries edited together (none running): each keeps its own day and times. */
  | { kind: 'entries'; entries: Entry[] }
  | { kind: 'note'; note: Note };

export type DialogPlace = 'center' | 'left' | 'right';

export type Dialog =
  | {
      kind: 'track';
      init: TrackInit;
      /** The side the dialog opens on, to leave what it's about in view (see `placeAwayFrom`). */
      place?: DialogPlace;
    }
  | { kind: 'project'; projectId: string | null }
  | { kind: 'calendar'; calendarId: string | null }
  | { kind: 'palette' }
  | { kind: 'shortcuts' }
  /** The period picker for the table's or the report's period (opened from the title). */
  | { kind: 'period'; target: 'table' | 'reports' }
  | null;

export interface UiState {
  view: ViewKind;
  date: Date;
  /**
   * The days the table shows, picked in the period picker from its title (this year to begin with);
   * `null` for all time.
   */
  tableRange: DayRange | null;
  /** Which column the table is sorted by. */
  tableSort: SortState;
  /** Table columns hidden from view (and from copy / CSV). */
  tableHidden: ColumnKey[];
  /** The days the Reports view covers (a month by default). */
  reportRange: DayRange;
  /** Report table columns hidden from view (and from copy / CSV). */
  reportHidden: ReportColumnKey[];
  theme: Theme;
  /** Projects switched off in the sidebar (ids; `''` for time without a project). */
  hiddenProjects: string[];
  weekStartsOn: number;
  dialog: Dialog;
  /** Increments whenever a dialog opens, so it starts fresh. */
  dialogKey: number;
}

const PREFS_KEY = 'time.prefs.v1';
type Prefs = Pick<
  UiState,
  'view' | 'tableSort' | 'tableHidden' | 'reportHidden' | 'theme' | 'hiddenProjects'
> & {
  /** The table's period. A whole week, month, quarter or year comes back as the current one. */
  tablePeriod?: DayRange | 'all';
  /** Explicit choice; otherwise the browser locale decides. */
  weekStartsOn?: number;
};

function loadPrefs(): Partial<Prefs> {
  try {
    return JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}') as Partial<Prefs>;
  } catch {
    return {};
  }
}

const prefs = loadPrefs();
const thisMonth = () => monthRange(new Date().getFullYear(), new Date().getMonth());
const thisYear = () => yearRange(new Date().getFullYear());
const weekStart = prefs.weekStartsOn ?? localeWeekStart();

/** The table's period at start: this year, or the kind of period picked last time (now). */
function restoreTablePeriod(saved: DayRange | 'all' | undefined): DayRange | null {
  if (saved === 'all') return null;
  if (typeof saved?.from !== 'string' || typeof saved.to !== 'string') return thisYear();
  if (periodKind(saved, weekStart) === 'custom') return saved;
  return periodAround(saved, new Date(), weekStart);
}

export const ui = createStore<UiState>({
  view: prefs.view ?? 'week',
  date: startOfDay(new Date()),
  tableRange: restoreTablePeriod(prefs.tablePeriod),
  tableSort: prefs.tableSort ?? DEFAULT_SORT,
  tableHidden: prefs.tableHidden ?? [],
  reportRange: thisMonth(),
  reportHidden: prefs.reportHidden ?? [],
  theme: isTheme(prefs.theme)
    ? prefs.theme
    : matchMedia('(prefers-color-scheme: light)').matches
      ? 'light'
      : 'dark',
  hiddenProjects: prefs.hiddenProjects ?? [],
  weekStartsOn: weekStart,
  dialog: null,
  dialogKey: 0,
});

let weekStartChosen = prefs.weekStartsOn !== undefined;

ui.subscribe(() => {
  const {
    view,
    tableRange,
    tableSort,
    tableHidden,
    reportHidden,
    theme,
    hiddenProjects,
    weekStartsOn,
  } = ui.get();
  const saved: Prefs = {
    view,
    tablePeriod: tableRange ?? 'all',
    tableSort,
    tableHidden,
    reportHidden,
    theme,
    hiddenProjects,
  };
  if (weekStartChosen) saved.weekStartsOn = weekStartsOn;
  localStorage.setItem(PREFS_KEY, JSON.stringify(saved));
});

export function setWeekStart(day: number): void {
  weekStartChosen = true;
  ui.set({ weekStartsOn: day });
}

export const useUi = ui.use;

/**
 * Unit the date navigation steps by in the calendar views; `null` for Reports and the table, which
 * show a period of days that steps by its own kind (see `step`).
 */
export function navUnit(s: Pick<UiState, 'view'>): CalendarUnit | null {
  return s.view === 'table' || s.view === 'reports' ? null : s.view;
}

/** The period of days Reports or the table shows (`null` elsewhere, and for the table's all time). */
export function dayPeriod(
  s: Pick<UiState, 'view'> & { reportRange?: DayRange; tableRange?: DayRange | null },
): DayRange | null {
  if (s.view === 'reports') return s.reportRange ?? null;
  if (s.view === 'table') return s.tableRange ?? null;
  return null;
}

export function visibleRange(
  s: Pick<UiState, 'view' | 'date' | 'weekStartsOn'> & {
    reportRange?: DayRange;
    tableRange?: DayRange | null;
  },
): Range | null {
  const period = dayPeriod(s);
  if (period) return { from: fromDayKey(period.from), to: addDays(fromDayKey(period.to), 1) };
  const unit = navUnit(s);
  return unit ? rangeOf(unit, s.date, s.weekStartsOn) : null;
}

const contains = (r: DayRange, d: Date) => dayKey(d) >= r.from && dayKey(d) <= r.to;

/**
 * Shows a period of days in the table (`null`: all time). The calendar views follow to its first day
 * unless the date they show is in it.
 */
export function setTableRange(tableRange: DayRange | null): void {
  const s = ui.get();
  if (tableRange && !contains(tableRange, s.date))
    ui.set({ tableRange, date: fromDayKey(tableRange.from) });
  else ui.set({ tableRange });
}

/** What the period picker opens with: the table's period (all time: this year). */
export const tableDays = (s: UiState): DayRange => s.tableRange ?? thisYear();

/** Shows `date` in the calendar views; the table's period follows when the date is outside it. */
export function goToDate(date: Date): void {
  const s = ui.get();
  if (s.tableRange && !contains(s.tableRange, date))
    ui.set({ date, tableRange: periodAround(s.tableRange, date, s.weekStartsOn) });
  else ui.set({ date });
}

/** Sets the report period; the calendar views follow to its first day. */
export function setReportRange(reportRange: DayRange): void {
  ui.set({ reportRange, date: fromDayKey(reportRange.from) });
}

export function step(n: number): void {
  const s = ui.get();
  if (s.view === 'reports') return setReportRange(shiftRange(s.reportRange, n, s.weekStartsOn));
  if (s.view === 'table') {
    if (s.tableRange) setTableRange(shiftRange(s.tableRange, n, s.weekStartsOn));
    return;
  }
  const unit = navUnit(s);
  if (unit) ui.set({ date: shift(unit, s.date, n) });
}

export function goToday(): void {
  const s = ui.get();
  const today = startOfDay(new Date());
  if (s.view === 'reports') {
    const kind = periodKind(s.reportRange, s.weekStartsOn);
    return setReportRange(currentPeriod(kind, today, s.weekStartsOn));
  }
  if (s.view === 'table' && s.tableRange)
    return ui.set({ date: today, tableRange: periodAround(s.tableRange, today, s.weekStartsOn) });
  ui.set({ date: today });
}

/** Wider views a calendar view zooms out to. */
const WIDER: Partial<Record<ViewKind, ViewKind[]>> = { day: ['week', 'month'], week: ['month'] };
/** Pixels per hour in the hour grid (TimeGrid), to tell which hours the day view shows. */
const HOUR_PX = 56;

/** The days (and hours, from the day view) in view, for the trail a zoom out leaves. */
function zoomOutTrail(s: UiState): void {
  const range = visibleRange(s);
  if (!range) return;
  const days: string[] = [];
  for (let d = range.from; d < range.to; d = addDays(d, 1)) days.push(dayKey(d));
  const scroll = s.view === 'day' ? document.querySelector('.view .tg-scroll') : null;
  const hours = scroll
    ? {
        from: (scroll.scrollTop / HOUR_PX) * 60,
        to: ((scroll.scrollTop + scroll.clientHeight) / HOUR_PX) * 60,
      }
    : null;
  leaveTrail(days, hours);
}

/**
 * Switching to Reports from a calendar date outside the report period shows that date's month; to the
 * table, the period of the same kind around that date.
 */
export function setView(view: ViewKind): void {
  const s = ui.get();
  if (WIDER[s.view]?.includes(view)) zoomOutTrail(s);
  if (view === 'reports' && !contains(s.reportRange, s.date))
    return ui.set({ view, reportRange: monthRange(s.date.getFullYear(), s.date.getMonth()) });
  if (view === 'table' && s.tableRange && !contains(s.tableRange, s.date))
    return ui.set({ view, tableRange: periodAround(s.tableRange, s.date, s.weekStartsOn) });
  ui.set({ view });
}
export function openDialog(dialog: Dialog): void {
  // Tracking and editing wait while the Changes panel shows an earlier version.
  if ((dialog?.kind === 'track' || dialog?.kind === 'project') && blockedByPast()) return;
  ui.set((s) => ({ dialog, dialogKey: s.dialogKey + 1 }));
}
export const closeDialog = () => ui.set({ dialog: null });
/** Steps to the next theme (dark → light → green → dark). */
export const toggleTheme = () => ui.set((s) => ({ theme: nextTheme(s.theme) }));
export const setTheme = (theme: Theme) => ui.set({ theme });

/** Hides or shows a table column (at least one stays visible). */
export const toggleTableColumn = (key: ColumnKey) =>
  setTableColumn(key, ui.get().tableHidden.includes(key));

export function setTableColumn(key: ColumnKey, shown: boolean): void {
  const hidden = ui.get().tableHidden;
  if (shown) return ui.set({ tableHidden: hidden.filter((k) => k !== key) });
  if (hidden.includes(key) || hidden.length >= COLUMNS.length - 1) return; // keep one
  ui.set({ tableHidden: [...hidden, key] });
}

/** Hides or shows a column of the Report tables. */
export function setReportColumn(key: ReportColumnKey, shown: boolean): void {
  const hidden = ui.get().reportHidden;
  if (shown) return ui.set({ reportHidden: hidden.filter((k) => k !== key) });
  if (!hidden.includes(key)) ui.set({ reportHidden: [...hidden, key] });
}

/** Switches a project on or off in the sidebar (`''` = time without a project). */
export function setProjectShown(key: string, shown: boolean): void {
  const hidden = ui.get().hiddenProjects;
  if (shown) return ui.set({ hiddenProjects: hidden.filter((k) => k !== key) });
  if (!hidden.includes(key)) ui.set({ hiddenProjects: [...hidden, key] });
}

export const toggleProject = (key: string) =>
  setProjectShown(key, ui.get().hiddenProjects.includes(key));

export const showAllProjects = () => ui.set({ hiddenProjects: [] });

/** Shows only `key` of `keys` — or everything again when it already is the only one shown. */
export function showOnlyProject(key: string, keys: readonly string[]): void {
  const others = keys.filter((k) => k !== key);
  const alone = others.every((k) => ui.get().hiddenProjects.includes(k));
  ui.set({ hiddenProjects: alone && !ui.get().hiddenProjects.includes(key) ? [] : others });
}

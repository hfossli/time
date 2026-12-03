/** View state: which view, which date, dialogs, preferences (persisted to localStorage). */

import type { Entry, Note } from '../../shared/types.ts';
import { currentPeriod, type DayRange, monthRange, periodKind, shiftRange } from '../lib/period.ts';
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
import type { Slot } from '../lib/track.ts';
import { createStore } from './createStore.ts';
import { blockedByPast } from './past.ts';
import { leaveTrail } from './trail.ts';

export type ViewKind = 'month' | 'week' | 'day' | 'table' | 'reports';
/** What the table shows: a day/week/month/year around `date`, everything, or `tableRange`. */
export type TableUnit = CalendarUnit | 'all' | 'custom';
export type Theme = 'dark' | 'light';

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
  | { kind: 'table-range' }
  | null;

export interface UiState {
  view: ViewKind;
  date: Date;
  tableUnit: TableUnit;
  /** The days the table shows when `tableUnit` is `custom` (picked in the period picker). */
  tableRange: DayRange;
  /** Which column the table is sorted by. */
  tableSort: SortState;
  /** Table columns hidden from view (and from copy / CSV). */
  tableHidden: ColumnKey[];
  /** The days the Reports view covers (a month by default). */
  reportRange: DayRange;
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
  'view' | 'tableUnit' | 'tableRange' | 'tableSort' | 'tableHidden' | 'theme' | 'hiddenProjects'
> & {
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

export const ui = createStore<UiState>({
  view: prefs.view ?? 'week',
  date: startOfDay(new Date()),
  tableUnit:
    prefs.tableUnit === 'custom' && !prefs.tableRange ? 'month' : (prefs.tableUnit ?? 'month'),
  tableRange: prefs.tableRange ?? thisMonth(),
  tableSort: prefs.tableSort ?? DEFAULT_SORT,
  tableHidden: prefs.tableHidden ?? [],
  reportRange: thisMonth(),
  theme: prefs.theme ?? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'),
  hiddenProjects: prefs.hiddenProjects ?? [],
  weekStartsOn: prefs.weekStartsOn ?? localeWeekStart(),
  dialog: null,
  dialogKey: 0,
});

let weekStartChosen = prefs.weekStartsOn !== undefined;

ui.subscribe(() => {
  const {
    view,
    tableUnit,
    tableRange,
    tableSort,
    tableHidden,
    theme,
    hiddenProjects,
    weekStartsOn,
  } = ui.get();
  const saved: Prefs = {
    view,
    tableUnit,
    tableRange,
    tableSort,
    tableHidden,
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
 * Unit the date navigation steps by in the current view; `null` when showing everything, or a period
 * of days (Reports, the table's custom range) that steps by its own kind (see `step`).
 */
export function navUnit(s: Pick<UiState, 'view' | 'tableUnit'>): CalendarUnit | null {
  if (s.view === 'table')
    return s.tableUnit === 'all' || s.tableUnit === 'custom' ? null : s.tableUnit;
  if (s.view === 'reports') return null;
  return s.view;
}

/** The period of days the view shows when it isn't a calendar unit: Reports, or a custom table range. */
export function dayPeriod(
  s: Pick<UiState, 'view' | 'tableUnit'> & { reportRange?: DayRange; tableRange?: DayRange },
): DayRange | null {
  if (s.view === 'reports') return s.reportRange ?? null;
  if (s.view === 'table' && s.tableUnit === 'custom') return s.tableRange ?? null;
  return null;
}

export function visibleRange(
  s: Pick<UiState, 'view' | 'tableUnit' | 'date' | 'weekStartsOn'> & {
    reportRange?: DayRange;
    tableRange?: DayRange;
  },
): Range | null {
  const period = dayPeriod(s);
  if (period) return { from: fromDayKey(period.from), to: addDays(fromDayKey(period.to), 1) };
  const unit = navUnit(s);
  return unit ? rangeOf(unit, s.date, s.weekStartsOn) : null;
}

/**
 * Shows a period of days in the table. A whole week, month or year becomes that unit (so the
 * Week/Month/Year buttons say what's shown); anything else is a custom range.
 */
export function setTableRange(range: DayRange): void {
  const s = ui.get();
  const date = fromDayKey(range.from);
  const kind = periodKind(range, s.weekStartsOn);
  if (kind === 'week' || kind === 'month' || kind === 'year') ui.set({ tableUnit: kind, date });
  else ui.set({ tableUnit: 'custom', tableRange: range, date });
}

/** What the table shows right now as days (everything: this month), for the period picker. */
export function tableDays(s: UiState): DayRange {
  const range = visibleRange({ ...s, view: 'table' });
  if (!range) return thisMonth();
  return { from: dayKey(range.from), to: dayKey(addDays(range.to, -1)) };
}

/** Sets the report period; the calendar views follow to its first day. */
export function setReportRange(reportRange: DayRange): void {
  ui.set({ reportRange, date: fromDayKey(reportRange.from) });
}

export function step(n: number): void {
  const s = ui.get();
  if (s.view === 'reports') return setReportRange(shiftRange(s.reportRange, n, s.weekStartsOn));
  if (s.view === 'table' && s.tableUnit === 'custom')
    return setTableRange(shiftRange(s.tableRange, n, s.weekStartsOn));
  const unit = navUnit(s);
  if (unit) ui.set({ date: shift(unit, s.date, n) });
}

export function goToday(): void {
  const s = ui.get();
  if (s.view === 'table' && s.tableUnit === 'custom') {
    const kind = periodKind(s.tableRange, s.weekStartsOn);
    return setTableRange(currentPeriod(kind, new Date(), s.weekStartsOn));
  }
  if (s.view !== 'reports') return ui.set({ date: startOfDay(new Date()) });
  const kind = periodKind(s.reportRange, s.weekStartsOn);
  setReportRange(currentPeriod(kind, new Date(), s.weekStartsOn));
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

/** Switching to Reports from a calendar date outside the report period shows that date's month. */
export function setView(view: ViewKind): void {
  const s = ui.get();
  if (WIDER[s.view]?.includes(view)) zoomOutTrail(s);
  const day = dayKey(s.date);
  if (view === 'reports' && (day < s.reportRange.from || day > s.reportRange.to))
    return ui.set({ view, reportRange: monthRange(s.date.getFullYear(), s.date.getMonth()) });
  ui.set({ view });
}
export function openDialog(dialog: Dialog): void {
  // Tracking and editing wait while the Changes panel shows an earlier version.
  if ((dialog?.kind === 'track' || dialog?.kind === 'project') && blockedByPast()) return;
  ui.set((s) => ({ dialog, dialogKey: s.dialogKey + 1 }));
}
export const closeDialog = () => ui.set({ dialog: null });
export const toggleTheme = () => ui.set((s) => ({ theme: s.theme === 'dark' ? 'light' : 'dark' }));

/** Hides or shows a table column (at least one stays visible). */
export const toggleTableColumn = (key: ColumnKey) =>
  setTableColumn(key, ui.get().tableHidden.includes(key));

export function setTableColumn(key: ColumnKey, shown: boolean): void {
  const hidden = ui.get().tableHidden;
  if (shown) return ui.set({ tableHidden: hidden.filter((k) => k !== key) });
  if (hidden.includes(key) || hidden.length >= COLUMNS.length - 1) return; // keep one
  ui.set({ tableHidden: [...hidden, key] });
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

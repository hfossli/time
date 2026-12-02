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
import { DEFAULT_SORT, type SortState } from '../lib/table.ts';
import type { Slot } from '../lib/track.ts';
import { createStore } from './createStore.ts';
import { blockedByPast } from './past.ts';

export type ViewKind = 'month' | 'week' | 'day' | 'table' | 'reports';
export type TableUnit = CalendarUnit | 'all';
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

export type Dialog =
  | { kind: 'track'; init: TrackInit }
  | { kind: 'project'; projectId: string | null }
  | { kind: 'calendar'; calendarId: string | null }
  | { kind: 'palette' }
  | { kind: 'shortcuts' }
  | null;

export interface UiState {
  view: ViewKind;
  date: Date;
  tableUnit: TableUnit;
  /** Which column the table is sorted by. */
  tableSort: SortState;
  /** The days the Reports view covers (a month by default). */
  reportRange: DayRange;
  theme: Theme;
  projectFilter: string | null;
  weekStartsOn: number;
  dialog: Dialog;
  /** Increments whenever a dialog opens, so it starts fresh. */
  dialogKey: number;
}

const PREFS_KEY = 'time.prefs.v1';
type Prefs = Pick<UiState, 'view' | 'tableUnit' | 'tableSort' | 'theme' | 'projectFilter'> & {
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

export const ui = createStore<UiState>({
  view: prefs.view ?? 'week',
  date: startOfDay(new Date()),
  tableUnit: prefs.tableUnit ?? 'month',
  tableSort: prefs.tableSort ?? DEFAULT_SORT,
  reportRange: monthRange(new Date().getFullYear(), new Date().getMonth()),
  theme: prefs.theme ?? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'),
  projectFilter: prefs.projectFilter ?? null,
  weekStartsOn: prefs.weekStartsOn ?? localeWeekStart(),
  dialog: null,
  dialogKey: 0,
});

let weekStartChosen = prefs.weekStartsOn !== undefined;

ui.subscribe(() => {
  const { view, tableUnit, tableSort, theme, projectFilter, weekStartsOn } = ui.get();
  const saved: Prefs = { view, tableUnit, tableSort, theme, projectFilter };
  if (weekStartChosen) saved.weekStartsOn = weekStartsOn;
  localStorage.setItem(PREFS_KEY, JSON.stringify(saved));
});

export function setWeekStart(day: number): void {
  weekStartChosen = true;
  ui.set({ weekStartsOn: day });
}

export const useUi = ui.use;

/** Unit the date navigation steps by in the current view; `null` when showing everything. */
export function navUnit(s: Pick<UiState, 'view' | 'tableUnit'>): CalendarUnit | null {
  if (s.view === 'table') return s.tableUnit === 'all' ? null : s.tableUnit;
  if (s.view === 'reports') return null; // reports step by their own period (see `step`)
  return s.view;
}

export function visibleRange(
  s: Pick<UiState, 'view' | 'tableUnit' | 'date' | 'weekStartsOn'> & { reportRange?: DayRange },
): Range | null {
  if (s.view === 'reports' && s.reportRange)
    return {
      from: fromDayKey(s.reportRange.from),
      to: addDays(fromDayKey(s.reportRange.to), 1),
    };
  const unit = navUnit(s);
  return unit ? rangeOf(unit, s.date, s.weekStartsOn) : null;
}

/** Sets the report period; the calendar views follow to its first day. */
export function setReportRange(reportRange: DayRange): void {
  ui.set({ reportRange, date: fromDayKey(reportRange.from) });
}

export function step(n: number): void {
  const s = ui.get();
  if (s.view === 'reports') return setReportRange(shiftRange(s.reportRange, n, s.weekStartsOn));
  const unit = navUnit(s);
  if (unit) ui.set({ date: shift(unit, s.date, n) });
}

export function goToday(): void {
  const s = ui.get();
  if (s.view !== 'reports') return ui.set({ date: startOfDay(new Date()) });
  const kind = periodKind(s.reportRange, s.weekStartsOn);
  setReportRange(currentPeriod(kind, new Date(), s.weekStartsOn));
}

/** Switching to Reports from a calendar date outside the report period shows that date's month. */
export function setView(view: ViewKind): void {
  const s = ui.get();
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

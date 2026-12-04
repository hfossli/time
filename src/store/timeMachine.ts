/**
 * The Changes panel, a time machine over the change log (server/journal.ts): the log, a position in
 * it, and the data as it was there — which every view shows (past.ts) while entries pop in and out.
 */

import type { HistoryEvent } from '../../shared/types.ts';
import { eventDays, moveThrough, movedItems, restoreChange } from '../lib/history.ts';
import { monthRange } from '../lib/period.ts';
import { fromDayKey } from '../lib/time.ts';
import { type MovedItems, popOut } from '../views/changeAnimations.ts';
import { api } from './api.ts';
import { confirmAction } from './confirm.ts';
import { createStore } from './createStore.ts';
import { commit, type DataState, getData, onSaved, toState, whenSaved } from './data.ts';
import { showPast } from './past.ts';
import { toast } from './toasts.ts';
import { goToDate, setReportRange, ui, visibleRange } from './ui.ts';

export interface TimeMachineState {
  open: boolean;
  status: 'loading' | 'ready' | 'error';
  error: string | null;
  events: HistoryEvent[];
  /** How many events are applied: 0 is before the first, `events.length` is now. */
  position: number;
  /** The data at `position`. */
  state: DataState | null;
  playing: boolean;
  /** What the last move changed, for the pop animations (a new object per move). */
  moved: MovedItems | null;
}

const CLOSED: TimeMachineState = {
  open: false,
  status: 'loading',
  error: null,
  events: [],
  position: 0,
  state: null,
  playing: false,
  moved: null,
};

export const timeMachine = createStore<TimeMachineState>(CLOSED);
export const useTimeMachine = timeMachine.use;

/** Time per step while playing: long enough for the pops to land. */
export const PLAY_MS = 700;

let loads = 0;
let playTimer: ReturnType<typeof setTimeout> | undefined;

export function openChanges(): void {
  if (timeMachine.get().open) return;
  timeMachine.set({ ...CLOSED, open: true });
  void load();
}

export function closeChanges(): void {
  clearTimeout(playTimer);
  loads++;
  showPast(null);
  timeMachine.set(CLOSED);
}

export const toggleChanges = () => (timeMachine.get().open ? closeChanges() : openChanges());

/** Loads the log (once pending saves are in) and goes to now. */
async function load(): Promise<void> {
  const id = ++loads;
  try {
    await whenSaved();
    const history = await api.history();
    if (id !== loads) return;
    const state = toState(history.snapshot);
    showPast(null);
    timeMachine.set({
      status: 'ready',
      error: null,
      events: history.events,
      position: history.events.length,
      state,
      moved: null,
    });
  } catch (error) {
    if (id === loads)
      timeMachine.set({
        status: 'error',
        error: error instanceof Error ? error.message : String(error),
      });
  }
}

// Changes made at "now" while the panel is open (or a restore) land at the end of the log.
onSaved(() => {
  if (timeMachine.get().open) void load();
});

export const backToNow = () => {
  pause();
  moveTo(timeMachine.get().events.length);
};

/**
 * Shows the data after the first `target` events. `follow` brings the view to the days the change
 * touched when they're out of sight; `animate` pops entries in and out.
 */
export function moveTo(target: number, { follow = true, animate = true } = {}): void {
  const s = timeMachine.get();
  if (s.status !== 'ready' || !s.state) return;
  const position = Math.max(0, Math.min(s.events.length, Math.round(target)));
  if (position === s.position) return;
  const state = moveThrough(s.state, s.events, s.position, position);
  const moved = movedItems(s.state, state, s.events, s.position, position);
  // Leaving elements shrink where they are — unless the whole page slides to other days.
  const slides = follow && followChange(s.events, s.position, position);
  if (animate && !slides) popOut(moved);
  timeMachine.set({ position, state, moved: animate ? moved : null });
  showPast(position === s.events.length ? null : state, backToNow);
}

export const stepBy = (n: number) => {
  pause();
  moveTo(timeMachine.get().position + n);
};

/** Brings the view to the days of the change crossed last, unless some are visible. */
function followChange(events: HistoryEvent[], from: number, to: number): boolean {
  const event = to > from ? events[to - 1] : events[to];
  const days = event ? eventDays(event) : [];
  if (days.length === 0) return false;
  const s = ui.get();
  if (s.view === 'reports') {
    if (days.some((d) => d >= s.reportRange.from && d <= s.reportRange.to)) return false;
    const d = fromDayKey(days[0]);
    setReportRange(monthRange(d.getFullYear(), d.getMonth()));
    return true;
  }
  const range = visibleRange(s);
  if (!range) return false;
  const visible = days.some((d) => {
    const day = fromDayKey(d);
    return day >= range.from && day < range.to;
  });
  if (visible) return false;
  goToDate(fromDayKey(days[0]));
  return true;
}

// ——— Playing ————————————————————————————————————————————————————————

/** Plays the changes in the order they were made, from where it is (from the start when at now). */
export function play(): void {
  const s = timeMachine.get();
  if (s.status !== 'ready' || s.events.length === 0) return;
  if (s.position >= s.events.length) moveTo(0, { follow: false });
  timeMachine.set({ playing: true });
  clearTimeout(playTimer);
  playTimer = setTimeout(tick, PLAY_MS / 2);
}

function tick(): void {
  const s = timeMachine.get();
  if (!s.playing) return;
  moveTo(s.position + 1);
  if (timeMachine.get().position >= s.events.length) pause();
  else playTimer = setTimeout(tick, PLAY_MS);
}

export function pause(): void {
  clearTimeout(playTimer);
  if (timeMachine.get().playing) timeMachine.set({ playing: false });
}

export const togglePlay = () => (timeMachine.get().playing ? pause() : play());

// ——— Restoring ——————————————————————————————————————————————————————

export const formatWhen = (at: number) =>
  new Intl.DateTimeFormat(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    ...(new Date(at).getFullYear() !== new Date().getFullYear() && { year: 'numeric' }),
    hour: '2-digit',
    minute: '2-digit',
  }).format(at);

/** Makes the data look like the version shown (one undoable change; the log keeps everything). */
export async function restoreVersion(): Promise<void> {
  const s = timeMachine.get();
  if (s.status !== 'ready' || !s.state || s.position === 0 || s.position >= s.events.length) return;
  pause();
  const when = formatWhen(s.events[s.position - 1].at);
  const ok = await confirmAction({
    title: 'Restore this version?',
    message: `Your entries, notes and projects go back to how they were ${when}. The changes after it stay in Changes, and you can undo the restore.`,
    confirmLabel: 'Restore',
    icon: 'restore',
  });
  if (!ok || timeMachine.get().state !== s.state) return;
  const { change, locked } = restoreChange(getData(), s.state);
  if (Object.values(change).every((list) => list.length === 0)) {
    toast(`Nothing to restore — ${when} looks the same as now`);
    return;
  }
  showPast(null);
  // The log reloads once the restore is saved (onSaved above) and ends with it.
  timeMachine.set({ status: 'loading', moved: null });
  commit(change, `Restore version from ${when}`);
  toast(
    locked
      ? `Restored the version from ${when} — ${locked} locked ${locked === 1 ? 'entry was' : 'entries were'} kept as they are`
      : `Restored the version from ${when}`,
    { undo: true },
  );
}

/** Cross-cutting user actions shared by keyboard shortcuts, the command palette and buttons. */

import { Lock, LockOpen, Pencil, Trash2 } from 'lucide-react';
import type { CalendarEvent, Entry, Note } from '../shared/types.ts';
import { type CalendarStatus, coveringEntry, guessProject } from './lib/calendar.ts';
import { dayKey, minutesOfDay, startOfDay } from './lib/time.ts';
import type { Slot } from './lib/track.ts';
import { isRunning } from './lib/entry.ts';
import { confirmAction } from './store/confirm.ts';
import { commit, deleteItems, describeItems, getData, redo, undo } from './store/data.ts';
import { type MenuItem, openMenu } from './store/menu.ts';
import type { Picked } from './views/marquee.tsx';
import { toast } from './store/toasts.ts';
import { type DialogPlace, openDialog, ui, visibleRange } from './store/ui.ts';

/** Today if it's in the visible period, otherwise the first day of the period. */
export function defaultDay(): Date {
  const today = startOfDay(Date.now());
  const range = visibleRange(ui.get());
  return range && (today < range.from || today >= range.to) ? range.from : today;
}

/** Room the track dialog takes on a side (its width and margin). */
const DIALOG_PX = 660 + 28;

/**
 * The side the track dialog opens on so it leaves these days (or this entry / note) in view, where
 * the preview of what it would save is drawn: beside them if there's room, else away from them.
 */
export function placeAwayFrom(target: {
  days?: string[];
  entryId?: string;
  noteId?: string;
}): DialogPlace {
  const selector = target.entryId
    ? `[data-entry-id="${CSS.escape(target.entryId)}"]`
    : target.noteId
      ? `[data-note-id="${CSS.escape(target.noteId)}"]`
      : (target.days ?? []).map((d) => `[data-day="${d}"]`).join(',');
  if (!selector) return 'center';
  const rects = [...document.querySelectorAll(`.view :is(${selector})`)]
    .map((el) => el.getBoundingClientRect())
    .filter((r) => r.width > 0);
  if (rects.length === 0) return 'center';
  const left = Math.min(...rects.map((r) => r.left));
  const right = Math.max(...rects.map((r) => r.right));
  if (innerWidth - right >= DIALOG_PX) return 'right';
  if (left >= DIALOG_PX) return 'left';
  return (left + right) / 2 < innerWidth / 2 ? 'right' : 'left';
}

/** Opens the track dialog for one or more days, optionally with the same time range on each. */
export function track(
  days: (Date | string)[],
  options: {
    start?: number;
    end?: number;
    mode?: 'entry' | 'note';
    prefill?: { description: string; projectId: string | null };
  } = {},
): void {
  const keys = [...new Set(days.map((d) => (typeof d === 'string' ? d : dayKey(d))))].sort();
  const slots: Slot[] = keys.map((day) => ({
    day,
    start: options.start ?? null,
    end: options.end ?? null,
  }));
  openDialog({
    kind: 'track',
    init: { kind: 'new', slots, mode: options.mode, prefill: options.prefill },
    place: placeAwayFrom({ days: keys }),
  });
}

/** Tracks a calendar event's time, described by its title (and its project, if the title names one). */
export function trackEvent(event: CalendarEvent): void {
  if (event.start === null || event.end === null) return;
  const start = minutesOfDay(event.start);
  const sameDay = dayKey(event.start) === dayKey(Math.max(event.start, event.end - 1));
  const end = sameDay ? start + Math.round((event.end - event.start) / 60_000) : 24 * 60;
  const project = guessProject(event.title, getData().projects.values());
  track([dayKey(event.start)], {
    start,
    end: Math.min(Math.max(end, start + 15), 24 * 60),
    prefill: { description: event.title, projectId: project?.id ?? null },
  });
}

/**
 * A click on a calendar meeting: track it (not tracked yet, or coming up), or open the entry that
 * tracks it. False when there's nothing to do with it (all day, or free) — then it's just shown.
 */
export function actOnMeeting(event: CalendarEvent, status: CalendarStatus): boolean {
  if (status === 'untracked' || status === 'upcoming') {
    trackEvent(event);
    return true;
  }
  if (status !== 'tracked' || event.start === null || event.end === null) return false;
  const span = { start: event.start, end: event.end };
  const entry = coveringEntry(span, getData().entries.values(), Date.now());
  if (!entry) return false;
  editEntry(entry);
  return true;
}

export const openNewEntry = (day: Date = defaultDay()) => track([day]);
export const openNewNote = (day: Date = defaultDay()) => track([day], { mode: 'note' });

export const editEntry = (entry: Entry, mode: 'entry' | 'note' = 'entry') =>
  openDialog({
    kind: 'track',
    init: { kind: 'entry', entry, mode },
    place: placeAwayFrom({ entryId: entry.id }),
  });

/** Opens the track dialog for several entries at once (running timers are left out). */
export function editEntries(entries: Entry[]): void {
  const editable = entries.filter((e) => !isRunning(e));
  if (editable.length === 1) return editEntry(editable[0]);
  if (editable.length === 0) return;
  const sorted = [...editable].sort(
    (a, b) => a.day.localeCompare(b.day) || (a.start ?? 0) - (b.start ?? 0),
  );
  openDialog({
    kind: 'track',
    init: { kind: 'entries', entries: sorted },
    place: placeAwayFrom({ days: [...new Set(sorted.map((e) => e.day))] }),
  });
}

export const editNote = (note: Note) =>
  openDialog({
    kind: 'track',
    init: { kind: 'note', note },
    place: placeAwayFrom({ noteId: note.id }),
  });

export function doUndo(): void {
  const label = undo();
  toast(label ? `Undid: ${label}` : 'Nothing to undo');
}

export function doRedo(): void {
  const label = redo();
  toast(label ? `Redid: ${label}` : 'Nothing to redo');
}

type MenuEvent = Parameters<typeof openMenu>[0];

/** Locks or unlocks entries. Unlocking more than one asks for confirmation first. */
export async function setLocked(ids: string[], locked: boolean): Promise<boolean> {
  const all = getData().entries;
  const entries = ids
    .flatMap((id) => all.get(id) ?? [])
    .filter((e) => e.locked !== locked && !(locked && isRunning(e)));
  if (entries.length === 0) return false;
  const what = describeItems(entries.length, 0);
  if (!locked && entries.length > 1) {
    const ok = await confirmAction({
      title: `Unlock ${what}?`,
      message: 'Unlocked entries can be changed and deleted again.',
      confirmLabel: `Unlock ${what}`,
    });
    if (!ok) return false;
  }
  const now = Date.now();
  commit(
    { upsertEntries: entries.map((e) => ({ ...e, locked, updatedAt: now })) },
    `${locked ? 'Lock' : 'Unlock'} ${what}`,
  );
  return true;
}

/**
 * The quick menu for entries and/or notes: Delete, Lock/Unlock and (for several entries) Edit.
 * Locked entries can't be deleted, so Delete only counts the unlocked ones (and is disabled when there
 * are none).
 */
export function selectionMenu(event: MenuEvent, picked: Picked): void {
  const { notes } = picked;
  const all = getData().entries;
  const entries = picked.entries.flatMap((id) => all.get(id) ?? []);
  if (entries.length + notes.length === 0) return;
  const items: MenuItem[] = [];
  // Delete first (focused, so ↵ deletes); it only counts unlocked entries.
  const deletable = entries.filter((e) => !e.locked).map((e) => e.id);
  const none = deletable.length + notes.length === 0;
  items.push({
    label: none ? 'Delete — locked' : `Delete ${describeItems(deletable.length, notes.length)}`,
    icon: Trash2,
    danger: true,
    disabled: none,
    run: () => deleteItems(deletable, notes),
  });
  const lockable = entries.filter((e) => !e.locked && !isRunning(e));
  const locked = entries.filter((e) => e.locked);
  if (lockable.length > 0)
    items.push({
      label: `Lock ${describeItems(lockable.length, 0)}`,
      icon: Lock,
      run: () =>
        void setLocked(
          lockable.map((e) => e.id),
          true,
        ),
    });
  else if (locked.length > 0)
    items.push({
      label: `Unlock ${describeItems(locked.length, 0)}`,
      icon: LockOpen,
      run: () =>
        void setLocked(
          locked.map((e) => e.id),
          false,
        ),
    });
  const editable = entries.filter((e) => !isRunning(e));
  if (editable.length > 1)
    items.push({
      label: `Edit ${describeItems(editable.length, 0)}…`,
      icon: Pencil,
      run: () => editEntries(editable),
    });
  openMenu(event, items, [...picked.entries, ...notes]);
}

export const entryMenu = (event: MenuEvent, entries: Entry[]) =>
  selectionMenu(event, { entries: entries.map((e) => e.id), notes: [] });

export const noteMenu = (event: MenuEvent, note: Note) =>
  selectionMenu(event, { entries: [], notes: [note.id] });

/** For `useMarquee`: open the quick menu for what the rectangle picked. */
export const marqueeMenu = (picked: Picked, at: MenuEvent) => selectionMenu(at, picked);

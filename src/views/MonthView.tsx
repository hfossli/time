import { locale, t } from '../lib/i18n.ts';
import { CalendarClock, Lock, Plus, StickyNote } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Entry } from '../../shared/types.ts';
import { editEntry, editNote, entryMenu, marqueeMenu, noteMenu, track } from '../actions.ts';
import { useElementSize, useEntriesIn, useNow } from '../hooks.ts';
import { entryDuration, isMissingDuration, isRunning } from '../lib/entry.ts';
import { totalsByDay } from '../lib/stats.ts';
import { createWheelStepper } from '../lib/wheel.ts';
import {
  addDays,
  atMinutes,
  dayKey,
  formatClock,
  formatDuration,
  formatTime,
  isSameDay,
  minutesOfDay,
  monthGridDays,
  startOfMonth,
} from '../lib/time.ts';
import { saveEntry, useData } from '../store/data.ts';
import { type DraftEntry, useDraft } from '../store/draft.ts';
import { useTrail } from '../store/trail.ts';
import { useMenuTargets } from '../store/menu.ts';
import { Marquee, useMarquee } from './marquee.tsx';
import { usePageTransition } from './pageTransition.ts';
import { step, ui, useUi } from '../store/ui.ts';
import { useCalendarLayer, useNotesByDay } from './TimeGrid.tsx';
import { withNodes } from '../components/withNodes.tsx';

const CELL_HEAD = 30;
const CHIP = 23;
const DRAG_TYPE = 'application/x-time-entry';

/**
 * Drag-selection is a rectangle on the grid: the weekdays between the two corners, in the weeks between
 * them (Mon–Tue over three weeks = six days). Weekends are only included when they're inside it.
 */
function inBox(sel: { a: number; b: number }, i: number): boolean {
  const [ra, ca, rb, cb] = [Math.floor(sel.a / 7), sel.a % 7, Math.floor(sel.b / 7), sel.b % 7];
  const [r, c] = [Math.floor(i / 7), i % 7];
  return (
    r >= Math.min(ra, rb) && r <= Math.max(ra, rb) && c >= Math.min(ca, cb) && c <= Math.max(ca, cb)
  );
}

/**
 * Month grid with daily and weekly totals. Click a day — or drag across several — to track time;
 * drag an entry chip to another day to move it.
 */
export function MonthView() {
  const date = useUi((s) => s.date);
  const weekStartsOn = useUi((s) => s.weekStartsOn);
  const projects = useData((s) => s.projects);
  const now = useNow(60_000);
  const days = useMemo(() => monthGridDays(date, weekStartsOn), [date, weekStartsOn]);
  const range = useMemo(() => ({ from: days[0], to: addDays(days[days.length - 1], 1) }), [days]);
  const entries = useEntriesIn(range, now);
  const notesByDay = useNotesByDay(days);
  const calendar = useCalendarLayer(range, now);
  const menuTargets = useMenuTargets();
  const marquee = useMarquee(marqueeMenu);
  const picked = (id: string) => menuTargets.includes(id) || marquee.isHit(id);
  const gridRef = useRef<HTMLDivElement>(null);
  const { height } = useElementSize(gridRef);
  const [dropKey, setDropKey] = useState<string | null>(null);
  /** The rectangle being dragged; with Shift it adds to (or `remove`s from) `picked`. */
  const [select, setSelect] = useState<{ a: number; b: number; remove: boolean } | null>(null);
  /** Days collected with Shift (grid indexes); the dialog opens when Shift is released. */
  // Stored as dates, so collecting can continue in another month (Shift + scroll).
  const [collected, setCollected] = useState<ReadonlySet<string>>(new Set());

  const weeks = useMemo(() => {
    const out: Date[][] = [];
    for (let i = 0; i < days.length; i += 7) out.push(days.slice(i, i + 7));
    return out;
  }, [days]);

  const byDay = useMemo(() => {
    const map = new Map<string, Entry[]>();
    for (const e of entries) {
      map.set(e.day, [...(map.get(e.day) ?? []), e]);
    }
    return map;
  }, [entries]);
  const totals = useMemo(() => totalsByDay(entries, now), [entries, now]);

  const zoomTrail = useTrail();
  // What the open track dialog would save, in its days (an edited entry or note moves along).
  const pending = useDraft();
  const replaced = pending?.replaces ?? null;
  const drafts = useMemo(() => {
    const map = new Map<string, { entries: DraftEntry[]; note: boolean }>();
    const on = (day: string) => {
      let d = map.get(day);
      if (!d) map.set(day, (d = { entries: [], note: false }));
      return d;
    };
    for (const e of pending?.entries ?? []) on(e.day).entries.push(e);
    for (const day of pending?.noteDays ?? []) on(day).note = true;
    return map;
  }, [pending]);
  const draftColor = { '--c': pending?.color ?? 'var(--accent)' } as React.CSSProperties;

  const rowHeight = height / weeks.length || 120;
  const capacity = Math.max(1, Math.floor((rowHeight - CELL_HEAD - 6) / CHIP));

  const moveToDay = (id: string, day: Date) => {
    const entry = entries.find((e) => e.id === id);
    if (!entry || entry.day === dayKey(day)) return;
    if (entry.start === null) return saveEntry({ ...entry, day: dayKey(day) }, t('Move entry'));
    const start = atMinutes(day, minutesOfDay(entry.start));
    saveEntry(
      { ...entry, start, end: entry.end === null ? null : entry.end + (start - entry.start) },
      t('Move entry'),
    );
  };

  // ——— Drag across days to select them ————————————————————————————————

  /**
   * The cell at a point, by geometry rather than hit-testing: with pointer capture the browser keeps
   * reporting the pointer past the grid's edges (even outside the window), and the selection follows,
   * clamped to the nearest cell.
   */
  const indexAt = (x: number, y: number) => {
    const grid = gridRef.current;
    const first = grid?.querySelector('[data-index="0"]')?.getBoundingClientRect();
    const sunday = grid?.querySelector('[data-index="6"]')?.getBoundingClientRect();
    if (!first || !sunday) return null;
    const col = Math.floor(((x - first.left) / (sunday.right - first.left)) * 7);
    const row = Math.floor((y - first.top) / first.height);
    return Math.min(Math.max(row, 0), weeks.length - 1) * 7 + Math.min(Math.max(col, 0), 6);
  };
  const boxOf = (sel: { a: number; b: number }) =>
    days.map((_, i) => i).filter((i) => inBox(sel, i));

  const openPicked = (keys: Iterable<string>) => {
    const chosen = [...keys];
    setCollected(new Set());
    if (chosen.length > 0) track(chosen);
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (marquee.start(e, e.currentTarget)) return;
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (target.closest('button, [draggable="true"]')) return; // chips, notes, day numbers
    const i = indexAt(e.clientX, e.clientY);
    if (i === null) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setSelect({ a: i, b: i, remove: e.shiftKey && collected.has(dayKey(days[i])) });
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (marquee.move(e)) return;
    if (!select) return;
    const i = indexAt(e.clientX, e.clientY);
    if (i !== null && i !== select.b) setSelect({ ...select, b: i });
  };
  const onPointerUp = (e: React.PointerEvent) => {
    if (marquee.end(e)) return;
    if (!select) return;
    setSelect(null);
    const next = new Set<string>(collected);
    for (const i of boxOf(select)) {
      if (select.remove) next.delete(dayKey(days[i]));
      else next.add(dayKey(days[i]));
    }
    // Holding Shift: keep collecting. Otherwise track what's selected now.
    if (e.shiftKey) setCollected(next);
    else openPicked(next);
  };
  const selected = (i: number) =>
    select && inBox(select, i) ? !select.remove : collected.has(dayKey(days[i]));

  // Scroll to the previous/next month: one month per gesture, animated (see pageTransition.ts).
  const ghostLayer = usePageTransition(
    gridRef,
    (st) => (st.view === 'month' ? dayKey(startOfMonth(st.date)) : null),
    'y',
  );
  const [stepper] = useState(() => createWheelStepper());
  const onWheel = (e: React.WheelEvent) => {
    if (e.ctrlKey || select || marquee.box) return; // pinch-zoom, or mid-drag
    const dir = stepper({
      deltaX: e.deltaX,
      deltaY: e.deltaY,
      deltaMode: e.deltaMode,
      time: e.timeStamp,
    });
    if (dir) step(dir);
  };

  // Releasing Shift opens the dialog for everything collected; Escape drops the collection.
  useEffect(() => {
    if (collected.size === 0) return;
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Shift' && !select) openPicked(collected);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setCollected(new Set());
      }
    };
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('keydown', onKeyDown);
    };
  });

  return (
    <div className="mv" onWheel={onWheel}>
      <div className="mv-head">
        {weeks[0].map((d) => (
          <div key={d.getDay()}>{d.toLocaleDateString(locale, { weekday: 'short' })}</div>
        ))}
        <div>{t('Week')}</div>
      </div>
      <div className="page-stage">
        <div
          className="mv-grid"
          ref={gridRef}
          style={{ gridTemplateRows: `repeat(${weeks.length}, minmax(0, 1fr))` }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={() => setSelect(null)}
          onLostPointerCapture={(e) => marquee.end(e)}
          onContextMenuCapture={marquee.onContextMenuCapture}
          data-testid="month-grid"
        >
          {weeks.map((week, w) => {
            const weekTotal = week.reduce((sum, d) => sum + (totals.get(dayKey(d)) ?? 0), 0);
            return (
              <div key={dayKey(week[0])} className="mv-week">
                {week.map((d, j) => {
                  const index = w * 7 + j;
                  const key = dayKey(d);
                  // Whole-day notes first, then notes at a time of day, by time.
                  const notes = (notesByDay.get(key) ?? [])
                    .filter((n) => n.id !== replaced)
                    .sort((a, b) => (a.time?.start ?? -1) - (b.time?.start ?? -1));
                  const list = (byDay.get(key) ?? []).filter((e) => e.id !== replaced);
                  const draft = drafts.get(key);
                  const drafted = (draft?.entries.length ?? 0) + (draft?.note ? 1 : 0);
                  const room = Math.max(0, capacity - notes.length - drafted);
                  const overflow = list.length > room;
                  const visible = overflow ? list.slice(0, Math.max(0, room - 1)) : list;
                  const total = totals.get(key);
                  return (
                    <div
                      key={key}
                      className={`mv-cell ${d.getMonth() !== date.getMonth() ? 'outside' : ''} ${isSameDay(d, now) ? 'today' : ''} ${dropKey === key ? 'drop' : ''} ${selected(index) || draft ? 'selected' : ''}`}
                      data-day={key}
                      data-index={index}
                      onDragOver={(e) => {
                        if (!e.dataTransfer.types.includes(DRAG_TYPE)) return;
                        e.preventDefault();
                        e.dataTransfer.dropEffect = 'move';
                        setDropKey(key);
                      }}
                      onDragLeave={() => setDropKey((k) => (k === key ? null : k))}
                      onDrop={(e) => {
                        e.preventDefault();
                        setDropKey(null);
                        moveToDay(e.dataTransfer.getData(DRAG_TYPE), d);
                      }}
                    >
                      {zoomTrail?.days.includes(key) && (
                        <div
                          key={`trail-${zoomTrail.n}`}
                          className="mv-trail"
                          data-testid="zoom-trail"
                          aria-hidden
                        />
                      )}
                      <div className="mv-cell-head">
                        <button
                          className="mv-daynum"
                          title={t('Open day')}
                          onClick={() => ui.set({ view: 'day', date: d })}
                        >
                          {d.getDate()}
                        </button>
                        <span className="mv-add" aria-hidden>
                          <Plus size={12} />
                        </span>
                        {(calendar.untracked.get(key) ?? 0) > 0 && (
                          <button
                            className="mv-untracked"
                            data-testid="untracked-meetings"
                            title={t('Not tracked: {meetings} — open the day', {
                              meetings: (calendar.byDay.get(key) ?? [])
                                .filter((m) => calendar.status.get(m.id) === 'untracked')
                                .map((m) => `${formatTime(m.start!)} ${m.title || t('Busy')}`)
                                .join(t(', ')),
                            })}
                            onClick={() => ui.set({ view: 'day', date: d })}
                          >
                            <CalendarClock size={11} />
                            {calendar.untracked.get(key)}
                          </button>
                        )}
                        <span className="mv-cell-total">{total ? formatDuration(total) : ''}</span>
                      </div>
                      {draft?.note && (
                        <span className="note-chip draft" data-testid="draft-note">
                          <StickyNote size={10} />
                          <span>
                            {pending!.noteTime && (
                              <b className="t">{formatClock(pending!.noteTime.start)}</b>
                            )}
                            {pending!.label}
                          </span>
                        </span>
                      )}
                      {draft?.entries.map((e, k) => (
                        <span
                          key={`draft-${k}`}
                          className="mv-chip draft"
                          data-testid="draft-chip"
                          style={draftColor}
                        >
                          <span className="dot" style={draftColor} />
                          <span className="grow">{pending!.label}</span>
                          <span className="d">{draftDuration(e, now)}</span>
                        </span>
                      ))}
                      {notes.map((n) => (
                        <button
                          key={n.id}
                          className={`note-chip ${picked(n.id) ? 'menu-target' : ''}`}
                          data-note-id={n.id}
                          onClick={() => editNote(n)}
                          onContextMenu={(ev) => noteMenu(ev, n)}
                          title={n.text}
                        >
                          <StickyNote size={10} />
                          <span>
                            {n.time && <b className="t">{formatClock(n.time.start)}</b>}
                            {n.text}
                          </span>
                        </button>
                      ))}
                      {visible.map((e) => {
                        const p = e.projectId ? projects.get(e.projectId) : undefined;
                        return (
                          <button
                            key={e.id}
                            className={`mv-chip ${isRunning(e) ? 'running' : ''} ${picked(e.id) ? 'menu-target' : ''}`}
                            data-entry-id={e.id}
                            onContextMenu={(ev) => entryMenu(ev, [e])}
                            draggable={!e.locked}
                            onDragStart={(ev) => {
                              if (ev.ctrlKey || ev.metaKey) return ev.preventDefault(); // marquee instead
                              ev.dataTransfer.setData(DRAG_TYPE, e.id);
                              ev.dataTransfer.effectAllowed = 'move';
                            }}
                            onDragEnd={() => setDropKey(null)}
                            onClick={() => editEntry(e)}
                            title={`${e.description || t('No description')}${p ? ` · ${p.name}` : ''}`}
                          >
                            <span
                              className={`dot ${p ? '' : 'none'}`}
                              style={{ '--c': p?.color } as React.CSSProperties}
                            />
                            <span className={`grow ${e.description || p ? '' : 'empty'}`}>
                              {e.locked && <Lock size={10} className="lock-icon" />}
                              {e.note && <StickyNote size={10} className="note-icon" />}
                              {e.description || p?.name || t('No description')}
                            </span>
                            <span className="d">
                              {isMissingDuration(e) ? '–' : formatDuration(entryDuration(e, now))}
                            </span>
                          </button>
                        );
                      })}
                      {overflow && (
                        <button
                          className="mv-more"
                          onClick={() => ui.set({ view: 'day', date: d })}
                        >
                          {t('+{count} more', { count: list.length - visible.length })}
                        </button>
                      )}
                    </div>
                  );
                })}
                <div className="mv-weektotal">
                  <span className="v">{weekTotal ? formatDuration(weekTotal) : '–'}</span>
                  <span className="l">{t('total')}</span>
                </div>
              </div>
            );
          })}
        </div>
        <div className="page-ghost" ref={ghostLayer} />
      </div>
      <Marquee box={marquee.box} />
      {(collected.size > 0 || select?.remove) && (
        <div className="pick-hint" data-testid="pick-hint">
          {withNodes(
            collected.size === 1 ? t('{count} day selected') : t('{count} days selected'),
            { count: <strong>{collected.size}</strong> },
          )}{' '}
          · {withNodes(t('release {key} to track'), { key: <span className="kbd">⇧</span> })} ·{' '}
          {withNodes(t('{key} to cancel'), { key: <span className="kbd">Esc</span> })}
        </div>
      )}
    </div>
  );
}

/** A draft entry's length for its chip: its time range (up to now while running) or its hours. */
function draftDuration(e: DraftEntry, now: number): string {
  const ms = e.start === null ? e.duration : (e.end ?? Math.max(now, e.start)) - e.start;
  return ms > 0 ? formatDuration(ms) : '–';
}

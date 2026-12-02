import { Lock, StickyNote } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Entry, Note } from '../../shared/types.ts';
import { editEntry, editNote, entryMenu, marqueeMenu, noteMenu, track } from '../actions.ts';
import { useEntriesIn, useNow } from '../hooks.ts';
import { isMissingDuration, isTimed } from '../lib/entry.ts';
import { layoutIntervals } from '../lib/layout.ts';
import { createWheelStepper } from '../lib/wheel.ts';
import { entryEnd, totalsByDay } from '../lib/stats.ts';
import {
  addDays,
  atMinutes,
  dayKey,
  formatClock,
  formatDuration,
  formatTime,
  isSameDay,
  MINUTE,
  minutesOfDay,
  startOfWeek,
} from '../lib/time.ts';
import { saveEntry, useData } from '../store/data.ts';
import { step } from '../store/ui.ts';
import { useMenuTargets } from '../store/menu.ts';
import { Marquee, useMarquee } from './marquee.tsx';
import { usePageTransition } from './pageTransition.ts';

const HOUR_PX = 56;
const SNAP = 15;
const MIN_MINUTES = 15;

type Timed = Entry & { start: number };
const LANE_DRAG = 'application/x-time-untimed';

type Drag =
  | { kind: 'create'; day0: number; day1: number; anchor: number; current: number; moved: boolean }
  | {
      kind: 'move' | 'resize-start' | 'resize-end';
      entry: Timed;
      originDay: number;
      originMin: number;
      x: number;
      y: number;
      moved: boolean;
      preview: Timed;
    };

const snap = (min: number) => Math.round(min / SNAP) * SNAP;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Notes on each day of `days`. */
export function useNotesByDay(days: Date[]): Map<string, Note[]> {
  const notes = useData((s) => s.notes);
  return useMemo(() => {
    const keys = new Set(days.map(dayKey));
    const map = new Map<string, Note[]>();
    for (const n of notes.values())
      for (const d of n.days) if (keys.has(d)) map.set(d, [...(map.get(d) ?? []), n]);
    return map;
  }, [notes, days]);
}

/**
 * Vertical hour grid with one column per day — the week and day views.
 * Drag on empty space (also across days) to track a time range; tap or drag day headers to track
 * hours without a time range; drag blocks to move or resize them.
 */
export function TimeGrid({ days }: { days: Date[] }) {
  const projects = useData((s) => s.projects);
  const now = useNow(30_000);
  const range = useMemo(() => ({ from: days[0], to: addDays(days[days.length - 1], 1) }), [days]);
  const entries = useEntriesIn(range, now);
  const notesByDay = useNotesByDay(days);
  const menuTargets = useMenuTargets();
  const marquee = useMarquee(marqueeMenu);
  const picked = (id: string) => menuTargets.includes(id) || marquee.isHit(id);
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const [headDrag, setHeadDrag] = useState<{ a: number; b: number } | null>(null);
  const daysRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  // Shift + scroll steps to the previous/next week (or day), one per gesture, with a sideways slide.
  const tgRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const ghostLayer = usePageTransition(
    tgRef,
    (st) =>
      st.view === 'week'
        ? dayKey(startOfWeek(st.date, st.weekStartsOn))
        : st.view === 'day'
          ? dayKey(st.date)
          : null,
    'x',
  );
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const stepper = createWheelStepper();
    // Native and non-passive: Shift+scroll must not also scroll the hours.
    const onWheel = (e: WheelEvent) => {
      if (!e.shiftKey || e.ctrlKey) return;
      e.preventDefault();
      if (dragRef.current) return;
      const dir = stepper({
        deltaX: e.deltaX,
        deltaY: e.deltaY,
        deltaMode: e.deltaMode,
        time: e.timeStamp,
      });
      if (dir) step(dir);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const update = (d: Drag | null) => {
    dragRef.current = d;
    setDrag(d);
  };

  // Entries with a time of day go in the hour grid; the rest ("8h") in the lane under the headers.
  const timed = useMemo(() => entries.filter(isTimed), [entries]);
  const untimedByDay = useMemo(() => {
    const map = new Map<string, Entry[]>();
    for (const e of entries) if (e.start === null) map.set(e.day, [...(map.get(e.day) ?? []), e]);
    return map;
  }, [entries]);
  const [laneDrop, setLaneDrop] = useState<string | null>(null);

  const shown = useMemo(() => {
    if (!drag || drag.kind === 'create') return timed;
    const list = timed.map((e) => (e.id === drag.entry.id ? drag.preview : e));
    return list.includes(drag.preview) ? list : [...list, drag.preview];
  }, [timed, drag]);

  const columns = useMemo(
    () =>
      days.map((day) => {
        const from = day.getTime();
        const to = addDays(day, 1).getTime();
        const segments = shown
          .filter((e) => e.start < to && entryEnd(e, now) > from)
          .map((e) => ({
            entry: e,
            start: Math.max(e.start, from),
            end: Math.min(entryEnd(e, now), to),
          }));
        const layout = layoutIntervals(
          segments.map((s) => ({
            id: s.entry.id,
            start: s.start,
            end: Math.max(s.end, s.start + MINUTE),
          })),
        );
        return { day, segments, layout };
      }),
    [days, shown, now],
  );

  const dayTotals = useMemo(() => totalsByDay(entries, now), [entries, now]);
  const todayIndex = days.findIndex((d) => isSameDay(d, now));
  const hasLane = notesByDay.size > 0 || untimedByDay.size > 0;

  // Scroll to the start of the working day (earliest entry, 08:00 or now) — once per visible range.
  const rangeKey = `${dayKey(days[0])}+${days.length}`;
  const scrolledFor = useRef('');
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el || scrolledFor.current === rangeKey) return;
    scrolledFor.current = rangeKey;
    const earliest = Math.min(
      8 * 60,
      ...timed.filter((e) => e.start >= range.from.getTime()).map((e) => minutesOfDay(e.start)),
      todayIndex >= 0 ? minutesOfDay(now) : Infinity,
    );
    el.scrollTop = Math.max(0, ((earliest - 30) / 60) * HOUR_PX);
  }, [rangeKey, timed, range, todayIndex, now]);

  const dayAt = (el: HTMLElement, clientX: number) => {
    const rect = el.getBoundingClientRect();
    return clamp(
      Math.floor(((clientX - rect.left) / rect.width) * days.length),
      0,
      days.length - 1,
    );
  };

  const pointerAt = (clientX: number, clientY: number) => {
    const el = daysRef.current!;
    const rect = el.getBoundingClientRect();
    const minutes = clamp(((clientY - rect.top) / HOUR_PX) * 60, 0, 24 * 60);
    return { day: dayAt(el, clientX), minutes };
  };

  // ——— Day headers: tap one or drag across several to track hours ——————————

  const onHeadDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const i = dayAt(e.currentTarget, e.clientX);
    e.currentTarget.setPointerCapture(e.pointerId);
    setHeadDrag({ a: i, b: i });
  };
  const onHeadMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (headDrag) setHeadDrag({ ...headDrag, b: dayAt(e.currentTarget, e.clientX) });
  };
  const onHeadUp = () => {
    if (!headDrag) return;
    const [lo, hi] = [Math.min(headDrag.a, headDrag.b), Math.max(headDrag.a, headDrag.b)];
    setHeadDrag(null);
    track(days.slice(lo, hi + 1));
  };
  const headSelected = (i: number) =>
    !!headDrag && i >= Math.min(headDrag.a, headDrag.b) && i <= Math.max(headDrag.a, headDrag.b);

  // ——— Grid: drag to create (across days), move, resize ——————————————————

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    const block = target.closest<HTMLElement>('[data-entry-id]');
    const { day, minutes } = pointerAt(e.clientX, e.clientY);
    daysRef.current!.setPointerCapture(e.pointerId);
    if (block) {
      const entry = timed.find((x) => x.id === block.dataset.entryId);
      if (!entry) return;
      const handle = target.closest<HTMLElement>('.handle');
      const kind = handle?.classList.contains('top')
        ? 'resize-start'
        : handle
          ? 'resize-end'
          : 'move';
      update({
        kind,
        entry,
        originDay: day,
        originMin: minutes,
        x: e.clientX,
        y: e.clientY,
        moved: false,
        preview: entry,
      });
    } else {
      const slot = Math.floor(minutes / SNAP) * SNAP;
      update({ kind: 'create', day0: day, day1: day, anchor: slot, current: slot, moved: false });
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d) return;
    const { day, minutes } = pointerAt(e.clientX, e.clientY);
    if (d.kind === 'create') {
      const current = snap(minutes);
      update({
        ...d,
        day1: day,
        current,
        moved: d.moved || current !== d.anchor || day !== d.day0,
      });
      return;
    }
    if (d.entry.locked) return; // locked: a click opens it, nothing moves
    const moved = d.moved || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 3;
    if (!moved) return;
    const { entry } = d;
    const end = entryEnd(entry, Date.now());
    let preview = entry;
    if (d.kind === 'move') {
      const dayShift = day - d.originDay;
      const startMin = minutesOfDay(entry.start);
      const newStartMin = snap(startMin + minutes - d.originMin);
      const start = atMinutes(addDays(new Date(entry.start), dayShift), newStartMin);
      preview = { ...entry, start, end: entry.end === null ? null : start + (end - entry.start) };
      if (entry.end === null && start > Date.now()) preview = { ...preview, start: entry.start };
    } else if (d.kind === 'resize-end' && entry.end !== null) {
      const newEnd = atMinutes(days[day], snap(minutes));
      preview = { ...entry, end: Math.max(newEnd, entry.start + MIN_MINUTES * MINUTE) };
    } else if (d.kind === 'resize-start') {
      const newStart = atMinutes(days[day], snap(minutes));
      preview = { ...entry, start: Math.min(newStart, end - MIN_MINUTES * MINUTE) };
    }
    update({ ...d, moved, preview });
  };

  const onPointerUp = () => {
    const d = dragRef.current;
    update(null);
    if (!d) return;
    if (d.kind === 'create') {
      const [lo, hi] = createSpan(d);
      const [first, last] = [Math.min(d.day0, d.day1), Math.max(d.day0, d.day1)];
      track(days.slice(first, last + 1), { start: lo, end: hi });
      return;
    }
    if (!d.moved) {
      editEntry(d.entry);
      return;
    }
    if (d.preview.start !== d.entry.start || d.preview.end !== d.entry.end)
      saveEntry(d.preview, d.kind === 'move' ? 'Move entry' : 'Resize entry');
  };

  const create = drag?.kind === 'create' ? drag : null;
  const inCreate = (i: number) =>
    !!create && i >= Math.min(create.day0, create.day1) && i <= Math.max(create.day0, create.day1);
  const zone = new Intl.DateTimeFormat()
    .resolvedOptions()
    .timeZone.split('/')
    .pop()
    ?.replace('_', ' ');

  return (
    <div className="page-stage" ref={stageRef}>
      <div
        className="tg"
        ref={tgRef}
        // Ctrl/⌘ + drag anywhere in the view (headers, notes row, grid) selects entries and notes.
        onPointerDownCapture={(e) => marquee.start(e, e.currentTarget)}
        onPointerMove={(e) => marquee.move(e)}
        onPointerUp={(e) => marquee.end(e)}
        onLostPointerCapture={(e) => marquee.end(e)}
        onContextMenuCapture={marquee.onContextMenuCapture}
        style={{ '--days': days.length, '--hour': `${HOUR_PX}px` } as React.CSSProperties}
      >
        <div className="tg-head">
          <div className="corner">{zone}</div>
          <div
            className="tg-head-days"
            onPointerDown={onHeadDown}
            onPointerMove={onHeadMove}
            onPointerUp={onHeadUp}
            onPointerCancel={() => setHeadDrag(null)}
            data-testid="day-headers"
          >
            {days.map((d, i) => {
              const total = dayTotals.get(dayKey(d));
              return (
                <div
                  key={i}
                  className={`tg-dayhead ${i === todayIndex ? 'today' : ''} ${headSelected(i) ? 'selected' : ''}`}
                  title="Track time on this day — drag across days to track several"
                  data-day={dayKey(d)}
                >
                  <span className="wd">
                    {d.toLocaleDateString(undefined, { weekday: 'short' })}
                  </span>
                  <span className="tg-daynum">{d.getDate()}</span>
                  <span className="total">
                    {total ? formatDuration(total) : <span className="add">+ Track</span>}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
        {hasLane && (
          <div className="tg-lane" data-testid="day-lane">
            <div className="corner">no time</div>
            {days.map((d, i) => {
              const key = dayKey(d);
              return (
                <div
                  key={i}
                  className={`tg-lane-day ${laneDrop === key ? 'drop' : ''}`}
                  data-day={key}
                  onDragOver={(e) => {
                    if (!e.dataTransfer.types.includes(LANE_DRAG)) return;
                    e.preventDefault();
                    setLaneDrop(key);
                  }}
                  onDragLeave={() => setLaneDrop((k) => (k === key ? null : k))}
                  onDrop={(e) => {
                    e.preventDefault();
                    setLaneDrop(null);
                    const entry = entries.find((x) => x.id === e.dataTransfer.getData(LANE_DRAG));
                    if (entry && entry.day !== key) saveEntry({ ...entry, day: key }, 'Move entry');
                  }}
                >
                  {(notesByDay.get(key) ?? []).map((n) => (
                    <button
                      key={n.id}
                      className={`note-chip ${picked(n.id) ? 'menu-target' : ''}`}
                      data-note-id={n.id}
                      onClick={() => editNote(n)}
                      onContextMenu={(e) => noteMenu(e, n)}
                      title={n.text}
                    >
                      <StickyNote size={10} />
                      <span>{n.text}</span>
                    </button>
                  ))}
                  {(untimedByDay.get(key) ?? []).map((e) => {
                    const p = e.projectId ? projects.get(e.projectId) : undefined;
                    return (
                      <button
                        key={e.id}
                        className={`lane-chip ${picked(e.id) ? 'menu-target' : ''} ${isMissingDuration(e) ? 'missing' : ''}`}
                        style={{ '--c': p?.color ?? '#8a8f98' } as React.CSSProperties}
                        data-entry-id={e.id}
                        draggable={!e.locked}
                        onDragStart={(ev) => {
                          if (ev.ctrlKey || ev.metaKey) return ev.preventDefault();
                          ev.dataTransfer.setData(LANE_DRAG, e.id);
                        }}
                        onClick={() => editEntry(e)}
                        onContextMenu={(ev) => entryMenu(ev, [e])}
                        title={`${e.description || p?.name || 'No description'} · no time of day`}
                      >
                        <span className="grow">
                          {e.locked && <Lock size={10} className="lock-icon" />}
                          {e.note && <StickyNote size={10} className="note-icon" />}
                          {e.description || p?.name || 'No description'}
                        </span>
                        <span className="d">
                          {isMissingDuration(e) ? 'how long?' : formatDuration(e.duration, 'short')}
                        </span>
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </div>
        )}
        <div className="tg-scroll" ref={scrollRef}>
          <div className="tg-body">
            <div className="tg-gutter">
              {Array.from({ length: 23 }, (_, i) => (
                <div key={i} className="tg-hour" style={{ top: (i + 1) * HOUR_PX }}>
                  {formatClock((i + 1) * 60)}
                </div>
              ))}
              {todayIndex >= 0 && (
                <div className="tg-now-label" style={{ top: (minutesOfDay(now) / 60) * HOUR_PX }}>
                  {formatTime(now)}
                </div>
              )}
            </div>
            <div
              className="tg-days"
              ref={daysRef}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={() => update(null)}
              data-testid="time-grid"
            >
              {columns.map(({ day, segments, layout }, i) => (
                <div
                  key={i}
                  data-day={dayKey(day)}
                  className={`tg-day ${i === todayIndex ? 'today' : ''} ${day.getDay() === 0 || day.getDay() === 6 ? 'weekend' : ''}`}
                >
                  {segments.map(({ entry, start, end }) => {
                    const place = layout.get(entry.id)!;
                    const top = (minutesOfDay(start) / 60) * HOUR_PX;
                    const height = Math.max(((end - start) / 3_600_000) * HOUR_PX - 1, 13);
                    const project = entry.projectId ? projects.get(entry.projectId) : undefined;
                    const dragging =
                      drag && drag.kind !== 'create' && drag.entry.id === entry.id && drag.moved;
                    const compact = height < 40;
                    const realEnd = entryEnd(entry, now);
                    return (
                      <div
                        key={entry.id}
                        data-entry-id={entry.id}
                        className={`tg-event ${compact ? 'compact' : ''} ${dragging ? 'dragging' : ''} ${entry.end === null ? 'running' : ''} ${picked(entry.id) ? 'menu-target' : ''} ${entry.locked ? 'locked' : ''}`}
                        onContextMenu={(e) => entryMenu(e, [entry])}
                        style={
                          {
                            '--c': project?.color ?? '#8a8f98',
                            top,
                            height,
                            left: `calc(${(place.lane / place.lanes) * 100}% + 2px)`,
                            width: `calc(${(place.span / place.lanes) * 100}% - 4px)`,
                          } as React.CSSProperties
                        }
                      >
                        <div className="handle top" />
                        <div className={`title ${entry.description ? '' : 'empty'}`}>
                          {entry.locked && <Lock size={10} className="lock-icon" />}
                          {entry.note && <StickyNote size={10} className="note-icon" />}
                          {entry.description || project?.name || 'No description'}
                        </div>
                        <div className="time">
                          {formatTime(entry.start)} –{' '}
                          {entry.end === null ? 'now' : formatTime(realEnd)}
                          {!compact && ` · ${formatDuration(realEnd - entry.start)}`}
                        </div>
                        {!compact && height > 60 && project && entry.description && (
                          <div className="project">{project.name}</div>
                        )}
                        {entry.end !== null && <div className="handle bottom" />}
                      </div>
                    );
                  })}
                  {create && inCreate(i) && <CreatePreview drag={create} />}
                  {i === todayIndex && (
                    <div className="tg-now" style={{ top: (minutesOfDay(now) / 60) * HOUR_PX }} />
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
        <Marquee box={marquee.box} />
      </div>
      <div className="page-ghost" ref={ghostLayer} />
    </div>
  );
}

/** Minutes [start, end] of a create drag: a plain click makes one hour. */
function createSpan(d: Extract<Drag, { kind: 'create' }>): [number, number] {
  if (d.anchor === d.current) return [d.anchor, Math.min(d.anchor + 60, 1440)];
  const lo = Math.min(d.anchor, d.current);
  return [lo, Math.max(d.anchor, d.current, lo + MIN_MINUTES)];
}

function CreatePreview({ drag }: { drag: Extract<Drag, { kind: 'create' }> }) {
  const [lo, hi] = createSpan(drag);
  return (
    <div
      className="tg-preview"
      style={{ top: (lo / 60) * HOUR_PX, height: ((hi - lo) / 60) * HOUR_PX }}
    >
      {formatClock(lo)} – {formatClock(hi)}
    </div>
  );
}

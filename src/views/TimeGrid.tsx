import { locale, t } from '../lib/i18n.ts';
import { CalendarDays, Check, Lock, Plus, StickyNote } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CalendarEvent, Entry, Note } from '../../shared/types.ts';
import {
  actOnMeeting,
  editEntry,
  editNote,
  entryMenu,
  marqueeMenu,
  noteMenu,
  track,
  trackEvent,
} from '../actions.ts';
import { useEntriesIn, useNow } from '../hooks.ts';
import { calendarStatus, type CalendarStatus, eventsByDay } from '../lib/calendar.ts';
import { isMissingDuration, isTimed } from '../lib/entry.ts';
import { createSpan, snapMinutes } from '../lib/grid.ts';
import { type Box, layoutGroups, layoutIntervals } from '../lib/layout.ts';
import { createWheelStepper } from '../lib/wheel.ts';
import { entryEnd, totalsByDay } from '../lib/stats.ts';
import {
  addDays,
  atMinutes,
  dayKey,
  formatClock,
  formatDuration,
  formatTime,
  fromDayKey,
  isSameDay,
  MINUTE,
  minutesOfDay,
  startOfWeek,
} from '../lib/time.ts';
import { MeetingCard } from '../components/MeetingCard.tsx';
import { useCalendarEvents, useCalendars } from '../store/calendars.ts';
import { saveEntry, useData } from '../store/data.ts';
import { type Draft, useDraft } from '../store/draft.ts';
import { useTrail } from '../store/trail.ts';
import { step } from '../store/ui.ts';
import { useMenuTargets } from '../store/menu.ts';
import { Marquee, useMarquee } from './marquee.tsx';
import { usePageTransition } from './pageTransition.ts';

const HOUR_PX = 56;
const MIN_MINUTES = 15;

type Timed = Entry & { start: number };
const LANE_DRAG = 'application/x-time-untimed';

type Drag =
  | {
      kind: 'create';
      day0: number;
      day1: number;
      /** Minutes of the day where it was pressed and where the pointer is, unsnapped (`createSpan`). */
      point: number;
      current: number;
      moved: boolean;
      /** The calendar meeting it was pressed on, if any (a click on it tracks the meeting). */
      meeting: string | null;
      /** Pressed with a finger: a tap on a meeting shows it (there's no hover to preview it). */
      touch: boolean;
    }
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

const snap = (min: number) => snapMinutes(min);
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
  const calendar = useCalendarLayer(range, now);
  // What the open track dialog would save, drawn where it would go (an edited entry moves along).
  const pending = useDraft();
  const replaced = pending?.replaces ?? null;
  const drafts = useMemo(() => draftOnDays(pending, days, now), [pending, days, now]);
  // ——— Meeting cards: hover to preview, click or tap to keep one open ———————————————
  const [card, setCard] = useState<{
    event: CalendarEvent;
    anchor: HTMLElement;
    pinned: boolean;
  } | null>(null);
  const cardTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const closeCard = useCallback(() => setCard(null), []);
  const cards: CardControl = useMemo(() => {
    const leave = () => {
      clearTimeout(cardTimer.current);
      cardTimer.current = setTimeout(() => setCard((c) => (c && !c.pinned ? null : c)), 120);
    };
    return {
      open: (event, anchor) => {
        clearTimeout(cardTimer.current);
        setCard({ event, anchor, pinned: true });
      },
      close: () => {
        clearTimeout(cardTimer.current);
        setCard(null);
      },
      hover: (event, anchor, buttons) => {
        if (buttons) return; // dragging: not now
        clearTimeout(cardTimer.current);
        cardTimer.current = setTimeout(
          () => setCard((c) => (c?.pinned ? c : { event, anchor, pinned: false })),
          350,
        );
      },
      leave,
      stay: () => clearTimeout(cardTimer.current),
    };
  }, []);
  // Another week or day: the meeting it was about is gone.
  const [cardFor, setCardFor] = useState(days);
  if (cardFor !== days) {
    setCardFor(days);
    setCard(null);
  }

  const listed = useMemo(
    () => (replaced ? entries.filter((e) => e.id !== replaced) : entries),
    [entries, replaced],
  );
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
  const timed = useMemo(() => listed.filter(isTimed), [listed]);
  const untimedByDay = useMemo(() => {
    const map = new Map<string, Entry[]>();
    for (const e of listed) if (e.start === null) map.set(e.day, [...(map.get(e.day) ?? []), e]);
    return map;
  }, [listed]);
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
        const meetings = (calendar.byDay.get(dayKey(day)) ?? [])
          .filter((e) => !e.allDay)
          .map((e) => ({ event: e, start: Math.max(e.start!, from), end: Math.min(e.end!, to) }));
        // Notes at a time of day go in the grid (whole-day notes in the lane).
        const timedNotes = (notesByDay.get(dayKey(day)) ?? [])
          .filter((n) => n.time && n.id !== replaced)
          .map((n) => ({
            note: n,
            start: atMinutes(day, n.time!.start),
            end: atMinutes(day, n.time!.end),
          }));
        const draftNotes = drafts.get(dayKey(day))?.noteTimed ?? [];
        // Entries, timed notes and calendar meetings side by side where they overlap (never covering
        // each other); blocks are at least 15 minutes tall, so they lay out that way too.
        const block = (id: string, start: number, end: number) => ({
          id,
          start,
          end: Math.max(end, start + 15 * MINUTE),
        });
        // Meetings to act on are blocks beside the entries. Tracked (or free) ones become thin strips
        // at the column's edge — but only where something on screen takes their place (an entry of a
        // project that's switched on, or a timed note); otherwise they stay readable blocks.
        const taken = (m: (typeof meetings)[number]) =>
          segments.some((x) => x.start < m.end && x.end > m.start) ||
          timedNotes.some((x) => x.start < m.end && x.end > m.start);
        const asBlock = (m: (typeof meetings)[number]) => {
          const st = calendar.status.get(m.event.id);
          return st === 'untracked' || st === 'upcoming' || !taken(m);
        };
        const strips = meetings.filter((m) => !asBlock(m));
        const stripLanes = layoutIntervals(strips.map((m) => block(m.event.id, m.start, m.end)));
        const stripCount = Math.max(0, ...[...stripLanes.values()].map((l) => l.lanes));
        const reserve = stripCount ? 4 + stripCount * 7 : 0;
        const blocks = meetings.filter(asBlock);
        const boxes = layoutGroups([
          segments.map((s) => block(`e:${s.entry.id}`, s.start, s.end)),
          [
            ...timedNotes.map((n) => block(`n:${n.note.id}`, n.start, n.end)),
            ...draftNotes.map((n, j) => block(`n:draft-${j}`, n.start, n.end)),
          ],
          blocks.map((m) => block(`m:${m.event.id}`, m.start, m.end)),
        ]);
        // Blocks share the width left of the strips.
        const place = (box: Box) => ({
          left: `calc((100% - ${reserve}px) * ${box.left} + 2px)`,
          width: `calc((100% - ${reserve}px) * ${box.width} - 4px)`,
        });
        return {
          day,
          segments,
          meetings: blocks,
          strips,
          stripLanes,
          timedNotes,
          draftNotes,
          boxes,
          place,
        };
      }),
    [days, shown, now, calendar.byDay, calendar.status, notesByDay, replaced, drafts],
  );

  const dayTotals = useMemo(() => totalsByDay(entries, now), [entries, now]);
  const todayIndex = days.findIndex((d) => isSameDay(d, now));
  const allDayByDay = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    for (const [day, list] of calendar.byDay) {
      const allDay = list.filter((e) => e.allDay);
      if (allDay.length) map.set(day, allDay);
    }
    return map;
  }, [calendar.byDay]);
  const hasLane =
    [...notesByDay.values()].some((list) => list.some((n) => !n.time)) ||
    untimedByDay.size > 0 ||
    allDayByDay.size > 0 ||
    [...drafts.values()].some((d) => d.untimed.length > 0 || d.note);

  // Scroll to the start of the working day (earliest entry, 08:00 or now) — once per visible range.
  const rangeKey = `${dayKey(days[0])}+${days.length}`;
  const scrolledFor = useRef('');
  const zoomTrail = useTrail();
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el || scrolledFor.current === rangeKey) return;
    scrolledFor.current = rangeKey;
    // Zoomed out from the day view: keep the hours you were looking at in view.
    if (zoomTrail?.hours) {
      el.scrollTop = (zoomTrail.hours.from / 60) * HOUR_PX;
      return;
    }
    const earliest = Math.min(
      8 * 60,
      ...timed.filter((e) => e.start >= range.from.getTime()).map((e) => minutesOfDay(e.start)),
      todayIndex >= 0 ? minutesOfDay(now) : Infinity,
    );
    el.scrollTop = Math.max(0, ((earliest - 30) / 60) * HOUR_PX);
  }, [rangeKey, timed, range, todayIndex, now, zoomTrail]);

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
    if (target.closest('[data-cal-track]')) return; // the button tracks the meeting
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
      update({
        kind: 'create',
        day0: day,
        day1: day,
        point: minutes,
        current: minutes,
        moved: false,
        meeting: target.closest<HTMLElement>('[data-cal-event]')?.dataset.calEvent ?? null,
        touch: e.pointerType === 'touch',
      });
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d) return;
    const { day, minutes } = pointerAt(e.clientX, e.clientY);
    if (d.kind === 'create') {
      update({
        ...d,
        day1: day,
        current: minutes,
        moved: d.moved || snap(minutes) !== snap(d.point) || day !== d.day0,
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
      // A click (no drag) on a meeting tracks it, or opens the entry that tracks it — hovering
      // already shows it. A tap shows it (its card has Track / Open entry); so does a meeting
      // with nothing to do.
      if (!d.moved && d.meeting) {
        const meeting = (calendar.byDay.get(dayKey(days[d.day0])) ?? []).find(
          (m) => m.id === d.meeting,
        );
        const el = tgRef.current?.querySelector<HTMLElement>(
          `.tg-days [data-cal-event="${CSS.escape(d.meeting)}"]`,
        );
        if (meeting && el) {
          const status = calendar.status.get(meeting.id) ?? 'free';
          if (!d.touch) {
            cards.close();
            if (actOnMeeting(meeting, status)) return;
          }
          return cards.open(meeting, el);
        }
      }
      const [lo, hi] = createSpan(d.point, d.current);
      const [first, last] = [Math.min(d.day0, d.day1), Math.max(d.day0, d.day1)];
      track(days.slice(first, last + 1), { start: lo, end: hi });
      return;
    }
    if (!d.moved) {
      editEntry(d.entry);
      return;
    }
    if (d.preview.start !== d.entry.start || d.preview.end !== d.entry.end)
      saveEntry(d.preview, d.kind === 'move' ? t('Move entry') : t('Resize entry'));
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
                  className={`tg-dayhead ${i === todayIndex ? 'today' : ''} ${headSelected(i) || drafts.has(dayKey(d)) ? 'selected' : ''}`}
                  title={t('Track time on this day — drag across days to track several')}
                  data-day={dayKey(d)}
                >
                  <span className="wd">{d.toLocaleDateString(locale, { weekday: 'short' })}</span>
                  <span className="tg-daynum">{d.getDate()}</span>
                  <span className="total">
                    {total ? formatDuration(total) : <span className="add">{t('+ Track')}</span>}
                  </span>
                  <UntrackedBadge count={calendar.untracked.get(dayKey(d)) ?? 0} />
                </div>
              );
            })}
          </div>
        </div>
        {hasLane && (
          <div className="tg-lane" data-testid="day-lane">
            <div className="corner">{t('no time')}</div>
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
                    if (entry && entry.day !== key)
                      saveEntry({ ...entry, day: key }, t('Move entry'));
                  }}
                >
                  {(allDayByDay.get(key) ?? []).map((ev) => (
                    <button
                      key={ev.id}
                      className="cal-chip"
                      data-cal-event={ev.id}
                      style={{ '--c': calendar.color(ev) } as React.CSSProperties}
                      onPointerEnter={(e) => cards.hover(ev, e.currentTarget, e.buttons)}
                      onPointerLeave={cards.leave}
                      onClick={(e) => cards.open(ev, e.currentTarget)}
                    >
                      <CalendarDays size={10} />
                      <span>{ev.title || t('Busy')}</span>
                    </button>
                  ))}
                  {drafts.get(key)?.note && (
                    <span className="note-chip draft" data-testid="draft-note">
                      <StickyNote size={10} />
                      <span>{pending!.label}</span>
                    </span>
                  )}
                  {drafts.get(key)?.untimed.map((ms, j) => (
                    <span
                      key={`draft-${j}`}
                      className="lane-chip draft"
                      data-testid="draft-chip"
                      style={{ '--c': pending!.color ?? 'var(--accent)' } as React.CSSProperties}
                    >
                      <span className="grow">{pending!.label}</span>
                      <span className="d">{ms ? formatDuration(ms, 'short') : t('how long?')}</span>
                    </span>
                  ))}
                  {(notesByDay.get(key) ?? [])
                    .filter((n) => n.id !== replaced && !n.time)
                    .map((n) => (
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
                        title={t('{entry} · no time of day', {
                          entry: e.description || p?.name || t('No description'),
                        })}
                      >
                        <span className="grow">
                          {e.locked && <Lock size={10} className="lock-icon" />}
                          {e.note && <StickyNote size={10} className="note-icon" />}
                          {e.description || p?.name || t('No description')}
                        </span>
                        <span className="d">
                          {isMissingDuration(e)
                            ? t('how long?')
                            : formatDuration(e.duration, 'short')}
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
              {columns.map(
                (
                  {
                    day,
                    segments,
                    meetings,
                    strips,
                    stripLanes,
                    timedNotes,
                    draftNotes,
                    boxes,
                    place,
                  },
                  i,
                ) => (
                  <div
                    key={i}
                    data-day={dayKey(day)}
                    className={`tg-day ${i === todayIndex ? 'today' : ''} ${day.getDay() === 0 || day.getDay() === 6 ? 'weekend' : ''}`}
                  >
                    {meetings.map(({ event, start, end }) => (
                      <MeetingBlock
                        key={event.id}
                        event={event}
                        top={(minutesOfDay(start) / 60) * HOUR_PX}
                        height={Math.max(((end - start) / 3_600_000) * HOUR_PX - 1, 12)}
                        place={place(boxes.get(`m:${event.id}`)!)}
                        status={calendar.status.get(event.id) ?? 'free'}
                        color={calendar.color(event)}
                        cards={cards}
                      />
                    ))}
                    {strips.map(({ event, start, end }) => (
                      <button
                        key={event.id}
                        className={`tg-cal strip ${calendar.status.get(event.id) ?? 'free'}`}
                        data-cal-event={event.id}
                        data-status={calendar.status.get(event.id) ?? 'free'}
                        aria-label={`${event.title || t('Busy')} (${calendar.name(event)})`}
                        style={
                          {
                            '--c': calendar.color(event),
                            top: (minutesOfDay(start) / 60) * HOUR_PX,
                            height: Math.max(((end - start) / 3_600_000) * HOUR_PX - 1, 10),
                            right: 2 + (stripLanes.get(event.id)?.lane ?? 0) * 7,
                          } as React.CSSProperties
                        }
                        onPointerEnter={(e) => cards.hover(event, e.currentTarget, e.buttons)}
                        onPointerLeave={cards.leave}
                        onKeyDown={(e) => openOnKey(e, () => cards.open(event, e.currentTarget))}
                      >
                        <span className="sr-only">{event.title || t('Busy')}</span>
                      </button>
                    ))}
                    {segments.map(({ entry, start, end }) => {
                      const box = boxes.get(`e:${entry.id}`)!;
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
                              ...place(box),
                            } as React.CSSProperties
                          }
                        >
                          <div className="handle top" />
                          <div className={`title ${entry.description ? '' : 'empty'}`}>
                            {entry.locked && <Lock size={10} className="lock-icon" />}
                            {entry.note && <StickyNote size={10} className="note-icon" />}
                            {entry.description || project?.name || t('No description')}
                          </div>
                          <div className="time">
                            {formatTime(entry.start)} –{' '}
                            {entry.end === null ? t('now') : formatTime(realEnd)}
                            {!compact && ` · ${formatDuration(realEnd - entry.start)}`}
                          </div>
                          {!compact && height > 60 && project && entry.description && (
                            <div className="project">{project.name}</div>
                          )}
                          {entry.end !== null && <div className="handle bottom" />}
                        </div>
                      );
                    })}
                    {zoomTrail?.days.includes(dayKey(day)) && (
                      <div
                        key={`trail-${zoomTrail.n}`}
                        className="tg-trail"
                        data-testid="zoom-trail"
                        aria-hidden
                        style={
                          zoomTrail.hours
                            ? {
                                top: (zoomTrail.hours.from / 60) * HOUR_PX,
                                height:
                                  ((zoomTrail.hours.to - zoomTrail.hours.from) / 60) * HOUR_PX,
                              }
                            : { top: 0, bottom: 0 }
                        }
                      />
                    )}
                    {timedNotes.map(({ note, start, end }) => {
                      const box = boxes.get(`n:${note.id}`)!;
                      return (
                        <button
                          key={note.id}
                          className={`tg-note ${picked(note.id) ? 'menu-target' : ''}`}
                          data-note-id={note.id}
                          title={note.text}
                          style={{
                            top: (minutesOfDay(start) / 60) * HOUR_PX,
                            height: Math.max(((end - start) / 3_600_000) * HOUR_PX - 1, 13),
                            ...place(box),
                          }}
                          onPointerDown={(e) => e.stopPropagation()} // not a drag to track time
                          onClick={() => editNote(note)}
                          onContextMenu={(e) => noteMenu(e, note)}
                        >
                          <span className="title">
                            <StickyNote size={10} />
                            {note.text}
                          </span>
                          <span className="time">
                            {formatClock(note.time!.start)} – {formatClock(note.time!.end)}
                          </span>
                        </button>
                      );
                    })}
                    {draftNotes.map((n, j) => {
                      const box = boxes.get(`n:draft-${j}`)!;
                      return (
                        <div
                          key={`draft-note-${j}`}
                          className="tg-note draft"
                          data-testid="draft-note"
                          style={{
                            top: (minutesOfDay(n.start) / 60) * HOUR_PX,
                            height: Math.max(((n.end - n.start) / 3_600_000) * HOUR_PX - 1, 13),
                            ...place(box),
                          }}
                        >
                          <span className="title">
                            <StickyNote size={10} />
                            {pending!.label}
                          </span>
                          <span className="time">
                            {formatTime(n.start)} – {formatTime(n.end)}
                          </span>
                        </div>
                      );
                    })}
                    {drafts.get(dayKey(day))?.timed.map((seg, j) => (
                      <div
                        key={`draft-${j}`}
                        className="tg-preview draft"
                        data-testid="draft-block"
                        style={
                          {
                            '--c': pending!.color ?? 'var(--accent)',
                            top: (minutesOfDay(seg.start) / 60) * HOUR_PX,
                            height: Math.max(((seg.end - seg.start) / 3_600_000) * HOUR_PX - 1, 13),
                          } as React.CSSProperties
                        }
                      >
                        <span className="time">
                          {formatTime(seg.start)} – {formatTime(seg.end)}
                        </span>
                        <span className="label">{pending!.label}</span>
                      </div>
                    ))}
                    {create && inCreate(i) && <CreatePreview drag={create} />}
                    {i === todayIndex && (
                      <div className="tg-now" style={{ top: (minutesOfDay(now) / 60) * HOUR_PX }} />
                    )}
                  </div>
                ),
              )}
            </div>
          </div>
        </div>
        <Marquee box={marquee.box} />
      </div>
      <div className="page-ghost" ref={ghostLayer} />
      {card && (
        <MeetingCard
          event={card.event}
          status={calendar.status.get(card.event.id) ?? 'free'}
          calendarName={calendar.name(card.event)}
          color={calendar.color(card.event)}
          anchor={card.anchor}
          pinned={card.pinned}
          onClose={closeCard}
          onHover={(inside) => (inside ? cards.stay() : cards.leave())}
        />
      )}
    </div>
  );
}

/** The track dialog's draft on each of `days`: timed parts (clipped to the day), untimed hours, a note. */
function draftOnDays(preview: Draft | null, days: Date[], now: number) {
  const byDay = new Map<
    string,
    {
      timed: { start: number; end: number }[];
      untimed: number[];
      /** A note for the whole day (lane) … */
      note: boolean;
      /** … or at a time of day (hour grid). */
      noteTimed: { start: number; end: number }[];
    }
  >();
  if (!preview) return byDay;
  const visible = new Set(days.map(dayKey));
  const on = (day: string) => {
    let d = byDay.get(day);
    if (!d) byDay.set(day, (d = { timed: [], untimed: [], note: false, noteTimed: [] }));
    return d;
  };
  for (const e of preview.entries) {
    if (e.start === null) {
      if (visible.has(e.day)) on(e.day).untimed.push(e.duration);
      continue;
    }
    const end = e.end ?? Math.max(now, e.start + 15 * MINUTE); // running: up to now
    for (const d of days) {
      const from = d.getTime();
      const to = addDays(d, 1).getTime();
      if (e.start < to && end > from)
        on(dayKey(d)).timed.push({ start: Math.max(e.start, from), end: Math.min(end, to) });
    }
  }
  for (const day of preview.noteDays) {
    if (!visible.has(day)) continue;
    const time = preview.noteTime;
    if (!time) on(day).note = true;
    else
      on(day).noteTimed.push({
        start: atMinutes(fromDayKey(day), time.start),
        end: atMinutes(fromDayKey(day), time.end),
      });
  }
  return byDay;
}

function CreatePreview({ drag }: { drag: Extract<Drag, { kind: 'create' }> }) {
  const [lo, hi] = createSpan(drag.point, drag.current);
  return (
    <div
      className="tg-preview"
      style={{ top: (lo / 60) * HOUR_PX, height: ((hi - lo) / 60) * HOUR_PX }}
    >
      {formatClock(lo)} – {formatClock(hi)}
    </div>
  );
}

/**
 * Subscribed calendars' events for the visible days: by day, whether each is tracked (looking at every
 * entry, not just the filtered ones), and how many meetings per day aren't.
 */
export function useCalendarLayer(range: { from: Date; to: Date }, now: number) {
  const events = useCalendarEvents(range.from, range.to);
  const calendars = useCalendars();
  const entries = useData((s) => s.entries);
  return useMemo(() => {
    const from = range.from.getTime();
    const to = range.to.getTime();
    const nearby = [...entries.values()].filter(
      (e) => e.start !== null && e.start < to && (e.end ?? now) > from,
    );
    const status = new Map<string, CalendarStatus>(
      events.map((e) => [e.id, calendarStatus(e, nearby, now)]),
    );
    const byDay = eventsByDay(events);
    const untracked = new Map<string, number>();
    for (const [day, list] of byDay)
      untracked.set(day, list.filter((e) => status.get(e.id) === 'untracked').length);
    const byId = new Map(calendars.map((c) => [c.id, c]));
    return {
      byDay,
      status,
      untracked,
      color: (e: CalendarEvent) => byId.get(e.calendarId)?.color ?? '#8a8f98',
      name: (e: CalendarEvent) => byId.get(e.calendarId)?.name ?? t('Calendar'),
    };
  }, [events, calendars, entries, range, now]);
}

function UntrackedBadge({ count }: { count: number }) {
  if (count === 0) return null;
  return (
    <span
      className="untracked-badge"
      title={
        count === 1
          ? t('{count} meeting in your calendar not tracked', { count })
          : t('{count} meetings in your calendar not tracked', { count })
      }
    >
      {count}
    </span>
  );
}

/** Shows a meeting's card: on hover (a preview), or kept open by a click, tap or Enter. */
interface CardControl {
  open: (event: CalendarEvent, anchor: HTMLElement) => void;
  close: () => void;
  /** Hovered (`buttons`: the pointer's pressed buttons — no preview while dragging). */
  hover: (event: CalendarEvent, anchor: HTMLElement, buttons: number) => void;
  leave: () => void;
  /** The pointer is on the card itself: keep it. */
  stay: () => void;
}

/** Enter or Space opens a meeting's card from the keyboard. */
function openOnKey(e: React.KeyboardEvent, open: () => void) {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  e.preventDefault();
  e.stopPropagation();
  open();
}

/**
 * A meeting to act on (not tracked yet, or coming up), beside the entries: dashed, its title wrapping
 * over as many lines as fit; + tracks it, a click shows it in full.
 */
function MeetingBlock(p: {
  event: CalendarEvent;
  top: number;
  height: number;
  place: { left: string; width: string };
  status: CalendarStatus;
  color: string;
  cards: CardControl;
}) {
  const { event, status } = p;
  const title = event.title || t('Busy');
  const compact = p.height < 30;
  const lines = Math.max(1, Math.floor((p.height - 6 - (compact ? 0 : 14)) / 15));
  const time = `${formatTime(event.start!)} – ${formatTime(event.end!)}`;
  return (
    <div
      className={`tg-cal ${status} ${compact ? 'compact' : ''} ${status === 'untracked' ? 'has-track' : ''}`}
      data-cal-event={event.id}
      data-status={status}
      tabIndex={0}
      aria-label={`${title}, ${time}`}
      style={
        {
          '--c': p.color,
          top: p.top,
          height: p.height,
          ...p.place,
        } as React.CSSProperties
      }
      onPointerEnter={(e) => p.cards.hover(event, e.currentTarget, e.buttons)}
      onPointerLeave={p.cards.leave}
      onKeyDown={(e) => openOnKey(e, () => p.cards.open(event, e.currentTarget))}
    >
      <div className="tg-cal-title" style={{ WebkitLineClamp: lines }}>
        {status === 'tracked' && <Check size={11} strokeWidth={3} className="tg-cal-check" />}
        {title}
      </div>
      {!compact && <div className="tg-cal-time">{time}</div>}
      {status === 'untracked' && (
        <button
          className="tg-cal-track"
          data-cal-track
          aria-label={t('Track {title}', { title })}
          title={t('Track “{title}” {time}', { title, time })}
          onClick={() => trackEvent(event)}
        >
          <Plus size={12} strokeWidth={2.75} />
        </button>
      )}
    </div>
  );
}

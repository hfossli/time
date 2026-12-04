import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Entry, Project } from '../../shared/types.ts';
import { isShown } from '../lib/filter.ts';
import { formatHours, formatMoney, formatMoneyCompact } from '../lib/money.ts';
import {
  currentPeriod,
  type DayRange,
  edgeSpeed,
  formatDays,
  monthRange,
  quarterRange,
  sameRange,
  shiftRange,
  spanRanges,
  type Week,
  weeksOfYear,
  yearRange,
} from '../lib/period.ts';
import { groupByDay, periodReports, type Report } from '../lib/report.ts';
import { dayKey, daysBetween, fromDayKey } from '../lib/time.ts';

import { useData } from '../store/data.ts';
import { useUi } from '../store/ui.ts';

const monthName = new Intl.DateTimeFormat(undefined, { month: 'short' });

/** Entries grouped by day, of the projects switched on in the sidebar (what reports and the picker count). */
export function useFilteredByDay(): Map<string, Entry[]> {
  const entries = useData((s) => s.entries);
  const hidden = useUi((s) => s.hiddenProjects);
  return useMemo(
    () => groupByDay([...entries.values()].filter((e) => isShown(e, hidden))),
    [entries, hidden],
  );
}

/** A year on the picker's timeline: its total, and its months' and weeks' reports. */
export interface YearTimeline {
  year: number;
  total: Report;
  months: Report[];
  weeks: { week: Week; report: Report }[];
}

/** The years `first`…`last` for the picker: amounts, hours and tooltips. */
export function usePickerTimeline(
  byDay: Map<string, Entry[]>,
  projects: Map<string, Project>,
  first: number,
  last: number,
  weekStartsOn: number,
  now: number,
): YearTimeline[] {
  return useMemo(() => {
    const years: YearTimeline[] = [];
    for (let year = first; year <= last; year++) {
      const [total, ...months] = periodReports(
        byDay,
        projects,
        [yearRange(year), ...Array.from({ length: 12 }, (_, i) => monthRange(year, i))],
        now,
      );
      const weekList = weeksOfYear(year, weekStartsOn);
      const weekReports = periodReports(byDay, projects, weekList, now);
      years.push({
        year,
        total,
        months,
        weeks: weekList.map((week, i) => ({ week, report: weekReports[i] })),
      });
    }
    return years;
  }, [byDay, projects, first, last, weekStartsOn, now]);
}

export interface PeriodPickerProps {
  range: DayRange;
  onChange: (range: DayRange) => void;
  weekStartsOn: number;
  /** The years on the timeline, oldest first (see `usePickerTimeline`). */
  years: YearTimeline[];
  now: number;
}

// ——— Positions on the timeline ————————————————————————————————————————————

const yearBlock = (scroller: HTMLElement, year: number) =>
  scroller.querySelector<HTMLElement>(`.pp-track[data-year="${year}"]`);

/** Where a day starts (or ends) on the scrolled timeline, in px from its start. */
function dayX(scroller: HTMLElement, day: string, end = false): number | null {
  const d = fromDayKey(day);
  const block = yearBlock(scroller, d.getFullYear());
  if (!block) return null;
  const jan1 = new Date(d.getFullYear(), 0, 1);
  const days = daysBetween(jan1, new Date(d.getFullYear() + 1, 0, 1));
  return block.offsetLeft + ((daysBetween(jan1, d) + (end ? 1 : 0)) / days) * block.offsetWidth;
}

/** Scrolls the timeline to a period: its whole year when it's within one, else centred on it. */
function reveal(scroller: HTMLElement, range: DayRange, smooth: boolean): void {
  const view = scroller.clientWidth;
  const year = Number(range.from.slice(0, 4));
  const block = yearBlock(scroller, year);
  let left: number | null = null;
  if (block && range.to.slice(0, 4) === range.from.slice(0, 4))
    left = block.offsetLeft - (view - block.offsetWidth) / 2;
  else {
    const a = dayX(scroller, range.from);
    const b = dayX(scroller, range.to, true);
    if (a !== null && b !== null) left = (a + b) / 2 - view / 2;
  }
  if (left !== null) scroller.scrollTo({ left, behavior: smooth ? 'smooth' : 'instant' });
}

/**
 * The cell at a point while dragging: held inside the timeline's sides (so a drag past the edge picks
 * the cell there), and on the row the drag started on when the pointer is above or below it.
 */
function cellAt(scroller: HTMLElement, x: number, y: number, rowY: number): DayRange | null {
  const r = scroller.getBoundingClientRect();
  const cx = Math.min(Math.max(x, r.left + 2), r.right - 2);
  const cy = y < r.top || y > r.bottom ? rowY : y;
  const el = document.elementFromPoint(cx, cy)?.closest<HTMLElement>('[data-from]');
  return el && scroller.contains(el) ? { from: el.dataset.from!, to: el.dataset.to! } : null;
}

/**
 * Years as a timeline of quarters, months and weeks laid out by their days, so weeks sit under their
 * months — one year wide, scrolled sideways to earlier and later years. Click a year, quarter, month
 * or week to pick it; Shift+click or drag to another (across years too) to pick everything in
 * between. A drag past the edge scrolls along.
 */
export function PeriodPicker(p: PeriodPickerProps) {
  const { range, onChange, weekStartsOn } = p;
  const scrollRef = useRef<HTMLDivElement>(null);
  const anchor = useRef<DayRange | null>(null);
  const [dragging, setDragging] = useState(false);
  /** The part of the timeline in view, as fractions of it (for the scrollbar). */
  const [view, setView] = useState({ left: 0, width: 1 });
  const [barDragging, setBarDragging] = useState(false);
  const placed = useRef(false);
  const today = new Date(p.now);

  // Opens on the period's year; a period picked out of sight (a preset) is scrolled to.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (!placed.current) {
      placed.current = true;
      reveal(el, range, false);
      return;
    }
    const a = dayX(el, range.from);
    const b = dayX(el, range.to, true);
    if (a !== null && b !== null && (b <= el.scrollLeft || a >= el.scrollLeft + el.clientWidth))
      reveal(el, range, true);
  }, [range]);

  // A mouse wheel scrolls the timeline sideways; the scrollbar follows the scrolling.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      e.preventDefault();
      el.scrollLeft += e.deltaY;
    };
    const onScroll = () =>
      setView({ left: el.scrollLeft / el.scrollWidth, width: el.clientWidth / el.scrollWidth });
    const resize = new ResizeObserver(onScroll);
    resize.observe(el);
    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      resize.disconnect();
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('scroll', onScroll);
    };
  }, []);

  /** The scrollbar: drag the handle, or press beside it to jump there (and drag on from there). */
  const onBarDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = scrollRef.current;
    if (e.button !== 0 || !el) return;
    e.preventDefault();
    const bar = e.currentTarget.getBoundingClientRect();
    const perPx = el.scrollWidth / bar.width;
    if (!(e.target as HTMLElement).classList.contains('pp-thumb'))
      el.scrollLeft = (e.clientX - bar.left) * perPx - el.clientWidth / 2;
    const startX = e.clientX;
    const start = el.scrollLeft;
    setBarDragging(true);
    const onMove = (m: PointerEvent) => {
      el.scrollLeft = start + (m.clientX - startX) * perPx;
    };
    const stop = () => {
      setBarDragging(false);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('pointercancel', stop);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
  };

  const scrollYear = (n: number) => {
    const el = scrollRef.current;
    const block = el?.querySelector<HTMLElement>('.pp-track');
    if (el && block) el.scrollBy({ left: n * block.offsetWidth, behavior: 'smooth' });
  };

  // ——— Picking: click, Shift+click, drag (scrolling along past the edge) ————————————

  const onDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = scrollRef.current;
    if (e.button !== 0 || !el) return;
    const cell = (e.target as HTMLElement).closest<HTMLElement>('[data-from]');
    if (!cell) return; // the scrollbar
    e.preventDefault();
    const picked = { from: cell.dataset.from!, to: cell.dataset.to! };
    const from = e.shiftKey ? (anchor.current ?? range) : picked;
    if (!e.shiftKey) anchor.current = picked;
    const box = cell.getBoundingClientRect();
    const rowY = box.top + box.height / 2;
    let last = spanRanges(from, picked);
    onChange(last);
    setDragging(true);

    let x = e.clientX;
    let y = e.clientY;
    const extend = () => {
      const over = cellAt(el, x, y, rowY);
      if (!over) return;
      const next = spanRanges(from, over);
      if (sameRange(next, last)) return;
      last = next;
      onChange(next);
    };
    const onMove = (m: PointerEvent) => {
      x = m.clientX;
      y = m.clientY;
      extend();
    };
    let frame = requestAnimationFrame(function tick() {
      const r = el.getBoundingClientRect();
      const speed = edgeSpeed(x, r.left, r.right);
      if (speed !== 0) {
        const before = el.scrollLeft;
        el.scrollLeft += speed;
        if (el.scrollLeft !== before) extend();
      }
      frame = requestAnimationFrame(tick);
    });
    const stop = () => {
      cancelAnimationFrame(frame);
      setDragging(false);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('pointercancel', stop);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
  };

  /** Keyboard (Enter/Space on a focused cell) picks it; pointer picks happen on pointerdown. */
  const onKeyPick = (e: React.MouseEvent, r: DayRange) => {
    if (e.detail !== 0) return;
    anchor.current = r;
    onChange(r);
  };

  const presets: { label: string; range: DayRange }[] = [
    { label: 'This week', range: currentPeriod('week', today, weekStartsOn) },
    {
      label: 'Last week',
      range: shiftRange(currentPeriod('week', today, weekStartsOn), -1, weekStartsOn),
    },
    { label: 'This month', range: currentPeriod('month', today, weekStartsOn) },
    {
      label: 'Last month',
      range: shiftRange(currentPeriod('month', today, weekStartsOn), -1, weekStartsOn),
    },
    { label: 'This year', range: yearRange(today.getFullYear()) },
  ];

  return (
    <div className="pp" data-testid="period-picker">
      <div className="pp-head">
        <button className="btn icon sm" aria-label="Earlier" onClick={() => scrollYear(-1)}>
          <ChevronLeft size={15} />
        </button>
        <button className="btn icon sm" aria-label="Later" onClick={() => scrollYear(1)}>
          <ChevronRight size={15} />
        </button>
        <span className="pp-hint">
          Click a year, month or week · Shift+click or drag for a range · scroll for other years
        </span>
        <span className="spacer" />
        {presets.map((preset) => (
          <button
            key={preset.label}
            className="pp-preset"
            aria-pressed={sameRange(preset.range, range)}
            onClick={() => {
              anchor.current = preset.range;
              onChange(preset.range);
            }}
          >
            {preset.label}
          </button>
        ))}
      </div>

      <div
        ref={scrollRef}
        className={`pp-scroll ${dragging ? 'dragging' : ''}`}
        data-testid="period-timeline"
        onPointerDown={onDown}
      >
        {p.years.map((y) => (
          <YearTrack key={y.year} timeline={y} range={range} today={today} onKeyPick={onKeyPick} />
        ))}
      </div>
      <div
        className={`pp-scrollbar ${barDragging ? 'dragging' : ''}`}
        data-testid="period-scrollbar"
        onPointerDown={onBarDown}
        aria-hidden
      >
        <div
          className="pp-thumb"
          style={{ left: `${view.left * 100}%`, width: `${view.width * 100}%` }}
        />
      </div>
    </div>
  );
}

/** One year of the timeline: the year, its quarters, months and weeks on a grid of its days. */
function YearTrack({
  timeline,
  range,
  today,
  onKeyPick,
}: {
  timeline: YearTimeline;
  range: DayRange;
  today: Date;
  onKeyPick: (e: React.MouseEvent, r: DayRange) => void;
}) {
  const { year } = timeline;
  const jan1 = new Date(year, 0, 1);
  const yearDays = daysBetween(jan1, new Date(year + 1, 0, 1));
  const index = (day: string) => daysBetween(jan1, fromDayKey(day));
  /** Grid columns (1-based, end exclusive) for the part of `r` inside this year, or null. */
  const columns = (r: DayRange) => {
    const start = Math.max(0, index(r.from));
    const end = Math.min(yearDays, index(r.to) + 1);
    return end > start ? { gridColumn: `${start + 1} / ${end + 1}` } : null;
  };
  const inRange = (r: DayRange) => r.from >= range.from && r.to <= range.to;
  const band = columns(range);
  const todayCol = today.getFullYear() === year ? index(dayKey(today)) : null;
  const whole = yearRange(year);

  const cell = (r: DayRange) => ({
    'data-from': r.from,
    'data-to': r.to,
    'aria-pressed': sameRange(r, range),
    onClick: (e: React.MouseEvent) => onKeyPick(e, r),
    style: columns(r) ?? undefined,
  });

  const [first, ...more] = timeline.total.amounts;
  return (
    <div
      className="pp-track"
      data-year={year}
      style={{ '--days': yearDays } as React.CSSProperties}
    >
      {band && (
        <div
          className={`pp-band ${range.from < whole.from ? 'open-start' : ''} ${range.to > whole.to ? 'open-end' : ''}`}
          style={band}
          aria-hidden
        />
      )}
      {todayCol !== null && (
        <div className="pp-today" style={{ gridColumn: `${todayCol + 1}` }} aria-hidden />
      )}

      <div className="pp-row years" role="group" aria-label={`Year ${year}`}>
        <button
          className={`pp-cell ${inRange(whole) ? 'in' : ''}`}
          title={[
            `All of ${year}`,
            `${formatHours(timeline.total.ms)} h`,
            ...timeline.total.amounts.map((a) => formatMoney(a.amount, a.currency)),
          ].join(' · ')}
          {...cell(whole)}
        >
          <span className="pp-year-label">
            <b>{year}</b>
            {timeline.total.ms > 0 && (
              <span>
                {first && `${formatMoneyCompact(first.amount, first.currency)} · `}
                {formatHours(timeline.total.ms)} h{more.length > 0 && ` +${more.length}`}
              </span>
            )}
          </span>
        </button>
      </div>

      <div className="pp-row quarters" role="group" aria-label={`Quarters of ${year}`}>
        {[0, 1, 2, 3].map((q) => {
          const r = quarterRange(year, q);
          return (
            <button
              key={q}
              className={`pp-cell ${inRange(r) ? 'in' : ''}`}
              data-quarter={`${year}-Q${q + 1}`}
              {...cell(r)}
            >
              Q{q + 1}
            </button>
          );
        })}
      </div>

      <div className="pp-row months" role="group" aria-label={`Months of ${year}`}>
        {timeline.months.map((m, i) => {
          const r = monthRange(year, i);
          const [amount, ...others] = m.amounts;
          const future = new Date(year, i, 1) > today;
          return (
            <button
              key={i}
              className={`pp-cell ${inRange(r) ? 'in' : ''} ${future ? 'future' : ''}`}
              data-month={r.from.slice(0, 7)}
              title={[
                formatDays(r, true),
                `${formatHours(m.ms)} h`,
                ...m.amounts.map((a) => formatMoney(a.amount, a.currency)),
              ].join(' · ')}
              {...cell(r)}
            >
              <span className="name">{monthName.format(new Date(year, i, 1))}</span>
              <span className="value">
                {amount
                  ? formatMoneyCompact(amount.amount, amount.currency)
                  : m.ms
                    ? `${formatHours(m.ms)} h`
                    : '—'}
                {others.length > 0 && <span className="more"> +{others.length}</span>}
              </span>
              <span className="sub">{amount ? `${formatHours(m.ms)} h` : ' '}</span>
            </button>
          );
        })}
      </div>

      <div className="pp-row weeks" role="group" aria-label={`Weeks of ${year}`}>
        {timeline.weeks.map(({ week, report }) => (
          <button
            key={week.from}
            className={`pp-cell ${inRange(week) ? 'in' : ''} ${report.ms ? 'has-time' : ''} ${index(week.from) < 0 || index(week.to) >= yearDays ? 'partial' : ''}`}
            data-week={week.number}
            title={[
              `Week ${week.number} · ${formatDays(week)}`,
              `${formatHours(report.ms)} h`,
              ...report.amounts.map((a) => formatMoney(a.amount, a.currency)),
            ].join(' · ')}
            {...cell(week)}
          >
            {week.number}
          </button>
        ))}
      </div>
    </div>
  );
}

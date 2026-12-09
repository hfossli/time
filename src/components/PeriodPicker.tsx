import { locale, t } from '../lib/i18n.ts';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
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

const monthName = new Intl.DateTimeFormat(locale, { month: 'short' });
const hours = (ms: number) => t('{hours} h', { hours: formatHours(ms) });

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
  const thumbRef = useRef<HTMLDivElement>(null);
  const placed = useRef(false);
  /** A pick is being dragged (the period is under the pointer: no need to look where it is). */
  const picking = useRef(false);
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
    if (picking.current) return; // reading positions would force a layout on every step
    const a = dayX(el, range.from);
    const b = dayX(el, range.to, true);
    if (a !== null && b !== null && (b <= el.scrollLeft || a >= el.scrollLeft + el.clientWidth))
      reveal(el, range, true);
  }, [range]);

  // A mouse wheel scrolls the timeline sideways. The scrollbar's handle follows the scrolling — set
  // on the element, not through React, so scrolling doesn't re-render the years.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      e.preventDefault();
      el.scrollLeft += e.deltaY;
    };
    const onScroll = () => {
      const thumb = thumbRef.current;
      if (!thumb) return;
      thumb.style.left = `${(el.scrollLeft / el.scrollWidth) * 100}%`;
      thumb.style.width = `${(el.clientWidth / el.scrollWidth) * 100}%`;
    };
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
    const barEl = e.currentTarget;
    const bar = barEl.getBoundingClientRect();
    const perPx = el.scrollWidth / bar.width;
    if (!(e.target as HTMLElement).classList.contains('pp-thumb'))
      el.scrollLeft = (e.clientX - bar.left) * perPx - el.clientWidth / 2;
    const startX = e.clientX;
    const start = el.scrollLeft;
    barEl.classList.add('dragging');
    const onMove = (m: PointerEvent) => {
      el.scrollLeft = start + (m.clientX - startX) * perPx;
    };
    const stop = () => {
      barEl.classList.remove('dragging');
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
    picking.current = true;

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
      picking.current = false;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('pointercancel', stop);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
  };

  /** Keyboard (Enter/Space on a focused cell) picks it; pointer picks happen on pointerdown. */
  const onKeyPick = (e: React.MouseEvent) => {
    const cell = (e.target as HTMLElement).closest<HTMLElement>('[data-from]');
    if (e.detail !== 0 || !cell) return;
    const r = { from: cell.dataset.from!, to: cell.dataset.to! };
    anchor.current = r;
    onChange(r);
  };

  const presets: { label: string; range: DayRange }[] = [
    { label: t('This week'), range: currentPeriod('week', today, weekStartsOn) },
    {
      label: t('Last week'),
      range: shiftRange(currentPeriod('week', today, weekStartsOn), -1, weekStartsOn),
    },
    { label: t('This month'), range: currentPeriod('month', today, weekStartsOn) },
    {
      label: t('Last month'),
      range: shiftRange(currentPeriod('month', today, weekStartsOn), -1, weekStartsOn),
    },
    { label: t('This year'), range: yearRange(today.getFullYear()) },
  ];

  return (
    <div className="pp" data-testid="period-picker">
      <div className="pp-head">
        <button className="btn icon sm" aria-label={t('Earlier')} onClick={() => scrollYear(-1)}>
          <ChevronLeft size={15} />
        </button>
        <button className="btn icon sm" aria-label={t('Later')} onClick={() => scrollYear(1)}>
          <ChevronRight size={15} />
        </button>
        <span className="pp-hint">
          {t(
            'Click a year, month or week · Shift+click or drag for a range · scroll for other years',
          )}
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

      <div className="pp-timeline">
        <div
          ref={scrollRef}
          className={`pp-scroll ${dragging ? 'dragging' : ''}`}
          data-testid="period-timeline"
          onPointerDown={onDown}
          onClick={onKeyPick}
        >
          {p.years.map((y) => (
            <YearTrack
              key={y.year}
              timeline={y}
              // Only the years the period touches re-render when it changes.
              range={touches(range, y.year) ? range : null}
              now={p.now}
            />
          ))}
        </div>
      </div>
      <div
        className="pp-scrollbar"
        data-testid="period-scrollbar"
        onPointerDown={onBarDown}
        aria-hidden
      >
        <div ref={thumbRef} className="pp-thumb" />
      </div>
    </div>
  );
}

/** Whether a period has days in `year` (or in a week shared with it). */
const touches = (r: DayRange, year: number) => r.from <= `${year}-12-31` && r.to >= `${year}-01-01`;

type RowKey = 'years' | 'quarters' | 'months' | 'weeks';
const ROWS: { key: RowKey; label: (year: number) => string }[] = [
  { key: 'years', label: (year) => t('Year {year}', { year }) },
  { key: 'quarters', label: (year) => t('Quarters of {year}', { year }) },
  { key: 'months', label: (year) => t('Months of {year}', { year }) },
  { key: 'weeks', label: (year) => t('Weeks of {year}', { year }) },
];

/** A cell of a year: what doesn't change while picking (where it sits, its label and tooltip). */
interface Cell {
  r: DayRange;
  className: string;
  data?: Record<string, string | number>;
  title?: string;
  style: React.CSSProperties;
  content: React.ReactNode;
}

const reportTitle = (head: string, report: Report) =>
  [head, hours(report.ms), ...report.amounts.map((a) => formatMoney(a.amount, a.currency))].join(
    ' · ',
  );

/**
 * A year's cells and where they sit. Cells are placed by percentages of the year's days (not on a
 * grid of 365 columns), so laying them out costs next to nothing.
 */
function yearCells(timeline: YearTimeline, now: number) {
  const { year } = timeline;
  const today = new Date(now);
  const jan1 = new Date(year, 0, 1);
  const yearDays = daysBetween(jan1, new Date(year + 1, 0, 1));
  const index = (day: string) => daysBetween(jan1, fromDayKey(day));
  const pct = (days: number) => `${(days / yearDays) * 100}%`;
  /** Where the part of `r` inside this year sits, or null when none of it is. */
  const place = (r: DayRange): React.CSSProperties | null => {
    const start = Math.max(0, index(r.from));
    const end = Math.min(yearDays, index(r.to) + 1);
    return end > start ? { left: pct(start), width: pct(end - start) } : null;
  };

  const whole = yearRange(year);
  const [first, ...more] = timeline.total.amounts;
  const rows: Record<RowKey, Cell[]> = {
    years: [
      {
        r: whole,
        className: 'pp-cell',
        title: reportTitle(t('All of {year}', { year }), timeline.total),
        style: place(whole)!,
        content: (
          <span className="pp-year-label">
            <b>{year}</b>
            {timeline.total.ms > 0 && (
              <span>
                {first && `${formatMoneyCompact(first.amount, first.currency)} · `}
                {hours(timeline.total.ms)}
                {more.length > 0 && ` +${more.length}`}
              </span>
            )}
          </span>
        ),
      },
    ],
    quarters: [0, 1, 2, 3].map((q) => {
      const r = quarterRange(year, q);
      return {
        r,
        className: 'pp-cell',
        data: { 'data-quarter': `${year}-Q${q + 1}` },
        style: place(r)!,
        content: `Q${q + 1}`,
      };
    }),
    months: timeline.months.map((m, i) => {
      const r = monthRange(year, i);
      const [amount, ...others] = m.amounts;
      const future = new Date(year, i, 1) > today;
      return {
        r,
        className: `pp-cell ${future ? 'future' : ''}`,
        data: { 'data-month': r.from.slice(0, 7) },
        title: reportTitle(formatDays(r, true), m),
        style: place(r)!,
        content: (
          <>
            <span className="name">{monthName.format(new Date(year, i, 1))}</span>
            <span className="value">
              {amount
                ? formatMoneyCompact(amount.amount, amount.currency)
                : m.ms
                  ? hours(m.ms)
                  : '—'}
              {others.length > 0 && <span className="more"> +{others.length}</span>}
            </span>
            <span className="sub">{amount ? hours(m.ms) : ' '}</span>
          </>
        ),
      };
    }),
    weeks: timeline.weeks.flatMap(({ week, report }) => {
      const style = place(week);
      if (!style) return [];
      const partial = index(week.from) < 0 || index(week.to) >= yearDays;
      return [
        {
          r: week,
          className: `pp-cell ${report.ms ? 'has-time' : ''} ${partial ? 'partial' : ''}`,
          data: { 'data-week': week.number },
          title: reportTitle(
            t('Week {week} · {days}', { week: week.number, days: formatDays(week) }),
            report,
          ),
          style,
          content: week.number,
        },
      ];
    }),
  };
  const todayAt = today.getFullYear() === year ? index(dayKey(today)) : null;
  return {
    rows,
    place,
    today: todayAt === null ? null : { left: pct(todayAt + 0.5) },
  };
}

/**
 * One year of the timeline: the year, its quarters, months and weeks, placed by their days. `range` is
 * the period when it touches this year, else null — so the other years skip re-rendering, and a year
 * that does re-render only updates which cells are in the period.
 */
const YearTrack = memo(function YearTrack({
  timeline,
  range,
  now,
}: {
  timeline: YearTimeline;
  range: DayRange | null;
  now: number;
}) {
  const { year } = timeline;
  const { rows, place, today } = useMemo(() => yearCells(timeline, now), [timeline, now]);
  const whole = yearRange(year);
  const band = range && place(range);

  return (
    <div className="pp-track" data-year={year}>
      {band && range && (
        <div
          className={`pp-band ${range.from < whole.from ? 'open-start' : ''} ${range.to > whole.to ? 'open-end' : ''}`}
          style={band}
          aria-hidden
        />
      )}
      {today && <div className="pp-today" style={today} aria-hidden />}
      {ROWS.map((row) => (
        <div
          key={row.key}
          className={`pp-row ${row.key}`}
          role="group"
          aria-label={row.label(year)}
        >
          {rows[row.key].map((c) => {
            const inRange = range !== null && c.r.from >= range.from && c.r.to <= range.to;
            return (
              <button
                key={c.r.from + c.r.to}
                className={inRange ? `${c.className} in` : c.className}
                data-from={c.r.from}
                data-to={c.r.to}
                aria-pressed={range !== null && sameRange(c.r, range)}
                title={c.title}
                style={c.style}
                {...c.data}
              >
                {c.content}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
});

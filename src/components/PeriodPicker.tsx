import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import type { Entry, Project } from '../../shared/types.ts';
import { matchesFilter } from '../lib/filter.ts';
import { formatHours, formatMoney, formatMoneyCompact } from '../lib/money.ts';
import {
  currentPeriod,
  type DayRange,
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

/** Entries grouped by day, honoring the sidebar project filter (what reports and the picker count). */
export function useFilteredByDay(): Map<string, Entry[]> {
  const entries = useData((s) => s.entries);
  const filter = useUi((s) => s.projectFilter);
  return useMemo(
    () => groupByDay([...entries.values()].filter((e) => matchesFilter(e, filter))),
    [entries, filter],
  );
}

/** A year's month and week reports, for the picker's amounts, hours and tooltips. */
export function usePickerTimeline(
  byDay: Map<string, Entry[]>,
  projects: Map<string, Project>,
  year: number,
  weekStartsOn: number,
  now: number,
): Pick<PeriodPickerProps, 'months' | 'weeks'> {
  return useMemo(() => {
    const months = periodReports(
      byDay,
      projects,
      Array.from({ length: 12 }, (_, i) => monthRange(year, i)),
      now,
    );
    const weekList = weeksOfYear(year, weekStartsOn);
    const weekReports = periodReports(byDay, projects, weekList, now);
    return { months, weeks: weekList.map((week, i) => ({ week, report: weekReports[i] })) };
  }, [byDay, projects, year, weekStartsOn, now]);
}

export interface PeriodPickerProps {
  range: DayRange;
  onChange: (range: DayRange) => void;
  weekStartsOn: number;
  /** The year shown, and its months' and weeks' reports (for amounts and tooltips). */
  year: number;
  onYear: (year: number) => void;
  months: Report[];
  weeks: { week: Week; report: Report }[];
  now: number;
}

/**
 * A year as a timeline of quarters, months and weeks laid out by their days, so weeks sit under their
 * months. Click any of them to pick it; Shift+click or drag to another to pick everything in between.
 */
export function PeriodPicker(p: PeriodPickerProps) {
  const { range, onChange, weekStartsOn, year } = p;
  const trackRef = useRef<HTMLDivElement>(null);
  const anchor = useRef<DayRange | null>(null);
  const drag = useRef<DayRange | null>(null);
  const [dragging, setDragging] = useState(false);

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
  const today = new Date(p.now);
  const band = columns(range);
  const todayCol = today.getFullYear() === year ? index(dayKey(today)) : null;

  // ——— Picking: click, Shift+click, drag ————————————————————————————————————

  const rangeAt = (x: number, y: number): DayRange | null => {
    const el = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-from]');
    return el && trackRef.current?.contains(el)
      ? { from: el.dataset.from!, to: el.dataset.to! }
      : null;
  };
  const onDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const picked = rangeAt(e.clientX, e.clientY);
    if (!picked) return;
    e.preventDefault();
    const from = e.shiftKey ? (anchor.current ?? range) : picked;
    if (!e.shiftKey) anchor.current = picked;
    drag.current = from;
    setDragging(true);
    trackRef.current?.setPointerCapture(e.pointerId);
    onChange(spanRanges(from, picked));
  };
  const onMove = (e: React.PointerEvent) => {
    if (!drag.current) return;
    const over = rangeAt(e.clientX, e.clientY);
    if (over) {
      const next = spanRanges(drag.current, over);
      if (!sameRange(next, range)) onChange(next);
    }
  };
  const onUp = () => {
    drag.current = null;
    setDragging(false);
  };
  /** Keyboard (Enter/Space on a focused cell) picks it; pointer picks happen on pointerdown. */
  const onKeyPick = (e: React.MouseEvent, r: DayRange) => {
    if (e.detail !== 0) return;
    anchor.current = r;
    onChange(r);
  };

  const cell = (r: DayRange) => ({
    'data-from': r.from,
    'data-to': r.to,
    'aria-pressed': sameRange(r, range),
    onClick: (e: React.MouseEvent) => onKeyPick(e, r),
    style: columns(r) ?? undefined,
  });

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
        <button
          className="btn icon sm"
          aria-label="Previous year"
          onClick={() => p.onYear(year - 1)}
        >
          <ChevronLeft size={15} />
        </button>
        <button
          className="pp-year"
          aria-pressed={sameRange(range, yearRange(year))}
          onClick={() => onChange(yearRange(year))}
          title={`All of ${year}`}
        >
          {year}
        </button>
        <button className="btn icon sm" aria-label="Next year" onClick={() => p.onYear(year + 1)}>
          <ChevronRight size={15} />
        </button>
        <span className="pp-hint">Click a month or week · Shift+click or drag for a range</span>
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
        ref={trackRef}
        className={`pp-track ${dragging ? 'dragging' : ''}`}
        style={{ '--days': yearDays } as React.CSSProperties}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
      >
        {band && <div className="pp-band" style={band} aria-hidden />}
        {todayCol !== null && (
          <div className="pp-today" style={{ gridColumn: `${todayCol + 1}` }} aria-hidden />
        )}

        <div className="pp-row quarters" role="group" aria-label="Quarters">
          {[0, 1, 2, 3].map((q) => {
            const r = quarterRange(year, q);
            return (
              <button key={q} className={`pp-cell ${inRange(r) ? 'in' : ''}`} {...cell(r)}>
                Q{q + 1}
              </button>
            );
          })}
        </div>

        <div className="pp-row months" role="group" aria-label="Months">
          {p.months.map((m, i) => {
            const r = monthRange(year, i);
            const [first, ...more] = m.amounts;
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
                  {first
                    ? formatMoneyCompact(first.amount, first.currency)
                    : m.ms
                      ? `${formatHours(m.ms)} h`
                      : '—'}
                  {more.length > 0 && <span className="more"> +{more.length}</span>}
                </span>
                <span className="sub">{first ? `${formatHours(m.ms)} h` : ' '}</span>
              </button>
            );
          })}
        </div>

        <div className="pp-row weeks" role="group" aria-label="Weeks">
          {p.weeks.map(({ week, report }) => (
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
    </div>
  );
}

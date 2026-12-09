import { locale, t } from '../lib/i18n.ts';
import { BarChart3, Table2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useWidth } from '../hooks.ts';
import type { Entry, Project } from '../../shared/types.ts';
import {
  type ChartBucket,
  type ChartSeries,
  type ChartUnit,
  chartUnits,
  defaultUnit,
  hoursChart,
  hoursOfMs,
  hourTicks,
  OTHER,
} from '../lib/chart.ts';
import { formatHours } from '../lib/money.ts';
import { type DayRange, periodLabel, weekNumber } from '../lib/period.ts';
import { dayKey, fromDayKey, startOfWeek } from '../lib/time.ts';

const PLOT_PX = 190;
const UNIT_LABEL: Record<ChartUnit, string> = {
  day: t('Days'),
  week: t('Weeks'),
  month: t('Months'),
};
const UNIT_NAME: Record<ChartUnit, string> = { day: t('Day'), week: t('Week'), month: t('Month') };
const HEADING: Record<ChartUnit, string> = {
  day: t('Hours by day'),
  week: t('Hours by week'),
  month: t('Hours by month'),
};
const PLOT_LABEL: Record<ChartUnit, string> = {
  day: t('Hours by day. Use the arrow keys to read each day, Enter to open it.'),
  week: t('Hours by week. Use the arrow keys to read each week, Enter to open it.'),
  month: t('Hours by month. Use the arrow keys to read each month, Enter to open it.'),
};
const HINT: Record<ChartUnit, string> = {
  day: t('Click to open the day'),
  week: t('Click to report on this week'),
  month: t('Click to report on this month'),
};

/** Neutral fills for time without a project and for the folded small projects. */
const colorOf = (s: ChartSeries) =>
  s.color ?? (s.key === OTHER ? 'var(--chart-other)' : 'var(--chart-none)');

const weekday = new Intl.DateTimeFormat(locale, { weekday: 'short' });
const dayTitle = new Intl.DateTimeFormat(locale, {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
});
const monthShort = new Intl.DateTimeFormat(locale, { month: 'short' });

/** The column's label under the axis, and its full name in the tooltip and table. */
function names(r: DayRange, unit: ChartUnit, weekStartsOn: number, wide: boolean) {
  const d = fromDayKey(r.from);
  if (unit === 'day')
    return {
      short: wide
        ? t('{weekday} {day}', { weekday: weekday.format(d), day: d.getDate() })
        : String(d.getDate()),
      full: dayTitle.format(d),
    };
  if (unit === 'week')
    return {
      short: t('W{week}', { week: weekNumber(startOfWeek(d, weekStartsOn)) }),
      full: periodLabel(r, 'week', weekStartsOn),
    };
  return { short: monthShort.format(d), full: periodLabel(r, 'month', weekStartsOn) };
}

const h = (ms: number) => t('{hours} h', { hours: formatHours(ms) });

export interface HoursChartProps {
  byDay: Map<string, Entry[]>;
  projects: Map<string, Project>;
  range: DayRange;
  weekStartsOn: number;
  now: number;
  /** A column was clicked (or chosen with Enter). */
  onPick: (range: DayRange, unit: ChartUnit) => void;
}

/**
 * Hours per day, week or month of the report period, stacked by project in the projects' colors.
 * Hover or arrow keys show a column's numbers; the table view lists them all.
 */
export function HoursChart(p: HoursChartProps) {
  const { range, weekStartsOn } = p;
  const units = chartUnits(range, weekStartsOn);
  // A unit picked for one period; changing the period goes back to its default.
  const periodKey = `${range.from}/${range.to}`;
  const [choice, setChoice] = useState<{ unit: ChartUnit; for: string } | null>(null);
  if (choice && choice.for !== periodKey) setChoice(null);
  const unit =
    choice && choice.for === periodKey && units.includes(choice.unit)
      ? choice.unit
      : defaultUnit(range, weekStartsOn);
  const [view, setView] = useState<'chart' | 'table'>('chart');
  const chart = useMemo(
    () => hoursChart(p.byDay, p.projects, range, unit, weekStartsOn, p.now),
    [p.byDay, p.projects, range, unit, weekStartsOn, p.now],
  );
  const [active, setActive] = useState<number | null>(null);
  const [plot, setPlot] = useState<HTMLDivElement | null>(null);
  const width = useWidth(plot);

  const { buckets, series } = chart;
  const cols = buckets.length;
  const ticks = hourTicks(hoursOfMs(chart.maxMs));
  const top = ticks[ticks.length - 1];
  const pct = (ms: number) => (hoursOfMs(ms) / top) * 100;
  // Labels under the columns: weekday names when there's room, and only every n-th when crowded.
  const colPx = cols ? width / cols : 0;
  const wide = unit === 'day' && colPx >= 52;
  const minLabelPx = wide ? 48 : unit === 'day' ? 20 : 30;
  const every = colPx ? Math.max(1, Math.ceil(minLabelPx / colPx)) : 1;
  const today = dayKey(p.now);

  if (chart.maxMs === 0) return null;
  const label = (b: ChartBucket) => names(b.range, unit, weekStartsOn, wide);
  const shown = active === null ? null : buckets[active];

  const onKey = (e: React.KeyboardEvent) => {
    const move = (i: number) => setActive(Math.max(0, Math.min(cols - 1, i)));
    if (e.key === 'ArrowRight') move((active ?? -1) + 1);
    else if (e.key === 'ArrowLeft') move((active ?? cols) - 1);
    else if (e.key === 'Home') move(0);
    else if (e.key === 'End') move(cols - 1);
    else if (e.key === 'Enter' && shown) p.onPick(shown.range, unit);
    else if (e.key === 'Escape') setActive(null);
    else return;
    e.preventDefault();
  };

  return (
    <section className="rv-section rv-chart" data-testid="hours-chart">
      <div className="rv-toolbar">
        <h2>{HEADING[unit]}</h2>
        {series.length > 1 && (
          <ul className="hc-legend" aria-label={t('Projects')}>
            {series.map((s) => (
              <li key={s.key}>
                <i style={{ background: colorOf(s) }} />
                {s.name}
              </li>
            ))}
          </ul>
        )}
        <span className="spacer" />
        {units.length > 1 && (
          <div className="seg" role="group" aria-label={t('Columns')}>
            {units.map((u) => (
              <button
                key={u}
                aria-pressed={u === unit}
                onClick={() => setChoice({ unit: u, for: periodKey })}
              >
                {UNIT_LABEL[u]}
              </button>
            ))}
          </div>
        )}
        <div className="seg" role="group" aria-label={t('Show as')}>
          <button
            aria-pressed={view === 'chart'}
            onClick={() => setView('chart')}
            aria-label={t('Chart')}
            title={t('Chart')}
          >
            <BarChart3 size={14} />
          </button>
          <button
            aria-pressed={view === 'table'}
            onClick={() => setView('table')}
            aria-label={t('Table')}
            title={t('Table')}
          >
            <Table2 size={14} />
          </button>
        </div>
      </div>

      {view === 'table' ? (
        <table className="rv-table hc-table" data-testid="hours-table">
          <thead>
            <tr>
              <th>{UNIT_NAME[unit]}</th>
              {series.map((s) => (
                <th key={s.key} className="num">
                  <span className="hc-th">
                    <i style={{ background: colorOf(s) }} />
                    {s.name}
                  </span>
                </th>
              ))}
              <th className="num">{t('Billable')}</th>
              <th className="num">{t('Total')}</th>
            </tr>
          </thead>
          <tbody>
            {buckets.map((b) => (
              <tr key={b.range.from}>
                <td>{label(b).full}</td>
                {b.values.map((v, i) => (
                  <td key={series[i].key} className="num">
                    {v ? formatHours(v) : <span className="muted">–</span>}
                  </td>
                ))}
                <td className="num">{formatHours(b.billableMs)}</td>
                <td className="num strong">{formatHours(b.ms)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div className="hc" style={{ '--cols': cols } as React.CSSProperties}>
          <div className="hc-y" aria-hidden style={{ height: PLOT_PX }}>
            {ticks.map((tick) => (
              <span key={tick} style={{ bottom: `${(tick / top) * 100}%` }}>
                {formatHours(tick * 3_600_000)}
              </span>
            ))}
          </div>
          <div
            ref={setPlot}
            className="hc-plot"
            style={{ height: PLOT_PX }}
            tabIndex={0}
            role="group"
            aria-label={PLOT_LABEL[unit]}
            onKeyDown={onKey}
            onPointerLeave={() => setActive(null)}
            onBlur={() => setActive(null)}
          >
            {ticks.map((tick) => (
              <div
                key={tick}
                className={`hc-grid ${tick === 0 ? 'base' : ''}`}
                style={{ bottom: `${(tick / top) * 100}%` }}
              />
            ))}
            <div className="hc-cols">
              {buckets.map((b, i) => {
                const d = fromDayKey(b.range.from);
                const weekend = unit === 'day' && (d.getDay() === 0 || d.getDay() === 6);
                return (
                  <div
                    key={b.range.from}
                    className={`hc-col ${weekend ? 'weekend' : ''} ${active === i ? 'active' : ''}`}
                    data-from={b.range.from}
                    onPointerEnter={() => setActive(i)}
                    onClick={() => p.onPick(b.range, unit)}
                  >
                    {b.ms > 0 && (
                      <div className="hc-stack" style={{ height: `${pct(b.ms)}%` }}>
                        {b.values.map((v, s) =>
                          v > 0 ? (
                            <div
                              key={series[s].key}
                              className="hc-seg"
                              style={{ flexGrow: v, background: colorOf(series[s]) }}
                            />
                          ) : null,
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            {shown && active !== null && (
              <Tooltip
                bucket={shown}
                series={series}
                title={label(shown).full}
                hint={HINT[unit]}
                left={((active + 0.5) / cols) * 100}
                flip={active + 0.5 > cols / 2}
              />
            )}
            <div className="sr-only" aria-live="polite">
              {shown
                ? t('{period}: {hours}, {billable} billable. {projects}', {
                    period: label(shown).full,
                    hours: h(shown.ms),
                    billable: h(shown.billableMs),
                    projects: series
                      .map((s, i) => (shown.values[i] ? `${s.name} ${h(shown.values[i])}` : ''))
                      .filter(Boolean)
                      .join(', '),
                  })
                : ''}
            </div>
          </div>
          <div className="hc-x" aria-hidden>
            {buckets.map((b, i) => (
              <span
                key={b.range.from}
                className={`${b.range.from > today ? 'future' : ''} ${active === i ? 'active' : ''}`}
              >
                {i % every === 0 ? label(b).short : ''}
              </span>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

/** One column's numbers: the total first, then each project with a short line in its color. */
function Tooltip(p: {
  bucket: ChartBucket;
  series: ChartSeries[];
  title: string;
  hint: string;
  left: number;
  flip: boolean;
}) {
  const { bucket } = p;
  return (
    <div
      className={`hc-tip ${p.flip ? 'flip' : ''}`}
      style={{ left: `${p.left}%` }}
      data-testid="hours-tip"
    >
      <div className="hc-tip-title">{p.title}</div>
      <div className="hc-tip-total">
        <strong>{h(bucket.ms)}</strong>
        {bucket.ms > 0 && <span>{t('{hours} billable', { hours: h(bucket.billableMs) })}</span>}
      </div>
      {p.series.map((s, i) =>
        bucket.values[i] > 0 ? (
          <div key={s.key} className="hc-tip-row">
            <i style={{ background: colorOf(s) }} />
            <strong>{formatHours(bucket.values[i])}</strong>
            <span>{s.name}</span>
          </div>
        ) : null,
      )}
      <div className="hc-tip-hint">{p.hint}</div>
    </div>
  );
}

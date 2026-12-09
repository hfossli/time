import { locale, t } from '../lib/i18n.ts';
import { BarChart3, Table2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { Entry } from '../../shared/types.ts';
import { useWidth } from '../hooks.ts';
import { accumulation, comparedWithPrevious, hoursOfMs, hourTicks } from '../lib/chart.ts';
import { formatHours } from '../lib/money.ts';
import { type DayRange, periodKind, periodTitle, rangeDays } from '../lib/period.ts';
import { fromDayKey } from '../lib/time.ts';

const PLOT_PX = 170;
/** Room right of the plot for the end labels. */
const LABEL_PX = 92;

const h = (ms: number) => t('{hours} h', { hours: formatHours(ms) });
const dayTitle = new Intl.DateTimeFormat(locale, {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
});
const weekday = new Intl.DateTimeFormat(locale, { weekday: 'short' });
const monthShort = new Intl.DateTimeFormat(locale, { month: 'short' });

/** "November" for a month, "Week 48", "Q3", "2025"; "the 75 days before" for a custom span. */
/** How the period compares with the previous one, e.g. "3.5 h ahead of October at this point". */
function paceText(diffMs: number, over: boolean, previous: string): string {
  const vars = { hours: h(Math.abs(diffMs)), period: previous };
  if (diffMs === 0) return t('Same as {period}', { period: previous });
  if (over)
    return diffMs > 0
      ? t('{hours} more than {period}', vars)
      : t('{hours} less than {period}', vars);
  return diffMs > 0
    ? t('{hours} ahead of {period} at this point', vars)
    : t('{hours} behind {period} at this point', vars);
}

function nameOf(r: DayRange, weekStartsOn: number, isPrevious: boolean) {
  if (periodKind(r, weekStartsOn) === 'custom')
    return isPrevious ? t('the {days} days before', { days: rangeDays(r) }) : t('This period');
  return periodTitle(r, weekStartsOn).main;
}

export interface AccumulationChartProps {
  byDay: Map<string, Entry[]>;
  range: DayRange;
  weekStartsOn: number;
  now: number;
}

/**
 * The hours added up day by day through the report period, against the previous period of the same
 * kind (the gray line): are you ahead of last month's pace or behind it?
 */
export function AccumulationChart(p: AccumulationChartProps) {
  const { range, weekStartsOn } = p;
  const acc = useMemo(
    () => accumulation(p.byDay, range, weekStartsOn, p.now),
    [p.byDay, range, weekStartsOn, p.now],
  );
  const [view, setView] = useState<'chart' | 'table'>('chart');
  const [active, setActive] = useState<number | null>(null);
  const [plot, setPlot] = useState<HTMLDivElement | null>(null);
  const width = useWidth(plot);

  const { points, last } = acc;
  const n = points.length;
  const current = last >= 0 ? points[last].ms : 0;
  const lastPrevious = points.findLastIndex((pt) => pt.previousMs !== null);
  const showPrevious = acc.previousTotalMs > 0;
  if (current === 0 && !showPrevious) return null;

  const name = nameOf(range, weekStartsOn, false);
  const previousName = nameOf(acc.previous, weekStartsOn, true);
  const compared = comparedWithPrevious(acc);
  const maxMs = Math.max(current, showPrevious ? (points[lastPrevious]?.previousMs ?? 0) : 0);
  const ticks = hourTicks(hoursOfMs(maxMs));
  const top = ticks[ticks.length - 1];

  // Day i's total sits at the end of day i; the line starts from zero at the period's start.
  const plotW = Math.max(0, width - LABEL_PX);
  const x = (i: number) => ((i + 1) / n) * plotW;
  const y = (ms: number) => PLOT_PX - (hoursOfMs(ms) / top) * PLOT_PX;
  const path = (values: (number | null)[]) => {
    let d = `M 0 ${PLOT_PX}`;
    values.forEach((v, i) => {
      if (v !== null) d += ` L ${x(i).toFixed(1)} ${y(v).toFixed(1)}`;
    });
    return d;
  };
  const currentValues = points.slice(0, last + 1).map((pt) => pt.ms);
  const previousValues = points.map((pt) => pt.previousMs);
  const line = path(currentValues);
  const area = last >= 0 ? `${line} L ${x(last).toFixed(1)} ${PLOT_PX} Z` : '';

  // Labels under the axis: weekdays for a week, days for a month, months beyond.
  const labels = points
    .map((pt, i) => {
      const d = fromDayKey(pt.day);
      if (n <= 7) return { i, text: weekday.format(d) };
      if (n <= 62) return { i, text: String(d.getDate()) };
      return d.getDate() === 1 ? { i, text: monthShort.format(d) } : null;
    })
    .filter((l) => l !== null);
  // …thinned out so they never touch.
  const minGap = n <= 7 ? 40 : n <= 62 ? 22 : 30;
  const thinned: typeof labels = [];
  for (const l of labels)
    if (!thinned.length || x(l.i) - x(thinned[thinned.length - 1].i) >= minGap) thinned.push(l);

  const indexAt = (clientX: number) => {
    const rect = plot!.getBoundingClientRect();
    return Math.max(0, Math.min(n - 1, Math.round(((clientX - rect.left) / plotW) * n) - 1));
  };
  const onKey = (e: React.KeyboardEvent) => {
    const move = (i: number) => setActive(Math.max(0, Math.min(n - 1, i)));
    if (e.key === 'ArrowRight') move((active ?? -1) + 1);
    else if (e.key === 'ArrowLeft') move((active ?? (last >= 0 ? last : n)) - 1);
    else if (e.key === 'Home') move(0);
    else if (e.key === 'End') move(last >= 0 ? last : n - 1);
    else if (e.key === 'Escape') setActive(null);
    else return;
    e.preventDefault();
  };

  const shown = active === null ? null : points[active];
  const endY = y(current);
  const previousEndY = showPrevious ? y(points[lastPrevious].previousMs ?? 0) : 0;
  // The gray line's end label only where it won't sit on top of the other one.
  const labelPrevious =
    showPrevious && (last < 0 || x(last) < plotW - 60 || Math.abs(previousEndY - endY) >= 18);

  return (
    <section className="rv-section rv-chart" data-testid="accumulation-chart">
      <div className="rv-toolbar">
        <h2>{t('Accumulated hours')}</h2>
        <ul className="hc-legend" aria-label={t('Lines')}>
          <li>
            <i className="ac-key current" />
            {name}
          </li>
          {showPrevious && (
            <li>
              <i className="ac-key previous" />
              {previousName}
            </li>
          )}
        </ul>
        {compared && (
          <span className="ac-pace" data-testid="accumulation-pace">
            {paceText(compared.diffMs, compared.over, previousName)}
          </span>
        )}
        <span className="spacer" />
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
        <table className="rv-table hc-table" data-testid="accumulation-table">
          <thead>
            <tr>
              <th>{t('Day')}</th>
              <th className="num">{name}</th>
              <th className="num">{t('Billable')}</th>
              {showPrevious && <th className="num">{previousName}</th>}
            </tr>
          </thead>
          <tbody>
            {points.map((pt, i) => (
              <tr key={pt.day}>
                <td>{dayTitle.format(fromDayKey(pt.day))}</td>
                <td className="num strong">{i <= last ? formatHours(pt.ms) : '–'}</td>
                <td className="num">{i <= last ? formatHours(pt.billableMs) : '–'}</td>
                {showPrevious && (
                  <td className="num">
                    {pt.previousMs === null ? '–' : formatHours(pt.previousMs)}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div className="hc ac">
          <div className="hc-y" aria-hidden style={{ height: PLOT_PX }}>
            {ticks.map((tick) => (
              <span key={tick} style={{ bottom: `${(tick / top) * 100}%` }}>
                {formatHours(tick * 3_600_000)}
              </span>
            ))}
          </div>
          <div
            ref={setPlot}
            className="hc-plot ac-plot"
            style={{ height: PLOT_PX }}
            tabIndex={0}
            role="group"
            aria-label={
              showPrevious
                ? t(
                    'Accumulated hours, {period} against {previous}. Use the arrow keys to read each day.',
                    { period: name, previous: previousName },
                  )
                : t('Accumulated hours, {period}. Use the arrow keys to read each day.', {
                    period: name,
                  })
            }
            onKeyDown={onKey}
            onPointerMove={(e) => setActive(indexAt(e.clientX))}
            onPointerLeave={() => setActive(null)}
            onBlur={() => setActive(null)}
          >
            {ticks.map((tick) => (
              <div
                key={tick}
                className={`hc-grid ${tick === 0 ? 'base' : ''}`}
                style={{ bottom: `${(tick / top) * 100}%`, right: LABEL_PX }}
              />
            ))}
            {width > 0 && (
              <svg className="ac-svg" width={width} height={PLOT_PX} aria-hidden>
                {showPrevious && <path className="ac-line previous" d={path(previousValues)} />}
                {last >= 0 && (
                  <>
                    <path className="ac-area" d={area} />
                    <path className="ac-line current" d={line} />
                    <circle className="ac-dot current" cx={x(last)} cy={endY} r={4} />
                  </>
                )}
                {shown && active !== null && (
                  <>
                    <line className="ac-cross" x1={x(active)} x2={x(active)} y1={0} y2={PLOT_PX} />
                    {showPrevious && shown.previousMs !== null && (
                      <circle
                        className="ac-dot previous"
                        cx={x(active)}
                        cy={y(shown.previousMs)}
                        r={4}
                      />
                    )}
                    {active <= last && (
                      <circle className="ac-dot current" cx={x(active)} cy={y(shown.ms)} r={4} />
                    )}
                  </>
                )}
              </svg>
            )}
            {last >= 0 && width > 0 && (
              <span
                className="ac-end current"
                style={{ left: x(last) + 10, top: endY }}
                data-testid="accumulation-total"
              >
                {h(current)}
              </span>
            )}
            {labelPrevious && width > 0 && (
              <span
                className="ac-end previous"
                style={{ left: x(lastPrevious) + 10, top: previousEndY }}
              >
                {h(points[lastPrevious].previousMs ?? 0)}
              </span>
            )}
            {shown && active !== null && (
              <div
                className={`hc-tip ${x(active) > plotW / 2 ? 'flip' : ''}`}
                style={{ left: x(active) }}
                data-testid="accumulation-tip"
              >
                <div className="hc-tip-title">{dayTitle.format(fromDayKey(shown.day))}</div>
                {active <= last ? (
                  <div className="hc-tip-total">
                    <strong>{h(shown.ms)}</strong>
                    <span>{t('{hours} billable', { hours: h(shown.billableMs) })}</span>
                  </div>
                ) : (
                  <div className="hc-tip-total">
                    <span>{t('Not yet')}</span>
                  </div>
                )}
                {showPrevious && shown.previousMs !== null && (
                  <div className="hc-tip-row">
                    <i className="ac-key previous" />
                    <strong>{formatHours(shown.previousMs)}</strong>
                    <span>
                      {t('{period}, day {day}', { period: previousName, day: active + 1 })}
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>
          <div className="ac-x" aria-hidden style={{ width: plotW }}>
            {thinned.map((l) => (
              <span key={l.i} style={{ left: x(l.i) }}>
                {l.text}
              </span>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

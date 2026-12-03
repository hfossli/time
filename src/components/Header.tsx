import { ChevronDown, ChevronLeft, ChevronRight, History, X } from 'lucide-react';
import { useState } from 'react';
import { dayKey, fromDayKey } from '../lib/time.ts';
import { DatePicker } from './DatePicker.tsx';
import { MonthPicker } from './MonthPicker.tsx';
import { periodTitle, weekNumber } from '../lib/period.ts';
import { useData } from '../store/data.ts';
import { toggleChanges, useTimeMachine } from '../store/timeMachine.ts';
import {
  dayPeriod,
  goToday,
  navUnit,
  openDialog,
  step,
  type TableUnit,
  ui,
  useUi,
  visibleRange,
} from '../store/ui.ts';

export function rangeTitle(s: ReturnType<typeof ui.get>): { main: string; sub?: string } {
  const period = dayPeriod(s);
  if (period) return periodTitle(period, s.weekStartsOn);
  const range = visibleRange(s);
  const unit = navUnit(s);
  if (!range || !unit) return { main: 'All time' };
  const fmt = (o: Intl.DateTimeFormatOptions, d = range.from) =>
    new Intl.DateTimeFormat(undefined, o).format(d);
  switch (unit) {
    case 'day':
      return {
        main: fmt({ weekday: 'long', day: 'numeric', month: 'long' }),
        sub: fmt({ year: 'numeric' }),
      };
    case 'week': {
      const last = new Date(range.to.getTime() - 1);
      const sameMonth = last.getMonth() === range.from.getMonth();
      const main = sameMonth
        ? `${fmt({ month: 'long' })} ${range.from.getDate()}–${last.getDate()}`
        : `${fmt({ day: 'numeric', month: 'short' })} – ${fmt({ day: 'numeric', month: 'short' }, last)}`;
      return { main, sub: `Week ${weekNumber(range.from)}, ${last.getFullYear()}` };
    }
    case 'month':
      return { main: fmt({ month: 'long' }), sub: fmt({ year: 'numeric' }) };
    case 'year':
      return { main: fmt({ year: 'numeric' }) };
  }
}

const TABLE_UNITS: { unit: TableUnit; label: string }[] = [
  { unit: 'week', label: 'Week' },
  { unit: 'month', label: 'Month' },
  { unit: 'year', label: 'Year' },
  { unit: 'all', label: 'All' },
  { unit: 'custom', label: 'Custom' },
];

export function Header() {
  const s = useUi((st) => st);
  const projects = useData((st) => st.projects);
  const title = rangeTitle(s);
  const filterProject = s.projectFilter ? projects.get(s.projectFilter) : null;
  const canNavigate = dayPeriod(s) !== null || navUnit(s) !== null;
  const changesOpen = useTimeMachine((t) => t.open);
  const [picker, setPicker] = useState<HTMLElement | null>(null);

  return (
    <header className="header">
      {canNavigate && (
        <>
          <button className="btn secondary sm" onClick={goToday} title="Today (T)">
            Today
          </button>
          <button
            className="btn icon sm"
            onClick={() => step(-1)}
            title="Previous ([)"
            aria-label="Previous"
          >
            <ChevronLeft size={16} />
          </button>
          <button
            className="btn icon sm"
            onClick={() => step(1)}
            title="Next (])"
            aria-label="Next"
          >
            <ChevronRight size={16} />
          </button>
        </>
      )}
      {s.view === 'month' || s.view === 'week' || s.view === 'day' ? (
        <>
          <button
            className="header-title pick"
            data-testid="range-title"
            aria-haspopup="dialog"
            aria-expanded={picker !== null}
            title={`Pick a ${s.view}`}
            onClick={(e) => setPicker(picker ? null : e.currentTarget)}
          >
            <span className="title-text">
              {title.main}
              {title.sub && <span className="sub">{title.sub}</span>}
            </span>
            <ChevronDown size={14} className="chev" />
          </button>
          {picker && s.view === 'month' && (
            <MonthPicker
              anchor={picker}
              value={s.date}
              onSelect={(month) => ui.set({ date: month })}
              onClose={() => setPicker(null)}
            />
          )}
          {picker && s.view !== 'month' && (
            <DatePicker
              anchor={picker}
              value={dayKey(s.date)}
              mode={s.view === 'week' ? 'week' : 'day'}
              onSelect={(day) => ui.set({ date: fromDayKey(day) })}
              onClose={() => setPicker(null)}
            />
          )}
        </>
      ) : (
        <h1 className="header-title" data-testid="range-title">
          {title.main}
          {title.sub && <span className="sub">{title.sub}</span>}
        </h1>
      )}
      {s.view === 'table' && (
        <div className="seg" role="group" aria-label="Table period">
          {TABLE_UNITS.map((t) => (
            <button
              key={t.unit}
              aria-pressed={s.tableUnit === t.unit}
              onClick={() =>
                t.unit === 'custom'
                  ? openDialog({ kind: 'table-range' })
                  : ui.set({ tableUnit: t.unit })
              }
              title={
                t.unit === 'custom' ? 'Pick any period: weeks, months, quarters or a span' : ''
              }
            >
              {t.label}
            </button>
          ))}
        </div>
      )}
      {s.projectFilter !== null && (
        <span className="filter-chip">
          <span
            className={`dot ${filterProject ? '' : 'none'}`}
            style={{ '--c': filterProject?.color } as React.CSSProperties}
          />
          {filterProject?.name ?? 'No project'}
          <button
            className="btn icon sm"
            style={{ width: 18, height: 18 }}
            onClick={() => ui.set({ projectFilter: null })}
            aria-label="Clear filter"
          >
            <X size={12} />
          </button>
        </span>
      )}
      <div className="spacer" />
      <button
        className="btn secondary sm icon changes-btn"
        aria-pressed={changesOpen}
        onClick={toggleChanges}
        title="Changes: scrub back through everything you’ve done (H)"
        aria-label="Changes"
      >
        <History size={15} />
      </button>
    </header>
  );
}

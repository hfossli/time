import {
  CalendarDays,
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  Columns3,
  History,
  ReceiptText,
  Table2,
  X,
} from 'lucide-react';
import { periodTitle, weekNumber } from '../lib/period.ts';
import { useData } from '../store/data.ts';
import { toggleChanges, useTimeMachine } from '../store/timeMachine.ts';
import {
  goToday,
  navUnit,
  setView,
  step,
  type TableUnit,
  ui,
  useUi,
  type ViewKind,
  visibleRange,
} from '../store/ui.ts';
import { Timer } from './Timer.tsx';

const VIEWS: { kind: ViewKind; label: string; icon: typeof CalendarDays; key: string }[] = [
  { kind: 'month', label: 'Month', icon: CalendarDays, key: '1' },
  { kind: 'week', label: 'Week', icon: Columns3, key: '2' },
  { kind: 'day', label: 'Day', icon: CalendarRange, key: '3' },
  { kind: 'table', label: 'Table', icon: Table2, key: '4' },
  { kind: 'reports', label: 'Reports', icon: ReceiptText, key: '5' },
];

export function rangeTitle(s: ReturnType<typeof ui.get>): { main: string; sub?: string } {
  if (s.view === 'reports') return periodTitle(s.reportRange, s.weekStartsOn);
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
];

export function Header() {
  const s = useUi((st) => st);
  const projects = useData((st) => st.projects);
  const title = rangeTitle(s);
  const filterProject = s.projectFilter ? projects.get(s.projectFilter) : null;
  const canNavigate = s.view === 'reports' || navUnit(s) !== null;
  const changesOpen = useTimeMachine((t) => t.open);

  return (
    <header className="header">
      <div className="seg" role="group" aria-label="View">
        {VIEWS.map((v) => (
          <button
            key={v.kind}
            aria-pressed={s.view === v.kind}
            onClick={() => setView(v.kind)}
            title={`${v.label} view (${v.key})`}
          >
            <v.icon size={14} />
            {v.label}
          </button>
        ))}
      </div>
      {canNavigate && (
        <>
          <button
            className="btn secondary sm"
            onClick={goToday}
            title="Today (T)"
            style={{ marginLeft: 6 }}
          >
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
      <h1 className="header-title" data-testid="range-title">
        {title.main}
        {title.sub && <span className="sub">{title.sub}</span>}
      </h1>
      {s.view === 'table' && (
        <div className="seg" role="group" aria-label="Table period">
          {TABLE_UNITS.map((t) => (
            <button
              key={t.unit}
              aria-pressed={s.tableUnit === t.unit}
              onClick={() => ui.set({ tableUnit: t.unit })}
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
        className="btn secondary sm changes-btn"
        aria-pressed={changesOpen}
        onClick={toggleChanges}
        title="Changes: scrub back through everything you’ve done (H)"
        aria-label="Changes"
      >
        <History size={14} />
        <span className="label">Changes</span>
      </button>
      <Timer />
    </header>
  );
}

import {
  CalendarDays,
  CalendarPlus,
  CalendarRange,
  Check,
  Clock,
  TriangleAlert,
  Columns3,
  Keyboard,
  Moon,
  MoreHorizontal,
  Plus,
  Search,
  Sun,
  ReceiptText,
  Table2,
} from 'lucide-react';
import { useMemo } from 'react';
import { openNewEntry } from '../actions.ts';
import { modKey, useNow, useProjectList } from '../hooks.ts';
import { totalsByProject } from '../lib/stats.ts';
import { formatDuration } from '../lib/time.ts';
import { paintToggle } from '../paintToggle.ts';
import { setCalendarShown, toggleCalendar, useCalendars } from '../store/calendars.ts';
import { useData } from '../store/data.ts';
import {
  openDialog,
  setView,
  toggleTheme,
  ui,
  useUi,
  type ViewKind,
  visibleRange,
} from '../store/ui.ts';

const NAV: { kind: ViewKind; label: string; icon: typeof Clock; key: string }[] = [
  { kind: 'month', label: 'Month', icon: CalendarDays, key: '1' },
  { kind: 'week', label: 'Week', icon: Columns3, key: '2' },
  { kind: 'day', label: 'Day', icon: CalendarRange, key: '3' },
  { kind: 'table', label: 'Table', icon: Table2, key: '4' },
  { kind: 'reports', label: 'Reports', icon: ReceiptText, key: '5' },
];

export function Sidebar() {
  const view = useUi((s) => s.view);
  const theme = useUi((s) => s.theme);
  const filter = useUi((s) => s.projectFilter);
  const range = useUi((s) => visibleRange(s)?.from.getTime() ?? null);
  const rangeEnd = useUi((s) => visibleRange(s)?.to.getTime() ?? null);
  const entries = useData((s) => s.entries);
  const projects = useProjectList();
  const calendars = useCalendars();
  const now = useNow(60_000);

  const totals = useMemo(
    () => totalsByProject(entries.values(), range ?? -Infinity, rangeEnd ?? Infinity, now),
    [entries, range, rangeEnd, now],
  );
  const total = [...totals.values()].reduce((a, b) => a + b, 0);
  const unassigned = totals.get('') ?? 0;

  const toggleFilter = (id: string) => ui.set({ projectFilter: filter === id ? null : id });

  return (
    <nav className="sidebar" aria-label="Sidebar">
      <div className="ws">
        <span className="ws-logo">
          <Clock size={13} strokeWidth={2.5} />
        </span>
        Time
        <span className="ws-spacer" />
        <button
          className="btn icon sm"
          title={`Command menu (${modKey}K)`}
          onClick={() => openDialog({ kind: 'palette' })}
          aria-label="Command menu"
        >
          <Search size={15} />
        </button>
        <button
          className="btn icon sm"
          title="New entry (C)"
          onClick={() => openNewEntry()}
          aria-label="New entry"
        >
          <Plus size={16} />
        </button>
      </div>

      {NAV.map((n) => (
        <button
          key={n.kind}
          className="nav-item"
          aria-current={view === n.kind}
          onClick={() => setView(n.kind)}
        >
          <n.icon size={15} />
          <span className="grow">{n.label}</span>
          <span className="kbd">{n.key}</span>
        </button>
      ))}

      <div className="nav-title">
        <span>Projects</span>
        <button
          className="btn icon sm"
          title="New project"
          aria-label="New project"
          onClick={() => openDialog({ kind: 'project', projectId: null })}
        >
          <Plus size={14} />
        </button>
      </div>
      <button
        className="nav-item"
        data-project-row="all"
        aria-current={filter === null}
        onClick={() => ui.set({ projectFilter: null })}
      >
        <span className="dot" style={{ '--c': 'var(--text-3)' } as React.CSSProperties} />
        <span className="grow">All projects</span>
        <span className="meta num">{formatDuration(total)}</span>
      </button>
      {projects.map((p) => (
        <div
          key={p.id}
          className="nav-item"
          data-project-row={p.id}
          role="button"
          tabIndex={0}
          aria-current={filter === p.id}
          onClick={() => toggleFilter(p.id)}
          onKeyDown={(e) => e.key === 'Enter' && toggleFilter(p.id)}
        >
          <span className="dot" style={{ '--c': p.color } as React.CSSProperties} />
          <span className="grow">{p.name}</span>
          <button
            className="btn icon sm more"
            style={{ width: 20, height: 20 }}
            aria-label={`Edit ${p.name}`}
            onClick={(e) => {
              e.stopPropagation();
              openDialog({ kind: 'project', projectId: p.id });
            }}
          >
            <MoreHorizontal size={14} />
          </button>
          <span className="meta num">{formatDuration(totals.get(p.id) ?? 0)}</span>
        </div>
      ))}
      {(unassigned > 0 || filter === '') && (
        <button
          className="nav-item"
          data-project-row=""
          aria-current={filter === ''}
          onClick={() => toggleFilter('')}
        >
          <span className="dot none" />
          <span className="grow">No project</span>
          <span className="meta num">{formatDuration(unassigned)}</span>
        </button>
      )}

      <div className="nav-title">
        <span>Calendars</span>
        <button
          className="btn icon sm"
          title="Add a calendar: subscribe, or import an .ics file"
          aria-label="Add a calendar"
          onClick={() => openDialog({ kind: 'calendar', calendarId: null })}
        >
          <Plus size={14} />
        </button>
      </div>
      {calendars.length === 0 && (
        <button
          className="nav-item cal-invite"
          onClick={() => openDialog({ kind: 'calendar', calendarId: null })}
        >
          <CalendarPlus size={14} />
          <span className="grow">Add your calendar to see what isn’t tracked</span>
        </button>
      )}
      {calendars.map((c) => (
        <div
          key={c.id}
          className={`nav-item cal-row ${c.hidden ? 'off' : ''}`}
          data-calendar-row={c.id}
          role="checkbox"
          aria-checked={!c.hidden}
          tabIndex={0}
          aria-label={c.name}
          title={`${c.hidden ? 'Show' : 'Hide'} ${c.name} — drag over the others to do the same to them`}
          {...paintToggle('calendars', !c.hidden, (shown) => setCalendarShown(c, shown))}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' && e.key !== ' ') return;
            e.preventDefault();
            toggleCalendar(c);
          }}
        >
          <span className="cal-check" style={{ '--c': c.color } as React.CSSProperties}>
            {!c.hidden && <Check size={10} strokeWidth={3.5} />}
          </span>
          <span className="grow">{c.name}</span>
          {c.error && (
            <span className="cal-error" title={c.error} aria-label={c.error}>
              <TriangleAlert size={13} />
            </span>
          )}
          <button
            className="btn icon sm more"
            style={{ width: 20, height: 20 }}
            aria-label={`Edit ${c.name}`}
            onClick={(e) => {
              e.stopPropagation();
              openDialog({ kind: 'calendar', calendarId: c.id });
            }}
          >
            <MoreHorizontal size={14} />
          </button>
        </div>
      ))}

      <div className="sidebar-footer">
        <button
          className="btn icon"
          onClick={toggleTheme}
          title="Toggle theme"
          aria-label="Toggle theme"
        >
          {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
        </button>
        <button
          className="btn icon"
          onClick={() => openDialog({ kind: 'shortcuts' })}
          title="Keyboard shortcuts (?)"
          aria-label="Keyboard shortcuts"
        >
          <Keyboard size={15} />
        </button>
      </div>
    </nav>
  );
}

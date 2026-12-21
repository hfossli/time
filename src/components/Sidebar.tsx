import {
  CalendarDays,
  CalendarPlus,
  CalendarRange,
  Check,
  Clock,
  TriangleAlert,
  Columns3,
  Keyboard,
  Heart,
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
import { nextTheme } from '../lib/theme.ts';
import { formatDuration } from '../lib/time.ts';
import { paintToggle } from '../paintToggle.ts';
import { useAccount } from '../store/auth.ts';
import { setCalendarShown, toggleCalendar, useCalendars } from '../store/calendars.ts';
import { useData } from '../store/data.ts';
import {
  openDialog,
  setProjectShown,
  setView,
  showOnlyProject,
  toggleProject,
  toggleTheme,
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
  const account = useAccount();
  const view = useUi((s) => s.view);
  const theme = useUi((s) => s.theme);
  const hidden = useUi((s) => s.hiddenProjects);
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
  // Every project with a checkbox to show or hide it, and last "No project": time without one.
  const rows = [
    ...projects.map((p) => ({ key: p.id, name: p.name, color: p.color })),
    { key: '', name: 'No project', color: '#8a8f98' },
  ];
  const keys = [...projects.map((p) => p.id), ''];
  const shownTotal = [...totals].reduce((sum, [k, ms]) => (hidden.includes(k) ? sum : sum + ms), 0);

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

      <div className="nav-title" data-project-row="all">
        <span>Projects</span>
        <span className="nav-total num" title="Hours of the projects shown, in this period">
          {formatDuration(shownTotal)}
        </span>
        <button
          className="btn icon sm"
          title="New project"
          aria-label="New project"
          onClick={() => openDialog({ kind: 'project', projectId: null })}
        >
          <Plus size={14} />
        </button>
      </div>
      {rows.map(({ key, name, color }) => {
        const shown = !hidden.includes(key);
        const paint = paintToggle('projects', shown, (on) => setProjectShown(key, on));
        return (
          <div
            key={key}
            className={`nav-item cal-row project-row ${shown ? '' : 'off'}`}
            data-project-row={key}
            role="checkbox"
            aria-checked={shown}
            aria-label={name}
            tabIndex={0}
            title={`${shown ? 'Hide' : 'Show'} ${name} — drag over the others to do the same · ⌥-click to show only ${name}`}
            {...paint}
            onPointerDown={(e) => {
              if (e.altKey && e.button === 0) {
                e.preventDefault();
                showOnlyProject(key, keys);
              } else paint.onPointerDown(e);
            }}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' && e.key !== ' ') return;
              e.preventDefault();
              if (e.altKey) showOnlyProject(key, keys);
              else toggleProject(key);
            }}
          >
            <span className="cal-check" style={{ '--c': color } as React.CSSProperties}>
              {shown && <Check size={10} strokeWidth={3.5} />}
            </span>
            <span className="grow">{name}</span>
            {key && (
              <button
                className="btn icon sm more"
                style={{ width: 20, height: 20 }}
                aria-label={`Edit ${name}`}
                onClick={(e) => {
                  e.stopPropagation();
                  openDialog({ kind: 'project', projectId: key });
                }}
              >
                <MoreHorizontal size={14} />
              </button>
            )}
            <span className="meta num">{formatDuration(totals.get(key) ?? 0)}</span>
          </div>
        );
      })}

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
          className="btn account-btn"
          onClick={() => openDialog({ kind: 'account' })}
          title={`${account.email} — account, passkeys, sign out`}
          aria-label="Account"
        >
          <span className="avatar" aria-hidden>
            {account.email[0]?.toUpperCase()}
          </span>
          <span className="account-btn-email">{account.email}</span>
        </button>
        <button
          className="btn icon"
          onClick={toggleTheme}
          title={`Switch to the ${nextTheme(theme)} theme`}
          aria-label="Switch theme"
          data-theme-next={nextTheme(theme)}
        >
          {theme === 'dark' ? (
            <Sun size={15} />
          ) : theme === 'light' ? (
            <Heart size={15} />
          ) : (
            <Moon size={15} />
          )}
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

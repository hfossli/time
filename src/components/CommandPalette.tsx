import {
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  CalendarPlus,
  CalendarRange,
  CircleSlash,
  Columns3,
  CornerUpLeft,
  CornerUpRight,
  Crosshair,
  History,
  Keyboard,
  StickyNote,
  type LucideIcon,
  Moon,
  Play,
  Plus,
  Square,
  ReceiptText,
  Table2,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { doRedo, doUndo, openNewEntry, openNewNote } from '../actions.ts';
import { modKey, useProjectList, useRunning } from '../hooks.ts';
import { startTimer, stopTimer } from '../store/data.ts';
import { toggleChanges } from '../store/timeMachine.ts';
import {
  closeDialog,
  goToday,
  openDialog,
  setView,
  setWeekStart,
  step,
  toggleTheme,
  ui,
  useUi,
} from '../store/ui.ts';
import { Modal } from './Modal.tsx';

interface Command {
  id: string;
  group: string;
  label: string;
  icon?: LucideIcon;
  color?: string;
  keys?: string[];
  run: () => void;
}

export function CommandPalette() {
  const projects = useProjectList();
  const running = useRunning();
  const weekStartsOn = useUi((s) => s.weekStartsOn);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);

  const commands = useMemo<Command[]>(() => {
    const list: Command[] = [
      {
        id: 'new',
        group: 'Entries',
        label: 'Track time',
        icon: Plus,
        keys: ['C'],
        run: () => openNewEntry(),
      },
      {
        id: 'note',
        group: 'Entries',
        label: 'New private note',
        icon: StickyNote,
        keys: ['N'],
        run: () => openNewNote(),
      },
      running
        ? {
            id: 'stop',
            group: 'Entries',
            label: 'Stop timer',
            icon: Square,
            keys: ['S'],
            run: stopTimer,
          }
        : {
            id: 'start',
            group: 'Entries',
            label: 'Start timer',
            icon: Play,
            keys: ['S'],
            run: () => startTimer(),
          },
      {
        id: 'undo',
        group: 'Entries',
        label: 'Undo',
        icon: CornerUpLeft,
        keys: [modKey, 'Z'],
        run: doUndo,
      },
      {
        id: 'redo',
        group: 'Entries',
        label: 'Redo',
        icon: CornerUpRight,
        keys: [modKey, '⇧', 'Z'],
        run: doRedo,
      },
      {
        id: 'month',
        group: 'View',
        label: 'Month view',
        icon: CalendarDays,
        keys: ['1'],
        run: () => setView('month'),
      },
      {
        id: 'week',
        group: 'View',
        label: 'Week view',
        icon: Columns3,
        keys: ['2'],
        run: () => setView('week'),
      },
      {
        id: 'day',
        group: 'View',
        label: 'Day view',
        icon: CalendarRange,
        keys: ['3'],
        run: () => setView('day'),
      },
      {
        id: 'table',
        group: 'View',
        label: 'Table view',
        icon: Table2,
        keys: ['4'],
        run: () => setView('table'),
      },
      {
        id: 'reports',
        group: 'View',
        label: 'Reports (monthly billing)',
        icon: ReceiptText,
        keys: ['5'],
        run: () => setView('reports'),
      },
      {
        id: 'changes',
        group: 'View',
        label: 'Changes (scrub back through every edit)',
        icon: History,
        keys: ['H'],
        run: toggleChanges,
      },
      {
        id: 'calendar',
        group: 'View',
        label: 'Add a calendar: subscribe or import .ics (see what isn’t tracked)',
        icon: CalendarPlus,
        run: () => openDialog({ kind: 'calendar', calendarId: null }),
      },
      {
        id: 'today',
        group: 'Navigate',
        label: 'Go to today',
        icon: Crosshair,
        keys: ['T'],
        run: goToday,
      },
      {
        id: 'prev',
        group: 'Navigate',
        label: 'Previous period',
        icon: ArrowLeft,
        keys: ['['],
        run: () => step(-1),
      },
      {
        id: 'next',
        group: 'Navigate',
        label: 'Next period',
        icon: ArrowRight,
        keys: [']'],
        run: () => step(1),
      },
      {
        id: 'all',
        group: 'Filter',
        label: 'Show all projects',
        icon: CircleSlash,
        run: () => ui.set({ projectFilter: null }),
      },
      ...projects.map((p) => ({
        id: `filter-${p.id}`,
        group: 'Filter',
        label: `Filter by ${p.name}`,
        color: p.color,
        run: () => ui.set({ projectFilter: p.id }),
      })),
      {
        id: 'new-project',
        group: 'Settings',
        label: 'New project',
        icon: Plus,
        run: () => openDialog({ kind: 'project', projectId: null }),
      },
      {
        id: 'week-start',
        group: 'Settings',
        label: weekStartsOn === 1 ? 'Start weeks on Sunday' : 'Start weeks on Monday',
        icon: CalendarDays,
        run: () => setWeekStart(weekStartsOn === 1 ? 0 : 1),
      },
      {
        id: 'theme',
        group: 'Settings',
        label: 'Toggle dark / light theme',
        icon: Moon,
        run: toggleTheme,
      },
      {
        id: 'shortcuts',
        group: 'Settings',
        label: 'Keyboard shortcuts',
        icon: Keyboard,
        keys: ['?'],
        run: () => openDialog({ kind: 'shortcuts' }),
      },
    ];
    return list;
  }, [projects, running, weekStartsOn]);

  const filtered = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return commands.filter((c) =>
      words.every((w) => `${c.label} ${c.group}`.toLowerCase().includes(w)),
    );
  }, [commands, query]);

  const run = (c: Command) => {
    closeDialog();
    c.run();
  };

  let lastGroup = '';
  return (
    <Modal onClose={closeDialog} label="Command menu">
      <input
        className="palette-input"
        autoFocus
        placeholder="Type a command or search…"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setActive((a) => Math.min(a + 1, filtered.length - 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, 0));
          } else if (e.key === 'Enter' && filtered[active]) {
            e.preventDefault();
            run(filtered[active]);
          }
        }}
      />
      <div className="palette-list" role="listbox">
        {filtered.length === 0 && <div className="palette-empty">No matching commands</div>}
        {filtered.map((c, i) => {
          const header = c.group !== lastGroup ? c.group : null;
          lastGroup = c.group;
          return (
            <div key={c.id}>
              {header && <div className="palette-group">{header}</div>}
              <button
                className="palette-item"
                role="option"
                aria-selected={i === active}
                data-active={i === active}
                onMouseMove={() => setActive(i)}
                onClick={() => run(c)}
                ref={i === active ? (el) => el?.scrollIntoView({ block: 'nearest' }) : undefined}
              >
                {c.icon ? (
                  <c.icon size={16} />
                ) : (
                  <span
                    className="dot"
                    style={{ '--c': c.color, margin: '0 3.5px' } as React.CSSProperties}
                  />
                )}
                <span className="grow">{c.label}</span>
                {c.keys?.map((k) => (
                  <span key={k} className="kbd">
                    {k}
                  </span>
                ))}
              </button>
            </div>
          );
        })}
      </div>
    </Modal>
  );
}

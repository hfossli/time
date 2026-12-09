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
  Languages,
  StickyNote,
  type LucideIcon,
  Moon,
  Plus,
  ReceiptText,
  Table2,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { doRedo, doUndo, openNewEntry, openNewNote } from '../actions.ts';
import { modKey, useProjectList } from '../hooks.ts';
import { LANGUAGES, language, setLanguage, t } from '../lib/i18n.ts';
import { toggleChanges } from '../store/timeMachine.ts';
import {
  closeDialog,
  goToday,
  openDialog,
  setView,
  setWeekStart,
  showAllProjects,
  showOnlyProject,
  step,
  toggleTheme,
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
  /** More words it's found by. */
  keywords?: string;
  run: () => void;
}

export function CommandPalette() {
  const projects = useProjectList();
  const weekStartsOn = useUi((s) => s.weekStartsOn);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);

  const commands = useMemo<Command[]>(() => {
    const list: Command[] = [
      {
        id: 'new',
        group: t('Entries'),
        label: t('Track time'),
        icon: Plus,
        keys: ['C'],
        run: () => openNewEntry(),
      },
      {
        id: 'note',
        group: t('Entries'),
        label: t('New private note'),
        icon: StickyNote,
        keys: ['N'],
        run: () => openNewNote(),
      },
      {
        id: 'undo',
        group: t('Entries'),
        label: t('Undo'),
        icon: CornerUpLeft,
        keys: [modKey, 'Z'],
        run: doUndo,
      },
      {
        id: 'redo',
        group: t('Entries'),
        label: t('Redo'),
        icon: CornerUpRight,
        keys: [modKey, '⇧', 'Z'],
        run: doRedo,
      },
      {
        id: 'month',
        group: t('View'),
        label: t('Month view'),
        icon: CalendarDays,
        keys: ['1'],
        run: () => setView('month'),
      },
      {
        id: 'week',
        group: t('View'),
        label: t('Week view'),
        icon: Columns3,
        keys: ['2'],
        run: () => setView('week'),
      },
      {
        id: 'day',
        group: t('View'),
        label: t('Day view'),
        icon: CalendarRange,
        keys: ['3'],
        run: () => setView('day'),
      },
      {
        id: 'table',
        group: t('View'),
        label: t('Table view'),
        icon: Table2,
        keys: ['4'],
        run: () => setView('table'),
      },
      {
        id: 'reports',
        group: t('View'),
        label: t('Reports (monthly billing)'),
        icon: ReceiptText,
        keys: ['5'],
        run: () => setView('reports'),
      },
      {
        id: 'changes',
        group: t('View'),
        label: t('Changes (scrub back through every edit)'),
        icon: History,
        keys: ['H'],
        run: toggleChanges,
      },
      {
        id: 'calendar',
        group: t('View'),
        label: t('Add a calendar: subscribe or import .ics (see what isn’t tracked)'),
        icon: CalendarPlus,
        run: () => openDialog({ kind: 'calendar', calendarId: null }),
      },
      {
        id: 'today',
        group: t('Navigate'),
        label: t('Go to today'),
        icon: Crosshair,
        keys: ['T'],
        run: goToday,
      },
      {
        id: 'prev',
        group: t('Navigate'),
        label: t('Previous period'),
        icon: ArrowLeft,
        keys: ['['],
        run: () => step(-1),
      },
      {
        id: 'next',
        group: t('Navigate'),
        label: t('Next period'),
        icon: ArrowRight,
        keys: [']'],
        run: () => step(1),
      },
      {
        id: 'all',
        group: t('Filter'),
        label: t('Show all projects'),
        icon: CircleSlash,
        run: showAllProjects,
      },
      ...projects.map((p) => ({
        id: `filter-${p.id}`,
        group: t('Filter'),
        label: t('Show only {name}', { name: p.name }),
        color: p.color,
        run: () => showOnlyProject(p.id, [...projects.map((q) => q.id), '']),
      })),
      {
        id: 'new-project',
        group: t('Settings'),
        label: t('New project'),
        icon: Plus,
        run: () => openDialog({ kind: 'project', projectId: null }),
      },
      {
        id: 'week-start',
        group: t('Settings'),
        label: weekStartsOn === 1 ? t('Start weeks on Sunday') : t('Start weeks on Monday'),
        icon: CalendarDays,
        run: () => setWeekStart(weekStartsOn === 1 ? 0 : 1),
      },
      {
        id: 'theme',
        group: t('Settings'),
        label: t('Toggle dark / light theme'),
        icon: Moon,
        run: toggleTheme,
      },
      {
        id: 'language',
        group: t('Settings'),
        label: language === 'ja' ? t('Switch to English') : t('Switch to 日本語'),
        icon: Languages,
        keywords: `${t('Language')} language`,
        run: () => setLanguage(LANGUAGES.find((l) => l.id !== language)?.id ?? 'en'),
      },
      {
        id: 'shortcuts',
        group: t('Settings'),
        label: t('Keyboard shortcuts'),
        icon: Keyboard,
        keys: ['?'],
        run: () => openDialog({ kind: 'shortcuts' }),
      },
    ];
    return list;
  }, [projects, weekStartsOn]);

  const filtered = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return commands.filter((c) =>
      words.every((w) => `${c.label} ${c.group} ${c.keywords ?? ''}`.toLowerCase().includes(w)),
    );
  }, [commands, query]);

  const run = (c: Command) => {
    closeDialog();
    c.run();
  };

  let lastGroup = '';
  return (
    <Modal onClose={closeDialog} label={t('Command menu')}>
      <input
        className="palette-input"
        autoFocus
        placeholder={t('Type a command or search…')}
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
        {filtered.length === 0 && <div className="palette-empty">{t('No matching commands')}</div>}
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

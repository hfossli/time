import { Lock, Plus, StickyNote } from 'lucide-react';
import { useMemo } from 'react';
import { editEntry, editNote, entryMenu, noteMenu, openNewNote } from '../actions.ts';
import { useEntriesIn, useNow } from '../hooks.ts';
import { entryDuration, isMissingDuration } from '../lib/entry.ts';
import { durationWithin, totalsByProject } from '../lib/stats.ts';
import { dayKey, eachDay, formatDuration, formatTime, rangeOf } from '../lib/time.ts';
import { useData } from '../store/data.ts';
import { useUi } from '../store/ui.ts';
import { TimeGrid, useNotesByDay } from './TimeGrid.tsx';

export function WeekView() {
  const date = useUi((s) => s.date);
  const weekStartsOn = useUi((s) => s.weekStartsOn);
  const days = useMemo(() => eachDay(rangeOf('week', date, weekStartsOn)), [date, weekStartsOn]);
  return <TimeGrid days={days} />;
}

export function DayView() {
  const date = useUi((s) => s.date);
  const days = useMemo(() => [date], [date]);
  return (
    <div className="day-layout">
      <TimeGrid days={days} />
      <DaySummary date={date} />
    </div>
  );
}

function DaySummary({ date }: { date: Date }) {
  const projects = useData((s) => s.projects);
  const now = useNow(30_000);
  const range = useMemo(() => rangeOf('day', date, 1), [date]);
  const entries = useEntriesIn(range, now);
  const from = range.from.getTime();
  const to = range.to.getTime();
  const byProject = useMemo(
    () => [...totalsByProject(entries, from, to, now)].sort((a, b) => b[1] - a[1]),
    [entries, from, to, now],
  );
  const total = byProject.reduce((sum, [, ms]) => sum + ms, 0);
  const billable = entries
    .filter((e) => e.billable)
    .reduce((sum, e) => sum + durationWithin(e, from, to, now), 0);
  const days = useMemo(() => [date], [date]);
  const notes = useNotesByDay(days).get(dayKey(date)) ?? [];
  const colorOf = (id: string) => (id ? projects.get(id)?.color : undefined) ?? 'var(--text-4)';

  return (
    <aside className="day-side">
      <div className="day-notes">
        <h3>
          Private notes
          <button
            className="btn icon sm"
            onClick={() => openNewNote(date)}
            aria-label="Add private note"
            title="Add private note (N)"
          >
            <Plus size={14} />
          </button>
        </h3>
        {notes.map((n) => (
          <button
            key={n.id}
            className="note-chip day-note"
            onClick={() => editNote(n)}
            onContextMenu={(ev) => noteMenu(ev, n)}
          >
            <StickyNote size={11} />
            <span>{n.text}</span>
          </button>
        ))}
      </div>
      <h3>Tracked</h3>
      <div className="day-total" data-testid="day-total">
        {formatDuration(total)}
      </div>
      {total > 0 && (
        <>
          <div className="bar">
            {byProject.map(([id, ms]) => (
              <span
                key={id}
                style={
                  { '--c': colorOf(id), width: `${(ms / total) * 100}%` } as React.CSSProperties
                }
              />
            ))}
          </div>
          <div className="breakdown">
            {byProject.map(([id, ms]) => (
              <div key={id} className="breakdown-row">
                <span
                  className={`dot ${id ? '' : 'none'}`}
                  style={{ '--c': colorOf(id) } as React.CSSProperties}
                />
                <span className="grow">{id ? projects.get(id)?.name : 'No project'}</span>
                <span className="num">{formatDuration(ms)}</span>
              </div>
            ))}
            {billable > 0 && (
              <div className="breakdown-row" style={{ color: 'var(--text-3)' }}>
                <span className="grow">Billable</span>
                <span className="num">{formatDuration(billable)}</span>
              </div>
            )}
          </div>
          <h3>Entries</h3>
        </>
      )}
      {entries.length === 0 && (
        <p style={{ color: 'var(--text-3)', lineHeight: 1.6 }}>
          Nothing tracked yet. Drag in the calendar to add time, or press{' '}
          <span className="kbd">C</span>.
        </p>
      )}
      {entries.map((e) => {
        const p = e.projectId ? projects.get(e.projectId) : undefined;
        return (
          <button
            key={e.id}
            className="day-entry"
            onClick={() => editEntry(e)}
            onContextMenu={(ev) => entryMenu(ev, [e])}
          >
            <span className="time">
              {e.start === null
                ? 'No time'
                : `${formatTime(e.start)} – ${e.end === null ? 'now' : formatTime(e.end)}`}
            </span>
            <span className="what">
              <div className="desc">
                {e.locked && <Lock size={10} className="lock-icon" />}
                {e.note && <StickyNote size={10} className="note-icon" />}
                {e.description || <span style={{ color: 'var(--text-3)' }}>No description</span>}
              </div>
              {e.note && <div className="entry-note">{e.note}</div>}
              <div className="proj">
                <span
                  className={`dot ${p ? '' : 'none'}`}
                  style={{ '--c': p?.color } as React.CSSProperties}
                />
                {p?.name ?? 'No project'} ·{' '}
                {isMissingDuration(e) ? 'duration missing' : formatDuration(entryDuration(e, now))}
              </div>
            </span>
          </button>
        );
      })}
    </aside>
  );
}

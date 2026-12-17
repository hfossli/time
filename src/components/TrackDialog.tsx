import {
  CalendarDays,
  Check,
  CircleDollarSign,
  Clock,
  Copy,
  History,
  Lock,
  LockOpen,
  Plus,
  StickyNote,
  Text,
  Trash2,
  X,
} from 'lucide-react';
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Entry, NoteTime } from '../../shared/types.ts';
import { modKey, useNow, useProjectList } from '../hooks.ts';
import { isRunning } from '../lib/entry.ts';
import { soleProject } from '../lib/filter.ts';
import { applyGroupFields, type GroupField, groupFields } from '../lib/group.ts';
import { localeDateOrder } from '../lib/parse.ts';
import { NOTE_PREFIX, parseQuick, stripTokens, type Token, tokensOnly } from '../lib/quick.ts';
import {
  addDays,
  dayKey,
  formatClock,
  formatDuration,
  fromDayKey,
  MINUTE,
  minutesOfDay,
} from '../lib/time.ts';
import { adoptResolved, applySlotCell, resolveSlots } from '../lib/track.ts';
import {
  deleteEntries,
  describeItems,
  deleteNote,
  draftEntry,
  getData,
  newId,
  saveEntries,
  saveEntry,
  saveNote,
  updateEntry,
  useData,
} from '../store/data.ts';
import { confirmAction } from '../store/confirm.ts';
import { type Draft, showDraft } from '../store/draft.ts';
import { lastUsed, remember } from '../store/memory.ts';
import { toast } from '../store/toasts.ts';
import { closeDialog, type DialogPlace, type TrackInit, ui } from '../store/ui.ts';
import { DatePicker } from './DatePicker.tsx';
import { Modal } from './Modal.tsx';
import { type CellWrite, SlotGrid, type SlotRow } from './SlotGrid.tsx';
import { ProjectPicker } from './ProjectPicker.tsx';

const dateOrder = localeDateOrder();

const dayLabel = (key: string) =>
  fromDayKey(key).toLocaleDateString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });

function initialSlots(init: TrackInit): SlotRow[] {
  const row = (
    day: string,
    start: number | null = null,
    end: number | null = null,
    duration: number | null = null,
  ) => ({
    key: crypto.randomUUID(),
    day,
    start,
    end,
    duration,
  });
  if (init.kind === 'new')
    return init.slots.map((s) => row(s.day, s.start, s.end, s.duration ?? null));
  if (init.kind === 'note') {
    const { time } = init.note;
    return init.note.days.map((d) => row(d, time?.start ?? null, time?.end ?? null));
  }
  const entryRow = (e: Entry): SlotRow => {
    if (e.start === null) return row(e.day, null, null, e.duration);
    const start = minutesOfDay(e.start);
    const end = e.end === null ? null : start + Math.round((e.end - e.start) / MINUTE);
    return row(e.day, start, end);
  };
  // Several entries: one row each, keyed by the entry's id (rows can be left out of the edit).
  if (init.kind === 'entries') return init.entries.map((e) => ({ ...entryRow(e), key: e.id }));
  return [entryRow(init.entry)];
}

const sameEntry = (a: Entry, b: Entry) =>
  (
    ['projectId', 'description', 'billable', 'locked', 'day', 'start', 'end', 'duration'] as const
  ).every((k) => a[k] === b[k]);

/** The next day after the last row (for "Add day" and rows pasted past the end). */
function nextRow(rows: SlotRow[]): SlotRow {
  const last = rows[rows.length - 1];
  let next = addDays(fromDayKey(last.day), 1);
  while (rows.some((r) => r.day === dayKey(next))) next = addDays(next, 1);
  return { ...last, key: crypto.randomUUID(), day: dayKey(next) };
}

/**
 * Track time on one or more days — or write a private note.
 * The big input understands "8", "Huma 6.5 design review", "9-17", "Note: …" (src/lib/quick.ts);
 * recognized parts light up in the input and in the pills below. A time range per day is optional.
 */
export function TrackDialog({ init, place }: { init: TrackInit; place?: DialogPlace }) {
  const projects = useData((s) => s.projects);
  const projectList = useProjectList();
  const editing: Entry | null = init.kind === 'entry' ? init.entry : null;
  const editingNote = init.kind === 'note' ? init.note : null;
  /** Several entries edited together (src/lib/group.ts). */
  const group = init.kind === 'entries' ? init.entries : null;
  const [groupInit] = useState(() => (group ? groupFields(group) : null));
  const running = editing !== null && isRunning(editing);
  const now = useNow(running ? 1000 : 30_000);

  const [initial] = useState(() => {
    if (groupInit) return { ...groupInit.fields, fromMemory: false, fromFilter: false };
    if (editing)
      return {
        projectId: editing.projectId,
        description: editing.description,
        billable: editing.billable,
        locked: editing.locked,
        fromMemory: false,
        fromFilter: false,
      };
    const memory = lastUsed();
    const prefill = init.kind === 'new' ? init.prefill : undefined;
    // Tracking a calendar event: its title, and the project it names (if any).
    if (prefill)
      return {
        projectId: prefill.projectId,
        description: prefill.description,
        billable: memory.billable,
        locked: false,
        fromMemory: false,
        fromFilter: false,
      };
    // With every project but one switched off in the sidebar, new time goes into that one (so it
    // stays in view).
    const sole = soleProject(ui.get().hiddenProjects, [...getData().projects.keys(), '']);
    const remembered =
      memory.projectId && getData().projects.has(memory.projectId) ? memory.projectId : null;
    const projectId = sole === null ? remembered : sole || null;
    return {
      projectId,
      description: memory.description,
      billable: memory.billable,
      locked: false,
      fromMemory: true,
      fromFilter: sole !== null,
    };
  });
  const [mode, setMode] = useState<'entry' | 'note'>(
    init.kind === 'note' ? 'note' : init.kind === 'entries' ? 'entry' : (init.mode ?? 'entry'),
  );
  const [text, setText] = useState('');
  const [base, setBase] = useState({
    projectId: initial.projectId,
    description: initial.description,
    billable: initial.billable,
    locked: initial.locked,
  });
  /**
   * The user chose to edit this locked entry (confirmed "Edit locked entry?", or switched the lock
   * off here). It stays editable when locked again, and saving keeps it locked with the edits.
   */
  const [editApproved, setEditApproved] = useState(false);
  const lockedCount = group ? group.filter((e) => e.locked).length : editing?.locked ? 1 : 0;
  const editingLocked = lockedCount > 0;
  /** Locked entries can be looked at, not changed — until the user approves editing them. */
  const readOnly = editingLocked && !editApproved;
  /** Several entries: the fields the user set by hand (the rest stay as each entry has them). */
  const [touched, setTouched] = useState<Partial<Record<GroupField, boolean>>>({});
  const [remembered, setRemembered] = useState({
    project: initial.fromMemory && !initial.fromFilter && initial.projectId !== null,
    description: initial.fromMemory && initial.description !== '',
    billable: initial.fromMemory && initial.billable,
  });
  const [slots, setSlots] = useState<SlotRow[]>(() => initialSlots(init));
  const initialNote = editingNote?.text ?? editing?.note ?? '';
  const [noteText, setNoteText] = useState(initialNote);
  const [noteTarget, setNoteTarget] = useState<'days' | 'entry'>(editing ? 'entry' : 'days');
  const [error, setError] = useState<string | null>(null);
  /** Becomes > 0 after a save attempt failed; only then are missing values shown as errors. */
  const [shake, setShake] = useState(0);
  const [picker, setPicker] = useState<HTMLElement | null>(null);
  const [pillEditor, setPillEditor] = useState<'duration' | 'description' | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const noteRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (editApproved) inputRef.current?.focus();
  }, [editApproved]);

  useEffect(() => {
    const el = mode === 'note' ? noteRef.current : inputRef.current;
    el?.focus();
    if (el instanceof HTMLTextAreaElement) {
      el.setSelectionRange(el.value.length, el.value.length);
      fitHeight(el);
    }
  }, [mode]);

  // ——— What the input says, merged with what was chosen by hand ————————————————

  const parsed = useMemo(() => parseQuick(text, projectList), [text, projectList]);
  const projectId = parsed.projectId ?? base.projectId;
  const project = projectId ? projects.get(projectId) : undefined;
  const description = parsed.description || base.description;
  const billable = parsed.billable || base.billable;
  const duration = parsed.duration;
  const set = {
    ...touched,
    projectId: touched.projectId || parsed.projectId !== null,
    description: touched.description || parsed.description !== '',
    billable: touched.billable || parsed.billable,
  };
  /** A field the entries don't share and the user hasn't set: shown as "Mixed". */
  const mixed = (f: GroupField) => groupInit !== null && groupInit.mixed[f] && !set[f];
  const resolved = useMemo(
    () => resolveSlots({ slots, range: parsed.range, duration, running }),
    [slots, parsed.range, duration, running],
  );
  const durations = resolved.map((r) =>
    r.error ? null : r.start !== null && r.end === null ? now - r.start : r.duration,
  );
  const sameDuration = durations.every((d) => d !== null && d === durations[0]);

  /**
   * A note's time of day: the days' time range (a range dragged in the week view carries over), cut
   * at midnight; null for the whole day.
   */
  const noteTime = useMemo((): NoteTime | null => {
    const first = slots[0];
    if (!first || first.start === null || first.end === null) return null;
    const end = first.end > first.start ? Math.min(first.end, 1440) : 1440;
    return end > first.start ? { start: first.start, end } : null;
  }, [slots]);
  const setNoteTime = (time: NoteTime | null) =>
    setSlots(
      slots.map((s) => ({
        ...s,
        start: time?.start ?? null,
        end: time?.end ?? null,
        duration: null,
      })),
    );

  // ——— A preview of what would be saved, drawn behind the dialog (src/store/draft.ts) ——————

  const preview = useMemo((): Draft | null => {
    if (mode === 'note') {
      if (editing && noteTarget === 'entry') return null; // an entry's own note: nothing moves
      const days = [...new Set(editing ? [editing.day] : slots.map((s) => s.day))].sort();
      const sameTime =
        (noteTime?.start ?? null) === (editingNote?.time?.start ?? null) &&
        (noteTime?.end ?? null) === (editingNote?.time?.end ?? null);
      if (editingNote && days.join() === editingNote.days.join() && sameTime) return null;
      return {
        entries: [],
        noteDays: days,
        noteTime: editing ? null : noteTime,
        label: noteText.trim().split('\n')[0] || 'New note',
        color: null,
        replaces: editingNote?.id ?? null,
      };
    }
    if (readOnly || group) return null;
    const entries = resolved.map((r) => ({
      day: r.day,
      start: r.start,
      end: r.end,
      duration: r.error ? 0 : r.duration,
    }));
    if (editing) {
      const [r] = entries;
      const unchanged =
        r.day === editing.day &&
        r.start === editing.start &&
        r.end === editing.end &&
        r.duration === editing.duration;
      if (unchanged) return null; // just looking at it: keep the entry as it is
    }
    return {
      entries,
      noteDays: [],
      noteTime: null,
      label: description.trim() || project?.name || 'New entry',
      color: project?.color ?? null,
      replaces: editing?.id ?? null,
    };
  }, [
    mode,
    editing,
    noteTarget,
    slots,
    editingNote,
    noteText,
    noteTime,
    readOnly,
    group,
    resolved,
    description,
    project,
  ]);
  useEffect(() => showDraft(preview), [preview]);
  useEffect(() => () => showDraft(null), []);

  // ——— Handlers ————————————————————————————————————————————————————————————

  const onText = (value: string) => {
    setError(null);
    const note = group ? null : NOTE_PREFIX.exec(value);
    if (note) {
      setNoteText(value.slice(note[0].length));
      setText('');
      setMode('note');
      return;
    }
    setText(value);
  };

  /** Switching mode carries over what was written, so nothing typed is lost. */
  const toggleNoteMode = () => {
    setError(null);
    if (mode === 'entry') {
      const typed = text.trim();
      if (typed) {
        setNoteText(noteText.trim() ? `${noteText.trimEnd()}\n${typed}` : typed);
        setText('');
      }
      setMode('note');
    } else {
      const written = noteText.trim();
      if (!text.trim() && written && noteText !== initialNote && !written.includes('\n')) {
        setText(written);
        setNoteText(initialNote);
      }
      setMode('entry');
    }
  };

  const strip = (kinds: Token['kind'][]) => setText(stripTokens(text, parsed.tokens, kinds));

  const pickProject = (id: string | null) => {
    setBase((b) => ({ ...b, projectId: id }));
    setTouched((t) => ({ ...t, projectId: true }));
    setRemembered((r) => ({ ...r, project: false }));
    if (parsed.projectId) strip(['project']);
  };

  /** The duration pill sets the duration of every day (like filling the whole Duration column). */
  const commitDuration = (value: string) =>
    writeCells(
      slots.map((_, row) => ({ row, col: 'duration' as const, text: value })),
      'clear',
    );

  const commitDescription = (value: string) => {
    setBase((b) => ({ ...b, description: value.trim() }));
    setTouched((t) => ({ ...t, description: true }));
    setRemembered((r) => ({ ...r, description: false }));
    if (parsed.description) setText(tokensOnly(text, parsed.tokens));
  };

  const toggleBillable = () => {
    setBase((b) => ({ ...b, billable: !billable }));
    setTouched((t) => ({ ...t, billable: true }));
    setRemembered((r) => ({ ...r, billable: false }));
    if (parsed.billable) strip(['billable']);
  };

  /**
   * Edits cells of the days grid. Editing times or durations by hand first writes what the quick input
   * says (its range/duration) into the rows and removes it from the input, so nothing jumps.
   */
  const writeCells = (writes: CellWrite[], blanks: 'keep' | 'clear'): boolean => {
    let rows = slots;
    if (writes.some((w) => w.col !== 'date') && (parsed.duration !== null || parsed.range)) {
      rows = adoptResolved(rows, resolved);
      strip(['duration', 'range']);
    }
    rows = [...rows];
    const errors: string[] = [];
    for (const w of writes) {
      if (w.row >= rows.length && (editing || group)) continue; // editing: one row per entry
      while (w.row >= rows.length)
        rows.push({ ...nextRow(rows), start: null, end: null, duration: null });
      const result = applySlotCell(rows[w.row], w.col, w.text, {
        dateOrder,
        now: Date.now(),
        clear: blanks === 'clear',
      });
      if ('error' in result)
        errors.push(
          `${dayLabel(rows[w.row].day)}: couldn't read “${w.text.trim()}” as ${result.error}`,
        );
      else rows[w.row] = result.row;
    }
    setSlots(rows);
    setError(errors[0] ?? null);
    return errors.length === 0;
  };

  const removeDays = (indexes: number[]) => {
    const keep = slots.filter((_, i) => !indexes.includes(i));
    if (keep.length > 0) setSlots(keep);
  };

  const setSlotDay = (slot: SlotRow, day: string) =>
    setSlots(slots.map((s) => (s.key === slot.key ? { ...s, day } : s)));

  const addDay = () => setSlots([...slots, nextRow(slots)]);

  const askToEditLocked = async () => {
    const ok = await confirmAction(
      group
        ? {
            title: `Edit ${lockedCount} locked ${lockedCount === 1 ? 'entry' : 'entries'}?`,
            message: 'Locked entries stay locked — your changes are saved with them.',
            confirmLabel: 'Edit entries',
            icon: 'edit',
          }
        : {
            title: 'Edit locked entry?',
            message: 'It stays locked — your changes are saved with it.',
            confirmLabel: 'Edit entry',
            icon: 'edit',
          },
    );
    if (ok) setEditApproved(true);
  };

  /** Like Billable: all locked turn off; otherwise (none or mixed) all turn on. */
  const toggleLocked = () => {
    const locked = mixed('locked') ? true : !base.locked;
    if (editingLocked && !locked) setEditApproved(true); // unlocking here is approval enough
    setBase((b) => ({ ...b, locked }));
    setTouched((t) => ({ ...t, locked: true }));
  };

  const fail = (message: string) => {
    setError(message);
    setShake((n) => n + 1);
  };

  /** Several entries: each keeps its own day and times; the fields apply as `applyGroupFields` says. */
  const saveGroup = (entries: Entry[]) => {
    const byId = new Map(entries.map((e) => [e.id, e]));
    const fields = { description: description.trim(), projectId, billable, locked: base.locked };
    if (readOnly) {
      // Only locking the unlocked ones can happen without approval.
      const locking = base.locked && set.locked ? entries.filter((e) => !e.locked) : [];
      const label = `Lock ${describeItems(locking.length, 0)}`;
      if (locking.length)
        saveEntries(
          locking.map((e) => ({ ...e, locked: true })),
          label,
        );
      return closeDialog();
    }
    const problem = resolved.find((r) => r.error);
    if (problem) return fail(problem.error!);
    const saved = slots.flatMap((slot, i) => {
      const e = byId.get(slot.key);
      if (!e) return [];
      const r = resolved[i];
      const next = applyGroupFields(e, fields, groupInit!.mixed, set);
      const after = { ...next, day: r.day, start: r.start, end: r.end, duration: r.duration };
      return sameEntry(after, e) ? [] : [after];
    });
    if (saved.length === 0) return closeDialog();
    saveEntries(saved, `Edit ${describeItems(saved.length, 0)}`, { editLocked: editApproved });
    closeDialog();
  };

  const saveEntryMode = () => {
    if (group) return saveGroup(group);
    if (readOnly) return closeDialog();
    const problem = resolved.find((r) => r.error);
    if (problem) return fail(problem.error!);
    const fields = { description: description.trim(), projectId, billable, locked: base.locked };
    if (editing) {
      const [r] = resolved;
      saveEntry(
        { ...editing, ...fields, day: r.day, start: r.start, end: r.end, duration: r.duration },
        'Edit entry',
        { editLocked: editApproved },
      );
    } else {
      const created = resolved.map((r) =>
        draftEntry({ ...fields, day: r.day, start: r.start, end: r.end, duration: r.duration }),
      );
      saveEntries(created, created.length > 1 ? `Track ${created.length} days` : 'Create entry');
      remember({ description: fields.description, projectId, billable });
      if (created.length > 1) {
        const total = created.reduce((sum, e) => sum + e.duration, 0);
        toast(`Tracked ${formatDuration(total)} on ${created.length} days`, { undo: true });
      }
    }
    closeDialog();
  };

  const saveNoteMode = () => {
    const value = noteText.trim();
    if (editing && noteTarget === 'entry') {
      updateEntry(editing.id, { note: value }, value ? 'Edit note' : 'Remove note', {
        editLocked: editApproved,
      });
      return closeDialog();
    }
    if (!value) {
      if (!editingNote) return fail('Write something first');
      deleteNote(editingNote.id);
      return closeDialog();
    }
    const days = editing ? [editing.day] : slots.map((s) => s.day);
    saveNote({
      id: editingNote?.id ?? newId(),
      text: value,
      days,
      time: editing ? null : noteTime,
      createdAt: editingNote?.createdAt ?? Date.now(),
      updatedAt: Date.now(),
    });
    closeDialog();
  };

  const save = () => (mode === 'note' ? saveNoteMode() : saveEntryMode());

  // ⌘↵ inside a grid cell commits the cell first; save once that state has rendered.
  const saveRef = useRef(save);
  useEffect(() => {
    saveRef.current = save;
  });
  const [saveTick, setSaveTick] = useState(0);
  useEffect(() => {
    if (saveTick > 0) saveRef.current();
  }, [saveTick]);
  const requestSave = () => setSaveTick((t) => t + 1);

  const primaryLabel =
    mode === 'note'
      ? editingNote || (editing && noteTarget === 'entry' && editing.note)
        ? 'Save note'
        : 'Create note'
      : group
        ? `Save ${describeItems(slots.length, 0)}`
        : editing
          ? 'Save'
          : slots.length > 1
            ? `Create ${slots.length} entries`
            : 'Create entry';

  const title =
    mode === 'note'
      ? 'Private note'
      : group
        ? `${slots.length} time entries`
        : editing
          ? running
            ? 'Running timer'
            : 'Time entry'
          : 'New time entry';

  /** Entry mode deletes the entry; note mode deletes an existing note (day note, or the entry's note). */
  const deletable =
    mode === 'entry'
      ? editing !== null && !editing.locked
      : editingNote !== null || (editing !== null && noteTarget === 'entry' && editing.note !== '');

  // ——— Render ——————————————————————————————————————————————————————————————

  return (
    <Modal onClose={closeDialog} label={title} place={place} light>
      <div
        className="track"
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            save();
          }
        }}
      >
        <div className="dialog-head">
          <span className={`crumb ${mode === 'note' ? 'note' : ''}`} key={mode}>
            {mode === 'note' ? <StickyNote size={12} /> : <Clock size={12} />}
            {title}
          </span>
          <span className="spacer" />
          {editing && mode === 'entry' && (
            <>
              <IconButton
                label="Duplicate"
                onClick={() => {
                  saveEntry(
                    {
                      ...editing,
                      id: newId(),
                      end: editing.end ?? Date.now(),
                      createdAt: Date.now(),
                    },
                    'Duplicate entry',
                  );
                  closeDialog();
                }}
              >
                <Copy size={14} />
              </IconButton>
            </>
          )}
          {deletable && (
            <IconButton
              label={mode === 'note' ? 'Delete note' : 'Delete entry'}
              danger
              onClick={() => {
                if (editingNote) deleteNote(editingNote.id);
                else if (editing && mode === 'entry') deleteEntries([editing.id]);
                else if (editing) updateEntry(editing.id, { note: '' }, 'Remove note');
                closeDialog();
              }}
            >
              <Trash2 size={14} />
            </IconButton>
          )}
          <IconButton label="Close" onClick={closeDialog}>
            <X size={15} />
          </IconButton>
        </div>

        {mode === 'entry' ? (
          <div className="dialog-body">
            <QuickInput
              inputRef={inputRef}
              value={text}
              tokens={parsed.tokens}
              projectColor={project?.color}
              onChange={onText}
              onEnter={save}
              disabled={readOnly}
            />
            <div className="track-hint">
              {readOnly ? (
                <>
                  {!group
                    ? 'This entry is locked.'
                    : lockedCount === group.length
                      ? 'These entries are locked.'
                      : `${lockedCount} of these entries ${lockedCount === 1 ? 'is' : 'are'} locked.`}
                  <button type="button" className="link" onClick={askToEditLocked}>
                    Edit…
                  </button>
                </>
              ) : editingLocked && (base.locked || mixed('locked')) ? (
                group ? (
                  'Locked entries stay locked — your changes are saved with them.'
                ) : (
                  'Locked — your changes are saved and it stays locked.'
                )
              ) : group && !text ? (
                'Changes apply to every entry; “Mixed” stays as each entry has it.'
              ) : text ? (
                '\u00a0'
              ) : (
                'Type a duration — add a project (“Huma 8”), a time range (“9-17”) or start with “Note:”'
              )}
            </div>

            <div className="track-pills">
              <fieldset className="pill-set" disabled={readOnly}>
                <Pill
                  key={`project-${projectId}`}
                  parsed={parsed.projectId !== null}
                  remembered={remembered.project && parsed.projectId === null}
                  onClick={(e) => setPicker(e.currentTarget)}
                  testId="pill-project"
                  color={project?.color}
                >
                  <span
                    className={`dot ${project && !mixed('projectId') ? '' : 'none'}`}
                    style={{ '--c': project?.color } as React.CSSProperties}
                  />
                  {mixed('projectId') ? 'Mixed projects' : (project?.name ?? 'No project')}
                </Pill>

                {pillEditor === 'duration' ? (
                  <PillInput
                    icon={<Clock size={13} />}
                    initial={duration !== null ? formatDuration(duration, 'short') : ''}
                    placeholder="e.g. 7.5h"
                    onDone={(v) => {
                      setPillEditor(null);
                      if (v !== null) commitDuration(v);
                    }}
                  />
                ) : (
                  <Pill
                    key={`duration-${duration}-${parsed.range?.start}-${parsed.range?.end}-${shake}`}
                    parsed={parsed.duration !== null || parsed.range !== null}
                    missing={durations.some((d) => d === null)}
                    invalid={shake > 0 && durations.some((d) => d === null)}
                    onClick={() => setPillEditor('duration')}
                    testId="pill-duration"
                  >
                    <Clock size={13} />
                    {durations.some((d) => d === null)
                      ? 'How long?'
                      : sameDuration
                        ? formatDuration(durations[0]!, running ? 'clockSeconds' : 'short')
                        : 'Mixed'}
                    {slots.length > 1 && sameDuration && (
                      <span className="pill-meta">× {slots.length}</span>
                    )}
                  </Pill>
                )}

                {pillEditor === 'description' ? (
                  <PillInput
                    icon={<Text size={13} />}
                    initial={description}
                    placeholder="What did you work on?"
                    wide
                    onDone={(v) => {
                      setPillEditor(null);
                      if (v !== null) commitDescription(v);
                    }}
                  />
                ) : (
                  <Pill
                    key={`description-${parsed.description ? 'parsed' : 'base'}`}
                    parsed={parsed.description !== ''}
                    remembered={remembered.description && parsed.description === ''}
                    onClick={() => setPillEditor('description')}
                    testId="pill-description"
                    wide
                  >
                    <Text size={13} />
                    <span className={`pill-text ${description ? '' : 'muted'}`}>
                      {mixed('description')
                        ? 'Mixed descriptions'
                        : description || 'No description'}
                    </span>
                    {remembered.description && parsed.description === '' && (
                      <span
                        className="pill-clear"
                        role="button"
                        aria-label="Clear description"
                        onClick={(e) => {
                          e.stopPropagation();
                          commitDescription('');
                        }}
                      >
                        <X size={11} />
                      </span>
                    )}
                  </Pill>
                )}

                <Pill
                  key={`billable-${billable}`}
                  parsed={parsed.billable}
                  remembered={remembered.billable && !parsed.billable}
                  onClick={toggleBillable}
                  testId="pill-billable"
                  pressed={billable}
                >
                  <CircleDollarSign size={13} />
                  {mixed('billable') ? 'Mixed billable' : billable ? 'Billable' : 'Not billable'}
                </Pill>

                {editing?.note && (
                  <Pill onClick={toggleNoteMode} testId="pill-note">
                    <StickyNote size={12} />
                    Private note
                  </Pill>
                )}
              </fieldset>
              <Pill
                key={`locked-${base.locked}`}
                onClick={toggleLocked}
                testId="pill-locked"
                pressed={base.locked}
                disabled={running}
              >
                {base.locked || mixed('locked') ? <Lock size={13} /> : <LockOpen size={13} />}
                {mixed('locked') ? 'Some locked' : base.locked ? 'Locked' : 'Not locked'}
              </Pill>
            </div>

            <div className="track-slots" key={`slots-${shake}`}>
              <SlotGrid
                rows={slots}
                resolved={resolved}
                now={now}
                running={running}
                fromInput={{ range: parsed.range !== null, duration: parsed.duration !== null }}
                showErrors={shake > 0}
                canAddRows={!editing && !group}
                readOnly={readOnly}
                onWrite={writeCells}
                onRemove={removeDays}
                onSubmit={requestSave}
              />
              {!editing && !group && (
                <button className="btn sm add-day" onClick={addDay}>
                  <Plus size={13} /> Add day
                </button>
              )}
            </div>
            {error && <div className="dialog-error">{error}</div>}
          </div>
        ) : (
          <div className="dialog-body">
            <textarea
              ref={noteRef}
              className="note-input"
              placeholder="Private note — only you can see it"
              value={noteText}
              rows={1}
              onKeyDown={(e) => {
                // Enter saves; Shift+Enter makes a new line (⌘Enter is handled by the dialog).
                if (
                  e.key === 'Enter' &&
                  !e.shiftKey &&
                  !e.metaKey &&
                  !e.ctrlKey &&
                  !e.nativeEvent.isComposing
                ) {
                  e.preventDefault();
                  save();
                }
              }}
              onChange={(e) => {
                fitHeight(e.target);
                // Leading spaces are noise (e.g. the space typed right after "Note:").
                setNoteText(noteText.trim() === '' ? e.target.value.trimStart() : e.target.value);
                setError(null);
              }}
              aria-label="Private note"
            />
            <div className="track-hint">Enter to save · Shift+Enter for a new line</div>
            {editing ? (
              <div className="note-target">
                <span>Attach to</span>
                <div className="seg" role="group" aria-label="Attach note to">
                  <button
                    aria-pressed={noteTarget === 'entry'}
                    onClick={() => setNoteTarget('entry')}
                  >
                    This entry
                  </button>
                  <button
                    aria-pressed={noteTarget === 'days'}
                    onClick={() => setNoteTarget('days')}
                  >
                    {dayLabel(editing.day)}
                  </button>
                </div>
              </div>
            ) : (
              <div className="track-slots">
                <NoteTimeField
                  key={noteTime ? `${noteTime.start}-${noteTime.end}` : 'all-day'}
                  time={noteTime}
                  each={slots.length > 1}
                  onChange={setNoteTime}
                />
                {slots.map((slot) => (
                  <div className="slot-row" key={slot.key} data-testid="note-day">
                    <DayField day={slot.day} onChange={(d) => setSlotDay(slot, d)} />
                    <span className="spacer" />
                    {slots.length > 1 && (
                      <IconButton
                        label={`Remove ${dayLabel(slot.day)}`}
                        onClick={() => setSlots(slots.filter((s) => s !== slot))}
                      >
                        <X size={13} />
                      </IconButton>
                    )}
                  </div>
                ))}
                <button className="btn sm add-day" onClick={addDay}>
                  <Plus size={13} /> Add day
                </button>
              </div>
            )}
            {error && <div className="dialog-error">{error}</div>}
          </div>
        )}

        <div className="dialog-foot">
          {!group && (
            <button
              className={`btn note-toggle ${mode === 'note' ? 'on' : ''}`}
              aria-pressed={mode === 'note'}
              onClick={toggleNoteMode}
            >
              <StickyNote size={13} />
              Private note
            </button>
          )}
          <span className="spacer" />
          <button className="btn" onClick={closeDialog}>
            Cancel
          </button>
          <button className="btn primary" onClick={save}>
            {primaryLabel}
            <span className="kbd" style={{ background: 'rgb(255 255 255 / 18%)', color: '#fff' }}>
              {modKey}↵
            </span>
          </button>
        </div>
      </div>
      {picker && (
        <ProjectPicker
          anchor={picker}
          value={projectId}
          onSelect={pickProject}
          onClose={() => {
            setPicker(null);
            inputRef.current?.focus();
          }}
        />
      )}
    </Modal>
  );
}

/** The note field looks like a one-line input and grows when it wraps or gets a Shift+Enter line. */
function fitHeight(el: HTMLTextAreaElement) {
  el.style.height = 'auto';
  el.style.height = `${el.scrollHeight}px`;
}

/** Single-line input that highlights recognized tokens (a mirror div renders the colored text). */
function QuickInput({
  inputRef,
  value,
  tokens,
  projectColor,
  onChange,
  onEnter,
  disabled,
}: {
  inputRef: React.RefObject<HTMLInputElement | null>;
  value: string;
  tokens: Token[];
  projectColor?: string;
  onChange: (value: string) => void;
  onEnter: () => void;
  disabled?: boolean;
}) {
  const mirrorRef = useRef<HTMLDivElement>(null);
  const sync = () => {
    if (mirrorRef.current && inputRef.current)
      mirrorRef.current.scrollLeft = inputRef.current.scrollLeft;
  };
  useLayoutEffect(sync);

  const parts: ReactNode[] = [];
  let at = 0;
  for (const t of tokens) {
    if (t.start > at) parts.push(value.slice(at, t.start));
    const style =
      t.kind === 'project' && projectColor
        ? ({ '--c': projectColor } as React.CSSProperties)
        : undefined;
    parts.push(
      <mark
        key={`${t.kind}-${value.slice(t.start, t.end)}`}
        className={`tok tok-${t.kind}`}
        style={style}
      >
        {value.slice(t.start, t.end)}
      </mark>,
    );
    at = t.end;
  }
  parts.push(value.slice(at));

  return (
    <div className="quick">
      <div className="quick-mirror" ref={mirrorRef} aria-hidden>
        {parts}
        {'​'}
      </div>
      <input
        ref={inputRef}
        className="quick-input"
        value={value}
        placeholder={disabled ? 'Locked' : '8 hours'}
        disabled={disabled}
        aria-label="Quick entry"
        autoComplete="off"
        spellCheck={false}
        onChange={(e) => onChange(e.target.value)}
        onScroll={sync}
        onKeyUp={sync}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey) {
            e.preventDefault();
            onEnter();
          }
        }}
      />
    </div>
  );
}

function Pill({
  children,
  parsed,
  remembered,
  missing,
  invalid,
  pressed,
  wide,
  color,
  testId,
  disabled,
  onClick,
}: {
  children: ReactNode;
  parsed?: boolean;
  remembered?: boolean;
  missing?: boolean;
  invalid?: boolean;
  pressed?: boolean;
  disabled?: boolean;
  wide?: boolean;
  color?: string;
  testId?: string;
  onClick: (e: React.MouseEvent<HTMLButtonElement>) => void;
}) {
  return (
    <button
      className={`pill ${parsed ? 'parsed' : ''} ${missing ? 'missing' : ''} ${invalid ? 'invalid' : ''} ${pressed ? 'pressed' : ''} ${wide ? 'wide' : ''}`}
      style={color ? ({ '--pc': color } as React.CSSProperties) : undefined}
      onClick={onClick}
      disabled={disabled}
      aria-pressed={pressed}
      data-testid={testId}
      data-parsed={parsed ? 'true' : undefined}
      title={remembered ? 'Remembered from your last entry' : undefined}
    >
      {remembered && <History size={12} className="pill-memory" />}
      {children}
      {parsed && <Check size={12} strokeWidth={3} className="pill-check" />}
    </button>
  );
}

function PillInput({
  icon,
  initial,
  placeholder,
  wide,
  onDone,
}: {
  icon: ReactNode;
  initial: string;
  placeholder: string;
  wide?: boolean;
  onDone: (value: string | null) => void;
}) {
  const [value, setValue] = useState(initial);
  return (
    <span className={`pill editing ${wide ? 'wide' : ''}`}>
      {icon}
      <input
        autoFocus
        value={value}
        placeholder={placeholder}
        onFocus={(e) => e.target.select()}
        onChange={(e) => setValue(e.target.value)}
        onBlur={() => onDone(value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            e.stopPropagation();
            onDone(value);
          } else if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            onDone(null);
          }
        }}
      />
    </span>
  );
}

/** A day chip that opens the month calendar. */
function DayField({
  day,
  onChange,
  disabled,
}: {
  day: string;
  onChange: (day: string) => void;
  disabled?: boolean;
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  return (
    <>
      <button
        type="button"
        className={`slot-day ${disabled ? 'disabled' : ''}`}
        disabled={disabled}
        aria-label={`Date: ${dayLabel(day)}`}
        onClick={(e) => setAnchor(e.currentTarget)}
      >
        <CalendarDays size={13} />
        <span>{dayLabel(day)}</span>
      </button>
      {anchor && (
        <DatePicker
          anchor={anchor}
          value={day}
          onSelect={onChange}
          onClose={() => setAnchor(null)}
        />
      )}
    </>
  );
}

function IconButton({
  label,
  danger,
  onClick,
  children,
}: {
  label: string;
  danger?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      className={`btn icon sm ${danger ? 'danger' : ''}`}
      onClick={onClick}
      aria-label={label}
      title={label}
    >
      {children}
    </button>
  );
}

/** A note's time of day: "9-11", "09:30–10:15"; empty (or All day) for the whole day. */
function NoteTimeField({
  time,
  each,
  onChange,
}: {
  time: NoteTime | null;
  each: boolean;
  onChange: (time: NoteTime | null) => void;
}) {
  const [text, setText] = useState(
    time ? `${formatClock(time.start)}–${formatClock(time.end)}` : '',
  );
  const [bad, setBad] = useState(false);
  const commit = () => {
    const typed = text.trim();
    if (!typed) return onChange(null);
    const range = parseQuick(typed, []).range;
    if (!range) return setBad(true);
    const end = range.end > range.start ? Math.min(range.end, 1440) : 1440;
    onChange({ start: range.start, end });
  };
  return (
    <div className={`note-time ${bad ? 'bad' : ''}`}>
      <Clock size={13} />
      <input
        className="input"
        aria-label="Time of day"
        data-testid="note-time"
        placeholder="All day — or a time, like 9-11"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setBad(false);
        }}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            e.stopPropagation();
            commit();
          }
        }}
      />
      <span className="note-time-hint">{time ? (each ? 'on each day' : '') : 'the whole day'}</span>
      {time && (
        <button className="btn sm" onClick={() => onChange(null)}>
          All day
        </button>
      )}
    </div>
  );
}

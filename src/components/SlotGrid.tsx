import { t } from '../lib/i18n.ts';
import { X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { dateFormat, formatClock, formatDuration, formatTime, fromDayKey } from '../lib/time.ts';
import type { ResolvedSlot, Slot, SlotColumn } from '../lib/track.ts';
import { parseTsv, toHtmlTable, toTsv } from '../lib/tsv.ts';
import { DatePicker } from './DatePicker.tsx';

export interface SlotRow extends Slot {
  key: string;
  duration: number | null;
}

export interface CellWrite {
  row: number;
  col: SlotColumn;
  text: string;
}

const COLS: { key: SlotColumn; title: string }[] = [
  { key: 'date', title: t('Date') },
  { key: 'start', title: t('Start') },
  { key: 'end', title: t('End') },
  { key: 'duration', title: t('Duration') },
];
const LAST = COLS.length - 1;

interface Pos {
  r: number;
  c: number;
}
interface Range {
  r0: number;
  r1: number;
  c0: number;
  c1: number;
}
interface Editing extends Pos {
  value: string;
  fill?: Range;
}

const toRange = (a: Pos, b: Pos): Range => ({
  r0: Math.min(a.r, b.r),
  r1: Math.max(a.r, b.r),
  c0: Math.min(a.c, b.c),
  c1: Math.max(a.c, b.c),
});
const inRange = (g: Range, r: number, c: number) =>
  r >= g.r0 && r <= g.r1 && c >= g.c0 && c <= g.c1;
const cellsIn = (g: Range) => {
  const out: Pos[] = [];
  for (let r = g.r0; r <= g.r1; r++) for (let c = g.c0; c <= g.c1; c++) out.push({ r, c });
  return out;
};
const dayLabel = (key: string) =>
  dateFormat({ weekday: 'short', day: 'numeric', month: 'short' }).format(fromDayKey(key));

interface Props {
  rows: SlotRow[];
  resolved: ResolvedSlot[];
  now: number;
  /** Row 0 is a running timer (its end shows "now"). */
  running: boolean;
  /** Values that come from the quick input (shown in the accent colour). */
  fromInput: { range: boolean; duration: boolean };
  showErrors: boolean;
  /** Paste may add days, and days can be removed. */
  canAddRows: boolean;
  /** Locked: cells can be selected and copied, not changed. */
  readOnly?: boolean;
  /** Applies cell writes; false when something couldn't be read (single-cell editing continues). */
  onWrite: (writes: CellWrite[], mode: 'keep' | 'clear') => boolean;
  onRemove: (rows: number[]) => void;
  /** ⌘↵ while editing a cell: commit, then save the dialog. */
  onSubmit: () => void;
}

/**
 * The track dialog's days as a small spreadsheet: select cells (click, shift-click, drag, arrows),
 * type to fill every selected cell, ⌫ to clear, ⌘C/⌘V, double-click a date for the calendar.
 */
export function SlotGrid(props: Props) {
  const { rows, resolved, now, running, fromInput, showErrors, readOnly } = props;
  const canAddRows = props.canAddRows && !readOnly;
  const gridRef = useRef<HTMLDivElement>(null);
  const [sel, setSel] = useState<{ anchor: Pos; focus: Pos } | null>(null);
  const [editing, setEditingState] = useState<Editing | null>(null);
  const editingRef = useRef<Editing | null>(null);
  const [picker, setPicker] = useState<{ r: number; anchor: HTMLElement } | null>(null);
  const selecting = useRef(false);
  const range = sel ? toRange(sel.anchor, sel.focus) : null;
  const maxRow = rows.length - 1;

  const setEditing = (next: Editing | null) => {
    editingRef.current = next;
    setEditingState(next);
  };
  const clamp = (p: Pos): Pos => ({
    r: Math.max(0, Math.min(p.r, maxRow)),
    c: Math.max(0, Math.min(p.c, LAST)),
  });
  const select = (anchor: Pos, focus: Pos = anchor) => setSel({ anchor, focus });
  const focusGrid = () => gridRef.current?.focus({ preventScroll: true });

  useEffect(() => {
    const up = () => (selecting.current = false);
    window.addEventListener('mouseup', up);
    return () => window.removeEventListener('mouseup', up);
  }, []);

  // ——— What a cell shows ————————————————————————————————————————————————

  type Shown = { text: string; kind: '' | 'derived' | 'typed' | 'hint' | 'required' };
  const shown = (r: number, c: number): Shown => {
    const row = rows[r];
    const res = resolved[r];
    const col = COLS[c].key;
    if (col === 'date') return { text: dayLabel(row.day), kind: '' };
    if (res.error) {
      if (col === 'duration')
        return showErrors
          ? { text: t('required'), kind: 'required' }
          : { text: t('how long?'), kind: 'hint' };
      const own = row[col];
      return { text: own === null ? '' : formatClock(own % 1440), kind: '' };
    }
    const timed = res.start !== null;
    if (col === 'start')
      return !timed
        ? { text: '', kind: '' }
        : {
            text: formatTime(res.start!),
            kind: fromInput.range ? 'typed' : row.start === null ? 'derived' : '',
          };
    if (col === 'end') {
      if (res.end === null)
        return running && r === 0 && timed
          ? { text: t('now'), kind: 'hint' }
          : { text: '', kind: '' };
      const input = fromInput.range || (fromInput.duration && timed);
      return {
        text: formatTime(res.end),
        kind: input ? 'typed' : row.end === null ? 'derived' : '',
      };
    }
    const ms = timed && res.end === null ? now - res.start! : res.duration;
    return {
      text: formatDuration(ms, running && r === 0 && res.end === null ? 'clockSeconds' : 'clock'),
      kind: fromInput.duration ? 'typed' : '',
    };
  };
  /** Text a cell is edited/copied as. */
  const valueOf = (r: number, c: number) => {
    if (COLS[c].key === 'date') return rows[r].day;
    const s = shown(r, c);
    return s.kind === 'hint' || s.kind === 'required' ? '' : s.text;
  };

  // ——— Editing ————————————————————————————————————————————————————————

  const startEdit = (p: Pos, value?: string) => {
    if (readOnly) return;
    if (value !== undefined && range && cellsIn(range).length > 1) {
      setEditing({ ...p, value, fill: range });
      return;
    }
    select(p);
    setEditing({ ...p, value: value ?? valueOf(p.r, p.c) });
  };

  const commitEdit = (): boolean => {
    const ed = editingRef.current;
    if (!ed) return true;
    if (!ed.fill && ed.value === valueOf(ed.r, ed.c)) {
      setEditing(null);
      return true;
    }
    const cells = cellsIn(ed.fill ?? { r0: ed.r, r1: ed.r, c0: ed.c, c1: ed.c });
    const ok = props.onWrite(
      cells.map(({ r, c }) => ({ row: r, col: COLS[c].key, text: ed.value })),
      'clear',
    );
    if (!ok && !ed.fill) return false;
    setEditing(null);
    return true;
  };

  const finishEdit = (dr: number, dc: number) => {
    const ed = editingRef.current;
    if (!ed || !commitEdit()) return;
    if (ed.fill) select({ r: ed.fill.r0, c: ed.fill.c0 }, { r: ed.fill.r1, c: ed.fill.c1 });
    else select(clamp({ r: ed.r + dr, c: ed.c + dc }));
    focusGrid();
  };

  const clearSelection = () => {
    if (!range || readOnly) return;
    props.onWrite(
      cellsIn(range).map(({ r, c }) => ({ row: r, col: COLS[c].key, text: '' })),
      'clear',
    );
  };

  const removeRows = () => {
    if (!range || !canAddRows) return;
    const doomed = [];
    for (let r = range.r0; r <= range.r1; r++) doomed.push(r);
    props.onRemove(doomed);
    select(clamp({ r: range.r0, c: 0 }));
  };

  // ——— Clipboard (while the grid has focus) ——————————————————————————————

  useEffect(() => {
    const active = () => !!gridRef.current?.contains(document.activeElement) && !editingRef.current;
    const onCopy = (e: ClipboardEvent) => {
      if (!active() || !range || !e.clipboardData) return;
      e.preventDefault();
      const grid: string[][] = [];
      for (let r = range.r0; r <= range.r1; r++) {
        const line: string[] = [];
        for (let c = range.c0; c <= range.c1; c++) line.push(valueOf(r, c));
        grid.push(line);
      }
      e.clipboardData.setData('text/plain', toTsv(grid));
      e.clipboardData.setData('text/html', toHtmlTable(grid));
    };
    const onPaste = (e: ClipboardEvent) => {
      if (!active() || !range || !e.clipboardData || readOnly) return;
      e.preventDefault();
      const grid = parseTsv(e.clipboardData.getData('text/plain'));
      if (grid.length === 0) return;
      const writes: CellWrite[] = [];
      if (grid.length === 1 && grid[0].length === 1) {
        for (const { r, c } of cellsIn(range))
          writes.push({ row: r, col: COLS[c].key, text: grid[0][0] });
      } else {
        grid.forEach((line, i) =>
          line.forEach((text, j) => {
            const c = range.c0 + j;
            const r = range.r0 + i;
            if (c <= LAST && (r <= maxRow || canAddRows))
              writes.push({ row: r, col: COLS[c].key, text });
          }),
        );
      }
      props.onWrite(writes, 'keep');
    };
    document.addEventListener('copy', onCopy);
    document.addEventListener('paste', onPaste);
    return () => {
      document.removeEventListener('copy', onCopy);
      document.removeEventListener('paste', onPaste);
    };
  });

  // ——— Keyboard ———————————————————————————————————————————————————————

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (editingRef.current) return;
    const mod = e.metaKey || e.ctrlKey;
    const moves: Record<string, Pos> = {
      ArrowUp: { r: -1, c: 0 },
      ArrowDown: { r: 1, c: 0 },
      ArrowLeft: { r: 0, c: -1 },
      ArrowRight: { r: 0, c: 1 },
    };
    const handled = () => {
      e.preventDefault();
      e.stopPropagation();
    };
    if (!sel) {
      if (moves[e.key]) {
        handled();
        select({ r: 0, c: 0 });
      }
      return;
    }
    if (moves[e.key]) {
      handled();
      const d = moves[e.key];
      const next = clamp({ r: sel.focus.r + d.r, c: sel.focus.c + d.c });
      if (e.shiftKey) setSel({ ...sel, focus: next });
      else select(next);
    } else if (e.key === 'Tab') {
      const step = e.shiftKey ? -1 : 1;
      const index = sel.focus.r * COLS.length + sel.focus.c + step;
      if (index < 0 || index > rows.length * COLS.length - 1) return; // leave the grid
      handled();
      select({ r: Math.floor(index / COLS.length), c: index % COLS.length });
    } else if ((e.key === 'Enter' && !mod) || e.key === 'F2') {
      handled();
      startEdit(sel.focus);
    } else if (e.key === 'Escape' && range && cellsIn(range).length > 1) {
      handled();
      select(sel.focus);
    } else if (e.key === 'Backspace' || e.key === 'Delete') {
      handled();
      if (mod) removeRows();
      else clearSelection();
    } else if (mod && e.key.toLowerCase() === 'a') {
      handled();
      select({ r: 0, c: 0 }, { r: maxRow, c: LAST });
    } else if (e.key.length === 1 && !mod) {
      handled();
      startEdit(sel.focus, e.key);
    }
  };

  // ——— Render —————————————————————————————————————————————————————————

  return (
    <div
      className={`sg ${readOnly ? 'readonly' : ''}`}
      ref={gridRef}
      tabIndex={0}
      role="grid"
      aria-label={t('Days')}
      onKeyDown={onKeyDown}
      data-testid="slot-grid"
    >
      <div className="sg-row sg-head" role="row">
        {COLS.map((col) => (
          <div key={col.key} className="sg-cell" role="columnheader">
            {col.title}
          </div>
        ))}
        <div />
      </div>
      {rows.map((row, r) => (
        <div
          key={row.key}
          role="row"
          className={`sg-row ${resolved[r]?.error && showErrors ? 'invalid' : ''}`}
          data-testid="slot"
          data-day={row.day}
        >
          {COLS.map((col, c) => {
            const isEditing = editing && editing.r === r && editing.c === c;
            const active = sel && sel.focus.r === r && sel.focus.c === c;
            const selected = !!range && inRange(range, r, c) && !active;
            const preview = editing?.fill && inRange(editing.fill, r, c) && !isEditing;
            const s = shown(r, c);
            return (
              <div
                key={col.key}
                role="gridcell"
                data-col={col.key}
                className={`sg-cell ${s.kind} ${selected ? 'sel' : ''} ${active ? 'active' : ''}`}
                onMouseDown={(e) => {
                  const ed = editingRef.current;
                  if (ed && ed.r === r && ed.c === c) return;
                  if (ed && !commitEdit()) return;
                  e.preventDefault();
                  focusGrid();
                  selecting.current = true;
                  if (e.shiftKey && sel) setSel({ ...sel, focus: { r, c } });
                  else select({ r, c });
                }}
                onMouseEnter={() => {
                  if (selecting.current && sel) setSel({ ...sel, focus: { r, c } });
                }}
                onDoubleClick={(e) => {
                  if (readOnly) return;
                  if (col.key === 'date') setPicker({ r, anchor: e.currentTarget });
                  else startEdit({ r, c });
                }}
              >
                {isEditing ? (
                  <CellInput
                    value={editing.value}
                    onChange={(value) => setEditing({ ...editing, value })}
                    onFinish={finishEdit}
                    onCancel={() => {
                      setEditing(null);
                      focusGrid();
                    }}
                    onBlur={() => {
                      if (!commitEdit()) setEditing(null);
                    }}
                    onSubmit={() => {
                      if (commitEdit()) props.onSubmit();
                    }}
                    label={t('{column}, {day}', { column: col.title, day: dayLabel(row.day) })}
                  />
                ) : preview ? (
                  <span className="fill-preview">{editing.value}</span>
                ) : (
                  s.text
                )}
              </div>
            );
          })}
          {canAddRows && rows.length > 1 ? (
            <button
              className="sg-remove"
              aria-label={t('Remove {day}', { day: dayLabel(row.day) })}
              onClick={() => props.onRemove([r])}
            >
              <X size={13} />
            </button>
          ) : (
            <div />
          )}
        </div>
      ))}
      {picker && (
        <DatePicker
          anchor={picker.anchor}
          value={rows[picker.r].day}
          onSelect={(day) => props.onWrite([{ row: picker.r, col: 'date', text: day }], 'clear')}
          onClose={() => {
            setPicker(null);
            focusGrid();
          }}
        />
      )}
    </div>
  );
}

function CellInput({
  value,
  label,
  onChange,
  onFinish,
  onCancel,
  onBlur,
  onSubmit,
}: {
  value: string;
  label: string;
  onChange: (value: string) => void;
  onFinish: (dr: number, dc: number) => void;
  onCancel: () => void;
  onBlur: () => void;
  onSubmit: () => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    el.focus({ preventScroll: true });
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);
  return (
    <input
      ref={ref}
      className="sg-editor"
      value={value}
      aria-label={label}
      onChange={(e) => onChange(e.target.value)}
      onBlur={onBlur}
      onMouseDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        const stop = () => {
          e.preventDefault();
          e.stopPropagation();
        };
        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
          stop();
          onSubmit();
        } else if (e.key === 'Enter') {
          stop();
          onFinish(e.shiftKey ? -1 : 1, 0);
        } else if (e.key === 'Tab') {
          stop();
          onFinish(0, e.shiftKey ? -1 : 1);
        } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          stop();
          onFinish(e.key === 'ArrowUp' ? -1 : 1, 0);
        } else if (e.key === 'Escape') {
          stop();
          onCancel();
        }
      }}
    />
  );
}

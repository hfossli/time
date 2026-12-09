import { language, locale, t } from '../lib/i18n.ts';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  Columns3,
  Eye,
  EyeOff,
  ClipboardPaste,
  Copy,
  Download,
  Lock,
  StickyNote,
  Trash2,
} from 'lucide-react';
import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { Entry, Project } from '../../shared/types.ts';
import { entryMenu, setLocked } from '../actions.ts';
import { DatePicker } from '../components/DatePicker.tsx';
import { Popover } from '../components/Popover.tsx';
import { withNodes } from '../components/withNodes.tsx';
import { modKey, useElementSize, useEntriesIn, useNow } from '../hooks.ts';
import { soleProject } from '../lib/filter.ts';
import { localeDateOrder } from '../lib/parse.ts';
import { entryDuration, isMissingDuration, isRunning } from '../lib/entry.ts';
import { overlaps } from '../lib/stats.ts';
import {
  type CellRange,
  type Column,
  type ColumnKey,
  COLUMNS as COLUMN_LIST,
  compareRows,
  formatCell,
  pasteToWrites,
  type Plan,
  planWrites,
  rangeToGrid,
  type RowWrite,
  type TableContext,
  visibleColumns,
  type WriteOptions,
} from '../lib/table.ts';
import { dayKey, formatDuration, fromDayKey, isSameDay, startOfDay } from '../lib/time.ts';
import { parseTsv, toHtmlTable, toTsv } from '../lib/tsv.ts';
import { confirmAction } from '../store/confirm.ts';
import { commit, deleteEntries, newId, snapshotQuery, useData } from '../store/data.ts';
import { toast } from '../store/toasts.ts';
import { copyGrid, downloadCsv as saveCsv } from '../exportGrid.ts';
import { openMenu } from '../store/menu.ts';
import { paintToggle } from '../paintToggle.ts';
import { setTableColumn, toggleTableColumn, ui, useUi, visibleRange } from '../store/ui.ts';

const ROW_H = 32;
/** Empty rows always shown below the data; more appear as you scroll (like a spreadsheet). */
const EMPTY_ROWS = 40;
const ROW_LIMIT = 100_000;
const GUTTER = 44;
const dateOrder = localeDateOrder();

interface Pos {
  r: number;
  c: number;
}
/** A Billable / Locked value being dragged over rows `from`…`to`. */
interface Paint {
  col: 'billable' | 'locked';
  value: boolean;
  from: number;
  to: number;
}
interface Selection {
  anchor: Pos;
  focus: Pos;
  /** Selected via column header or select-all: copy includes the header row. */
  header: boolean;
  /** Selected via row numbers: Delete removes the entries. */
  rows: boolean;
}
interface Editing {
  r: number;
  c: number;
  value: string;
  /** Typing over a multi-cell selection: the value goes into every cell of this range. */
  fill?: CellRange;
}

const toRange = (s: Selection): CellRange => ({
  r0: Math.min(s.anchor.r, s.focus.r),
  r1: Math.max(s.anchor.r, s.focus.r),
  c0: Math.min(s.anchor.c, s.focus.c),
  c1: Math.max(s.anchor.c, s.focus.c),
});
const cellInRange = (r: CellRange, row: number, col: number) =>
  row >= r.r0 && row <= r.r1 && col >= r.c0 && col <= r.c1;
const single = (p: Pos): Selection => ({ anchor: p, focus: p, header: false, rows: false });

/**
 * Spreadsheet-style table of entries. Copy/paste speaks the same tab-separated format as
 * Excel and Google Sheets (see src/lib/tsv.ts and src/lib/table.ts for the rules).
 */
export function TableView() {
  const projects = useData((s) => s.projects);
  const ready = useQuery(snapshotQuery).isSuccess;
  const hiddenProjects = useUi((s) => s.hiddenProjects);
  const filter = hiddenProjects.join(',');
  // With every project but one switched off, new rows go into that one (so they stay in view).
  const sole = soleProject(hiddenProjects, [...projects.keys(), '']);
  const tableRange = useUi((s) => s.tableRange);
  const date = useUi((s) => s.date);
  const weekStartsOn = useUi((s) => s.weekStartsOn);
  // Hidden columns are left out of the grid: selection, copy and positional paste use what's shown.
  const hidden = useUi((s) => s.tableHidden);
  const cols = useMemo(() => visibleColumns(hidden), [hidden]);
  const lastCol = cols.length - 1;
  const colsTemplate = `${GUTTER}px ${cols.map((c) => (c.width ? `${c.width}px` : 'minmax(280px, 1fr)')).join(' ')}`;
  const range = useMemo(
    () => visibleRange({ view: 'table', tableRange, date, weekStartsOn }),
    [tableRange, date, weekStartsOn],
  );
  const now = useNow(15_000);
  const visible = useEntriesIn(range, now);

  // Rows are sorted by the chosen column, then keep their position while you edit (like a
  // spreadsheet). Positions are snapshotted when the period, filter or sort changes; rows added since
  // then go last, in sort order.
  const sort = useUi((s) => s.tableSort);
  const sorted = useMemo(
    () => [...visible].sort(compareRows(sort, projects, now)),
    [visible, sort, projects, now],
  );
  const orderKey = `${range?.from.getTime()}|${range?.to.getTime()}|${filter}|${sort.key}:${sort.dir}|${ready}`;
  const [positions, setPositions] = useState({ key: '', pos: new Map<string, number>() });
  if (positions.key !== orderKey)
    setPositions({ key: orderKey, pos: new Map(sorted.map((e, i) => [e.id, i])) });
  const rows = useMemo(() => {
    const pos = positions.pos;
    return sorted
      .map((e, i) => ({ e, p: pos.get(e.id) ?? pos.size + i }))
      .sort((a, b) => a.p - b.p)
      .map((x) => x.e);
  }, [sorted, positions]);

  /** The header's sort button: sort by that column, or flip the direction if it already is. */
  const toggleSort = (key: ColumnKey) =>
    ui.set({
      tableSort:
        sort.key === key ? { key, dir: sort.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'asc' },
    });

  const [sel, setSel] = useState<Selection | null>(null);
  // Column numbers shift when columns are hidden or shown: start the selection over.
  const [shownFor, setShownFor] = useState(hidden);
  if (shownFor !== hidden) {
    setShownFor(hidden);
    setSel(null);
  }
  const [columnsMenu, setColumnsMenu] = useState<HTMLElement | null>(null);
  const [editing, setEditingState] = useState<Editing | null>(null);
  /** Double-clicked date cell: shows the month calendar anchored to it. */
  const [datePicker, setDatePicker] = useState<{ r: number; anchor: HTMLElement } | null>(null);
  // Mirrors `editing` synchronously so a blur that follows a commit can't commit twice.
  const editingRef = useRef<Editing | null>(null);
  const setEditing = (next: Editing | null) => {
    editingRef.current = next;
    setEditingState(next);
  };
  const [flash, setFlash] = useState<{ ids: Set<string>; n: number }>({ ids: new Set(), n: 0 });
  const scrollRef = useRef<HTMLDivElement>(null);
  const selecting = useRef(false);
  const [scrollTop, setScrollTop] = useState(0);
  const { height: viewHeight } = useElementSize(scrollRef);

  const maxRow = ROW_LIMIT - 1; // empty rows below the data take input too
  const clampPos = useCallback(
    (p: Pos): Pos => ({
      r: Math.max(0, Math.min(p.r, maxRow)),
      c: Math.max(0, Math.min(p.c, lastCol)),
    }),
    [maxRow, lastCol],
  );
  const selRange = useMemo(() => (sel ? toRange(sel) : null), [sel]);

  useEffect(() => {
    scrollRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    const up = () => (selecting.current = false);
    window.addEventListener('mouseup', up);
    return () => window.removeEventListener('mouseup', up);
  }, []);

  /**
   * Billable / Locked "painted" by dragging: pressed on one row's checkbox, every row from there to the
   * row under the pointer gets that row's new value — applied as one change on release.
   */
  const [paint, setPaintState] = useState<Paint | null>(null);
  const paintRef = useRef<Paint | null>(null); // the stroke as of now, for the release handler
  const setPaint = (next: Paint | null) => {
    paintRef.current = next;
    setPaintState(next);
  };
  const painted = (r: number, col: ColumnKey) =>
    paint &&
    paint.col === col &&
    r >= Math.min(paint.from, paint.to) &&
    r <= Math.max(paint.from, paint.to)
      ? paint.value
      : null;

  /**
   * While selecting or painting with the button down, a pointer above or below the table scrolls it
   * (faster the further out) and keeps extending to the row at the edge.
   */
  const autoScroll = (onRow: (r: number) => void) => {
    const el = scrollRef.current;
    if (!el) return;
    let y: number | null = null;
    let frame = 0;
    const onMove = (e: MouseEvent) => {
      y = e.clientY;
    };
    const tick = () => {
      const rect = el.getBoundingClientRect();
      const top = rect.top + ROW_H; // below the sticky header row
      if (y !== null && (y < top || y > rect.bottom)) {
        const out = y < top ? y - top : y - rect.bottom;
        el.scrollTop += Math.sign(out) * Math.min(48, 4 + Math.abs(out) / 2);
        const inside = Math.max(top, Math.min(rect.bottom - 1, y));
        onRow(Math.max(0, Math.floor((inside - top + el.scrollTop) / ROW_H)));
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    const stop = () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', stop);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', stop);
  };

  // On load, and when the period or filter changes: show the end of the data and the empty rows
  // below it, where new entries go.
  const loadKey = `${range?.from.getTime()}|${range?.to.getTime()}|${filter}|${ready}`;
  const scrolledFor = useRef('');
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el || !ready || scrolledFor.current === loadKey) return;
    scrolledFor.current = loadKey;
    const end = ROW_H * (1 + rows.length + 4); // header, data and a few empty rows
    el.scrollTop = Math.max(0, end - el.clientHeight);
  }, [loadKey, ready, rows.length]);

  // Keep the focused cell in view while navigating with the keyboard.
  const focusRow = sel?.focus.r;
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el || focusRow === undefined) return;
    const top = ROW_H + focusRow * ROW_H;
    if (top < el.scrollTop + ROW_H) el.scrollTop = top - ROW_H;
    else if (top + ROW_H > el.scrollTop + el.clientHeight)
      el.scrollTop = top + ROW_H - el.clientHeight;
  }, [focusRow]);

  const ctx = useCallback((): TableContext => {
    const today = startOfDay(new Date());
    const inRange = !range || (today >= range.from && today < range.to);
    return {
      projects: [...projects.values()],
      dateOrder,
      now: Date.now(),
      defaultDay: inRange ? today : range!.from,
      defaultProjectId: sole || null,
      newId,
    };
  }, [projects, range, sole]);

  const commitPlan = useCallback(
    (plan: Plan, label: string, quiet = false) => {
      if (plan.lockedSkipped > 0)
        toast(
          plan.lockedSkipped === 1
            ? t('A locked entry was left unchanged — unlock it to edit')
            : t('{count} locked entries were left unchanged — unlock them to edit', {
                count: plan.lockedSkipped,
              }),
        );
      if (plan.entries.length || plan.projects.length) {
        commit({ upsertProjects: plan.projects, upsertEntries: plan.entries }, label);
        setFlash((f) => ({ ids: new Set(plan.entries.map((e) => e.id)), n: f.n + 1 }));
        const outside = range
          ? plan.entries.filter(
              (e) => !overlaps(e, range.from.getTime(), range.to.getTime(), Date.now()),
            ).length
          : 0;
        if (!quiet || outside) {
          const parts = [];
          if (plan.created) parts.push(t('{count} created', { count: plan.created }));
          if (plan.updated) parts.push(t('{count} updated', { count: plan.updated }));
          const newProjects = plan.projects.length;
          if (newProjects)
            parts.push(
              newProjects > 1
                ? t('{count} new projects', { count: newProjects })
                : t('{count} new project', { count: newProjects }),
            );
          if (outside) parts.push(t('{count} outside this period', { count: outside }));
          const changes = parts.join(language === 'ja' ? '、' : ', ');
          toast(t('{label}: {changes}', { label, changes }), { undo: true });
        }
      }
      if (plan.errors.length) {
        const errors = plan.errors.slice(0, 2).join(' · ');
        toast(
          plan.errors.length > 2
            ? t('{errors} (+{count} more)', { errors, count: plan.errors.length - 2 })
            : errors,
          { tone: 'error' },
        );
      }
    },
    [range],
  );

  /** Commits a plan; unlocking more than one entry asks for confirmation first. */
  const applyPlan = useCallback(
    (plan: Plan, label: string, quiet = false) => {
      if (plan.unlocked <= 1) return commitPlan(plan, label, quiet);
      void confirmAction({
        title: t('Unlock {count} entries?', { count: plan.unlocked }),
        message: t('Unlocked entries can be changed and deleted again.'),
        confirmLabel: t('Unlock {count} entries', { count: plan.unlocked }),
      }).then((ok) => ok && commitPlan(plan, label, quiet));
    },
    [commitPlan],
  );

  const write = useCallback(
    (writes: RowWrite[], label: string, quiet = false, options?: WriteOptions) => {
      const plan = planWrites(writes, rows, ctx(), options);
      applyPlan(plan, label, quiet);
      return plan;
    },
    [rows, ctx, applyPlan],
  );

  const cellText = (r: number, c: number) =>
    r < rows.length ? formatCell(rows[r], cols[c].key, projects, now) : '';

  /** Rows × columns of a selection that hold real entries (the "new entry" row excluded). */
  const fillCells = (r: CellRange) => {
    const r1 = Math.min(r.r1, rows.length - 1);
    return r1 < r.r0 ? 0 : (r1 - r.r0 + 1) * (r.c1 - r.c0 + 1);
  };

  const startEdit = (p: Pos, value?: string) => {
    const key = cols[p.c].key;
    // Typing over a multi-cell selection fills every selected cell (the selection stays).
    if (value !== undefined && selRange && fillCells(selRange) > 1) {
      setEditing({ ...p, value, fill: selRange });
      return;
    }
    if (value === undefined && (key === 'billable' || key === 'locked')) {
      // Space/Enter toggles every selected row: all on → all off, otherwise all on (like Sheets).
      const r = selRange && cellInRange(selRange, p.r, p.c) ? selRange : null;
      const targets = r
        ? rows.slice(r.r0, Math.min(r.r1, rows.length - 1) + 1)
        : rows.slice(p.r, p.r + 1);
      if (targets.length === 0) return;
      if (key === 'locked') {
        const lock = !targets.every((e) => e.locked);
        void setLocked(
          targets.map((e) => e.id),
          lock,
        );
        return;
      }
      const on = !targets.every((e) => e.billable);
      const first = r ? r.r0 : p.r;
      write(
        targets.map((_, i) => ({ row: first + i, cells: { billable: on ? 'yes' : 'no' } })),
        targets.length === 1
          ? t('Toggle billable')
          : on
            ? t('Mark {count} billable', { count: targets.length })
            : t('Mark {count} not billable', { count: targets.length }),
        true,
      );
      return;
    }
    if (p.r < rows.length && rows[p.r].locked && key !== 'locked') {
      toast(t('This entry is locked — unlock it to edit'));
      return;
    }
    if (key === 'locked') return; // toggled, never typed
    let initial = value ?? cellText(p.r, p.c);
    if (key === 'end' && p.r < rows.length && rows[p.r].end === null && value === undefined)
      initial = '';
    setSel(single(p));
    setEditing({ ...p, value: initial });
  };

  /** Returns false when the value couldn't be parsed (editing continues). */
  const commitEdit = (): boolean => {
    const current = editingRef.current;
    if (!current) return true;
    const key = cols[current.c].key;
    if (current.fill) {
      const f = current.fill;
      const cells = Object.fromEntries(
        cols.slice(f.c0, f.c1 + 1).map((c) => [c.key, current.value]),
      );
      const writes: RowWrite[] = [];
      for (let row = f.r0; row <= Math.min(f.r1, rows.length - 1); row++)
        writes.push({ row, cells });
      setEditing(null);
      write(writes, t('Fill {count} cells', { count: fillCells(f) }), true, { blanks: 'clear' });
      return true;
    }
    if (current.value !== cellText(current.r, current.c)) {
      const plan = planWrites([{ row: current.r, cells: { [key]: current.value } }], rows, ctx(), {
        blanks: 'clear',
      });
      if (plan.errors.length) {
        toast(plan.errors[0], { tone: 'error' });
        return false;
      }
      setEditing(null);
      applyPlan(
        plan,
        current.r < rows.length
          ? t('Edit {column}', { column: cols[current.c].title.toLowerCase() })
          : t('Add entry'),
        true,
      );
      return true;
    }
    setEditing(null);
    return true;
  };

  const finishEdit = (dr: number, dc: number) => {
    const current = editingRef.current;
    if (!current) return;
    if (current.fill) {
      // A fill keeps its selection, so the next keystroke or ⌫ acts on the same cells.
      const f = current.fill;
      commitEdit();
      setSel({
        anchor: { r: f.r0, c: f.c0 },
        focus: { r: f.r1, c: f.c1 },
        header: false,
        rows: false,
      });
      scrollRef.current?.focus({ preventScroll: true });
      return;
    }
    // Typing in an empty row below the data adds the entry right after the last one.
    const typedValue = current.value.trim() !== '';
    const r = current.r >= rows.length && typedValue ? rows.length : current.r;
    if (!commitEdit()) return;
    const next = clampPos({ r: r + dr, c: current.c + dc });
    setSel(single(next));
    scrollRef.current?.focus({ preventScroll: true });
  };

  const cancelEdit = () => {
    setEditing(null);
    scrollRef.current?.focus({ preventScroll: true });
  };

  // ——— Clipboard ——————————————————————————————————————————————————

  const copySelection = useCallback(
    (clipboard: DataTransfer, s: Selection | null) => {
      const r = s ? toRange(s) : { r0: 0, r1: rows.length - 1, c0: 0, c1: lastCol };
      const withHeader = !s || s.header;
      const grid = rangeToGrid(rows, r, projects, Date.now(), withHeader, cols);
      if (grid.length === 0) return 0;
      clipboard.setData('text/plain', toTsv(grid));
      clipboard.setData('text/html', toHtmlTable(grid, { header: withHeader }));
      return grid.length - (withHeader ? 1 : 0);
    },
    [rows, projects, cols, lastCol],
  );

  const clearSelection = useCallback(
    (s: Selection) => {
      const r = toRange(s);
      const cells = Object.fromEntries(cols.slice(r.c0, r.c1 + 1).map((c) => [c.key, '']));
      const writes: RowWrite[] = [];
      for (let row = r.r0; row <= Math.min(r.r1, rows.length - 1); row++)
        writes.push({ row, cells });
      const plan = write(writes, t('Clear cells'), true, { blanks: 'clear' });
      if (plan.entries.length === 0 && writes.length > 0 && r.c0 === 0 && r.c1 === 0)
        toast(t('Every entry needs a date — it can be changed, not cleared'));
    },
    [rows, write, cols],
  );

  const deleteSelectedRows = useCallback(
    (s: Selection) => {
      const r = toRange(s);
      const ids = rows.slice(r.r0, r.r1 + 1).map((e) => e.id);
      deleteEntries(ids);
      setSel(single(clampPos({ r: r.r0, c: 0 })));
    },
    [rows, clampPos],
  );

  useEffect(() => {
    const inTable = () =>
      !!scrollRef.current?.contains(document.activeElement) && !editingRef.current;
    const onCopy = (e: ClipboardEvent) => {
      if (!inTable() || !e.clipboardData) return;
      e.preventDefault();
      const n = copySelection(e.clipboardData, sel);
      if (n > 0) toast(n === 1 ? t('Copied 1 row') : t('Copied {count} rows', { count: n }));
    };
    const onCut = (e: ClipboardEvent) => {
      if (!inTable() || !e.clipboardData || !sel) return;
      e.preventDefault();
      copySelection(e.clipboardData, sel);
      clearSelection(sel);
    };
    const onPaste = (e: ClipboardEvent) => {
      if (!inTable() || !e.clipboardData) return;
      e.preventDefault();
      const grid = parseTsv(e.clipboardData.getData('text/plain'));
      if (grid.length === 0) return;
      const r = sel ? toRange(sel) : null;
      const target = r
        ? { row: r.r0, col: r.c0, rowCount: r.r1 - r.r0 + 1, colCount: r.c1 - r.c0 + 1 }
        : { row: rows.length, col: 0, rowCount: 1, colCount: 1 };
      const writes = pasteToWrites(grid, target, rows.length, cols);
      write(writes, t('Paste'));
      if (writes.length > 0) {
        const width = Math.max(...grid.map((g) => g.length));
        // Pasted below the data, the rows land right after the last entry; the selection follows.
        const row = Math.min(target.row, rows.length);
        setSel({
          anchor: { r: row, c: target.col },
          focus: {
            r: row + writes.length - 1,
            c: Math.min(lastCol, target.col + Math.max(width, target.colCount) - 1),
          },
          header: false,
          rows: false,
        });
      }
    };
    document.addEventListener('copy', onCopy);
    document.addEventListener('cut', onCut);
    document.addEventListener('paste', onPaste);
    return () => {
      document.removeEventListener('copy', onCopy);
      document.removeEventListener('cut', onCut);
      document.removeEventListener('paste', onPaste);
    };
  }, [sel, rows, copySelection, clearSelection, write, editingRef, cols, lastCol]);

  // ——— Keyboard ———————————————————————————————————————————————————

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (editingRef.current) return; // the editor input handles its own keys
    const mod = e.metaKey || e.ctrlKey;
    const key = e.key;
    const arrows: Record<string, Pos> = {
      ArrowUp: { r: -1, c: 0 },
      ArrowDown: { r: 1, c: 0 },
      ArrowLeft: { r: 0, c: -1 },
      ArrowRight: { r: 0, c: 1 },
    };
    if (!sel) {
      if (arrows[key] || key === 'Tab' || key === 'Enter') {
        e.preventDefault();
        setSel(single({ r: 0, c: 0 }));
      }
      return;
    }
    const handled = () => e.preventDefault();

    if (arrows[key]) {
      handled();
      const d = arrows[key];
      const f = sel.focus;
      const next = mod
        ? // ⌘↓ goes to the first empty row, where the next entry goes.
          { r: d.r ? (d.r < 0 ? 0 : rows.length) : f.r, c: d.c ? (d.c < 0 ? 0 : lastCol) : f.c }
        : { r: f.r + d.r, c: f.c + d.c };
      const p = clampPos(next);
      setSel(e.shiftKey ? { ...sel, focus: p } : single(p));
      return;
    }
    switch (true) {
      case key === 'Tab': {
        handled();
        const f = sel.focus;
        let c = f.c + (e.shiftKey ? -1 : 1);
        let r = f.r;
        if (c > lastCol) [c, r] = [0, r + 1];
        if (c < 0) [c, r] = [lastCol, r - 1];
        setSel(single(clampPos({ r, c })));
        return;
      }
      case key === 'Enter' || key === 'F2':
        handled();
        startEdit(sel.focus);
        return;
      case key === ' ' && ['billable', 'locked'].includes(cols[sel.focus.c].key):
        handled();
        startEdit(sel.focus);
        return;
      case key === 'Escape':
        handled();
        if (sel.anchor.r !== sel.focus.r || sel.anchor.c !== sel.focus.c) setSel(single(sel.focus));
        else {
          setSel(null);
          scrollRef.current?.blur();
        }
        return;
      case key === 'Backspace' || key === 'Delete':
        handled();
        if (mod || sel.rows) deleteSelectedRows(sel);
        else clearSelection(sel);
        return;
      case mod && key.toLowerCase() === 'a':
        handled();
        setSel({
          anchor: { r: 0, c: 0 },
          focus: { r: Math.max(0, rows.length - 1), c: lastCol },
          header: true,
          rows: true,
        });
        return;
      case mod && key.toLowerCase() === 'd': {
        handled();
        const r = toRange(sel);
        const sourceRow = r.r0 === r.r1 ? r.r0 - 1 : r.r0;
        if (sourceRow < 0 || sourceRow >= rows.length) return;
        const cells = Object.fromEntries(
          cols.slice(r.c0, r.c1 + 1).map((c, i) => [c.key, cellText(sourceRow, r.c0 + i)]),
        ) as Partial<Record<ColumnKey, string>>;
        const writes: RowWrite[] = [];
        for (let row = Math.max(r.r0, sourceRow + 1); row <= r.r1; row++)
          writes.push({ row, cells });
        write(writes, t('Fill down'));
        return;
      }
      case key.length === 1 && !mod: // typing replaces the cell, like a spreadsheet
        handled();
        startEdit(sel.focus, key);
        return;
    }
  };

  // ——— Mouse ——————————————————————————————————————————————————————

  const onCellDown = (e: React.MouseEvent, p: Pos) => {
    const current = editingRef.current;
    if (current && current.r === p.r && current.c === p.c) return;
    if (current && !commitEdit()) return;
    e.preventDefault();
    scrollRef.current?.focus({ preventScroll: true });
    // Right-click inside the selection keeps it, so the menu can act on every selected row.
    if (e.button === 2 && selRange && p.r >= selRange.r0 && p.r <= selRange.r1) return;
    selecting.current = e.button === 0;
    setSel(e.shiftKey && sel ? { ...sel, focus: p } : single(p));
    if (e.button === 0)
      autoScroll((r) =>
        setSel((s) => (s ? { ...s, focus: { r: Math.min(r, maxRow), c: s.focus.c } } : s)),
      );
  };

  /** Pressed on a Billable / Locked checkbox: paint that row's new value over the rows dragged across. */
  const onPaintDown = (e: React.MouseEvent, p: Pos, col: 'billable' | 'locked') => {
    if (e.button !== 0 || e.shiftKey || e.metaKey || e.ctrlKey) return; // the cell handles those
    const entry = rows[p.r];
    if (!entry || (editingRef.current && !commitEdit())) return;
    e.preventDefault();
    e.stopPropagation();
    scrollRef.current?.focus({ preventScroll: true });
    setSel(single(p));
    setPaint({ col, value: !entry[col], from: p.r, to: p.r });
    autoScroll((r) => {
      const d = paintRef.current;
      if (d) setPaint({ ...d, to: Math.min(r, rows.length - 1) });
    });
    const release = () => {
      window.removeEventListener('mouseup', release);
      const d = paintRef.current;
      setPaint(null);
      if (d) applyPaintRef.current(d);
    };
    window.addEventListener('mouseup', release);
  };

  const applyPaint = (d: Paint) => {
    const [r0, r1] = [Math.min(d.from, d.to), Math.min(Math.max(d.from, d.to), rows.length - 1)];
    const targets = rows.slice(r0, r1 + 1).filter((e) => e[d.col] !== d.value);
    if (targets.length === 0) return;
    if (d.col === 'locked') {
      void setLocked(
        targets.map((e) => e.id),
        d.value,
      );
      return;
    }
    write(
      targets.map((e) => ({ row: rows.indexOf(e), cells: { billable: d.value ? 'yes' : 'no' } })),
      targets.length === 1
        ? t('Billable')
        : t('Billable on {count} rows', { count: targets.length }),
    );
  };
  const applyPaintRef = useRef(applyPaint);
  useEffect(() => {
    applyPaintRef.current = applyPaint;
  });

  /** Right-click a row: delete it — or every selected row when it's part of the selection. */
  const onRowMenu = (e: React.MouseEvent, r: number) => {
    if (r >= rows.length) return;
    const inSelection = selRange && r >= selRange.r0 && r <= selRange.r1;
    const targets = inSelection
      ? rows.slice(selRange.r0, Math.min(selRange.r1, rows.length - 1) + 1)
      : [rows[r]];
    entryMenu(e, targets);
  };
  const onCellEnter = (p: Pos) => {
    if (paint) setPaint({ ...paint, to: Math.min(p.r, rows.length - 1) });
    else if (selecting.current && sel) setSel({ ...sel, focus: p });
  };
  const onRowNumDown = (e: React.MouseEvent, r: number) => {
    if (editingRef.current && !commitEdit()) return;
    e.preventDefault();
    scrollRef.current?.focus({ preventScroll: true });
    const anchor = e.shiftKey && sel ? { r: sel.anchor.r, c: 0 } : { r, c: 0 };
    setSel({ anchor, focus: { r, c: lastCol }, header: false, rows: true });
  };
  const onHeaderDown = (e: React.MouseEvent, c: number) => {
    if (editingRef.current && !commitEdit()) return;
    e.preventDefault();
    scrollRef.current?.focus({ preventScroll: true });
    const last = Math.max(0, rows.length - 1);
    const anchor = e.shiftKey && sel?.header ? { r: 0, c: sel.anchor.c } : { r: 0, c };
    setSel({ anchor, focus: { r: last, c }, header: true, rows: false });
  };

  // ——— Toolbar actions ————————————————————————————————————————————

  const copyAll = async () => {
    const grid = rangeToGrid(
      rows,
      { r0: 0, r1: rows.length - 1, c0: 0, c1: lastCol },
      projects,
      Date.now(),
      true,
      cols,
    );
    await copyGrid(grid);
    toast(
      t('Copied {count} rows with headers — paste into Excel or Google Sheets', {
        count: rows.length,
      }),
    );
  };

  const downloadCsv = () => {
    const grid = rangeToGrid(
      rows,
      { r0: 0, r1: rows.length - 1, c0: 0, c1: lastCol },
      projects,
      Date.now(),
      true,
      cols,
    );
    saveCsv(grid, `time-${range ? dayKey(range.from) : 'all'}.csv`);
  };

  // ——— Render —————————————————————————————————————————————————————

  const totalMs = rows.reduce((sum, e) => sum + entryDuration(e, now), 0);
  const missingDurations = rows.filter(isMissingDuration).length;
  const selectedStats = useMemo(() => {
    if (!selRange) return null;
    const r1 = Math.min(selRange.r1, rows.length - 1);
    const count = (r1 - selRange.r0 + 1) * (selRange.c1 - selRange.c0 + 1);
    const durationCol = cols.findIndex((c) => c.key === 'duration');
    const sumsDuration = selRange.c0 <= durationCol && durationCol <= selRange.c1;
    let sum = 0;
    for (let r = selRange.r0; r <= r1; r++) sum += entryDuration(rows[r], now);
    return { rows: r1 - selRange.r0 + 1, count, sum: sumsDuration ? sum : null };
  }, [selRange, rows, now, cols]);

  // Empty rows: at least EMPTY_ROWS below the data, and always a screen more than you've scrolled to
  // or selected — so scrolling down keeps revealing empty rows, like a spreadsheet.
  const rowCount = Math.min(
    ROW_LIMIT,
    Math.max(
      rows.length + EMPTY_ROWS,
      Math.ceil((scrollTop + 2 * (viewHeight || 800)) / ROW_H),
      (sel ? Math.max(sel.anchor.r, sel.focus.r) : 0) + EMPTY_ROWS,
    ),
  );
  const first = Math.max(0, Math.floor(scrollTop / ROW_H) - 10);
  const last = Math.min(rowCount - 1, Math.ceil((scrollTop + (viewHeight || 800)) / ROW_H) + 10);
  const rendered: number[] = [];
  for (let r = first; r <= last; r++) rendered.push(r);

  const isSel = (r: number, c: number) =>
    !!selRange && r >= selRange.r0 && r <= selRange.r1 && c >= selRange.c0 && c <= selRange.c1;

  return (
    <div
      className="tv"
      style={{ '--cols': colsTemplate, '--row-h': `${ROW_H}px` } as React.CSSProperties}
    >
      <div className="tv-toolbar">
        <span className="hint">
          {withKeys(
            t(
              '{paste} paste from Excel / Google Sheets · {selectAll} then {copy} copies with headers',
            ),
            { paste: shortcut('V'), selectAll: shortcut('A'), copy: shortcut('C') },
          )}
        </span>
        <span className="spacer" />
        {sel?.rows && selRange && selRange.r0 < rows.length && (
          <button className="btn sm danger" onClick={() => deleteSelectedRows(sel)}>
            <Trash2 size={14} />{' '}
            {t('Delete {count} rows', {
              count: Math.min(selRange.r1, rows.length - 1) - selRange.r0 + 1,
            })}
          </button>
        )}
        <button
          className="btn sm"
          aria-expanded={columnsMenu !== null}
          onClick={(e) => setColumnsMenu(columnsMenu ? null : e.currentTarget)}
          title={t('Show or hide columns')}
        >
          <Columns3 size={14} />
          {hidden.length ? t('Columns · {count} hidden', { count: hidden.length }) : t('Columns')}
        </button>
        {columnsMenu && (
          <Popover anchor={columnsMenu} onClose={() => setColumnsMenu(null)} width={200}>
            <div className="tv-columns" role="group" aria-label={t('Columns')}>
              {COLUMN_LIST.map((col) => {
                const shown = !hidden.includes(col.key);
                return (
                  <div
                    key={col.key}
                    className="tv-column-toggle"
                    role="checkbox"
                    aria-checked={shown}
                    aria-label={col.title}
                    tabIndex={0}
                    {...paintToggle('columns', shown, (on) => setTableColumn(col.key, on))}
                    onKeyDown={(e) => {
                      if (e.key !== ' ' && e.key !== 'Enter') return;
                      e.preventDefault();
                      toggleTableColumn(col.key);
                    }}
                  >
                    <span className={`tv-check ${shown ? 'on' : ''}`} aria-hidden>
                      {shown && <Check size={11} strokeWidth={3} />}
                    </span>
                    {col.title}
                  </div>
                );
              })}
              {hidden.length > 0 && (
                <button className="btn sm" onClick={() => ui.set({ tableHidden: [] })}>
                  {t('Show all')}
                </button>
              )}
            </div>
          </Popover>
        )}
        <button
          className="btn sm"
          onClick={copyAll}
          disabled={rows.length === 0}
          data-testid="copy-all"
        >
          <Copy size={14} /> {t('Copy all')}
        </button>
        <button className="btn sm" onClick={downloadCsv} disabled={rows.length === 0}>
          <Download size={14} /> CSV
        </button>
      </div>

      <div
        className="tv-scroll"
        ref={scrollRef}
        tabIndex={0}
        onKeyDown={onKeyDown}
        onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
        data-testid="table"
        role="grid"
        aria-rowcount={rowCount + 1}
        aria-colcount={cols.length}
      >
        <div className="tv-row tv-head" role="row">
          <div
            className="tv-cell rownum"
            title={t('Select all')}
            onMouseDown={(e) => {
              e.preventDefault();
              scrollRef.current?.focus({ preventScroll: true });
              setSel({
                anchor: { r: 0, c: 0 },
                focus: { r: Math.max(0, rows.length - 1), c: lastCol },
                header: true,
                rows: true,
              });
            }}
          />
          {cols.map((col, c) => (
            <div
              key={col.key}
              role="columnheader"
              aria-sort={
                sort.key === col.key ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'
              }
              data-col={col.key}
              className={`tv-cell ${col.align ?? ''} ${sel?.header && selRange && c >= selRange.c0 && c <= selRange.c1 ? 'sel-col' : ''} ${sort.key === col.key ? 'sorted' : ''}`}
              onMouseDown={(e) => onHeaderDown(e, c)}
              onContextMenu={(e) =>
                openMenu(e, [
                  {
                    label: t('Hide {column}', { column: col.title }),
                    icon: EyeOff,
                    disabled: cols.length === 1,
                    run: () => toggleTableColumn(col.key),
                  },
                  ...(hidden.length
                    ? [
                        {
                          label: t('Show all columns'),
                          icon: Eye,
                          run: () => ui.set({ tableHidden: [] }),
                        },
                      ]
                    : []),
                ])
              }
            >
              <span className="text">{col.title}</span>
              <button
                className="sort-btn"
                aria-label={t('Sort by {column}', { column: col.title })}
                title={
                  sort.key === col.key
                    ? sort.dir === 'asc'
                      ? t('Sorted ascending — click to reverse')
                      : t('Sorted descending — click to reverse')
                    : t('Sort by {column}', { column: col.title })
                }
                onMouseDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation(); // the header itself selects the column
                }}
                onClick={() => toggleSort(col.key)}
              >
                {sort.key !== col.key ? (
                  <ArrowUpDown size={12} />
                ) : sort.dir === 'asc' ? (
                  <ArrowUp size={12} />
                ) : (
                  <ArrowDown size={12} />
                )}
              </button>
            </div>
          ))}
        </div>

        <div className="tv-body" style={{ height: rowCount * ROW_H }}>
          {rendered.map((r) => {
            const entry: Entry | undefined = rows[r];
            const ghost = !entry;
            return (
              <div
                key={entry?.id ?? `empty-${r}`}
                className={`tv-row ${ghost ? 'tv-ghost' : ''} ${r === rows.length ? 'next' : ''} ${entry?.locked ? 'locked' : ''}`}
                style={{ top: r * ROW_H }}
                role="row"
                aria-rowindex={r + 1}
                data-row={r}
                data-entry-id={entry?.id}
                onContextMenu={(e) => onRowMenu(e, r)}
              >
                <div className="tv-cell rownum" onMouseDown={(e) => onRowNumDown(e, r)}>
                  {r + 1}
                </div>
                {cols.map((col, c) => {
                  const active = sel && sel.focus.r === r && sel.focus.c === c;
                  const isEditing = editing && editing.r === r && editing.c === c;
                  const flashing = entry && flash.ids.has(entry.id);
                  return (
                    <div
                      key={`${col.key}-${flashing ? flash.n : 0}`}
                      role="gridcell"
                      data-col={col.key}
                      className={`tv-cell ${col.align ?? ''} ${isSel(r, c) && !active ? 'sel' : ''} ${active ? 'active' : ''} ${flashing ? 'flash' : ''} ${col.key === 'date' || col.key === 'start' || col.key === 'end' ? 'mono' : ''}`}
                      onMouseDown={(e) => onCellDown(e, { r, c })}
                      onMouseEnter={() => onCellEnter({ r, c })}
                      onDoubleClick={(e) => {
                        if (col.key === 'date') setDatePicker({ r, anchor: e.currentTarget });
                        else if (col.key !== 'billable' && col.key !== 'locked')
                          startEdit({ r, c });
                      }}
                    >
                      {isEditing ? (
                        <CellEditor
                          editing={editing}
                          column={cols[editing.c]}
                          onChange={(value) => setEditing({ ...editing, value })}
                          onFinish={finishEdit}
                          onCancel={cancelEdit}
                          onBlurCommit={() => {
                            if (!commitEdit()) setEditing(null);
                          }}
                        />
                      ) : entry && editing?.fill && cellInRange(editing.fill, r, c) ? (
                        // While typing over a selection, every selected cell shows the new value.
                        <span className="text fill-preview">{editing.value}</span>
                      ) : entry ? (
                        <CellContent
                          entry={entry}
                          col={col.key}
                          projects={projects}
                          now={now}
                          painted={painted(r, col.key)}
                          onPaintDown={(e) =>
                            (col.key === 'billable' || col.key === 'locked') &&
                            onPaintDown(e, { r, c }, col.key)
                          }
                        />
                      ) : (
                        c === 0 &&
                        r === rows.length && <span className="text">{t('New entry…')}</span>
                      )}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>

        {rows.length === 0 && (
          <div className="tv-empty">
            <ClipboardPaste size={22} />
            <h3>{t('No entries in this period')}</h3>
            <p>
              {withKeys(
                t(
                  'Type in the first row, or copy rows in Excel or Google Sheets and press {paste} here.',
                ),
                { paste: shortcut('V') },
              )}
            </p>
            <p>
              {t(
                'Headers like Date, Start, End, Duration, Project and Description are matched automatically.',
              )}
            </p>
          </div>
        )}
      </div>

      <div className="tv-footer">
        <span>
          {withNodes(rows.length === 1 ? t('{count} entry') : t('{count} entries'), {
            count: <strong>{rows.length}</strong>,
          })}
        </span>
        <span>
          {withNodes(t('Total {duration}'), {
            duration: <strong>{formatDuration(totalMs)}</strong>,
          })}
        </span>
        {missingDurations > 0 && (
          <span className="tv-warn" data-testid="missing-durations">
            {t('{count} without a duration', { count: missingDurations })}
          </span>
        )}
        <span className="spacer" />
        {editing?.fill && (
          <span className="tv-fill-hint">
            {withNodes(t('{enter} fills {count} cells'), {
              enter: <span className="kbd">↵</span>,
              count: fillCells(editing.fill),
            })}
          </span>
        )}
        {!editing && selectedStats && selectedStats.count > 1 && (
          <span data-testid="selection-stats">
            {selectedStats.rows === 1
              ? t('{count} row selected', { count: selectedStats.rows })
              : t('{count} rows selected', { count: selectedStats.rows })}
            {selectedStats.sum !== null && (
              <>
                {' · '}
                {withNodes(t('Sum {duration}'), {
                  duration: <strong>{formatDuration(selectedStats.sum)}</strong>,
                })}
              </>
            )}
          </span>
        )}
      </div>
      {datePicker && (
        <DatePicker
          anchor={datePicker.anchor}
          value={rows[datePicker.r]?.day ?? dayKey(ctx().defaultDay)}
          onSelect={(day) =>
            write([{ row: datePicker.r, cells: { date: day } }], t('Edit date'), true, {
              blanks: 'clear',
            })
          }
          onClose={() => {
            setDatePicker(null);
            scrollRef.current?.focus({ preventScroll: true });
          }}
        />
      )}
      <datalist id="tv-projects">
        {[...projects.values()].map((p) => (
          <option key={p.id} value={p.name} />
        ))}
      </datalist>
    </div>
  );
}

function CellContent({
  entry,
  col,
  projects,
  now,
  painted,
  onPaintDown,
}: {
  entry: Entry;
  col: ColumnKey;
  projects: Map<string, Project>;
  /** Billable / Locked while being painted by a drag (null: as stored). */
  painted: boolean | null;
  /** Pressed on the checkbox: start painting (see `onPaintDown`). */
  onPaintDown: (e: React.MouseEvent) => void;
  now: number;
}) {
  switch (col) {
    case 'date':
      return (
        <>
          <span className="text">{entry.day}</span>
          <span style={{ color: 'var(--text-4)', fontSize: 11 }}>
            {fromDayKey(entry.day).toLocaleDateString(locale, { weekday: 'short' })}
          </span>
        </>
      );
    case 'duration':
      if (isMissingDuration(entry)) return <span className="required">{t('required')}</span>;
      return <span className="text">{formatCell(entry, col, projects, now)}</span>;
    case 'end':
      if (isRunning(entry)) return <span className="running">{t('running')}</span>;
      if (entry.start === null || entry.end === null) return null;
      return (
        <>
          <span className="text">{formatCell(entry, 'end', projects, now)}</span>
          {!isSameDay(entry.start, entry.end) && (
            <span className="plus">
              +
              {Math.round(
                (startOfDay(entry.end).getTime() - startOfDay(entry.start).getTime()) / 86_400_000,
              )}
            </span>
          )}
        </>
      );
    case 'project': {
      const p = entry.projectId ? projects.get(entry.projectId) : undefined;
      if (!p) return null;
      return (
        <>
          <span className="dot" style={{ '--c': p.color } as React.CSSProperties} />
          <span className="text">{p.name}</span>
        </>
      );
    }
    case 'locked': {
      const on = painted ?? entry.locked;
      return (
        <span
          className={`tv-check lock ${on ? 'on' : ''} ${painted !== null ? 'painting' : ''}`}
          role="checkbox"
          aria-checked={on}
          aria-label={t('Locked')}
          title={t('Click to lock — drag up or down to do the same to other rows')}
          onMouseDown={onPaintDown}
        >
          {on && <Lock size={10} strokeWidth={2.75} />}
        </span>
      );
    }
    case 'billable': {
      const on = painted ?? entry.billable;
      return (
        <span
          className={`tv-check ${on ? 'on' : ''} ${painted !== null ? 'painting' : ''}`}
          role="checkbox"
          aria-checked={on}
          aria-label={t('Billable')}
          title={t('Click to toggle — drag up or down to do the same to other rows')}
          onMouseDown={onPaintDown}
        >
          {on && <Check size={11} strokeWidth={3} />}
        </span>
      );
    }
    case 'description':
      return (
        <>
          {entry.note && (
            <span
              title={t('Private note: {note}', { note: entry.note })}
              style={{ display: 'flex' }}
            >
              <StickyNote size={11} className="note-icon" />
            </span>
          )}
          <span className="text">{entry.description}</span>
        </>
      );
    default:
      return <span className="text">{formatCell(entry, col, projects, now)}</span>;
  }
}

/** ⌘ + `key` as keycaps. */
function shortcut(key: string) {
  return (
    <>
      <span className="kbd">{modKey}</span>
      <span className="kbd">{key}</span>
    </>
  );
}

/** A translated sentence with `{name}` placeholders replaced by elements (keycaps). */
function withKeys(text: string, parts: Record<string, React.ReactNode>) {
  return text
    .split(/\{(\w+)\}/)
    .map((piece, i) => (i % 2 ? <Fragment key={i}>{parts[piece]}</Fragment> : piece));
}

function CellEditor({
  editing,
  onChange,
  onFinish,
  onCancel,
  onBlurCommit,
  column,
}: {
  editing: Editing;
  column: Column;
  onChange: (value: string) => void;
  onFinish: (dr: number, dc: number) => void;
  onCancel: () => void;
  onBlurCommit: () => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const key = column.key;
  useLayoutEffect(() => {
    const el = ref.current!;
    el.focus({ preventScroll: true });
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);
  return (
    <input
      ref={ref}
      className="tv-editor"
      value={editing.value}
      list={key === 'project' ? 'tv-projects' : undefined}
      onChange={(e) => onChange(e.target.value)}
      onBlur={onBlurCommit}
      onMouseDown={(e) => e.stopPropagation()}
      aria-label={column.title}
      onKeyDown={(e) => {
        const moves: Record<string, [number, number]> = {
          Enter: [e.shiftKey ? -1 : 1, 0],
          Tab: [0, e.shiftKey ? -1 : 1],
          ArrowUp: [-1, 0],
          ArrowDown: [1, 0],
        };
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          onCancel();
        } else if (moves[e.key] && !(key === 'project' && e.key.startsWith('Arrow'))) {
          e.preventDefault();
          e.stopPropagation();
          onFinish(...moves[e.key]);
        }
      }}
    />
  );
}

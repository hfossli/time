/**
 * Spreadsheet semantics of the table view, kept free of React so it can be unit tested:
 * how entries become cells, and how typed / pasted cells become entry changes.
 */

import { type Entry, type Project, PROJECT_COLORS } from '../../shared/types.ts';
import {
  byTime,
  entryDuration,
  isMissingDuration,
  isRunning,
  normalizeEntry,
  sortTime,
} from './entry.ts';
import { t } from './i18n.ts';
import { defaultCurrency, hoursOf, sheetNumber } from './money.ts';
import {
  type DateOrder,
  parseBool,
  parseDate,
  parseDateTime,
  parseDuration,
  parseTime,
} from './parse.ts';
import {
  addDays,
  atMinutes,
  dayKey,
  formatDuration,
  formatTime,
  fromDayKey,
  minutesOfDay,
  startOfDay,
} from './time.ts';
import { type Grid, normalizeGrid } from './tsv.ts';

export type ColumnKey =
  | 'date'
  | 'start'
  | 'end'
  | 'duration'
  | 'project'
  | 'description'
  | 'billable'
  | 'locked';

export interface Column {
  key: ColumnKey;
  title: string;
  /** Pixel width, or `0` for the column that takes the remaining space. */
  width: number;
  align?: 'right' | 'center';
  /** Normalized header names recognised when pasting a sheet with a header row. */
  aliases: string[];
}

export const COLUMNS: Column[] = [
  {
    key: 'date',
    title: t('Date'),
    width: 164,
    aliases: ['date', 'day', 'dato', 'dag', 'datum', 'when', '日付', '日にち', '日'],
  },
  {
    key: 'start',
    title: t('Start'),
    width: 76,
    aliases: [
      'start',
      'starttime',
      'startat',
      'started',
      'from',
      'fra',
      'begin',
      'begins',
      '開始',
      '開始時刻',
      '開始時間',
    ],
  },
  {
    key: 'end',
    title: t('End'),
    width: 76,
    aliases: [
      'end',
      'endtime',
      'endat',
      'ended',
      'to',
      'til',
      'stop',
      'stopp',
      'finish',
      'slutt',
      'until',
      '終了',
      '終了時刻',
      '終了時間',
    ],
  },
  {
    key: 'duration',
    title: t('Duration'),
    width: 104,
    align: 'right',
    aliases: [
      'duration',
      'hours',
      'hrs',
      'h',
      'time',
      'timespent',
      'timer',
      'antalltimer',
      'varighet',
      'tid',
      'length',
      'total',
      '時間',
      '作業時間',
      '所要時間',
      '工数',
    ],
  },
  {
    key: 'project',
    title: t('Project'),
    width: 180,
    aliases: [
      'project',
      'prosjekt',
      'projekt',
      'client',
      'kunde',
      'customer',
      'category',
      'kategori',
      'プロジェクト',
      '案件',
      '顧客',
    ],
  },
  {
    key: 'description',
    title: t('Description'),
    width: 0,
    aliases: [
      'description',
      'beskrivelse',
      'desc',
      'task',
      'oppgave',
      'note',
      'notes',
      'notat',
      'comment',
      'comments',
      'kommentar',
      'what',
      'activity',
      'aktivitet',
      'details',
      'title',
      'summary',
      'text',
      'tekst',
      '内容',
      '作業内容',
      '説明',
      'タスク',
      '備考',
    ],
  },
  {
    key: 'billable',
    title: t('Billable'),
    width: 96,
    align: 'center',
    aliases: [
      'billable',
      'fakturerbar',
      'fakturerbart',
      'billed',
      'invoice',
      'fakturer',
      'faktura',
      '請求対象',
      '請求',
    ],
  },
  {
    key: 'locked',
    title: t('Locked'),
    width: 92,
    align: 'center',
    aliases: ['locked', 'lock', 'låst', 'last', 'ロック', 'ロック中'],
  },
];

export const columnIndex = (key: ColumnKey) => COLUMNS.findIndex((c) => c.key === key);

export interface TableContext {
  projects: Project[];
  dateOrder: DateOrder;
  now: number;
  /** Day used for new rows that don't say which day they're on. */
  defaultDay: Date;
  defaultProjectId: string | null;
  newId: () => string;
}

/**
 * A cell's text. `display` is what the table shows (durations as `1:30`); `sheet` is what's copied and
 * exported — durations as decimal hours (`1.5`, or `1,5` where that's the decimal mark), which Excel and
 * Google Sheets read as numbers.
 */
export function formatCell(
  entry: Entry,
  key: ColumnKey,
  projects: Map<string, Project>,
  now: number,
  format: 'display' | 'sheet' = 'display',
): string {
  switch (key) {
    case 'date':
      return entry.day;
    case 'start':
      return entry.start === null ? '' : formatTime(entry.start);
    case 'end':
      return entry.end === null ? '' : formatTime(entry.end);
    case 'duration': {
      if (isMissingDuration(entry)) return '';
      const ms = entryDuration(entry, now);
      return format === 'sheet' ? sheetNumber(hoursOf(ms)) : formatDuration(ms, 'clock');
    }
    case 'project':
      return entry.projectId ? (projects.get(entry.projectId)?.name ?? '') : '';
    case 'description':
      return entry.description;
    case 'billable':
      return entry.billable ? t('Yes') : t('No');
    case 'locked':
      return entry.locked ? t('Yes') : t('No');
  }
}

export interface CellRange {
  r0: number;
  r1: number;
  c0: number;
  c1: number;
}

/**
 * Cells of `rows` inside `range` (inclusive) as copied to a spreadsheet, optionally preceded by the column
 * titles. Column numbers count `columns` (the visible ones, when some are hidden).
 */
export function rangeToGrid(
  rows: Entry[],
  range: CellRange,
  projects: Map<string, Project>,
  now: number,
  withHeader = false,
  columns: Column[] = COLUMNS,
): Grid {
  const cols = columns.slice(range.c0, range.c1 + 1);
  const grid: Grid = withHeader ? [cols.map((c) => c.title)] : [];
  for (let r = range.r0; r <= range.r1 && r < rows.length; r++)
    grid.push(cols.map((c) => formatCell(rows[r], c.key, projects, now, 'sheet')));
  return grid;
}

const normalizeHeader = (s: string) =>
  s
    .toLowerCase()
    .replace(/\(.*?\)|\[.*?\]|（.*?）|【.*?】/g, '')
    .replace(/[^a-zæøåäöü\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}ー]/gu, '');

/** Column keys for a header row, or null when the row looks like data. */
export function detectHeader(row: string[], totalRows: number): (ColumnKey | null)[] | null {
  const keys = row.map((cell) => {
    const name = normalizeHeader(cell);
    return name ? (COLUMNS.find((c) => c.aliases.includes(name))?.key ?? null) : null;
  });
  const matched = new Set(keys.filter((k) => k !== null)).size;
  const nonEmpty = row.filter((c) => c.trim()).length;
  return matched >= 2 || (matched === 1 && nonEmpty === 1 && totalRows > 1) ? keys : null;
}

/** Text written to one or more cells of one row. Rows at or past `rows.length` become new entries. */
export interface RowWrite {
  row: number;
  cells: Partial<Record<ColumnKey, string>>;
}

export interface Plan {
  /** New and changed entries, in row order. */
  entries: Entry[];
  /** Projects created on the fly for unknown project names. */
  projects: Project[];
  created: number;
  updated: number;
  errors: string[];
  /** Locked rows that writes would have changed (they were left alone). */
  lockedSkipped: number;
  /** Rows these writes unlock. */
  unlocked: number;
}

// Duration before the times: a row with Start + Duration gets End = Start + Duration, and a row with
// Start + End lets the time range decide the duration.
const APPLY_ORDER: ColumnKey[] = [
  'locked',
  'date',
  'duration',
  'start',
  'end',
  'project',
  'description',
  'billable',
];

export interface WriteOptions {
  /**
   * `keep` (paste): blank cells leave date, times and duration alone, so a sparse sheet never wipes data.
   * `clear` (Delete key, typing an empty value): blank cells clear what can be cleared.
   */
  blanks: 'keep' | 'clear';
}

/**
 * The table shows empty rows below the data (like a spreadsheet), but entries have no gaps between
 * them: writes into rows past the end become the next rows, in order. Blank new rows are dropped.
 */
export function compactNewRows(writes: RowWrite[], rowsLength: number): RowWrite[] {
  const blank = (w: RowWrite) => Object.values(w.cells).every((v) => !v?.trim());
  const newRows = [
    ...new Set(writes.filter((w) => w.row >= rowsLength && !blank(w)).map((w) => w.row)),
  ].sort((a, b) => a - b);
  const to = new Map(newRows.map((row, i) => [row, rowsLength + i]));
  return writes.flatMap((w) => {
    if (w.row < rowsLength) return [w];
    const row = to.get(w.row);
    return row === undefined ? [] : [{ ...w, row }];
  });
}

export function planWrites(
  input: RowWrite[],
  rows: Entry[],
  ctx: TableContext,
  options: WriteOptions = { blanks: 'keep' },
): Plan {
  const plan: Plan = {
    entries: [],
    projects: [],
    created: 0,
    updated: 0,
    errors: [],
    lockedSkipped: 0,
    unlocked: 0,
  };
  const byName = new Map(ctx.projects.map((p) => [p.name.toLowerCase(), p]));
  const resolveProject = (name: string): string => {
    const key = name.toLowerCase();
    let project = byName.get(key);
    if (!project) {
      project = {
        id: ctx.newId(),
        name,
        color: PROJECT_COLORS[(ctx.projects.length + plan.projects.length) % PROJECT_COLORS.length],
        rate: null,
        currency: defaultCurrency(ctx.projects),
        archived: false,
        createdAt: ctx.now,
      };
      byName.set(key, project);
      plan.projects.push(project);
    }
    return project.id;
  };
  // The table as it will look after the writes so far; new rows without a date take the row above's.
  const planned = rows.slice();
  const writes = compactNewRows(input, rows.length);

  for (const write of writes) {
    const existing = write.row < rows.length ? planned[write.row] : null;
    const fail = (key: ColumnKey, value: string, what: string) =>
      plan.errors.push(
        t("Row {row}, {column}: couldn't read “{value}” as {what}", {
          row: write.row + 1,
          column: titleOf(key),
          value,
          what,
        }),
      );
    if (!existing && Object.values(write.cells).every((v) => !v?.trim())) continue;
    let entry = existing ?? newEntry(planned[write.row - 1] ?? null, ctx);
    // A locked row only takes an unlock (the Locked cell); everything else is left alone.
    const lockText = write.cells.locked?.trim();
    const unlocking = !!existing?.locked && !!lockText && parseBool(lockText) === false;
    const frozen = existing?.locked && !unlocking;
    if (frozen && Object.keys(write.cells).some((k) => k !== 'locked')) plan.lockedSkipped++;

    for (const key of APPLY_ORDER) {
      const raw = write.cells[key];
      if (raw === undefined || (frozen && key !== 'locked')) continue;
      const result = applyCell(entry, key, raw, { ...ctx, ...options }, resolveProject);
      if ('error' in result) fail(key, raw.trim(), result.error);
      else entry = result.entry;
    }
    // Clearing the duration together with the times leaves the duration to be filled in.
    if (options.blanks === 'clear' && write.cells.duration?.trim() === '' && entry.start === null)
      entry = { ...entry, duration: 0 };

    planned[write.row] = entry;
    if (existing?.locked && !entry.locked) plan.unlocked++;
    if (!existing) {
      plan.entries.push(entry);
      plan.created++;
    } else if (!sameEntry(existing, entry)) {
      plan.entries.push({ ...entry, updatedAt: ctx.now });
      plan.updated++;
    }
  }
  return plan;
}

/** An empty, untimed row on the day of the row above (or the default day); duration still missing. */
function newEntry(previous: Entry | null, ctx: TableContext): Entry {
  return {
    id: ctx.newId(),
    description: '',
    note: '',
    projectId: ctx.defaultProjectId,
    day: previous?.day ?? dayKey(ctx.defaultDay),
    start: null,
    end: null,
    duration: 0,
    billable: false,
    locked: false,
    createdAt: ctx.now,
    updatedAt: ctx.now,
  };
}

const titleOf = (key: ColumnKey) => COLUMNS.find((c) => c.key === key)!.title;

function sameEntry(a: Entry, b: Entry): boolean {
  return (
    a.description === b.description &&
    a.projectId === b.projectId &&
    a.day === b.day &&
    a.start === b.start &&
    a.end === b.end &&
    a.duration === b.duration &&
    a.billable === b.billable &&
    a.locked === b.locked
  );
}

type CellResult = { entry: Entry } | { error: string };

/** A time of day from a cell: `9:30`, or `2026-12-01 09:30` (which also moves the day). */
function readTime(text: string, ctx: Pick<TableContext, 'dateOrder' | 'now'>) {
  const minutes = parseTime(text);
  if (minutes !== null) return { minutes, date: null };
  const dt = parseDateTime(text, ctx.dateOrder, new Date(ctx.now));
  return dt ? { minutes: dt.minutes, date: dt.date } : null;
}

/**
 * Sets one column of an entry from text. Times are optional, duration and date are required:
 *  - Start/End: a time range needs both; the missing one follows from the duration.
 *    Clearing either removes the time range and keeps the duration.
 *  - Duration: sets the end of a timed entry, or the hours of an untimed one.
 *  - Date: moves the entry (and its times) to another day.
 * Blank text is ignored when `blanks` is `keep` (paste) for date, times and duration.
 */
export function applyCell(
  entry: Entry,
  key: ColumnKey,
  raw: string,
  ctx: Pick<TableContext, 'dateOrder' | 'now'> & Partial<WriteOptions>,
  resolveProject: (name: string) => string,
): CellResult {
  const text = raw.trim();
  const clear = !text && ctx.blanks === 'clear';
  const done = (e: Entry): CellResult => ({ entry: normalizeEntry(e) });
  const running = isRunning(entry);
  switch (key) {
    case 'date': {
      if (!text) return { entry }; // a row always has a day
      const day = parseDate(text, ctx.dateOrder, new Date(ctx.now));
      if (!day) return { error: t('a date') };
      if (entry.start === null) return done({ ...entry, day: dayKey(day) });
      const start = atMinutes(day, minutesOfDay(entry.start));
      const delta = start - entry.start;
      return done({ ...entry, start, end: entry.end === null ? null : entry.end + delta });
    }
    case 'start':
    case 'end': {
      if (!text) {
        if (!clear || entry.start === null || running) return { entry };
        return done({ ...entry, start: null, end: null, duration: entryDuration(entry, ctx.now) });
      }
      const read = readTime(text, ctx);
      if (!read) return { error: t('a time') };
      const length = entryDuration(entry, ctx.now);
      if (key === 'start') {
        const start = atMinutes(read.date ?? entry.start ?? fromDayKey(entry.day), read.minutes);
        if (running) {
          if (start > ctx.now)
            return { error: t('a time (a running timer can’t start in the future)') };
          return done({ ...entry, start });
        }
        const end = entry.end !== null && entry.end > start ? entry.end : start + length;
        return done({ ...entry, start, end });
      }
      const base = read.date ?? entry.start ?? fromDayKey(entry.day);
      let end = atMinutes(base, read.minutes);
      if (entry.start === null) return done({ ...entry, start: end - length, end });
      if (end < entry.start) {
        if (read.date) return { error: t('a time after the start') };
        end = atMinutes(addDays(startOfDay(entry.start), 1), read.minutes);
      }
      return done({ ...entry, end });
    }
    case 'duration': {
      if (!text) {
        // Required: clearing leaves it to be filled in. A timed entry's duration is its time range.
        if (!clear || entry.start !== null) return { entry };
        return done({ ...entry, duration: 0 });
      }
      const ms = parseDuration(text);
      if (ms === null) return { error: t('a duration') };
      if (entry.start === null) return done({ ...entry, duration: ms });
      return done({ ...entry, end: entry.start + ms });
    }
    case 'project':
      return { entry: { ...entry, projectId: text ? resolveProject(text) : null } };
    case 'description':
      return { entry: { ...entry, description: raw.replace(/\s+$/, '') } };
    case 'locked': {
      // Never cleared by ⌫ or blank paste cells — unlocking has to be deliberate.
      if (!text) return { entry };
      const value = parseBool(text);
      if (value === null) return { error: t('yes/no') };
      if (value && isRunning(entry)) return { entry }; // a running timer can't be locked
      return { entry: { ...entry, locked: value } };
    }
    case 'billable': {
      if (!text && clear) return { entry: { ...entry, billable: false } };
      const value = parseBool(text);
      if (value === null) return { error: t('yes/no') };
      return { entry: { ...entry, billable: value } };
    }
  }
}

export interface PasteTarget {
  /** Top-left cell. `row` may equal `rows.length` (the "new entry" row) to append. */
  row: number;
  col: number;
  /** Size of the current selection, used to fill when a single value is pasted. */
  rowCount: number;
  colCount: number;
}

/**
 * Turns a pasted grid into row writes.
 *  - A recognised header row maps columns by name (any order, unknown columns ignored).
 *  - Otherwise columns map by position over `columns` (the visible ones), starting at the target column.
 *  - A single value pasted over a larger selection fills every selected cell.
 *  - Rows past the end of the table become new entries.
 */
export function pasteToWrites(
  input: Grid,
  target: PasteTarget,
  rowsLength: number,
  columns: Column[] = COLUMNS,
): RowWrite[] {
  const grid = normalizeGrid(input);
  if (grid.length === 0) return [];
  const header = detectHeader(grid[0], grid.length);
  const data = header ? grid.slice(1) : grid;
  const keys = header ?? grid[0].map((_, j) => columns[target.col + j]?.key ?? null);

  if (
    !header &&
    grid.length === 1 &&
    grid[0].length === 1 &&
    target.rowCount * target.colCount > 1
  ) {
    const value = grid[0][0];
    const fillKeys = columns.slice(target.col, target.col + target.colCount).map((c) => c.key);
    const lastRow = Math.min(target.row + target.rowCount, rowsLength);
    const writes: RowWrite[] = [];
    for (let r = target.row; r < lastRow; r++)
      writes.push({ row: r, cells: Object.fromEntries(fillKeys.map((k) => [k, value])) });
    return writes;
  }

  return data.map((cells, i) => {
    const write: RowWrite = { row: target.row + i, cells: {} };
    cells.forEach((value, j) => {
      const key = keys[j];
      if (key) write.cells[key] = value;
    });
    return write;
  });
}

export interface SortState {
  key: ColumnKey;
  dir: 'asc' | 'desc';
}

export const DEFAULT_SORT: SortState = { key: 'date', dir: 'asc' };

/**
 * Orders rows by a column. Empty values (no time, no project, missing duration…) go last in either
 * direction; ties fall back to chronological order.
 */
export function compareRows(
  sort: SortState,
  projects: Map<string, Project>,
  now: number,
): (a: Entry, b: Entry) => number {
  const value = (e: Entry): string | number | null => {
    switch (sort.key) {
      case 'date':
        return sortTime(e);
      case 'start':
        return e.start;
      case 'end':
        return e.end ?? (isRunning(e) ? now : null);
      case 'duration':
        return isMissingDuration(e) ? null : entryDuration(e, now);
      case 'project':
        return e.projectId ? (projects.get(e.projectId)?.name.toLowerCase() ?? null) : null;
      case 'description':
        return e.description.trim().toLowerCase() || null;
      case 'billable':
        return e.billable ? 1 : 0;
      case 'locked':
        return e.locked ? 1 : 0;
    }
  };
  const sign = sort.dir === 'asc' ? 1 : -1;
  return (a, b) => {
    const [x, y] = [value(a), value(b)];
    if (x === null || y === null) return x === y ? byTime(a, b) : x === null ? 1 : -1;
    const order =
      typeof x === 'string' && typeof y === 'string'
        ? x.localeCompare(y)
        : (x as number) - (y as number);
    return order * sign || byTime(a, b);
  };
}

/** The columns shown when `hidden` are hidden; never none (the first stays). */
export function visibleColumns(hidden: readonly ColumnKey[]): Column[] {
  const shown = COLUMNS.filter((c) => !hidden.includes(c.key));
  return shown.length ? shown : COLUMNS.slice(0, 1);
}

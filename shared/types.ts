/**
 * Domain + wire types shared by the server and the client.
 * All timestamps are epoch milliseconds (UTC). Presentation converts to local time.
 * Calendar days (not instants) are `YYYY-MM-DD` strings.
 */

export interface Project {
  id: string;
  name: string;
  /** CSS hex color, e.g. `#5e6ad2`. */
  color: string;
  /** Hourly rate for billable time, in `currency` (e.g. 1250.5); null = no rate. */
  rate: number | null;
  /** ISO 4217 code, e.g. `NOK`. */
  currency: string;
  archived: boolean;
  createdAt: number;
}

/**
 * A block of tracked time. Every entry has a day and a duration; a time of day is optional.
 *  - untimed ("8h on Tuesday"):   start = null, end = null, duration > 0 (0 = not filled in yet)
 *  - timed ("09:00–17:00"):       start and end set, duration = end − start
 *  - running timer:               start set, end = null (duration counts up from start)
 */
export interface Entry {
  id: string;
  description: string;
  /** Private note: only for you, never copied or exported with the entry. */
  note: string;
  projectId: string | null;
  /** Local calendar day, `YYYY-MM-DD`. For timed entries: the day the entry starts. */
  day: string;
  /** Epoch ms, or null for an entry without a time of day. */
  start: number | null;
  /** Epoch ms; null for untimed entries and while the timer runs. */
  end: number | null;
  /** Milliseconds. Required. */
  duration: number;
  billable: boolean;
  /** Locked entries can't be changed or deleted until they're unlocked. */
  locked: boolean;
  createdAt: number;
  updatedAt: number;
}

/** A time of day, in minutes after midnight: `{ start: 540, end: 660 }` is 09:00–11:00. */
export interface NoteTime {
  start: number;
  end: number;
}

/** A private note attached to one or more calendar days — the whole day, or a time on each of them. */
export interface Note {
  id: string;
  text: string;
  /** Sorted, unique `YYYY-MM-DD` days. At least one. */
  days: string[];
  /** A time of day on each of its days; null for the whole day. */
  time: NoteTime | null;
  createdAt: number;
  updatedAt: number;
}

/**
 * A change set applied atomically by the server.
 * Order of application: upsert projects → delete entries → upsert entries (in array order) →
 * delete projects → delete notes → upsert notes.
 * That order makes every change's inverse applicable too (see src/store/data.ts).
 */
export interface Change {
  upsertProjects?: Project[];
  deleteEntries?: string[];
  upsertEntries?: Entry[];
  deleteProjects?: string[];
  deleteNotes?: string[];
  upsertNotes?: Note[];
  /**
   * Locked entries this change edits on purpose (the track dialog's "Edit locked entry?"). Without
   * this, the server refuses to change an entry that is locked and stays locked.
   */
  editLocked?: string[];
}

export interface Snapshot {
  projects: Project[];
  entries: Entry[];
  notes: Note[];
}

/** One row a change touched: how it looked before and after (null = didn't exist). */
export type HistoryRecord =
  | { kind: 'project'; id: string; before: Project | null; after: Project | null }
  | { kind: 'entry'; id: string; before: Entry | null; after: Entry | null }
  | { kind: 'note'; id: string; before: Note | null; after: Note | null };

/** A change as recorded in the change log, oldest first by `seq`. */
export interface HistoryEvent {
  seq: number;
  /** When the server applied it (epoch ms). */
  at: number;
  /** What the user did, e.g. "Paste 5 rows"; '' when the client didn't say. */
  label: string;
  /**
   * Rebuilt from creation times for data that existed before the change log was kept: rows appear as
   * they were when the log started, at the moment they were created.
   */
  reconstructed: boolean;
  records: HistoryRecord[];
}

/** The change log and the data it leads up to, read together. */
export interface History {
  events: HistoryEvent[];
  snapshot: Snapshot;
}

/**
 * A subscribed calendar: an iCal feed (e.g. Google's "secret address in iCal format"), read-only.
 * Its address works like a password, so it stays on the server; the browser only sees `host`.
 */
export interface Calendar {
  id: string;
  name: string;
  color: string;
  /** Hidden calendars stay subscribed but aren't shown. */
  hidden: boolean;
  /** `url`: subscribed to an iCal address. `file`: imported from an .ics file (dropped or chosen). */
  source: 'url' | 'file';
  /** Where the feed comes from, e.g. `calendar.google.com` ('' for files). */
  host: string;
  /** Imported calendars: the name of the file last imported. */
  fileName: string | null;
  createdAt: number;
  /** Last successful fetch or import (epoch ms), or null. */
  fetchedAt: number | null;
  /** Why the last fetch failed, or null when it worked. */
  error: string | null;
}

/** One occurrence of a calendar event (repeating events are expanded), as returned for a range. */
export interface CalendarEvent {
  /** Unique per occurrence. */
  id: string;
  calendarId: string;
  /** '' when the feed only says busy. */
  title: string;
  location: string;
  allDay: boolean;
  /** Timed events: epoch ms. Null for all-day events. */
  start: number | null;
  end: number | null;
  /** All-day events: first and last day, both included (`YYYY-MM-DD`). Null for timed events. */
  firstDay: string | null;
  lastDay: string | null;
  /** Shown as free (e.g. reminders, birthdays): doesn't need tracking. */
  free: boolean;
}

export interface ApiError {
  error: string;
}

/** A passkey of an account (WebAuthn credential), as the account page lists it. */
export interface Passkey {
  /** The credential's id (base64url). */
  id: string;
  /** Where it was made, e.g. "Chrome on macOS". */
  name: string;
  createdAt: number;
  /** Last sign-in with it (epoch ms), or null. */
  usedAt: number | null;
}

/** The signed-in account. Its hours are in a time database of its own. */
export interface Account {
  id: string;
  email: string;
  passkeys: Passkey[];
  createdAt: number;
}

/** `GET /api/auth/me`: who is signed in on this browser, and whether new accounts can be made. */
export interface Me {
  account: Account | null;
  /** Anyone can create an account (`TIME_SIGNUP=closed` turns it off). */
  signup: boolean;
  /**
   * On a computer with hours from before accounts (data/time.sqlite) and no account yet: the first
   * account made gets them.
   */
  existingData: boolean;
  /** Where sign-in codes go: by email, or printed in the terminal (a computer without email). */
  delivery: 'email' | 'terminal';
}

/** `GET /api/export` / `POST /api/import`: everything in an account, to move it elsewhere. */
export interface AccountExport {
  format: 'time-export';
  version: 1;
  exportedAt: number;
  projects: Project[];
  entries: Entry[];
  notes: Note[];
  history: HistoryEvent[];
  /** With their feed addresses (secrets) and the last copy of each feed. */
  calendars: (Calendar & { url: string; feed: string | null; feedName: string | null })[];
}

export const PROJECT_COLORS = [
  '#5e6ad2',
  '#26b5ce',
  '#4cb782',
  '#f2c94c',
  '#f2994a',
  '#eb5757',
  '#bb87fc',
  '#e46fb3',
  '#3e9fe0',
  '#95a2b3',
] as const;

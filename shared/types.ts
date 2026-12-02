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

/** A private note attached to one or more calendar days. */
export interface Note {
  id: string;
  text: string;
  /** Sorted, unique `YYYY-MM-DD` days. At least one. */
  days: string[];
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
}

export interface Snapshot {
  projects: Project[];
  entries: Entry[];
  notes: Note[];
}

export interface ApiError {
  error: string;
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

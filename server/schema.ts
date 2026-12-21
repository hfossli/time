/** Request validation (zod). Shapes mirror shared/types.ts; the server fills timestamps. */

import { z } from 'zod';

export const id = z.string().regex(/^[\w-]{1,64}$/, 'invalid id');
export const timestamp = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
export const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'day must be YYYY-MM-DD');

export const projectInput = z.object({
  id,
  name: z.string().trim().min(1, 'project name is required').max(200),
  color: z
    .string()
    .regex(/^#[0-9a-f]{6}$/i, 'color must be #rrggbb')
    .transform((c) => c.toLowerCase()),
  rate: z.number().finite().nonnegative().max(10_000_000).nullable().default(null),
  currency: z
    .string()
    .regex(/^[a-z]{3}$/i, 'currency must be a 3-letter code like NOK')
    .transform((c) => c.toUpperCase())
    .default('NOK'),
  archived: z.boolean().default(false),
  createdAt: timestamp.optional(),
});

export const entryInput = z
  .object({
    id,
    description: z.string().max(10_000).default(''),
    note: z.string().max(20_000).default(''),
    projectId: id.nullable().default(null),
    day,
    start: timestamp.nullable(),
    end: timestamp.nullable(),
    duration: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).default(0),
    billable: z.boolean().default(false),
    locked: z.boolean().default(false),
    createdAt: timestamp.optional(),
  })
  .refine((e) => e.start !== null || e.end === null, {
    message: 'an end needs a start',
    path: ['end'],
  })
  .refine((e) => e.end === null || e.start === null || e.end >= e.start, {
    message: 'end must not be before start',
    path: ['end'],
  })
  // A timed entry's duration is its time range; a running timer has none yet.
  .transform((e) =>
    e.start === null ? e : { ...e, duration: e.end === null ? 0 : e.end - e.start },
  );

export const noteInput = z.object({
  id,
  text: z.string().trim().min(1, 'note text is required').max(20_000),
  days: z
    .array(day)
    .min(1, 'a note needs at least one day')
    .max(366)
    .transform((days) => [...new Set(days)].sort()),
  /** A time of day on each of its days (minutes after midnight); null for the whole day. */
  time: z
    .object({
      start: z.number().int().min(0).max(1439),
      end: z.number().int().min(1).max(1440),
    })
    .refine((t) => t.end > t.start, { message: 'a note’s time must end after it starts' })
    .nullable()
    .default(null),
  createdAt: timestamp.optional(),
});

export const color = z
  .string()
  .regex(/^#[0-9a-f]{6}$/i, 'color must be #rrggbb')
  .transform((c) => c.toLowerCase());

/** Subscribing to a calendar: its iCal address (checked and fetched by the server). */
export const calendarInput = z.object({
  url: z.string().max(4000),
  name: z.string().trim().max(200).optional(),
  color: color.optional(),
});

/** Importing an .ics file: its text and name; `calendarId` replaces that imported calendar. */
export const calendarImport = z.object({
  ics: z
    .string()
    .min(1, 'the file is empty')
    .max(30 * 1024 * 1024, 'the file is too large'),
  fileName: z.string().trim().min(1).max(255),
  calendarId: z.string().max(64).optional(),
  /** For a new calendar; otherwise the calendar's own name in the file. */
  name: z.string().trim().max(200).optional(),
  color: color.optional(),
});

export const calendarPatch = z.object({
  /** A new address; blank keeps the current one. */
  url: z.string().max(4000).optional(),
  name: z.string().trim().min(1, 'calendar name is required').max(200).optional(),
  color: color.optional(),
  hidden: z.boolean().optional(),
});

/** Days `[from, to)` as `YYYY-MM-DD`, in the browser's time zone `tz` (IANA name; else the server's). */
export const dayRangeQuery = z.object({ from: day, to: day, tz: z.string().max(64).optional() });

export const changeInput = z.object({
  /** What the user did ("Paste 5 rows"), kept in the change log. */
  label: z.string().trim().max(200).default(''),
  upsertProjects: z.array(projectInput).default([]),
  deleteEntries: z.array(id).default([]),
  upsertEntries: z.array(entryInput).default([]),
  deleteProjects: z.array(id).default([]),
  deleteNotes: z.array(id).default([]),
  upsertNotes: z.array(noteInput).default([]),
  editLocked: z.array(id).default([]),
});

export type ChangeInput = z.output<typeof changeInput>;

export const rangeQuery = z.object({
  from: z.coerce.number().default(0),
  to: z.coerce.number().default(Number.MAX_SAFE_INTEGER),
});

// ——— Accounts (server/auth.ts) ——————————————————————————————————————————

const email = z
  .string()
  .trim()
  .toLowerCase()
  .max(254, 'That email address is too long')
  .regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'That doesn’t look like an email address');
const newPassword = z
  .string()
  .min(8, 'Use at least 8 characters for the password')
  .max(200, 'That password is too long');

export const signupInput = z.object({ email, password: newPassword });
export const loginInput = z.object({
  email,
  password: z.string().min(1, 'Type your password').max(200, 'That password is too long'),
});
/** A new password; `current` is required when the account has one. */
export const passwordInput = z.object({
  current: z.string().max(200).optional(),
  password: newPassword,
});
export const emailInput = z.object({ email });
/** What the browser's passkey prompt returned (checked by @simplewebauthn/server). */
export const passkeyResponse = z.object({
  response: z.looseObject({ id: z.string().min(1).max(2048), type: z.string().max(50) }),
});
/** Deleting the account: its email, typed again. */
export const deleteAccountInput = z.object({ email });
export const passkeyPatch = z.object({
  name: z.string().trim().min(1, 'Give the passkey a name').max(100),
});

/** First validation problem as one readable line, e.g. `upsertEntries.0.end: end must not be before start`. */
export function describeError(error: z.ZodError): string {
  const issue = error.issues[0];
  const path = issue.path.join('.');
  return path ? `${path}: ${issue.message}` : issue.message;
}

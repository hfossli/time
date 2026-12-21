/**
 * The HTTP API as Hono apps: `authRoutes` (server/auth.ts, signing in) and `dataRoutes` (one account's
 * hours, on `c.var.db`). On a computer `createApp` serves both from one process (server/local.ts, via
 * Vite in development and @hono/node-server in production); on Cloudflare the Worker serves the first
 * and hands the rest to the account's Durable Object (worker/). `AppType` gives the client typed calls.
 */

import { zValidator } from '@hono/zod-validator';
import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import type { AccountStore } from './accounts.ts';
import { type AuthEnv, type AuthOptions, authRoutes, requireUser } from './auth.ts';
import {
  addCalendar,
  calendarEvents,
  deleteCalendar,
  importCalendar,
  listCalendars,
  refreshCalendars,
  updateCalendar,
} from './calendars.ts';
import { handleError, invalid, requireJson, sameOrigin } from './http.ts';
import { applyChange, history, listEntries, listProjects, resetAll, snapshot } from './repo.ts';
import {
  calendarImport,
  calendarInput,
  calendarPatch,
  changeInput,
  dayRangeQuery,
  rangeQuery,
} from './schema.ts';
import type { Db } from './sql.ts';
import { exportAccount, importAccount } from './transfer.ts';

export interface DataOptions {
  /** Enables POST /api/reset (e2e tests only). */
  allowReset?: boolean;
}

export type DataEnv = { Variables: { db: Db } };

/** One account's hours: the routes under /api once the request knows whose database it is. */
export function dataRoutes(options: DataOptions = {}) {
  return (
    new Hono<DataEnv>()
      .get('/snapshot', (c) => c.json(snapshot(c.var.db)))
      .get('/history', (c) => c.json(history(c.var.db)))
      .get('/projects', (c) => c.json(listProjects(c.var.db)))
      .get('/entries', zValidator('query', rangeQuery, invalid), (c) =>
        c.json(listEntries(c.var.db, c.req.valid('query'))),
      )
      .post('/change', requireJson, zValidator('json', changeInput, invalid), (c) =>
        c.json(applyChange(c.var.db, c.req.valid('json'))),
      )
      // Subscribed calendars (iCal feeds). Not part of `Change`: settings, not tracked data.
      .get('/calendars', (c) => c.json(listCalendars(c.var.db)))
      .post('/calendars', requireJson, zValidator('json', calendarInput, invalid), async (c) =>
        c.json(await addCalendar(c.var.db, c.req.valid('json'))),
      )
      .post('/calendars/import', requireJson, zValidator('json', calendarImport, invalid), (c) =>
        c.json(importCalendar(c.var.db, c.req.valid('json'))),
      )
      .post('/calendars/refresh', async (c) => {
        await refreshCalendars(c.var.db, { force: true });
        return c.json(listCalendars(c.var.db));
      })
      .patch('/calendars/:id', requireJson, zValidator('json', calendarPatch, invalid), async (c) =>
        c.json(await updateCalendar(c.var.db, c.req.param('id'), c.req.valid('json'))),
      )
      .delete('/calendars/:id', (c) => {
        deleteCalendar(c.var.db, c.req.param('id'));
        return c.json({ ok: true });
      })
      .get('/calendar-events', zValidator('query', dayRangeQuery, invalid), async (c) => {
        const { from, to, tz } = c.req.valid('query');
        return c.json(await calendarEvents(c.var.db, from, to, { tz }));
      })
      // Moving an account: everything in it as one file, and that file into an empty account.
      .get('/export', (c) => {
        c.header('cache-control', 'no-store');
        return c.json(exportAccount(c.var.db));
      })
      .post('/import', requireJson, async (c) =>
        c.json(importAccount(c.var.db, await c.req.json())),
      )
      .post('/reset', (c) => {
        if (!options.allowReset) throw new HTTPException(404, { message: 'Not found' });
        resetAll(c.var.db);
        return c.json({ ok: true });
      })
  );
}

export interface AppDeps extends DataOptions {
  accounts: AccountStore;
  auth: AuthOptions;
  /** The time database of an account. */
  dbOf: (userId: string) => Db;
}

/** The whole API in one process: signing in, then the signed-in account's own database. */
export function createApp(deps: AppDeps) {
  const api = new Hono<AuthEnv & DataEnv>()
    .basePath('/api')
    .use(sameOrigin(deps.auth.origin))
    .get('/health', (c) => c.json({ ok: true }))
    .route('/auth', authRoutes(deps.accounts, deps.auth))
    .use(requireUser(deps.accounts, deps.auth))
    .use(async (c, next) => {
      c.set('db', deps.dbOf(c.var.user.id));
      await next();
    })
    .route('/', dataRoutes(deps));
  api.notFound((c) => c.json({ error: 'Not found' }, 404));
  api.onError(handleError);
  return api;
}

export type AppType = ReturnType<typeof createApp>;

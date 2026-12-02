/**
 * The HTTP API as a Hono app. Served by Vite in development (server/vite-plugin.ts) and by
 * @hono/node-server in production (server/main.ts). `AppType` gives the client typed calls (hono/client).
 */

import { zValidator } from '@hono/zod-validator';
import { Hono, type MiddlewareHandler } from 'hono';
import { HTTPException } from 'hono/http-exception';
import type { Db } from './db.ts';
import {
  applyChange,
  history,
  listEntries,
  listProjects,
  resetAll,
  snapshot,
  ValidationError,
} from './repo.ts';
import { changeInput, describeError, rangeQuery } from './schema.ts';

export interface AppOptions {
  /** Enables POST /api/reset (e2e tests only). */
  allowReset?: boolean;
}

/** Turns zod failures into `422 { error }` with a readable message. */
const invalid = (result: { success: boolean; error?: unknown }) => {
  if (!result.success)
    throw new ValidationError(describeError(result.error as Parameters<typeof describeError>[0]));
};

/** Hono's json validator reads a non-JSON body as `{}`; refuse it instead of applying an empty change. */
const requireJson: MiddlewareHandler = async (c, next) => {
  if (!c.req.header('content-type')?.includes('application/json'))
    return c.json({ error: 'Content-Type must be application/json' }, 415);
  await next();
};

export function createApp(db: Db, options: AppOptions = {}) {
  const api = new Hono()
    .basePath('/api')
    .get('/health', (c) => c.json({ ok: true }))
    .get('/snapshot', (c) => c.json(snapshot(db)))
    .get('/history', (c) => c.json(history(db)))
    .get('/projects', (c) => c.json(listProjects(db)))
    .get('/entries', zValidator('query', rangeQuery, invalid), (c) =>
      c.json(listEntries(db, c.req.valid('query'))),
    )
    .post('/change', requireJson, zValidator('json', changeInput, invalid), (c) =>
      c.json(applyChange(db, c.req.valid('json'))),
    )
    .post('/reset', (c) => {
      if (!options.allowReset) throw new HTTPException(404, { message: 'Not found' });
      resetAll(db);
      return c.json({ ok: true });
    });

  api.notFound((c) => c.json({ error: 'Not found' }, 404));
  api.onError((error, c) => {
    if (error instanceof ValidationError) return c.json({ error: error.message }, 422);
    if (error instanceof HTTPException) return c.json({ error: error.message }, error.status);
    console.error(error);
    return c.json({ error: 'Internal error' }, 500);
  });
  return api;
}

export type AppType = ReturnType<typeof createApp>;

/** Pieces every part of the API uses: validation errors, JSON bodies, same-origin writes, errors. */

import type { Context, MiddlewareHandler } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { ValidationError } from './errors.ts';
import { describeError } from './schema.ts';

/** Turns zod failures into `422 { error }` with a readable message. */
export const invalid = (result: { success: boolean; error?: unknown }) => {
  if (!result.success)
    throw new ValidationError(describeError(result.error as Parameters<typeof describeError>[0]));
};

/** Hono's json validator reads a non-JSON body as `{}`; refuse it instead of applying an empty change. */
export const requireJson: MiddlewareHandler = async (c, next) => {
  if (!c.req.header('content-type')?.includes('application/json'))
    return c.json({ error: 'Content-Type must be application/json' }, 415);
  await next();
};

/** The site's address: `origin` when configured (behind a proxy), else the request's. */
export const siteOf = (c: Context, origin?: string) => {
  const url = new URL(origin ?? c.req.url);
  return { origin: url.origin, rpID: url.hostname, secure: url.protocol === 'https:' };
};

/**
 * Changes only from pages of this site: the session cookie is SameSite=Lax, and on top of that a
 * write whose `Origin` is another site is refused.
 */
export const sameOrigin =
  (origin?: string): MiddlewareHandler =>
  async (c, next) => {
    if (c.req.method !== 'GET' && c.req.method !== 'HEAD') {
      const from = c.req.header('origin');
      if (
        (from && from !== siteOf(c, origin).origin) ||
        c.req.header('sec-fetch-site') === 'cross-site'
      )
        return c.json({ error: 'Requests from other sites aren’t allowed' }, 403);
    }
    await next();
  };

/** `{ error }` with a status: 422 for validation, the exception's own status, else 500. */
export const handleError = (error: Error, c: Context) => {
  if (error instanceof ValidationError) return c.json({ error: error.message }, 422);
  if (error instanceof HTTPException) return c.json({ error: error.message }, error.status);
  console.error(error);
  return c.json({ error: 'Internal error' }, 500);
};

/**
 * The HTTP API as a Hono app. Served by Vite in development (server/vite-plugin.ts) and by
 * @hono/node-server in production (server/main.ts). `AppType` gives the client typed calls (hono/client).
 */

import { zValidator } from '@hono/zod-validator';
import { Hono, type Context, type MiddlewareHandler } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { HTTPException } from 'hono/http-exception';
import type { Me } from '../shared/types.ts';
import {
  type AccountRow,
  AuthError,
  authenticate,
  changeEmail,
  changePassword,
  confirmPassword,
  countSessions,
  createAccount,
  createSession,
  endOtherSessions,
  endSession,
  normalizeEmail,
  SESSION_DAYS,
  sessionAccount,
  Throttle,
  toAccount,
} from './accounts.ts';
import {
  addCalendar,
  calendarEvents,
  deleteCalendar,
  importCalendar,
  listCalendars,
  refreshCalendars,
  updateCalendar,
} from './calendars.ts';
import type { Db } from './db.ts';
import type { Store } from './databases.ts';
import {
  applyChange,
  history,
  listEntries,
  listProjects,
  snapshot,
  ValidationError,
} from './repo.ts';
import {
  calendarImport,
  calendarInput,
  calendarPatch,
  changeInput,
  dayRangeQuery,
  describeError,
  emailChange,
  passwordChange,
  passwordConfirm,
  rangeQuery,
  signInInput,
  signUpInput,
} from './schema.ts';

export interface AppOptions {
  /** Enables POST /api/reset (e2e tests only): deletes every Account and its data. */
  allowReset?: boolean;
}

/** What the routes behind sign-in get: who is signed in, their Session token and their database. */
type Env = { Variables: { account: AccountRow; token: string; db: Db } };

export const SESSION_COOKIE = 'time_session';

/** Turns zod failures into `422 { error }` with a readable message. */
const invalid = (result: { success: boolean; error?: unknown }) => {
  if (!result.success)
    throw new ValidationError(describeError(result.error as Parameters<typeof describeError>[0]));
};

/** Like `invalid`, for the forms people fill in: just the message, starting with a capital. */
const invalidForm = (result: { success: boolean; error?: unknown }) => {
  if (!result.success) {
    const message = (result.error as { issues: { message: string }[] }).issues[0]!.message;
    throw new ValidationError(message.charAt(0).toUpperCase() + message.slice(1));
  }
};

/** Hono's json validator reads a non-JSON body as `{}`; refuse it instead of applying an empty change. */
const requireJson: MiddlewareHandler = async (c, next) => {
  if (!c.req.header('content-type')?.includes('application/json'))
    return c.json({ error: 'Content-Type must be application/json' }, 415);
  await next();
};

/**
 * The Session cookie: httpOnly (scripts can't read it), SameSite=Lax (other sites can't send it with
 * their POSTs), Secure over https.
 */
function startSession(c: Context, token: string) {
  setCookie(c, SESSION_COOKIE, token, {
    path: '/',
    httpOnly: true,
    sameSite: 'Lax',
    secure:
      new URL(c.req.url).protocol === 'https:' || c.req.header('x-forwarded-proto') === 'https',
    maxAge: SESSION_DAYS * 24 * 60 * 60,
  });
}

export function createApp(store: Store, options: AppOptions = {}) {
  const { accounts } = store;
  const throttle = new Throttle();

  /** Everything after this needs a signed-in Account; it gets the Account's own database. */
  const signedIn: MiddlewareHandler<Env> = async (c, next) => {
    const token = getCookie(c, SESSION_COOKIE);
    const account = token ? await sessionAccount(accounts, token) : null;
    if (!token || !account) {
      if (token) deleteCookie(c, SESSION_COOKIE, { path: '/' });
      return c.json({ error: 'Signed out. Sign in again to continue.' }, 401);
    }
    c.set('account', account);
    c.set('token', token);
    c.set('db', store.database(account));
    await next();
  };

  const api = new Hono<Env>()
    .basePath('/api')
    .get('/health', (c) => c.json({ ok: true }))
    // ——— Signing in and out (open to everyone) ———
    .get('/auth/me', async (c) => {
      const token = getCookie(c, SESSION_COOKIE);
      const account = token ? await sessionAccount(accounts, token) : null;
      const me: Me = { account: account ? toAccount(account) : null, signup: store.signupOpen() };
      return c.json(me);
    })
    .post('/auth/signup', requireJson, zValidator('json', signUpInput, invalidForm), async (c) => {
      if (!store.signupOpen())
        throw new AuthError(403, 'Sign-up is closed. Ask whoever runs this Time for an account.');
      const { email, password } = c.req.valid('json');
      const id = crypto.randomUUID();
      const account = await createAccount(accounts, {
        id,
        email,
        password,
        dbFile: store.newDbFile(id),
      });
      startSession(c, await createSession(accounts, account.id));
      return c.json(toAccount(account));
    })
    .post('/auth/signin', requireJson, zValidator('json', signInInput, invalidForm), async (c) => {
      const { email, password } = c.req.valid('json');
      const key = normalizeEmail(email);
      throttle.check(key);
      const account = await authenticate(accounts, email, password);
      if (!account) {
        throttle.fail(key);
        throw new AuthError(401, 'Wrong email or password');
      }
      throttle.succeed(key);
      startSession(c, await createSession(accounts, account.id));
      return c.json(toAccount(account));
    })
    .post('/auth/signout', async (c) => {
      const token = getCookie(c, SESSION_COOKIE);
      if (token) await endSession(accounts, token);
      deleteCookie(c, SESSION_COOKIE, { path: '/' });
      return c.json({ ok: true });
    })
    .post('/reset', (c) => {
      if (!options.allowReset) throw new HTTPException(404, { message: 'Not found' });
      store.reset();
      deleteCookie(c, SESSION_COOKIE, { path: '/' });
      return c.json({ ok: true });
    })
    // ——— Everything below needs a signed-in Account ———
    .use(signedIn)
    // Managing your Account. Changing what signs you in asks for the current password.
    .get('/account', (c) =>
      c.json({
        ...toAccount(c.var.account),
        sessions: countSessions(accounts, c.var.account.id),
      }),
    )
    .post(
      '/account/email',
      requireJson,
      zValidator('json', emailChange, invalidForm),
      async (c) => {
        const { email, password } = c.req.valid('json');
        await confirmPassword(accounts, c.var.account.id, password);
        changeEmail(accounts, c.var.account.id, email);
        return c.json(toAccount({ ...c.var.account, email }));
      },
    )
    .post(
      '/account/password',
      requireJson,
      zValidator('json', passwordChange, invalidForm),
      async (c) => {
        const { password, newPassword } = c.req.valid('json');
        await confirmPassword(accounts, c.var.account.id, password);
        await changePassword(accounts, c.var.account.id, newPassword);
        // Whoever knew the old password is signed out everywhere else.
        const ended = await endOtherSessions(accounts, c.var.account.id, c.var.token);
        return c.json({ ok: true, ended });
      },
    )
    .post('/account/signout-others', async (c) => {
      const ended = await endOtherSessions(accounts, c.var.account.id, c.var.token);
      return c.json({ ok: true, ended });
    })
    .post(
      '/account/delete',
      requireJson,
      zValidator('json', passwordConfirm, invalidForm),
      async (c) => {
        await confirmPassword(accounts, c.var.account.id, c.req.valid('json').password);
        store.removeData(c.var.account);
        deleteCookie(c, SESSION_COOKIE, { path: '/' });
        return c.json({ ok: true });
      },
    )
    // The Account's data.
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
      const { from, to } = c.req.valid('query');
      return c.json(await calendarEvents(c.var.db, from, to));
    });

  api.notFound((c) => c.json({ error: 'Not found' }, 404));
  api.onError((error, c) => {
    if (error instanceof ValidationError) return c.json({ error: error.message }, 422);
    if (error instanceof AuthError) return c.json({ error: error.message }, error.status);
    if (error instanceof HTTPException) return c.json({ error: error.message }, error.status);
    console.error(error);
    return c.json({ error: 'Internal error' }, 500);
  });
  return api;
}

export type AppType = ReturnType<typeof createApp>;

/**
 * Time on Cloudflare (time.freiste.com): a Worker with the built client as static assets
 * (wrangler.jsonc) and two kinds of Durable Objects, each with its own SQLite database:
 *
 * - `AccountsObject`, one for everyone: accounts, passkeys, sessions and sign-in codes
 *   (server/accounts.ts).
 * - `TimeObject`, one per account (named by the account's id): its hours, served by the same
 *   `dataRoutes` as on a computer (server/app.ts).
 *
 * A request to /api/* signs in here (server/auth.ts, the accounts over RPC), then goes to the
 * account's own object. Everything else is the static client. Sign-in codes go out with Cloudflare
 * Email Service (the `EMAIL` binding).
 */

import { DurableObject, env as globalEnv } from 'cloudflare:workers';
import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { ACCOUNTS_MIGRATIONS, Accounts, type AccountStore } from '../server/accounts.ts';
import { type DataEnv, dataRoutes } from '../server/app.ts';
import { type AuthEnv, type AuthOptions, authRoutes, requireUser } from '../server/auth.ts';
import { ValidationError } from '../server/errors.ts';
import { handleError, sameOrigin } from '../server/http.ts';
import { type Mailer, outbox, printMail } from '../server/mail.ts';
import { TIME_MIGRATIONS } from '../server/migrations.ts';
import { migrate } from '../server/sql.ts';
import { DurableDb } from './durable-db.ts';

export interface Env {
  ACCOUNTS: DurableObjectNamespace<AccountsObject>;
  TIME: DurableObjectNamespace<TimeObject>;
  /** `closed`: no new accounts. */
  TIME_SIGNUP?: string;
  /** `1`: POST /api/reset clears an account (e2e tests against `wrangler dev` only). */
  TIME_ALLOW_RESET?: string;
  /** The site's address, when requests don't show it (they do on the custom domain). */
  TIME_ORIGIN?: string;
  /** Cloudflare Email Service, for the sign-in codes; without it they're only logged. */
  EMAIL?: SendEmail;
  /** The address sign-in codes come from (its domain onboarded to Email Service). */
  TIME_MAIL_FROM?: string;
  /** `1`: sign-in codes stay in memory for the e2e tests (`wrangler dev` only). */
  TIME_TEST_MAIL?: string;
}

/** The bindings, outside a request too. */
const bindings = globalEnv as unknown as Env;

type Result = { ok: true; value: unknown } | { ok: false; error: string; validation: boolean };

/** Accounts, passkeys and sessions of everyone. */
export class AccountsObject extends DurableObject<Env> {
  readonly accounts: Accounts;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    const db = new DurableDb(ctx.storage);
    migrate(db, ACCOUNTS_MIGRATIONS);
    this.accounts = new Accounts(db);
  }

  /** Calls a method of `Accounts`. Errors come back as values so a ValidationError stays one. */
  call(method: string, args: unknown[]): Result {
    const fn = (Accounts.prototype as unknown as Record<string, unknown>)[method];
    if (method === 'constructor' || typeof fn !== 'function')
      return { ok: false, error: `No such method: ${method}`, validation: false };
    try {
      return { ok: true, value: (fn as (...a: unknown[]) => unknown).apply(this.accounts, args) };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
        validation: error instanceof ValidationError,
      };
    }
  }
}

/** One account's hours. */
export class TimeObject extends DurableObject<Env> {
  readonly app;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    const db = new DurableDb(ctx.storage);
    migrate(db, TIME_MIGRATIONS);
    this.app = new Hono<DataEnv>()
      .basePath('/api')
      .use(async (c, next) => {
        c.set('db', db);
        await next();
      })
      .route('/', dataRoutes({ allowReset: env.TIME_ALLOW_RESET === '1' }));
    this.app.notFound((c) => c.json({ error: 'Not found' }, 404));
    this.app.onError(handleError);
  }

  override fetch(request: Request): Response | Promise<Response> {
    return this.app.fetch(request);
  }

  /** Deletes all of this account's hours (its account is being deleted). */
  async erase(): Promise<void> {
    await this.ctx.storage.deleteAll();
  }
}

/** The accounts object, as an `AccountStore`: every method a call over RPC. */
const accounts = new Proxy({} as AccountStore, {
  get:
    (_, method: string) =>
    async (...args: unknown[]) => {
      const stub = bindings.ACCOUNTS.get(bindings.ACCOUNTS.idFromName('accounts'), {
        locationHint: 'weur',
      });
      const result = (await stub.call(method, args)) as Result;
      if (result.ok) return result.value;
      throw result.validation ? new ValidationError(result.error) : new Error(result.error);
    },
});

/** Sends sign-in codes with Cloudflare Email Service. */
function emailService(email: SendEmail, from: string): Mailer {
  return {
    delivery: 'email',
    async send(mail) {
      try {
        await email.send({ ...mail, from: { email: from, name: 'Time' } });
      } catch (error) {
        console.error('Couldn’t send a sign-in email:', (error as { code?: string }).code, error);
        throw new HTTPException(503, {
          message: 'Couldn’t send the email just now — try again in a minute',
        });
      }
    },
  };
}

const authOptions: AuthOptions = {
  signup: bindings.TIME_SIGNUP !== 'closed',
  origin: bindings.TIME_ORIGIN || undefined,
  deleteData: (userId) => bindings.TIME.get(bindings.TIME.idFromName(userId)).erase(),
  mailer:
    bindings.TIME_TEST_MAIL === '1'
      ? outbox()
      : bindings.EMAIL && bindings.TIME_MAIL_FROM
        ? emailService(bindings.EMAIL, bindings.TIME_MAIL_FROM)
        : printMail,
};

const app = new Hono<{ Bindings: Env } & AuthEnv>()
  .basePath('/api')
  .use(sameOrigin(authOptions.origin))
  .get('/health', (c) => c.json({ ok: true }))
  .route('/auth', authRoutes(accounts, authOptions))
  .use(requireUser(accounts, authOptions))
  .all('*', async (c) => {
    const time = c.env.TIME.get(c.env.TIME.idFromName(c.var.user.id));
    const res = await time.fetch(c.req.raw);
    // Through c.newResponse, so a renewed session cookie set above goes along.
    return c.newResponse(res.body, res.status as 200, Object.fromEntries(res.headers));
  });
app.notFound((c) => c.json({ error: 'Not found' }, 404));
app.onError(handleError);

export default { fetch: app.fetch } satisfies ExportedHandler<Env>;

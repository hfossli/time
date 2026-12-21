/**
 * Signing in, without passwords: a code (and a link) sent by email, or a passkey (WebAuthn,
 * @simplewebauthn/server). Verifying an email that has no account yet creates one. Sessions are kept
 * in an HttpOnly cookie. Served by Node (server/local.ts) and by the Cloudflare Worker
 * (worker/index.ts) alike; the accounts themselves are an `AccountStore` (server/accounts.ts).
 *
 * The cookie, the code and the link hold random secrets; the accounts database only has their SHA-256,
 * so a copy of the database can't be used to sign in.
 */

import { zValidator } from '@hono/zod-validator';
import {
  type AuthenticationResponseJSON,
  type AuthenticatorTransport,
  generateAuthenticationOptions,
  generateRegistrationOptions,
  type RegistrationResponseJSON,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from '@simplewebauthn/server';
import { type Context, Hono, type MiddlewareHandler } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { HTTPException } from 'hono/http-exception';
import type { Account, Me } from '../shared/types.ts';
import {
  type AccountStore,
  type Challenge,
  type ChallengePurpose,
  CODE_MS,
  MAX_CODES,
  MAX_CODES_PER_IP,
  MAX_FAILURES,
  normalizeEmail,
  type User,
} from './accounts.ts';
import { describeAgent } from './agent.ts';
import { ValidationError } from './errors.ts';
import { requireJson, siteOf } from './http.ts';
import { type Mailer, signInMail } from './mail.ts';
import {
  codeInput,
  deleteAccountInput,
  emailInput,
  linkInput,
  passkeyPatch,
  passkeyResponse,
} from './schema.ts';
import { base64url, fromBase64url, randomCode, randomToken, sha256 } from './tokens.ts';

export const SESSION_COOKIE = 'time_session';
const CEREMONY_COOKIE = 'time_ceremony';
const RP_NAME = 'Time';

export interface AuthOptions {
  /** Anyone can create an account. */
  signup: boolean;
  /** Hours from before accounts, waiting for the first account (on a computer). */
  existingData?: () => boolean | Promise<boolean>;
  /** The site's address, when requests don't show it (behind a proxy). */
  origin?: string;
  /** Removes an account's hours when the account is deleted. */
  deleteData: (userId: string) => void | Promise<void>;
  /** Sends the sign-in codes. */
  mailer: Mailer;
}

/** The address of the sign-in link in an email: the token is after `#`, so it never reaches a server log. */
export const linkTo = (origin: string, token: string) => `${origin}/#signin=${token}`;

/** How a code is stored: hashed with its email, so it only works for that email. */
const hashCode = (email: string, code: string) => sha256(`${normalizeEmail(email)}:${code}`);

export type AuthEnv = { Variables: { user: User; session: string } };

/** Account forms show the problem alone, without the field's name. */
const formInvalid = (result: { success: boolean; error?: unknown }) => {
  if (!result.success) {
    const issues = (result.error as { issues?: { message: string }[] }).issues;
    throw new ValidationError(issues?.[0]?.message ?? 'Invalid request');
  }
};

const encoder = new TextEncoder();

function setSessionCookie(c: Context, token: string, expiresAt: number, options: AuthOptions) {
  setCookie(c, SESSION_COOKIE, token, {
    path: '/',
    httpOnly: true,
    sameSite: 'Lax',
    secure: siteOf(c, options.origin).secure,
    maxAge: Math.max(0, Math.floor((expiresAt - Date.now()) / 1000)),
  });
}

/** The session's user, or null (no cookie, or the session ended). Renews the cookie when it's extended. */
async function sessionOf(
  c: Context,
  store: AccountStore,
  options: AuthOptions,
): Promise<{ user: User; session: string } | null> {
  const token = getCookie(c, SESSION_COOKIE);
  if (!token) return null;
  const session = await sha256(token);
  const found = await store.session(session);
  if (!found) return null;
  if (found.renewed) setSessionCookie(c, token, found.expiresAt, options);
  return { user: found.user, session };
}

/** Lets the request through only with a session; `c.var.user` is who it is. */
export function requireUser(store: AccountStore, options: AuthOptions): MiddlewareHandler<AuthEnv> {
  return async (c, next) => {
    const found = await sessionOf(c, store, options);
    if (!found) throw new HTTPException(401, { message: 'Sign in first' });
    c.set('user', found.user);
    c.set('session', found.session);
    await next();
  };
}

export function authRoutes(store: AccountStore, options: AuthOptions) {
  const auth = requireUser(store, options);

  const startSession = async (c: Context, userId: string): Promise<Account> => {
    const token = randomToken();
    const expiresAt = await store.createSession(
      await sha256(token),
      userId,
      c.req.header('user-agent') ?? '',
    );
    setSessionCookie(c, token, expiresAt, options);
    return (await store.account(userId))!;
  };

  /** Signs in to the account of an email just verified — made now if there's none yet. */
  const signInByEmail = async (c: Context, email: string) => {
    let user = await store.userByEmail(email);
    const created = !user;
    if (!user) {
      if (!options.signup)
        throw new HTTPException(403, { message: 'New accounts can’t be made here' });
      user = await store.createUser({ email });
    }
    return { account: await startSession(c, user.id), created };
  };

  const saveCeremony = async (c: Context, challenge: Challenge) => {
    const id = randomToken();
    await store.saveChallenge(id, challenge);
    setCookie(c, CEREMONY_COOKIE, id, {
      path: '/api/auth',
      httpOnly: true,
      sameSite: 'Strict',
      secure: siteOf(c, options.origin).secure,
      maxAge: 5 * 60,
    });
  };

  const takeCeremony = async (c: Context, purpose: ChallengePurpose): Promise<Challenge> => {
    const id = getCookie(c, CEREMONY_COOKIE);
    deleteCookie(c, CEREMONY_COOKIE, { path: '/api/auth' });
    const challenge = id ? await store.takeChallenge(id, purpose) : null;
    if (!challenge) throw new ValidationError('That took too long — try again');
    return challenge;
  };

  const registrationOptions = (c: Context, user: { id: string; email: string }, exclude = []) =>
    generateRegistrationOptions({
      rpName: RP_NAME,
      rpID: siteOf(c, options.origin).rpID,
      userName: user.email,
      userID: encoder.encode(user.id),
      attestationType: 'none',
      excludeCredentials: exclude as { id: string; transports?: AuthenticatorTransport[] }[],
      authenticatorSelection: { residentKey: 'required', userVerification: 'preferred' },
    });

  /** Checks a new passkey from the browser; returns it ready to store. */
  const verifyNewPasskey = async (c: Context, challenge: Challenge, response: unknown) => {
    const { origin, rpID } = siteOf(c, options.origin);
    let result: Awaited<ReturnType<typeof verifyRegistrationResponse>>;
    try {
      result = await verifyRegistrationResponse({
        response: response as RegistrationResponseJSON,
        expectedChallenge: challenge.challenge,
        expectedOrigin: origin,
        expectedRPID: rpID,
        requireUserVerification: false,
      });
    } catch (error) {
      throw new ValidationError(`Couldn’t add the passkey: ${(error as Error).message}`);
    }
    if (!result.verified) throw new ValidationError('Couldn’t add the passkey');
    const { credential } = result.registrationInfo;
    return {
      id: credential.id,
      publicKey: base64url(credential.publicKey),
      counter: credential.counter,
      transports: credential.transports ?? [],
      name: describeAgent(c.req.header('user-agent')),
    };
  };

  return (
    new Hono<AuthEnv>()
      .get('/me', async (c) => {
        const found = await sessionOf(c, store, options);
        const account = found ? await store.account(found.user.id) : null;
        const me: Me = {
          account,
          signup: options.signup,
          existingData: account ? false : Boolean(await options.existingData?.()),
          delivery: options.mailer.delivery,
        };
        return c.json(me);
      })

      // ——— Codes by email ————————————————————————————————————————————————
      /** Sends a code and a link to the email: to sign in, or to make the account it doesn't have yet. */
      .post('/email', requireJson, zValidator('json', emailInput, formInvalid), async (c) => {
        const { email } = c.req.valid('json');
        const user = await store.userByEmail(email);
        if (!user && !options.signup)
          throw new HTTPException(403, {
            message: 'There’s no account with that email, and new accounts can’t be made here',
          });
        const ip = c.req.header('cf-connecting-ip') ?? '';
        const sent = await store.codesSent(email, ip);
        if (sent.email >= MAX_CODES || sent.ip >= MAX_CODES_PER_IP)
          throw new HTTPException(429, {
            message:
              'Several codes are on their way already — use the newest, or wait a few minutes',
          });
        const code = randomCode();
        const token = randomToken();
        await store.saveEmailCode({
          id: await sha256(token),
          email,
          code: await hashCode(email, code),
          ip,
        });
        await options.mailer.send(
          signInMail({
            to: email,
            code,
            link: linkTo(siteOf(c, options.origin).origin, token),
            newAccount: !user,
            minutes: CODE_MS / 60_000,
          }),
        );
        return c.json({ ok: true });
      })
      .post('/email/code', requireJson, zValidator('json', codeInput, formInvalid), async (c) => {
        const { email, code } = c.req.valid('json');
        if ((await store.recentFailures(email)) >= MAX_FAILURES)
          throw new HTTPException(429, {
            message: 'Too many wrong codes — wait a few minutes, then ask for a new one',
          });
        if (!(await store.takeEmailCode(email, await hashCode(email, code)))) {
          await store.recordFailure(email);
          throw new HTTPException(401, { message: 'That code isn’t right, or it has expired' });
        }
        await store.clearFailures(email);
        return c.json(await signInByEmail(c, email));
      })
      /** The link in the email (its token, which the page read from the address). */
      .post('/email/link', requireJson, zValidator('json', linkInput, formInvalid), async (c) => {
        const email = await store.takeEmailLink(await sha256(c.req.valid('json').token));
        if (!email)
          throw new HTTPException(401, {
            message: 'That sign-in link has expired or was used already — ask for a new code',
          });
        return c.json(await signInByEmail(c, email));
      })
      /** The e2e tests read the code from here (only with the tests' outbox, TIME_TEST_MAIL=1). */
      .get('/test-mail/:email', (c) => {
        if (!options.mailer.last) throw new HTTPException(404, { message: 'Not found' });
        const mail = options.mailer.last(normalizeEmail(c.req.param('email')));
        if (!mail) throw new HTTPException(404, { message: 'Nothing sent to that address' });
        return c.json(mail);
      })
      .post('/logout', async (c) => {
        const token = getCookie(c, SESSION_COOKIE);
        if (token) await store.deleteSession(await sha256(token));
        deleteCookie(c, SESSION_COOKIE, { path: '/' });
        return c.json({ ok: true });
      })
      /** Deletes the account and all its hours; the email typed again confirms it. */
      .post(
        '/delete',
        requireJson,
        auth,
        zValidator('json', deleteAccountInput, formInvalid),
        async (c) => {
          const user = c.var.user;
          if (c.req.valid('json').email !== user.email)
            throw new ValidationError('Type the account’s email to delete it');
          await options.deleteData(user.id);
          await store.deleteUser(user.id);
          deleteCookie(c, SESSION_COOKIE, { path: '/' });
          return c.json({ ok: true });
        },
      )

      // ——— Passkeys ————————————————————————————————————————————————————
      .post('/passkey/login-options', async (c) => {
        const optionsJSON = await generateAuthenticationOptions({
          rpID: siteOf(c, options.origin).rpID,
          userVerification: 'preferred',
        });
        await saveCeremony(c, {
          purpose: 'login',
          challenge: optionsJSON.challenge,
          userId: null,
          email: null,
        });
        return c.json({ options: optionsJSON });
      })
      .post(
        '/passkey/login',
        requireJson,
        zValidator('json', passkeyResponse, formInvalid),
        async (c) => {
          const challenge = await takeCeremony(c, 'login');
          const response = c.req.valid('json').response as unknown as AuthenticationResponseJSON;
          const key = await store.passkey(response.id);
          if (!key)
            throw new HTTPException(401, {
              message: 'That passkey isn’t known here — it may have been removed from its account',
            });
          const { origin, rpID } = siteOf(c, options.origin);
          let newCounter: number;
          try {
            const result = await verifyAuthenticationResponse({
              response,
              expectedChallenge: challenge.challenge,
              expectedOrigin: origin,
              expectedRPID: rpID,
              credential: {
                id: key.id,
                publicKey: fromBase64url(key.publicKey),
                counter: key.counter,
                transports: key.transports as AuthenticatorTransport[],
              },
              requireUserVerification: false,
            });
            if (!result.verified) throw new Error('not verified');
            newCounter = result.authenticationInfo.newCounter;
          } catch {
            throw new HTTPException(401, { message: 'Couldn’t sign in with that passkey' });
          }
          await store.usePasskey(key.id, newCounter);
          return c.json({ account: await startSession(c, key.userId) });
        },
      )
      .post('/passkey/add-options', auth, async (c) => {
        const user = c.var.user;
        const existing = (await store.passkeysOf(user.id)).map((k) => ({
          id: k.id,
          transports: k.transports,
        }));
        const optionsJSON = await registrationOptions(c, user, existing as never);
        await saveCeremony(c, {
          purpose: 'add',
          challenge: optionsJSON.challenge,
          userId: user.id,
          email: null,
        });
        return c.json({ options: optionsJSON });
      })
      .post(
        '/passkey/add',
        requireJson,
        auth,
        zValidator('json', passkeyResponse, formInvalid),
        async (c) => {
          const challenge = await takeCeremony(c, 'add');
          if (challenge.userId !== c.var.user.id)
            throw new ValidationError('That took too long — try again');
          const passkey = await verifyNewPasskey(c, challenge, c.req.valid('json').response);
          await store.addPasskey(c.var.user.id, passkey);
          return c.json({ account: (await store.account(c.var.user.id))! });
        },
      )
      .patch(
        '/passkeys/:id',
        requireJson,
        auth,
        zValidator('json', passkeyPatch, formInvalid),
        async (c) => {
          await store.renamePasskey(c.var.user.id, c.req.param('id'), c.req.valid('json').name);
          return c.json({ account: (await store.account(c.var.user.id))! });
        },
      )
      .delete('/passkeys/:id', auth, async (c) => {
        await store.deletePasskey(c.var.user.id, c.req.param('id'));
        return c.json({ account: (await store.account(c.var.user.id))! });
      })
  );
}

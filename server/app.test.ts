import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Snapshot } from '../shared/types.ts';
import { Throttle } from './accounts.ts';
import { createApp, SESSION_COOKIE } from './app.ts';
import { openStore, type Store, type StoreOptions } from './databases.ts';
import { hashPassword, verifyPassword } from './password.ts';

let store: Store;
let app: ReturnType<typeof createApp>;

const start = (options: StoreOptions = {}) => {
  store = openStore({ dbPath: ':memory:', ...options });
  app = createApp(store, { allowReset: true });
};

beforeEach(() => start());
afterEach(() => store.close());

/** A browser of one: keeps the Session cookie between requests. */
function browser() {
  let cookie = '';
  const call = async (method: string, path: string, body?: unknown) => {
    const res = await app.request(path, {
      method,
      headers: {
        ...(cookie ? { cookie } : {}),
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const set = res.headers.get('set-cookie');
    if (set) {
      const value = set.split(';')[0]!;
      cookie = value.endsWith('=') ? '' : value;
    }
    return { status: res.status, body: (await res.json()) as Record<string, unknown>, set };
  };
  return {
    get: (path: string) => call('GET', path),
    post: (path: string, body?: unknown) => call('POST', path, body),
    signUp: (email: string, password = 'correct horse') =>
      call('POST', '/api/auth/signup', { email, password }),
    signIn: (email: string, password = 'correct horse') =>
      call('POST', '/api/auth/signin', { email, password }),
    get cookie() {
      return cookie;
    },
  };
}

const project = (id: string, name: string) => ({
  upsertProjects: [{ id, name, color: '#5e6ad2' }],
});

describe('passwords', () => {
  it('hashes with a salt and verifies', async () => {
    const a = await hashPassword('secret', 1000);
    const b = await hashPassword('secret', 1000);
    expect(a).not.toBe(b);
    expect(a).toMatch(/^pbkdf2-sha256\$1000\$/);
    expect(await verifyPassword('secret', a)).toBe(true);
    expect(await verifyPassword('Secret', a)).toBe(false);
    expect(await verifyPassword('secret', 'garbage')).toBe(false);
  });
});

describe('signing in', () => {
  it('needs a Session for the data', async () => {
    const anon = browser();
    expect((await anon.get('/api/snapshot')).status).toBe(401);
    expect((await anon.post('/api/change', project('p1', 'Acme'))).status).toBe(401);
    expect((await anon.get('/api/health')).status).toBe(200);
    expect((await anon.get('/api/auth/me')).body).toEqual({ account: null, signup: true });
  });

  it('signs up, out and in again with an httpOnly cookie', async () => {
    const me = browser();
    const created = await me.signUp('  Ada@Example.com ');
    expect(created.status).toBe(200);
    expect(created.body).toMatchObject({ email: 'ada@example.com' });
    expect(created.set).toContain(`${SESSION_COOKIE}=`);
    expect(created.set).toContain('HttpOnly');
    expect(created.set).toContain('SameSite=Lax');
    expect((await me.get('/api/auth/me')).body.account).toMatchObject({ email: 'ada@example.com' });
    expect((await me.get('/api/snapshot')).status).toBe(200);

    await me.post('/api/auth/signout');
    expect(me.cookie).toBe('');
    expect((await me.get('/api/snapshot')).status).toBe(401);

    expect((await me.signIn('ada@example.com', 'wrong password')).status).toBe(401);
    expect((await me.signIn('nobody@example.com')).status).toBe(401);
    expect((await me.signIn('ADA@example.com')).status).toBe(200);
    expect((await me.get('/api/snapshot')).status).toBe(200);
  });

  it('a signed-out token stays signed out', async () => {
    const me = browser();
    await me.signUp('ada@example.com');
    const stolen = me.cookie;
    await me.post('/api/auth/signout');
    const res = await app.request('/api/snapshot', { headers: { cookie: stolen } });
    expect(res.status).toBe(401);
  });

  it('validates sign-up', async () => {
    const me = browser();
    expect((await me.signUp('not an email')).body.error).toMatch(/email/);
    expect((await me.signUp('ada@example.com', 'short')).body.error).toBe(
      'Use at least 8 characters for the password',
    );
    await me.signUp('ada@example.com');
    const again = await browser().signUp('ADA@example.com');
    expect(again.status).toBe(409);
  });

  it('closed sign-up still lets the first Account in', async () => {
    store.close();
    start({ signup: 'closed' });
    expect((await browser().get('/api/auth/me')).body.signup).toBe(true);
    expect((await browser().signUp('ada@example.com')).status).toBe(200);
    expect((await browser().get('/api/auth/me')).body.signup).toBe(false);
    const second = await browser().signUp('bob@example.com');
    expect(second.status).toBe(403);
    expect(second.body.error).toMatch(/closed/);
  });

  it('slows down password guessing', () => {
    const throttle = new Throttle(3, 1000);
    for (let i = 0; i < 3; i++) {
      throttle.check('a', 0);
      throttle.fail('a', 0);
    }
    expect(() => throttle.check('a', 500)).toThrow(/Too many/);
    expect(() => throttle.check('b', 500)).not.toThrow();
    expect(() => throttle.check('a', 1500)).not.toThrow();
  });
});

describe('each Account has its own data', () => {
  it("can't see or change another Account's data", async () => {
    const ada = browser();
    const bob = browser();
    await ada.signUp('ada@example.com');
    await bob.signUp('bob@example.com');
    expect((await ada.post('/api/change', project('p1', 'Acme'))).status).toBe(200);
    expect((await bob.post('/api/change', project('p1', 'Bobco'))).status).toBe(200);

    const names = async (b: ReturnType<typeof browser>) =>
      ((await b.get('/api/snapshot')).body as unknown as Snapshot).projects.map((p) => p.name);
    expect(await names(ada)).toEqual(['Acme']);
    expect(await names(bob)).toEqual(['Bobco']);
    const log = (await bob.get('/api/history')).body as { events: unknown[] };
    expect(log.events).toHaveLength(1);
  });

  it('files: the first Account keeps time.sqlite, the next get a folder each', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'time-accounts-'));
    try {
      store.close();
      process.env.TIME_BACKUP = 'off';
      start({ dbPath: join(dir, 'time.sqlite') });
      const ada = browser();
      await ada.signUp('ada@example.com');
      await ada.post('/api/change', project('p1', 'Acme'));
      const bob = browser();
      const { body } = await bob.signUp('bob@example.com');
      await bob.post('/api/change', project('p1', 'Bobco'));
      expect(existsSync(join(dir, 'accounts.sqlite'))).toBe(true);
      expect(existsSync(join(dir, 'time.sqlite'))).toBe(true);
      const bobFile = join(dir, 'users', String(body.id), 'time.sqlite');
      expect(existsSync(bobFile)).toBe(true);

      expect((await bob.post('/api/account/delete', { password: 'correct horse' })).status).toBe(
        200,
      );
      expect(existsSync(bobFile)).toBe(false);
      expect(existsSync(join(dir, 'time.sqlite'))).toBe(true);
    } finally {
      delete process.env.TIME_BACKUP;
      store.close();
      start();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('managing your Account', () => {
  it('changes the email with the current password', async () => {
    const me = browser();
    await me.signUp('ada@example.com');
    await browser().signUp('taken@example.com');
    expect(
      (await me.post('/api/account/email', { email: 'new@example.com', password: 'nope' })).status,
    ).toBe(403);
    expect(
      (
        await me.post('/api/account/email', {
          email: 'taken@example.com',
          password: 'correct horse',
        })
      ).status,
    ).toBe(409);
    const ok = await me.post('/api/account/email', {
      email: 'New@example.com',
      password: 'correct horse',
    });
    expect(ok.body).toMatchObject({ email: 'new@example.com' });
    expect((await browser().signIn('new@example.com')).status).toBe(200);
    expect((await browser().signIn('ada@example.com')).status).toBe(401);
  });

  it('changing the password signs out the other Sessions', async () => {
    const laptop = browser();
    await laptop.signUp('ada@example.com');
    const phone = browser();
    await phone.signIn('ada@example.com');
    expect((await laptop.get('/api/account')).body.sessions).toBe(2);

    expect(
      (await laptop.post('/api/account/password', { password: 'x', newPassword: 'new password' }))
        .status,
    ).toBe(403);
    const changed = await laptop.post('/api/account/password', {
      password: 'correct horse',
      newPassword: 'new password',
    });
    expect(changed.body).toEqual({ ok: true, ended: 1 });
    expect((await phone.get('/api/snapshot')).status).toBe(401);
    expect((await laptop.get('/api/snapshot')).status).toBe(200);
    expect((await browser().signIn('ada@example.com')).status).toBe(401);
    expect((await browser().signIn('ada@example.com', 'new password')).status).toBe(200);
  });

  it('signs out the other Sessions', async () => {
    const laptop = browser();
    await laptop.signUp('ada@example.com');
    const phone = browser();
    await phone.signIn('ada@example.com');
    expect((await laptop.post('/api/account/signout-others')).body).toEqual({ ok: true, ended: 1 });
    expect((await phone.get('/api/snapshot')).status).toBe(401);
    expect((await laptop.get('/api/snapshot')).status).toBe(200);
  });

  it('deletes the Account and its data', async () => {
    const me = browser();
    await me.signUp('ada@example.com');
    await me.post('/api/change', project('p1', 'Acme'));
    expect((await me.post('/api/account/delete', { password: 'wrong' })).status).toBe(403);
    expect((await me.post('/api/account/delete', { password: 'correct horse' })).status).toBe(200);
    expect((await me.get('/api/snapshot')).status).toBe(401);
    expect((await browser().signIn('ada@example.com')).status).toBe(401);

    // The email is free again, and comes with nothing from before.
    const again = browser();
    await again.signUp('ada@example.com');
    expect(((await again.get('/api/snapshot')).body as unknown as Snapshot).projects).toEqual([]);
  });
});

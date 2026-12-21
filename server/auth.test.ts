import { mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { Account, AccountExport, Me, Snapshot } from '../shared/types.ts';
import { openDatabase } from './db.ts';
import { createLocalApp } from './local.ts';
import { applyChange, parseChange } from './repo.ts';

type App = ReturnType<typeof createLocalApp>;
const apps: App[] = [];
afterEach(() => {
  for (const app of apps.splice(0)) app.close();
  delete process.env.TIME_SIGNUP;
});

function start(dir = ':memory:') {
  const app = createLocalApp(dir);
  apps.push(app);
  return app;
}

/** A browser: keeps its cookies between requests. */
function browser(app: App) {
  const cookies = new Map<string, string>();
  return async <T = Record<string, unknown>>(
    path: string,
    init: { method?: string; json?: unknown; headers?: Record<string, string> } = {},
  ): Promise<{ status: number; body: T }> => {
    const headers = new Headers(init.headers);
    if (init.json !== undefined) headers.set('content-type', 'application/json');
    if (cookies.size) headers.set('cookie', [...cookies].map(([k, v]) => `${k}=${v}`).join('; '));
    const res = await app.app.request(`http://localhost${path}`, {
      method: init.method ?? (init.json === undefined ? 'GET' : 'POST'),
      headers,
      body: init.json === undefined ? undefined : JSON.stringify(init.json),
    });
    for (const cookie of res.headers.getSetCookie()) {
      const [pair, ...attributes] = cookie.split(';');
      const [name, value] = pair.split('=');
      if (!value || attributes.some((a) => /max-age=0/i.test(a))) cookies.delete(name.trim());
      else cookies.set(name.trim(), value);
    }
    return { status: res.status, body: (await res.json()) as T };
  };
}

const project = { id: 'p1', name: 'Acme', color: '#5e6ad2' };

describe('accounts over HTTP', () => {
  it('signs up, signs out and signs in again', async () => {
    const app = start();
    const ada = browser(app);
    expect((await ada<Me>('/api/auth/me')).body).toEqual({
      account: null,
      signup: true,
      existingData: false,
    });
    expect((await ada('/api/snapshot')).status).toBe(401);

    const signup = await ada<{ account: Account }>('/api/auth/signup', {
      json: { email: 'Ada@Example.com', password: 'lovelace1815' },
    });
    expect(signup.status).toBe(200);
    expect(signup.body.account).toMatchObject({ email: 'ada@example.com', hasPassword: true });
    expect((await ada<Me>('/api/auth/me')).body.account?.email).toBe('ada@example.com');
    expect((await ada('/api/snapshot')).status).toBe(200);

    await ada('/api/auth/logout', { method: 'POST' });
    expect((await ada('/api/snapshot')).status).toBe(401);

    const wrong = await ada('/api/auth/login', {
      json: { email: 'ada@example.com', password: 'babbage' },
    });
    expect(wrong).toEqual({ status: 401, body: { error: 'Wrong email or password' } });
    const nobody = await ada('/api/auth/login', {
      json: { email: 'nobody@example.com', password: 'lovelace1815' },
    });
    expect(nobody.body).toEqual({ error: 'Wrong email or password' });
    const right = await ada('/api/auth/login', {
      json: { email: 'ADA@example.com', password: 'lovelace1815' },
    });
    expect(right.status).toBe(200);
    expect((await ada('/api/snapshot')).status).toBe(200);
  });

  it('explains what’s wrong with a new account', async () => {
    const ada = browser(start());
    expect(
      (await ada('/api/auth/signup', { json: { email: 'ada', password: 'lovelace1815' } })).body,
    ).toEqual({
      error: 'That doesn’t look like an email address',
    });
    expect(
      (await ada('/api/auth/signup', { json: { email: 'a@b.no', password: 'short' } })).body,
    ).toEqual({
      error: 'Use at least 8 characters for the password',
    });
    await ada('/api/auth/signup', { json: { email: 'a@b.no', password: 'long enough' } });
    const again = await browser(apps[0])('/api/auth/signup', {
      json: { email: 'A@B.no', password: 'long enough' },
    });
    expect(again.status).toBe(422);
    expect(again.body.error).toMatch(/already an account/);
  });

  it('keeps every account’s hours apart', async () => {
    const app = start();
    const ada = browser(app);
    const bob = browser(app);
    await ada('/api/auth/signup', { json: { email: 'ada@example.com', password: 'lovelace1815' } });
    await bob('/api/auth/signup', { json: { email: 'bob@example.com', password: 'builder1999' } });
    expect((await ada('/api/change', { json: { upsertProjects: [project] } })).status).toBe(200);
    expect((await ada<Snapshot>('/api/snapshot')).body.projects.map((p) => p.name)).toEqual([
      'Acme',
    ]);
    expect((await bob<Snapshot>('/api/snapshot')).body.projects).toEqual([]);
    // Bob can use the same ids without touching Ada's rows.
    await bob('/api/change', { json: { upsertProjects: [{ ...project, name: 'Bobs' }] } });
    expect((await ada<Snapshot>('/api/snapshot')).body.projects[0].name).toBe('Acme');
  });

  it('changes the password, signing out other browsers', async () => {
    const app = start();
    const laptop = browser(app);
    const phone = browser(app);
    await laptop('/api/auth/signup', { json: { email: 'a@b.no', password: 'first password' } });
    await phone('/api/auth/login', { json: { email: 'a@b.no', password: 'first password' } });
    const wrong = await laptop('/api/auth/password', {
      json: { current: 'nope', password: 'second password' },
    });
    expect(wrong.body).toEqual({ error: 'The current password isn’t right' });
    const changed = await laptop('/api/auth/password', {
      json: { current: 'first password', password: 'second password' },
    });
    expect(changed.status).toBe(200);
    expect((await laptop('/api/snapshot')).status).toBe(200);
    expect((await phone('/api/snapshot')).status).toBe(401);
    const login = await phone('/api/auth/login', {
      json: { email: 'a@b.no', password: 'second password' },
    });
    expect(login.status).toBe(200);
  });

  it('pauses signing in after many wrong passwords', async () => {
    const someone = browser(start());
    await someone('/api/auth/signup', { json: { email: 'a@b.no', password: 'right password' } });
    for (let i = 0; i < 10; i++)
      await someone('/api/auth/login', { json: { email: 'a@b.no', password: `wrong ${i}` } });
    const paused = await someone('/api/auth/login', {
      json: { email: 'a@b.no', password: 'right password' },
    });
    expect(paused.status).toBe(429);
  });

  it('refuses changes from other sites, and new accounts when sign-up is closed', async () => {
    const ada = browser(start());
    await ada('/api/auth/signup', { json: { email: 'a@b.no', password: 'right password' } });
    const forged = await ada('/api/change', {
      json: { upsertProjects: [project] },
      headers: { origin: 'https://evil.example' },
    });
    expect(forged.status).toBe(403);
    const same = await ada('/api/change', {
      json: { upsertProjects: [project] },
      headers: { origin: 'http://localhost' },
    });
    expect(same.status).toBe(200);

    process.env.TIME_SIGNUP = 'closed';
    const closed = browser(start());
    expect((await closed<Me>('/api/auth/me')).body.signup).toBe(false);
    const refused = await closed('/api/auth/signup', {
      json: { email: 'c@d.no', password: 'right password' },
    });
    expect(refused.status).toBe(403);
  });
});

describe('deleting an account', () => {
  it('takes the email typed again, then removes the account, its sessions and its hours', async () => {
    const app = start();
    const ada = browser(app);
    await ada('/api/auth/signup', { json: { email: 'ada@example.com', password: 'lovelace1815' } });
    await ada('/api/change', { json: { upsertProjects: [project] } });
    const wrong = await ada('/api/auth/delete', { json: { email: 'bob@example.com' } });
    expect(wrong).toEqual({
      status: 422,
      body: { error: 'Type the account’s email to delete it' },
    });

    expect((await ada('/api/auth/delete', { json: { email: 'ADA@example.com' } })).status).toBe(
      200,
    );
    expect((await ada('/api/snapshot')).status).toBe(401);
    const login = await ada('/api/auth/login', {
      json: { email: 'ada@example.com', password: 'lovelace1815' },
    });
    expect(login.status).toBe(401);
    // The email can be used again, for a new, empty account.
    await ada('/api/auth/signup', { json: { email: 'ada@example.com', password: 'lovelace1815' } });
    expect((await ada<Snapshot>('/api/snapshot')).body.projects).toEqual([]);
  });

  it('puts the hours away in the backups folder on a computer, never erasing them', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'time-delete-'));
    const old = openDatabase(join(dir, 'time.sqlite'));
    applyChange(old, parseChange({ upsertProjects: [project] }));
    old.close();
    const me = browser(start(dir));
    await me('/api/auth/signup', { json: { email: 'me@example.com', password: 'my password' } });
    await me('/api/auth/delete', { json: { email: 'me@example.com' } });
    expect(readdirSync(dir)).not.toContain('time.sqlite');
    const kept = readdirSync(join(dir, 'backups')).filter((f) =>
      /^deleted-time-\d+\.sqlite$/.test(f),
    );
    expect(kept).toHaveLength(1);
    const copy = openDatabase(join(dir, 'backups', kept[0]));
    expect(copy.prepare('SELECT name FROM projects').all()).toEqual([{ name: 'Acme' }]);
    copy.close();
  });
});

describe('on a computer', () => {
  it('gives the hours from before accounts to the first account, and new files to the rest', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'time-accounts-'));
    const old = openDatabase(join(dir, 'time.sqlite'));
    applyChange(old, parseChange({ upsertProjects: [project] }));
    old.close();

    const app = start(dir);
    const first = browser(app);
    expect((await first<Me>('/api/auth/me')).body.existingData).toBe(true);
    await first('/api/auth/signup', { json: { email: 'me@example.com', password: 'my password' } });
    expect((await first<Snapshot>('/api/snapshot')).body.projects.map((p) => p.name)).toEqual([
      'Acme',
    ]);
    const second = browser(app);
    expect((await second<Me>('/api/auth/me')).body.existingData).toBe(false);
    await second('/api/auth/signup', {
      json: { email: 'you@example.com', password: 'your password' },
    });
    expect((await second<Snapshot>('/api/snapshot')).body.projects).toEqual([]);
    expect(readdirSync(dir).sort()).toEqual(
      expect.arrayContaining(['accounts.sqlite', 'backups', 'time.sqlite', 'users']),
    );
    expect(readdirSync(join(dir, 'users')).filter((f) => f.endsWith('.sqlite'))).toHaveLength(1);
  });
});

describe('moving an account', () => {
  it('exports everything and imports it into an empty account', async () => {
    const app = start();
    const ada = browser(app);
    await ada('/api/auth/signup', { json: { email: 'ada@example.com', password: 'lovelace1815' } });
    await ada('/api/change', {
      json: {
        label: 'Add',
        upsertProjects: [{ ...project, rate: 1200 }],
        upsertEntries: [
          { id: 'e1', projectId: 'p1', day: '2026-12-01', start: 0, end: 3_600_000, locked: true },
          { id: 'e2', day: '2026-12-02', start: null, end: null, duration: 1800_000 },
        ],
        upsertNotes: [{ id: 'n1', text: 'Remember', days: ['2026-12-01', '2026-12-02'] }],
      },
    });
    await ada('/api/calendars/import', {
      json: {
        fileName: 'work.ics',
        ics: 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nX-WR-CALNAME:Work\r\nEND:VCALENDAR',
      },
    });
    const exported = (await ada<AccountExport>('/api/export')).body;
    expect(exported).toMatchObject({ format: 'time-export', version: 1 });
    expect(exported.history.length).toBeGreaterThan(0);

    const bob = browser(app);
    await bob('/api/auth/signup', { json: { email: 'bob@example.com', password: 'builder1999' } });
    const imported = await bob('/api/import', { json: exported });
    expect(imported.body).toEqual({ projects: 1, entries: 2, notes: 1, calendars: 1 });
    const again = (await bob<AccountExport>('/api/export')).body;
    expect({ ...again, exportedAt: 0 }).toEqual({ ...exported, exportedAt: 0 });

    const twice = await bob('/api/import', { json: exported });
    expect(twice.status).toBe(422);
    expect(twice.body.error).toMatch(/empty account/);
    const garbage = await bob('/api/import', { json: { format: 'something else' } });
    expect(garbage.body.error).toMatch(/isn’t a Time export/);
  });
});

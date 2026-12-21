import { mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Account, AccountExport, Me, Snapshot } from '../shared/types.ts';
import type { Mail } from './mail.ts';
import { openDatabase } from './db.ts';
import { createLocalApp } from './local.ts';
import { applyChange, parseChange } from './repo.ts';

type App = ReturnType<typeof createLocalApp>;
type Browser = ReturnType<typeof browser>;
const apps: App[] = [];
afterEach(() => {
  for (const app of apps.splice(0)) app.close();
  delete process.env.TIME_SIGNUP;
  vi.restoreAllMocks();
});

/** A server; its sign-in emails stay in an outbox the tests read (`mail`), unless `email: false`. */
function start(dir = ':memory:', { email = true } = {}) {
  if (email) process.env.TIME_TEST_MAIL = '1';
  const app = createLocalApp(dir);
  delete process.env.TIME_TEST_MAIL;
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

/** The last sign-in email to an address, with its code and its link's token. */
async function mail(as: Browser, email: string) {
  const { body } = await as<Mail>(`/api/auth/test-mail/${encodeURIComponent(email)}`);
  return {
    ...body,
    code: /\b(\d{6})\b/.exec(body.text)?.[1] ?? '',
    token: /#signin=([\w-]+)/.exec(body.text)?.[1] ?? '',
  };
}

/** Signs in with a code sent by email (making the account the first time). */
async function signIn(as: Browser, email: string) {
  expect((await as('/api/auth/email', { json: { email } })).status).toBe(200);
  const { code } = await mail(as, email.toLowerCase());
  const res = await as<{ account: Account; created: boolean }>('/api/auth/email/code', {
    json: { email, code },
  });
  expect(res.status).toBe(200);
  return res.body;
}

const project = { id: 'p1', name: 'Acme', color: '#5e6ad2' };

describe('signing in with a code by email', () => {
  it('makes the account the first time, then signs in to it', async () => {
    const app = start();
    const ada = browser(app);
    expect((await ada<Me>('/api/auth/me')).body).toEqual({
      account: null,
      signup: true,
      existingData: false,
      delivery: 'email',
    });
    expect((await ada('/api/snapshot')).status).toBe(401);

    expect((await ada('/api/auth/email', { json: { email: 'Ada@Example.com ' } })).body).toEqual({
      ok: true,
    });
    const first = await mail(ada, 'ada@example.com');
    expect(first.to).toBe('ada@example.com');
    expect(first.subject).toBe(`${first.code} is your Time code`);
    expect(first.text).toContain('create your Time account');
    expect(first.text).toContain(`http://localhost/#signin=${first.token}`);
    expect(first.html).toContain(first.code);
    expect(first.token).toMatch(/^[\w-]{43}$/);

    const made = await ada<{ account: Account; created: boolean }>('/api/auth/email/code', {
      json: { email: 'ada@example.com', code: `${first.code.slice(0, 3)} ${first.code.slice(3)}` },
    });
    expect(made.status).toBe(200);
    expect(made.body).toMatchObject({ created: true, account: { email: 'ada@example.com' } });
    expect((await ada<Me>('/api/auth/me')).body.account?.email).toBe('ada@example.com');
    expect((await ada('/api/snapshot')).status).toBe(200);

    await ada('/api/auth/logout', { method: 'POST' });
    expect((await ada('/api/snapshot')).status).toBe(401);
    // A code works once.
    const used = await ada('/api/auth/email/code', {
      json: { email: 'ada@example.com', code: first.code },
    });
    expect(used).toEqual({
      status: 401,
      body: { error: 'That code isn’t right, or it has expired' },
    });

    await ada('/api/auth/email', { json: { email: 'ada@example.com' } });
    const second = await mail(ada, 'ada@example.com');
    expect(second.text).toContain('sign in to Time');
    const back = await ada<{ created: boolean }>('/api/auth/email/code', {
      json: { email: 'ADA@example.com', code: second.code },
    });
    expect(back.body.created).toBe(false);
    expect((await ada('/api/snapshot')).status).toBe(200);
  });

  it('signs in with the link in the email instead, once', async () => {
    const app = start();
    const ada = browser(app);
    await ada('/api/auth/email', { json: { email: 'ada@example.com' } });
    const { token, code } = await mail(ada, 'ada@example.com');
    // Opened on another device: the link alone is enough.
    const phone = browser(app);
    const res = await phone<{ account: Account; created: boolean }>('/api/auth/email/link', {
      json: { token },
    });
    expect(res.body).toMatchObject({ created: true, account: { email: 'ada@example.com' } });
    expect((await phone('/api/snapshot')).status).toBe(200);

    const again = await browser(app)('/api/auth/email/link', { json: { token } });
    expect(again).toEqual({
      status: 401,
      body: { error: 'That sign-in link has expired or was used already — ask for a new code' },
    });
    // Using the link ends the code that came with it.
    const late = await ada('/api/auth/email/code', { json: { email: 'ada@example.com', code } });
    expect(late.status).toBe(401);
  });

  it('explains what’s wrong', async () => {
    const ada = browser(start());
    expect((await ada('/api/auth/email', { json: { email: 'ada' } })).body).toEqual({
      error: 'That doesn’t look like an email address',
    });
    expect(
      (await ada('/api/auth/email/code', { json: { email: 'a@b.no', code: '12ab' } })).body,
    ).toEqual({ error: 'The code is the 6 digits in the email' });
    expect((await ada('/api/auth/email/link', { json: { token: 'x' } })).body).toEqual({
      error: 'That link isn’t right',
    });
  });

  it('keeps every account’s hours apart', async () => {
    const app = start();
    const ada = browser(app);
    const bob = browser(app);
    await signIn(ada, 'ada@example.com');
    await signIn(bob, 'bob@example.com');
    expect((await ada('/api/change', { json: { upsertProjects: [project] } })).status).toBe(200);
    expect((await ada<Snapshot>('/api/snapshot')).body.projects.map((p) => p.name)).toEqual([
      'Acme',
    ]);
    expect((await bob<Snapshot>('/api/snapshot')).body.projects).toEqual([]);
    // Bob can use the same ids without touching Ada's rows.
    await bob('/api/change', { json: { upsertProjects: [{ ...project, name: 'Bobs' }] } });
    expect((await ada<Snapshot>('/api/snapshot')).body.projects[0].name).toBe('Acme');
  });

  it('sends a few codes per email and per address, and pauses after many wrong codes', async () => {
    const app = start();
    const someone = browser(app);
    for (let i = 0; i < 5; i++)
      expect((await someone('/api/auth/email', { json: { email: 'a@b.no' } })).status).toBe(200);
    const sixth = await someone('/api/auth/email', { json: { email: 'a@b.no' } });
    expect(sixth.status).toBe(429);
    // Every code sent still works (people type the one from the first email).
    const { code } = await mail(someone, 'a@b.no');

    const wrong = code === '000000' ? '111111' : '000000';
    for (let i = 0; i < 10; i++)
      await someone('/api/auth/email/code', { json: { email: 'a@b.no', code: wrong } });
    const paused = await someone('/api/auth/email/code', { json: { email: 'a@b.no', code } });
    expect(paused.status).toBe(429);

    const spammer = browser(app);
    const from = { 'cf-connecting-ip': '203.0.113.9' };
    for (let i = 0; i < 20; i++)
      await spammer('/api/auth/email', { json: { email: `x${i}@b.no` }, headers: from });
    const more = await spammer('/api/auth/email', { json: { email: 'y@b.no' }, headers: from });
    expect(more.status).toBe(429);
  });

  it('refuses changes from other sites, and lets only existing accounts in when sign-up is closed', async () => {
    const ada = browser(start());
    await signIn(ada, 'a@b.no');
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
    const app = start();
    const closed = browser(app);
    expect((await closed<Me>('/api/auth/me')).body.signup).toBe(false);
    const refused = await closed('/api/auth/email', { json: { email: 'c@d.no' } });
    expect(refused.status).toBe(403);
    app.store.accounts.createUser({ email: 'known@d.no' });
    expect((await signIn(closed, 'known@d.no')).created).toBe(false);
  });

  it('prints the code in the terminal on a computer without email', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const me = browser(start(':memory:', { email: false }));
    expect((await me<Me>('/api/auth/me')).body.delivery).toBe('terminal');
    await me('/api/auth/email', { json: { email: 'me@example.com' } });
    const printed = String(log.mock.calls.at(-1)?.[0]);
    expect(printed).toContain('me@example.com');
    const code = /\b(\d{6})\b/.exec(printed)?.[1];
    expect(
      (await me('/api/auth/email/code', { json: { email: 'me@example.com', code } })).status,
    ).toBe(200);
    expect((await me('/api/auth/test-mail/me%40example.com')).status).toBe(404);
  });
});

describe('deleting an account', () => {
  it('takes the email typed again, then removes the account, its sessions and its hours', async () => {
    const app = start();
    const ada = browser(app);
    await signIn(ada, 'ada@example.com');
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
    // The email can be used again, for a new, empty account.
    expect((await signIn(ada, 'ada@example.com')).created).toBe(true);
    expect((await ada<Snapshot>('/api/snapshot')).body.projects).toEqual([]);
  });

  it('puts the hours away in the backups folder on a computer, never erasing them', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'time-delete-'));
    const old = openDatabase(join(dir, 'time.sqlite'));
    applyChange(old, parseChange({ upsertProjects: [project] }));
    old.close();
    const me = browser(start(dir));
    await signIn(me, 'me@example.com');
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
    await signIn(first, 'me@example.com');
    expect((await first<Snapshot>('/api/snapshot')).body.projects.map((p) => p.name)).toEqual([
      'Acme',
    ]);
    const second = browser(app);
    expect((await second<Me>('/api/auth/me')).body.existingData).toBe(false);
    await signIn(second, 'you@example.com');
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
    await signIn(ada, 'ada@example.com');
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
    await signIn(bob, 'bob@example.com');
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

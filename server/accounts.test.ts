import { beforeEach, describe, expect, it } from 'vitest';
import { ACCOUNTS_MIGRATIONS, Accounts, MAX_FAILURES, SESSION_MS } from './accounts.ts';
import { describeAgent } from './agent.ts';
import { openSqlite } from './db.ts';
import { hashPassword, NO_PASSWORD, randomToken, sha256, verifyPassword } from './password.ts';

let accounts: Accounts;
beforeEach(() => {
  accounts = new Accounts(openSqlite(':memory:', ACCOUNTS_MIGRATIONS));
});

const DAY = 24 * 60 * 60_000;

describe('passwords', () => {
  it('hashes with a salt and checks', async () => {
    const a = await hashPassword('correct horse', 1000);
    const b = await hashPassword('correct horse', 1000);
    expect(a).toMatch(/^pbkdf2-sha256\$1000\$[\w-]{22}\$[\w-]{43}$/);
    expect(a).not.toBe(b);
    expect(await verifyPassword('correct horse', a)).toBe(true);
    expect(await verifyPassword('correct horsf', a)).toBe(false);
    expect(await verifyPassword('anything', NO_PASSWORD)).toBe(false);
    expect(await verifyPassword('anything', 'garbage')).toBe(false);
  });

  it('makes random tokens and hashes them', async () => {
    expect(randomToken()).toMatch(/^[\w-]{43}$/);
    expect(randomToken()).not.toBe(randomToken());
    expect(await sha256('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });
});

describe('accounts', () => {
  it('creates users with unique emails, in lower case', () => {
    const user = accounts.createUser({ email: ' Ada@Example.com ', password: 'hash' }, 5);
    expect(user).toMatchObject({ email: 'ada@example.com', createdAt: 5 });
    expect(() => accounts.createUser({ email: 'ADA@example.com', password: null })).toThrow(
      /already an account/,
    );
    expect(accounts.login('ada@EXAMPLE.com')).toMatchObject({ id: user.id, password: 'hash' });
    expect(accounts.login('bob@example.com')).toBeNull();
    expect(accounts.account(user.id)).toMatchObject({ hasPassword: true, passkeys: [] });
    expect(accounts.count()).toBe(1);
  });

  it('keeps sessions until they end, extending them once a day when used', () => {
    const user = accounts.createUser({ email: 'a@b.no', password: null });
    const ends = accounts.createSession('s1', user.id, 'Chrome', 1000);
    expect(ends).toBe(1000 + SESSION_MS);
    expect(accounts.session('s1', 2000)).toMatchObject({ user: { id: user.id }, renewed: false });
    const later = accounts.session('s1', 1000 + 2 * DAY);
    expect(later).toMatchObject({ renewed: true, expiresAt: 1000 + 2 * DAY + SESSION_MS });
    expect(accounts.session('s1', 1000 + 3 * DAY + SESSION_MS)).toBeNull();
    expect(accounts.session('nope', 2000)).toBeNull();
  });

  it('signs out one browser, or every other one', () => {
    const user = accounts.createUser({ email: 'a@b.no', password: null });
    for (const id of ['s1', 's2', 's3']) accounts.createSession(id, user.id, '', 1000);
    accounts.deleteSession('s1');
    accounts.deleteOtherSessions(user.id, 's2');
    expect(['s1', 's2', 's3'].map((id) => accounts.session(id, 2000) !== null)).toEqual([
      false,
      true,
      false,
    ]);
  });

  it('keeps passkeys, but never the only way to sign in', () => {
    const user = accounts.createUser({ email: 'a@b.no', password: null });
    const key = { publicKey: 'pk', counter: 0, transports: ['internal', 'hybrid'] };
    accounts.addPasskey(user.id, { ...key, id: 'k1', name: 'Chrome on macOS' }, 10);
    accounts.addPasskey(user.id, { ...key, id: 'k2', name: 'Safari on iPhone' }, 20);
    expect(() => accounts.addPasskey(user.id, { ...key, id: 'k1', name: 'again' })).toThrow(
      /already added/,
    );
    expect(accounts.passkey('k1')).toMatchObject({
      userId: user.id,
      transports: ['internal', 'hybrid'],
    });
    accounts.usePasskey('k1', 7, 30);
    accounts.renamePasskey(user.id, 'k2', 'Phone');
    expect(accounts.account(user.id)?.passkeys).toEqual([
      { id: 'k1', name: 'Chrome on macOS', createdAt: 10, usedAt: 30 },
      { id: 'k2', name: 'Phone', createdAt: 20, usedAt: null },
    ]);
    accounts.deletePasskey(user.id, 'k2');
    expect(() => accounts.deletePasskey(user.id, 'k1')).toThrow(/only way to sign in/);
    accounts.setPassword(user.id, 'hash');
    accounts.deletePasskey(user.id, 'k1');
    expect(accounts.account(user.id)).toMatchObject({ hasPassword: true, passkeys: [] });
  });

  it('hands out a ceremony’s challenge once, for its purpose, before it ends', () => {
    const c = { purpose: 'login' as const, challenge: 'abc', userId: null, email: null };
    accounts.saveChallenge('c1', c, 0);
    expect(accounts.takeChallenge('c1', 'login', 1)).toEqual(c);
    expect(accounts.takeChallenge('c1', 'login', 1)).toBeNull();
    accounts.saveChallenge('c2', c, 0);
    expect(accounts.takeChallenge('c2', 'add', 1)).toBeNull();
    accounts.saveChallenge('c3', c, 0);
    expect(accounts.takeChallenge('c3', 'login', 10 * 60_000)).toBeNull();
  });

  it('counts recent wrong passwords per email', () => {
    for (let i = 0; i < MAX_FAILURES; i++) accounts.recordFailure('A@b.no', 1000 + i);
    expect(accounts.recentFailures('a@b.no', 2000)).toBe(MAX_FAILURES);
    expect(accounts.recentFailures('a@b.no', 1000 + 16 * 60_000)).toBe(0);
    accounts.clearFailures('a@b.no');
    expect(accounts.recentFailures('a@b.no', 2000)).toBe(0);
  });
});

describe('describeAgent', () => {
  it('names the browser and the system', () => {
    const mac =
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
    const iphone =
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
    const edge =
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0';
    expect(describeAgent(mac)).toBe('Chrome on macOS');
    expect(describeAgent(iphone)).toBe('Safari on iPhone');
    expect(describeAgent(edge)).toBe('Edge on Windows');
    expect(describeAgent(undefined)).toBe('Passkey');
  });
});

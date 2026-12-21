import { beforeEach, describe, expect, it } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import { ACCOUNTS_MIGRATIONS, Accounts, CODE_MS, MAX_FAILURES, SESSION_MS } from './accounts.ts';
import { describeAgent } from './agent.ts';
import { NodeDb, openSqlite } from './db.ts';
import { signInMail } from './mail.ts';
import { migrate } from './sql.ts';
import { randomCode, randomToken, sha256 } from './tokens.ts';

let accounts: Accounts;
beforeEach(() => {
  accounts = new Accounts(openSqlite(':memory:', ACCOUNTS_MIGRATIONS));
});

const DAY = 24 * 60 * 60_000;

describe('secrets', () => {
  it('makes six-digit codes', () => {
    const codes = Array.from({ length: 200 }, randomCode);
    for (const code of codes) expect(code).toMatch(/^\d{6}$/);
    expect(new Set(codes).size).toBeGreaterThan(190);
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
    const user = accounts.createUser({ email: ' Ada@Example.com ' }, 5);
    expect(user).toMatchObject({ email: 'ada@example.com', createdAt: 5 });
    expect(() => accounts.createUser({ email: 'ADA@example.com' })).toThrow(/already an account/);
    expect(accounts.userByEmail('ada@EXAMPLE.com')).toEqual(user);
    expect(accounts.userByEmail('bob@example.com')).toBeNull();
    expect(accounts.account(user.id)).toEqual({ ...user, passkeys: [] });
    expect(accounts.count()).toBe(1);
  });

  it('keeps sessions until they end, extending them once a day when used', () => {
    const user = accounts.createUser({ email: 'a@b.no' });
    const ends = accounts.createSession('s1', user.id, 'Chrome', 1000);
    expect(ends).toBe(1000 + SESSION_MS);
    expect(accounts.session('s1', 2000)).toMatchObject({ user: { id: user.id }, renewed: false });
    const later = accounts.session('s1', 1000 + 2 * DAY);
    expect(later).toMatchObject({ renewed: true, expiresAt: 1000 + 2 * DAY + SESSION_MS });
    expect(accounts.session('s1', 1000 + 3 * DAY + SESSION_MS)).toBeNull();
    expect(accounts.session('nope', 2000)).toBeNull();
  });

  it('signs out one browser, or every other one', () => {
    const user = accounts.createUser({ email: 'a@b.no' });
    for (const id of ['s1', 's2', 's3']) accounts.createSession(id, user.id, '', 1000);
    accounts.deleteSession('s1');
    accounts.deleteOtherSessions(user.id, 's2');
    expect(['s1', 's2', 's3'].map((id) => accounts.session(id, 2000) !== null)).toEqual([
      false,
      true,
      false,
    ]);
  });

  it('keeps passkeys, and removes any of them (a code by email still signs in)', () => {
    const user = accounts.createUser({ email: 'a@b.no' });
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
    accounts.deletePasskey(user.id, 'k1');
    expect(() => accounts.deletePasskey(user.id, 'k1')).toThrow(/No such passkey/);
    expect(accounts.account(user.id)?.passkeys).toEqual([]);
  });

  it('takes a code sent by email once, while it works, ending the email’s other codes', () => {
    const send = (id: string, email: string, code: string, ip = '', at = 0) =>
      accounts.saveEmailCode({ id, email, code, ip }, at);
    send('l1', 'A@b.no', 'c1', '10.0.0.1');
    send('l2', 'a@b.no', 'c2', '10.0.0.1', 1000);
    send('l3', 'x@b.no', 'c3', '10.0.0.1');
    expect(accounts.codesSent('a@B.no', '10.0.0.1', 2000)).toEqual({ email: 2, ip: 3 });
    expect(accounts.codesSent('a@b.no', '', 2000)).toEqual({ email: 2, ip: 0 });
    expect(accounts.takeEmailCode('a@b.no', 'c3', 2000)).toBe(false); // another email's
    expect(accounts.takeEmailCode('a@b.no', 'c1', 2000)).toBe(true); // the older one works too
    expect(accounts.takeEmailCode('a@b.no', 'c2', 2000)).toBe(false);
    expect(accounts.takeEmailLink('l2', 2000)).toBeNull();
    expect(accounts.takeEmailLink('l3', 2000)).toBe('x@b.no');
    expect(accounts.takeEmailLink('l3', 2000)).toBeNull();

    send('l4', 'a@b.no', 'c4');
    expect(accounts.takeEmailCode('a@b.no', 'c4', CODE_MS)).toBe(false); // ended
    send('l5', 'a@b.no', 'c5');
    expect(accounts.takeEmailLink('l5', CODE_MS + 1)).toBeNull();
    expect(accounts.codesSent('a@b.no', '', CODE_MS)).toEqual({ email: 0, ip: 0 });
  });

  it('forgets passwords from before (migration 2), keeping the accounts', () => {
    const db = new NodeDb(new DatabaseSync(':memory:'));
    migrate(db, ACCOUNTS_MIGRATIONS, 1);
    db.prepare(
      "INSERT INTO users (id, email, password, created_at) VALUES ('u1', 'a@b.no', 'pbkdf2…', 5)",
    ).run();
    migrate(db, ACCOUNTS_MIGRATIONS);
    expect(db.prepare('SELECT * FROM users').all()).toEqual([
      { id: 'u1', email: 'a@b.no', created_at: 5, data: null },
    ]);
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

  it('counts recent wrong codes per email', () => {
    for (let i = 0; i < MAX_FAILURES; i++) accounts.recordFailure('A@b.no', 1000 + i);
    expect(accounts.recentFailures('a@b.no', 2000)).toBe(MAX_FAILURES);
    expect(accounts.recentFailures('a@b.no', 1000 + 16 * 60_000)).toBe(0);
    accounts.clearFailures('a@b.no');
    expect(accounts.recentFailures('a@b.no', 2000)).toBe(0);
  });
});

describe('the sign-in email', () => {
  it('has the code and the link, worded for a new account or an existing one', () => {
    const mail = signInMail({
      to: 'a@b.no',
      code: '042817',
      link: 'https://time.example/#signin=abc',
      newAccount: false,
      minutes: 15,
    });
    expect(mail.subject).toBe('042817 is your Time code');
    expect(mail.text).toContain('Your code to sign in to Time:\n\n    042817');
    expect(mail.text).toContain('https://time.example/#signin=abc');
    expect(mail.text).toContain('for 15 minutes');
    expect(mail.html).toContain('href="https://time.example/#signin=abc"');
    const welcome = signInMail({ ...mail, code: '1', link: 'x', newAccount: true, minutes: 15 });
    expect(welcome.text).toContain('Your code to create your Time account');
    expect(welcome.html).toContain('Create my account');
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

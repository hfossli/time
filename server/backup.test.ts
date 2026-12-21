import { existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { dailyBackup } from './backup.ts';
import { migrate, NodeDb, openDatabase } from './db.ts';
import { applyChange, parseChange, snapshot } from './repo.ts';

const temp = () => mkdtempSync(join(tmpdir(), 'time-backup-'));

describe('backups', () => {
  it('copies the database once a day and keeps the newest', () => {
    const dir = temp();
    const db = openDatabase(join(dir, 'time.sqlite'));
    applyChange(
      db,
      parseChange({ upsertProjects: [{ id: 'p1', name: 'Acme', color: '#5e6ad2' }] }),
    );
    const backups = join(dir, 'backups');
    mkdirSync(backups);
    for (const day of ['2026-11-28', '2026-11-29', '2026-11-30'])
      writeFileSync(join(backups, `time-${day}.sqlite`), '');

    const file = dailyBackup(db, backups, new Date(2026, 11, 2), 3);
    expect(file).toBe(join(backups, 'time-2026-12-02.sqlite'));
    expect(dailyBackup(db, backups, new Date(2026, 11, 2), 3)).toBeNull(); // once a day
    expect(readdirSync(backups).sort()).toEqual([
      'time-2026-11-29.sqlite',
      'time-2026-11-30.sqlite',
      'time-2026-12-02.sqlite',
    ]);
    expect(snapshot(openDatabase(file!)).projects.map((p) => p.name)).toEqual(['Acme']);
  });

  it('copies an existing database before migrating it', () => {
    const dir = temp();
    const file = join(dir, 'time.sqlite');
    const old = new NodeDb(new DatabaseSync(file));
    migrate(old, 5);
    old.close();
    openDatabase(file).close();
    const copies = readdirSync(join(dir, 'backups'));
    expect(copies).toEqual([expect.stringMatching(/^time-before-v6-\d+\.sqlite$/)]);
    expect(existsSync(join(dir, 'backups', copies[0]))).toBe(true);
  });
});

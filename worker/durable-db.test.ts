import { describe, expect, it } from 'vitest';
import { positional, withoutComments } from './durable-db.ts';

describe('Durable Object SQL', () => {
  it('turns named parameters into ? in order, leaving quoted text alone', () => {
    expect(positional('SELECT * FROM t WHERE a = :from AND b < :to OR c > :from')).toEqual({
      text: 'SELECT * FROM t WHERE a = ? AND b < ? OR c > ?',
      names: ['from', 'to', 'from'],
    });
    expect(
      positional("SELECT date(:x / 1000, 'unixepoch'), ':nope', 'it''s :no' -- :neither"),
    ).toEqual({
      text: "SELECT date(? / 1000, 'unixepoch'), ':nope', 'it''s :no' -- :neither",
      names: ['x'],
    });
    expect(positional('SELECT * FROM t WHERE id = ?')).toEqual({
      text: 'SELECT * FROM t WHERE id = ?',
      names: null,
    });
  });

  it('drops comments, keeping quoted text', () => {
    expect(
      withoutComments("ALTER TABLE t ADD c TEXT DEFAULT 'a--b'; -- why\nSELECT 1; -- the end\n  "),
    ).toBe("ALTER TABLE t ADD c TEXT DEFAULT 'a--b'; \nSELECT 1; \n  ");
  });
});

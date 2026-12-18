import { describe, expect, it } from 'vitest';
import { THEMES, type Theme, isTheme, nextTheme } from './theme.ts';

describe('nextTheme', () => {
  it('steps dark → light → green → dark', () => {
    expect(nextTheme('dark')).toBe('light');
    expect(nextTheme('light')).toBe('green');
    expect(nextTheme('green')).toBe('dark');
  });

  it('visits every theme once per round', () => {
    let t: Theme = THEMES[0];
    const seen = new Set<string>();
    for (let i = 0; i < THEMES.length; i++) {
      seen.add(t);
      t = nextTheme(t);
    }
    expect([...seen].sort()).toEqual([...THEMES].sort());
    expect(t).toBe(THEMES[0]);
  });
});

describe('isTheme', () => {
  it('accepts the known themes only', () => {
    expect(isTheme('green')).toBe(true);
    expect(isTheme('blue')).toBe(false);
    expect(isTheme(undefined)).toBe(false);
  });
});

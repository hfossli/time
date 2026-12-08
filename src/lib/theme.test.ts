import { describe, expect, it } from 'vitest';
import { nextTheme, parseTheme } from './theme.ts';

describe('theme', () => {
  it('cycles dark, light, pink', () => {
    expect(nextTheme('dark')).toBe('light');
    expect(nextTheme('light')).toBe('pink');
    expect(nextTheme('pink')).toBe('dark');
  });
  it('parses only known themes', () => {
    expect(parseTheme('pink')).toBe('pink');
    expect(parseTheme('green')).toBeUndefined();
  });
});

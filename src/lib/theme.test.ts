import { describe, expect, it } from 'vitest';
import { initialTheme, isTheme, THEMES } from './theme.ts';

describe('themes', () => {
  it('offers dark, light and green', () => {
    expect(THEMES).toEqual(['dark', 'light', 'green']);
  });

  it('recognizes only known themes', () => {
    expect(isTheme('green')).toBe(true);
    expect(isTheme('blue')).toBe(false);
    expect(isTheme(undefined)).toBe(false);
  });

  it('keeps a saved theme, otherwise follows the system', () => {
    expect(initialTheme('green', true)).toBe('green');
    expect(initialTheme(undefined, true)).toBe('light');
    expect(initialTheme(undefined, false)).toBe('dark');
    expect(initialTheme('sepia', false)).toBe('dark');
  });
});

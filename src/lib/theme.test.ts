import { describe, expect, it } from 'vitest';
import { isTheme, loveHearts, nextTheme, THEMES } from './theme.ts';

describe('nextTheme', () => {
  it('cycles dark → light → pink → dark', () => {
    expect(nextTheme('dark')).toBe('light');
    expect(nextTheme('light')).toBe('pink');
    expect(nextTheme('pink')).toBe('dark');
  });
});

describe('isTheme', () => {
  it('accepts the known themes only', () => {
    for (const t of THEMES) expect(isTheme(t)).toBe(true);
    expect(isTheme('purple')).toBe(false);
    expect(isTheme(undefined)).toBe(false);
  });
});

describe('loveHearts', () => {
  const hearts = loveHearts(16);

  it('is the same on every call', () => {
    expect(loveHearts(16)).toEqual(hearts);
  });

  it('spreads the hearts across the width, in order', () => {
    expect(hearts).toHaveLength(16);
    hearts.forEach((h, i) => {
      expect(h.left).toBeGreaterThanOrEqual((i / 16) * 100);
      expect(h.left).toBeLessThanOrEqual(((i + 1) / 16) * 100);
    });
  });

  it('keeps sizes, speeds and opacity gentle', () => {
    for (const h of hearts) {
      expect(h.rest).toBeGreaterThanOrEqual(5);
      expect(h.rest).toBeLessThanOrEqual(90);
      expect(h.size).toBeGreaterThanOrEqual(10);
      expect(h.size).toBeLessThanOrEqual(26);
      expect(h.duration).toBeGreaterThanOrEqual(16);
      expect(h.delay).toBeLessThanOrEqual(0);
      expect(-h.delay).toBeLessThanOrEqual(h.duration);
      expect(h.opacity).toBeLessThanOrEqual(0.4);
    }
  });
});

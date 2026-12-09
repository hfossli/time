import { describe, expect, it } from 'vitest';
import { ja } from '../i18n/ja.ts';
import { fill, storedLanguage, t, translate } from './i18n.ts';

const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('i18n', () => {
  it('fills placeholders', () => {
    expect(fill('{n} entries in {month}', { n: 3, month: 'May' })).toBe('3 entries in May');
    expect(fill('{missing} stays', {})).toBe('{missing} stays');
  });

  it('translates, falling back to the English', () => {
    const dict = { '{n} entries': '{n} 件' };
    expect(translate(dict, '{n} entries', { n: 2 })).toBe('2 件');
    expect(translate(dict, 'Untranslated', {})).toBe('Untranslated');
  });

  it('is English outside the browser', () => {
    expect(storedLanguage(undefined)).toBe('en');
    expect(t('Today')).toBe('Today');
  });

  it('is Japanese unless English was picked', () => {
    expect(storedLanguage({ getItem: () => null })).toBe('ja');
    expect(storedLanguage({ getItem: () => 'en' })).toBe('en');
    expect(storedLanguage({ getItem: () => 'ja' })).toBe('ja');
  });

  it('has Japanese with the same placeholders as the English', () => {
    for (const [en, jp] of Object.entries(ja)) {
      expect({ en, placeholders: placeholders(jp) }).toEqual({
        en,
        placeholders: placeholders(en),
      });
      expect({ en, empty: jp.trim() === '' }).toEqual({ en, empty: false });
    }
  });
});

describe('the Japanese dictionary', () => {
  it('has every text the app passes to t()', async () => {
    const { readFileSync, globSync } = await import('node:fs');
    const files = globSync('src/**/*.{ts,tsx}').filter(
      (f) => !f.endsWith('.test.ts') && !f.endsWith('lib/i18n.ts'),
    );
    const missing: string[] = [];
    for (const file of files) {
      const source = readFileSync(file, 'utf8');
      for (const m of source.matchAll(/\bt\(\s*(?:'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)")/g)) {
        const text = (m[1] ?? m[2]).replace(/\\(.)/g, '$1');
        if (!(text in ja)) missing.push(`${file}: ${text}`);
      }
    }
    expect(missing).toEqual([]);
  });
});

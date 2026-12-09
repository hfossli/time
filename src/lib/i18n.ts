/**
 * Language (ADR 0022). The UI is written in English; `t('English text')` looks the text up in the
 * dictionary of the chosen Language and falls back to the English. `{name}` placeholders are filled
 * from `vars`. The Language is read once, when the app loads: switching reloads the page, so module
 * constants and formatters made at import time are in the right language too.
 */

import { ja } from '../i18n/ja.ts';

export type Language = 'en' | 'ja';

export const LANGUAGES: { id: Language; name: string }[] = [
  { id: 'ja', name: '日本語' },
  { id: 'en', name: 'English' },
];

export const LANGUAGE_KEY = 'time.lang';

/** Japanese unless English was picked. Outside a browser (unit tests, server) it's English. */
export function storedLanguage(storage: Pick<Storage, 'getItem'> | undefined): Language {
  if (!storage) return 'en';
  try {
    return storage.getItem(LANGUAGE_KEY) === 'en' ? 'en' : 'ja';
  } catch {
    return 'ja';
  }
}

const browserStorage = typeof window === 'undefined' ? undefined : window.localStorage;

export const language: Language = storedLanguage(browserStorage);

/** The locale for `Intl` formatters: Japanese, or the browser's own for English. */
export const locale: string | undefined = language === 'ja' ? 'ja-JP' : undefined;

export type Dictionary = Record<string, string>;

const dictionaries: Record<Language, Dictionary> = { en: {}, ja };

export type Vars = Record<string, string | number>;

/** Fills `{name}` placeholders. */
export function fill(text: string, vars?: Vars): string {
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (m, name: string) =>
    name in vars ? String(vars[name]) : m,
  );
}

/** `text` in `dictionary` (or as is), with its placeholders filled. */
export function translate(dictionary: Dictionary, text: string, vars?: Vars): string {
  return fill(dictionary[text] ?? text, vars);
}

/** The English `text` in the current Language. */
export function t(text: string, vars?: Vars): string {
  return translate(dictionaries[language], text, vars);
}

/** Saves the Language and reloads the app in it. */
export function setLanguage(lang: Language): void {
  localStorage.setItem(LANGUAGE_KEY, lang);
  location.reload();
}

# 0022 — The UI is in Japanese, with English a click away

- Status: accepted
- Date: 2026-12-09

## Context

TIM-6: "Translate the whole app to Japanese". The UI text was English, written inline in the
components, with dates and numbers formatted in the browser's locale.

## Decision

- **English stays the source.** Components keep their English text and wrap it in `t('English text')`
  (`src/lib/i18n.ts`). The Japanese is a **Dictionary** keyed by the English, one file per part of
  the app (`src/i18n/ja/*.ts`, merged in `src/i18n/ja.ts`). Text not in the Dictionary shows in
  English. `{name}` placeholders are filled from `t(text, vars)`; sentences are whole keys with
  placeholders, never translated fragments glued together, since Japanese word order differs.
- **Japanese is the default Language**; English is picked with the Language switch (the sidebar
  footer, next to the theme toggle, and the command palette). The choice is kept in `localStorage`
  (`time.lang`), separate from the other preferences so `src/lib/i18n.ts` can read it without the store.
- **The Language is fixed per page load**: switching saves and reloads. So module-level labels and
  `Intl` formatters made at import time are simply in the right language, and nothing has to
  re-render on a switch.
- **`Intl` uses the app's `locale`** (`ja-JP` in Japanese, the browser's locale in English):
  `dateFormat` defaults to it and every other formatter passes it.
- **No library.** A lookup table and a placeholder filler are all that's needed for two languages;
  plurals are chosen in the code (`n === 1 ? t('{n} entry') : t('{n} entries')`), Japanese has none.
- A unit test reads every `t('…')` call in `src/` and fails if its text has no Japanese, and checks
  that each translation has the same placeholders as the English. Therefore `t()` is only ever called
  with a string literal.
- The quick entry also understands Japanese (`メモ:`, `8時間`, `30分`, `請求`, …) in either Language.
- Server error messages (calendar feeds) stay English on the wire and are translated on the client.
- Outside the browser (unit tests, server) the Language is English, so the tests read English.
  The e2e tests pin English (`open(page, view, theme, lang = 'en')`); screenshots include Japanese.

## Consequences

- New UI text must go through `t()` and get a Japanese entry, or the unit test fails.
- Entry labels in the change log are stored in the Language they were made in.

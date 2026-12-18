/** The color themes, in the order the sidebar's theme button steps through them. */
export const THEMES = ['dark', 'light', 'green'] as const;
export type Theme = (typeof THEMES)[number];

export const THEME_LABELS: Record<Theme, string> = { dark: 'Dark', light: 'Light', green: 'Green' };

export const isTheme = (value: unknown): value is Theme =>
  (THEMES as readonly unknown[]).includes(value);

/** The theme after this one (wrapping around); anything unknown starts over at dark. */
export function nextTheme(theme: Theme): Theme {
  const i = THEMES.indexOf(theme);
  return THEMES[(i + 1) % THEMES.length] ?? 'dark';
}

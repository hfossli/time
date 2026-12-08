/** The app's color Themes, in the order the picker shows them. */
export const THEMES = ['dark', 'light', 'green'] as const;
export type Theme = (typeof THEMES)[number];

export const THEME_LABELS: Record<Theme, string> = {
  dark: 'Dark',
  light: 'Light',
  green: 'Green',
};

export function isTheme(value: unknown): value is Theme {
  return typeof value === 'string' && (THEMES as readonly string[]).includes(value);
}

/** The saved Theme if it is still one we know, else the system preference (light or dark). */
export function initialTheme(saved: unknown, prefersLight: boolean): Theme {
  if (isTheme(saved)) return saved;
  return prefersLight ? 'light' : 'dark';
}

export type Theme = 'dark' | 'light' | 'pink';

export const THEMES: readonly Theme[] = ['dark', 'light', 'pink'];

/** The theme after this one: dark → light → pink → dark. */
export function nextTheme(theme: Theme): Theme {
  return THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length]!;
}

/** A saved theme, or undefined when it is not one we know. */
export function parseTheme(value: unknown): Theme | undefined {
  return THEMES.find((t) => t === value);
}

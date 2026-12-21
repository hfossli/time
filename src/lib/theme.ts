/** The app's looks, in the order the theme button cycles through them. */
export const THEMES = ['dark', 'light', 'pink'] as const;
export type Theme = (typeof THEMES)[number];

export const isTheme = (value: unknown): value is Theme =>
  (THEMES as readonly unknown[]).includes(value);

/** The theme after `theme` (wraps around to the first). */
export const nextTheme = (theme: Theme): Theme =>
  THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length];

/** One of the Pink theme's floating hearts. Positions in % of the window, times in seconds. */
export interface Heart {
  left: number;
  /** Where it rests when nothing moves (reduced motion, screenshots): % from the top. */
  rest: number;
  size: number;
  duration: number;
  delay: number;
  drift: number;
  opacity: number;
}

/**
 * The Pink theme's Love Hearts: spread evenly across the width, with sizes, speeds and sway
 * that vary but are the same on every load (a small deterministic generator, not Math.random).
 */
export function loveHearts(count: number): Heart[] {
  let seed = 0x2f6b;
  const rand = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };
  return Array.from({ length: count }, (_, i) => {
    const duration = 16 + rand() * 14;
    return {
      left: round(((i + 0.2 + rand() * 0.6) / count) * 100),
      rest: round(5 + rand() * 85),
      size: round(10 + rand() * 16),
      duration: round(duration),
      // Negative, so the sky is already full of hearts on the first frame.
      delay: round(-rand() * duration),
      drift: round((rand() - 0.5) * 60),
      opacity: round(0.18 + rand() * 0.22),
    };
  });
}

const round = (n: number) => Math.round(n * 100) / 100;

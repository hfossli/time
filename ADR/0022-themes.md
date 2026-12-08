# 0022 — Themes: dark, light and green, picked from swatches

- Status: accepted
- Date: 2026-12-08

## Context

The app had a dark and a light theme and one button that toggled between them. TIM-3 asks for a
third, green, Theme. A toggle doesn't scale to three: you can't see what the next click gives you.

## Decision

- Themes are a list (`THEMES` in `src/lib/theme.ts`): `dark`, `light`, `green`. A saved Theme that is
  no longer known falls back to the system preference (`initialTheme`).
- Green is a dark theme in deep greens with a green accent (`color-scheme: dark`). It only overrides
  design tokens — `[data-theme='green']` blocks next to the dark and light ones in `app.css` — so new
  styles keep working in every Theme as long as they use the tokens.
- The sidebar's toggle button becomes a **Theme picker**: one swatch per Theme (a radio group), the
  chosen one ringed. The command palette offers "Switch to … theme" for the other Themes.
- Screenshots cover the main views in all three Themes.

## Consequences

Adding a Theme is a token block in `app.css` plus an entry in `THEMES` and `THEME_LABELS`. Colors
written outside the tokens (the logo gradient) need a per-Theme override.

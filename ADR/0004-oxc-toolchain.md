# 0004 — Oxc-based toolchain: Vite 8, oxlint, oxfmt, TypeScript 7

- Status: accepted
- Date: 2026-12-01

## Decision

- **Vite 8** (Rolldown bundler, Oxc transforms) for dev server and build; `@vitejs/plugin-react` for
  React Fast Refresh.
- **oxlint** for linting, with the `typescript`, `unicorn`, `oxc`, `react` and `vitest` plugins and
  `--deny-warnings`. Its React Compiler-style rules (purity, refs in render, setState in effects) are
  treated as design guidance: fix the code rather than disabling the rule.
- **oxfmt** for formatting (`printWidth: 100`, single quotes).
- **TypeScript 7** (`tsc --noEmit`) for type checking only, with `erasableSyntaxOnly` so Node can run
  server files without a build and explicit `.ts` import extensions.
- **Vitest** for unit tests (time zone pinned to Europe/Oslo to exercise DST) and **Playwright** for e2e
  against the production build.

## Consequences

Fast feedback: lint + format of the whole repo runs in milliseconds; `pnpm check` is the gate.

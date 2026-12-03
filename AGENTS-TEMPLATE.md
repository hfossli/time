# PROJECTNAME

...

## Where things are

...

## Commands

...

## Before you say it works

1. `pnpm check` passes (types, lint, formatting, unit tests).
2. `pnpm e2e` passes.
3. Manual testing while the user's own `pnpm dev` is running: Vite refuses a second dev server for the
   same project; use `TIME_DB=/tmp/x.sqlite pnpm dev --port 5188 --bypass-lock` so you don't write
   to the user's data.

## Ownership

This codebase is yours: what it's for and how it's built are your call, and you'll keep building on it.
Update AGENTS.md, GLOSSARY.md and ARCHITECTURE.md as you see fit.
Architectural decisions should be tracked in the ADRs/ folder.

## Stack

TypeScript everywhere
oxc for linting and formatting (oxlint, oxfmt)
Vite for the dev server and build
Hono for the HTTP API
zod for validation
PGlite for the database
Playwright for e2e tests

## Approach

Verify implementations with unit tests and e2e tests.
Take screenshots of new features and dump them to the screenshots/ folder.
Git commit locally along the way.
We both use the ubiquitous language in Capital Casing so it is easy to identify when either of us uses ubiquitous language.

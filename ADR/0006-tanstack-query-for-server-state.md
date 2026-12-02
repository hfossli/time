# 0006 — TanStack Query for server state, keeping one undoable write path

- Status: accepted (amends 0002: the cache and the queue now live in TanStack Query)
- Date: 2026-12-01

## Context

The client had a hand-written external store, fetch-on-load, refresh-on-visibility and an ordered
promise-chain outbox. TanStack Query provides caching, refetch on focus, loading/error state and
serialized mutations. We still need optimistic updates that are instant (drag, paste), strictly ordered,
and undoable as a unit.

## Decision

- One query, `['snapshot']`, holds projects, entries and notes as `Map`s (`structuralSharing: false`).
  Components read it via `useData(selector)` → `useQuery({ ...snapshotQuery, select })`.
- Writes keep the `Change` abstraction from ADR 0002. `commit()` synchronously computes the inverse,
  writes the new state with `setQueryData`, and starts a `['change']` mutation through a
  `MutationObserver`. Mutation defaults set `scope: { id: 'change' }`, so changes run serially in order.
- When the last pending change settles, the snapshot is invalidated (not awaited, so the mutation is no
  longer pending when the refetch result arrives).
- `queryFn` discards a result if a local change happened while it was in flight or changes are still
  pending — a stale refetch must never overwrite optimistic state. Window-focus refetch is disabled while
  changes are pending.
- Errors: toast, clear undo/redo (it may no longer apply), refetch.

## Consequences

- Views get loading/error states and focus refetching from the library.
- `useMutation` is not used directly in components; everything goes through `commit()` so undo works
  for every kind of change.

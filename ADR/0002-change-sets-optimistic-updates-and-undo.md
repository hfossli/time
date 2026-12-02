# 0002 — One write path: change sets, optimistic updates, undo by inverse

- Status: accepted
- Date: 2026-12-01

## Context

The table can change hundreds of rows in one paste; the calendar changes entries on every drag. Both
need to feel instant, be atomic, and be undoable (a bad paste must be one ⌘Z away).

## Decision

- Every mutation is a `Change` = `{ upsertProjects, deleteEntries, upsertEntries, deleteProjects }`,
  sent to `POST /api/change` and applied in one transaction, in exactly that order.
- The client generates ids (UUIDs), applies the change to its in-memory state immediately, and queues the
  request in an ordered outbox. Responses are not merged back.
- Before applying, the client computes the **inverse** change from the current state and pushes it on the
  undo stack. Undo commits the inverse (recording _its_ inverse for redo).
- The fixed application order makes inverses valid too: e.g. the inverse of "stop A, start B" is
  "delete B, upsert A (running)", and deleting before upserting keeps the one-running-timer index happy;
  restoring a deleted project happens before entries that point to it are restored.
- On any server error: toast, clear undo/redo history (it may no longer apply), reload the snapshot.
- The client loads the full snapshot once and re-syncs when the tab becomes visible.

## Consequences

- No partial states: a paste either lands completely or not at all.
- Two tabs editing at once is last-write-wins; acceptable for a single user.
- Loading everything up front is fine for a personal log (thousands of rows). If that ever becomes a
  problem, `GET /api/entries?from&to` already exists for range loading.

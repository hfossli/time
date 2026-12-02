import { hc } from 'hono/client';
import type { AppType } from '../../server/app.ts';
import type { Change, Snapshot } from '../../shared/types.ts';

/** Typed client for the Hono API (types come from server/app.ts, nothing is shared at runtime). */
const client = hc<AppType>('/');

async function unwrap<T>(response: Response): Promise<T> {
  const body = (await response.json().catch(() => null)) as unknown;
  if (!response.ok) {
    const message =
      body && typeof body === 'object' && 'error' in body
        ? String(body.error)
        : response.statusText;
    throw new Error(message);
  }
  return body as T;
}

export const api = {
  snapshot: async () => unwrap<Snapshot>(await client.api.snapshot.$get()),
  change: async (change: Change) =>
    unwrap<Snapshot>(await client.api.change.$post({ json: change })),
};

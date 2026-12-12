import { getRequestListener } from '@hono/node-server';
import type { Plugin, PreviewServer, ViteDevServer } from 'vite';
import { createApp } from './app.ts';
import { openStore } from './databases.ts';

/** Serves /api/* from the Vite dev (and preview) server, so `pnpm dev` is a single process. */
export function timeApi(): Plugin {
  const mount = (server: ViteDevServer | PreviewServer) => {
    const store = openStore();
    const app = createApp(store, { allowReset: process.env.TIME_ALLOW_RESET === '1' });
    // Don't replace Vite's global Request/Response with node-server's lightweight versions.
    const listener = getRequestListener(app.fetch, { overrideGlobalObjects: false });
    server.middlewares.use((req, res, next) => {
      if (req.url?.startsWith('/api/')) void listener(req, res);
      else next();
    });
    server.httpServer?.once('close', () => {
      store.close();
    });
  };
  return {
    name: 'time-api',
    configureServer: mount,
    configurePreviewServer: mount,
  };
}

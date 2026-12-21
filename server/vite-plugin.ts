import { getRequestListener } from '@hono/node-server';
import type { Plugin, PreviewServer, ViteDevServer } from 'vite';
import { createLocalApp, dataDir } from './local.ts';

/** Serves /api/* from the Vite dev (and preview) server, so `pnpm dev` is a single process. */
export function timeApi(): Plugin {
  const mount = (server: ViteDevServer | PreviewServer) => {
    const { app, close } = createLocalApp(dataDir());
    // Don't replace Vite's global Request/Response with node-server's lightweight versions.
    const listener = getRequestListener(app.fetch, { overrideGlobalObjects: false });
    server.middlewares.use((req, res, next) => {
      if (req.url?.startsWith('/api/')) void listener(req, res);
      else next();
    });
    server.httpServer?.once('close', close);
  };
  return {
    name: 'time-api',
    configureServer: mount,
    configurePreviewServer: mount,
  };
}

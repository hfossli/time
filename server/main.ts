/**
 * Production server: the Hono API plus the built client from dist/ (with SPA fallback).
 * Run with `pnpm build && pnpm start`. Node runs this TypeScript file directly (type stripping).
 */
import { existsSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { createApp } from './app.ts';
import { backupDir, scheduleBackups } from './backup.ts';
import { defaultDbPath, openDatabase } from './db.ts';

const PORT = Number(process.env.PORT ?? 4321);
const HOST = process.env.HOST ?? '127.0.0.1';
const DIST = resolve(import.meta.dirname, '../dist');

if (!existsSync(resolve(DIST, 'index.html'))) {
  console.error('dist/ is missing. Run `pnpm build` first.');
  process.exit(1);
}

const dbPath = defaultDbPath();
const db = openDatabase(dbPath);
const stopBackups = scheduleBackups(db, dbPath);
const root = relative(process.cwd(), DIST) || '.';

const app = new Hono()
  .route('/', createApp(db, { allowReset: process.env.TIME_ALLOW_RESET === '1' }))
  .use(
    '/assets/*',
    serveStatic({
      root,
      onFound: (_path, c) => c.header('cache-control', 'public, max-age=31536000, immutable'),
    }),
  )
  .use('*', serveStatic({ root }))
  .get('*', serveStatic({ root, path: 'index.html' }));

const server = serve({ fetch: app.fetch, port: PORT, hostname: HOST }, () => {
  console.log(`Time is running at http://${HOST}:${PORT}  (db: ${dbPath})`);
  if (dbPath !== ':memory:') console.log(`Daily backups: ${backupDir(dbPath)}`);
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    server.close();
    stopBackups();
    db.close();
    process.exit(0);
  });
}

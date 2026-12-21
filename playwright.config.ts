import { defineConfig, devices } from '@playwright/test';

const PORT = 5199;
/** Signed in as the e2e account (e2e/auth.setup.ts). */
export const STORAGE_STATE = 'e2e/.auth/state.json';

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: false,
  workers: 1,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    ...devices['Desktop Chrome'],
    // `localhost`, not 127.0.0.1: passkeys need a host name.
    baseURL: `http://localhost:${PORT}`,
    viewport: { width: 1440, height: 900 },
    locale: 'en-GB',
    timezoneId: 'Europe/Oslo',
    permissions: ['clipboard-read', 'clipboard-write'],
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'setup', testMatch: /auth\.setup\.ts/ },
    {
      name: 'app',
      testIgnore: /auth\.setup\.ts/,
      dependencies: ['setup'],
      use: { storageState: STORAGE_STATE },
    },
  ],
  webServer: {
    // Run against the production build: same server code path users get from `pnpm start`.
    // E2E_SERVER runs another one instead, e.g. the Cloudflare Worker (`wrangler dev`).
    command: process.env.E2E_SERVER ?? 'pnpm build && node server/main.ts',
    url: `http://localhost:${PORT}/api/health`,
    reuseExistingServer: false,
    timeout: 180_000,
    env: {
      PORT: String(PORT),
      HOST: 'localhost',
      TIME_DATA: ':memory:',
      TIME_ALLOW_RESET: '1',
      TIME_TEST_MAIL: '1',
    },
  },
});

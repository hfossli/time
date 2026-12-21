import { defineConfig } from 'vitest/config';

// Date logic is tested in a fixed time zone with daylight saving time, inherited by the workers.
process.env.TZ = 'Europe/Oslo';

// Kept separate from vite.config.ts so unit tests never open the real database.
export default defineConfig({
  test: {
    include: [
      'src/**/*.test.ts',
      'server/**/*.test.ts',
      'shared/**/*.test.ts',
      'worker/**/*.test.ts',
    ],
    environment: 'node',
  },
});

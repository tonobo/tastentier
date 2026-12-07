import { defineConfig } from 'vitest/config';

// End-to-end tests: real built server, real PostgreSQL, system Chromium with Web MIDI and the
// MIDI keyboard emulator on snd-virmidi. Run with `npm run test:e2e`.
export default defineConfig({
  test: {
    include: ['tests/e2e/**/*.e2e.ts'],
    testTimeout: 120_000,
    hookTimeout: 120_000,
    fileParallelism: false,
    sequence: { concurrent: false },
    retry: 0,
    pool: 'forks',
  },
});

import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['server/**/*.test.ts', 'shared/**/*.test.ts', 'web/**/*.test.ts'],
    exclude: ['tests/**', 'node_modules/**'],
    environment: 'node',
    // The first test in each worker starts an in-process Postgres (PGlite), which takes a few seconds.
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});

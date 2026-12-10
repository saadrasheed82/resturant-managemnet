import { defineConfig, devices } from '@playwright/test';

// End-to-end tests run against their own database, reset to the demo data on each run.
const env = {
  PORT: '3100',
  DATABASE_PATH: './data/e2e.db',
  SESSION_SECRET: 'e2e-secret-not-for-production',
  DEMO_MODE: 'true',
  NODE_ENV: 'test',
};

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: false,
  workers: 1,
  use: { baseURL: 'http://localhost:5174', trace: 'retain-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], channel: 'chrome' } }],
  webServer: [
    {
      command: 'npx tsx server/db/seed-cli.ts && npx tsx server/index.ts',
      url: 'http://localhost:3100/api/health',
      env,
      reuseExistingServer: false,
    },
    {
      command: 'npx vite --port 5174 --strictPort',
      url: 'http://localhost:5174',
      env: { PORT: '3100' },
      reuseExistingServer: false,
    },
  ],
});

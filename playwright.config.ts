import { defineConfig, devices } from '@playwright/test';

// End-to-end tests run against their own database, reset to the demo data on each run.
const env = {
  PORT: '3100',
  // A local PGlite database, never the Supabase one: e2e tests reset the data constantly.
  DATABASE_URL: './data/e2e-pg',
  // Offline and deterministic: no Supabase Realtime, so screens use their 3-second polling.
  SUPABASE_URL: '',
  SUPABASE_ANON_KEY: '',
  SESSION_SECRET: 'e2e-secret-not-for-production',
  DEMO_MODE: 'true',
  NODE_ENV: 'test',
  // The suite logs in many times a minute from one machine; real servers keep the default of 10.
  LOGIN_LIMIT_PER_MINUTE: '1000',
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
      command: 'npx vite --port 5174 --strictPort --bypass-lock', // may run beside your own npm run dev
      url: 'http://localhost:5174',
      env: { PORT: '3100' },
      reuseExistingServer: false,
    },
  ],
});

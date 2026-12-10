// Shared test setup: an app on a fresh in-memory database filled with the demo data.
import { buildApp } from '../app.js';
import { loadEnv } from '../env.js';
import { openDb } from '../db/client.js';
import { seedDemo, DEMO_PASSWORD } from '../db/seed.js';

export async function testApp(overrides: Record<string, string> = {}) {
  const db = openDb(':memory:');
  seedDemo(db);
  const env = loadEnv({
    NODE_ENV: 'test',
    SESSION_SECRET: 'test-secret-1234567890',
    DEMO_MODE: 'true',
    ...overrides,
  });
  const app = await buildApp(env, db);
  return { app, db };
}

type App = Awaited<ReturnType<typeof testApp>>['app'];

/** Log in as a demo account and return the cookie header to send with later requests. */
export async function loginAs(app: App, username: string): Promise<string> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { username, password: DEMO_PASSWORD },
  });
  if (res.statusCode !== 200) throw new Error(`login ${username} failed: ${res.body}`);
  const c = res.cookies.find((x) => x.name === 'sid');
  if (!c) throw new Error('no session cookie');
  return `sid=${c.value}`;
}

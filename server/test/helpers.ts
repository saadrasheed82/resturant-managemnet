// Shared test setup: an app on a fresh in-memory database filled with the demo data.
import type { PGlite } from '@electric-sql/pglite';
import { buildApp, type AppOptions } from '../app.js';
import { loadEnv } from '../env.js';
import { openDb, type Db } from '../db/client.js';
import { wrapPglite } from '../db/pglite.js';
import { seedDemo, DEMO_PASSWORD } from '../db/seed.js';

// Starting Postgres (PGlite) and migrating takes seconds; cloning a ready one takes a fraction of
// that. Each test worker builds the templates once and every test gets its own private copy.
let emptyTemplate: Promise<Db> | undefined;
let seededTemplate: Promise<Db> | undefined;

/** A private in-memory database: migrated, and with the demo data unless `seeded` is false. */
export async function testDb(seeded = true): Promise<Db> {
  if (seeded) {
    seededTemplate ??= openDb('memory://').then(async (db) => {
      await seedDemo(db);
      return db;
    });
  } else {
    emptyTemplate ??= openDb('memory://');
  }
  const template = await (seeded ? seededTemplate : emptyTemplate)!;
  const client = (template as unknown as { $client: PGlite }).$client;
  return wrapPglite((await client.clone()) as PGlite);
}

export async function testApp(overrides: Record<string, string> = {}, opts: AppOptions = {}) {
  const db = await testDb();
  const env = loadEnv({
    NODE_ENV: 'test',
    SESSION_SECRET: 'test-secret-1234567890',
    DEMO_MODE: 'true',
    // Never take these from a developer's .env: tests must not talk to Supabase.
    SUPABASE_URL: '',
    SUPABASE_ANON_KEY: '',
    CRON_SECRET: '',
    ...overrides,
  });
  const app = await buildApp(env, db, opts);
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

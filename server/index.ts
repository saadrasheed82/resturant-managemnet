import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnv } from './env.js';
import { buildApp } from './app.js';
import { openDb } from './db/client.js';
import { isEmpty, seedDemo } from './db/seed.js';
import { scheduleBackups } from './db/backup.js';

const env = loadEnv();
const db = openDb(env.DATABASE_PATH);
if (env.DEMO_MODE && isEmpty(db)) {
  seedDemo(db); // a fresh demo install is ready to use straight away (FR-70)
}
const webRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../dist/web');
const app = await buildApp(env, db, { webRoot });
if (env.NODE_ENV !== 'test') scheduleBackups(db, env.DATABASE_PATH, app.log); // NFR-9
await app.listen({ port: env.PORT, host: '0.0.0.0' });

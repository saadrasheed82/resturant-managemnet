import { loadEnv } from './env.js';
import { buildApp } from './app.js';
import { openDb } from './db/client.js';
import { isEmpty, seedDemo } from './db/seed.js';

const env = loadEnv();
const db = openDb(env.DATABASE_PATH);
if (env.DEMO_MODE && isEmpty(db)) {
  seedDemo(db); // a fresh demo install is ready to use straight away (FR-70)
}
const app = await buildApp(env, db);
await app.listen({ port: env.PORT, host: '0.0.0.0' });

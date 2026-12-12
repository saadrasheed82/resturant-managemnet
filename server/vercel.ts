// Vercel Function entry (D-15): every /api request runs the same Fastify app. The app (and its
// database connections) is built once per function instance and reused by later requests.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { loadEnv } from './env.js';
import { openDb } from './db/client.js';
import { buildApp } from './app.js';

let ready: ReturnType<typeof start> | undefined;

async function start() {
  const env = loadEnv();
  // Migrations already ran during the build. A few connections per instance: Supabase's
  // transaction pooler (port 6543) shares the real ones between all instances.
  const db = await openDb(env.DATABASE_URL, { migrate: false, maxConnections: 3 });
  const app = await buildApp(env, db);
  await app.ready();
  return app;
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  ready ??= start().catch((err: unknown) => {
    ready = undefined; // try again on the next request
    throw err;
  });
  try {
    const app = await ready;
    app.server.emit('request', req, res);
  } catch (err) {
    console.error(err);
    res.statusCode = 500;
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ error: { code: 'SERVER_ERROR', message: 'The server could not start.' } }));
  }
}

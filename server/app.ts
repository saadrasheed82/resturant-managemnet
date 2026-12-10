import Fastify from 'fastify';
import type { Env } from './env.js';
import type { Db } from './db/client.js';

export async function buildApp(env: Env, db: Db) {
  const app = Fastify({ logger: env.NODE_ENV !== 'test' });

  app.decorate('db', db);
  app.addHook('onClose', async () => db.$client.close());

  app.get('/api/health', async () => ({ ok: true }));

  return app;
}

declare module 'fastify' {
  interface FastifyInstance {
    db: Db;
  }
}

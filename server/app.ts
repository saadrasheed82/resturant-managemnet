import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import type { Env } from './env.js';
import type { Db } from './db/client.js';
import { registerErrorHandler } from './lib/errors.js';
import { authRoutes } from './routes/auth.js';

export async function buildApp(env: Env, db: Db) {
  const app = Fastify({ logger: env.NODE_ENV !== 'test', trustProxy: env.NODE_ENV === 'production' });

  app.decorate('db', db);
  app.addHook('onClose', async () => db.$client.close());

  registerErrorHandler(app);
  await app.register(helmet);
  await app.register(cookie, { secret: env.SESSION_SECRET });
  // Off by default; routes opt in with config.rateLimit (logins now, customer actions later).
  await app.register(rateLimit, { global: false });

  app.get('/api/health', async () => ({ ok: true }));
  await app.register(authRoutes, { demoMode: env.DEMO_MODE, secureCookies: env.NODE_ENV === 'production' });

  return app;
}

declare module 'fastify' {
  interface FastifyInstance {
    db: Db;
  }
}

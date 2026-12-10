import Fastify from 'fastify';
import type { Env } from './env.js';

export async function buildApp(env: Env) {
  const app = Fastify({ logger: env.NODE_ENV !== 'test' });

  app.get('/api/health', async () => ({ ok: true }));

  return app;
}

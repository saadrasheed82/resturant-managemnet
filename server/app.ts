import { existsSync } from 'node:fs';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import type { Env } from './env.js';
import type { Db } from './db/client.js';
import { registerErrorHandler } from './lib/errors.js';
import { authRoutes } from './routes/auth.js';
import { publicRoutes } from './routes/public.js';
import { staffRoutes } from './routes/staff.js';
import { adminRoutes } from './routes/admin.js';
import { createNotifier, liveRoutes, type Notifier } from './realtime.js';
import { cronRoutes } from './routes/cron.js';

export interface AppOptions {
  /** Folder with the built web app (production). When set, the server also serves the pages. */
  webRoot?: string;
  /** Override how live-update signals are sent (tests record them). */
  notifier?: Notifier;
}

export async function buildApp(env: Env, db: Db, opts: AppOptions = {}) {
  const app = Fastify({ logger: env.NODE_ENV !== 'test', trustProxy: env.NODE_ENV === 'production' });

  app.decorate('db', db);
  app.addHook('onClose', async () => db.$close());

  const webRoot = opts.webRoot && existsSync(opts.webRoot) ? opts.webRoot : undefined;
  registerErrorHandler(app, webRoot !== undefined);
  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        // Logos and menu photos may be hosted elsewhere; scripts stay same-origin only.
        'img-src': ["'self'", 'data:', 'https:'],
        // Live updates come over Supabase Realtime's WebSocket (D-15).
        'connect-src': connectSrc(env),
        // Only behind HTTPS: on a plain-http demo over the restaurant Wi-Fi it would block the app's own files.
        'upgrade-insecure-requests': env.NODE_ENV === 'production' ? [] : null,
      },
    },
  });
  await app.register(cookie, { secret: env.SESSION_SECRET });
  // Off by default; routes opt in with config.rateLimit (logins, customer actions).
  await app.register(rateLimit, { global: false });

  const notify: Notifier = opts.notifier ?? createNotifier(env, app.log);
  app.decorate('notify', notify);

  app.get('/api/health', async () => ({ ok: true }));
  await app.register(authRoutes, {
    demoMode: env.DEMO_MODE,
    secureCookies: env.NODE_ENV === 'production',
    loginsPerMinute: env.LOGIN_LIMIT_PER_MINUTE,
  });
  await app.register(publicRoutes);
  await app.register(staffRoutes);
  await app.register(adminRoutes, { demoMode: env.DEMO_MODE });
  await app.register(liveRoutes, { env });
  await app.register(cronRoutes, { env });

  if (webRoot) {
    await app.register(fastifyStatic, { root: webRoot, wildcard: false });
  }

  return app;
}

/** CSP connect-src: the app's own API plus Supabase Realtime, when configured. */
export function connectSrc(env: Pick<Env, 'SUPABASE_URL'>): string[] {
  const src = ["'self'"];
  if (env.SUPABASE_URL) {
    const host = new URL(env.SUPABASE_URL).host;
    src.push(`https://${host}`, `wss://${host}`);
  }
  return src;
}

declare module 'fastify' {
  interface FastifyInstance {
    db: Db;
    notify: Notifier;
  }
}

// Live updates (FR-6, NFR-7, D-7, D-15). The server only says "something changed"; screens re-fetch
// over HTTP. The signal travels through Supabase Realtime broadcast, because the app runs as Vercel
// Functions, which cannot hold WebSocket connections themselves.
//
// Channel names are HMACs of the session secret, so only clients the server has checked learn them:
// staff screens (valid session cookie) get the staff channel, a phone (valid device key) gets its
// table's channel, and everyone gets the "all" channel. Messages carry no data, only a scope, so a
// leaked channel name lets someone at most trigger harmless re-fetches.
//
// Without SUPABASE_URL / SUPABASE_ANON_KEY (tests, offline dev) nothing is sent and screens fall
// back to polling every few seconds (see web/src/lib/live.ts).
import { createHmac } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Env } from './env.js';
import { findSessionStaff } from './auth/sessions.js';
import { sessionToken } from './auth/guard.js';
import { findDevice } from './services/devices.js';
import { unauthorized } from './lib/errors.js';

export type ChangeScope = 'orders' | 'calls' | 'menu' | 'tables' | 'settings' | 'all';

export interface Notifier {
  /** Tell staff screens (and the table's phones, if a table is given) to re-fetch. */
  changed(scope: ChangeScope, tableId?: number | null): Promise<void>;
  /** Tell every connected screen, staff and customers, to re-fetch. */
  everyone(scope: ChangeScope): Promise<void>;
}

export const silentNotifier: Notifier = { async changed() {}, async everyone() {} };

export interface LiveConfig {
  /** null when live updates are off: the client polls instead. */
  realtime: { url: string; key: string; channels: string[] } | null;
}

export class Channels {
  constructor(private readonly secret: string) {}
  private name(kind: string): string {
    return `rm-${kind}-${createHmac('sha256', this.secret).update(`live:${kind}`).digest('hex').slice(0, 24)}`;
  }
  get staff() {
    return this.name('staff');
  }
  get all() {
    return this.name('all');
  }
  table(tableId: number) {
    return this.name(`table-${tableId}`);
  }
}

type Fetch = typeof fetch;

/** Sends broadcasts with Supabase Realtime's REST endpoint. Failures are logged, never thrown. */
export function supabaseNotifier(
  opts: { url: string; key: string; secret: string },
  log: { warn: (o: unknown, msg?: string) => void },
  fetchImpl: Fetch = fetch,
): Notifier {
  const ch = new Channels(opts.secret);
  const send = async (topics: string[], scope: ChangeScope) => {
    try {
      const res = await fetchImpl(`${opts.url}/realtime/v1/api/broadcast`, {
        method: 'POST',
        headers: { apikey: opts.key, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: topics.map((topic) => ({ topic, event: 'changed', payload: { scope } })),
        }),
        signal: AbortSignal.timeout(3000),
      });
      if (!res.ok) log.warn({ status: res.status }, 'realtime broadcast failed');
    } catch (err) {
      // Screens still catch up through their periodic re-fetch.
      log.warn({ err }, 'realtime broadcast failed');
    }
  };
  return {
    changed: (scope, tableId) => send(tableId ? [ch.staff, ch.table(tableId)] : [ch.staff], scope),
    everyone: (scope) => send([ch.all], scope),
  };
}

export function createNotifier(env: Env, log: { warn: (o: unknown, msg?: string) => void }): Notifier {
  if (!env.SUPABASE_URL || !env.SUPABASE_ANON_KEY) return silentNotifier;
  return supabaseNotifier(
    { url: env.SUPABASE_URL, key: env.SUPABASE_ANON_KEY, secret: env.SESSION_SECRET },
    log,
  );
}

/** GET /api/live: which channels this staff member or phone may listen on. */
export async function liveRoutes(app: FastifyInstance, opts: { env: Env }) {
  const { env } = opts;
  const ch = new Channels(env.SESSION_SECRET);
  const realtimeOn = Boolean(env.SUPABASE_URL && env.SUPABASE_ANON_KEY);

  const channelsFor = async (req: FastifyRequest): Promise<string[]> => {
    const key = req.headers['x-device-key'];
    if (typeof key === 'string') {
      const device = await findDevice(app.db, key);
      if (!device) throw unauthorized();
      return [ch.table(device.tableId), ch.all];
    }
    const token = sessionToken(req);
    const user = token ? await findSessionStaff(app.db, token) : null;
    if (!user) throw unauthorized();
    return [ch.staff, ch.all];
  };

  app.get('/api/live', async (req): Promise<LiveConfig> => {
    const channels = await channelsFor(req);
    return {
      realtime: realtimeOn ? { url: env.SUPABASE_URL!, key: env.SUPABASE_ANON_KEY!, channels } : null,
    };
  });
}

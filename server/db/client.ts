// Opens the PostgreSQL database and brings its schema up to date (D-14).
// - A postgres:// or postgresql:// URL connects to a real server: Supabase in use.
// - Anything else is PGlite, Postgres compiled to WebAssembly and run inside this process:
//   'memory://' for a throwaway database (tests), or a folder path (offline dev, e2e).
// On Vercel, migrations run during the build (`npm run db:migrate`), not on every cold start.
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import { drizzle as drizzlePg } from 'drizzle-orm/postgres-js';
import { migrate as migratePg } from 'drizzle-orm/postgres-js/migrator';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import * as schema from './schema.js';

/** The database or a transaction on it: services take this so callers can run them inside a transaction. */
export type Conn = PgDatabase<PgQueryResultHKT, typeof schema>;
/** The database itself, with a way to close its connections. */
export type Db = Conn & { $close(): Promise<void> };

export const MIGRATIONS = resolve(dirname(fileURLToPath(import.meta.url)), '../../drizzle');

export const isServerUrl = (url: string) => /^postgres(ql)?:\/\//.test(url);

export interface OpenOptions {
  /** Run pending migrations first (default true; the Vercel Function skips it). */
  migrate?: boolean;
  /** Most connections this process opens (default 10). */
  maxConnections?: number;
}

/** Open the database at `url` and, unless told not to, run any migrations it has not had yet. */
export async function openDb(url: string, opts: OpenOptions = {}): Promise<Db> {
  const migrate = opts.migrate ?? true;
  if (isServerUrl(url)) {
    checkServerUrl(url);
    // prepare: false works with Supabase's pooler in transaction mode (port 6543, used on Vercel)
    // as well as session mode (5432).
    const client = postgres(url, { max: opts.maxConnections ?? 10, prepare: false, onnotice: () => {} });
    const db = drizzlePg(client, { schema });
    if (migrate) await migratePg(db, { migrationsFolder: MIGRATIONS });
    return Object.assign(db, { $close: () => client.end({ timeout: 5 }) }) as unknown as Db;
  }
  // Loaded only when used, so the Vercel bundle never includes PGlite.
  const { openPglite } = await import('./pglite.js');
  return openPglite(url, migrate);
}

/** Catch the common .env mistake: a password with # / ? @ not percent-encoded splits the URL. */
function checkServerUrl(url: string): void {
  let parsed: URL | undefined;
  try {
    parsed = new URL(url);
  } catch {
    /* reported below */
  }
  if (!parsed || parsed.hash || !parsed.hostname.includes('.') || !parsed.password) {
    throw new Error(
      'DATABASE_URL is not a valid postgres URL. If the password contains # / ? @ or %, ' +
        'write them as %23 %2F %3F %40 %25 (e.g. node -e "console.log(encodeURIComponent(\'your-password\'))").',
    );
  }
}

/** Rows from a raw `db.execute(sql...)`: postgres.js returns an array, PGlite an object with rows. */
export function rowsOf<T>(result: unknown): T[] {
  return (Array.isArray(result) ? result : (result as { rows: T[] }).rows) as T[];
}

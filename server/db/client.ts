// Opens the PostgreSQL database and brings its schema up to date (D-14).
// - A postgres:// or postgresql:// URL connects to a real server: Supabase in use.
// - Anything else is PGlite, Postgres compiled to WebAssembly and run inside this process:
//   'memory://' for a throwaway database (tests), or a folder path (offline dev, e2e).
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import { PGlite } from '@electric-sql/pglite';
import { drizzle as drizzlePg } from 'drizzle-orm/postgres-js';
import { migrate as migratePg } from 'drizzle-orm/postgres-js/migrator';
import { drizzle as drizzleLite } from 'drizzle-orm/pglite';
import { migrate as migrateLite } from 'drizzle-orm/pglite/migrator';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import * as schema from './schema.js';

/** The database or a transaction on it: services take this so callers can run them inside a transaction. */
export type Conn = PgDatabase<PgQueryResultHKT, typeof schema>;
/** The database itself, with a way to close its connections. */
export type Db = Conn & { $close(): Promise<void> };

const MIGRATIONS = resolve(dirname(fileURLToPath(import.meta.url)), '../../drizzle');

export const isServerUrl = (url: string) => /^postgres(ql)?:\/\//.test(url);

/** Open the database at `url` and run any migrations it has not had yet. */
export async function openDb(url: string): Promise<Db> {
  if (isServerUrl(url)) {
    checkServerUrl(url);
    // prepare: false works with Supabase's pooler in transaction mode as well as session mode.
    const client = postgres(url, { max: 10, prepare: false, onnotice: () => {} });
    const db = drizzlePg(client, { schema });
    await migratePg(db, { migrationsFolder: MIGRATIONS });
    return Object.assign(db, { $close: () => client.end({ timeout: 5 }) }) as unknown as Db;
  }
  const dataDir = url === 'memory://' ? undefined : resolve(url);
  if (dataDir) mkdirSync(dirname(dataDir), { recursive: true });
  const db = wrapPglite(await PGlite.create(dataDir));
  await migrateLite(db as never, { migrationsFolder: MIGRATIONS });
  return db;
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

/** A Db over an open PGlite instance (tests clone a ready database and wrap the copy). */
export function wrapPglite(client: PGlite): Db {
  const db = drizzleLite(client, { schema });
  return Object.assign(db, { $close: () => client.close() }) as unknown as Db;
}

/** Rows from a raw `db.execute(sql...)`: postgres.js returns an array, PGlite an object with rows. */
export function rowsOf<T>(result: unknown): T[] {
  return (Array.isArray(result) ? result : (result as { rows: T[] }).rows) as T[];
}

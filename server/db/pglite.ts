// PGlite: Postgres compiled to WebAssembly, run inside this process. Tests, e2e and offline dev.
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import * as schema from './schema.js';
import { MIGRATIONS, type Db } from './client.js';

/** 'memory://' for a throwaway database, or a folder path for one kept on disk. */
export async function openPglite(url: string, runMigrations = true): Promise<Db> {
  const dataDir = url === 'memory://' ? undefined : resolve(url);
  if (dataDir) mkdirSync(dirname(dataDir), { recursive: true });
  const db = wrapPglite(await PGlite.create(dataDir));
  if (runMigrations) await migrate(db as never, { migrationsFolder: MIGRATIONS });
  return db;
}

/** A Db over an open PGlite instance (tests clone a ready database and wrap the copy). */
export function wrapPglite(client: PGlite): Db {
  const db = drizzle(client, { schema });
  return Object.assign(db, { $close: () => client.close() }) as unknown as Db;
}

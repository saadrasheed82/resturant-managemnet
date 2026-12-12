// Database backups (NFR-9). A backup is one JSON file holding every row of every table, written by
// Postgres itself (json_agg) so types round-trip exactly. Restore loads such a file into an empty
// copy of the schema (`npm run db:restore -- <file>`, see README). Supabase keeps its own backups
// on paid plans; these files are the app's own, kept on the machine that runs the server.
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { getTableName, sql } from 'drizzle-orm';
import { rowsOf, type Db } from './client.js';
import { ALL_TABLES } from './schema.js';

export const KEEP_BACKUPS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;
const FORMAT = 'restaurant-backup-v1';

/** Tables whose id comes from an identity sequence (settings and staff_sessions do not). */
const IDENTITY_TABLES = ALL_TABLES.filter((t) => !['settings', 'staff_sessions'].includes(getTableName(t)));

interface BackupFile {
  format: typeof FORMAT;
  createdAt: string;
  tables: Record<string, unknown[]>;
}

/** Every row of every table, read in one transaction so the snapshot is consistent. */
export async function exportData(db: Db): Promise<BackupFile> {
  const tables: Record<string, unknown[]> = {};
  await db.transaction(
    async (tx) => {
      for (const table of ALL_TABLES) {
        const name = getTableName(table);
        const [row] = rowsOf<{ rows: unknown[] | string }>(
          await tx.execute(
            sql`select coalesce(json_agg(t order by 1), '[]'::json) as rows from ${sql.identifier(name)} t`,
          ),
        );
        const value = row?.rows ?? [];
        tables[name] = typeof value === 'string' ? (JSON.parse(value) as unknown[]) : value;
      }
    },
    { isolationLevel: 'repeatable read', accessMode: 'read only' },
  );
  return { format: FORMAT, createdAt: new Date().toISOString(), tables };
}

/** Replace everything in the database with the rows from a backup. */
export async function importData(db: Db, data: BackupFile): Promise<void> {
  if (data.format !== FORMAT) throw new Error('Not a restaurant backup file');
  await db.transaction(async (tx) => {
    const names = ALL_TABLES.map((t) => sql.identifier(getTableName(t)));
    await tx.execute(sql`TRUNCATE TABLE ${sql.join(names, sql`, `)} RESTART IDENTITY CASCADE`);
    for (const table of [...ALL_TABLES].reverse()) {
      const name = getTableName(table);
      const rows = data.tables[name] ?? [];
      if (rows.length === 0) continue;
      const id = sql.identifier(name);
      await tx.execute(
        sql`insert into ${id} select * from json_populate_recordset(null::${id}, ${JSON.stringify(rows)}::json)`,
      );
    }
    // New rows must continue after the restored ids.
    for (const table of IDENTITY_TABLES) {
      const name = getTableName(table);
      await tx.execute(
        sql`select setval(pg_get_serial_sequence(${name}, 'id'), max(id)) from ${sql.identifier(name)} having count(*) > 0`,
      );
    }
  });
}

/** Write a backup now and delete old ones beyond KEEP_BACKUPS. Returns the new file's path. */
export async function backupNow(db: Db, dir: string, now = new Date()): Promise<string> {
  const abs = resolve(dir);
  mkdirSync(abs, { recursive: true });
  const stamp = now.toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const file = join(abs, `restaurant-${stamp}.json`);
  writeFileSync(file, JSON.stringify(await exportData(db)));
  const old = readdirSync(abs)
    .filter((f) => /^restaurant-.*\.json$/.test(f))
    .sort()
    .reverse()
    .slice(KEEP_BACKUPS);
  for (const f of old) rmSync(join(abs, f));
  return file;
}

export async function restoreFile(db: Db, file: string): Promise<void> {
  await importData(db, JSON.parse(readFileSync(file, 'utf8')) as BackupFile);
}

/** One backup shortly after start, then one every 24 hours. */
export function scheduleBackups(
  db: Db,
  dir: string,
  log: { info: (msg: string) => void; error: (err: unknown) => void },
): void {
  const run = () =>
    backupNow(db, dir).then(
      (f) => log.info(`Database backup written: ${f}`),
      (err) => log.error(err),
    );
  setTimeout(run, 60_000).unref();
  setInterval(run, DAY_MS).unref();
}

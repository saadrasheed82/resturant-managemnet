// Database backups (NFR-9). SQLite's online backup copies a consistent snapshot while the app runs.
// Restore: stop the server, copy a backup file over DATABASE_PATH, start the server (see README).
import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import type { Db } from './client.js';

export const KEEP_BACKUPS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;

export function backupDir(databasePath: string): string {
  return join(dirname(resolve(databasePath)), 'backups');
}

/** Write a backup now and delete old ones beyond KEEP_BACKUPS. Returns the new file's path. */
export async function backupNow(db: Db, databasePath: string, now = new Date()): Promise<string> {
  const dir = backupDir(databasePath);
  mkdirSync(dir, { recursive: true });
  const stamp = now.toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const file = join(dir, `restaurant-${stamp}.db`);
  await db.$client.backup(file);
  const old = readdirSync(dir)
    .filter((f) => /^restaurant-.*\.db$/.test(f))
    .sort()
    .reverse()
    .slice(KEEP_BACKUPS);
  for (const f of old) rmSync(join(dir, f));
  return file;
}

/** One backup shortly after start, then one every 24 hours. */
export function scheduleBackups(
  db: Db,
  databasePath: string,
  log: { info: (msg: string) => void; error: (err: unknown) => void },
): void {
  if (databasePath === ':memory:') return;
  const run = () =>
    backupNow(db, databasePath).then(
      (f) => log.info(`Database backup written: ${f}`),
      (err) => log.error(err),
    );
  setTimeout(run, 60_000).unref();
  setInterval(run, DAY_MS).unref();
}

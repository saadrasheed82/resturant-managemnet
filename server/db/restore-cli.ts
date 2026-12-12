// `npm run db:restore -- <backup file | latest>`: replace everything in the database with a backup.
import { loadEnv } from '../env.js';
import { openDb } from './client.js';
import { restoreFile, restoreLatest } from './backup.js';

const file = process.argv[2];
if (!file) {
  console.error('Usage: npm run db:restore -- data/backups/restaurant-<date>.json   (or: latest)');
  process.exit(1);
}
const env = loadEnv();
const db = await openDb(env.DATABASE_URL);
if (file === 'latest') {
  const at = await restoreLatest(db);
  console.log(`Restored the stored backup from ${at.toISOString()}.`);
} else {
  await restoreFile(db, file);
  console.log(`Restored ${file}.`);
}
await db.$close();

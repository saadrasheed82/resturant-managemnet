// `npm run db:restore -- <backup file>`: replace everything in the database with a backup.
import { loadEnv } from '../env.js';
import { openDb } from './client.js';
import { restoreFile } from './backup.js';

const file = process.argv[2];
if (!file) {
  console.error('Usage: npm run db:restore -- data/backups/restaurant-<date>.json');
  process.exit(1);
}
const env = loadEnv();
const db = await openDb(env.DATABASE_URL);
await restoreFile(db, file);
await db.$close();
console.log(`Restored ${file}. Restart the server so open screens reload.`);

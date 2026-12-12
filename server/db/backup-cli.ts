// `npm run db:backup`: write a backup of the database now.
import { loadEnv } from '../env.js';
import { openDb } from './client.js';
import { backupNow } from './backup.js';

const env = loadEnv();
const db = await openDb(env.DATABASE_URL);
const file = await backupNow(db, env.BACKUP_DIR);
await db.$close();
console.log(`Backup written: ${file}`);

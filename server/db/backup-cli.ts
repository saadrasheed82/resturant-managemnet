// `npm run db:backup`: write a backup of the database now.
import { loadEnv } from '../env.js';
import { openDb } from './client.js';
import { backupNow } from './backup.js';

const env = loadEnv();
const db = openDb(env.DATABASE_PATH);
const file = await backupNow(db, env.DATABASE_PATH);
db.$client.close();
console.log(`Backup written: ${file}`);

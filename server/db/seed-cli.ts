// `npm run db:reset`: erase the database and load the demo data (FR-71).
import 'dotenv/config';
import { openDb, isServerUrl } from './client.js';
import { seedDemo, DEMO_PASSWORD } from './seed.js';
import { DEFAULT_DATABASE_URL } from '../env.js';

const url = process.env.DATABASE_URL || DEFAULT_DATABASE_URL;
if (process.env.NODE_ENV === 'production' && process.env.DEMO_MODE !== 'true') {
  console.error('Refusing to reset: this is a production database and demo mode is off.');
  process.exit(1);
}
const db = await openDb(url);
await seedDemo(db);
await db.$close();
const where = isServerUrl(url) ? new URL(url).host : url;
console.log(`Demo data loaded into ${where}. Staff logins use password "${DEMO_PASSWORD}".`);

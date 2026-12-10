// `npm run db:reset`: erase the database and load the demo data (FR-71).
import 'dotenv/config';
import { openDb } from './client.js';
import { seedDemo, DEMO_PASSWORD } from './seed.js';

const path = process.env.DATABASE_PATH || './data/restaurant.db';
if (process.env.NODE_ENV === 'production' && process.env.DEMO_MODE !== 'true') {
  console.error('Refusing to reset: this is a production database and demo mode is off.');
  process.exit(1);
}
const db = openDb(path);
seedDemo(db);
db.$client.close();
console.log(`Demo data loaded into ${path}. Staff logins use password "${DEMO_PASSWORD}".`);

// `npm run db:migrate`: apply pending migrations (the Vercel build runs this before deploying).
import { loadEnv } from '../env.js';
import { isServerUrl, openDb } from './client.js';

const env = loadEnv();
if (process.env.VERCEL && !isServerUrl(env.DATABASE_URL)) {
  console.error('DATABASE_URL is not set in the Vercel project settings.');
  process.exit(1);
}
const db = await openDb(env.DATABASE_URL);
await db.$close();
console.log('Database schema is up to date.');

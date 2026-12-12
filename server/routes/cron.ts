// Scheduled jobs called by Vercel Cron (D-15). Vercel sends `Authorization: Bearer <CRON_SECRET>`.
import { timingSafeEqual } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { Env } from '../env.js';
import { backupToDb } from '../db/backup.js';
import { notFound, unauthorized } from '../lib/errors.js';

function sameSecret(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function cronRoutes(app: FastifyInstance, opts: { env: Env }) {
  app.get('/api/cron/backup', async (req) => {
    const secret = opts.env.CRON_SECRET;
    if (!secret) throw notFound(); // off unless configured
    if (!sameSecret(req.headers.authorization ?? '', `Bearer ${secret}`)) throw unauthorized();
    const id = await backupToDb(app.db);
    return { ok: true, backupId: id };
  });
}

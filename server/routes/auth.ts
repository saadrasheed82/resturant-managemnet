// Staff login, logout and "who am I" (FR-60), plus one-click demo login (FR-72).
import type { FastifyInstance, FastifyReply } from 'fastify';
import bcrypt from 'bcryptjs';
import { and, eq } from 'drizzle-orm';
import { settings, staff } from '../db/schema.js';
import {
  createSession,
  deleteSession,
  SESSION_COOKIE,
  SESSION_TTL_MS,
  findSessionStaff,
} from '../auth/sessions.js';
import { sessionToken } from '../auth/guard.js';
import { notFound, unauthorized } from '../lib/errors.js';
import { DemoLoginBody, LoginBody, type LoginOptions, type Me } from '../../shared/auth.js';

// Compared against when the username is unknown, so a wrong username takes as long as a wrong password.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 10);

export async function authRoutes(
  app: FastifyInstance,
  opts: { demoMode: boolean; secureCookies: boolean; loginsPerMinute: number },
) {
  const LOGIN_LIMIT = { rateLimit: { max: opts.loginsPerMinute, timeWindow: '1 minute' } };
  const { db } = app;

  const startSession = async (reply: FastifyReply, user: Me) => {
    const token = await createSession(db, user.id);
    reply.setCookie(SESSION_COOKIE, token, {
      signed: true,
      httpOnly: true,
      sameSite: 'strict',
      secure: opts.secureCookies,
      path: '/',
      maxAge: SESSION_TTL_MS / 1000,
    });
    return user;
  };

  const toMe = (row: typeof staff.$inferSelect): Me => ({
    id: row.id,
    name: row.name,
    username: row.username,
    role: row.role,
    stationId: row.stationId,
  });

  app.get('/api/auth/options', async (): Promise<LoginOptions> => {
    const [s] = await db.select({ name: settings.restaurantName }).from(settings);
    const demoAccounts = opts.demoMode
      ? await db
          .select({ username: staff.username, name: staff.name, role: staff.role })
          .from(staff)
          .where(eq(staff.active, true))
          .orderBy(staff.id)
      : [];
    return { restaurantName: s?.name ?? 'Restaurant', demoMode: opts.demoMode, demoAccounts };
  });

  app.post('/api/auth/login', { config: LOGIN_LIMIT }, async (request, reply) => {
    const body = LoginBody.parse(request.body);
    const [row] = await db.select().from(staff).where(eq(staff.username, body.username));
    const ok = await bcrypt.compare(body.password, row?.passwordHash ?? DUMMY_HASH);
    if (!row || !ok || !row.active) throw unauthorized('Wrong username or password');
    return startSession(reply, toMe(row));
  });

  app.post('/api/auth/demo-login', { config: LOGIN_LIMIT }, async (request, reply) => {
    if (!opts.demoMode) throw notFound(); // the endpoint does not exist outside demo mode
    const body = DemoLoginBody.parse(request.body);
    const [row] = await db
      .select()
      .from(staff)
      .where(and(eq(staff.username, body.username), eq(staff.active, true)));
    if (!row) throw notFound('No such demo account');
    return startSession(reply, toMe(row));
  });

  app.post('/api/auth/logout', async (request, reply) => {
    const token = sessionToken(request);
    if (token) await deleteSession(db, token);
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return { ok: true };
  });

  app.get('/api/auth/me', async (request): Promise<Me> => {
    const token = sessionToken(request);
    const user = token ? await findSessionStaff(db, token) : null;
    if (!user) throw unauthorized();
    return user;
  });
}

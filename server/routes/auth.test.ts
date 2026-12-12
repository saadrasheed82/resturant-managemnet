import { describe, it, expect, afterEach } from 'vitest';
import { eq } from 'drizzle-orm';
import { testApp, loginAs } from '../test/helpers.js';
import { requireRole } from '../auth/guard.js';
import { deleteStaffSessions } from '../auth/sessions.js';
import { staff, staffSessions } from '../db/schema.js';
import { DEMO_PASSWORD } from '../db/seed.js';

let close: (() => Promise<void>) | undefined;
afterEach(async () => {
  await close?.();
  close = undefined;
});
async function setup(overrides: Record<string, string> = {}) {
  const ctx = await testApp(overrides);
  close = () => ctx.app.close();
  return ctx;
}

describe('staff login (FR-60)', () => {
  it('logs in with the right password and sets a safe session cookie', async () => {
    const { app } = await setup();
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'Cashier ', password: DEMO_PASSWORD },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ username: 'cashier', role: 'CASHIER' });
    expect(res.json()).not.toHaveProperty('passwordHash');
    const c = res.cookies.find((x) => x.name === 'sid')!;
    expect(c.httpOnly).toBe(true);
    expect(c.sameSite).toBe('Strict');

    const me = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { cookie: `sid=${c.value}` },
    });
    expect(me.json()).toMatchObject({ username: 'cashier', role: 'CASHIER' });
  });

  it('refuses a wrong password or unknown user with the same message', async () => {
    const { app } = await setup();
    for (const payload of [
      { username: 'cashier', password: 'nope' },
      { username: 'ghost', password: DEMO_PASSWORD },
    ]) {
      const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload });
      expect(res.statusCode).toBe(401);
      expect(res.json().error.message).toBe('Wrong username or password');
      expect(res.cookies.find((x) => x.name === 'sid')).toBeUndefined();
    }
  });

  it('rejects malformed input with a clear 400', async () => {
    const { app } = await setup();
    const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { username: '' } });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('INVALID_INPUT');
  });

  it('stores only a hash of the session token', async () => {
    const { app, db } = await setup();
    const cookie = await loginAs(app, 'waiter');
    const token = cookie.split('=')[1]!.split('.')[0]!;
    const rows = await db.select().from(staffSessions);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.id).not.toContain(token);
  });

  it('logout ends the session', async () => {
    const { app } = await setup();
    const cookie = await loginAs(app, 'waiter');
    await app.inject({ method: 'POST', url: '/api/auth/logout', headers: { cookie } });
    const me = await app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie } });
    expect(me.statusCode).toBe(401);
  });

  it('rejects a tampered cookie', async () => {
    const { app } = await setup();
    const cookie = await loginAs(app, 'waiter');
    const me = await app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie: cookie + 'x' } });
    expect(me.statusCode).toBe(401);
  });

  it('a deactivated staff member cannot log in and loses existing sessions', async () => {
    const { app, db } = await setup();
    const cookie = await loginAs(app, 'waiter');
    await db.update(staff).set({ active: false }).where(eq(staff.username, 'waiter'));
    // Even before sessions are deleted, an inactive account is refused.
    expect((await app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie } })).statusCode).toBe(
      401,
    );
    const waiter = (await db.select().from(staff).where(eq(staff.username, 'waiter')))[0]!;
    deleteStaffSessions(db, waiter.id);
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'waiter', password: DEMO_PASSWORD },
    });
    expect(res.statusCode).toBe(401);
  });

  it('limits login attempts', async () => {
    const { app } = await setup();
    let last = 0;
    for (let i = 0; i < 11; i++) {
      last = (
        await app.inject({
          method: 'POST',
          url: '/api/auth/login',
          payload: { username: 'x', password: 'y' },
        })
      ).statusCode;
    }
    expect(last).toBe(429);
  });
});

describe('role guard (FR-60)', () => {
  it('a waiter calling a cashier-only endpoint gets forbidden; no login gets unauthorized', async () => {
    const { app } = await setup();
    app.get('/api/test/cashier-only', { preHandler: requireRole('CASHIER', 'ADMIN') }, async (req) => ({
      who: req.staff?.username,
    }));
    const url = '/api/test/cashier-only';
    expect((await app.inject({ method: 'GET', url })).statusCode).toBe(401);
    const waiter = await loginAs(app, 'waiter');
    const w = await app.inject({ method: 'GET', url, headers: { cookie: waiter } });
    expect(w.statusCode).toBe(403);
    expect(w.json().error.code).toBe('FORBIDDEN');
    const cashier = await loginAs(app, 'cashier');
    const c = await app.inject({ method: 'GET', url, headers: { cookie: cashier } });
    expect(c.json()).toEqual({ who: 'cashier' });
  });
});

describe('demo login (FR-72)', () => {
  it('lists accounts and logs in with one click when demo mode is on', async () => {
    const { app } = await setup();
    const opts = (await app.inject({ method: 'GET', url: '/api/auth/options' })).json();
    expect(opts.demoMode).toBe(true);
    expect(opts.demoAccounts.map((a: { username: string }) => a.username)).toContain('grill');
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/demo-login',
      payload: { username: 'grill' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ role: 'STATION', stationId: 1 });
  });

  it('does not exist when demo mode is off', async () => {
    const { app } = await setup({ DEMO_MODE: 'false' });
    const opts = (await app.inject({ method: 'GET', url: '/api/auth/options' })).json();
    expect(opts).toMatchObject({ demoMode: false, demoAccounts: [] });
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/demo-login',
      payload: { username: 'admin' },
    });
    expect(res.statusCode).toBe(404);
  });
});

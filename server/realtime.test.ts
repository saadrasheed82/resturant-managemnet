// Live updates (FR-6, NFR-7, D-15) through Supabase Realtime, and backup/restore (NFR-9).
import { describe, it, expect, afterEach, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { testApp, testDb } from './test/helpers.js';
import { Phone, size, Staff, tableToken } from './test/flow.js';
import {
  backupNow,
  backupToDb,
  exportData,
  importData,
  KEEP_BACKUPS,
  restoreFile,
  restoreLatest,
} from './db/backup.js';
import { eq } from 'drizzle-orm';
import { auditLog, backups, orders, staff, stations } from './db/schema.js';
import { Channels, supabaseNotifier, type ChangeScope, type Notifier } from './realtime.js';

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

const SUPABASE = {
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_ANON_KEY: 'sb_publishable_test_key_123456',
};

describe('live updates (NFR-7, D-15)', () => {
  it('actions signal the right audience', async () => {
    const heard: [string, ChangeScope, number | null | undefined][] = [];
    const notifier: Notifier = {
      async changed(scope, tableId) {
        heard.push(['changed', scope, tableId]);
      },
      async everyone(scope) {
        heard.push(['everyone', scope, undefined]);
      },
    };
    const { app, db } = await testApp({}, { notifier });
    cleanups.push(() => app.close());
    const phone = await Phone.join(app, await tableToken(db));
    await phone.order([{ sizeId: await size(db, 'Sweet Lassi'), qty: 1 }]);
    expect(heard).toEqual([['changed', 'orders', 1]]);
    const counter = await Staff.as(app, 'counter');
    const [kheer] = (await counter.get('/api/staff/menu'))
      .json()
      .items.filter((i: { name: string }) => i.name === 'Kheer');
    await counter.post(`/api/menu-items/${kheer.id}/sold-out`, { soldOut: true });
    expect(heard.at(-1)).toEqual(['everyone', 'menu', undefined]);
  });

  it('/api/live gives staff and phones their own secret channels, and refuses strangers', async () => {
    const { app, db } = await testApp(SUPABASE);
    cleanups.push(() => app.close());
    const ch = new Channels('test-secret-1234567890');
    const counter = await Staff.as(app, 'counter');
    const staffCfg = (await counter.get('/api/live')).json();
    expect(staffCfg.realtime).toEqual({
      ...{ url: SUPABASE.SUPABASE_URL, key: SUPABASE.SUPABASE_ANON_KEY },
      channels: [ch.staff, ch.all],
    });
    const phone = await Phone.join(app, await tableToken(db, 'T3'));
    const phoneCfg = (await phone.req('GET', '/api/live')).json();
    expect(phoneCfg.realtime.channels).toEqual([ch.table(3), ch.all]);
    expect(phoneCfg.realtime.channels).not.toContain(ch.staff);
    expect(ch.table(3)).toMatch(/^rm-table-3-[0-9a-f]{24}$/);
    expect(new Channels('other-secret-123456').staff).not.toBe(ch.staff); // names not guessable
    expect((await app.inject({ method: 'GET', url: '/api/live' })).statusCode).toBe(401);
    expect(
      (await app.inject({ method: 'GET', url: '/api/live', headers: { 'x-device-key': 'nope' } })).statusCode,
    ).toBe(401);
  });

  it('without Supabase settings, live updates are off and screens poll', async () => {
    const { app } = await testApp();
    cleanups.push(() => app.close());
    const counter = await Staff.as(app, 'counter');
    expect((await counter.get('/api/live')).json()).toEqual({ realtime: null });
  });

  it('the Supabase notifier posts a broadcast and never throws', async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 202 }));
    const warn = vi.fn();
    const n = supabaseNotifier(
      { url: SUPABASE.SUPABASE_URL, key: 'k'.repeat(20), secret: 's'.repeat(20) },
      { warn },
      fetchMock as never,
    );
    await n.changed('orders', 4);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const ch = new Channels('s'.repeat(20));
    expect(url).toBe('https://example.supabase.co/realtime/v1/api/broadcast');
    expect((init.headers as Record<string, string>).apikey).toBe('k'.repeat(20));
    expect(JSON.parse(init.body as string)).toEqual({
      messages: [
        { topic: ch.staff, event: 'changed', payload: { scope: 'orders' } },
        { topic: ch.table(4), event: 'changed', payload: { scope: 'orders' } },
      ],
    });
    fetchMock.mockRejectedValueOnce(new Error('network down'));
    await expect(n.everyone('menu')).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalled();
  });

  it('the page CSP allows the Supabase Realtime WebSocket', async () => {
    const { app } = await testApp(SUPABASE);
    cleanups.push(() => app.close());
    const csp = (await app.inject({ method: 'GET', url: '/api/health' })).headers[
      'content-security-policy'
    ] as string;
    expect(csp).toContain("connect-src 'self' https://example.supabase.co wss://example.supabase.co");
  });
});

describe('backup and restore (NFR-9)', () => {
  it('a backup restores into an empty database as a working copy, ids continuing', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'rm-backup-'));
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
    const { app, db } = await testApp();
    cleanups.push(() => app.close());
    // Some activity, so the backup holds timestamps, JSON audit details and a closed visit.
    const phone = await Phone.join(app, await tableToken(db));
    await phone.order([{ sizeId: await size(db, 'Sweet Lassi'), qty: 1 }]);
    const counter = await Staff.as(app, 'counter');
    const [order] = await db.select().from(orders);
    await counter.post(`/api/orders/${order!.id}/confirm`);
    const file = await backupNow(db, dir);

    const copy = await testDb(false);
    cleanups.push(() => copy.$close());
    await restoreFile(copy, file);
    expect(await copy.select().from(staff)).toHaveLength(6);
    const [log] = await copy.select().from(auditLog);
    expect(log).toMatchObject({ action: 'order.confirm', details: { tableId: 1 } });
    expect(log!.at).toBeInstanceOf(Date);
    expect((await copy.select().from(orders))[0]!.createdAt.getTime()).toBe(order!.createdAt.getTime());
    // A new row after the restore gets the next id, not one that clashes with restored rows.
    const [added] = await copy.insert(stations).values({ name: 'Tandoor' }).returning();
    expect(added!.id).toBe(5);
  });

  it('daily backups are kept in the database, the newest 14, and restore from there', async () => {
    const db = await testDb();
    cleanups.push(() => db.$close());
    for (let i = 0; i < KEEP_BACKUPS + 2; i++) await backupToDb(db);
    expect(await db.select({ id: backups.id }).from(backups)).toHaveLength(KEEP_BACKUPS);
    await db.delete(staff).where(eq(staff.username, 'drinks'));
    await restoreLatest(db);
    expect(await db.select().from(staff)).toHaveLength(6);
    expect(await db.select({ id: backups.id }).from(backups)).toHaveLength(KEEP_BACKUPS); // backups survive a restore
  });

  it('an older backup with Waiter and Cashier accounts restores them as Counter (D-16)', async () => {
    const db = await testDb();
    cleanups.push(() => db.$close());
    const data = await exportData(db);
    const people = data.tables.staff as { id: number; username: string; role: string }[];
    const counter = people.find((p) => p.username === 'counter')!;
    people.push({ ...counter, id: 99, username: 'waiter', role: 'WAITER' });
    counter.role = 'CASHIER';
    await importData(db, data);
    const roles = (await db.select().from(staff)).map((p) => [p.username, p.role]);
    expect(roles).toContainEqual(['counter', 'COUNTER']);
    expect(roles).toContainEqual(['waiter', 'COUNTER']);
  });

  it('the cron backup endpoint needs the cron secret', async () => {
    const { app } = await testApp({ CRON_SECRET: 'cron-secret-123456789' });
    cleanups.push(() => app.close());
    const call = (auth?: string) =>
      app.inject({ method: 'GET', url: '/api/cron/backup', headers: auth ? { authorization: auth } : {} });
    expect((await call()).statusCode).toBe(401);
    expect((await call('Bearer wrong-secret-123456789')).statusCode).toBe(401);
    const ok = await call('Bearer cron-secret-123456789');
    expect(ok.statusCode).toBe(200);
    expect(ok.json().backupId).toBe(1);
    const { app: noCron } = await testApp();
    cleanups.push(() => noCron.close());
    expect((await noCron.inject({ method: 'GET', url: '/api/cron/backup' })).statusCode).toBe(404);
  });
});

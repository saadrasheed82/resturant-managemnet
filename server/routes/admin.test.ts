// Admin endpoints (M5): menu, stations, tables, staff, settings, reports, audit, feedback, demo reset.
import { describe, it, expect, afterEach } from 'vitest';
import { eq } from 'drizzle-orm';
import { testApp } from '../test/helpers.js';
import { Phone, size, Staff, tableToken } from '../test/flow.js';
import { auditLog, tableSessions } from '../db/schema.js';
import { DEMO_PASSWORD } from '../db/seed.js';

let close: (() => Promise<void>) | undefined;
afterEach(async () => {
  await close?.();
  close = undefined;
});
async function setup(overrides: Record<string, string> = {}) {
  const ctx = await testApp(overrides);
  close = () => ctx.app.close();
  return { ...ctx, admin: await Staff.as(ctx.app, 'admin') };
}

describe('admin access (FR-60)', () => {
  it('only admins reach admin endpoints', async () => {
    const { app } = await setup();
    const counter = await Staff.as(app, 'counter');
    for (const url of [
      '/api/admin/menu',
      '/api/admin/staff',
      '/api/admin/audit',
      '/api/admin/reports/daily',
    ]) {
      expect((await counter.get(url)).statusCode).toBe(403);
      expect((await app.inject({ method: 'GET', url })).statusCode).toBe(401);
    }
  });
});

describe('menu management (FR-50, 52, 59)', () => {
  it('creates an item with sizes, edits prices (logged), hides removed sizes', async () => {
    const { app, admin, db } = await setup();
    const menu = (await admin.get('/api/admin/menu')).json();
    const cat = menu.categories[0].id;
    const st = menu.stations[0].id;
    const created = await admin.post('/api/admin/items', {
      categoryId: cat,
      stationId: st,
      name: 'Beef Burger',
      description: 'Double patty',
      sizes: [
        { name: 'Single', price: 800 },
        { name: 'Double', price: 1200 },
      ],
    });
    expect(created.statusCode).toBe(200);
    const id = created.json().id;
    let item = (await admin.get('/api/admin/menu')).json().items.find((i: { id: number }) => i.id === id);
    expect(item.sizes.map((s: { price: number }) => s.price)).toEqual([800, 1200]);

    const res = await admin.put(`/api/admin/items/${id}`, {
      categoryId: cat,
      stationId: st,
      name: 'Beef Burger',
      sizes: [{ id: item.sizes[0].id, name: 'Single', price: 850 }],
    });
    expect(res.statusCode).toBe(200);
    item = (await admin.get('/api/admin/menu')).json().items.find((i: { id: number }) => i.id === id);
    expect(item.sizes.map((s: { price: number; active: boolean }) => [s.price, s.active])).toEqual([
      [850, true],
      [1200, false],
    ]);
    const pub = (await app.inject({ method: 'GET', url: '/api/public/menu' })).json();
    expect(pub.items.find((i: { id: number }) => i.id === id).sizes).toHaveLength(1);
    const change = (await db.select().from(auditLog).where(eq(auditLog.action, 'menu.price_change')))[0];
    expect(change?.details).toMatchObject({ from: 800, to: 850 });
  });

  it('validates input and rejects duplicates', async () => {
    const { admin } = await setup();
    const bad = await admin.post('/api/admin/items', { categoryId: 1, stationId: 1, name: 'X', sizes: [] });
    expect(bad.statusCode).toBe(400);
    const neg = await admin.post('/api/admin/items', {
      categoryId: 1,
      stationId: 1,
      name: 'X',
      sizes: [{ name: 'R', price: -5 }],
    });
    expect(neg.statusCode).toBe(400);
    const dup = await admin.post('/api/admin/stations', { name: 'Pizza' });
    expect(dup.statusCode).toBe(409);
    expect((await admin.post('/api/admin/stations', { name: 'Tandoor', delayMinutes: 10 })).statusCode).toBe(
      200,
    );
    expect((await admin.post('/api/admin/categories', { name: 'Specials' })).statusCode).toBe(200);
  });

  it('an inactive category hides its items from customers', async () => {
    const { app, admin } = await setup();
    const cats = (await admin.get('/api/admin/menu')).json().categories;
    const drinks = cats.find((c: { name: string }) => c.name === 'Drinks');
    await admin.put(`/api/admin/categories/${drinks.id}`, { name: 'Drinks', sortOrder: 4, active: false });
    const pub = (await app.inject({ method: 'GET', url: '/api/public/menu' })).json();
    expect(pub.categories.map((c: { name: string }) => c.name)).not.toContain('Drinks');
    expect(pub.items.map((i: { name: string }) => i.name)).not.toContain('Sweet Lassi');
  });
});

describe('tables (FR-53)', () => {
  it('adds a table with a fresh 128-bit code', async () => {
    const { admin } = await setup();
    expect((await admin.post('/api/admin/tables', { label: 'Patio 1' })).statusCode).toBe(200);
    const tables = (await admin.get('/api/admin/tables')).json();
    expect(tables).toHaveLength(11);
    expect(tables[10].qrToken).toMatch(/^[\w-]{22}$/);
    expect((await admin.post('/api/admin/tables', { label: 'T1' })).statusCode).toBe(409);
  });
});

describe('staff management (FR-54)', () => {
  it('creates staff, and deactivating logs them out and blocks login', async () => {
    const { app, admin } = await setup();
    const res = await admin.post('/api/admin/staff', {
      name: 'Bilal',
      username: 'bilal',
      password: 'longpassword',
      role: 'COUNTER',
    });
    expect(res.statusCode).toBe(200);
    const id = res.json().id;
    const bilal = await Staff.as(app, 'bilal').catch(() => null);
    expect(bilal).toBeNull(); // demo password does not apply
    const login = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'bilal', password: 'longpassword' },
    });
    expect(login.statusCode).toBe(200);
    const cookie = `sid=${login.cookies.find((c) => c.name === 'sid')!.value}`;

    await admin.put(`/api/admin/staff/${id}`, { name: 'Bilal', role: 'COUNTER', active: false });
    expect((await app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie } })).statusCode).toBe(
      401,
    );
    const again = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'bilal', password: 'longpassword' },
    });
    expect(again.statusCode).toBe(401);
  });

  it('station staff need a station; admins cannot lock themselves out; passwords can be reset', async () => {
    const { app, admin } = await setup();
    const noStation = await admin.post('/api/admin/staff', {
      name: 'Cook',
      username: 'cook',
      password: 'longpassword',
      role: 'STATION',
    });
    expect(noStation.statusCode).toBe(400);
    const self = await admin.put('/api/admin/staff/1', { name: 'Admin', role: 'ADMIN', active: false });
    expect(self.statusCode).toBe(409);
    expect((await admin.post('/api/admin/staff/2/password', { password: 'short' })).statusCode).toBe(400);
    expect((await admin.post('/api/admin/staff/2/password', { password: 'newpassword1' })).statusCode).toBe(
      200,
    );
    const old = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'counter', password: DEMO_PASSWORD },
    });
    expect(old.statusCode).toBe(401);
  });
});

describe('settings and branding (FR-57)', () => {
  it('rebrands the customer pages and validates input', async () => {
    const { app, admin } = await setup();
    const body = {
      restaurantName: 'Karachi Grill House',
      logoUrl: '',
      accentColor: '#0f766e',
      businessDayCutoff: '03:00',
      googleReviewUrl: 'https://g.page/r/example',
    };
    expect((await admin.put('/api/admin/settings', body)).statusCode).toBe(200);
    const menu = (await app.inject({ method: 'GET', url: '/api/public/menu' })).json();
    expect(menu.branding).toMatchObject({
      restaurantName: 'Karachi Grill House',
      accentColor: '#0f766e',
      logoUrl: null,
    });
    expect((await admin.put('/api/admin/settings', { ...body, accentColor: 'red' })).statusCode).toBe(400);
    expect(
      (await admin.put('/api/admin/settings', { ...body, googleReviewUrl: 'javascript:alert(1)' }))
        .statusCode,
    ).toBe(400);
    expect((await admin.put('/api/admin/settings', { ...body, businessDayCutoff: '25:00' })).statusCode).toBe(
      400,
    );
  });
});

describe('reports, audit and feedback (FR-55, 56, 58)', () => {
  it('daily report matches the paid bills; audit and feedback are listed', async () => {
    const { app, admin, db } = await setup();
    const phone = await Phone.join(app, await tableToken(db));
    const o = (
      await phone.order([
        { sizeId: await size(db, 'Chicken Tikka'), qty: 2 },
        { sizeId: await size(db, 'Sweet Lassi'), qty: 1 },
      ])
    ).json();
    await admin.post(`/api/orders/${o.orderId}/confirm`);
    const sessionId = (await db.select().from(tableSessions))[0]!.id;
    const bill = (await admin.get(`/api/sessions/${sessionId}/bill`)).json();
    const lassi = bill.lines.find((l: { name: string }) => l.name === 'Sweet Lassi');
    await admin.post(`/api/items/${lassi.id}/cancel`, { reason: 'Out of yoghurt' });
    await admin.post(`/api/sessions/${sessionId}/discounts`, {
      kind: 'AMOUNT',
      value: 100,
      reason: 'Birthday',
    });
    await admin.post(`/api/sessions/${sessionId}/pay`, { method: 'CARD', confirmUnserved: true });
    await phone.req('POST', '/api/public/feedback', { rating: 4, comment: 'Tasty' });

    const report = (await admin.get('/api/admin/reports/daily')).json();
    expect(report).toMatchObject({
      billCount: 1,
      total: 1200,
      cash: 0,
      card: 1200,
      subtotal: 1300,
      discountTotal: 100,
      cancelled: { count: 1, value: 300 },
    });
    expect(report.bestSellers[0]).toMatchObject({ name: 'Chicken Tikka (Regular)', qty: 2 });

    const audit = (await admin.get('/api/admin/audit')).json();
    expect(audit.map((a: { action: string }) => a.action)).toEqual([
      'payment.record',
      'discount.add',
      'item.cancel',
      'order.confirm',
    ]);
    expect(audit[0].staffName).toBe('Admin');
    const filtered = (await admin.get('/api/admin/audit?action=item.cancel')).json();
    expect(filtered).toHaveLength(1);
    expect((await admin.get('/api/admin/audit?from=2000-01-01&to=2000-01-02')).json()).toHaveLength(0);

    const fb = (await admin.get('/api/admin/feedback')).json();
    expect(fb[0]).toMatchObject({ rating: 4, comment: 'Tasty', tableLabel: 'T1' });
  });
});

describe('demo reset (FR-71)', () => {
  it('restores the demo data in demo mode only', async () => {
    const { app, admin, db } = await setup();
    await admin.post('/api/admin/tables', { label: 'Extra' });
    expect((await admin.post('/api/admin/demo-reset')).statusCode).toBe(200);
    expect(await db.select().from(auditLog)).toHaveLength(0);
    const again = await Staff.as(app, 'admin');
    expect((await again.get('/api/admin/tables')).json()).toHaveLength(10);
  });

  it('is not available outside demo mode', async () => {
    const { admin } = await setup({ DEMO_MODE: 'false' });
    expect((await admin.post('/api/admin/demo-reset')).statusCode).toBe(404);
  });
});

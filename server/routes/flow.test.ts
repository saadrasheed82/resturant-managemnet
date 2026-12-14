// The core slice through the API: scan → order → confirm → station → served → paid (M2),
// plus customer extras (M3) and counter rules (M4).
import { describe, it, expect, afterEach } from 'vitest';
import { eq } from 'drizzle-orm';
import { testApp } from '../test/helpers.js';
import { idem, Phone, size, Staff, tableToken } from '../test/flow.js';
import { auditLog, devices, itemSizes, menuItems, orders, tableSessions } from '../db/schema.js';

let close: (() => Promise<void>) | undefined;
afterEach(async () => {
  await close?.();
  close = undefined;
});
async function setup() {
  const ctx = await testApp();
  close = () => ctx.app.close();
  return ctx;
}

describe('customer join and menu (FR-1, FR-2)', () => {
  it('a valid code gives a device key; a bad one is refused', async () => {
    const { app, db } = await setup();
    const ok = await app.inject({
      method: 'POST',
      url: '/api/public/join',
      payload: { tableToken: await tableToken(db) },
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().table.label).toBe('T1');
    expect(ok.json().deviceKey).toMatch(/^[\w-]{22}$/); // 128 bits
    const stored = await db.select().from(devices);
    expect(stored[0]!.keyHash).not.toBe(ok.json().deviceKey);

    const bad = await app.inject({
      method: 'POST',
      url: '/api/public/join',
      payload: { tableToken: 'x'.repeat(22) },
    });
    expect(bad.statusCode).toBe(404);
    expect(bad.json().error.message).toMatch(/not valid/);
  });

  it('a regenerated code stops working', async () => {
    const { app, db } = await setup();
    const old = await tableToken(db);
    const admin = await Staff.as(app, 'admin');
    const r = await admin.post('/api/admin/tables/1/regenerate-qr');
    expect(r.json().qrToken).not.toBe(old);
    const res = await app.inject({ method: 'POST', url: '/api/public/join', payload: { tableToken: old } });
    expect(res.statusCode).toBe(404);
  });

  it('the menu shows sold-out items and branding', async () => {
    const { app, db } = await setup();
    await db.update(menuItems).set({ soldOut: true }).where(eq(menuItems.name, 'Mutton Chops'));
    const menu = (await app.inject({ method: 'GET', url: '/api/public/menu' })).json();
    expect(menu.branding.restaurantName).toBe('Lahori Dera');
    expect(menu.items.find((i: { name: string }) => i.name === 'Mutton Chops').soldOut).toBe(true);
    expect(menu.items.find((i: { name: string }) => i.name === 'Margherita').sizes).toHaveLength(3);
  });
});

describe('placing orders (FR-4, FR-5, A-5)', () => {
  it('server prices the order and ignores client prices', async () => {
    const { app, db } = await setup();
    const phone = await Phone.join(app, await tableToken(db));
    const res = await phone.order([
      { sizeId: await size(db, 'Chicken Tikka'), qty: 2, price: 1, unitPrice: 1, total: 1 },
      { sizeId: await size(db, 'Margherita', 'Large'), qty: 1, note: 'extra crispy' },
    ]);
    expect(res.statusCode).toBe(201);
    expect(res.json().status).toBe('PENDING');
    const s = await phone.session();
    expect(s.orders[0].items.map((i: { unitPrice: number }) => i.unitPrice)).toEqual([650, 1800]);
    expect(s.orders[0].mine).toBe(true);
    expect(s.orders[0].items[1].note).toBe('extra crispy');
  });

  it('the same idempotency key creates exactly one order', async () => {
    const { app, db } = await setup();
    const phone = await Phone.join(app, await tableToken(db));
    const key = idem();
    const items = [{ sizeId: await size(db, 'Sweet Lassi'), qty: 1 }];
    const a = await phone.order(items, key);
    const b = await phone.order(items, key);
    expect(a.statusCode).toBe(201);
    expect(b.statusCode).toBe(200);
    expect(b.json().orderId).toBe(a.json().orderId);
    expect(await db.select().from(orders)).toHaveLength(1);
  });

  it('rejects sold-out and unknown items', async () => {
    const { app, db } = await setup();
    const phone = await Phone.join(app, await tableToken(db));
    await db.update(menuItems).set({ soldOut: true }).where(eq(menuItems.name, 'Kheer'));
    const sold = await phone.order([{ sizeId: await size(db, 'Kheer'), qty: 1 }]);
    expect(sold.statusCode).toBe(409);
    expect(sold.json().error.code).toBe('SOLD_OUT');
    const unknown = await phone.order([{ sizeId: 99999, qty: 1 }]);
    expect(unknown.statusCode).toBe(400);
    const tooMany = await phone.order([{ sizeId: await size(db, 'Kheer'), qty: 21 }]);
    expect(tooMany.statusCode).toBe(400);
    expect(await db.select().from(tableSessions)).toHaveLength(0); // nothing half-created
  });

  it('refuses requests without a valid device key', async () => {
    const { app } = await setup();
    const res = await app.inject({
      method: 'GET',
      url: '/api/public/session',
      headers: { 'x-device-key': 'nope' },
    });
    expect(res.statusCode).toBe(401);
  });

  it('two phones at one table share one visit and one bill (A-3)', async () => {
    const { app, db } = await setup();
    const a = await Phone.join(app, await tableToken(db));
    const b = await Phone.join(app, await tableToken(db));
    await a.order([{ sizeId: await size(db, 'Plain Naan'), qty: 2 }]);
    await b.order([{ sizeId: await size(db, 'Plain Naan'), qty: 1 }]);
    expect(await db.select().from(tableSessions)).toHaveLength(1);
    const s = await b.session();
    expect(s.orders).toHaveLength(2);
    expect(s.orders.map((o: { mine: boolean }) => o.mine)).toEqual([false, true]);
  });
});

describe('counter confirm / reject (FR-20, A-5)', () => {
  it('confirming sends items to stations, trusts the phone, and is logged', async () => {
    const { app, db } = await setup();
    const phone = await Phone.join(app, await tableToken(db));
    const counter = await Staff.as(app, 'counter');
    const o = (await phone.order([{ sizeId: await size(db, 'Chicken Tikka'), qty: 1 }])).json();

    const pending = (await counter.get('/api/counter/pending')).json();
    expect(pending).toHaveLength(1);
    expect(pending[0]).toMatchObject({ tableLabel: 'T1', total: 650 });

    expect((await counter.post(`/api/orders/${o.orderId}/confirm`)).statusCode).toBe(200);
    const again = await counter.post(`/api/orders/${o.orderId}/confirm`);
    expect(again.statusCode).toBe(409);
    expect(again.json().error.message).toMatch(/already confirmed/);

    const s = await phone.session();
    expect(s.trusted).toBe(true);
    expect(s.orders[0].items[0].status).toBe('NEW');
    const log = await db.select().from(auditLog).where(eq(auditLog.action, 'order.confirm'));
    expect(log).toHaveLength(1);

    // The next order from this phone skips confirmation (FR-8).
    const next = await phone.order([{ sizeId: await size(db, 'Sweet Lassi'), qty: 1 }]);
    expect(next.json().status).toBe('CONFIRMED');
    // A new phone at the same table still needs confirmation.
    const other = await Phone.join(app, await tableToken(db));
    expect((await other.order([{ sizeId: await size(db, 'Sweet Lassi'), qty: 1 }])).json().status).toBe(
      'PENDING',
    );
  });

  it('rejection needs a reason and is shown to the customer', async () => {
    const { app, db } = await setup();
    const phone = await Phone.join(app, await tableToken(db));
    const counter = await Staff.as(app, 'counter');
    const o = (await phone.order([{ sizeId: await size(db, 'Chicken Tikka'), qty: 1 }])).json();
    expect((await counter.post(`/api/orders/${o.orderId}/reject`, {})).statusCode).toBe(400);
    expect(
      (await counter.post(`/api/orders/${o.orderId}/reject`, { reason: 'Prank order' })).statusCode,
    ).toBe(200);
    const s = await phone.session();
    expect(s.orders[0]).toMatchObject({ status: 'REJECTED', rejectReason: 'Prank order' });
    expect(s.bill.total).toBe(0);
    expect(await db.select().from(auditLog).where(eq(auditLog.action, 'order.reject'))).toHaveLength(1);
  });

  it('station staff cannot confirm orders', async () => {
    const { app, db } = await setup();
    const phone = await Phone.join(app, await tableToken(db));
    const o = (await phone.order([{ sizeId: await size(db, 'Chicken Tikka'), qty: 1 }])).json();
    const grill = await Staff.as(app, 'grill');
    expect((await grill.post(`/api/orders/${o.orderId}/confirm`)).statusCode).toBe(403);
  });
});

describe('customer cancel (FR-7)', () => {
  it('works only while waiting for confirmation, and only for own orders', async () => {
    const { app, db } = await setup();
    const phone = await Phone.join(app, await tableToken(db));
    const other = await Phone.join(app, await tableToken(db));
    const counter = await Staff.as(app, 'counter');
    const a = (await phone.order([{ sizeId: await size(db, 'Plain Naan'), qty: 1 }])).json();
    expect((await other.req('POST', `/api/public/orders/${a.orderId}/cancel`)).statusCode).toBe(403);
    expect((await phone.req('POST', `/api/public/orders/${a.orderId}/cancel`)).statusCode).toBe(200);

    const b = (await phone.order([{ sizeId: await size(db, 'Plain Naan'), qty: 1 }])).json();
    await counter.post(`/api/orders/${b.orderId}/confirm`);
    const late = await phone.req('POST', `/api/public/orders/${b.orderId}/cancel`);
    expect(late.statusCode).toBe(409);
    // The counter no longer sees the cancelled order.
    expect((await counter.get('/api/counter/pending')).json()).toHaveLength(0);
  });
});

describe('stations (FR-30, FR-31) and serving (FR-21)', () => {
  it('each station sees only its own items and moves them forward one step at a time', async () => {
    const { app, db } = await setup();
    const phone = await Phone.join(app, await tableToken(db));
    const counter = await Staff.as(app, 'counter');
    const o = (
      await phone.order([
        { sizeId: await size(db, 'Chicken Tikka'), qty: 1 },
        { sizeId: await size(db, 'Margherita', 'Small'), qty: 1 },
      ])
    ).json();
    const grill = await Staff.as(app, 'grill');
    const pizza = await Staff.as(app, 'pizza');
    // Nothing reaches stations before confirmation.
    expect((await grill.get('/api/station/items')).json().items).toHaveLength(0);
    await counter.post(`/api/orders/${o.orderId}/confirm`);

    const g = (await grill.get('/api/station/items')).json();
    expect(g.station.name).toBe('Grill / BBQ');
    expect(g.items.map((i: { name: string }) => i.name)).toEqual(['Chicken Tikka']);
    const p = (await pizza.get('/api/station/items')).json();
    expect(p.items.map((i: { name: string }) => i.name)).toEqual(['Margherita']);

    const tikka = g.items[0].id;
    const marg = p.items[0].id;
    expect((await grill.post(`/api/items/${marg}/status`, { status: 'PREPARING' })).statusCode).toBe(403);
    expect((await grill.post(`/api/items/${tikka}/status`, { status: 'READY' })).statusCode).toBe(409); // no skipping
    expect((await grill.post(`/api/items/${tikka}/status`, { status: 'PREPARING' })).statusCode).toBe(200);
    expect((await grill.post(`/api/items/${tikka}/status`, { status: 'PREPARING' })).statusCode).toBe(409);
    expect((await grill.post(`/api/items/${tikka}/status`, { status: 'READY' })).statusCode).toBe(200);
    expect((await grill.get('/api/station/items')).json().items).toHaveLength(0);
    expect((await counter.post(`/api/items/${tikka}/status`, { status: 'READY' })).statusCode).toBe(403);

    const ready = (await counter.get('/api/counter/ready')).json();
    expect(ready).toHaveLength(1);
    expect(ready[0]).toMatchObject({ tableLabel: 'T1', name: 'Chicken Tikka', stationName: 'Grill / BBQ' });
    expect((await counter.post(`/api/items/${marg}/served`)).statusCode).toBe(409); // not ready yet
    expect((await counter.post(`/api/items/${tikka}/served`)).statusCode).toBe(200);
    expect((await counter.get('/api/counter/ready')).json()).toHaveLength(0);
    const s = await phone.session();
    expect(s.orders[0].items.map((i: { status: string }) => i.status)).toEqual(['SERVED', 'NEW']);
  });
});

describe('calls (FR-9, FR-22)', () => {
  it('one open call per type per table; handled clears it for everyone', async () => {
    const { app, db } = await setup();
    const phone = await Phone.join(app, await tableToken(db));
    const counter = await Staff.as(app, 'counter');
    // Bill cannot be requested before ordering.
    expect((await phone.req('POST', '/api/public/calls', { type: 'BILL' })).statusCode).toBe(409);
    await phone.req('POST', '/api/public/calls', { type: 'WAITER' });
    await phone.req('POST', '/api/public/calls', { type: 'WAITER' });
    let calls = (await counter.get('/api/calls')).json();
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ tableLabel: 'T1', type: 'WAITER' });
    await counter.post(`/api/calls/${calls[0].id}/done`);
    calls = (await counter.get('/api/calls')).json();
    expect(calls).toHaveLength(0);
  });
});

async function servedTable(
  app: Awaited<ReturnType<typeof setup>>['app'],
  db: Awaited<ReturnType<typeof setup>>['db'],
) {
  const phone = await Phone.join(app, await tableToken(db));
  const counter = await Staff.as(app, 'counter');
  const o = (
    await phone.order([
      { sizeId: await size(db, 'Chicken Karahi', 'Full'), qty: 1 },
      { sizeId: await size(db, 'Plain Naan'), qty: 4 },
    ])
  ).json();
  await counter.post(`/api/orders/${o.orderId}/confirm`);
  return { phone, counter, sessionId: (await db.select().from(tableSessions))[0]!.id };
}

describe('counter (FR-40..45)', () => {
  it('open tables show running totals; the counter sees the bill; a station cannot take payment', async () => {
    const { app, db } = await setup();
    const { sessionId, counter } = await servedTable(app, db);
    const tables = (await counter.get('/api/tables')).json();
    expect(tables).toHaveLength(10);
    expect(tables[0]).toMatchObject({ label: 'T1', sessionId, total: 3240, unservedCount: 2 });
    expect(tables[1]).toMatchObject({ label: 'T2', sessionId: null });
    expect((await counter.get(`/api/sessions/${sessionId}/bill`)).statusCode).toBe(200);

    const grill = await Staff.as(app, 'grill');
    const g = await grill.post(`/api/sessions/${sessionId}/pay`, { method: 'CASH' });
    expect(g.statusCode).toBe(403);
    expect((await grill.get(`/api/sessions/${sessionId}/bill`)).statusCode).toBe(403);
  });

  it('cancel and discounts need a reason, are logged, and the bill matches the customer view', async () => {
    const { app, db } = await setup();
    const { sessionId, phone } = await servedTable(app, db);
    const counter = await Staff.as(app, 'counter');
    let bill = (await counter.get(`/api/sessions/${sessionId}/bill`)).json();
    const naan = bill.lines.find((l: { name: string }) => l.name === 'Plain Naan');
    const karahi = bill.lines.find((l: { name: string }) => l.name === 'Chicken Karahi');

    expect((await counter.post(`/api/items/${naan.id}/cancel`, {})).statusCode).toBe(400);
    expect((await counter.post(`/api/items/${naan.id}/cancel`, { reason: 'Burnt' })).statusCode).toBe(200);
    expect((await counter.post(`/api/items/${naan.id}/cancel`, { reason: 'Burnt' })).statusCode).toBe(409);

    const noReason = await counter.post(`/api/sessions/${sessionId}/discounts`, {
      kind: 'PERCENT',
      value: 10,
    });
    expect(noReason.statusCode).toBe(400);
    const bad = await counter.post(`/api/sessions/${sessionId}/discounts`, {
      kind: 'PERCENT',
      value: 150,
      reason: 'x y',
    });
    expect(bad.statusCode).toBe(400);
    await counter.post(`/api/sessions/${sessionId}/discounts`, {
      orderItemId: karahi.id,
      kind: 'AMOUNT',
      value: 200,
      reason: 'Late food',
    });
    await counter.post(`/api/sessions/${sessionId}/discounts`, {
      kind: 'PERCENT',
      value: 10,
      reason: 'Regular guest',
    });

    bill = (await counter.get(`/api/sessions/${sessionId}/bill`)).json();
    // 3000 karahi − 200 = 2800; naan cancelled; 10% of 2800 = 280 → 2520
    expect(bill).toMatchObject({ subtotal: 3000, discountTotal: 480, total: 2520 });
    const customer = await phone.session();
    // Same lines, discounts and totals as the counter's bill; only who gave a discount is hidden (FR-10).
    const staffBlind = (b: typeof bill) => ({
      ...b,
      discounts: b.discounts.map((d: Record<string, unknown>) => ({ ...d, staffName: '' })),
    });
    expect(customer.bill).toEqual(staffBlind(bill));
    expect(customer.bill.discounts.every((d: { staffName: string }) => d.staffName === '')).toBe(true);

    const actions = (await db.select({ a: auditLog.action }).from(auditLog)).map((r) => r.a);
    expect(actions.filter((a) => a === 'item.cancel')).toHaveLength(1);
    expect(actions.filter((a) => a === 'discount.add')).toHaveLength(2);
  });

  it('warns about unserved items, then marking Paid closes the visit and kills the phone key', async () => {
    const { app, db } = await setup();
    const { sessionId, phone } = await servedTable(app, db);
    const counter = await Staff.as(app, 'counter');

    // A second phone with an unconfirmed order blocks payment.
    const other = await Phone.join(app, await tableToken(db));
    const pend = (await other.order([{ sizeId: await size(db, 'Sweet Lassi'), qty: 1 }])).json();
    const blocked = await counter.post(`/api/sessions/${sessionId}/pay`, {
      method: 'CASH',
      confirmUnserved: true,
    });
    expect(blocked.json().error.code).toBe('PENDING_ORDERS');
    await counter.post(`/api/orders/${pend.orderId}/reject`, { reason: 'Duplicate' });

    const warn = await counter.post(`/api/sessions/${sessionId}/pay`, { method: 'CASH' });
    expect(warn.statusCode).toBe(409);
    expect(warn.json().error.code).toBe('UNSERVED_ITEMS');

    const paid = await counter.post(`/api/sessions/${sessionId}/pay`, {
      method: 'CASH',
      confirmUnserved: true,
    });
    expect(paid.statusCode).toBe(200);
    expect(paid.json()).toMatchObject({ billNo: 1, total: 3240 });
    expect((await counter.post(`/api/sessions/${sessionId}/pay`, { method: 'CASH' })).statusCode).toBe(409);

    // FR-12: the old phone cannot order any more, but can still see the bill and give feedback.
    const late = await phone.order([{ sizeId: await size(db, 'Sweet Lassi'), qty: 1 }]);
    expect(late.statusCode).toBe(410);
    expect(late.json().error.code).toBe('VISIT_ENDED');
    const s = await phone.session();
    expect(s.session.status).toBe('CLOSED');
    expect(s.bill.payment).toMatchObject({ billNo: 1, method: 'CASH' });
    // Paid items no longer show on station screens.
    const karahi = await Staff.as(app, 'karahi');
    expect((await karahi.get('/api/station/items')).json().items).toHaveLength(0);

    // FR-11: feedback once, only after payment.
    expect((await phone.req('POST', '/api/public/feedback', { rating: 6 })).statusCode).toBe(400);
    expect((await phone.req('POST', '/api/public/feedback', { rating: 2, comment: 'Slow' })).statusCode).toBe(
      200,
    );
    expect((await phone.req('POST', '/api/public/feedback', { rating: 5 })).statusCode).toBe(409);
    expect((await phone.session()).feedbackGiven).toBe(true);

    // The table is free; scanning again starts a new visit.
    const fresh = await Phone.join(app, await tableToken(db));
    expect((await fresh.session()).session).toBeNull();
    expect((await counter.get('/api/tables')).json()[0].sessionId).toBeNull();

    // Payment audit row.
    expect(await db.select().from(auditLog).where(eq(auditLog.action, 'payment.record'))).toHaveLength(1);
  });

  it('feedback before payment is refused', async () => {
    const { app, db } = await setup();
    const { phone } = await servedTable(app, db);
    expect((await phone.req('POST', '/api/public/feedback', { rating: 5 })).statusCode).toBe(409);
  });

  it('price changes after ordering do not change the bill (NFR-2)', async () => {
    const { app, db } = await setup();
    const { sessionId } = await servedTable(app, db);
    await db.update(itemSizes).set({ price: 9999 });
    const counter = await Staff.as(app, 'counter');
    expect((await counter.get(`/api/sessions/${sessionId}/bill`)).json().total).toBe(3240);
  });

  it('cash closing compares counted with expected cash (FR-44)', async () => {
    const { app, db } = await setup();
    const { sessionId } = await servedTable(app, db);
    const counter = await Staff.as(app, 'counter');
    await counter.post(`/api/sessions/${sessionId}/pay`, { method: 'CASH', confirmUnserved: true });
    const summary = (await counter.get('/api/cash-closing')).json();
    expect(summary).toMatchObject({ billCount: 1, expectedCash: 3240, cardTotal: 0, closing: null });
    const res = await counter.post('/api/cash-closing', { countedCash: 3200, note: 'Short 40' });
    expect(res.json().closing).toMatchObject({ countedCash: 3200, expectedCash: 3240, difference: -40 });
    expect((await counter.post('/api/cash-closing', { countedCash: 1 })).statusCode).toBe(409);
    expect(await db.select().from(auditLog).where(eq(auditLog.action, 'cash.closing'))).toHaveLength(1);
  });

  it('counter can mark an item sold out; the menu reflects it (FR-51)', async () => {
    const { app, db } = await setup();
    const counter = await Staff.as(app, 'counter');
    const id = (await db.select().from(menuItems).where(eq(menuItems.name, 'Kheer')))[0]!.id;
    expect((await counter.post(`/api/menu-items/${id}/sold-out`, { soldOut: true })).statusCode).toBe(200);
    const menu = (await app.inject({ method: 'GET', url: '/api/public/menu' })).json();
    expect(menu.items.find((i: { name: string }) => i.name === 'Kheer').soldOut).toBe(true);
    const grill = await Staff.as(app, 'grill');
    expect((await grill.post(`/api/menu-items/${id}/sold-out`, { soldOut: false })).statusCode).toBe(403);
  });
});

describe('counter orders for a table (FR-23)', () => {
  it('is confirmed at once, logged, and idempotent', async () => {
    const { app, db } = await setup();
    const counter = await Staff.as(app, 'counter');
    const key = idem();
    const body = {
      tableId: 3,
      idempotencyKey: key,
      items: [{ sizeId: await size(db, 'Seekh Kabab', '8 pcs'), qty: 1 }],
    };
    const a = await counter.post('/api/staff-orders', body);
    const b = await counter.post('/api/staff-orders', body);
    expect(a.statusCode).toBe(201);
    expect(a.json().status).toBe('CONFIRMED');
    expect(b.json().orderId).toBe(a.json().orderId);
    const grill = await Staff.as(app, 'grill');
    expect((await grill.get('/api/station/items')).json().items[0]).toMatchObject({
      tableLabel: 'T3',
      qty: 1,
    });
    const log = await db.select().from(auditLog).where(eq(auditLog.action, 'order.staff_place'));
    expect(log).toHaveLength(1);
    expect(log[0]!.details).toMatchObject({ tableId: 3, total: 1350 });
    expect(
      (await counter.post('/api/staff-orders', { ...body, tableId: 999, idempotencyKey: idem() })).statusCode,
    ).toBe(404);
  });
});

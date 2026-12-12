// NFR-8: about 15 tables and 10 staff screens at once. Every table orders at the same moment
// (with a retried duplicate each) while staff screens poll; nothing is lost, doubled or slow.
import { describe, it, expect, afterEach } from 'vitest';
import { testApp } from './test/helpers.js';
import { idem, Phone, size, Staff } from './test/flow.js';
import { diningTables, orders } from './db/schema.js';

let close: (() => Promise<void>) | undefined;
afterEach(async () => {
  await close?.();
  close = undefined;
});

describe('load (NFR-8)', () => {
  it('15 tables order at once while 10 staff screens refresh', async () => {
    const { app, db } = await testApp();
    close = () => app.close();
    const admin = await Staff.as(app, 'admin');
    // The demo has 10 tables; add 5 more.
    for (let n = 11; n <= 15; n++) await admin.post('/api/admin/tables', { label: `T${n}`, active: true });
    const tokens = (await db.select().from(diningTables).orderBy(diningTables.id)).map((t) => t.qrToken);
    expect(tokens).toHaveLength(15);

    const phones = await Promise.all(tokens.map((t) => Phone.join(app, t)));
    // Ten screens; the same account may be open on two devices (one login each would hit the login rate limit).
    const users = [
      'waiter',
      'cashier',
      'admin',
      'grill',
      'karahi',
      'pizza',
      'drinks',
      'waiter',
      'cashier',
      'admin',
    ];
    const accounts = new Map<string, Staff>([['admin', admin]]);
    for (const u of users) if (!accounts.has(u)) accounts.set(u, await Staff.as(app, u));
    const staff = users.map((u) => accounts.get(u)!);
    const screens: Record<string, string> = {
      waiter: '/api/waiter/pending',
      cashier: '/api/tables',
      admin: '/api/tables',
      grill: '/api/station/items',
      karahi: '/api/station/items',
      pizza: '/api/station/items',
      drinks: '/api/station/items',
    };
    const items = [
      { sizeId: await size(db, 'Chicken Tikka'), qty: 2 },
      { sizeId: await size(db, 'Margherita', 'Large'), qty: 1 },
      { sizeId: await size(db, 'Mint Margarita'), qty: 3 },
    ];

    const started = Date.now();
    const results = await Promise.all([
      ...phones.flatMap((p) => {
        const key = idem();
        return [p.order(items, key), p.order(items, key)]; // double tap
      }),
      ...staff.map((s, i) => s.get(screens[users[i]!]!)),
    ]);
    const elapsed = Date.now() - started;

    expect(results.map((r) => r.statusCode).filter((c) => c >= 300)).toEqual([]);
    expect(await db.select().from(orders)).toHaveLength(15);
    expect(elapsed).toBeLessThan(5000);

    const pending = (await staff[0]!.get('/api/waiter/pending')).json();
    expect(pending).toHaveLength(15);
  });

  it('one phone spamming is still limited, without blocking other phones on the same Wi-Fi (NFR-5)', async () => {
    const { app, db } = await testApp();
    close = () => app.close();
    const tokens = (await db.select().from(diningTables).orderBy(diningTables.id)).map((t) => t.qrToken);
    const spammer = await Phone.join(app, tokens[0]!);
    const neighbour = await Phone.join(app, tokens[1]!);
    const codes: number[] = [];
    for (let i = 0; i < 12; i++)
      codes.push((await spammer.req('POST', '/api/public/calls', { type: 'WAITER' })).statusCode);
    expect(codes.slice(0, 10).every((c) => c === 200)).toBe(true);
    expect(codes.at(-1)).toBe(429);
    expect((await neighbour.req('POST', '/api/public/calls', { type: 'WAITER' })).statusCode).toBe(200);
  });
});

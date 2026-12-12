import { describe, it, expect } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import bcrypt from 'bcryptjs';
import type { PgTable } from 'drizzle-orm/pg-core';
import type { Db } from './client.js';
import { testDb } from '../test/helpers.js';
import { seedDemo, isEmpty, DEMO_PASSWORD, TABLE_COUNT } from './seed.js';
import * as t from './schema.js';

const count = async (db: Db, table: PgTable) =>
  (await db.select({ n: sql<number>`count(*)::int` }).from(table))[0]!.n;

describe('demo seed (FR-70, FR-71)', async () => {
  it('fills a fresh database with a usable restaurant', async () => {
    const db = await testDb(false);
    expect(await isEmpty(db)).toBe(true);
    await seedDemo(db);
    expect(await isEmpty(db)).toBe(false);

    expect((await db.select().from(t.stations).orderBy(t.stations.id)).map((s) => s.name)).toEqual([
      'Grill / BBQ',
      'Karahi & Handi',
      'Pizza',
      'Drinks',
    ]);
    expect(await count(db, t.diningTables)).toBe(TABLE_COUNT);
    expect(await count(db, t.menuItems)).toBeGreaterThanOrEqual(20);

    // Every item has at least one size, and every price is a positive whole number of rupees.
    const items = await db.select().from(t.menuItems);
    for (const item of items) {
      const sizes = await db.select().from(t.itemSizes).where(eq(t.itemSizes.menuItemId, item.id));
      expect(sizes.length, item.name).toBeGreaterThan(0);
      for (const s of sizes) expect(Number.isInteger(s.price) && s.price > 0).toBe(true);
    }

    // One account per role; station accounts are tied to a station.
    const staff = await db.select().from(t.staff).orderBy(t.staff.id);
    for (const role of ['ADMIN', 'CASHIER', 'WAITER', 'STATION'] as const) {
      expect(staff.some((s) => s.role === role)).toBe(true);
    }
    for (const s of staff.filter((s) => s.role === 'STATION')) expect(s.stationId).not.toBeNull();
    expect(bcrypt.compareSync(DEMO_PASSWORD, staff[0]!.passwordHash)).toBe(true);

    // QR tokens are unique and long enough to be unguessable.
    const tokens = (await db.select().from(t.diningTables)).map((d) => d.qrToken);
    expect(new Set(tokens).size).toBe(TABLE_COUNT);
    for (const tok of tokens) expect(tok.length).toBeGreaterThanOrEqual(22);
  });

  it('reset wipes activity and restores the fresh state', async () => {
    const db = await testDb(false);
    await seedDemo(db);
    const [table] = (await db.select().from(t.diningTables).orderBy(t.diningTables.id)) as [
      typeof t.diningTables.$inferSelect,
    ];
    const [session] = await db.insert(t.tableSessions).values({ tableId: table.id }).returning();
    await db.insert(t.auditLog).values({ action: 'TEST', entity: 'table_session', entityId: session!.id });

    await seedDemo(db);
    expect(await count(db, t.tableSessions)).toBe(0);
    expect(await count(db, t.auditLog)).toBe(0);
    expect((await db.select().from(t.stations).orderBy(t.stations.id))[0]!.id).toBe(1);
    expect(await count(db, t.diningTables)).toBe(TABLE_COUNT);
  });

  it('allows only one open visit per table', async () => {
    const db = await testDb(false);
    await seedDemo(db);
    const [table] = (await db.select().from(t.diningTables).orderBy(t.diningTables.id)) as [
      typeof t.diningTables.$inferSelect,
    ];
    await db.insert(t.tableSessions).values({ tableId: table.id });
    await expect(db.insert(t.tableSessions).values({ tableId: table.id })).rejects.toMatchObject({
      cause: { code: '23505' }, // unique violation
    });
    // A closed visit does not block a new one.
    await db.update(t.tableSessions).set({ status: 'CLOSED' });
    await expect(db.insert(t.tableSessions).values({ tableId: table.id })).resolves.toBeDefined();
  });

  it('enforces foreign keys', async () => {
    const db = await testDb(false);
    await expect(db.insert(t.tableSessions).values({ tableId: 999 })).rejects.toMatchObject({
      cause: { code: '23503' }, // foreign key violation
    });
  });
});

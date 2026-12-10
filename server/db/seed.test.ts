import { describe, it, expect } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import bcrypt from 'bcryptjs';
import type { SQLiteTable } from 'drizzle-orm/sqlite-core';
import { openDb, type Db } from './client.js';
import { seedDemo, isEmpty, DEMO_PASSWORD, TABLE_COUNT } from './seed.js';
import * as t from './schema.js';

const count = (db: Db, table: SQLiteTable) =>
  db
    .select({ n: sql<number>`count(*)` })
    .from(table)
    .get()!.n;

describe('demo seed (FR-70, FR-71)', () => {
  it('fills a fresh database with a usable restaurant', () => {
    const db = openDb(':memory:');
    expect(isEmpty(db)).toBe(true);
    seedDemo(db);
    expect(isEmpty(db)).toBe(false);

    expect(
      db
        .select()
        .from(t.stations)
        .all()
        .map((s) => s.name),
    ).toEqual(['Grill / BBQ', 'Karahi & Handi', 'Pizza', 'Drinks']);
    expect(count(db, t.diningTables)).toBe(TABLE_COUNT);
    expect(count(db, t.menuItems)).toBeGreaterThanOrEqual(20);

    // Every item has at least one size, and every price is a positive whole number of rupees.
    const items = db.select().from(t.menuItems).all();
    for (const item of items) {
      const sizes = db.select().from(t.itemSizes).where(eq(t.itemSizes.menuItemId, item.id)).all();
      expect(sizes.length, item.name).toBeGreaterThan(0);
      for (const s of sizes) expect(Number.isInteger(s.price) && s.price > 0).toBe(true);
    }

    // One account per role; station accounts are tied to a station.
    const staff = db.select().from(t.staff).all();
    for (const role of ['ADMIN', 'CASHIER', 'WAITER', 'STATION'] as const) {
      expect(staff.some((s) => s.role === role)).toBe(true);
    }
    for (const s of staff.filter((s) => s.role === 'STATION')) expect(s.stationId).not.toBeNull();
    expect(bcrypt.compareSync(DEMO_PASSWORD, staff[0]!.passwordHash)).toBe(true);

    // QR tokens are unique and long enough to be unguessable.
    const tokens = db
      .select()
      .from(t.diningTables)
      .all()
      .map((d) => d.qrToken);
    expect(new Set(tokens).size).toBe(TABLE_COUNT);
    for (const tok of tokens) expect(tok.length).toBeGreaterThanOrEqual(22);
  });

  it('reset wipes activity and restores the fresh state', () => {
    const db = openDb(':memory:');
    seedDemo(db);
    const table = db.select().from(t.diningTables).get()!;
    const session = db.insert(t.tableSessions).values({ tableId: table.id }).returning().get();
    db.insert(t.auditLog).values({ action: 'TEST', entity: 'table_session', entityId: session.id }).run();

    seedDemo(db);
    expect(count(db, t.tableSessions)).toBe(0);
    expect(count(db, t.auditLog)).toBe(0);
    expect(db.select().from(t.stations).get()!.id).toBe(1);
    expect(count(db, t.diningTables)).toBe(TABLE_COUNT);
  });

  it('allows only one open visit per table', () => {
    const db = openDb(':memory:');
    seedDemo(db);
    const table = db.select().from(t.diningTables).get()!;
    db.insert(t.tableSessions).values({ tableId: table.id }).run();
    expect(() => db.insert(t.tableSessions).values({ tableId: table.id }).run()).toThrow(/UNIQUE/);
    // A closed visit does not block a new one.
    db.update(t.tableSessions).set({ status: 'CLOSED' }).run();
    expect(() => db.insert(t.tableSessions).values({ tableId: table.id }).run()).not.toThrow();
  });

  it('enforces foreign keys', () => {
    const db = openDb(':memory:');
    expect(() => db.insert(t.tableSessions).values({ tableId: 999 }).run()).toThrow(/FOREIGN KEY/);
  });
});

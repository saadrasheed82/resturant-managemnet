import { beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { openDb, type Db } from '../db/client.js';
import { seedDemo } from '../db/seed.js';
import { itemSizes, menuItems } from '../db/schema.js';
import { AppError } from '../lib/errors.js';
import { priceOrder } from './pricing.js';

let db: Db;

function size(itemName: string, sizeName?: string) {
  const rows = db
    .select({
      id: itemSizes.id,
      price: itemSizes.price,
      name: itemSizes.name,
      itemId: menuItems.id,
      stationId: menuItems.stationId,
    })
    .from(itemSizes)
    .innerJoin(menuItems, eq(itemSizes.menuItemId, menuItems.id))
    .where(eq(menuItems.name, itemName))
    .all();
  const r = sizeName ? rows.find((x) => x.name === sizeName) : rows[0];
  if (!r) throw new Error(`no size for ${itemName} ${sizeName ?? ''}`);
  return r;
}

function errorOf(fn: () => unknown): AppError {
  try {
    fn();
  } catch (e) {
    if (e instanceof AppError) return e;
    throw e;
  }
  throw new Error('expected an error');
}

beforeEach(() => {
  db = openDb(':memory:');
  seedDemo(db);
});

describe('priceOrder (FR-4, FR-59, NFR-2)', () => {
  it('prices lines from the menu with snapshots and station', () => {
    const tikka = size('Chicken Tikka');
    const kabab = size('Seekh Kabab', '8 pcs');
    const order = priceOrder(db, [
      { sizeId: tikka.id, qty: 2, note: ' less spicy ' },
      { sizeId: kabab.id, qty: 1 },
    ]);
    expect(order.lines[0]).toEqual({
      menuItemId: tikka.itemId,
      sizeId: tikka.id,
      stationId: tikka.stationId,
      nameSnapshot: 'Chicken Tikka',
      sizeSnapshot: 'Regular',
      unitPrice: 650,
      qty: 2,
      note: 'less spicy',
      lineTotal: 1300,
    });
    expect(order.lines[1]).toMatchObject({
      sizeSnapshot: '8 pcs',
      unitPrice: 1350,
      note: '',
      lineTotal: 1350,
    });
    expect(order.total).toBe(2650);
  });

  it('ignores any price the client sends', () => {
    const tikka = size('Chicken Tikka');
    const tampered = { sizeId: tikka.id, qty: 1, unitPrice: 1, price: 1, lineTotal: 1 };
    const order = priceOrder(db, [tampered as never]);
    expect(order.lines[0]!.unitPrice).toBe(650);
    expect(order.total).toBe(650);
  });

  it('uses the current price; the returned snapshot does not change when the menu does', () => {
    const tikka = size('Chicken Tikka');
    const first = priceOrder(db, [{ sizeId: tikka.id, qty: 1 }]);
    db.update(itemSizes).set({ price: 700 }).where(eq(itemSizes.id, tikka.id)).run();
    const second = priceOrder(db, [{ sizeId: tikka.id, qty: 1 }]);
    expect(first.lines[0]!.unitPrice).toBe(650);
    expect(second.lines[0]!.unitPrice).toBe(700);
  });

  it('rejects sold-out items with their names, even if the client sends them (FR-2)', () => {
    const tikka = size('Chicken Tikka');
    const kabab = size('Seekh Kabab');
    db.update(menuItems).set({ soldOut: true }).where(eq(menuItems.id, tikka.itemId)).run();
    const err = errorOf(() =>
      priceOrder(db, [
        { sizeId: kabab.id, qty: 1 },
        { sizeId: tikka.id, qty: 1 },
      ]),
    );
    expect(err.status).toBe(409);
    expect(err.code).toBe('SOLD_OUT');
    expect(err.message).toContain('Chicken Tikka');
  });

  it('rejects unknown, inactive items and inactive sizes', () => {
    const tikka = size('Chicken Tikka');
    expect(errorOf(() => priceOrder(db, [{ sizeId: 999_999, qty: 1 }])).code).toBe('ITEM_UNAVAILABLE');

    db.update(itemSizes).set({ active: false }).where(eq(itemSizes.id, tikka.id)).run();
    expect(errorOf(() => priceOrder(db, [{ sizeId: tikka.id, qty: 1 }])).code).toBe('ITEM_UNAVAILABLE');

    db.update(itemSizes).set({ active: true }).where(eq(itemSizes.id, tikka.id)).run();
    db.update(menuItems).set({ active: false }).where(eq(menuItems.id, tikka.itemId)).run();
    expect(errorOf(() => priceOrder(db, [{ sizeId: tikka.id, qty: 1 }])).code).toBe('ITEM_UNAVAILABLE');
  });

  it('rejects bad quantities, empty orders and long notes', () => {
    const tikka = size('Chicken Tikka');
    for (const bad of [
      [],
      [{ sizeId: tikka.id, qty: 0 }],
      [{ sizeId: tikka.id, qty: 1.5 }],
      [{ sizeId: tikka.id, qty: 21 }],
      [{ sizeId: tikka.id, qty: -1 }],
      [{ sizeId: tikka.id, qty: 1, note: 'x'.repeat(141) }],
      [{ sizeId: String(tikka.id), qty: 1 }],
    ]) {
      const err = errorOf(() => priceOrder(db, bad as never));
      expect(err.status).toBe(400);
      expect(err.code).toBe('INVALID_INPUT');
    }
  });

  it('allows the same item twice as separate lines (different notes)', () => {
    const tikka = size('Chicken Tikka');
    const order = priceOrder(db, [
      { sizeId: tikka.id, qty: 1, note: 'well done' },
      { sizeId: tikka.id, qty: 1 },
    ]);
    expect(order.lines).toHaveLength(2);
    expect(order.total).toBe(1300);
  });
});

// Pricing service (FR-2, FR-4, FR-59, NFR-2): turns the client's {sizeId, qty, note} lines into
// priced lines using today's menu. Any price the client sends is never read.
import { eq, inArray } from 'drizzle-orm';
import type { Conn } from '../db/client.js';
import { itemSizes, menuItems } from '../db/schema.js';
import { badRequest, conflict } from '../lib/errors.js';
import { lineTotal, sum } from '../../shared/money.js';
import { orderLinesInput, type OrderLineInput } from '../../shared/orders.js';

export interface PricedLine {
  menuItemId: number;
  sizeId: number;
  stationId: number;
  /** Snapshots stored on the order line so later menu changes do not alter the bill (NFR-2). */
  nameSnapshot: string;
  sizeSnapshot: string;
  unitPrice: number;
  qty: number;
  note: string;
  lineTotal: number;
}

export interface PricedOrder {
  lines: PricedLine[];
  total: number;
}

/**
 * Price an order. Throws 400 INVALID_INPUT for bad input, 400 ITEM_UNAVAILABLE for unknown or
 * inactive items or sizes, and 409 SOLD_OUT naming the sold-out items.
 * Pass a transaction as `db` so the prices read are the ones the order is saved with.
 */
export async function priceOrder(db: Conn, input: readonly OrderLineInput[]): Promise<PricedOrder> {
  const parsed = orderLinesInput.safeParse(input);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    throw badRequest(`${first?.path.join('.') || 'items'}: ${first?.message ?? 'invalid'}`, 'INVALID_INPUT');
  }
  const lines = parsed.data;

  const sizeIds = [...new Set(lines.map((l) => l.sizeId))];
  const rows = await db
    .select({
      sizeId: itemSizes.id,
      sizeName: itemSizes.name,
      price: itemSizes.price,
      sizeActive: itemSizes.active,
      menuItemId: menuItems.id,
      itemName: menuItems.name,
      stationId: menuItems.stationId,
      itemActive: menuItems.active,
      soldOut: menuItems.soldOut,
    })
    .from(itemSizes)
    .innerJoin(menuItems, eq(itemSizes.menuItemId, menuItems.id))
    .where(inArray(itemSizes.id, sizeIds));
  const bySize = new Map(rows.map((r) => [r.sizeId, r]));

  const unavailable = sizeIds.filter((id) => {
    const r = bySize.get(id);
    return !r || !r.sizeActive || !r.itemActive;
  });
  if (unavailable.length > 0) {
    throw badRequest('Some items are no longer on the menu. Please refresh the menu.', 'ITEM_UNAVAILABLE');
  }

  const soldOut = [...new Set(rows.filter((r) => r.soldOut).map((r) => r.itemName))];
  if (soldOut.length > 0) {
    throw conflict(`Sold out: ${soldOut.join(', ')}. Please remove from your order.`, 'SOLD_OUT');
  }

  const priced = lines.map((l): PricedLine => {
    const r = bySize.get(l.sizeId)!;
    return {
      menuItemId: r.menuItemId,
      sizeId: r.sizeId,
      stationId: r.stationId,
      nameSnapshot: r.itemName,
      sizeSnapshot: r.sizeName,
      unitPrice: r.price,
      qty: l.qty,
      note: l.note,
      lineTotal: lineTotal(r.price, l.qty),
    };
  });
  return { lines: priced, total: sum(priced.map((l) => l.lineTotal)) };
}

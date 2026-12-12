// Orders and item statuses (FR-4..8, FR-20, 21, 23, 31, 41). Every status check happens inside the
// transaction that changes it, so two staff tapping at once cannot both succeed.
import { and, eq, inArray } from 'drizzle-orm';
import type { Conn, Db } from '../db/client.js';
import { devices, orderItems, orders, tableSessions } from '../db/schema.js';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import { audit } from './audit.js';
import { deviceOpenSession, openSessionFor, type DeviceRow } from './devices.js';
import { priceOrder } from './pricing.js';
import type { OrderLineInput } from '../../shared/orders.js';
import type { ItemStatus } from '../../shared/enums.js';
import type { StaffUser } from '../auth/sessions.js';

export interface PlacedOrder {
  orderId: number;
  sessionId: number;
  tableId: number;
  status: 'PENDING' | 'CONFIRMED';
  /** false when this request repeated an earlier one (same idempotency key) */
  created: boolean;
}

function insertLines(tx: Conn, orderId: number, lines: OrderLineInput[], confirmed: boolean, now: Date) {
  const priced = priceOrder(tx, lines);
  tx.insert(orderItems)
    .values(
      priced.lines.map((l) => ({
        orderId,
        menuItemId: l.menuItemId,
        sizeId: l.sizeId,
        stationId: l.stationId,
        nameSnapshot: l.nameSnapshot,
        sizeSnapshot: l.sizeSnapshot,
        unitPrice: l.unitPrice,
        qty: l.qty,
        note: l.note,
        status: (confirmed ? 'NEW' : 'AWAITING') as ItemStatus,
        sentAt: confirmed ? now : null,
      })),
    )
    .run();
  return priced;
}

/**
 * A customer places an order (FR-4, 5, 8; A-5). Untrusted phones' orders wait for staff
 * confirmation; trusted phones' orders go straight to the stations.
 */
export function placeCustomerOrder(
  db: Db,
  device: DeviceRow,
  idempotencyKey: string,
  lines: OrderLineInput[],
): PlacedOrder {
  return db.transaction((tx) => {
    const existing = tx
      .select()
      .from(orders)
      .where(and(eq(orders.deviceId, device.id), eq(orders.idempotencyKey, idempotencyKey)))
      .get();
    if (existing) {
      return {
        orderId: existing.id,
        sessionId: existing.sessionId,
        tableId: device.tableId,
        status: existing.status === 'CONFIRMED' ? 'CONFIRMED' : 'PENDING',
        created: false,
      };
    }
    const fresh = tx.select().from(devices).where(eq(devices.id, device.id)).get()!;
    const sessionId = deviceOpenSession(tx, fresh, true)!;
    const confirmed = fresh.trusted;
    const now = new Date();
    const order = tx
      .insert(orders)
      .values({
        sessionId,
        deviceId: device.id,
        status: confirmed ? 'CONFIRMED' : 'PENDING',
        idempotencyKey,
        confirmedAt: confirmed ? now : null,
      })
      .returning({ id: orders.id })
      .get();
    insertLines(tx, order.id, lines, confirmed, now);
    return {
      orderId: order.id,
      sessionId,
      tableId: device.tableId,
      status: confirmed ? 'CONFIRMED' : 'PENDING',
      created: true,
    };
  });
}

/** A waiter (or cashier/admin) orders for a table: confirmed at once and logged (FR-23). */
export function placeStaffOrder(
  db: Db,
  user: StaffUser,
  tableId: number,
  idempotencyKey: string,
  lines: OrderLineInput[],
): PlacedOrder {
  return db.transaction((tx) => {
    const existing = tx
      .select()
      .from(orders)
      .where(and(eq(orders.placedByStaffId, user.id), eq(orders.idempotencyKey, idempotencyKey)))
      .get();
    if (existing) {
      return {
        orderId: existing.id,
        sessionId: existing.sessionId,
        tableId,
        status: 'CONFIRMED',
        created: false,
      };
    }
    const now = new Date();
    const sessionId = openSessionFor(tx, tableId, true)!;
    const order = tx
      .insert(orders)
      .values({
        sessionId,
        placedByStaffId: user.id,
        status: 'CONFIRMED',
        idempotencyKey,
        confirmedById: user.id,
        confirmedAt: now,
      })
      .returning({ id: orders.id })
      .get();
    const priced = insertLines(tx, order.id, lines, true, now);
    audit(tx, user.id, 'order.staff_place', 'order', order.id, { tableId, total: priced.total });
    return { orderId: order.id, sessionId, tableId, status: 'CONFIRMED', created: true };
  });
}

function loadOrderWithTable(tx: Conn, orderId: number) {
  const row = tx
    .select({ order: orders, tableId: tableSessions.tableId, sessionStatus: tableSessions.status })
    .from(orders)
    .innerJoin(tableSessions, eq(tableSessions.id, orders.sessionId))
    .where(eq(orders.id, orderId))
    .get();
  if (!row) throw notFound('Order not found');
  return row;
}

const ORDER_STATE_MSG: Record<string, string> = {
  CONFIRMED: 'This order was already confirmed.',
  REJECTED: 'This order was already rejected.',
  CANCELLED: 'The customer cancelled this order.',
};

/** Confirm a phone's order: items go to the stations and the phone becomes trusted (FR-20, A-5). */
export function confirmOrder(db: Db, user: StaffUser, orderId: number): { tableId: number } {
  return db.transaction((tx) => {
    const { order, tableId } = loadOrderWithTable(tx, orderId);
    if (order.status !== 'PENDING') throw conflict(ORDER_STATE_MSG[order.status] ?? 'Already handled.');
    const now = new Date();
    tx.update(orders)
      .set({ status: 'CONFIRMED', confirmedById: user.id, confirmedAt: now })
      .where(eq(orders.id, orderId))
      .run();
    tx.update(orderItems)
      .set({ status: 'NEW', sentAt: now })
      .where(and(eq(orderItems.orderId, orderId), eq(orderItems.status, 'AWAITING')))
      .run();
    if (order.deviceId !== null) {
      tx.update(devices).set({ trusted: true }).where(eq(devices.id, order.deviceId)).run();
    }
    audit(tx, user.id, 'order.confirm', 'order', orderId, { tableId });
    return { tableId };
  });
}

/** Reject a phone's order with a reason the customer will see (FR-20). */
export function rejectOrder(db: Db, user: StaffUser, orderId: number, reason: string): { tableId: number } {
  return db.transaction((tx) => {
    const { order, tableId } = loadOrderWithTable(tx, orderId);
    if (order.status !== 'PENDING') throw conflict(ORDER_STATE_MSG[order.status] ?? 'Already handled.');
    const now = new Date();
    tx.update(orders)
      .set({ status: 'REJECTED', rejectReason: reason, confirmedById: user.id, confirmedAt: now })
      .where(eq(orders.id, orderId))
      .run();
    tx.update(orderItems)
      .set({ status: 'CANCELLED', cancelledAt: now, cancelReason: reason, cancelledById: user.id })
      .where(eq(orderItems.orderId, orderId))
      .run();
    audit(tx, user.id, 'order.reject', 'order', orderId, { tableId, reason });
    return { tableId };
  });
}

/** The customer cancels their own order, only while it still awaits confirmation (FR-7). */
export function cancelOwnOrder(db: Db, device: DeviceRow, orderId: number): { tableId: number } {
  return db.transaction((tx) => {
    const { order, tableId, sessionStatus } = loadOrderWithTable(tx, orderId);
    if (order.deviceId !== device.id) throw forbidden('You can only cancel orders from this phone.');
    if (sessionStatus !== 'OPEN') throw conflict('This visit has ended.');
    if (order.status !== 'PENDING') {
      throw conflict('This order is already with the kitchen and cannot be cancelled. Please ask a waiter.');
    }
    const now = new Date();
    tx.update(orders).set({ status: 'CANCELLED' }).where(eq(orders.id, orderId)).run();
    tx.update(orderItems)
      .set({ status: 'CANCELLED', cancelledAt: now, cancelReason: 'Cancelled by customer' })
      .where(eq(orderItems.orderId, orderId))
      .run();
    audit(tx, null, 'order.cancel_by_customer', 'order', orderId, { tableId, deviceId: device.id });
    return { tableId };
  });
}

function loadItem(tx: Conn, itemId: number) {
  const row = tx
    .select({ item: orderItems, tableId: tableSessions.tableId, sessionStatus: tableSessions.status })
    .from(orderItems)
    .innerJoin(orders, eq(orders.id, orderItems.orderId))
    .innerJoin(tableSessions, eq(tableSessions.id, orders.sessionId))
    .where(eq(orderItems.id, itemId))
    .get();
  if (!row) throw notFound('Item not found');
  return row;
}

const NEXT_STATION_STATUS: Partial<Record<ItemStatus, ItemStatus>> = { NEW: 'PREPARING', PREPARING: 'READY' };

/** A station moves its own item one step forward: New → Preparing → Ready (FR-31). */
export function advanceStationItem(
  db: Db,
  user: StaffUser,
  itemId: number,
  to: 'PREPARING' | 'READY',
): { tableId: number } {
  return db.transaction((tx) => {
    const { item, tableId } = loadItem(tx, itemId);
    if (user.stationId === null || item.stationId !== user.stationId) {
      throw forbidden('This item belongs to another station.');
    }
    if (NEXT_STATION_STATUS[item.status] !== to) {
      throw conflict(`This item is ${item.status.toLowerCase()} and cannot be marked ${to.toLowerCase()}.`);
    }
    const now = new Date();
    tx.update(orderItems)
      .set(to === 'PREPARING' ? { status: to, preparingAt: now } : { status: to, readyAt: now })
      .where(eq(orderItems.id, itemId))
      .run();
    return { tableId };
  });
}

/** A waiter marks a ready item served (FR-21). */
export function serveItem(db: Db, itemId: number): { tableId: number } {
  return db.transaction((tx) => {
    const { item, tableId } = loadItem(tx, itemId);
    if (item.status !== 'READY') throw conflict(`This item is ${item.status.toLowerCase()}, not ready.`);
    tx.update(orderItems)
      .set({ status: 'SERVED', servedAt: new Date() })
      .where(eq(orderItems.id, itemId))
      .run();
    return { tableId };
  });
}

const CANCELLABLE: ItemStatus[] = ['NEW', 'PREPARING', 'READY'];

/** Cashier/admin cancels a confirmed item with a reason (FR-41). */
export function cancelItem(db: Db, user: StaffUser, itemId: number, reason: string): { tableId: number } {
  return db.transaction((tx) => {
    const { item, tableId, sessionStatus } = loadItem(tx, itemId);
    if (sessionStatus !== 'OPEN') throw conflict('This bill is already paid.');
    if (!CANCELLABLE.includes(item.status)) {
      const why =
        item.status === 'SERVED'
          ? 'Served items cannot be cancelled. Give a discount instead.'
          : item.status === 'AWAITING'
            ? 'This order is not confirmed yet. Reject the order instead.'
            : 'This item is already cancelled.';
      throw conflict(why);
    }
    tx.update(orderItems)
      .set({ status: 'CANCELLED', cancelledAt: new Date(), cancelReason: reason, cancelledById: user.id })
      .where(eq(orderItems.id, itemId))
      .run();
    audit(tx, user.id, 'item.cancel', 'order_item', itemId, {
      tableId,
      name: item.nameSnapshot,
      size: item.sizeSnapshot,
      qty: item.qty,
      unitPrice: item.unitPrice,
      previousStatus: item.status,
      reason,
    });
    return { tableId };
  });
}

/** Ids of a session's orders, for queries that need all lines of a visit. */
export function sessionOrderIds(db: Conn, sessionId: number): number[] {
  return db
    .select({ id: orders.id })
    .from(orders)
    .where(eq(orders.sessionId, sessionId))
    .all()
    .map((r) => r.id);
}

export function itemsOfOrders(db: Conn, orderIds: number[]) {
  if (orderIds.length === 0) return [];
  return db
    .select()
    .from(orderItems)
    .where(inArray(orderItems.orderId, orderIds))
    .orderBy(orderItems.id)
    .all();
}

export function assertReason(reason: unknown): string {
  if (typeof reason !== 'string' || reason.trim().length < 2)
    throw badRequest('Please give a reason.', 'REASON_REQUIRED');
  return reason.trim().slice(0, 200);
}

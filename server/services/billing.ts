// Bills, discounts, payments and cash closing (FR-10, 40-45). All totals come from shared/money.ts.
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import type { Conn, Db } from '../db/client.js';
import {
  diningTables,
  discounts,
  orders,
  payments,
  settings,
  staff,
  tableCalls,
  tableSessions,
  cashClosings,
} from '../db/schema.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import { audit } from './audit.js';
import { itemsOfOrders, sessionOrderIds } from './orders.js';
import { computeBill, discountAmount, isValidDiscount, MAX_MONEY } from '../../shared/money.js';
import { businessDate } from '../../shared/time.js';
import type { DiscountKind, ItemStatus, PaymentMethod } from '../../shared/enums.js';
import type { StaffUser } from '../auth/sessions.js';
import type { BillView } from '../../shared/views.js';

/** Lines that are on the bill: confirmed lines (cancelled ones shown struck through). */
const ON_BILL: ItemStatus[] = ['NEW', 'PREPARING', 'READY', 'SERVED', 'CANCELLED'];

export function getSession(db: Conn, sessionId: number) {
  const s = db
    .select({ session: tableSessions, tableLabel: diningTables.label })
    .from(tableSessions)
    .innerJoin(diningTables, eq(diningTables.id, tableSessions.tableId))
    .where(eq(tableSessions.id, sessionId))
    .get();
  if (!s) throw notFound('Table visit not found');
  return s;
}

/** The bill for a visit, exactly as both the cashier and the customer see it (FR-10, FR-40). */
export function buildBill(db: Conn, sessionId: number): BillView {
  const { session, tableLabel } = getSession(db, sessionId);
  const orderIds = db
    .select({ id: orders.id })
    .from(orders)
    .where(and(eq(orders.sessionId, sessionId), eq(orders.status, 'CONFIRMED')))
    .all()
    .map((r) => r.id);
  const items = itemsOfOrders(db, orderIds).filter((i) => ON_BILL.includes(i.status));
  // Lines cancelled when their order was rejected never reach here: rejected orders are excluded above.
  const disc = db
    .select({ d: discounts, staffName: staff.name })
    .from(discounts)
    .innerJoin(staff, eq(staff.id, discounts.staffId))
    .where(eq(discounts.sessionId, sessionId))
    .orderBy(asc(discounts.id))
    .all();

  const bill = computeBill(
    items.map((i) => ({ id: i.id, unitPrice: i.unitPrice, qty: i.qty, cancelled: i.status === 'CANCELLED' })),
    disc.map(({ d }) => ({ id: d.id, orderItemId: d.orderItemId, kind: d.kind, value: d.value })),
  );
  const byId = new Map(bill.lines.map((l) => [l.id, l]));

  const pending = db
    .select({ n: sql<number>`count(*)` })
    .from(orders)
    .where(and(eq(orders.sessionId, sessionId), eq(orders.status, 'PENDING')))
    .get()!.n;

  const payment = db.select().from(payments).where(eq(payments.sessionId, sessionId)).get();
  const settingsRow = db.select().from(settings).get();

  return {
    sessionId,
    tableId: session.tableId,
    tableLabel,
    status: session.status,
    openedAt: session.openedAt.getTime(),
    closedAt: session.closedAt?.getTime() ?? null,
    restaurantName: settingsRow?.restaurantName ?? 'Restaurant',
    lines: items.map((i) => {
      const b = byId.get(i.id)!;
      return {
        id: i.id,
        name: i.nameSnapshot,
        size: i.sizeSnapshot,
        qty: i.qty,
        unitPrice: i.unitPrice,
        note: i.note,
        status: i.status,
        lineTotal: b.lineTotal,
        discount: b.discount,
        net: b.net,
        cancelReason: i.cancelReason,
      };
    }),
    discounts: disc.map(({ d, staffName }) => ({
      id: d.id,
      orderItemId: d.orderItemId,
      kind: d.kind,
      value: d.value,
      amount: bill.discountAmounts.get(d.id) ?? 0,
      reason: d.reason,
      staffName,
    })),
    subtotal: bill.subtotal,
    discountTotal: bill.discountTotal,
    total: bill.total,
    unservedCount: items.filter((i) => i.status === 'NEW' || i.status === 'PREPARING' || i.status === 'READY')
      .length,
    pendingOrders: pending,
    payment: payment
      ? {
          billNo: payment.billNo,
          method: payment.method,
          total: payment.total,
          paidAt: payment.paidAt.getTime(),
        }
      : null,
  };
}

/** Add a discount to a line or the whole bill (FR-41). Amount is worked out by the server. */
export function addDiscount(
  db: Db,
  user: StaffUser,
  sessionId: number,
  input: { orderItemId: number | null; kind: DiscountKind; value: number; reason: string },
): { tableId: number } {
  if (!isValidDiscount(input.kind, input.value)) {
    throw badRequest(
      input.kind === 'PERCENT'
        ? 'Percent must be a whole number from 1 to 100.'
        : 'Amount must be a whole number of rupees above 0.',
      'INVALID_DISCOUNT',
    );
  }
  return db.transaction((tx) => {
    const { session } = getSession(tx, sessionId);
    if (session.status !== 'OPEN') throw conflict('This bill is already paid.');
    const before = buildBill(tx, sessionId);
    if (input.orderItemId !== null) {
      const line = before.lines.find((l) => l.id === input.orderItemId);
      if (!line) throw badRequest('That item is not on this bill.');
      if (line.status === 'CANCELLED') throw conflict('That item is cancelled.');
      if (line.net === 0) throw conflict('That item is already fully discounted.');
    } else if (before.total === 0) {
      throw conflict('Nothing left to discount on this bill.');
    }
    const amountNow =
      input.orderItemId !== null
        ? (() => {
            const line = before.lines.find((l) => l.id === input.orderItemId)!;
            return discountAmount(input.kind, input.value, line.lineTotal, line.net);
          })()
        : discountAmount(input.kind, input.value, before.subtotal - lineDiscountSum(before), before.total);
    const row = tx
      .insert(discounts)
      .values({
        sessionId,
        orderItemId: input.orderItemId,
        kind: input.kind,
        value: input.value,
        amount: amountNow,
        reason: input.reason,
        staffId: user.id,
      })
      .returning({ id: discounts.id })
      .get();
    audit(tx, user.id, 'discount.add', 'discount', row.id, {
      tableId: session.tableId,
      sessionId,
      orderItemId: input.orderItemId,
      kind: input.kind,
      value: input.value,
      amount: amountNow,
      reason: input.reason,
    });
    return { tableId: session.tableId };
  });
}

function lineDiscountSum(b: BillView): number {
  return b.lines.reduce((s, l) => s + l.discount, 0);
}

export function getCutoff(db: Conn): string {
  return db.select({ c: settings.businessDayCutoff }).from(settings).get()?.c ?? '04:00';
}

/**
 * Mark the bill paid; this closes the visit and frees the table (FR-42, FR-45).
 * Pending orders must be confirmed or rejected first. Unserved items need `confirmUnserved`.
 */
export function payBill(
  db: Db,
  user: StaffUser,
  sessionId: number,
  method: PaymentMethod,
  confirmUnserved: boolean,
): { tableId: number; billNo: number; total: number } {
  return db.transaction((tx) => {
    const bill = buildBill(tx, sessionId);
    if (bill.status !== 'OPEN') throw conflict('This bill is already paid.');
    if (bill.pendingOrders > 0) {
      throw conflict(
        'This table has orders waiting for confirmation. Confirm or reject them first.',
        'PENDING_ORDERS',
      );
    }
    if (bill.unservedCount > 0 && !confirmUnserved) {
      throw conflict(
        `${bill.unservedCount} item(s) are not served yet. Cancel them, or confirm they should be charged.`,
        'UNSERVED_ITEMS',
      );
    }
    const now = new Date();
    const billNo =
      (tx
        .select({ m: sql<number | null>`max(${payments.billNo})` })
        .from(payments)
        .get()?.m ?? 0) + 1;
    const date = businessDate(now, getCutoff(tx));
    tx.insert(payments)
      .values({
        sessionId,
        billNo,
        total: bill.total,
        method,
        staffId: user.id,
        businessDate: date,
        paidAt: now,
      })
      .run();
    tx.update(tableSessions)
      .set({ status: 'CLOSED', closedAt: now })
      .where(eq(tableSessions.id, sessionId))
      .run();
    tx.update(tableCalls)
      .set({ status: 'DONE', handledById: user.id, handledAt: now })
      .where(and(eq(tableCalls.tableId, bill.tableId), eq(tableCalls.status, 'OPEN')))
      .run();
    audit(tx, user.id, 'payment.record', 'payment', billNo, {
      tableId: bill.tableId,
      sessionId,
      method,
      total: bill.total,
      subtotal: bill.subtotal,
      discountTotal: bill.discountTotal,
      unservedCharged: bill.unservedCount,
    });
    return { tableId: bill.tableId, billNo, total: bill.total };
  });
}

/** Open tables with running totals for the cashier (FR-40). */
export function openTables(db: Conn) {
  const tables = db
    .select()
    .from(diningTables)
    .where(eq(diningTables.active, true))
    .orderBy(diningTables.id)
    .all();
  const open = db.select().from(tableSessions).where(eq(tableSessions.status, 'OPEN')).all();
  const calls = db.select().from(tableCalls).where(eq(tableCalls.status, 'OPEN')).all();
  const byTable = new Map(open.map((s) => [s.tableId, s]));
  return tables.map((t) => {
    const s = byTable.get(t.id);
    const bill = s ? buildBill(db, s.id) : null;
    return {
      tableId: t.id,
      label: t.label,
      sessionId: s?.id ?? null,
      openedAt: s?.openedAt.getTime() ?? null,
      total: bill?.total ?? 0,
      itemCount: bill ? bill.lines.filter((l) => l.status !== 'CANCELLED').length : 0,
      unservedCount: bill?.unservedCount ?? 0,
      pendingOrders: bill?.pendingOrders ?? 0,
      billRequested: calls.some((c) => c.tableId === t.id && c.type === 'BILL'),
      waiterCalled: calls.some((c) => c.tableId === t.id && c.type === 'WAITER'),
    };
  });
}

/** Expected cash for a business day and the closing already saved, if any (FR-44). */
export function cashSummary(db: Conn, date: string) {
  const rows = db.select().from(payments).where(eq(payments.businessDate, date)).all();
  const cash = rows.filter((p) => p.method === 'CASH').reduce((s, p) => s + p.total, 0);
  const card = rows.filter((p) => p.method === 'CARD').reduce((s, p) => s + p.total, 0);
  const closing = db
    .select({ c: cashClosings, staffName: staff.name })
    .from(cashClosings)
    .innerJoin(staff, eq(staff.id, cashClosings.staffId))
    .where(eq(cashClosings.businessDate, date))
    .get();
  return {
    businessDate: date,
    billCount: rows.length,
    expectedCash: cash,
    cardTotal: card,
    closing: closing
      ? {
          countedCash: closing.c.countedCash,
          expectedCash: closing.c.expectedCash,
          difference: closing.c.difference,
          note: closing.c.note,
          staffName: closing.staffName,
          at: closing.c.createdAt.getTime(),
        }
      : null,
  };
}

export function closeCash(db: Db, user: StaffUser, date: string, countedCash: number, note: string) {
  if (!Number.isSafeInteger(countedCash) || countedCash < 0 || countedCash > MAX_MONEY) {
    throw badRequest('Counted cash must be a whole number of rupees.');
  }
  return db.transaction((tx) => {
    const summary = cashSummary(tx, date);
    if (summary.closing) throw conflict('Cash for this day is already closed.');
    const difference = countedCash - summary.expectedCash;
    const row = tx
      .insert(cashClosings)
      .values({
        businessDate: date,
        expectedCash: summary.expectedCash,
        countedCash,
        difference,
        note,
        staffId: user.id,
      })
      .returning({ id: cashClosings.id })
      .get();
    audit(tx, user.id, 'cash.closing', 'cash_closing', row.id, {
      businessDate: date,
      expectedCash: summary.expectedCash,
      countedCash,
      difference,
      note,
    });
    return cashSummary(tx, date);
  });
}

/** Daily sales report: figures from the paid bills of one business day (FR-55). */
export function dailyReport(db: Conn, date: string) {
  const paid = db.select().from(payments).where(eq(payments.businessDate, date)).all();
  const sessionIds = paid.map((p) => p.sessionId);
  let discountTotal = 0;
  let subtotal = 0;
  const cancelled = { count: 0, value: 0 };
  const best = new Map<string, { name: string; qty: number; revenue: number }>();
  for (const sid of sessionIds) {
    const bill = buildBill(db, sid);
    discountTotal += bill.discountTotal;
    subtotal += bill.subtotal;
    for (const l of bill.lines) {
      if (l.status === 'CANCELLED') {
        cancelled.count += l.qty;
        cancelled.value += l.lineTotal;
        continue;
      }
      const key = `${l.name} (${l.size})`;
      const b = best.get(key) ?? { name: key, qty: 0, revenue: 0 };
      b.qty += l.qty;
      b.revenue += l.lineTotal;
      best.set(key, b);
    }
  }
  return {
    businessDate: date,
    billCount: paid.length,
    total: paid.reduce((s, p) => s + p.total, 0),
    cash: paid.filter((p) => p.method === 'CASH').reduce((s, p) => s + p.total, 0),
    card: paid.filter((p) => p.method === 'CARD').reduce((s, p) => s + p.total, 0),
    subtotal,
    discountTotal,
    cancelled,
    bestSellers: [...best.values()].sort((a, b) => b.qty - a.qty || b.revenue - a.revenue).slice(0, 10),
    bills: paid
      .sort((a, b) => a.billNo - b.billNo)
      .map((p) => ({
        billNo: p.billNo,
        sessionId: p.sessionId,
        total: p.total,
        method: p.method,
        paidAt: p.paidAt.getTime(),
      })),
  };
}

/** All order lines of a visit, for the customer status view (FR-6). */
export function sessionOrders(db: Conn, sessionId: number) {
  const ids = sessionOrderIds(db, sessionId);
  if (ids.length === 0) return [];
  const os = db.select().from(orders).where(inArray(orders.id, ids)).orderBy(asc(orders.id)).all();
  const items = itemsOfOrders(db, ids);
  return os.map((o) => ({
    id: o.id,
    status: o.status,
    deviceId: o.deviceId,
    byStaff: o.placedByStaffId !== null,
    rejectReason: o.rejectReason,
    createdAt: o.createdAt.getTime(),
    items: items
      .filter((i) => i.orderId === o.id)
      .map((i) => ({
        id: i.id,
        name: i.nameSnapshot,
        size: i.sizeSnapshot,
        qty: i.qty,
        unitPrice: i.unitPrice,
        note: i.note,
        status: i.status,
      })),
  }));
}

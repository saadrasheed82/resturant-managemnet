// Bills, discounts, payments and cash closing (FR-10, 40-45). All totals come from shared/money.ts.
import { and, asc, count, eq, inArray, max, sql } from 'drizzle-orm';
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
import { computeBill, discountAmount, isValidDiscount, MAX_MONEY, sum } from '../../shared/money.js';
import { businessDate } from '../../shared/time.js';
import type { DiscountKind, ItemStatus, PaymentMethod } from '../../shared/enums.js';
import type { StaffUser } from '../auth/sessions.js';
import type { BillView } from '../../shared/views.js';

/** Advisory lock key that serialises bill-number allocation. Any constant works; it only must not clash. */
const BILL_NO_LOCK = 4_242_001;
const CASH_CLOSING_LOCK = 4_242_002;

/** Lines that are on the bill: confirmed lines (cancelled ones shown struck through). */
const ON_BILL: ItemStatus[] = ['NEW', 'PREPARING', 'READY', 'SERVED', 'CANCELLED'];

/** A visit with its table label. `lock` = hold the visit row until the transaction ends. */
export async function getSession(db: Conn, sessionId: number, lock = false) {
  const q = db
    .select({ session: tableSessions, tableLabel: diningTables.label })
    .from(tableSessions)
    .innerJoin(diningTables, eq(diningTables.id, tableSessions.tableId))
    .where(eq(tableSessions.id, sessionId));
  const [s] = lock ? await q.for('no key update', { of: tableSessions }) : await q;
  if (!s) throw notFound('Table visit not found');
  return s;
}

/** The bill for a visit, exactly as both the counter and the customer see it (FR-10, FR-40). */
export async function buildBill(db: Conn, sessionId: number): Promise<BillView> {
  const { session, tableLabel } = await getSession(db, sessionId);
  const orderIds = (
    await db
      .select({ id: orders.id })
      .from(orders)
      .where(and(eq(orders.sessionId, sessionId), eq(orders.status, 'CONFIRMED')))
  ).map((r) => r.id);
  const items = (await itemsOfOrders(db, orderIds)).filter((i) => ON_BILL.includes(i.status));
  // Lines cancelled when their order was rejected never reach here: rejected orders are excluded above.
  const disc = await db
    .select({ d: discounts, staffName: staff.name })
    .from(discounts)
    .innerJoin(staff, eq(staff.id, discounts.staffId))
    .where(eq(discounts.sessionId, sessionId))
    .orderBy(asc(discounts.id));

  const bill = computeBill(
    items.map((i) => ({ id: i.id, unitPrice: i.unitPrice, qty: i.qty, cancelled: i.status === 'CANCELLED' })),
    disc.map(({ d }) => ({ id: d.id, orderItemId: d.orderItemId, kind: d.kind, value: d.value })),
  );
  const byId = new Map(bill.lines.map((l) => [l.id, l]));

  const [pendingRow] = await db
    .select({ n: count() })
    .from(orders)
    .where(and(eq(orders.sessionId, sessionId), eq(orders.status, 'PENDING')));
  const pending = pendingRow?.n ?? 0;

  const [payment] = await db.select().from(payments).where(eq(payments.sessionId, sessionId));
  const [settingsRow] = await db.select().from(settings);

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
export async function addDiscount(
  db: Db,
  user: StaffUser,
  sessionId: number,
  input: { orderItemId: number | null; kind: DiscountKind; value: number; reason: string },
): Promise<{ tableId: number }> {
  if (!isValidDiscount(input.kind, input.value)) {
    throw badRequest(
      input.kind === 'PERCENT'
        ? 'Percent must be a whole number from 1 to 100.'
        : 'Amount must be a whole number of rupees above 0.',
      'INVALID_DISCOUNT',
    );
  }
  return db.transaction(async (tx) => {
    const { session } = await getSession(tx, sessionId, true);
    if (session.status !== 'OPEN') throw conflict('This bill is already paid.');
    const before = await buildBill(tx, sessionId);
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
    const [row] = await tx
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
      .returning({ id: discounts.id });
    await audit(tx, user.id, 'discount.add', 'discount', row!.id, {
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
  return sum(b.lines.map((l) => l.discount));
}

export async function getCutoff(db: Conn): Promise<string> {
  const [row] = await db.select({ c: settings.businessDayCutoff }).from(settings);
  return row?.c ?? '04:00';
}

/**
 * Mark the bill paid; this closes the visit and frees the table (FR-42, FR-45).
 * Pending orders must be confirmed or rejected first. Unserved items need `confirmUnserved`.
 */
export async function payBill(
  db: Db,
  user: StaffUser,
  sessionId: number,
  method: PaymentMethod,
  confirmUnserved: boolean,
): Promise<{ tableId: number; billNo: number; total: number }> {
  return db.transaction(async (tx) => {
    await getSession(tx, sessionId, true); // a second Pay tap waits here, then sees the bill paid
    const bill = await buildBill(tx, sessionId);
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
    // Bill numbers are sequential: payments at two tills take turns for the next number.
    await tx.execute(sql`select pg_advisory_xact_lock(${BILL_NO_LOCK})`);
    const [last] = await tx.select({ m: max(payments.billNo) }).from(payments);
    const billNo = (last?.m ?? 0) + 1;
    const date = businessDate(now, await getCutoff(tx));
    await tx.insert(payments).values({
      sessionId,
      billNo,
      total: bill.total,
      method,
      staffId: user.id,
      businessDate: date,
      paidAt: now,
    });
    await tx
      .update(tableSessions)
      .set({ status: 'CLOSED', closedAt: now })
      .where(eq(tableSessions.id, sessionId));
    await tx
      .update(tableCalls)
      .set({ status: 'DONE', handledById: user.id, handledAt: now })
      .where(and(eq(tableCalls.tableId, bill.tableId), eq(tableCalls.status, 'OPEN')));
    await audit(tx, user.id, 'payment.record', 'payment', billNo, {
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

/** Open tables with running totals for the counter (FR-40). */
export async function openTables(db: Conn) {
  const tables = await db
    .select()
    .from(diningTables)
    .where(eq(diningTables.active, true))
    .orderBy(diningTables.id);
  const open = await db.select().from(tableSessions).where(eq(tableSessions.status, 'OPEN'));
  const calls = await db.select().from(tableCalls).where(eq(tableCalls.status, 'OPEN'));
  const byTable = new Map(open.map((s) => [s.tableId, s]));
  const bills = new Map(await Promise.all(open.map(async (s) => [s.id, await buildBill(db, s.id)] as const)));
  return tables.map((t) => {
    const s = byTable.get(t.id);
    const bill = s ? bills.get(s.id)! : null;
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
export async function cashSummary(db: Conn, date: string) {
  const rows = await db.select().from(payments).where(eq(payments.businessDate, date));
  const cash = sum(rows.filter((p) => p.method === 'CASH').map((p) => p.total));
  const card = sum(rows.filter((p) => p.method === 'CARD').map((p) => p.total));
  const [closing] = await db
    .select({ c: cashClosings, staffName: staff.name })
    .from(cashClosings)
    .innerJoin(staff, eq(staff.id, cashClosings.staffId))
    .where(eq(cashClosings.businessDate, date));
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

export async function closeCash(db: Db, user: StaffUser, date: string, countedCash: number, note: string) {
  if (!Number.isSafeInteger(countedCash) || countedCash < 0 || countedCash > MAX_MONEY) {
    throw badRequest('Counted cash must be a whole number of rupees.');
  }
  return db.transaction(async (tx) => {
    // One closing per day: a second tap waits here, then sees the day already closed.
    await tx.execute(sql`select pg_advisory_xact_lock(${CASH_CLOSING_LOCK})`);
    const summary = await cashSummary(tx, date);
    if (summary.closing) throw conflict('Cash for this day is already closed.');
    const difference = countedCash - summary.expectedCash;
    const [row] = await tx
      .insert(cashClosings)
      .values({
        businessDate: date,
        expectedCash: summary.expectedCash,
        countedCash,
        difference,
        note,
        staffId: user.id,
      })
      .returning({ id: cashClosings.id });
    await audit(tx, user.id, 'cash.closing', 'cash_closing', row!.id, {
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
export async function dailyReport(db: Conn, date: string) {
  const paid = await db.select().from(payments).where(eq(payments.businessDate, date));
  const sessionIds = paid.map((p) => p.sessionId);
  let discountTotal = 0;
  let subtotal = 0;
  const cancelled = { count: 0, value: 0 };
  const best = new Map<string, { name: string; qty: number; revenue: number }>();
  for (const sid of sessionIds) {
    const bill = await buildBill(db, sid);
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
    total: sum(paid.map((p) => p.total)),
    cash: sum(paid.filter((p) => p.method === 'CASH').map((p) => p.total)),
    card: sum(paid.filter((p) => p.method === 'CARD').map((p) => p.total)),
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
export async function sessionOrders(db: Conn, sessionId: number) {
  const ids = await sessionOrderIds(db, sessionId);
  if (ids.length === 0) return [];
  const os = await db.select().from(orders).where(inArray(orders.id, ids)).orderBy(asc(orders.id));
  const items = await itemsOfOrders(db, ids);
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

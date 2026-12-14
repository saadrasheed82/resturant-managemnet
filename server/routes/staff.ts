// Counter (orders + payment) and station endpoints (FR-20..23, 30..31, 40..45, 51).
// Each route names the roles allowed; the guard runs before the handler.
import type { FastifyInstance } from 'fastify';
import { and, asc, eq, inArray } from 'drizzle-orm';
import {
  diningTables,
  menuItems,
  orderItems,
  orders,
  stations,
  tableCalls,
  tableSessions,
} from '../db/schema.js';
import { currentStaff, requireRole } from '../auth/guard.js';
import { notFound, conflict, forbidden } from '../lib/errors.js';
import { parseId } from '../lib/params.js';
import { audit } from '../services/audit.js';
import {
  advanceStationItem,
  cancelItem,
  confirmOrder,
  itemsOfOrders,
  placeStaffOrder,
  rejectOrder,
  serveItem,
} from '../services/orders.js';
import {
  addDiscount,
  buildBill,
  cashSummary,
  closeCash,
  getCutoff,
  openTables,
  payBill,
} from '../services/billing.js';
import {
  CashClosingBody,
  DiscountBody,
  PayBody,
  ReasonBody,
  SoldOutBody,
  StaffOrderBody,
  StationStatusBody,
} from '../../shared/api.js';
import { lineTotal, sum } from '../../shared/money.js';
import { businessDate, isIsoDate } from '../../shared/time.js';
import type {
  CallView,
  PendingOrderView,
  ReadyItemView,
  StationView,
  TableSummaryView,
} from '../../shared/views.js';
import { customerMenu } from './public.js';

const FLOOR = requireRole('COUNTER', 'ADMIN');
const MONEY = requireRole('COUNTER', 'ADMIN');
const STATION = requireRole('STATION');
const ANY_STAFF = requireRole('COUNTER', 'ADMIN', 'STATION');

export async function staffRoutes(app: FastifyInstance) {
  const { db } = app;

  // ---- Shared -------------------------------------------------------------------------------
  app.get('/api/staff/menu', { preHandler: ANY_STAFF }, async () => customerMenu(db));

  app.get('/api/tables', { preHandler: FLOOR }, async (): Promise<TableSummaryView[]> => openTables(db));

  // ---- Counter: orders -------------------------------------------------------------------------------
  app.get('/api/counter/pending', { preHandler: FLOOR }, async (): Promise<PendingOrderView[]> => {
    const rows = await db
      .select({ order: orders, tableId: diningTables.id, tableLabel: diningTables.label })
      .from(orders)
      .innerJoin(tableSessions, eq(tableSessions.id, orders.sessionId))
      .innerJoin(diningTables, eq(diningTables.id, tableSessions.tableId))
      .where(and(eq(orders.status, 'PENDING'), eq(tableSessions.status, 'OPEN')))
      .orderBy(asc(orders.createdAt), asc(orders.id));
    const items = await itemsOfOrders(
      db,
      rows.map((r) => r.order.id),
    );
    return rows.map((r) => {
      const mine = items.filter((i) => i.orderId === r.order.id);
      return {
        id: r.order.id,
        tableId: r.tableId,
        tableLabel: r.tableLabel,
        createdAt: r.order.createdAt.getTime(),
        items: mine.map((i) => ({
          id: i.id,
          name: i.nameSnapshot,
          size: i.sizeSnapshot,
          qty: i.qty,
          unitPrice: i.unitPrice,
          note: i.note,
          status: i.status,
        })),
        total: sum(mine.map((i) => lineTotal(i.unitPrice, i.qty))),
      };
    });
  });

  app.post('/api/orders/:id/confirm', { preHandler: FLOOR }, async (req) => {
    const { tableId } = await confirmOrder(db, currentStaff(req), parseId(req));
    await app.notify.changed('orders', tableId);
    return { ok: true };
  });

  app.post('/api/orders/:id/reject', { preHandler: FLOOR }, async (req) => {
    const { reason } = ReasonBody.parse(req.body);
    const { tableId } = await rejectOrder(db, currentStaff(req), parseId(req), reason);
    await app.notify.changed('orders', tableId);
    return { ok: true };
  });

  app.get('/api/counter/ready', { preHandler: FLOOR }, async (): Promise<ReadyItemView[]> => {
    const rows = await db
      .select({
        id: orderItems.id,
        tableId: diningTables.id,
        tableLabel: diningTables.label,
        name: orderItems.nameSnapshot,
        size: orderItems.sizeSnapshot,
        qty: orderItems.qty,
        note: orderItems.note,
        readyAt: orderItems.readyAt,
        stationName: stations.name,
      })
      .from(orderItems)
      .innerJoin(orders, eq(orders.id, orderItems.orderId))
      .innerJoin(tableSessions, eq(tableSessions.id, orders.sessionId))
      .innerJoin(diningTables, eq(diningTables.id, tableSessions.tableId))
      .innerJoin(stations, eq(stations.id, orderItems.stationId))
      .where(and(eq(orderItems.status, 'READY'), eq(tableSessions.status, 'OPEN')))
      .orderBy(asc(orderItems.readyAt), asc(orderItems.id));
    return rows.map((r) => ({ ...r, readyAt: r.readyAt?.getTime() ?? 0 }));
  });

  app.post('/api/items/:id/served', { preHandler: FLOOR }, async (req) => {
    const { tableId } = await serveItem(db, parseId(req));
    await app.notify.changed('orders', tableId);
    return { ok: true };
  });

  app.get('/api/calls', { preHandler: FLOOR }, async (): Promise<CallView[]> => {
    const rows = await db
      .select({
        id: tableCalls.id,
        tableId: tableCalls.tableId,
        tableLabel: diningTables.label,
        type: tableCalls.type,
        createdAt: tableCalls.createdAt,
      })
      .from(tableCalls)
      .innerJoin(diningTables, eq(diningTables.id, tableCalls.tableId))
      .where(eq(tableCalls.status, 'OPEN'))
      .orderBy(asc(tableCalls.createdAt));
    return rows.map((c) => ({ ...c, createdAt: c.createdAt.getTime() }));
  });

  app.post('/api/calls/:id/done', { preHandler: FLOOR }, async (req) => {
    const id = parseId(req);
    const [call] = await db.select().from(tableCalls).where(eq(tableCalls.id, id));
    if (!call) throw notFound('Call not found');
    const done = await db
      .update(tableCalls)
      .set({ status: 'DONE', handledById: currentStaff(req).id, handledAt: new Date() })
      .where(and(eq(tableCalls.id, id), eq(tableCalls.status, 'OPEN')))
      .returning({ id: tableCalls.id });
    if (done.length > 0) await app.notify.changed('calls', call.tableId);
    return { ok: true };
  });

  app.post('/api/staff-orders', { preHandler: FLOOR }, async (req, reply) => {
    const body = StaffOrderBody.parse(req.body);
    const [table] = await db.select().from(diningTables).where(eq(diningTables.id, body.tableId));
    if (!table || !table.active) throw notFound('Table not found');
    const placed = await placeStaffOrder(
      db,
      currentStaff(req),
      body.tableId,
      body.idempotencyKey,
      body.items,
    );
    if (placed.created) await app.notify.changed('orders', placed.tableId);
    reply.status(placed.created ? 201 : 200);
    return { orderId: placed.orderId, status: placed.status };
  });

  // ---- Station ------------------------------------------------------------------------------
  app.get('/api/station/items', { preHandler: STATION }, async (req): Promise<StationView> => {
    const user = currentStaff(req);
    if (user.stationId === null) throw forbidden('Your account is not linked to a station.');
    const [station] = await db.select().from(stations).where(eq(stations.id, user.stationId));
    if (!station) throw notFound('Station not found');
    const items = await db
      .select({
        id: orderItems.id,
        orderId: orderItems.orderId,
        tableLabel: diningTables.label,
        name: orderItems.nameSnapshot,
        size: orderItems.sizeSnapshot,
        qty: orderItems.qty,
        note: orderItems.note,
        status: orderItems.status,
        sentAt: orderItems.sentAt,
      })
      .from(orderItems)
      .innerJoin(orders, eq(orders.id, orderItems.orderId))
      .innerJoin(tableSessions, eq(tableSessions.id, orders.sessionId))
      .innerJoin(diningTables, eq(diningTables.id, tableSessions.tableId))
      .where(
        and(
          eq(orderItems.stationId, station.id),
          inArray(orderItems.status, ['NEW', 'PREPARING']),
          eq(tableSessions.status, 'OPEN'),
        ),
      )
      .orderBy(asc(orderItems.sentAt), asc(orderItems.id));
    return {
      station: { id: station.id, name: station.name, delayMinutes: station.delayMinutes },
      serverTime: Date.now(),
      items: items.map((i) => ({
        ...i,
        status: i.status as 'NEW' | 'PREPARING',
        sentAt: i.sentAt?.getTime() ?? 0,
      })),
    };
  });

  app.post('/api/items/:id/status', { preHandler: STATION }, async (req) => {
    const { status } = StationStatusBody.parse(req.body);
    const { tableId } = await advanceStationItem(db, currentStaff(req), parseId(req), status);
    await app.notify.changed('orders', tableId);
    return { ok: true };
  });

  // ---- Counter: bills ------------------------------------------------------------------------------
  app.get('/api/sessions/:id/bill', { preHandler: MONEY }, async (req) => buildBill(db, parseId(req)));

  app.post('/api/items/:id/cancel', { preHandler: MONEY }, async (req) => {
    const { reason } = ReasonBody.parse(req.body);
    const { tableId } = await cancelItem(db, currentStaff(req), parseId(req), reason);
    await app.notify.changed('orders', tableId);
    return { ok: true };
  });

  app.post('/api/sessions/:id/discounts', { preHandler: MONEY }, async (req) => {
    const body = DiscountBody.parse(req.body);
    const { tableId } = await addDiscount(db, currentStaff(req), parseId(req), body);
    await app.notify.changed('orders', tableId);
    return { ok: true };
  });

  app.post('/api/sessions/:id/pay', { preHandler: MONEY }, async (req) => {
    const body = PayBody.parse(req.body);
    const result = await payBill(db, currentStaff(req), parseId(req), body.method, body.confirmUnserved);
    await app.notify.changed('tables', result.tableId);
    return result;
  });

  app.get('/api/cash-closing', { preHandler: MONEY }, async (req) => {
    const q = (req.query as { date?: string }).date;
    const date = q && isIsoDate(q) ? q : businessDate(Date.now(), await getCutoff(db));
    return cashSummary(db, date);
  });

  app.post('/api/cash-closing', { preHandler: MONEY }, async (req) => {
    const body = CashClosingBody.parse(req.body);
    const q = (req.query as { date?: string }).date;
    const today = businessDate(Date.now(), await getCutoff(db));
    const date = q && isIsoDate(q) ? q : today;
    if (date > today) throw conflict('That business day has not started yet.');
    const result = await closeCash(db, currentStaff(req), date, body.countedCash, body.note);
    await app.notify.changed('tables');
    return result;
  });

  // Sold-out toggle, for counter and admin (FR-51). Customers' menus refresh at once.
  app.post('/api/menu-items/:id/sold-out', { preHandler: MONEY }, async (req) => {
    const id = parseId(req);
    const { soldOut } = SoldOutBody.parse(req.body);
    const user = currentStaff(req);
    await db.transaction(async (tx) => {
      const [item] = await tx.select().from(menuItems).where(eq(menuItems.id, id));
      if (!item) throw notFound('Menu item not found');
      await tx.update(menuItems).set({ soldOut }).where(eq(menuItems.id, id));
      await audit(tx, user.id, 'menu.sold_out', 'menu_item', id, { name: item.name, soldOut });
    });
    await app.notify.everyone('menu');
    return { ok: true };
  });
}

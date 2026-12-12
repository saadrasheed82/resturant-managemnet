// Customer endpoints (FR-1..12). Phones identify themselves with the X-Device-Key header.
import { createHash } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { and, asc, eq } from 'drizzle-orm';
import {
  categories,
  devices,
  diningTables,
  feedback,
  itemSizes,
  menuItems,
  settings,
  tableCalls,
  tableSessions,
} from '../db/schema.js';
import type { Conn } from '../db/client.js';
import { conflict } from '../lib/errors.js';
import { deviceOpenSession, joinTable, requireDevice } from '../services/devices.js';
import { cancelOwnOrder, placeCustomerOrder } from '../services/orders.js';
import { buildBill, sessionOrders } from '../services/billing.js';
import { CallBody, FeedbackBody, JoinBody, PlaceOrderBody } from '../../shared/api.js';
import type { BillView, Branding, CustomerSessionView, MenuView } from '../../shared/views.js';
import { parseId } from '../lib/params.js';

// Rate limits (NFR-5) count per phone, not per IP address: every phone in a restaurant shares the
// Wi-Fi's single public IP, so a per-IP limit would cap the whole restaurant.
const perPhone = (req: FastifyRequest) => {
  const key = req.headers['x-device-key'];
  return typeof key === 'string' && key.length <= 100
    ? `dev:${createHash('sha256').update(key).digest('hex').slice(0, 32)}`
    : `ip:${req.ip}`;
};
const limit = (max: number) => ({ rateLimit: { max, timeWindow: '1 minute', keyGenerator: perPhone } });
// Joining has no device key yet, so it counts per IP; generous enough for a full restaurant.
const JOIN_LIMIT = { rateLimit: { max: 200, timeWindow: '1 minute' } };

export async function branding(db: Conn): Promise<Branding> {
  const [s] = await db.select().from(settings);
  return {
    restaurantName: s?.restaurantName ?? 'Restaurant',
    logoUrl: s?.logoUrl ?? null,
    accentColor: s?.accentColor ?? '#b45309',
    googleReviewUrl: s?.googleReviewUrl ?? null,
  };
}

/** The customer menu: active categories and items, with sold-out flags (FR-2, FR-59). */
export async function customerMenu(db: Conn): Promise<MenuView> {
  const cats = await db
    .select({ id: categories.id, name: categories.name })
    .from(categories)
    .where(eq(categories.active, true))
    .orderBy(asc(categories.sortOrder), asc(categories.id));
  const catIds = new Set(cats.map((c) => c.id));
  const items = (
    await db
      .select()
      .from(menuItems)
      .where(eq(menuItems.active, true))
      .orderBy(asc(menuItems.sortOrder), asc(menuItems.id))
  ).filter((i) => catIds.has(i.categoryId));
  const sizes = await db
    .select()
    .from(itemSizes)
    .where(eq(itemSizes.active, true))
    .orderBy(asc(itemSizes.sortOrder), asc(itemSizes.id));
  return {
    branding: await branding(db),
    categories: cats,
    items: items
      .map((i) => ({
        id: i.id,
        categoryId: i.categoryId,
        name: i.name,
        description: i.description,
        imageUrl: i.imageUrl,
        soldOut: i.soldOut,
        sizes: sizes
          .filter((s) => s.menuItemId === i.id)
          .map((s) => ({ id: s.id, name: s.name, price: s.price })),
      }))
      .filter((i) => i.sizes.length > 0),
  };
}

/** The bill as customers see it: who gave a discount stays internal. */
function customerBill(bill: BillView): BillView {
  return { ...bill, discounts: bill.discounts.map((d) => ({ ...d, staffName: '' })) };
}

export async function publicRoutes(app: FastifyInstance) {
  const { db } = app;
  const device = async (req: FastifyRequest) => {
    const key = req.headers['x-device-key'];
    return requireDevice(db, typeof key === 'string' ? key : undefined);
  };

  app.post('/api/public/join', { config: JOIN_LIMIT }, async (req) => {
    const body = JoinBody.parse(req.body);
    return joinTable(db, body.tableToken);
  });

  app.get('/api/public/menu', async () => customerMenu(db));

  app.get('/api/public/session', async (req): Promise<CustomerSessionView> => {
    const d = await device(req);
    const [table] = await db.select().from(diningTables).where(eq(diningTables.id, d.tableId));
    let sessionId = d.sessionId;
    if (sessionId === null) {
      // Another phone may have opened a visit since this one joined: join it (A-3).
      sessionId = await deviceOpenSession(db, d, false);
    }
    const [session] = sessionId
      ? await db.select().from(tableSessions).where(eq(tableSessions.id, sessionId))
      : [];
    const calls = session
      ? await db
          .select({ type: tableCalls.type })
          .from(tableCalls)
          .where(and(eq(tableCalls.tableId, d.tableId), eq(tableCalls.status, 'OPEN')))
      : [];
    const [dev] = await db.select({ t: devices.trusted }).from(devices).where(eq(devices.id, d.id));
    const fb = session
      ? await db.select({ id: feedback.id }).from(feedback).where(eq(feedback.sessionId, session.id))
      : [];
    return {
      table: { id: table!.id, label: table!.label },
      session: session ? { id: session.id, status: session.status } : null,
      trusted: dev!.t,
      orders: session
        ? (await sessionOrders(db, session.id)).map(({ deviceId, ...o }) => ({
            ...o,
            mine: deviceId === d.id,
          }))
        : [],
      bill: session ? customerBill(await buildBill(db, session.id)) : null,
      openCalls: calls.map((c) => c.type),
      feedbackGiven: fb.length > 0,
      branding: await branding(db),
    };
  });

  app.post('/api/public/orders', { config: limit(20) }, async (req, reply) => {
    const d = await device(req);
    const body = PlaceOrderBody.parse(req.body);
    const placed = await placeCustomerOrder(db, d, body.idempotencyKey, body.items);
    if (placed.created) await app.notify.changed('orders', placed.tableId);
    reply.status(placed.created ? 201 : 200);
    return { orderId: placed.orderId, status: placed.status };
  });

  app.post('/api/public/orders/:id/cancel', { config: limit(20) }, async (req) => {
    const d = await device(req);
    const { tableId } = await cancelOwnOrder(db, d, parseId(req));
    await app.notify.changed('orders', tableId);
    return { ok: true };
  });

  app.post('/api/public/calls', { config: limit(10) }, async (req) => {
    const d = await device(req);
    const { type } = CallBody.parse(req.body);
    const sessionId = await deviceOpenSession(db, d, false);
    if (type === 'BILL' && sessionId === null) throw conflict('Order something first.');
    // One open call per type per table: repeated taps do nothing (FR-9).
    const added = await db
      .insert(tableCalls)
      .values({ tableId: d.tableId, sessionId, type })
      .onConflictDoNothing()
      .returning({ id: tableCalls.id });
    if (added.length > 0) await app.notify.changed('calls', d.tableId);
    return { ok: true };
  });

  app.post('/api/public/feedback', { config: limit(10) }, async (req) => {
    const d = await device(req);
    const body = FeedbackBody.parse(req.body);
    const [session] = d.sessionId
      ? await db.select().from(tableSessions).where(eq(tableSessions.id, d.sessionId))
      : [];
    if (!session || session.status !== 'CLOSED') throw conflict('Feedback opens after the bill is paid.');
    const added = await db
      .insert(feedback)
      .values({ sessionId: session.id, rating: body.rating, comment: body.comment })
      .onConflictDoNothing()
      .returning({ id: feedback.id });
    if (added.length === 0) throw conflict('Thank you, feedback for this visit was already sent.');
    await app.notify.changed('tables');
    return { ok: true };
  });
}

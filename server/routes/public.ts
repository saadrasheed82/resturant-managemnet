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

export function branding(db: Conn): Branding {
  const s = db.select().from(settings).get();
  return {
    restaurantName: s?.restaurantName ?? 'Restaurant',
    logoUrl: s?.logoUrl ?? null,
    accentColor: s?.accentColor ?? '#b45309',
    googleReviewUrl: s?.googleReviewUrl ?? null,
  };
}

/** The customer menu: active categories and items, with sold-out flags (FR-2, FR-59). */
export function customerMenu(db: Conn): MenuView {
  const cats = db
    .select({ id: categories.id, name: categories.name })
    .from(categories)
    .where(eq(categories.active, true))
    .orderBy(asc(categories.sortOrder), asc(categories.id))
    .all();
  const catIds = new Set(cats.map((c) => c.id));
  const items = db
    .select()
    .from(menuItems)
    .where(eq(menuItems.active, true))
    .orderBy(asc(menuItems.sortOrder), asc(menuItems.id))
    .all()
    .filter((i) => catIds.has(i.categoryId));
  const sizes = db
    .select()
    .from(itemSizes)
    .where(eq(itemSizes.active, true))
    .orderBy(asc(itemSizes.sortOrder), asc(itemSizes.id))
    .all();
  return {
    branding: branding(db),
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
  const device = (req: FastifyRequest) => {
    const key = req.headers['x-device-key'];
    return requireDevice(db, typeof key === 'string' ? key : undefined);
  };

  app.post('/api/public/join', { config: JOIN_LIMIT }, async (req) => {
    const body = JoinBody.parse(req.body);
    return joinTable(db, body.tableToken);
  });

  app.get('/api/public/menu', async () => customerMenu(db));

  app.get('/api/public/session', async (req): Promise<CustomerSessionView> => {
    const d = device(req);
    const table = db.select().from(diningTables).where(eq(diningTables.id, d.tableId)).get()!;
    let sessionId = d.sessionId;
    if (sessionId === null) {
      // Another phone may have opened a visit since this one joined: join it (A-3).
      sessionId = deviceOpenSession(db, d, false);
    }
    const session = sessionId
      ? db.select().from(tableSessions).where(eq(tableSessions.id, sessionId)).get()!
      : null;
    const calls = session
      ? db
          .select({ type: tableCalls.type })
          .from(tableCalls)
          .where(and(eq(tableCalls.tableId, d.tableId), eq(tableCalls.status, 'OPEN')))
          .all()
      : [];
    const trusted = db.select({ t: devices.trusted }).from(devices).where(eq(devices.id, d.id)).get()!.t;
    return {
      table: { id: table.id, label: table.label },
      session: session ? { id: session.id, status: session.status } : null,
      trusted,
      orders: session
        ? sessionOrders(db, session.id).map(({ deviceId, ...o }) => ({ ...o, mine: deviceId === d.id }))
        : [],
      bill: session ? customerBill(buildBill(db, session.id)) : null,
      openCalls: calls.map((c) => c.type),
      feedbackGiven: session
        ? db.select({ id: feedback.id }).from(feedback).where(eq(feedback.sessionId, session.id)).get() !==
          undefined
        : false,
      branding: branding(db),
    };
  });

  app.post('/api/public/orders', { config: limit(20) }, async (req, reply) => {
    const d = device(req);
    const body = PlaceOrderBody.parse(req.body);
    const placed = placeCustomerOrder(db, d, body.idempotencyKey, body.items);
    if (placed.created) app.notify.changed('orders', placed.tableId);
    reply.status(placed.created ? 201 : 200);
    return { orderId: placed.orderId, status: placed.status };
  });

  app.post('/api/public/orders/:id/cancel', { config: limit(20) }, async (req) => {
    const d = device(req);
    const { tableId } = cancelOwnOrder(db, d, parseId(req));
    app.notify.changed('orders', tableId);
    return { ok: true };
  });

  app.post('/api/public/calls', { config: limit(10) }, async (req) => {
    const d = device(req);
    const { type } = CallBody.parse(req.body);
    const sessionId = deviceOpenSession(db, d, false);
    if (type === 'BILL' && sessionId === null) throw conflict('Order something first.');
    // One open call per type per table: repeated taps do nothing (FR-9).
    const r = db
      .insert(tableCalls)
      .values({ tableId: d.tableId, sessionId, type })
      .onConflictDoNothing()
      .run();
    if (r.changes > 0) app.notify.changed('calls', d.tableId);
    return { ok: true };
  });

  app.post('/api/public/feedback', { config: limit(10) }, async (req) => {
    const d = device(req);
    const body = FeedbackBody.parse(req.body);
    const session = d.sessionId
      ? db.select().from(tableSessions).where(eq(tableSessions.id, d.sessionId)).get()
      : undefined;
    if (!session || session.status !== 'CLOSED') throw conflict('Feedback opens after the bill is paid.');
    const r = db
      .insert(feedback)
      .values({ sessionId: session.id, rating: body.rating, comment: body.comment })
      .onConflictDoNothing()
      .run();
    if (r.changes === 0) throw conflict('Thank you, feedback for this visit was already sent.');
    app.notify.changed('tables');
    return { ok: true };
  });
}

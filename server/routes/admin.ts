// Admin endpoints (FR-50..59, FR-71). Admin only; every change is written to the audit log.
import type { FastifyInstance } from 'fastify';
import bcrypt from 'bcryptjs';
import { and, asc, desc, eq, gte, lt, type SQL } from 'drizzle-orm';
import {
  auditLog,
  categories,
  diningTables,
  feedback,
  itemSizes,
  menuItems,
  settings,
  staff,
  stations,
  tableSessions,
} from '../db/schema.js';
import { currentStaff, requireRole } from '../auth/guard.js';
import { deleteStaffSessions } from '../auth/sessions.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import { parseId } from '../lib/params.js';
import { audit } from '../services/audit.js';
import { dailyReport, getCutoff } from '../services/billing.js';
import { newQrToken, seedDemo } from '../db/seed.js';
import {
  CategoryBody,
  MenuItemBody,
  PasswordBody,
  SettingsBody,
  StaffCreateBody,
  StaffUpdateBody,
  StationBody,
  TableBody,
} from '../../shared/api.js';
import { businessDate, isIsoDate, KARACHI_OFFSET_MS } from '../../shared/time.js';
import type {
  AdminMenuView,
  AdminStaffView,
  AdminTableView,
  AuditRowView,
  FeedbackView,
  SettingsView,
} from '../../shared/views.js';
import type { Role } from '../../shared/enums.js';
import type { Conn } from '../db/client.js';

const ADMIN = requireRole('ADMIN');

export async function adminRoutes(app: FastifyInstance, opts: { demoMode: boolean }) {
  const { db } = app;
  const pre = { preHandler: ADMIN };

  // ---- Menu (FR-50, 52, 59) -----------------------------------------------------------------
  app.get('/api/admin/menu', pre, async (): Promise<AdminMenuView> => {
    const sizes = await db.select().from(itemSizes).orderBy(asc(itemSizes.sortOrder), asc(itemSizes.id));
    const items = await db
      .select()
      .from(menuItems)
      .orderBy(asc(menuItems.categoryId), asc(menuItems.sortOrder), asc(menuItems.id));
    return {
      stations: await db.select().from(stations).orderBy(asc(stations.id)),
      categories: await db.select().from(categories).orderBy(asc(categories.sortOrder), asc(categories.id)),
      items: items.map((i) => ({
        ...i,
        sizes: sizes
          .filter((s) => s.menuItemId === i.id)
          .map((s) => ({ id: s.id, name: s.name, price: s.price, active: s.active })),
      })),
    };
  });

  app.post('/api/admin/categories', pre, async (req) => {
    const body = CategoryBody.parse(req.body);
    const user = currentStaff(req);
    const id = await db.transaction(async (tx) => {
      const [row] = await tx.insert(categories).values(body).returning({ id: categories.id });
      await audit(tx, user.id, 'category.save', 'category', row!.id, body);
      return row!.id;
    });
    await app.notify.everyone('menu');
    return { id };
  });

  app.put('/api/admin/categories/:id', pre, async (req) => {
    const id = parseId(req);
    const body = CategoryBody.parse(req.body);
    const user = currentStaff(req);
    await db.transaction(async (tx) => {
      const r = await tx
        .update(categories)
        .set(body)
        .where(eq(categories.id, id))
        .returning({ id: categories.id });
      if (r.length === 0) throw notFound('Category not found');
      await audit(tx, user.id, 'category.save', 'category', id, body);
    });
    await app.notify.everyone('menu');
    return { ok: true };
  });

  app.post('/api/admin/stations', pre, async (req) => {
    const body = StationBody.parse(req.body);
    const user = currentStaff(req);
    const id = await db.transaction(async (tx) => {
      const [row] = await tx.insert(stations).values(body).returning({ id: stations.id });
      await audit(tx, user.id, 'station.save', 'station', row!.id, body);
      return row!.id;
    });
    await app.notify.changed('menu');
    return { id };
  });

  app.put('/api/admin/stations/:id', pre, async (req) => {
    const id = parseId(req);
    const body = StationBody.parse(req.body);
    const user = currentStaff(req);
    await db.transaction(async (tx) => {
      const r = await tx.update(stations).set(body).where(eq(stations.id, id)).returning({ id: stations.id });
      if (r.length === 0) throw notFound('Station not found');
      await audit(tx, user.id, 'station.save', 'station', id, body);
    });
    await app.notify.changed('menu');
    return { ok: true };
  });

  const checkRefs = async (tx: Conn, categoryId: number, stationId: number) => {
    if (
      (await tx.select({ id: categories.id }).from(categories).where(eq(categories.id, categoryId)))
        .length === 0
    )
      throw badRequest('Unknown category');
    if ((await tx.select({ id: stations.id }).from(stations).where(eq(stations.id, stationId))).length === 0)
      throw badRequest('Unknown station');
  };

  app.post('/api/admin/items', pre, async (req) => {
    const { sizes, ...item } = MenuItemBody.parse(req.body);
    const user = currentStaff(req);
    const id = await db.transaction(async (tx) => {
      await checkRefs(tx, item.categoryId, item.stationId);
      const [row] = await tx.insert(menuItems).values(item).returning({ id: menuItems.id });
      await tx
        .insert(itemSizes)
        .values(sizes.map((s, i) => ({ menuItemId: row!.id, name: s.name, price: s.price, sortOrder: i })));
      await audit(tx, user.id, 'menu.create', 'menu_item', row!.id, { name: item.name, sizes });
      return row!.id;
    });
    await app.notify.everyone('menu');
    return { id };
  });

  // Saving an item: sizes listed are kept (with new prices), new ones added, missing ones hidden.
  // Old bill lines keep their snapshot prices, so a price change never alters a bill (FR-50, NFR-2).
  app.put('/api/admin/items/:id', pre, async (req) => {
    const id = parseId(req);
    const { sizes, ...item } = MenuItemBody.parse(req.body);
    const user = currentStaff(req);
    await db.transaction(async (tx) => {
      const [existing] = await tx.select().from(menuItems).where(eq(menuItems.id, id));
      if (!existing) throw notFound('Menu item not found');
      await checkRefs(tx, item.categoryId, item.stationId);
      await tx.update(menuItems).set(item).where(eq(menuItems.id, id));
      const current = await tx.select().from(itemSizes).where(eq(itemSizes.menuItemId, id));
      const keep = new Set<number>();
      for (const [i, s] of sizes.entries()) {
        const old = s.id ? current.find((c) => c.id === s.id) : undefined;
        if (s.id && !old) throw badRequest('Unknown size');
        if (old) {
          keep.add(old.id);
          await tx
            .update(itemSizes)
            .set({ name: s.name, price: s.price, sortOrder: i, active: true })
            .where(eq(itemSizes.id, old.id));
          if (old.price !== s.price) {
            await audit(tx, user.id, 'menu.price_change', 'item_size', old.id, {
              item: item.name,
              size: s.name,
              from: old.price,
              to: s.price,
            });
          }
        } else {
          await tx.insert(itemSizes).values({ menuItemId: id, name: s.name, price: s.price, sortOrder: i });
        }
      }
      for (const c of current) {
        if (!keep.has(c.id) && c.active) {
          await tx.update(itemSizes).set({ active: false }).where(eq(itemSizes.id, c.id));
        }
      }
      await audit(tx, user.id, 'menu.update', 'menu_item', id, { name: item.name, active: item.active });
    });
    await app.notify.everyone('menu');
    return { ok: true };
  });

  // ---- Tables and QR codes (FR-53) ----------------------------------------------------------
  app.get('/api/admin/tables', pre, async (): Promise<AdminTableView[]> => {
    const open = new Set(
      (
        await db
          .select({ t: tableSessions.tableId })
          .from(tableSessions)
          .where(eq(tableSessions.status, 'OPEN'))
      ).map((r) => r.t),
    );
    const tables = await db.select().from(diningTables).orderBy(asc(diningTables.id));
    return tables.map((t) => ({ ...t, open: open.has(t.id) }));
  });

  app.post('/api/admin/tables', pre, async (req) => {
    const body = TableBody.parse(req.body);
    const user = currentStaff(req);
    const id = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(diningTables)
        .values({ ...body, qrToken: newQrToken() })
        .returning({ id: diningTables.id });
      await audit(tx, user.id, 'table.save', 'table', row!.id, body);
      return row!.id;
    });
    await app.notify.changed('tables');
    return { id };
  });

  app.put('/api/admin/tables/:id', pre, async (req) => {
    const id = parseId(req);
    const body = TableBody.parse(req.body);
    const user = currentStaff(req);
    await db.transaction(async (tx) => {
      const r = await tx
        .update(diningTables)
        .set(body)
        .where(eq(diningTables.id, id))
        .returning({ id: diningTables.id });
      if (r.length === 0) throw notFound('Table not found');
      await audit(tx, user.id, 'table.save', 'table', id, body);
    });
    await app.notify.changed('tables');
    return { ok: true };
  });

  app.post('/api/admin/tables/:id/regenerate-qr', pre, async (req) => {
    const id = parseId(req);
    const user = currentStaff(req);
    const token = newQrToken();
    await db.transaction(async (tx) => {
      const r = await tx
        .update(diningTables)
        .set({ qrToken: token })
        .where(eq(diningTables.id, id))
        .returning({ id: diningTables.id });
      if (r.length === 0) throw notFound('Table not found');
      await audit(tx, user.id, 'table.regenerate_qr', 'table', id);
    });
    return { qrToken: token };
  });

  // ---- Staff (FR-54) ------------------------------------------------------------------------
  const checkStation = async (tx: Conn, role: Role, stationId: number | null): Promise<number | null> => {
    if (role !== 'STATION') return null;
    if (stationId === null) throw badRequest('Choose a station for station staff.');
    if ((await tx.select({ id: stations.id }).from(stations).where(eq(stations.id, stationId))).length === 0)
      throw badRequest('Unknown station');
    return stationId;
  };

  app.get(
    '/api/admin/staff',
    pre,
    async (): Promise<AdminStaffView[]> =>
      await db
        .select({
          id: staff.id,
          name: staff.name,
          username: staff.username,
          role: staff.role,
          stationId: staff.stationId,
          active: staff.active,
        })
        .from(staff)
        .orderBy(asc(staff.id)),
  );

  app.post('/api/admin/staff', pre, async (req) => {
    const body = StaffCreateBody.parse(req.body);
    const user = currentStaff(req);
    const passwordHash = await bcrypt.hash(body.password, 10);
    const id = await db.transaction(async (tx) => {
      const stationId = await checkStation(tx, body.role, body.stationId);
      const [row] = await tx
        .insert(staff)
        .values({ name: body.name, username: body.username, passwordHash, role: body.role, stationId })
        .returning({ id: staff.id });
      await audit(tx, user.id, 'staff.create', 'staff', row!.id, {
        name: body.name,
        username: body.username,
        role: body.role,
        stationId,
      });
      return row!.id;
    });
    return { id };
  });

  app.put('/api/admin/staff/:id', pre, async (req) => {
    const id = parseId(req);
    const body = StaffUpdateBody.parse(req.body);
    const user = currentStaff(req);
    if (id === user.id && (!body.active || body.role !== 'ADMIN')) {
      throw conflict('You cannot deactivate yourself or remove your own admin role.');
    }
    await db.transaction(async (tx) => {
      const stationId = await checkStation(tx, body.role, body.stationId);
      const r = await tx
        .update(staff)
        .set({ ...body, stationId })
        .where(eq(staff.id, id))
        .returning({ id: staff.id });
      if (r.length === 0) throw notFound('Staff member not found');
      if (!body.active) await deleteStaffSessions(tx, id); // logged out at once (FR-54)
      await audit(tx, user.id, 'staff.update', 'staff', id, { ...body, stationId });
    });
    return { ok: true };
  });

  app.post('/api/admin/staff/:id/password', pre, async (req) => {
    const id = parseId(req);
    const { password } = PasswordBody.parse(req.body);
    const user = currentStaff(req);
    const passwordHash = await bcrypt.hash(password, 10);
    await db.transaction(async (tx) => {
      const r = await tx
        .update(staff)
        .set({ passwordHash })
        .where(eq(staff.id, id))
        .returning({ id: staff.id });
      if (r.length === 0) throw notFound('Staff member not found');
      // Other devices must log in again with the new password.
      if (id !== user.id) await deleteStaffSessions(tx, id);
      await audit(tx, user.id, 'staff.password_reset', 'staff', id);
    });
    return { ok: true };
  });

  // ---- Settings (FR-57) ---------------------------------------------------------------------
  app.get('/api/admin/settings', pre, async (): Promise<SettingsView> => {
    const [s] = (await db.select().from(settings)) as [typeof settings.$inferSelect];
    return {
      restaurantName: s.restaurantName,
      logoUrl: s.logoUrl,
      accentColor: s.accentColor,
      googleReviewUrl: s.googleReviewUrl,
      businessDayCutoff: s.businessDayCutoff,
      demoMode: opts.demoMode,
    };
  });

  app.put('/api/admin/settings', pre, async (req) => {
    const body = SettingsBody.parse(req.body);
    const user = currentStaff(req);
    await db.transaction(async (tx) => {
      await tx.update(settings).set(body).where(eq(settings.id, 1));
      await audit(tx, user.id, 'settings.update', 'settings', 1, body);
    });
    await app.notify.everyone('settings');
    return { ok: true };
  });

  // ---- Reports, audit, feedback (FR-55, 56, 58) ---------------------------------------------
  app.get('/api/admin/reports/daily', pre, async (req) => {
    const q = (req.query as { date?: string }).date;
    const date = q && isIsoDate(q) ? q : businessDate(Date.now(), await getCutoff(db));
    return dailyReport(db, date);
  });

  app.get('/api/admin/audit', pre, async (req): Promise<AuditRowView[]> => {
    const q = req.query as { from?: string; to?: string; staffId?: string; action?: string };
    const where: SQL[] = [];
    // Dates are Karachi calendar days, inclusive.
    if (q.from && isIsoDate(q.from))
      where.push(gte(auditLog.at, new Date(Date.parse(q.from) - KARACHI_OFFSET_MS)));
    if (q.to && isIsoDate(q.to))
      where.push(lt(auditLog.at, new Date(Date.parse(q.to) + 86_400_000 - KARACHI_OFFSET_MS)));
    if (q.staffId && /^\d+$/.test(q.staffId)) where.push(eq(auditLog.staffId, Number(q.staffId)));
    if (q.action) where.push(eq(auditLog.action, q.action.slice(0, 50)));
    const rows = await db
      .select({
        id: auditLog.id,
        at: auditLog.at,
        staffName: staff.name,
        action: auditLog.action,
        entity: auditLog.entity,
        entityId: auditLog.entityId,
        details: auditLog.details,
      })
      .from(auditLog)
      .leftJoin(staff, eq(staff.id, auditLog.staffId))
      .where(where.length ? and(...where) : undefined)
      .orderBy(desc(auditLog.id))
      .limit(500);
    return rows.map((r) => ({ ...r, at: r.at.getTime(), details: r.details ?? null }));
  });

  app.get('/api/admin/feedback', pre, async (): Promise<FeedbackView[]> => {
    const rows = await db
      .select({
        id: feedback.id,
        rating: feedback.rating,
        comment: feedback.comment,
        tableLabel: diningTables.label,
        createdAt: feedback.createdAt,
      })
      .from(feedback)
      .innerJoin(tableSessions, eq(tableSessions.id, feedback.sessionId))
      .innerJoin(diningTables, eq(diningTables.id, tableSessions.tableId))
      .orderBy(desc(feedback.id))
      .limit(500);
    return rows.map((f) => ({ ...f, createdAt: f.createdAt.getTime() }));
  });

  // ---- Demo reset (FR-71) -------------------------------------------------------------------
  app.post('/api/admin/demo-reset', pre, async (_req, reply) => {
    if (!opts.demoMode) throw notFound();
    // Matches a fresh install afterwards, so no audit row; also logs everyone out.
    await seedDemo(db);
    await app.notify.everyone('all');
    reply.clearCookie('sid', { path: '/' });
    return { ok: true };
  });
}

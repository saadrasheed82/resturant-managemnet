// Customer phones (A-2..A-5, FR-1, FR-12). A phone gets a random key when it scans a table's code;
// only the key's SHA-256 is stored. The key works until it expires or its table visit closes.
import { createHash, randomBytes } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import type { Conn } from '../db/client.js';
import { devices, diningTables, tableSessions } from '../db/schema.js';
import { AppError, notFound } from '../lib/errors.js';

export const DEVICE_TTL_MS = 12 * 60 * 60 * 1000;

const hashKey = (key: string) => createHash('sha256').update(key).digest('hex');

export type DeviceRow = typeof devices.$inferSelect;

export const visitEnded = () =>
  new AppError(410, 'VISIT_ENDED', "This table's visit has ended. Scan the code on the table again.");
export const deviceUnknown = () =>
  new AppError(401, 'DEVICE_UNKNOWN', 'This link has expired. Scan the code on the table again.');

/** Check a table's QR token and give the phone a new device key (FR-1). */
export function joinTable(db: Conn, tableToken: string, now = Date.now()) {
  const table = db
    .select()
    .from(diningTables)
    .where(and(eq(diningTables.qrToken, tableToken), eq(diningTables.active, true)))
    .get();
  if (!table) throw notFound('This code is not valid. Please ask a member of staff.');
  const open = db
    .select({ id: tableSessions.id })
    .from(tableSessions)
    .where(and(eq(tableSessions.tableId, table.id), eq(tableSessions.status, 'OPEN')))
    .get();
  const key = randomBytes(16).toString('base64url'); // 128 bits (NFR-4)
  db.insert(devices)
    .values({
      tableId: table.id,
      sessionId: open?.id ?? null, // joins the current visit straight away (A-3)
      keyHash: hashKey(key),
      expiresAt: new Date(now + DEVICE_TTL_MS),
    })
    .run();
  return { deviceKey: key, table: { id: table.id, label: table.label } };
}

/** The device for a key, or null if unknown or expired. Does not check whether its visit is over. */
export function findDevice(db: Conn, key: string, now = Date.now()): DeviceRow | null {
  if (!key || key.length > 100) return null;
  const row = db
    .select()
    .from(devices)
    .where(eq(devices.keyHash, hashKey(key)))
    .get();
  if (!row || row.expiresAt.getTime() <= now) return null;
  return row;
}

export function requireDevice(db: Conn, key: string | undefined): DeviceRow {
  const d = key ? findDevice(db, key) : null;
  if (!d) throw deviceUnknown();
  return d;
}

/**
 * The open visit this device may act in, joining or opening one if the device has none yet (A-3).
 * Throws VISIT_ENDED if the device belonged to a visit that has closed (A-4, FR-12).
 * `create` = false only looks; it returns null instead of opening a visit.
 */
export function deviceOpenSession(db: Conn, device: DeviceRow, create: boolean): number | null {
  if (device.sessionId !== null) {
    const s = db.select().from(tableSessions).where(eq(tableSessions.id, device.sessionId)).get();
    if (!s || s.status !== 'OPEN') throw visitEnded();
    return s.id;
  }
  const sessionId = openSessionFor(db, device.tableId, create);
  if (sessionId !== null) {
    db.update(devices).set({ sessionId }).where(eq(devices.id, device.id)).run();
    device.sessionId = sessionId;
  }
  return sessionId;
}

/** The table's open visit id; opens one when `create` is true and there is none. */
export function openSessionFor(db: Conn, tableId: number, create = true): number | null {
  const open = db
    .select({ id: tableSessions.id })
    .from(tableSessions)
    .where(and(eq(tableSessions.tableId, tableId), eq(tableSessions.status, 'OPEN')))
    .get();
  if (open) return open.id;
  if (!create) return null;
  return db.insert(tableSessions).values({ tableId }).returning({ id: tableSessions.id }).get().id;
}

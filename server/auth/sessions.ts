// Staff login sessions. The cookie holds a random token; the database stores only its SHA-256.
import { createHash, randomBytes } from 'node:crypto';
import { eq, lt } from 'drizzle-orm';
import type { Conn, Db } from '../db/client.js';
import { staff, staffSessions } from '../db/schema.js';
import type { Role } from '../../shared/enums.js';

export const SESSION_COOKIE = 'sid';
export const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // one working shift

export type StaffUser = { id: number; name: string; username: string; role: Role; stationId: number | null };

const hash = (token: string) => createHash('sha256').update(token).digest('hex');

export function createSession(db: Db, staffId: number, now = Date.now()): string {
  const token = randomBytes(32).toString('base64url');
  db.insert(staffSessions)
    .values({ id: hash(token), staffId, expiresAt: new Date(now + SESSION_TTL_MS) })
    .run();
  // Housekeeping: drop expired sessions so the table does not grow forever.
  db.delete(staffSessions)
    .where(lt(staffSessions.expiresAt, new Date(now)))
    .run();
  return token;
}

/** The logged-in staff member for this token, or null if unknown, expired or deactivated. */
export function findSessionStaff(db: Db, token: string, now = Date.now()): StaffUser | null {
  const row = db
    .select({
      id: staff.id,
      name: staff.name,
      username: staff.username,
      role: staff.role,
      stationId: staff.stationId,
      active: staff.active,
      expiresAt: staffSessions.expiresAt,
    })
    .from(staffSessions)
    .innerJoin(staff, eq(staff.id, staffSessions.staffId))
    .where(eq(staffSessions.id, hash(token)))
    .get();
  if (!row || !row.active || row.expiresAt.getTime() <= now) return null;
  return { id: row.id, name: row.name, username: row.username, role: row.role, stationId: row.stationId };
}

export function deleteSession(db: Db, token: string): void {
  db.delete(staffSessions)
    .where(eq(staffSessions.id, hash(token)))
    .run();
}

/** Log a staff member out everywhere (used when they are deactivated). */
export function deleteStaffSessions(db: Conn, staffId: number): void {
  db.delete(staffSessions).where(eq(staffSessions.staffId, staffId)).run();
}

// Staff login sessions. The cookie holds a random token; the database stores only its SHA-256.
import { createHash, randomBytes } from 'node:crypto';
import { eq, lt } from 'drizzle-orm';
import type { Conn } from '../db/client.js';
import { staff, staffSessions } from '../db/schema.js';
import type { Role } from '../../shared/enums.js';

export const SESSION_COOKIE = 'sid';
export const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // one working shift

export type StaffUser = { id: number; name: string; username: string; role: Role; stationId: number | null };

const hash = (token: string) => createHash('sha256').update(token).digest('hex');

export async function createSession(db: Conn, staffId: number, now = Date.now()): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  await db
    .insert(staffSessions)
    .values({ id: hash(token), staffId, expiresAt: new Date(now + SESSION_TTL_MS) });
  // Housekeeping: drop expired sessions so the table does not grow forever.
  await db.delete(staffSessions).where(lt(staffSessions.expiresAt, new Date(now)));
  return token;
}

/** The logged-in staff member for this token, or null if unknown, expired or deactivated. */
export async function findSessionStaff(db: Conn, token: string, now = Date.now()): Promise<StaffUser | null> {
  const [row] = await db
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
    .where(eq(staffSessions.id, hash(token)));
  if (!row || !row.active || row.expiresAt.getTime() <= now) return null;
  return { id: row.id, name: row.name, username: row.username, role: row.role, stationId: row.stationId };
}

export async function deleteSession(db: Conn, token: string): Promise<void> {
  await db.delete(staffSessions).where(eq(staffSessions.id, hash(token)));
}

/** Log a staff member out everywhere (used when they are deactivated). */
export async function deleteStaffSessions(db: Conn, staffId: number): Promise<void> {
  await db.delete(staffSessions).where(eq(staffSessions.staffId, staffId));
}

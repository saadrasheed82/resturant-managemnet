// Role check that runs before every staff route (FR-60). The server decides access, never the UI.
import type { FastifyReply, FastifyRequest, preHandlerHookHandler } from 'fastify';
import { forbidden, unauthorized } from '../lib/errors.js';
import { findSessionStaff, SESSION_COOKIE, type StaffUser } from './sessions.js';
import type { Role } from '../../shared/enums.js';

declare module 'fastify' {
  interface FastifyRequest {
    staff?: StaffUser;
  }
}

/** The session token from the signed cookie, or null if missing or tampered with. */
export function sessionToken(request: FastifyRequest): string | null {
  const raw = request.cookies[SESSION_COOKIE];
  if (!raw) return null;
  const result = request.unsignCookie(raw);
  return result.valid ? result.value : null;
}

/** Allow only logged-in staff with one of these roles. Admin is not implied: list it when wanted. */
export function requireRole(...roles: Role[]): preHandlerHookHandler {
  return async function (request: FastifyRequest, _reply: FastifyReply) {
    const token = sessionToken(request);
    const user = token ? await findSessionStaff(this.db, token) : null;
    if (!user) throw unauthorized();
    if (!roles.includes(user.role)) throw forbidden();
    request.staff = user;
  };
}

/** For handlers behind requireRole: the staff member, guaranteed present. */
export function currentStaff(request: FastifyRequest): StaffUser {
  if (!request.staff) throw unauthorized();
  return request.staff;
}

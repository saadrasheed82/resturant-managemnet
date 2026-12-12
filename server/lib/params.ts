import type { FastifyRequest } from 'fastify';
import { badRequest } from './errors.js';

/** The numeric :id route parameter, or 400. */
export function parseId(req: FastifyRequest, name = 'id'): number {
  const raw = (req.params as Record<string, string | undefined>)[name];
  const n = Number(raw);
  if (!raw || !/^\d{1,9}$/.test(raw) || n < 1) throw badRequest(`Invalid ${name}`);
  return n;
}

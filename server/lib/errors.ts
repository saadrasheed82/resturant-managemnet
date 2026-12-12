// One error shape for the whole API: { error: { code, message } }.
import type { FastifyError, FastifyInstance } from 'fastify';
import { ZodError } from 'zod';

export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export const badRequest = (message: string, code = 'BAD_REQUEST') => new AppError(400, code, message);
export const unauthorized = (message = 'Please log in') => new AppError(401, 'UNAUTHORIZED', message);
export const forbidden = (message = 'You do not have access to this') =>
  new AppError(403, 'FORBIDDEN', message);
export const notFound = (message = 'Not found') => new AppError(404, 'NOT_FOUND', message);
export const conflict = (message: string, code = 'CONFLICT') => new AppError(409, code, message);

/** SQLite unique-constraint failures (possibly wrapped by Drizzle), e.g. a duplicate name. */
function isUniqueViolation(err: unknown): boolean {
  for (
    let e = err as { code?: unknown; cause?: unknown } | undefined, i = 0;
    e && i < 3;
    e = e.cause as typeof e, i++
  ) {
    if (typeof e.code === 'string' && e.code.startsWith('SQLITE_CONSTRAINT_UNIQUE')) return true;
  }
  return false;
}

/** `spa` = also serve the web app's index.html for unknown non-API GET paths (production). */
export function registerErrorHandler(app: FastifyInstance, spa = false): void {
  app.setErrorHandler((err: FastifyError | Error, request, reply) => {
    if (isUniqueViolation(err)) {
      return reply
        .status(409)
        .send({ error: { code: 'DUPLICATE', message: 'That name is already used. Choose another.' } });
    }
    if (err instanceof AppError) {
      return reply.status(err.status).send({ error: { code: err.code, message: err.message } });
    }
    if (err instanceof ZodError) {
      const first = err.issues[0];
      const where = first?.path.join('.') || 'request';
      return reply
        .status(400)
        .send({ error: { code: 'INVALID_INPUT', message: `${where}: ${first?.message ?? 'invalid'}` } });
    }
    const status = 'statusCode' in err && typeof err.statusCode === 'number' ? err.statusCode : 500;
    if (status === 429) {
      return reply
        .status(429)
        .send({ error: { code: 'TOO_MANY_REQUESTS', message: 'Too many tries. Wait a minute.' } });
    }
    if (status < 500) {
      // Fastify's own client errors (bad JSON, wrong content type): safe to describe.
      return reply.status(status).send({ error: { code: 'BAD_REQUEST', message: err.message } });
    }
    request.log.error(err);
    return reply
      .status(500)
      .send({ error: { code: 'SERVER_ERROR', message: 'Something went wrong. Please try again.' } });
  });

  app.setNotFoundHandler((request, reply) => {
    if (spa && request.method === 'GET' && !request.url.startsWith('/api/')) {
      // Client-side routes such as /t/<token> or /cashier load the single-page app.
      return reply.sendFile('index.html');
    }
    return reply.status(404).send({ error: { code: 'NOT_FOUND', message: 'Not found' } });
  });
}

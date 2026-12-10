import { describe, it, expect } from 'vitest';
import { buildApp } from './app.js';
import { loadEnv } from './env.js';
import { openDb } from './db/client.js';

describe('app', () => {
  it('answers the health check', async () => {
    const app = await buildApp(
      loadEnv({ NODE_ENV: 'test', SESSION_SECRET: 'test-secret-1234567890' }),
      openDb(':memory:'),
    );
    const res = await app.inject({ method: 'GET', url: '/api/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true });
    await app.close();
  });
});

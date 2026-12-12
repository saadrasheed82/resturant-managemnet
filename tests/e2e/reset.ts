import { expect, type APIRequestContext } from '@playwright/test';

/** Restore the demo data so each test starts from a fresh install, whatever earlier tests changed. */
export async function resetDemo(request: APIRequestContext): Promise<void> {
  expect((await request.post('/api/auth/demo-login', { data: { username: 'admin' } })).ok()).toBeTruthy();
  expect((await request.post('/api/admin/demo-reset')).ok()).toBeTruthy();
}

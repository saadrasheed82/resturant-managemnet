// Live updates (FR-6, NFR-7) over a real socket, and the backup/restore drill (NFR-9).
import { describe, it, expect, afterEach } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { io, type Socket } from 'socket.io-client';
import { testApp } from './test/helpers.js';
import { Phone, size, Staff, tableToken } from './test/flow.js';
import { openDb } from './db/client.js';
import { seedDemo } from './db/seed.js';
import { backupNow } from './db/backup.js';
import { staff } from './db/schema.js';

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

function waitFor(socket: Socket, event: string): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`no ${event} within 3 s`)), 3000);
    socket.once(event, (data: unknown) => {
      clearTimeout(t);
      resolve(data);
    });
  });
}

describe('live updates (NFR-7)', () => {
  it('staff and the table phone hear "changed"; bad credentials are refused', async () => {
    const { app, db } = await testApp();
    cleanups.push(() => app.close());
    await app.listen({ port: 0, host: '127.0.0.1' });
    const port = (app.server.address() as { port: number }).port;
    const url = `http://127.0.0.1:${port}`;

    const waiter = await Staff.as(app, 'waiter');
    const phone = await Phone.join(app, tableToken(db));

    const staffSock = io(url, { extraHeaders: { cookie: waiter.cookie }, transports: ['websocket'] });
    const phoneSock = io(url, { auth: { deviceKey: phone.key }, transports: ['websocket'] });
    const badSock = io(url, { auth: { deviceKey: 'wrong' }, transports: ['websocket'], reconnection: false });
    cleanups.push(
      () => staffSock.close(),
      () => phoneSock.close(),
      () => badSock.close(),
    );

    await Promise.all([waitFor(staffSock, 'connect'), waitFor(phoneSock, 'connect')]);
    expect(((await waitFor(badSock, 'connect_error')) as Error).message).toBe('UNAUTHORIZED');

    const heardStaff = waitFor(staffSock, 'changed');
    const heardPhone = waitFor(phoneSock, 'changed');
    await phone.order([{ sizeId: size(db, 'Sweet Lassi'), qty: 1 }]);
    expect(await heardStaff).toEqual({ scope: 'orders' });
    expect(await heardPhone).toEqual({ scope: 'orders' });
  });
});

describe('backup and restore (NFR-9)', () => {
  it('a backup file opens as a working copy of the database', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'rm-backup-'));
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
    const dbPath = join(dir, 'restaurant.db');
    const db = openDb(dbPath);
    seedDemo(db);
    const file = await backupNow(db, dbPath);
    db.$client.close();

    const restored = openDb(file);
    expect(restored.select().from(staff).all()).toHaveLength(7);
    restored.$client.close();
  });
});

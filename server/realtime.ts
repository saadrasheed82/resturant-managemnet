// Live updates (FR-6, NFR-7, D-7). The server only says "something changed"; screens re-fetch over
// HTTP. Staff join the "staff" room after their session cookie is checked; customer phones join
// their table's room after their device key is checked. A dropped connection reconnects on its
// own and the screen re-fetches on reconnect, so missed events do not matter.
import type { FastifyInstance } from 'fastify';
import { Server } from 'socket.io';
import { findSessionStaff, SESSION_COOKIE } from './auth/sessions.js';
import { findDevice } from './services/devices.js';

export type ChangeScope = 'orders' | 'calls' | 'menu' | 'tables' | 'settings' | 'all';

export interface Notifier {
  /** Tell staff screens (and the table's phones, if a table is given) to re-fetch. */
  changed(scope: ChangeScope, tableId?: number | null): void;
  /** Tell every connected screen, staff and customers, to re-fetch. */
  everyone(scope: ChangeScope): void;
}

export const silentNotifier: Notifier = { changed() {}, everyone() {} };

export function attachRealtime(app: FastifyInstance): Notifier {
  const io = new Server(app.server, { serveClient: false, cors: { origin: false } });
  app.addHook('onClose', async () => {
    io.close();
  });

  io.use(async (socket, next) => {
    try {
      const auth = socket.handshake.auth as { deviceKey?: unknown };
      if (typeof auth.deviceKey === 'string') {
        const device = await findDevice(app.db, auth.deviceKey);
        if (!device) return next(new Error('UNAUTHORIZED'));
        void socket.join(`table:${device.tableId}`);
        return next();
      }
      const cookies = app.parseCookie(socket.handshake.headers.cookie ?? '');
      const raw = cookies[SESSION_COOKIE];
      const unsigned = raw ? app.unsignCookie(raw) : null;
      const user = unsigned?.valid && unsigned.value ? await findSessionStaff(app.db, unsigned.value) : null;
      if (!user) return next(new Error('UNAUTHORIZED'));
      void socket.join('staff');
      return next();
    } catch (err) {
      return next(err as Error);
    }
  });

  return {
    changed(scope, tableId) {
      io.to('staff').emit('changed', { scope });
      if (tableId) io.to(`table:${tableId}`).emit('changed', { scope });
    },
    everyone(scope) {
      io.emit('changed', { scope });
    },
  };
}

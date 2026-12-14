// Helpers for API tests that drive the customer → counter → station → counter flow.
import { asc, eq } from 'drizzle-orm';
import type { Db } from '../db/client.js';
import { diningTables, itemSizes, menuItems } from '../db/schema.js';
import { loginAs, testApp } from './helpers.js';

type App = Awaited<ReturnType<typeof testApp>>['app'];

let seq = 0;
export const idem = () => `test-key-${++seq}-${Date.now()}`;

export async function tableToken(db: Db, label = 'T1'): Promise<string> {
  const [row] = await db.select().from(diningTables).where(eq(diningTables.label, label));
  return row!.qrToken;
}

/** Size id for a demo item by name, e.g. size(db, 'Chicken Tikka') or size(db, 'Margherita', 'Large'). */
export async function size(db: Db, item: string, sizeName?: string): Promise<number> {
  const rows = await db
    .select({ id: itemSizes.id, name: itemSizes.name })
    .from(itemSizes)
    .innerJoin(menuItems, eq(menuItems.id, itemSizes.menuItemId))
    .where(eq(menuItems.name, item))
    .orderBy(asc(itemSizes.sortOrder));
  const row = sizeName ? rows.find((r) => r.name === sizeName) : rows[0];
  if (!row) throw new Error(`no size ${item} ${sizeName ?? ''}`);
  return row.id;
}

export class Phone {
  constructor(
    readonly app: App,
    readonly key: string,
  ) {}

  static async join(app: App, token: string): Promise<Phone> {
    const res = await app.inject({ method: 'POST', url: '/api/public/join', payload: { tableToken: token } });
    if (res.statusCode !== 200) throw new Error(`join failed: ${res.body}`);
    return new Phone(app, res.json().deviceKey);
  }

  req(method: 'GET' | 'POST', url: string, payload?: unknown) {
    return this.app.inject({ method, url, payload: payload as never, headers: { 'x-device-key': this.key } });
  }

  order(items: { sizeId: number; qty: number; note?: string; [k: string]: unknown }[], key = idem()) {
    return this.req('POST', '/api/public/orders', { idempotencyKey: key, items });
  }

  async session() {
    const res = await this.req('GET', '/api/public/session');
    return res.json();
  }
}

export class Staff {
  constructor(
    readonly app: App,
    readonly cookie: string,
  ) {}

  static async as(app: App, username: string): Promise<Staff> {
    return new Staff(app, await loginAs(app, username));
  }

  get(url: string) {
    return this.app.inject({ method: 'GET', url, headers: { cookie: this.cookie } });
  }
  post(url: string, payload?: unknown) {
    return this.app.inject({
      method: 'POST',
      url,
      payload: (payload ?? {}) as never,
      headers: { cookie: this.cookie },
    });
  }
  put(url: string, payload: unknown) {
    return this.app.inject({
      method: 'PUT',
      url,
      payload: payload as never,
      headers: { cookie: this.cookie },
    });
  }
}

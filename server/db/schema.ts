// Database schema. Money columns are integer PKR (no paisa). Times are UTC epoch milliseconds.
import { sql } from 'drizzle-orm';
import { sqliteTable, integer, text, uniqueIndex, index } from 'drizzle-orm/sqlite-core';
import {
  ROLES,
  ITEM_STATUSES,
  ORDER_STATUSES,
  SESSION_STATUSES,
  CALL_TYPES,
  CALL_STATUSES,
  DISCOUNT_KINDS,
  PAYMENT_METHODS,
} from '../../shared/enums.js';

const id = () => integer('id').primaryKey({ autoIncrement: true });
const createdAt = () =>
  integer('created_at', { mode: 'timestamp_ms' })
    .notNull()
    .default(sql`(cast(unixepoch('subsec') * 1000 as integer))`);

export const settings = sqliteTable('settings', {
  id: integer('id').primaryKey(), // always 1
  restaurantName: text('restaurant_name').notNull(),
  logoUrl: text('logo_url'),
  accentColor: text('accent_color').notNull().default('#b45309'),
  businessDayCutoff: text('business_day_cutoff').notNull().default('04:00'), // HH:MM, Asia/Karachi
  googleReviewUrl: text('google_review_url'),
});

export const stations = sqliteTable('stations', {
  id: id(),
  name: text('name').notNull().unique(),
  delayMinutes: integer('delay_minutes').notNull().default(15),
  active: integer('active', { mode: 'boolean' }).notNull().default(true),
});

export const staff = sqliteTable('staff', {
  id: id(),
  name: text('name').notNull(),
  username: text('username').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  role: text('role', { enum: ROLES }).notNull(),
  stationId: integer('station_id').references(() => stations.id),
  active: integer('active', { mode: 'boolean' }).notNull().default(true),
  createdAt: createdAt(),
});

export const staffSessions = sqliteTable('staff_sessions', {
  id: text('id').primaryKey(), // SHA-256 of the cookie token; the token itself is never stored
  staffId: integer('staff_id')
    .notNull()
    .references(() => staff.id),
  expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
});

export const categories = sqliteTable('categories', {
  id: id(),
  name: text('name').notNull(),
  sortOrder: integer('sort_order').notNull().default(0),
  active: integer('active', { mode: 'boolean' }).notNull().default(true),
});

export const menuItems = sqliteTable('menu_items', {
  id: id(),
  categoryId: integer('category_id')
    .notNull()
    .references(() => categories.id),
  stationId: integer('station_id')
    .notNull()
    .references(() => stations.id),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  imageUrl: text('image_url'),
  soldOut: integer('sold_out', { mode: 'boolean' }).notNull().default(false),
  active: integer('active', { mode: 'boolean' }).notNull().default(true),
  sortOrder: integer('sort_order').notNull().default(0),
});

export const itemSizes = sqliteTable('item_sizes', {
  id: id(),
  menuItemId: integer('menu_item_id')
    .notNull()
    .references(() => menuItems.id),
  name: text('name').notNull(), // "Regular" when the item has only one size
  price: integer('price').notNull(),
  sortOrder: integer('sort_order').notNull().default(0),
  active: integer('active', { mode: 'boolean' }).notNull().default(true),
});

export const diningTables = sqliteTable('dining_tables', {
  id: id(),
  label: text('label').notNull().unique(),
  qrToken: text('qr_token').notNull().unique(),
  active: integer('active', { mode: 'boolean' }).notNull().default(true),
});

export const tableSessions = sqliteTable(
  'table_sessions',
  {
    id: id(),
    tableId: integer('table_id')
      .notNull()
      .references(() => diningTables.id),
    status: text('status', { enum: SESSION_STATUSES }).notNull().default('OPEN'),
    openedAt: createdAt(),
    closedAt: integer('closed_at', { mode: 'timestamp_ms' }),
  },
  (t) => [
    // A table can have at most one open visit; the database enforces it even under races.
    uniqueIndex('one_open_session_per_table')
      .on(t.tableId)
      .where(sql`status = 'OPEN'`),
  ],
);

export const devices = sqliteTable('devices', {
  id: id(),
  tableId: integer('table_id')
    .notNull()
    .references(() => diningTables.id),
  sessionId: integer('session_id').references(() => tableSessions.id), // null until it joins a visit
  keyHash: text('key_hash').notNull().unique(),
  trusted: integer('trusted', { mode: 'boolean' }).notNull().default(false),
  createdAt: createdAt(),
  expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
});

export const orders = sqliteTable(
  'orders',
  {
    id: id(),
    sessionId: integer('session_id')
      .notNull()
      .references(() => tableSessions.id),
    deviceId: integer('device_id').references(() => devices.id),
    placedByStaffId: integer('placed_by_staff_id').references(() => staff.id),
    status: text('status', { enum: ORDER_STATUSES }).notNull(),
    idempotencyKey: text('idempotency_key').notNull(),
    confirmedById: integer('confirmed_by_id').references(() => staff.id),
    confirmedAt: integer('confirmed_at', { mode: 'timestamp_ms' }),
    rejectReason: text('reject_reason'),
    createdAt: createdAt(),
  },
  (t) => [
    // Duplicate-order protection: one order per idempotency key per sender.
    uniqueIndex('orders_device_idem').on(t.deviceId, t.idempotencyKey),
    uniqueIndex('orders_staff_idem').on(t.placedByStaffId, t.idempotencyKey),
    index('orders_session').on(t.sessionId),
  ],
);

export const orderItems = sqliteTable(
  'order_items',
  {
    id: id(),
    orderId: integer('order_id')
      .notNull()
      .references(() => orders.id),
    menuItemId: integer('menu_item_id')
      .notNull()
      .references(() => menuItems.id),
    sizeId: integer('size_id')
      .notNull()
      .references(() => itemSizes.id),
    // Snapshots: the bill keeps what was ordered even if the menu changes later.
    nameSnapshot: text('name_snapshot').notNull(),
    sizeSnapshot: text('size_snapshot').notNull(),
    unitPrice: integer('unit_price').notNull(),
    stationId: integer('station_id')
      .notNull()
      .references(() => stations.id),
    qty: integer('qty').notNull(),
    note: text('note').notNull().default(''),
    status: text('status', { enum: ITEM_STATUSES }).notNull(),
    sentAt: integer('sent_at', { mode: 'timestamp_ms' }), // when it reached the station
    preparingAt: integer('preparing_at', { mode: 'timestamp_ms' }),
    readyAt: integer('ready_at', { mode: 'timestamp_ms' }),
    servedAt: integer('served_at', { mode: 'timestamp_ms' }),
    cancelledAt: integer('cancelled_at', { mode: 'timestamp_ms' }),
    cancelReason: text('cancel_reason'),
    cancelledById: integer('cancelled_by_id').references(() => staff.id),
  },
  (t) => [
    index('order_items_order').on(t.orderId),
    index('order_items_station_status').on(t.stationId, t.status),
  ],
);

export const discounts = sqliteTable('discounts', {
  id: id(),
  sessionId: integer('session_id')
    .notNull()
    .references(() => tableSessions.id),
  orderItemId: integer('order_item_id').references(() => orderItems.id), // null = whole bill
  kind: text('kind', { enum: DISCOUNT_KINDS }).notNull(),
  value: integer('value').notNull(), // rupees for AMOUNT, whole percent for PERCENT
  amount: integer('amount').notNull(), // rupees actually taken off, computed by shared/money.ts
  reason: text('reason').notNull(),
  staffId: integer('staff_id')
    .notNull()
    .references(() => staff.id),
  createdAt: createdAt(),
});

export const payments = sqliteTable('payments', {
  id: id(),
  sessionId: integer('session_id')
    .notNull()
    .unique()
    .references(() => tableSessions.id),
  billNo: integer('bill_no').notNull().unique(), // printed on the bill; sequential
  total: integer('total').notNull(),
  method: text('method', { enum: PAYMENT_METHODS }).notNull(),
  staffId: integer('staff_id')
    .notNull()
    .references(() => staff.id),
  businessDate: text('business_date').notNull(), // YYYY-MM-DD
  paidAt: createdAt(),
});

export const tableCalls = sqliteTable(
  'table_calls',
  {
    id: id(),
    sessionId: integer('session_id').references(() => tableSessions.id),
    tableId: integer('table_id')
      .notNull()
      .references(() => diningTables.id),
    type: text('type', { enum: CALL_TYPES }).notNull(),
    status: text('status', { enum: CALL_STATUSES }).notNull().default('OPEN'),
    handledById: integer('handled_by_id').references(() => staff.id),
    createdAt: createdAt(),
    handledAt: integer('handled_at', { mode: 'timestamp_ms' }),
  },
  (t) => [
    uniqueIndex('one_open_call_per_type')
      .on(t.tableId, t.type)
      .where(sql`status = 'OPEN'`),
  ],
);

export const feedback = sqliteTable('feedback', {
  id: id(),
  sessionId: integer('session_id')
    .notNull()
    .unique()
    .references(() => tableSessions.id),
  rating: integer('rating').notNull(),
  comment: text('comment').notNull().default(''),
  createdAt: createdAt(),
});

export const cashClosings = sqliteTable('cash_closings', {
  id: id(),
  businessDate: text('business_date').notNull().unique(),
  expectedCash: integer('expected_cash').notNull(),
  countedCash: integer('counted_cash').notNull(),
  difference: integer('difference').notNull(),
  note: text('note').notNull().default(''),
  staffId: integer('staff_id')
    .notNull()
    .references(() => staff.id),
  createdAt: createdAt(),
});

export const auditLog = sqliteTable(
  'audit_log',
  {
    id: id(),
    at: integer('at', { mode: 'timestamp_ms' })
      .notNull()
      .default(sql`(cast(unixepoch('subsec') * 1000 as integer))`),
    staffId: integer('staff_id').references(() => staff.id),
    action: text('action').notNull(),
    entity: text('entity').notNull(),
    entityId: integer('entity_id'),
    details: text('details', { mode: 'json' }).$type<Record<string, unknown>>(),
  },
  (t) => [index('audit_at').on(t.at)],
);
